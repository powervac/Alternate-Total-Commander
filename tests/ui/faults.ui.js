'use strict';
// What can go wrong in the main process: files that cannot be read while they are copied, archives that are damaged inside, a stop in the middle, programs that are not there.
// The calls are made inside the main process; one part of the system is replaced for the time of a call.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { path7za } = require('7zip-bin');
const { execFileSync } = require('child_process');
const { Commander, until } = require('./commander.js');
const { zip } = require('../helpers/files.js');
const { sshServer } = require('../helpers/sshserver.js');

let c;
const env = { COMMANDER_TEST_NO_NET: '1', COMMANDER_UPDATE_URL: '', COMMANDER_PLUGINS_URL: '', COMMANDER_DEBUG_FIT: '1', COMMANDER_DEBUG: '1' };
/** in the main process: T.ask(channel, ...) with a sender of the test, T.swap(object, name, function) until T.back() */
const tools = async (x) => x.app.evaluate(({ ipcMain }) => {
  const undo = [];
  global.T = {
    sent: [], gone: false, onSend: null,
    ev: { sender: { isDestroyed: () => T.gone, send: (ch, p) => { T.sent.push([ch, p]); if (T.onSend) T.onSend(ch, p); } } },
    ask: (ch, ...a) => ipcMain._invokeHandlers.get(ch)(T.ev, ...a),
    swap: (o, k, f) => { const old = o[k]; undo.push([o, k, old]); o[k] = (...a) => f(old.bind(o), ...a); },
    set: (o, k, v) => { undo.push([o, k, o[k]]); o[k] = v; },
    back: () => { for (const [o, k, v] of undo.splice(0).reverse()) { if (v === undefined) delete o[k]; else o[k] = v; } T.onSend = null; T.gone = false; T.sent.length = 0; },
    stopAt: (id) => { T.onSend = () => T.ask('op:cancel', id); }, fail: (code = 'EIO') => Object.assign(new Error('broken disk'), { code }),
    fs: need('fs'),
  };
});
const main = async (fn, arg) => { try { return await c.app.evaluate(fn, arg); } finally { await c.app.evaluate(() => T.back()); } };
test.before(async () => { c = await Commander.start({ env }); await tools(c); });
test.after(async () => { if (c) await c.end(); });

test('copying: stopped between two files, the window is gone, the source cannot be deleted', async () => {
  const d = c.dir({ a: 'a'.repeat(9), b: 'b', out: {}, out2: {}, out3: {} }), p = (n) => path.join(d, n);
  const op = (o) => main(({}, x) => { if (x.gone) T.gone = true; if (x.stop) T.stopAt(1); if (x.rm) { T.swap(T.fs.promises, 'rename', () => Promise.reject(T.fail('EXDEV'))); T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); } return T.ask('op:run', { id: 1, rename: null, overwrite: 'all', ...x }); }, o);
  const r = await op({ kind: 'copy', sources: [p('a'), p('b')], destDir: p('out'), stop: true }); assert.strictEqual(r.cancelled, true); assert.deepStrictEqual(fs.readdirSync(p('out')).includes('b'), false);
  assert.deepStrictEqual((await op({ kind: 'copy', sources: [p('b')], destDir: p('out2'), gone: true })).errors, []);
  assert.match((await op({ kind: 'move', sources: [p('b')], destDir: p('out3'), rm: true })).errors[0], /b: broken disk/); assert.ok(fs.existsSync(p('b')));
});

test('a new zip: a file that cannot be read, stopped, the disk is full', async () => {
  const d = c.dir({ f: { a: 'a', bad: 'b'.repeat(200000) } }), a = path.join(d, 'x.zip');
  const pack = (how) => main(({}, [f, archive, h]) => {
    if (h === 'read') T.swap(T.fs, 'createReadStream', (real, n, o) => { const s = real(n, o); if (/bad$/.test(n)) setImmediate(() => s.destroy(T.fail())); return s; });
    if (h === 'stop') T.stopAt(2); if (h === 'full') { T.swap(T.fs.promises, 'rename', () => Promise.reject(T.fail())); T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); } if (h === 'gone') T.gone = true;
    return T.ask('zip:pack', { id: 2, sources: [f], archive });
  }, [path.join(d, 'f'), a, how]);
  assert.match((await pack('read')).errors[0], /bad: broken disk/); assert.deepStrictEqual(await pack('stop'), { cancelled: true, errors: [] }); assert.deepStrictEqual(fs.readdirSync(d), ['f']);
  assert.match((await pack('full')).errors[0], /broken disk/); fs.rmSync(a + '.part'); assert.deepStrictEqual(await pack('gone'), { errors: [] });
  // the same when an archive is changed
  const change = (how) => main(({}, [abs, archive, h]) => { if (h === 'read') T.swap(T.fs, 'createReadStream', (real, n, o) => { const s = real(n, o); if (/bad$/.test(n)) setImmediate(() => s.destroy(T.fail())); return s; }); if (h === 'stop') T.stopAt(3); if (h === 'full') { T.swap(T.fs.promises, 'rename', () => Promise.reject(T.fail())); T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); } return T.ask('zip:modify', { id: 3, archive, add: [{ abs, rel: 'new/bad' }] }); }, [path.join(d, 'f', 'bad'), a, how]);
  const before = fs.readFileSync(a); assert.match((await change('read')).errors[0], /broken disk/); assert.strictEqual((await change('stop')).cancelled, true); assert.match((await change('full')).errors[0], /broken disk/); assert.ok(before.equals(fs.readFileSync(a))); assert.deepStrictEqual(fs.readdirSync(d).sort(), ['f', 'x.zip', 'x.zip.part']);
});

