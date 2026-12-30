'use strict';
// The program is started in other ways: portable, twice, on macOS and Linux, with the variables for developers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Commander, until } = require('./commander.js');

/** starts a copy that ends by itself -> { code, out } */
const alone = (c, more = {}) => new Promise((ok) => {
  const { executablePath, args, env } = c.how(); const p = spawn(executablePath, args, { env: { ...env, ...more } }); let out = '';
  p.stdout.on('data', (x) => { out += x; }); p.stderr.on('data', (x) => { out += x; }); const t = setTimeout(() => p.kill(), 60000); p.on('close', (code) => { clearTimeout(t); ok({ code, out }); });
});
/** a copy that is only prepared, not started */
const prepared = (t, env = {}) => { const c = new Commander(); c.options = { env }; c.home = fs.realpathSync.native(fs.mkdtempSync(path.join(require('os').tmpdir(), 'commander-ui-'))); c.trash = path.join(c.home, 'trash'); t.after(() => c.end()); return c; };

test('portable: the settings are beside the program, those of an installed copy are taken over once; a second copy only shows the first one', async (t) => {
  let dir; const c = await Commander.start({ env: { get PORTABLE_EXECUTABLE_DIR() { return dir; } }, prepare: (home) => { dir = path.join(home, 'usb'); const old = path.join(home, 'profile'); fs.mkdirSync(path.join(old, 'Local Storage'), { recursive: true }); fs.mkdirSync(path.join(old, 'Cache')); fs.mkdirSync(dir); fs.writeFileSync(path.join(old, 'theme.json'), '{"mode":"on"}'); } });
  t.after(() => c.end()); const data = path.join(dir, 'Commander-data'); assert.strictEqual(await c.app.evaluate(({ app }) => app.getPath('userData')), data); assert.ok(fs.existsSync(path.join(data, 'theme.json')));
  const r = await alone(c); assert.strictEqual(r.code, 0); assert.strictEqual(c.win.isClosed(), false);
  // all windows are closed, the program is asked for again (the Dock of macOS)
  await c.app.evaluate(({ app, BrowserWindow }) => { const all = BrowserWindow.getAllWindows; BrowserWindow.getAllWindows = () => []; app.emit('activate'); BrowserWindow.getAllWindows = all; return all.call(BrowserWindow).length; }).then((n) => assert.strictEqual(n, 2));
});

test('the variables for developers: a script in the page, keys, a click, pictures of all windows', async (t) => {
  const c = prepared(t), f = (n, text) => { const p = path.join(c.home, n); if (text) fs.writeFileSync(p, text); return p; };
  const r = await alone(c, { COMMANDER_SHOT: f('shot.png'), COMMANDER_SCRIPT: f('a.js', "console.log('one'); store.set('lang', 'en'); 1"), COMMANDER_RIGHTCLICK: '100,200', COMMANDER_KEYS: 'escape,ctrl+a, x', COMMANDER_SCRIPT2: f('b.js', "api.debugShot('../a b').then((x) => { console.log('two ' + x); msg('Hello', 'x'); return new Promise((ok) => setTimeout(ok, 800)); })"), COMMANDER_SHOTS_DIR: f('shots'), COMMANDER_DEBUG_FIT: '1', COMMANDER_DEV: '1' });
  assert.strictEqual(r.code, 0, r.out.slice(-2000)); assert.match(r.out, /one[\s\S]*two true/); if (!fs.statSync(f('shot.png')).size) t.diagnostic('the screen is off: the picture is empty'); else assert.strictEqual(fs.readFileSync(f('shot.png')).toString('latin1', 1, 4), 'PNG'); assert.ok(fs.existsSync(f('shot-dlg1.png'))); assert.strictEqual(fs.readdirSync(f('shots')).length, 1);
  const bad = await alone(prepared(t), { COMMANDER_SHOT: f('no.png'), COMMANDER_SCRIPT: f('none.js'), COMMANDER_KEYS: 'x', COMMANDER_SCRIPT2: f('none.js') }); assert.match(bad.out, /script error[\s\S]*script2 error/);
});

test('the variables for developers: the Find window', async () => {
  for (const good of [true, false]) {
    let home; const c = await Commander.start({ prepare: (h) => { home = h; fs.writeFileSync(path.join(h, 'f.js'), good ? "document.title = 'by script'" : 'throw new Error("x")'); }, env: { get COMMANDER_FIND_SCRIPT() { return path.join(home, 'f.js'); }, get COMMANDER_FIND_SHOT() { return good ? path.join(home, 'find.png') : ''; } } });
    try { const [w] = await Promise.all([c.app.waitForEvent('window'), c.call('findOpen', {})]); if (good) { await until('the picture', () => fs.existsSync(path.join(home, 'find.png'))); assert.strictEqual(await w.title(), 'by script'); } else await c.win.waitForTimeout(1500); } finally { await c.end(); }
  }
});

test('macOS: the Dock, the menu, no WinRAR, a hint for the local network, the end of the program', async () => {
  const c = await Commander.start({ platform: 'darwin', env: { PATH: '', Path: '' } });
  try {
    assert.match(await c.app.evaluate(() => dockIcon), /icon\.png$/); const r = await c.app.evaluate(async ({ ipcMain, app, BrowserWindow }) => {
      const ask = (ch, ...a) => ipcMain._invokeHandlers.get(ch)({ sender: { isDestroyed: () => false, send() {} } }, ...a), out = {}; out.rar = await ask('arc:pack', { id: 1, kind: 'rar', cwd: '/', names: [], archive: 'x' }); out.putty = await ask('putty:find');
      const S = need('./synology').Syno.prototype, was = S.connect; S.connect = async () => { throw Object.assign(new Error('connect EHOSTUNREACH'), { code: 'EHOSTUNREACH' }); }; out.nas = (await ask('nas:connect', { user: 'u' })).error; S.connect = was;
      let min = 0; const w = BrowserWindow.getAllWindows()[0]; w.minimize = () => { min++; }; appMenu.items.at(-1).submenu.items[0].click(); out.min = min; started.length = 0; app.emit('quit'); out.end = started.map((x) => x[0]); return out; });
    assert.match(r.rar.errors[0], /WinRAR/); assert.strictEqual(r.putty, null); assert.match(r.nas, /Local Network/); assert.strictEqual(r.min, 1); assert.deepStrictEqual(r.end, ['/bin/sh']);
  } finally { await c.end(); }
});

test('Linux: a console for a folder that is not there, a program that cannot start', async () => {
  const c = await Commander.start({ platform: 'linux' });
  try {
    const run = (dir, throws) => c.app.evaluate(async ({ ipcMain }, [d, t]) => { started.length = 0; if (t) fakeSpawn = (exe) => { if (/terminal/.test(exe)) throw new Error('x'); return null; }; else fakeSpawn = null; const r = await ipcMain._invokeHandlers.get('shell:run')({}, 'ls', d); return [r, started.map((x) => x[0])]; }, [dir, throws]);
    const calls = await run('/none/at/all').catch((e) => e.message); assert.ok(Array.isArray(calls), calls); assert.strictEqual(calls[1][0], 'x-terminal-emulator'); assert.strictEqual((await run('/none', true))[1].length, 1); await run('');
  } finally { await c.end(); }
});
