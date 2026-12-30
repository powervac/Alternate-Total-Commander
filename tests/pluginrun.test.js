'use strict';
// The window of an emulator (src/main/pluginrun.js) with a window of the test: pages that do not start, files that go away, programs of their own.
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { folder } = require('./helpers/files.js');

let child = null; // the program that "starts"
const realSpawn = cp.spawn;
cp.spawn = (...a) => { child = new EventEmitter(); child.args = a; child.unref = () => {}; setImmediate(() => child.go && child.go()); if (cp.next) child.go = () => cp.next(child); return child; };
const run = require('../src/main/pluginrun.js');
cp.spawn = realSpawn;

let page = {}; // what the page of the emulator answers
class Win extends EventEmitter {
  constructor() {
    super(); Win.last = this; this.dead = false;
    this.webContents = Object.assign(new EventEmitter(), { isCrashed: () => false, setWindowOpenHandler: (f) => { this.opener = f; }, executeJavaScript: async (s) => (/__emuReady/.test(s) ? page.ready() : /typeof/.test(s) ? !!page.changes : /emuChanges/.test(s) ? page.changes() : 1), capturePage: async () => ({ toPNG: () => 'png' }) });
  }
  isDestroyed() { return this.dead; } destroy() { this.dead = true; this.emit('closed'); } close() { const e = { preventDefault: () => { e.stop = true; } }; this.emit('close', e); if (!e.stop) this.destroy(); return e; }
  setMenuBarVisibility() {} focus() {} setTitle(t) { this.title = t; } getTitle() { return this.title; } async loadURL() {}
}
const dir = folder({ 'g.rom': 'x', 'g.txt': 't', empty: {} }), game = path.join(dir, 'g.rom');
const plugin = { id: 'p', name: 'P', startLabel: 'Start' };
const env = (m = {}, o = {}) => ({ plugins: { installed: (id) => (id === 'none' ? null : { ...plugin, ...m }), ready: () => !o.broken, program: () => 'emulator', folders: () => [dir] }, BrowserWindow: Win, bios: { pick: () => ({ options: {} }) }, tmpDir: dir, dialog: { showMessageBox: async () => ({ response: o.answer || 0 }) } });
const fast = async (fn) => { const t = global.setTimeout; global.setTimeout = (f, _ms, ...a) => t(f, 0, ...a); try { return await fn(); } finally { global.setTimeout = t; } };
test.beforeEach(() => { page = { ready: () => true }; });
test.afterEach(() => { if (Win.last && !Win.last.dead) Win.last.destroy(); });

test('emu:// answers "not found" instead of failing; files without a type', async () => {
  let handler; run.handleProtocol({ handle: (_s, f) => { handler = f; } }, () => { throw new Error('no plugins'); });
  assert.strictEqual((await handler({ url: 'emu://p/' })).status, 404); fs.writeFileSync(path.join(dir, 'file.odd'), 'x');
  assert.strictEqual((await run.respond({ url: 'emu://p/file.odd', method: 'HEAD' }, env().plugins)).headers.get('content-type'), 'application/octet-stream'); assert.strictEqual((await run.respond({ url: 'emu://q/files/1/x' }, env().plugins)).status, 404);
});

test('a page that does not start, or is closed before it does', async () => {
  page.ready = () => { throw new Error('the page is loading'); };
  assert.match((await fast(() => run.open({ id: 'p', file: game }, env()))).error, /did not start/); page.ready = () => { Win.last.dead = true; return false; };
  assert.deepStrictEqual(await run.open({ id: 'p', file: '' }, env()), { ok: true }); assert.match((await run.open({ id: 'p', file: game }, env({}, { broken: true }))).error, /part of the plugin is missing/);
});

