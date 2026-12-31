'use strict';
// Disks that are encrypted with BitLocker: shown with a padlock, a locked one is unlocked by the window of Windows (here only faked, no password anywhere).
const test = require('node:test');
const assert = require('node:assert');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c.end());

const ask = (channel, ...a) => c.app.evaluate(({ ipcMain }, [ch, x]) => ipcMain._invokeHandlers.get(ch)({}, ...x), [channel, a]);
/** disks of the test: { X: 'locked' | 'open' | 'empty' | 'hangs' } instead of what the system answers; the other letters are not there */
const disks = (map) => c.app.evaluate((_e, m) => {
  const fsp = need('fs').promises;
  global.realAccess = global.realAccess || fsp.access;
  global.disks = m;
  fsp.access = (p, ...a) => {
    const x = /^([A-Z]):\\$/.exec(p);
    if (!x || !global.disks) return global.realAccess.call(fsp, p, ...a);
    const how = global.disks[x[1]];
    if (how === 'open') return Promise.resolve();
    if (how === 'hangs') return new Promise(() => {});
    return Promise.reject(Object.assign(new Error('no'), how === 'locked' ? { code: 'Unknown system error -214427238', errno: -2144272384 } : how ? { code: 'EIO', errno: -4070 } : { code: 'ENOENT', errno: -4058 }));
  };
  programs.net = () => ({ out: Buffer.from('OK  N:  \\\\srv\\share  Microsoft\r\n') });
  programs['powershell.exe'] = () => ({ out: 'C:|2|\r\nD:|1|Data\r\nE:|6|\r\nG:||\r\nH:||Sleeps\r\nZ:||Unplugged\r\n' });
}, map);
const windowsOnly = { skip: process.platform !== 'win32' };

test('the list: locked, unlocked, not ready, hanging and missing disks', windowsOnly, async () => {
  await disks({ C: 'open', D: 'open', E: 'locked', G: 'empty', H: 'hangs' });
  // the names of the disks are asked once a minute: the first answer may still be the real one of this computer
  await c.app.evaluate(() => { const now = Date.now; Date.now = () => now() + 120000; });
  const list = (await ask('drives:list')).map((d) => [d.label, d.off, d.lock || '', d.net]);
  assert.deepStrictEqual(list, [['c', false, '', ''], ['d', false, 'open', ''], ['e', true, 'locked', ''], ['g', true, '', ''], ['h', true, '', ''], ['n', true, '', '\\\\srv\\share']]);
});

test('a locked disk stands in the drive list with a padlock; choosing it asks Windows, then the panel shows it', windowsOnly, async () => {
  await c.files({ 'a.txt': '1' });
  const drives = (lock) => [{ path: 'C:\\', label: 'c', net: '', off: false, vol: '' }, { path: 'E:\\', label: 'e', net: '', off: !!lock, vol: '', ...(lock ? { lock } : {}) }];
  const row = c.win.locator('.drivemenu .it', { hasText: 'locked by BitLocker' });
  const pick = async () => { await c.win.evaluate(() => openDrivePicker(panels[0])); await row.waitFor(); assert.match(await row.innerHTML(), /#ffc42e/, 'the yellow padlock'); await row.click(); };
  const loaded = () => c.win.evaluate(() => { const p = panels[0]; if (!p.was) { p.was = p.load; p.load = (d) => { (window.went = window.went || []).push(d); }; } return window.went || []; });
  await loaded();
  let asked = await c.fake({ drives: [drives('locked')], driveUnlock: [{ ok: false }], places: [[]] }, async () => { await pick(); await until('answered', () => c.app.evaluate(() => faked.asked.some((x) => x[0] === 'driveUnlock'))); });
  assert.deepStrictEqual(asked.filter((x) => x[0] === 'driveUnlock'), [['driveUnlock', 'E:\\']]);
  assert.deepStrictEqual(await loaded(), [], 'cancelled: the panel stays');
  await c.fake({ drives: [drives('locked')], driveUnlock: [{ error: 'no window' }], places: [[]] }, async () => { await pick(); await c.told(/no window/); });
  await c.fake({ drives: [drives('locked'), drives('')], driveUnlock: [{ ok: true }], places: [[]] }, async () => { await pick(); await until('the disk is shown', async () => (await loaded()).length); });
  assert.deepStrictEqual(await loaded(), ['E:\\']);
  await c.win.evaluate(() => { panels[0].load = panels[0].was; delete panels[0].was; });
});

test('unlocking: open already, unlocked in the window, closed, twice, no such program, not a disk', windowsOnly, async () => {
  await disks({ D: 'open', E: 'locked' });
  assert.deepStrictEqual(await ask('drive:unlock', 'D:\\'), { ok: true });
  assert.match((await ask('drive:unlock', 'E:\\x & calc')).error, /not a disk/);
  await c.app.evaluate(() => { global.asked = []; programs['bdeunlock.exe'] = (a) => { asked.push(a); setTimeout(() => { disks.E = 'open'; }, 700); return {}; }; });
  const both = await Promise.all([ask('drive:unlock', 'E:\\'), ask('drive:unlock', 'E:\\')]);
  assert.deepStrictEqual(both.map((x) => x.ok).sort(), [false, true]);
  assert.deepStrictEqual(await c.app.evaluate(() => asked), [['E:\\']], 'one window only');
  await c.app.evaluate(() => { disks.E = 'locked'; programs['bdeunlock.exe'] = () => ({ err: Object.assign(new Error('x'), { code: 'ENOENT' }) }); });
  assert.match((await ask('drive:unlock', 'E:\\')).error, /no window to unlock/);
  // the window is open for a while, then it is closed without a password
  await c.app.evaluate(() => { const cp = need('child_process'), real = cp.execFile; cp.execFile = (_exe, _args, _o, cb) => { cp.execFile = real; setTimeout(cb, 3200, null); }; });
  assert.deepStrictEqual(await ask('drive:unlock', 'E:\\'), { ok: false });
});

test('a folder on a locked disk: the message says what to do', windowsOnly, async () => {
  await c.app.evaluate(() => { const fsp = need('fs').promises, real = fsp.readdir; fsp.readdir = (...a) => { fsp.readdir = real; return Promise.reject(Object.assign(new Error('Unknown system error'), { errno: -2144272384 })); }; });
  assert.match((await ask('fs:list', 'E:\\x')).error, /locked by BitLocker/);
});
