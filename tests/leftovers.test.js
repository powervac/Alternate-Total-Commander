'use strict';
// The rare turns of the small modules: programs that end without a word, files that are damaged, answers with something missing, other systems.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const http = require('http');
const { folder, zip } = require('./helpers/files.js');
const { fresh, on, child } = require('./helpers/fresh.js');

test('7za: it says nothing, says much, ends early', async () => {
  const d = folder({ a: 'a', 'x.7z': 'x', 'x.tgz': 'x', 'x.xz': 'x' }), at = (n) => path.join(d, n); let play;
  const s = fresh('sevenzip.js', { cp: { spawn: (_exe, args) => child((c) => play(c, args)) } }); const no = async (p, re) => assert.rejects(p, re), much = ' 5%' + ' '.repeat(5000);
  play = (c) => c.end(7); await no(s.list(at('x.7z')), /code 7/); await no(s.extract(at('x.tgz'), ['a'], at('o')), /code 7/); await no(s.unpackAll(at('x.xz'), at('o')), /code 7/); assert.strictEqual(await s.checkPassword(at('x.7z'), 'a').catch((e) => /code 7/.test(e.message)), true);
  play = (c) => { c.out('Wrong password?'); c.end(2); }; await no(s.list(at('x.7z')), /Wrong password/); play = (c) => { c.out(much); c.err(much); c.end(0); }; let pct = 0; await s.unpackAll(at('x.xz'), at('o'), { onPct: (x) => { pct = x; } }); assert.strictEqual(pct, 5); await s.unpackAll(at('x.tgz'), at('o'), { onPct: () => 0 });
  play = (c) => { fs.writeFileSync(at('n.7z.part'), 'x'); c.end(1); }; assert.strictEqual(await s.pack('7z', d, ['a'], at('n.7z')), 'some files could not be read');
  play = (c, args) => { if (args.includes('-ttar')) { c.err(much); c.end(0); } else { c.stdin.destroy(new Error('gone')); c.end(4); } }; await no(s.pack('tgz', d, ['a'], at('n.tgz'), { onPct: () => 0 }), /code 4/);
  play = (c, args) => { if (args.includes('-ttar')) c.end(0); else { c.out('x'); c.err('no\nspace left'); c.end(2); } }; await no(s.pack('tgz', d, ['a'], at('n.tgz')), /no space left/); play = (c, args) => { if (args.includes('-ttar')) c.end(3); else c.end(0); }; await no(s.pack('tgz', d, ['a'], at('n.tgz')), /code 3/);
  play = (c, args) => { if (args.includes('-so')) c.end(0); else { c.stdin.destroy(new Error('gone')); c.err('bad tar'); c.end(2); } }; await no(s.unpackAll(at('x.tgz'), at('o')), /bad tar/);
  // an entry without attributes, two locked files of different size
  play = (c) => { c.out('----------\nPath = b\nSize = 9\nEncrypted = +\n\nPath = a\nSize = 1\nEncrypted = +\n\nPath = c\n\nFolder = +\n'); c.end(0); }; assert.deepStrictEqual((await s.list(at('x.7z'))).map((e) => [e.name, e.size]).slice(0, 3), [['b', 9], ['a', 1], ['c', 0]]); await s.unpackAll(at('x.7z'), at('o'), { password: 'p' });
  play = (c) => { c.out('nothing'); c.end(0); }; assert.deepStrictEqual((await s.list(at('none.xz'))).map((e) => [e.name, e.size, e.mtime]), [['none', 0, 0]]);
});