test('the window: no other pages, its title stays; the files that were written are asked for', async () => {
  let list = []; page.changes = () => list; const e = env({ title: 'T' }); assert.deepStrictEqual(await run.open({ id: 'p', file: '' }, e), { ok: true });
  const w = Win.last, stopped = (t, ...a) => { let n = 0; t.emit(...a.map((x) => (x === 'e' ? { preventDefault: () => { n++; } } : x))); return n; }; assert.deepStrictEqual([stopped(w, 'page-title-updated', 'e'), stopped(w.webContents, 'will-navigate', 'e', 'https://x/'), stopped(w.webContents, 'will-navigate', 'e', 'emu://p/x'), stopped(w.webContents, 'will-prevent-unload', 'e'), w.opener().action], [1, 1, 0, 1, 'deny']);
  page.changes = () => new Promise(() => {}); const asked = e.dialog; asked.showMessageBox = async (_w, o) => { asked.told = o.detail; return { response: 1 }; };
  assert.deepStrictEqual(await fast(() => run.open({ id: 'p', file: game }, e)), { ok: true }); assert.match(asked.told, /does not answer/); assert.strictEqual(w.dead, false); // Cancel: the program that is open stays
  page.changes = () => { throw new Error('x'); }; asked.showMessageBox = async () => { throw new Error('no window'); }; assert.ok(w.close().stop); await new Promise((r) => setTimeout(r, 20)); assert.strictEqual(w.dead, false);
  page.changes = () => []; w.close(); await new Promise((r) => setTimeout(r, 20)); assert.strictEqual(w.dead, true); // nothing was written: it closes
});

test('a picture of the emulator for the tests', async () => {
  process.env.COMMANDER_EMU_SHOT = path.join(dir, 's.png'); const log = console.log, lines = []; console.log = (...a) => lines.push(a.join(' '));
  try { await fast(() => run.open({ id: 'p', file: game }, env())); Win.last.webContents.emit('console-message', {}, 0, 'hello'); } finally { console.log = log; delete process.env.COMMANDER_EMU_SHOT; }
  assert.ok(lines.includes('[emu page] hello')); assert.strictEqual(fs.readFileSync(path.join(dir, 's.png'), 'utf8'), 'png');
});

test('a program of its own: it ends with an error, ends well, runs on; AppImage', async () => {
  const native = env({ native: {} }); process.env.APPIMAGE = 'x'; process.env.LD_LIBRARY_PATH = 'inside';
  try {
    cp.next = (c) => c.emit('exit', 3); assert.match((await run.open({ id: 'p', file: game }, native)).error, /code 3/); assert.strictEqual(child.args[2].env.LD_LIBRARY_PATH, undefined);
    cp.next = (c) => c.emit('exit', 0); assert.deepStrictEqual(await run.open({ id: 'p', file: dir }, native), { ok: true }); cp.next = (c) => c.emit('error', new Error('no')); assert.match((await run.open({ id: 'p', file: game }, native)).error, /no$/);
    cp.next = () => {}; assert.deepStrictEqual(await fast(() => run.open({ id: 'p', file: game }, native)), { ok: true });
  } finally { delete process.env.APPIMAGE; delete process.env.LD_LIBRARY_PATH; }
});

test('a folder for DOSBox: empty, too big, the top of a disk; the other files of a game: gone, too many', async (t) => {
  await assert.rejects(run.packFolder(path.join(dir, 'empty'), dir), /empty/); const stat = fs.promises.stat;
  t.mock.method(fs.promises, 'stat', async (f) => { if (/g\.txt$/.test(f)) throw new Error('gone'); return { size: 2e9 }; }); await assert.rejects(run.packFolder(path.join(dir), dir), /too big|gone/); assert.deepStrictEqual(await run.siblings(path.join(dir, 'g.rom')), []);
  fs.promises.stat = async (f) => (/g\.txt$/.test(f) ? { size: 2e9, isFile: () => true } : stat(f)); await assert.rejects(run.packFolder(dir, dir), /too big/); assert.deepStrictEqual(await run.siblings(game), []); t.mock.restoreAll(); fs.promises.stat = stat;
  const all = fs.promises.readdir; fs.promises.readdir = async () => [{ name: 'a', isDirectory: () => false, isFile: () => true }]; fs.promises.stat = async () => ({ size: 1 }); const yazl = require('yazl'); const add = yazl.ZipFile.prototype.addFile; yazl.ZipFile.prototype.addFile = function (_f, r) { this.addBuffer(Buffer.from('x'), r); };
  try { const z = await run.packFolder(path.parse(dir).root, dir); assert.strictEqual(path.basename(z.file), 'disk.zip'); } finally { fs.promises.readdir = all; fs.promises.stat = stat; yazl.ZipFile.prototype.addFile = add; }
});