test('zip archives that are damaged inside', async () => {
  const big = require('crypto').randomBytes(3000000); const good = await zip({ 'one.txt': 'one'.repeat(500), 'two.txt': 'two'.repeat(500), 'big.bin': big, 'd/qq/z': '1' }), d = c.dir({}), out = path.join(d, 'out');
  const file = (name, change) => { const b = Buffer.from(good); change(b); fs.writeFileSync(path.join(d, name), b); return path.join(d, name); };
  const at = (n) => good.indexOf(n), head = file('head.zip', (b) => { b[at('one.txt') - 30] = 0; }), body = file('body.zip', (b) => { const i = at('two.txt'); const n = i + 7 + b.readUInt16LE(i - 2); b.fill(0xff, n, n + 8); }), slash = file('slash.zip', (b) => { for (let i = -1; (i = b.indexOf('d/qq/z', i + 1)) >= 0;) b.write('d//qq/', i); }), fine = file('fine.zip', () => 0);
  const ask = (ch, o, how) => main(({}, [k, x, h]) => { if (h === 'stop') T.stopAt(4); if (h === 'rm') T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); return T.ask(k, { id: 4, ...x }); }, [ch, o, how]);
  // changing it takes the packed bytes out and in again
  for (const f of [head, body]) { const r = await ask('zip:modify', { archive: f, mkdirs: ['n'] }); assert.strictEqual(r.errors.length, 1, f); assert.ok(!fs.existsSync(f + '.part')); }
  assert.deepStrictEqual(await ask('zip:modify', { archive: fine, mkdirs: ['n'] }), { errors: [] });
  const names = ['one.txt', 'two.txt', 'big.bin']; for (const [f, how] of [[head], [body, 'rm'], [body]]) assert.strictEqual((await ask('zip:extract', { archive: f, inner: '', names, destDir: out, overwrite: 'all' }, how)).errors.length, 1);
  assert.strictEqual((await ask('zip:extract', { archive: fine, inner: '', names, destDir: path.join(d, 'out2'), overwrite: 'all' }, 'stop')).cancelled, true);
  assert.match((await ask('zip:extract', { archive: fine, inner: '', names: ['one.txt'], rename: '..', destDir: out, overwrite: 'all' })).errors[0], /unsafe path/); assert.match(await ask('zip:open', { archive: head, inner: '', name: 'one.txt' }), /./);
  assert.deepStrictEqual((await ask('zip:list', { archive: slash, inner: 'd' })).items.map((i) => i.name).sort(), ['qq']);
  // the search inside
  const find = (text, how) => main(({}, [dir, t, h]) => { if (h) T.stopAt(5); return T.ask('search:run', { id: 5, params: { roots: [dir], masks: '*', depth: -1, archives: true, text: t, t: { utf8: true, ansi: true } } }).then((r) => [r.cancelled, T.sent.flatMap((x) => (x[1].items || []).map((i) => i.name))]); }, [d, text, how]);
  assert.strictEqual((await find('twotwo'))[1].filter((n) => n === 'two.txt').length, 3); assert.strictEqual((await find('', true))[0], true);
});

test('7z: names out of the target folder, a password forgotten, stopped, a missing file', async () => {
  const d = c.dir({ a: 'a', b: 'bbb', out: {} }), z = path.join(d, 'x.7z'), l = path.join(d, 'l.7z'); execFileSync(path7za, ['a', z, 'a', 'b'], { cwd: d }); execFileSync(path7za, ['a', '-pgeheim', l, 'b', 'a'], { cwd: d });
  const ex = (o, how) => main(({}, [x, h]) => { if (h === 'pw') need('./sevenzip').setPassword(x.archive, 'wrong'); if (h === 'stop') T.swap(need('./sevenzip'), 'extract', (real, ...a) => { T.ask('op:cancel', 6); return real(...a); }); if (h === 'rm') T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); return T.ask(x.ch || 'zip:extract', { id: 6, inner: '', destDir: x.out, ...x }); }, [{ out: path.join(d, 'out'), ...o }, how]);
  for (const n of ['../a', '/a', 'zz']) assert.deepStrictEqual((await ex({ archive: z, names: [n] })).errors, [n + ': not found in archive']); assert.deepStrictEqual((await ex({ archive: z, names: ['a'], rename: 'n' }, 'rm')).errors, []); assert.ok(fs.existsSync(path.join(d, 'out', 'n')));
  assert.strictEqual((await ex({ archive: z, names: ['a'] }, 'stop')).cancelled, true); assert.strictEqual((await ex({ archive: path.join(d, 'no.7z'), names: ['a'] })).errors.length, 1);
  assert.match(await ex({ ch: 'zip:open', archive: z, name: 'zz' }), /not found in archive/); assert.match(await ex({ ch: 'zip:open', archive: path.join(d, 'no.7z'), name: 'a' }), /./);
  const list = await ex({ ch: 'zip:list', archive: l }); assert.strictEqual(list.needPassword, true); await ex({ ch: 'zip:list', archive: l }, 'pw'); assert.match((await ex({ archive: l, names: ['a'] }, 'pw')).errors[0], /wrong password/); assert.match(await ex({ ch: 'zip:open', archive: l, name: 'a' }, 'pw'), /wrong password/);
});

