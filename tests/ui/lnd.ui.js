'use strict';
// Local Network Drive between two copies of the program on this computer: create, search by address, pair, use, remove.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let a, b;
const env = (name, tcp, udp) => ({ env: { COMMANDER_LND_NAME: name, COMMANDER_LND_TCP: String(tcp), COMMANDER_LND_UDP: String(udp) } });
test.before(async () => {
  [a, b] = await Promise.all([Commander.start(env('Mac of Ann', 48981, 48982)), Commander.start(env('PC of Bob', 48983, 48982))]);
  for (const c of [a, b]) await c.app.evaluate(({ safeStorage }) => { safeStorage.isEncryptionAvailable = () => false; }); // (the Keychain of a Mac would ask the user)
});
test.after(async () => { for (const c of [a, b]) if (c) await c.end(); });
test.afterEach(() => { for (const c of [a, b]) assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });

/** the question of the system is answered with this button; what was asked is kept */
const answers = (c, n) => c.app.evaluate(({ dialog }, k) => { global.asked = []; dialog.showMessageBox = async (...x) => { const o = x[x.length - 1]; global.asked.push(o.message + '\n' + o.detail); return { response: k }; }; }, n);
const asked = (c) => c.app.evaluate(() => global.asked);
const shot = async (w, name) => { if (process.env.LND_SHOTS) await w.screenshot({ path: path.join(process.env.LND_SHOTS, name + '.png') }); };

test('a folder is shared, found, paired and used', async () => {
  await a.files({ share: { 'from-ann.txt': 'hello Bob', old: { 'x.txt': 'x' } } });
  await b.files({}, { 'from-bob.txt': 'hello Ann' });
  const share = path.join(a.left, 'share');
  let d = await a.opens(() => a.menu('Net', 'Create Local Network Drive...'));
  await d.locator('.l-path').fill(share);
  await d.locator('.l-name').fill('Common');
  await d.locator('.l-mode').selectOption('rw');
  await d.locator('.l-save').click();
  await until('the drive is in the list', async () => (await d.locator('.nas-item').allTextContents()).includes('Common'));
  await until('the address', async () => /Mac of Ann.*:48981/.test(await d.locator('.nas-status').textContent()));

  await answers(a, 0);
  await answers(b, 0);
  const w = await b.opens(() => b.menu('Net', 'Connect to Local Network Drive...'));
  await w.locator('.l-addr').fill('127.0.0.1');
  await w.locator('.l-find').click();
  await w.locator('.nas-item', { hasText: 'Common' }).first().waitFor();
  await shot(w, 'connect');
  assert.strictEqual(await w.locator('.l-go').textContent(), 'Pair and connect');
  await b.closes(w, () => w.locator('.l-go').click());
  await until('the files of Ann', async () => (await b.names(0)).includes('from-ann.txt'));
  const [qa, qb] = [await asked(a), await asked(b)];
  assert.match(qa[0], /PC of Bob[\s\S]*\d{3} \d{3}[\s\S]*Common/);
  assert.strictEqual(/\d{3} \d{3}/.exec(qa[0])[0], /\d{3} \d{3}/.exec(qb[0])[0]);
  await until('the open window of Ann shows the computer', async () => /PC of Bob/.test(await d.locator('.l-peers').textContent()));
  await shot(d, 'create');
  await a.closes(d, 'Escape');
  await shot(b.win, 'panel');

  // copy both ways with the usual keys
  await b.to('from-ann.txt');
  await b.closes(await b.opens('F5'), 'Enter');
  await same(() => fs.existsSync(path.join(b.right, 'from-ann.txt')) && fs.readFileSync(path.join(b.right, 'from-ann.txt'), 'utf8'), 'hello Bob', 'to Bob');
  await until('the panel shows it', async () => (await b.names(1)).includes('from-ann.txt')); // (while it is read again the cursor is not to be moved)
  await b.keys('Tab');
  await b.to('from-bob.txt');
  await b.closes(await b.opens('F5'), 'Enter');
  await same(() => fs.existsSync(path.join(share, 'from-bob.txt')) && fs.readFileSync(path.join(share, 'from-bob.txt'), 'utf8'), 'hello Ann', 'to Ann');
  // delete: to the Trash of Ann
  await b.keys('Tab');
  await until('in the panel', async () => (await b.names(0)).includes('from-bob.txt')); // (it was read again after the copy)
  await b.to('[old]');
  const q = await b.opens('F8');
  assert.match(await q.locator('.dlg').textContent(), /to the Trash of the other computer/);
  await b.closes(q, 'Enter');
  await until('deleted', () => !fs.existsSync(path.join(share, 'old')));
  assert.ok(fs.readdirSync(a.trash).some((x) => /old/.test(x)), 'in the trash of Ann');
});