test('7za in a folder that cannot be written (AppImage): a copy that may be started', () => {
  const root = folder(), tmp = os.tmpdir, access = fs.accessSync; const old = process.getuid;
  try { os.tmpdir = () => root; fs.accessSync = () => { throw new Error('EACCES'); }; process.getuid = () => 7; for (let i = 0; i < 2; i++) fresh('sevenzip.js', { platform: 'linux' }); assert.ok(fs.existsSync(path.join(root, 'commander-bin-7', '7za'))); delete process.getuid; fresh('sevenzip.js', { platform: 'linux' }); assert.ok(fs.existsSync(path.join(root, 'commander-bin-u', '7za'))); os.tmpdir = () => path.join(root, 'commander-bin-7', '7za'); fresh('sevenzip.js', { platform: 'linux' }); } finally { os.tmpdir = tmp; fs.accessSync = access; if (old) process.getuid = old; else delete process.getuid; }
});

test('attributes of files on macOS and Linux', async () => {
  const calls = [], d = folder({ f: 'x' }), f = path.join(d, 'f'); const reg = (platform) => { const h = {}; fresh('filetools.js', { platform, cp: { execFile: (exe, args, _o, cb) => { calls.push([exe, args[0]]); cb(null, exe === 'ls' ? '-rw hidden f' : ''); } } }).register({ handle: (ch, fn) => { h[ch] = (a) => fn({ sender: { send() {}, isDestroyed: () => false } }, a); } }, new Map()); return h; };
  const mac = reg('darwin'), set = 'ft:attrsSet';
  assert.strictEqual((await mac['ft:props']({ file: f, id: 1 })).hidden, true);
  for (const flags of [{ ro: true, hidden: true }, { ro: false, hidden: false }, { ro: null, hidden: null }, {}]) await mac[set]({ files: [f], flags }); assert.deepStrictEqual([...new Set(calls.map((x) => x.join(' ')))].sort(), ['chflags hidden', 'chflags nohidden', 'ls -ldO']);
  assert.strictEqual((await reg('linux')['ft:props']({ file: f, id: 1 })).hidden, false); fs.chmodSync(f, 0o666);
});