test('7z: copying out of it tells how far it is, and Cancel stops 7za at once', async () => {
  const text = require('crypto').randomBytes(24e6).toString('base64'), d = c.dir({ in: { big: text, small: 'x' } }), z = path.join(d, 'x.7z'); execFileSync(path7za, ['a', '-m0=PPMd', '-mx=1', z, 'in'], { cwd: d });
  const go = (out, stop) => main(async ({}, [archive, destDir, s]) => {
    await T.ask('zip:list', { archive, inner: '' }); const p = [];
    T.onSend = (ch, x) => { if (ch !== 'op:progress') return; p.push(x); if (s === 'first' || (s && x.done > 0)) T.ask('op:cancel', 8); };
    return { r: await T.ask('zip:extract', { id: 8, archive, inner: 'in', names: ['big', 'small'], destDir, overwrite: 'all' }), p };
  }, [z, path.join(d, out), stop]);
  const all = await go('all'); assert.deepStrictEqual(all.r, { errors: [], cancelled: false, skipped: 0 }); assert.strictEqual(fs.statSync(path.join(d, 'all', 'big')).size, text.length);
  assert.deepStrictEqual([all.p[0].from, all.p[0].to, all.p[0].total], [z, path.join(d, 'all'), text.length + 1]);
  const done = all.p.map((x) => x.done); assert.ok(done.some((n) => n > 0 && n < text.length * 0.9), 'between the start and the end: ' + done); assert.deepStrictEqual(done, [...done].sort((a, b) => a - b), 'never back');
  for (const stop of ['first', 'middle']) {
    const x = await go(stop, stop); assert.deepStrictEqual(x.r, { errors: [], cancelled: true, skipped: 0 }); assert.ok(x.p.at(-1).done < text.length * 0.9, 'not unpacked to the end'); assert.ok(!fs.existsSync(path.join(d, stop)), 'nothing was copied');
  }
});

test('rar: WinRAR packs, warns, fails, is stopped, is not there', async () => {
  const d = c.dir({ a: 'a' }); const go = (o) => main(({}, [cwd, x]) => { const { EventEmitter } = need('events');
    global.fakeSpawn = (exe, args) => { if (!/Rar\.exe$/i.test(exe)) return null; T.args = args; const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => { p.emit('close', 255); throw T.fail(); }; setImmediate(() => { p.stdout.emit('data', '10% 55%'); p.stdout.emit('data', 'x'.repeat(5000)); if (x.err) p.stderr.emit('data', x.err); if (x.error) p.emit('error', T.fail()); else if (!x.stop) p.emit('close', x.code); }); return p; };
    const stat = T.fs.statSync; T.swap(T.fs, 'statSync', (_r, f, ...a) => (/Rar\.exe$/i.test(f) ? { isFile: () => !x.none } : stat(f, ...a))); if (x.stop) T.stopAt(7); return T.ask('arc:pack', { id: 7, kind: 'rar', cwd, names: ['a'], archive: cwd + '\\x.rar', ...x }).then((r) => [r, T.args]); }, [d, o]);
  const [ok, args] = await go({ code: 0, level: 9, password: 'p' }); assert.deepStrictEqual(ok.errors, []); assert.ok(args.includes('-m5') && args.includes('-hpp') && args.at(-1) === 'a'); assert.deepStrictEqual((await go({ code: 0 }))[1].slice(0, 4), ['a', '-r', '-y', '-idcd']);
  assert.match((await go({ code: 1 }))[0].errors[0], /Not everything was packed: some files/); assert.match((await go({ code: 1, err: 'a is locked' }))[0].errors[0], /a is locked/); assert.match((await go({ code: 3 }))[0].errors[0], /code 3/); assert.match((await go({ code: 3, err: 'one\ntwo\nthree' }))[0].errors[0], /two three/); assert.match((await go({ error: true }))[0].errors[0], /broken disk/);
  assert.strictEqual((await go({ stop: true }))[0].cancelled, true); await main(() => { fakeSpawn = null; });
});

test('the editor and the viewer: the file system refuses', async () => {
  const d = c.dir({ 'ro.txt': 'old' }), f = path.join(d, 'ro.txt'); fs.chmodSync(f, 0o444);
  assert.match((await main(({}, file) => { T.swap(T.fs.promises, 'stat', () => Promise.reject(T.fail('EPERM'))); return T.ask('file:write', { file, data: [1] }); }, f)).error, /broken disk/);
  assert.match((await main(({}, file) => { for (const k of ['rename', 'rm', 'realpath']) T.swap(T.fs.promises, k, () => Promise.reject(T.fail())); let n = 0; T.swap(T.fs.promises, 'chmod', (real, ...a) => (++n < 3 ? real(...a) : Promise.reject(T.fail()))); return T.ask('file:write', { file, data: [1], overwriteReadOnly: true }); }, f)).error, /broken disk/);
  assert.deepStrictEqual(await main(({}, file) => { let n = 0; T.swap(T.fs.promises, 'chmod', (real, ...a) => (++n < 3 ? real(...a) : Promise.reject(T.fail()))); return T.ask('file:write', { file, data: [65], overwriteReadOnly: true }); }, f), { ok: true }); assert.strictEqual(fs.readFileSync(f, 'utf8'), 'A');
  // it became shorter while it was read
  assert.strictEqual((await main(({}, file) => { T.swap(T.fs.promises, 'stat', () => Promise.resolve({ isFile: () => true, size: 100, mtimeMs: 1 })); return T.ask('view:read', { file, max: 50 }).then((r) => r.data.length); }, f)), 1);
});

