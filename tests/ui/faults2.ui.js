'use strict';
// The last rare turns of the main process: answers that stay away, programs that fail while they start, files that change in the middle.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Commander, until } = require('./commander.js');
const { zip } = require('../helpers/files.js');

let c;
test.before(async () => {
  c = await Commander.start({ env: { COMMANDER_TEST_NO_NET: '1', COMMANDER_UPDATE_URL: 'http://127.0.0.1:1/x?a=1', COMMANDER_SHOTS_DIR: 'none' } });
  await c.app.evaluate(({ ipcMain }) => { const undo = []; global.T = { sent: [], onSend: null, fs: need('fs'), ev: { sender: { isDestroyed: () => false, send: (ch, p) => { T.sent.push([ch, p]); if (T.onSend) T.onSend(ch, p); } } }, ask: (ch, ...a) => ipcMain._invokeHandlers.get(ch)(T.ev, ...a), swap: (o, k, f) => { const old = o[k]; undo.push([o, k, old]); o[k] = (...a) => f(old.bind(o), ...a); }, back: () => { for (const [o, k, v] of undo.splice(0).reverse()) o[k] = v; T.onSend = null; T.sent.length = 0; } }; });
});
test.after(async () => { if (c) await c.end(); });
const main = async (fn, arg) => { try { return await c.app.evaluate(fn, arg); } finally { await c.app.evaluate(() => T.back()); } };

test('packing and unpacking: links, a stop, an empty name', async () => {
  const d = c.dir({ f: { a: 'a' }, 'x.7z': 'x', out: {} }), p = (n) => path.join(d, n); fs.symlinkSync(p('out'), path.join(p('f'), 'link'), 'junction');
  assert.deepStrictEqual(await main((_e, [s, a]) => T.ask('zip:pack', { id: 1, sources: [s], archive: a }), [p('f'), p('n.zip')]), { errors: [] });
  const un = (how) => main((_e, [a, o, h]) => { T.swap(need('./sevenzip'), 'unpackAll', async (_r, _a, _d, x) => { if (h === 'kill') x.hold.kill = () => { T.killed = true; }; await T.ask('op:cancel', 2); x.cancelled(); if (h === 'throw') throw new Error('stopped'); }); return T.ask('arc:unpack', { id: 2, archive: a, destDir: o }).then((r) => [r.cancelled, r.errors, !!T.killed]); }, [p('x.7z'), p('out'), how]);
  assert.deepStrictEqual(await un(''), [true, [], false]); assert.deepStrictEqual(await un('kill'), [true, [], true]); assert.deepStrictEqual(await un('throw'), [true, [], true]);
  assert.match((await main((_e, [a, o]) => { T.swap(need('./sevenzip'), 'unpackAll', async () => { throw new Error('some trouble'); }); return T.ask('arc:unpack', { id: 2, archive: a, destDir: o }); }, [p('x.7z'), p('out')])).errors[0], /some trouble/);
  // an entry without a name between two slashes; a file of an archive is opened
  const b = await zip({ 'a/b': '', 'x/in.txt': '', 'ok.txt': 'ok' }); for (let i = -1; (i = b.indexOf('a/b', i + 1)) >= 0;) b.write('x//', i, 'latin1'); fs.writeFileSync(p('s.zip'), b); assert.deepStrictEqual((await c.call('zipList', { archive: p('s.zip'), inner: 'x' })).items.map((x) => x.name), ['in.txt']);
  assert.strictEqual(await main(({ shell }, a) => { T.swap(shell, 'openPath', async () => ''); return T.ask('zip:open', { archive: a, inner: '', name: 'ok.txt' }); }, p('s.zip')), null);
  fs.writeFileSync(p('two.zip'), await zip({ 'q/a': 'a'.repeat(50000), 'q/b': 'b'.repeat(50000) })); const r = await main((_e, [a, o]) => { T.onSend = () => T.ask('op:cancel', 3); return T.ask('zip:extract', { id: 3, archive: a, inner: 'q', names: ['a', 'b'], destDir: o, overwrite: 'all' }); }, [p('two.zip'), p('out')]); assert.strictEqual(r.cancelled, true);
});