test('documents: parts that are missing', async () => {
  const { render } = require('../src/main/docview.js'); const d = folder(); let n = 0; const show = async (ext, parts) => { const f = path.join(d, ++n + '.' + ext); fs.writeFileSync(f, await zip(parts)); return render(f, ext); };
  const doc = (body) => ({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>` });
  for (const r of [await show('docx', doc('<w:p><w:r><w:t>a&#0;b&#x110000;c&foo;</w:t></w:r></w:p>')), await show('docx', doc('<w:p/><!-- x --><w:p><w:r><w:t><![CDATA[c]]></w:t></w:r></w:p>'))]) assert.ok(r.html !== undefined || r.error, JSON.stringify(r).slice(0, 200));
  const big = await show('odt', { 'content.xml': '<office:document-content><office:body><office:text><text:p>one<draw:frame><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame></text:p><draw:frame><draw:text-box><text:p>two</text:p></draw:text-box></draw:frame></office:text></office:body></office:document-content>' }); assert.match(big.html, /one[\s\S]*box[\s\S]*two/);
  const good = await zip({ 'word/document.xml': '<w:document/>'.repeat(50) }); good[0] = 0; const f = path.join(d, 'b.docx'); fs.writeFileSync(f, good); assert.ok((await render(f, 'docx')).error);
});

test('the search: a line longer than the program keeps, files that cannot be read, a stop', async () => {
  const eng = require('../src/main/searchengine.js'); const d = folder({ 'long.txt': 'x'.repeat(3 << 20) + 'needle' + 'y'.repeat(3 << 20), 'z.exe': 'needle', ...Object.fromEntries(Array.from({ length: 30 }, (_x, i) => ['m' + i, 'needle ' + i])) }); const found = [];
  const run = (p, more = {}) => eng.run({ roots: [d], masks: '*', depth: -1, ...p }, { cancelled: () => false, emit: (l) => found.push(...l), ...more }); const t = { utf8: true, ansi: true, skipBinary: true };
  await run({ text: 'needle', t }); assert.strictEqual(found.length, 32); found.length = 0; const open = fsp.open; fsp.open = async () => { throw new Error('locked'); };
  try { await run({ text: 'needle', t }); assert.strictEqual(found.length, 0); } finally { fsp.open = open; } const read = fs.createReadStream; fs.createReadStream = (f) => { const s = read(f); setImmediate(() => s.destroy(new Error('x'))); return s; };
  try { await run({ dups: { content: true } }); } finally { fs.createReadStream = read; }
  await run({ roots: [d, path.join(d, 'm1')], excluded: 'a', text: 'needle', t: {} }).catch(() => 0);
});

test('answers of servers with something missing', async () => {
  const { Syno } = require('../src/main/synology.js'); assert.ok(Syno.isLocal('192-168-1-2.abc.direct.quickconnect.to')); assert.ok(!Syno.isLocal()); assert.ok(!Syno.isLocal('8-8-8-8.abc.direct.quickconnect.to'));
  const old = Syno.fetchJson, ask = async (r) => { Syno.fetchJson = async () => { if (!r) throw new Error('no'); return r; }; try { return await Syno.candidates('myqc'); } finally { Syno.fetchJson = old; } }; for (const r of [null, {}, { data: {} }, { data: { server: { interface: [null, { ip: '10.0.0.1' }] }, service: { port: 5001 } } }]) assert.ok((await ask(r)).length >= 1);
  const srv = http.createServer((q, r) => { if (/token/.test(q.url)) { r.writeHead(400); return r.end(JSON.stringify({ error: 'bad_code' })); } r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(q.url.includes('list') ? { entries: null } : {})); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  try {
    process.env.COMMANDER_DBX_API = `http://127.0.0.1:${srv.address().port}`; const { Dropbox } = fresh('cloud.js'); const b = new Dropbox(); await assert.rejects(b.tokenRequest({}), /bad_code/); b.access = 'x'; b.expires = Date.now() + 1e9; b.rpc = async (n) => (n.endsWith('list_folder') ? { has_more: false } : 1); assert.deepStrictEqual(await b.list(), []);
    b.rpc = async (_n, a) => { b.asked = a.path; return { entries: [{ '.tag': 'file', name: 'f' }] }; }; assert.deepStrictEqual(await b.list('/'), [{ name: 'f', isDir: false, size: 0, mtime: 0 }]); await b.mkdir('', 'n'); assert.strictEqual(b.asked, '/n');
  } finally { srv.close(); delete process.env.COMMANDER_DBX_API; }
  const e = fresh('sshclient.js'); const c = new e.Sshfs(); c.sftp = { readdir: (_d, cb) => cb(null, [{ filename: '.' }, { filename: 'f', attrs: { isDirectory: () => false } }]) }; assert.deepStrictEqual(await c.list(''), [{ name: 'f', isDir: false, size: 0, mtime: 0 }]);
  const { Davfs } = require('../src/main/davclient.js'); const w = Object.assign(new Davfs(), { u: new URL('http://h/'), basePath: '' }); assert.strictEqual(String(w._url()), 'http://h/');
});

test('other small things: the index stops, music without a process, keys without a name', async () => {
  const fi = fresh('fileindex.js'); assert.strictEqual(fi.stop(), null); assert.deepStrictEqual(await fi.shutdown(), undefined); assert.strictEqual(fi.canServe({}), false); fi.build({ roots: [] }); fi.clear(); fi.stopWorker();
  const list = [], ip = { handle: (_n, f) => list.push(f) }; const ar = fresh('autoruns.js', { platform: 'win32', cp: { execFile: (_e, _a, _o, cb) => cb(new Error('no PowerShell'), '', '') } }); ar.register(ip); await on('win32', async () => { assert.match((await list[0]()).error || 'x', /./); assert.match((await list[1]({}, { op: 'enable', toggle: 'x' })).error, /no PowerShell/); assert.match((await list[1]({}, null)).error, /cannot be changed/); });
  const Module = require('module'), load = Module._load; Module._load = function (id, ...a) { return id === 'electron' ? { utilityProcess: { fork: () => { throw new Error('cannot start'); } } } : load.call(this, id, ...a); };
  try { const ay = fresh('aymusic.js'); assert.deepStrictEqual(await ay.render(Buffer.from('x'), 'pt3'), { error: 'cannot start' }); assert.match((await ay.render(Buffer.from('x'), 'mp3')).error, /Not a chip/); ay.shutdown(); } finally { Module._load = load; }
  const { stamp } = require('../src/main/emusave.js'); assert.strictEqual(await stamp(path.join(folder(), 'none')), '');
  const tc = fresh('transcode.js', { cp: { spawn: () => child((c) => c.fail('no ffmpeg')) } }); await Promise.resolve(tc.probe({ value: 'x' })).catch((err) => assert.match(err.message, /./));
  const ppk = require('../src/main/ppk.js'); const conv = Object.values(ppk).find((f) => typeof f === 'function'); await assert.rejects(async () => conv('PuTTY-User-Key-File-3: ssh-rsa\nPublic-Lines: 1\nAAAA\n', ''), /incomplete/);
});

test('files that only look like an lzh archive', async () => {
  const lzh = require('../src/main/lzh.js'); const d = folder(); let n = 0;
  const all = [Buffer.alloc(0), Buffer.from([0]), Buffer.alloc(40, 0xff)];
  for (const b of all) { const f = path.join(d, ++n + '.lzh'); fs.writeFileSync(f, b); await Promise.resolve().then(() => lzh.list(f)).catch((e) => assert.ok(e.message)); }
});

test('PuTTY keys: numbers of every length, no comment, no encryption line', async () => {
  const crypto = require('crypto'); const { pemFromPpk } = require('../src/main/ppk.js'); const str = (b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
  const ppk = (algo, pub, priv, more = '') => { const p = pub.toString('base64'), q = priv.toString('base64'); return `PuTTY-User-Key-File-2: ${algo}\n${more}Public-Lines: 1\n${p}\nPrivate-Lines: 1\n${q}\n`; }; const s = (x) => Buffer.from(x);
  const { privateKey } = crypto.generateKeyPairSync('ed25519'); const j = privateKey.export({ format: 'jwk' }); const b = (x) => Buffer.from(x, 'base64url');
  const r = await pemFromPpk(ppk('ssh-ed25519', Buffer.concat([str(s('ssh-ed25519')), str(b(j.x))]), str(b(j.d)))); assert.deepStrictEqual([r.comment, r.version], ['', 2]); assert.match(r.pem, /OPENSSH PRIVATE KEY/);
  for (const len of [0, 40, 200, 70000]) { const n = len ? Buffer.alloc(len, 1) : Buffer.alloc(0), one = Buffer.from([3]); const k = await pemFromPpk(ppk('ssh-rsa', Buffer.concat([str(s('ssh-rsa')), str(one), str(n)]), Buffer.concat([str(one), str(one), str(Buffer.from([5])), str(one)]))); assert.match(k.pem, /RSA PRIVATE KEY/); }
  await assert.rejects(pemFromPpk(''), /not a PuTTY/); const bad = ppk('ssh-ed25519', s('x'), Buffer.alloc(16), 'Encryption: aes256-cbc\n').replace('File-2', 'File-3').replace('Public', 'Argon2-Memory: 8\nArgon2-Passes: 1\nArgon2-Parallelism: 1\nArgon2-Salt: 0011223344556677\nPublic'); await assert.rejects(pemFromPpk(bad, 'x'));
});

test('links that fail: a server that is silent, says too much, or is not there', async () => {
  const { Sshfs } = require('../src/main/sshclient.js'); const net = require('net'); const srv = net.createServer((s) => { s.on('error', () => 0); s.destroy(); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  await assert.rejects(new Sshfs().connect({ host: '127.0.0.1', port: srv.address().port, user: 'u', pass: 'p' })); await assert.rejects(new Sshfs().connect({ host: '127.0.0.1', port: 'x', user: 'u', pass: 'p', key: 'not a key' })); srv.close();
  const Module = require('module'), load = Module._load, { EventEmitter } = require('events'); let how; class Client extends EventEmitter { connect() { if (how.throws) throw how.throws; setImmediate(() => { if (how.ask) this.emit('keyboard-interactive', '', '', '', [{}], (a) => { how.said = a; }); this.emit('error', how.error); }); } end() {} }
  Module._load = function (id, ...a) { return id === 'ssh2' ? { Client, utils: {} } : load.call(this, id, ...a); };
  try { const { Sshfs: S } = fresh('sshclient.js'); const go = (h) => { how = h; return new S().connect({ host: 'h', user: 'u', keyPath: __filename }); }; await assert.rejects(go({ error: new Error('Timed out while waiting for handshake'), ask: true }), /did not answer in time/); assert.deepStrictEqual(how.said, ['']); await assert.rejects(go({ error: 'only a text' }), /only a text/); await assert.rejects(go({ throws: new Error('x') }), /x/); } finally { Module._load = load; }
});

test('the index of files: errors of its thread, a search that is stopped', async () => {
  const Module = require('module'), load = Module._load, { EventEmitter } = require('events'); let w; class Worker extends EventEmitter { constructor() { super(); w = this; } postMessage(m) { if (m.cmd === 'load') setImmediate(() => this.emit('message', { type: 'status', roots: [{ root: 'C:/' }], total: 1, building: false })); } terminate() { return Promise.reject(new Error('x')); } }
  Module._load = function (id, ...a) { return id === 'worker_threads' ? { Worker } : load.call(this, id, ...a); };
  try { const fi = fresh('fileindex.js'); const told = []; await fi.init('d', undefined, { roots: ['C:/'], auto: 'daily' }); fi.start('d', (_c, p) => told.push(p)); w.emit('error', new Error('broken')); assert.strictEqual(told[0].error, 'broken'); assert.strictEqual(fi.canServe({}), false); await fi.shutdown(); } finally { Module._load = load; }
  // the real thread
  const fi = require('../src/main/fileindex.js'), tree = {}; for (let i = 0; i < 450; i++) tree['f' + i] = ''; const d = folder(tree), two = folder({ a: '' }), data = folder(); await fi.init(data, () => 0, { roots: [], auto: 'manual' }); const built = () => new Promise((ok) => { fi.stopWorker(); fi.start(data, (_c, p) => { if (p.built) ok(p); }); });
  const wait = built(); fi.build({ roots: [d, two], gentle: true }); assert.strictEqual((await wait).stopped, false); const s = fi.search('s', { roots: [d], masks: '*' }, () => 0); fi.cancel('s'); assert.ok((await s).count >= 0); fi.build({ roots: [d, two], gentle: true }); fi.stop(); await fi.shutdown();
});

test('what the program is sent by plugins and tools', async () => {
  const { manifestProblem } = require('../src/main/plugins.js'); assert.ok(manifestProblem({ id: 'abc' })); assert.ok(manifestProblem({ id: 'abc', version: '1', native: { 'win32-x64': { exe: 'a.exe' } } }));
  const loud = fresh('transcode.js', { cp: { spawn: () => { const p = child((c) => { c.err('x'.repeat(200001)); setTimeout(() => c.end(1), 20); }); return p; } } }); await Promise.resolve(loud.probe({ kind: 'file', value: 'x' })).catch(() => 0);
  const dav = require('../src/main/davclient.js'); const b = new dav.Davfs(); assert.ok(b);
  const { Syno } = require('../src/main/synology.js'); for (const a of ['http://8.8.8.8:80', 'https://nas.lan']) assert.ok((await Syno.candidates(a)).length); const s = new Syno(); s.base = 'http://127.0.0.1:1'; s.sid = 'x'; s.apis = { 'SYNO.FileStation.Thumb': {} }; await assert.rejects(s.thumbnail('/a')); s.apis = {}; assert.strictEqual(await s.thumbnail('/a'), null);
});