test('servers: no answer, stopped, a file that is only in the cloud', async () => {
  const d = c.dir({ up: { a: 'a', b: 'b' }, 'one.txt': 'x' }), run = (fn, arg) => main(fn, arg);
  await run(() => { const S = need('./synology').Syno.prototype; global.server = { list: async () => [], logout: async () => {}, mkdir: async () => {}, upload: async () => {}, download: async (_r, to) => { T.fs.writeFileSync(to, 'x'); } }; for (const k of ['connect', 'list', 'logout', 'mkdir', 'upload', 'download', 'thumbnail']) S[k] = (...a) => (k === 'connect' ? Promise.resolve() : server[k] ? server[k](...a) : Promise.reject(new Error('no'))); return T.ask('nas:connect', { id: 's', user: 'u' }); });
  assert.deepStrictEqual(await run(() => T.ask('nas:ping', { id: 's' })), { ok: true }); assert.match((await run(() => { T.swap(need('./volumes'), 'within', async () => false); return T.ask('nas:ping', { id: 's' }); })).error, /does not answer/); assert.deepStrictEqual(await run(() => T.ask('nas:disconnect')), { ok: true });
  const get = (how) => run(({}, [destDir, h]) => { const it = (name, isDir) => ({ name, isDir, size: 0, mtime: 1 }); T.swap(server, 'list', async (_r, p) => { if (h === 'plan') T.ask('op:cancel', 8); return p ? [] : [it('x'), it('y')]; }); if (h === 'load') T.swap(server, 'download', async () => { T.ask('op:cancel', 8); throw new Error('x'); }); if (h === 'busy') T.swap(server, 'download', async () => { T.pong = await T.ask('nas:ping', { id: 'none' }); T.ask('op:cancel', 8); }); if (h === 'bad') { T.swap(server, 'download', async () => { throw T.fail(); }); T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); } if (h === 'time') T.swap(T.fs.promises, 'utimes', () => Promise.reject(T.fail())); return T.ask('nas:download', { id: 's', jobId: 8, base: '', destDir, overwrite: 'all', items: [it('d', true), it('e')] }).then((r) => [r, T.pong]); }, [path.join(d, 'got-' + how), how]);
  for (const h of ['plan', 'load']) assert.strictEqual((await get(h))[0].cancelled, true, h); assert.strictEqual((await get('bad'))[0].errors.length, 1); await get('busy'); assert.deepStrictEqual((await get('time'))[0].errors, []);
  await run(() => { server.download = async (_r, to, o) => { T.fs.writeFileSync(to, 'x'); if (o && o.onReq) o.onReq({ destroy: () => { T.ended = true; } }); if (o && o.onData) o.onData(1); }; }); assert.deepStrictEqual((await get('time'))[0].errors, []);
  const put = (how) => run(({}, [src, h]) => { T.swap(server, 'upload', async (_a, _b, _c, _d, o) => { if (o) { o.onReq({ destroy() {} }); o.onData(1); } if (h === 'stop') T.ask('op:cancel', 9); if (h === 'cloud') throw Object.assign(new Error('UNKNOWN: unknown error, read'), { code: 'UNKNOWN', syscall: 'read' }); if (h) throw T.fail(); T.ask('op:cancel', 9); }); return T.ask('nas:upload', { id: 's', jobId: 9, sources: [src], destPath: '/' }); }, [path.join(d, 'up'), how]);
  assert.match((await put('cloud')).errors[0], /kept only in the cloud/); assert.strictEqual((await put('stop')).cancelled, true); assert.strictEqual((await put('')).cancelled, true); assert.strictEqual((await put('x')).errors.length, 2);
  assert.match((await run(() => T.ask('ftp:connect', { id: 'f' }))).error, /./);
  // a sound that is converted from its beginning
  assert.strictEqual(await run(async ({}, file) => { const { EventEmitter } = need('events'), { PassThrough } = need('stream'); T.swap(need('./transcode'), 'probe', async () => ({ hasAudio: true })); T.swap(need('./transcode'), 'available', () => true); T.swap(need('./transcode'), 'start', (_r, _i, _p, at) => { const p = new EventEmitter(); p.stdout = new PassThrough(); p.stderr = new EventEmitter(); p.kill = () => { T.killed = at; }; setImmediate(() => { p.stderr.emit('data', 'x'); p.stdout.end('sound'); }); return p; }); const m = await T.ask('media:prepare', { kind: 'file', value: file }); if (m.error) return m.error; return await new Promise((ok) => need('http').get(m.url, (r) => { let t = ''; r.on('data', (x) => { t += x; }).on('end', () => ok(t)); })); }, path.join(d, 'one.txt')), 'sound');
});

test('the trusted hosts of SSH without a file for tests, without a window', async () => {
  const s = await sshServer(c.dir({ home: {} }));
  try {
    const r = await main(({ BrowserWindow, dialog }, port) => { const w = BrowserWindow.getAllWindows()[0]; T.set(w, 'isDestroyed', () => true); T.swap(dialog, 'showMessageBox', async (_r, parent) => { T.parent = parent; return { response: 0 }; }); T.set(process.env, 'COMMANDER_KNOWN_HOSTS', ''); return T.ask('ssh:connect', { id: 'h', host: '127.0.0.1', port, user: 'user', pass: 'secret' }).then((x) => [x.ok, T.parent === undefined]); }, s.port);
    assert.deepStrictEqual(r, [true, true]); assert.ok(fs.existsSync(path.join(c.home, 'profile', 'known_hosts.json'))); await main(() => T.ask('nas:disconnect', { id: 'h' }));
  } finally { await s.close(); }
});