test('files that change in the middle: comparing folders, saving, dates', async () => {
  const d = c.dir({ l: { a: 'a', b: 'b' }, r: {}, 'ro.txt': 'x' }), p = (n) => path.join(d, n); fs.symlinkSync(p('r'), path.join(p('l'), 'link'), 'junction');
  const r = await main((_e, [l, rr]) => { T.swap(T.fs.promises, 'stat', (real, f, ...a) => (/[\\/]b$/.test(f) ? Promise.reject(new Error('gone')) : real(f, ...a))); return T.ask('sync:compare', { id: 4, left: l, right: rr, subdirs: true }); }, [p('l'), p('r')]); assert.deepStrictEqual(r.rows.map((x) => x.rel), ['a']);
});

test('the update server: the first way is closed, the way of the system is open; a short break; the reason is told', async () => {
  const go = (h) => main((_e, how) => {
    const was = global.net, bad = () => { throw Object.assign(new TypeError('fetch failed'), { cause: new Error('getaddrinfo ENOTFOUND altcom.cc') }); }, good = { ok: true, json: async () => ({ version: '99.1' }) };
    let n = 0;
    global.net = async () => (++n === 2 && how === 'break' ? good : bad());
    global.systemNet = async () => (how === 'system' ? good : bad());
    return T.ask('update:check').finally(() => { global.net = was; global.systemNet = null; }).then((r) => [r, n]);
  }, h);
  const [sys, one] = await go('system'); assert.deepStrictEqual([sys.newer, one], [true, 1]);
  const [brk, two] = await go('break'); assert.deepStrictEqual([brk.newer, two], [true, 2]);
  assert.strictEqual((await go('closed'))[0].error, 'getaddrinfo ENOTFOUND altcom.cc');
});

test('the update server: no answer, two answers', async () => {
  const check = (how) => main((_e, h) => { const was = global.net; global.net = async (u) => { T.url = u; if (h === 'abort') throw Object.assign(new Error('x'), { name: 'AbortError' }); if (h === 'text') return { ok: true, json: async () => ({ version: '99.1' }) }; throw new Error('no net'); }; return T.ask('update:check').finally(() => { global.net = was; }).then((r) => [r, T.url]); }, how);
  assert.match((await check('abort'))[0].error, /did not answer/); const [r, url] = await check(''); assert.match(r.error, /no net/); assert.match(url, /\?a=1&t=/); assert.strictEqual((await check('text'))[0].newer, true);
  assert.match((await main(({ app }) => { let n = 0; T.swap(app, 'getVersion', () => { if (++n < 3) throw new Error('no version'); return '1'; }); return T.ask('update:check').catch((e) => ({ error: e.message })); })).error, /no version/);
});

test('programs: a console, an editor, the disks asked twice, a window that is gone', async () => {
  const d = c.dir({ 'a.txt': '' }); assert.strictEqual(await main(({ BrowserWindow }) => { T.swap(BrowserWindow, 'fromWebContents', () => null); return T.ask('debug:shot', 'x'); }), false);
  assert.strictEqual((await main((_e, f) => { T.swap(need('fs').promises, 'stat', (real, ...a) => real(...a)); return T.ask('editor:open', { exe: 'C:\\none\\ed.exe', file: f }); }, path.join(d, 'a.txt'))).ok === true, false);
  await Promise.all([c.call('drives'), c.call('drives')]); await until('the disks', async () => (await c.call('drives')).length > 0);
});

test('old temporary folders are removed at the start, new ones stay', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-tmp-')); t.after(() => fs.rmSync(tmp, { recursive: true, force: true })); for (const n of ['commander-pack-old', 'commander-pack-new', 'other']) fs.mkdirSync(path.join(tmp, n)); const old = new Date(Date.now() - 9e6); for (const n of ['commander-pack-old', 'other']) fs.utimesSync(path.join(tmp, n), old, old);
  const x = await Commander.start({ env: { TEMP: tmp, TMP: tmp } }); try { await until('removed', () => !fs.existsSync(path.join(tmp, 'commander-pack-old'))); assert.ok(fs.existsSync(path.join(tmp, 'commander-pack-new')) && fs.existsSync(path.join(tmp, 'other'))); } finally { await x.end(); }
});