test('the drive opens again without a question; a removed computer loses it', async () => {
  await b.win.evaluate(() => nasDisconnect(panels[0]));
  await until('left', () => b.win.evaluate(() => !panels[0].rem));
  // it is one of the disks in the drive list, once; the cursor stands on it while the panel shows it
  const line = b.win.locator('.drivemenu .it', { hasText: 'Common' });
  await b.win.locator('.panel .drive').first().click();
  await line.first().waitFor();
  assert.strictEqual(await line.count(), 1);
  assert.match(await line.textContent(), /Common\s+127\.0\.0\.1$/);
  await shot(b.win, 'drives');
  await line.click();
  await until('open again', async () => (await b.names(0)).includes('from-ann.txt'));
  await b.win.evaluate(() => panels[0].load(api.home));
  await until('a disk of this computer', () => b.win.evaluate(() => !panels[0].rem));
  await b.win.locator('.panel .drive').first().click();
  await line.click(); // the connection is still open
  await until('back in it', async () => (await b.names(0)).includes('from-ann.txt'));
  await b.win.locator('.panel .drive').first().click();
  await until('the cursor is on it', async () => /Common/.test(await b.win.locator('.drivemenu .it.on').textContent()));
  await b.win.keyboard.press('Escape');
  assert.strictEqual((await asked(b)).length, 1);
  const d = await a.opens(() => a.menu('Net', 'Create Local Network Drive...'));
  await d.locator('.l-peer button').click();
  await b.told(/The connection was closed/);
  await until('no remote panel', () => b.win.evaluate(() => !panels[0].rem));
  await d.locator('.l-del').click();
  await until('nothing is shared', async () => (await d.locator('.nas-item').count()) === 0);
  await a.closes(d, 'Escape');
  assert.ok(fs.existsSync(path.join(a.left, 'share', 'from-ann.txt')), 'the files stay');
});

const drives = async (c) => { await c.win.locator('#p0 .drive').click(); await c.win.locator('.drivemenu .it').first().waitFor(); return c.win.locator('.drivemenu .it').allTextContents(); };

test('a drive that is not shared any more: the connection window says so, Forget takes it out of the drive list', async () => {
  assert.ok((await drives(b)).some((x) => /Common/.test(x)));
  const w = await b.opens(() => b.win.locator('.drivemenu .it', { hasText: 'Common' }).click());
  await until('the reason', async () => (await w.locator('.nas-status.bad').count()) === 1 && (await w.locator('.nas-status').textContent()).length > 5);
  await w.locator('.nas-item', { hasText: 'Common' }).click();
  await w.locator('.l-forget').click();
  await until('forgotten', async () => (await w.locator('.nas-item', { hasText: 'Common' }).count()) === 0);
  await b.closes(w, 'Escape');
  assert.ok(!(await drives(b)).some((x) => /Common/.test(x)));
  await b.keys('Escape');
});

test('read only: the files open, nothing is changed; the box for the automatic connection is kept', async () => {
  const share = a.dir({ 'look.txt': 'look' });
  const d = await a.opens(() => a.menu('Net', 'Create Local Network Drive...'));
  await d.locator('.l-path').fill(share);
  await d.locator('.l-name').fill('Only look');
  await d.locator('.l-save').click();
  await until('it is shared', async () => (await d.locator('.nas-item').allTextContents()).includes('Only look'));
  await a.closes(d, 'Escape');
  await b.files({}, {});
  const w = await b.opens(() => b.menu('Net', 'Connect to Local Network Drive...'));
  await w.locator('.l-addr').fill('127.0.0.1');
  await w.locator('.l-find').click();
  const row = w.locator('.nas-item', { hasText: 'Only look' });
  await row.first().waitFor();
  assert.match(await row.first().textContent(), /Read only/);
  await row.first().click();
  await w.locator('.l-auto').check();
  await b.closes(w, () => w.locator('.l-go').click());
  await until('the files', async () => (await b.names(0)).includes('look.txt'));
  const rec = await b.win.evaluate(() => nasLoad().filter((c) => c.type === 'lnd').map(({ name, auto }) => ({ name, auto })));
  assert.deepStrictEqual(rec, [{ name: 'Only look', auto: true }]);
  const q = await b.opens('F7');
  await q.locator('input').first().fill('new');
  await b.closes(q, 'Enter');
  await b.told(/read.?only/i);
  assert.deepStrictEqual(fs.readdirSync(share), ['look.txt']);
});

test('the pairing is cancelled: no files and nothing in the drive list', async () => {
  const share = a.dir({ 'no.txt': 'no' });
  const d = await a.opens(() => a.menu('Net', 'Create Local Network Drive...'));
  await d.locator('.l-new').click();
  await d.locator('.l-path').fill(share);
  await d.locator('.l-name').fill('Refused');
  await d.locator('.l-save').click();
  await until('it is shared', async () => (await d.locator('.nas-item').allTextContents()).includes('Refused'));
  await answers(a, 1);
  await answers(b, 1);
  const w = await b.opens(() => b.menu('Net', 'Connect to Local Network Drive...'));
  await w.locator('.l-addr').fill('127.0.0.1');
  await w.locator('.l-find').click();
  await w.locator('.nas-item', { hasText: 'Refused' }).first().click();
  await w.locator('.l-go').click();
  await until('an answer', async () => (await w.locator('.nas-status.bad').count()) === 1);
  await b.closes(w, 'Escape');
  await until('nobody is paired', async () => /None yet/.test(await d.locator('.l-peers').textContent()));
  await a.closes(d, 'Escape');
  assert.ok(!(await drives(b)).some((x) => /Refused/.test(x)));
  await b.keys('Escape');
});