test('keys of the services, the address of the site, an answer that takes too long', async () => {
  const kd = (o) => main(({}, x) => { const read = T.fs.readFileSync; T.swap(T.fs, 'readFileSync', (_r, f, ...a) => { if (/main[\\/]oauth-defaults\.json$/.test(f)) return JSON.stringify(x.own || {}); if (/oauth-defaults\.json$/.test(f)) return '{}'; return read(f, ...a); }); if (x.late) { const t = global.setTimeout; T.set(global, 'setTimeout', (f, ms, ...a) => t(f, ms >= 5000 ? 0 : ms, ...a)); } global.net = (_u, op) => new Promise((ok, no) => { if (!x.late) return ok({ ok: false }); op.signal.addEventListener('abort', () => no(Object.assign(new Error('stopped'), { name: 'AbortError' }))); }); return T.ask(x.ch || 'cloud:defaults', x.arg || {}); }, o);
  assert.deepStrictEqual(await kd({ own: { dropbox: { appKey: 'k' } } }), { dropbox: { appKey: 'k' } }); assert.deepStrictEqual(await kd({}), {}); assert.deepStrictEqual(await kd({ late: true }), {});
  assert.match((await kd({ ch: 'update:check', late: true })).error, /did not answer/); assert.match((await kd({ ch: 'update:install', late: true, arg: { info: { win: { url: 'https://altcom.cc/a.exe' } } } })).error, /did not answer/); await main(() => { net = null; });
});

test('updates on every system', async () => {
  const ver = await main(() => T.ask('app:version')), down = c.dir(), body = 'program';
  const go = (ch, platform, x, how = {}) => main(({ app }, [k, p, a, h, dir]) => {
    const old = process.platform; Object.defineProperty(process, 'platform', { value: p }); if (h.image) T.set(process.env, 'APPIMAGE', dir + "/it's.AppImage"); global.net = async (u) => { T.urls = [...(T.urls || []), u]; if (h.throws) throw (h.throws === 'x' ? undefined : new Error(h.throws)); if (k === 'update:check') return { ok: true, json: async () => a }; return { ok: true, status: 200, headers: { get: () => null }, body: need('stream').Readable.from([Buffer.from('prog'), Buffer.from('ram')]) }; };
    T.swap(app, 'getPath', (real, n) => (n === 'downloads' ? dir : real(n))); T.swap(app, 'quit', () => { T.quits = (T.quits || 0) + 1; }); if (h.badrm) T.swap(T.fs.promises, 'chmod', () => Promise.reject(T.fail())); started.length = 0;
    return T.ask(k, a).then((r) => new Promise((ok) => setTimeout(() => ok({ r, urls: T.urls, quits: T.quits, started: started.slice() }), h.wait || 0))).finally(() => { Object.defineProperty(process, 'platform', { value: old }); net = null; T.urls = undefined; T.quits = 0; });
  }, [ch, platform, x, how, down]);
  for (const [p, info] of [['win32', { winPortable: { version: '99.1' } }], ['darwin', { mac: { version: '99.1' } }], ['linux', { linux: { version: '99.1' } }]]) { const { r, urls } = await go('update:check', p, { version: '1', ...info }); assert.deepStrictEqual([r.latest, r.newer], ['99.1', true]); assert.match(urls[0], /^https:\/\/altcom\.cc\/latest\.json\?t=/); assert.strictEqual((await go('update:check', p, { version: ver })).r.newer, false); }
  assert.strictEqual((await go('update:check', 'aix', { version: '0.0.1' })).r.newer, false); assert.match((await go('update:check', 'win32', {}, { throws: 'no net' })).r.error, /no net/); assert.match((await go('update:check', 'win32', { version: '' })).r.error, /did not answer/);
  const url = 'https://example.org/file';
  let u = await go('update:install', 'linux', { info: { linux: { url } } }); assert.match(u.r.saved, /Commander-new-x86_64\.AppImage$/); assert.strictEqual(fs.readFileSync(u.r.saved, 'utf8'), body);
  u = await go('update:install', 'linux', { info: { linux: { url, size: 7 } } }, { image: true, badrm: true, wait: 600 }); assert.deepStrictEqual([u.r, u.quits, u.started[0][0]], [{ ok: true }, 1, 'sh']); assert.match(u.started[0][1][1], /it'\\''s\.AppImage/);
  u = await go('update:install', 'win32', { info: { winPortable: { url } } }); assert.match(u.r.saved, /Commander-Portable-new\.exe$/); assert.strictEqual((await go('update:install', 'win32', { info: { winPortable: { url: 'https://altcom.cc/x' } } }, { throws: 'gone' })).r.error, 'gone');
  assert.match((await go('update:install', 'aix', {})).r.error, /Windows, macOS and Linux only/); assert.match((await main(() => { T.set(process.env, 'PORTABLE_EXECUTABLE_FILE', ''); return T.ask('update:install'); }).catch((e) => ({ error: e.message }))).error, /./);
  assert.match((await main(() => { const o = {}; Object.defineProperty(o, 'win', { get() { throw T.fail(); } }); return T.ask('update:install', { info: o }); })).error, /broken disk/);
});

test('folders are compared: a file that goes away, a stop; copying between them', async () => {
  const d = c.dir({ l: { a: '12', b: '1', s: { x: 'x' } }, r: { a: '123', c: 'c' } }), [left, right] = [path.join(d, 'l'), path.join(d, 'r')]; fs.utimesSync(path.join(left, 'a'), 1, 1);
  const cmp = (how) => main(({}, [l, r, h]) => { const st = T.fs.promises.stat; if (h === 'gone') T.swap(T.fs.promises, 'stat', (_o, f) => (/b$/.test(f) ? Promise.reject(T.fail()) : st(f))); if (h === 'size') T.swap(T.fs.promises, 'stat', async (_o, f) => { const s = await st(f); return { isDirectory: () => s.isDirectory(), size: 5, mtimeMs: s.mtimeMs }; }); if (h === 'stop') T.stopAt(10); if (h === 'late') T.swap(T.fs.promises, 'readdir', async (real, ...a) => { const x = await real(...a); if (/r$/.test(a[0])) setImmediate(() => T.ask('op:cancel', 10)); return x; }); if (h === 'throw') T.onSend = () => { throw T.fail(); }; return T.ask('sync:compare', { id: 10, left: l, right: r, subdirs: true, byContent: true }); }, [left, right, how]);
  assert.ok(!(await cmp('gone')).rows.some((r) => r.rel === 'b')); assert.strictEqual((await cmp('size')).rows.find((r) => r.rel === 'a').state, 'newerR'); assert.strictEqual((await cmp('stop')).cancelled, true); assert.strictEqual((await cmp('late')).cancelled, true); assert.match((await cmp('throw')).error, /broken disk/);
  assert.match((await main(({}, [l, r]) => { T.swap(T.fs.promises, 'open', () => Promise.reject(T.fail())); return T.ask('sync:run', { id: 11, left: l, right: r, actions: [{ rel: 'b', dir: 'R', isDir: false }] }); }, [left, right])).errors[0], /broken disk/);
});

test('other programs: lists of Linux systems, network drives, disks; the clouds of the user', async () => {
  const d = c.dir({ L: { Dropbox: { 'info.json': JSON.stringify({ personal: { path: '' }, business: { path: '' } }) } }, A: {}, box: {}, work: {}, H: { Library: { CloudStorage: { 'GoogleDrive-me': { 'My Drive': {} }, 'GoogleDrive-two': {}, other: {} } } } }); fs.writeFileSync(path.join(d, 'L', 'Dropbox', 'info.json'), JSON.stringify({ personal: { path: path.join(d, 'box') }, business: { path: path.join(d, 'work') }, no: null }));
  const places = await main(async ({}, dir) => {
    programs['wsl.exe'] = () => ({ out: Buffer.from('\ufeffUbuntu\r\ndocker-desktop\r\nEmpty\r\n', 'utf16le') }); T.swap(T.fs.promises, 'readdir', (real, p, ...a) => (/Ubuntu.home$/.test(p) ? Promise.resolve([{ name: 'me', isDirectory: () => true }, { name: 'f', isDirectory: () => false }]) : /^..wsl/.test(p) ? Promise.reject(T.fail()) : real(p, ...a))); T.set(process.env, 'LOCALAPPDATA', dir + '\\L'); T.set(process.env, 'APPDATA', dir + '\\A'); T.swap(need('os'), 'homedir', () => dir + '\\H');
    await T.ask('places:list'); await new Promise((r) => setTimeout(r, 100)); const l = await T.ask('places:list'); T.set(process.env, 'LOCALAPPDATA', ''); T.set(process.env, 'APPDATA', ''); await T.ask('places:list'); T.noini = await T.ask('hotlist:importTC'); programs = {}; return l; }, d);
  const names = places.map((x) => x.label); for (const n of process.platform === 'win32' ? ['Dropbox', 'Dropbox (business)', 'Google Drive (me)', 'Google Drive (two)', 'WSL: Ubuntu (me)', 'WSL: Ubuntu', 'WSL: Empty'] : []) assert.ok(names.includes(n), n + ' in ' + names); assert.ok(!names.some((n) => /docker/.test(n))); assert.deepStrictEqual(await main(() => T.noini), { items: [], file: null });
  if (process.platform === 'win32') assert.ok(Array.isArray(await main(async () => { programs.net = () => ({ out: Buffer.from('OK  Z:  \\\\srv\\share  Microsoft\r\n') }); programs['powershell.exe'] = () => ({ out: 'C:|2|Disk\r\n' }); const a = T.ask('drives:list'), b = T.ask('drives:list'); await b; return await a; }).finally(() => c.app.evaluate(() => { programs = {}; }))));
  assert.strictEqual(await main(({ app }) => { T.swap(app, 'getFileIcon', () => Promise.reject(T.fail())); return T.ask('icon:get', 'x'); }), null); assert.match(await main(() => { fakeSpawn = () => { throw T.fail(); }; return T.ask('cmd:run', { cmd: 'x', cwd: 'C:\\' }).finally(() => { fakeSpawn = null; }); }).catch((e) => e.message), /./);
});

test('pictures: HEIC through the system, through ffmpeg, not at all; small pictures of files', async () => {
  const d = c.dir({ 'x.heic': 'no picture', 'j.jpg': 'x', out: {} }), f = path.join(d, 'x.heic');
  const view = (how, ch = 'heic:view', a = {}) => main(({ nativeImage }, [file, h, k, o]) => {
    const pic = nativeImage.createFromBitmap(need('buffer').Buffer.alloc(20 * 40 * 4, 90), { width: 20, height: 40 }), jpg = pic.toJPEG(50), heic = need('./heic');
    T.swap(nativeImage, 'createThumbnailFromPath', () => (h === 'system' ? Promise.resolve(pic) : h === 'empty' ? Promise.resolve(nativeImage.createEmpty()) : Promise.reject(T.fail()))); if (h === 'ffmpeg' || h === 'badpng') { programs[need('path').basename(need('ffmpeg-static'))] = (args) => { if (h === 'ffmpeg') T.fs.writeFileSync(args.at(-1), pic.toPNG()); return {}; }; T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); }
    if (h === 'none') T.swap(T.fs, 'existsSync', () => false); if (h === 'nomodule') { const m = need('module')._cache; const key = Object.keys(m).find((x) => /ffmpeg-static[\\/]index\.js$/.test(x)); T.set(m[key], 'exports', null); } if (h === 'jpeg') { T.swap(heic, 'readHeic', async () => jpg); T.swap(heic, 'sniff', () => 'jpeg'); } if (h === 'stop') T.swap(heic, 'readHeic', async (...x) => { T.ask('op:cancel', 12); return need('buffer').Buffer.from(jpg); }); if (h === 'stopfail') T.swap(heic, 'readHeic', async () => { T.ask('op:cancel', 12); throw T.fail(); }); if (h === 'held') T.swap(heic, 'toHeicFile', async (_r, _f, _t, { hold }) => { hold.kill = () => { T.killed = true; }; T.ask('op:cancel', 12); throw T.fail(); }); if (h === 'raw') T.swap(heic, 'readHeic', async () => need('buffer').Buffer.from('GIF89a')); if (h === 'time') T.swap(T.fs.promises, 'utimes', () => Promise.reject(T.fail()));
    return T.ask(k, { file, max: 10, size: 10, key: h + k, ...o }).finally(() => { programs = {}; });
  }, [f, how, ch, a]);
  for (const h of ['system', 'ffmpeg']) assert.ok(!(await view(h)).error, h); for (const h of ['empty', 'badpng', 'none', 'nomodule', 'x']) assert.ok((await view(h)).error, h);
  assert.match(await view('system', 'thumb:get'), /^data:image/); assert.match(await view('jpeg', 'thumb:get'), /^data:image/); assert.strictEqual(await view('x', 'thumb:get'), null);
  const conv = (h, files, out = h) => view(h, 'heic:convert', { id: 12, files, destDir: path.join(d, 'out', out), quality: 80 }); assert.deepStrictEqual((await conv('jpeg', [f])).errors, []); assert.ok(fs.existsSync(path.join(d, 'out', 'jpeg', 'x.jpg'))); assert.deepStrictEqual((await conv('system', [f])).errors, []);
  for (const h of ['stop', 'stopfail']) assert.strictEqual((await conv(h, [f, f])).cancelled, true); assert.strictEqual((await conv('held', [path.join(d, 'j.jpg'), f])).cancelled, true); assert.match((await conv('raw', [f])).errors[0], /x\.heic/); assert.deepStrictEqual((await conv('time', [f])).errors.length, 1);
  assert.ok((await main(({}, x) => T.ask('heic:convert', { id: 12, files: [], destDir: x }), f)).errors.length);
  // pictures on a server: what the service cannot show is loaded, but only when it is small
  const far = (how, a = {}) => main(({ nativeImage }, [h, o]) => { const make = (w, y) => nativeImage.createFromBitmap(need('buffer').Buffer.alloc(w * y * 4, 90), { width: w, height: y }).toPNG(); server.thumbnail = async () => (h === 'high' ? make(20, 40) : h === 'wide' ? make(40, 20) : null); server.download = async (_r, to) => { T.fs.writeFileSync(to, make(4, 4)); }; T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); return T.ask('thumb:remote', { id: 's', path: '/a.png', size: 10, key: 'r' + h + JSON.stringify(o), ...o }); }, [how, a]);
  for (const h of ['high', 'wide', 'load']) assert.match(await far(h), /^data:image/); assert.match(await far('small', { fsize: 100 }), /^data:/); assert.strictEqual(await far('big', { fsize: 1e9 }), null); assert.strictEqual(await far('heic', { path: '/a.heic', fsize: 1e9 }), null); await far('heic2', { path: '/a.heic', fsize: 10 });
  assert.strictEqual(await main(async ({ nativeImage }) => { T.swap(nativeImage, 'createThumbnailFromPath', () => Promise.reject(T.fail())); for (let i = 0; i < 4003; i++) await T.ask('thumb:get', { file: 'x', size: 1, key: 'k' + i }); for (let i = 0; i < 4003; i++) await T.ask('thumb:remote', { id: 'no', path: 'x', size: 1, key: 'q' + i }); return 1; }), 1);
});

test('small things: the settings in the cloud, the index, music, questions about files, a menu of the system', async () => {
  const r = await main(async ({ app, BrowserWindow, dialog }) => {
    const out = {}, ss = need('./settingsync'), fi = need('./fileindex'); T.swap(ss, 'pull', async (_r, st) => { T.kind = st.kind; }); out.pull = await T.ask('settings:cloud', { action: 'pull', enc: await T.ask('nas:crypt', { text: 'x' }).then((x) => x.text) }); out.kind = T.kind; T.swap(ss, 'pull', async () => { throw Object.assign(new Error('x'), { stack: '' }); }); out.bad = await T.ask('settings:cloud', { action: 'pull', kind: 'local' });
    T.swap(fi, 'init', () => Promise.reject(T.fail())); out.index = await T.ask('index:init', {}); T.swap(fi, 'canServe', () => true); T.swap(fi, 'cancel', () => { T.stopped = true; }); T.swap(fi, 'search', async () => { T.ask('op:cancel', 13); return { count: 0 }; }); out.found = (await T.ask('search:run', { id: 13, params: { useIndex: true } })).cancelled && T.stopped;
    out.ay = await T.ask('ay:render', { file: __filename = need('path').join(app.getAppPath(), 'package.json') }).then((x) => !!x.error); T.swap(T.fs.promises, 'rm', () => Promise.reject(T.fail())); out.msx = await T.ask('plugins:msxArchive', { file: 'none.zip' }); for (const k of ['isMsxRom', 'isSegaRom', 'isMsxBasic', 'isDos', 'isArcade']) out[k] = await T.ask('plugins:' + k, { file: null }); T.swap(need('./pluginrun'), 'isMsxRom', () => Promise.reject(T.fail())); out.rom = await T.ask('plugins:isMsxRom', {}); T.swap(need('./pluginrun'), 'isSegaRom', () => Promise.reject(T.fail())); out.sega = await T.ask('plugins:isSegaRom', {}); T.swap(need('./pluginrun'), 'isMsxBasic', () => Promise.reject(T.fail())); out.bas = await T.ask('plugins:isMsxBasic', {});
    out.net = await T.ask('plugins:list', { refresh: true }).then((x) => !!x); out.bios = (await T.ask('plugins:bios', { id: 'x', name: 'y' })).error; if (process.platform === 'win32') { T.swap(need('./shellmenu'), 'show', async (_r, l) => l.length); out.menu = await T.ask('shell:menu', { files: [app.getAppPath(), 'C:\\none\\x'], x: 1, y: 1 }); }
    T.swap(app, 'quit', () => { T.quit = true; }); await T.ask('app:quit'); out.quit = T.quit; const err = console.error, seen = []; console.error = (...a) => seen.push(a.join(' ')); process.emit('uncaughtException', new Error('stray')); process.emit('uncaughtException', undefined); process.emit('uncaughtException', { message: 'x' }); console.error = err; out.stray = seen.filter((x) => !x.startsWith('ERROR IN THE MAIN PROCESS')).length; // (hidden.js writes every one down, too)
    const w = BrowserWindow.getAllWindows()[0]; T.set(w, 'isMinimized', () => true); T.swap(w, 'restore', () => { T.up = (T.up || 0) + 1; }); app.emit('second-instance'); await T.ask('find:action', { type: 'goto' }); await T.ask('find:action', { type: 'view' }); out.up = T.up; T.back(); T.set(w, 'isDestroyed', () => true); app.emit('second-instance'); out.gone = await T.ask('find:action', {}); T.back();
    T.swap(BrowserWindow, 'fromWebContents', () => null); out.fit = await T.ask('win:fit', { w: 1, h: 1 }); T.back(); for (let i = 0; i < 2; i++) app.emit('activate'); w.webContents.emit('console-message', {}, 0, 'm', 1, 's'); w.webContents.emit('context-menu', {}, { isEditable: false, selectionText: '' }); return out;
  });
  assert.deepStrictEqual([r.kind, r.bad.error, r.index.error, r.found, r.ay, r.msx, r.quit, r.stray, r.up, r.gone, r.fit, r.net], ['dropbox', 'x', 'broken disk', true, true, null, true, 3, 3, false, false, true]); assert.deepStrictEqual([r.rom, r.sega, r.bas], [false, false, false]); assert.match(r.bios, /not installed/); if (process.platform === 'win32') assert.strictEqual(r.menu, 1);
});

test('the Find window: minimized, larger than the screen, closed with the program', async () => {
  await c.files({ a: 'a' }); const [w] = await Promise.all([c.app.waitForEvent('window'), c.call('findOpen')]); await w.locator('.dlg').waitFor(); await w.evaluate(() => { console.log('hello'); });
  const r = await main(async ({ BrowserWindow }) => { const f = BrowserWindow.getAllWindows().find((x) => /find\.html/.test(x.webContents.getURL())), out = []; T.set(f, 'isMinimized', () => true); T.swap(f, 'restore', () => { T.up = 1; }); await T.ask('find:open', {}); out.push(T.up, await T.ask('find:size')); T.back(); let at = 0; T.set(f, 'getBounds', () => ({ x: 0, y: 5000, width: 900, height: 700 })); T.set(f, 'getContentSize', () => [900, 100]); T.set(f, 'setPosition', (_x, y) => { at = y; }); out.push(await T.ask('find:size', { compact: false }), at < 5000); return out; });
  assert.deepStrictEqual(r, [1, false, true, true]); await w.close(); const [n] = await Promise.all([c.app.waitForEvent('window'), c.call('findOpen', {})]); await n.locator('.dlg').waitFor(); await main(({ app }) => { T.swap(app, 'quit', () => {}); app.emit('before-quit', { preventDefault() {} }); }); await until('closed', () => n.isClosed());
});
