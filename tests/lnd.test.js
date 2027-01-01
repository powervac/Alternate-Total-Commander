'use strict';
// Local Network Drive: two computers in one process, each with its own state file and key. Nothing leaves this computer (127.0.0.1).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Duplex } = require('stream');
const { Client } = require('ssh2');
const { Lnd } = require('../src/main/lnd');
const { parts } = require('../src/main/lnd/files');
const pair = require('../src/main/lnd/pair');
const { parse, cards, beacon, find } = require('../src/main/lnd/find');

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'commander-lnd-')));
const share = path.join(TMP, 'share'), secret = path.join(TMP, 'secret'), here = path.join(TMP, 'here'), bin = path.join(TMP, 'trash');
const wrap = (fn) => new Promise((ok, bad) => fn((e, r) => (e ? bad(e) : ok(r))));
const until = async (fn) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('waited in vain'); };
const asked = [];
let say = () => true;
const make = (name) => new Lnd({
  file: path.join(TMP, name + '.json'), name, tcp: 48990, udp: 48991,
  seal: (t) => Buffer.from(t).toString('base64'), unseal: (t) => Buffer.from(t, 'base64').toString(),
  trash: async (f) => { if (/stuck/.test(f)) throw new Error('no trash'); fs.renameSync(f, path.join(bin, path.basename(f))); },
  ask: async (q) => { asked.push(q); return say(q); }, changed() {},
});
const host = make('host'), peer = make('peer'), other = make('other');
let id, at, c;
const open = async (who = peer) => (await who.connect({ ...at, drive: id, onClose: () => {} })).fs;

test.before(async () => {
  for (const d of [share, secret, here, bin, path.join(share, 'sub')]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(secret, 'key.txt'), 'secret');
  fs.writeFileSync(path.join(share, 'a.txt'), 'hello');
  fs.writeFileSync(path.join(share, 'sub', 'b.txt'), 'in a folder');
  if (process.platform !== 'win32') { fs.symlinkSync(secret, path.join(share, 'out')); fs.symlinkSync(path.join(share, 'a.txt'), path.join(share, 'link')); fs.symlinkSync(path.join(secret, 'new.txt'), path.join(share, 'dangling')); }
  id = await host.set({ name: 'Docs', path: share, mode: 'rw' });
  peer.load(); other.load();
  at = { host: '127.0.0.1', port: host.host.port, fp: host.fp };
});
test.after(() => { if (c) c.logout(); host.stop(); fs.rmSync(TMP, { recursive: true, force: true }); });

test('a computer that is not paired gets nothing', async () => {
  await assert.rejects(open(), (e) => e.code === 'LND_UNPAIRED');
  // the pairing user gets no files, and there is no shell
  const cl = new Client();
  await new Promise((ok, bad) => cl.on('ready', ok).on('error', bad).connect({ host: '127.0.0.1', port: at.port, username: 'pair', privateKey: peer.load().key }));
  await assert.rejects(wrap((cb) => cl.sftp(cb)));
  await assert.rejects(wrap((cb) => cl.exec('ls', cb)));
  cl.end();
  await assert.rejects(new Promise((ok, bad) => new Client().on('ready', ok).on('error', bad).connect({ host: '127.0.0.1', port: at.port, username: 'pair', password: 'x' })));
});

test('pairing: one No is enough, and the next question has to wait', async () => {
  say = (q) => q.host === false;
  await assert.rejects(peer.pair({ ...at, drive: id }), /refused/);
  assert.deepStrictEqual(host.load().drives[0].peers, []);
  await assert.rejects(peer.pair({ ...at, drive: id }), /busy/);
  host.host.refused.clear();
  say = (q) => q.host === true;
  assert.deepStrictEqual(await peer.pair({ ...at, drive: id }), { paired: false });
  await until(() => !host.host.asking);
  assert.deepStrictEqual(host.load().drives[0].peers, []);
  host.host.refused.clear();
});

test('pairing: both see the same number and confirm, the other computers stay out', async () => {
  asked.length = 0;
  say = () => true;
  assert.deepStrictEqual(await peer.pair({ ...at, drive: id }), { paired: true });
  assert.strictEqual(asked.length, 2);
  assert.match(asked[0].code, /^\d{3} \d{3}$/);
  assert.strictEqual(asked[0].code, asked[1].code);
  assert.deepStrictEqual(asked.map((q) => q.name).sort(), ['host', 'peer']);
  assert.deepStrictEqual(host.load().drives[0].peers.map((p) => p.fp), [peer.fp]);
  await assert.rejects(open(other), (e) => e.code === 'LND_UNPAIRED');
  c = await open();
});

test('another computer at the address is noticed', async () => {
  await assert.rejects(peer.pair({ ...at, fp: 'a'.repeat(64), drive: id }), (e) => e.code === 'LND_OTHER');
});

test('files: list, copy both ways, overwrite, time, rename, new folder', async () => {
  const names = (await c.list('/')).map((x) => x.name).sort();
  assert.deepStrictEqual(names, process.platform === 'win32' ? ['a.txt', 'sub'] : ['a.txt', 'link', 'sub']); // links that lead out are not shown
  const big = path.join(here, 'big'), data = crypto.randomBytes(3000001);
  fs.writeFileSync(big, data);
  fs.utimesSync(big, 1600000000, 1600000000);
  let sent = 0;
  await c.upload(big, '/new/deep', 'big.bin', false, { onData: (n) => { sent += n; } });
  assert.strictEqual(sent, data.length);
  assert.ok(fs.readFileSync(path.join(share, 'new', 'deep', 'big.bin')).equals(data));
  assert.strictEqual(fs.statSync(path.join(share, 'new', 'deep', 'big.bin')).mtimeMs, 1600000000000);
  await assert.rejects(c.upload(big, '/new/deep', 'big.bin', false), /already exists/);
  fs.writeFileSync(big, 'short');
  await c.upload(big, '/new/deep', 'big.bin', true);
  assert.strictEqual(fs.readFileSync(path.join(share, 'new', 'deep', 'big.bin'), 'utf8'), 'short');
  fs.writeFileSync(path.join(share, 'big2'), data);
  await c.download('/big2', path.join(here, 'back'));
  assert.ok(fs.readFileSync(path.join(here, 'back')).equals(data));
  fs.writeFileSync(path.join(share, 'empty'), '');
  await c.download('/empty', path.join(here, 'empty'));
  assert.strictEqual(fs.statSync(path.join(here, 'empty')).size, 0);
  const s = await c.openDownload('/big2', 'bytes=10-19');
  assert.ok(Buffer.concat(await s.toArray()).equals(data.subarray(10, 20)));
  await c.mkdir('/', 'made');
  await c.rename('/made', 'made2');
  await assert.rejects(c.rename('/big2', 'a.txt'), /exists already/);
  assert.strictEqual(fs.readFileSync(path.join(share, 'a.txt'), 'utf8'), 'hello');
  assert.ok(fs.statSync(path.join(share, 'made2')).isDirectory());
  assert.deepStrictEqual(fs.readdirSync(path.join(share, 'new', 'deep')), ['big.bin']); // no rest of a transfer
});

test('deleted things go to the Trash, a folder in one piece; when that fails nothing is deleted', async () => {
  await c.remove(['/big2', '/new']);
  assert.ok(fs.existsSync(path.join(bin, 'big2')) && fs.existsSync(path.join(bin, 'new', 'deep', 'big.bin')));
  assert.ok(!fs.existsSync(path.join(share, 'new')));
  fs.writeFileSync(path.join(share, 'stuck'), 'x');
  await assert.rejects(c.remove(['/stuck']), /nothing was deleted/);
  assert.ok(fs.existsSync(path.join(share, 'stuck')));
  await assert.rejects(c.remove(['/']), /cannot be changed/);
});

test('nothing outside of the folder can be reached', { skip: process.platform === 'win32' }, async () => {
  const s = c.sftp, t = path.join(here, 'stolen');
  for (const p of ['/../secret/key.txt', '/out/key.txt', '/sub/../../secret/key.txt', '../../../../etc/passwd']) await assert.rejects(c.download(p, t), p);
  await assert.rejects(c.list('/out'), /leads out/);
  await assert.rejects(c.upload(path.join(here, 'big'), '/out', 'evil.txt', true));
  await assert.rejects(wrap((cb) => s.open('/dangling', 'w', cb)), /leads/);
  await assert.rejects(c.mkdir('/out', 'evil'));
  await assert.rejects(wrap((cb) => s.symlink('/etc', '/l', cb)));
  await assert.rejects(wrap((cb) => s.rename('/a.txt', '/out/a.txt', cb)), /leads out/);
  await assert.rejects(wrap((cb) => s.unlink('/out/key.txt', cb)), /leads out/);
  assert.deepStrictEqual(fs.readdirSync(secret), ['key.txt']);
  await c.remove(['/out']); // the link itself, not what it points to
  assert.ok(fs.existsSync(path.join(secret, 'key.txt')));
});

test('names that Windows reads as another place', () => {
  for (const p of ['/c:/x', '/a\\..\\b', '/x.txt:stream', '/CON', '/nul.txt', '/a./b', '/a ', '/\\\\server\\share']) assert.throws(() => parts(p, true), p);
  assert.deepStrictEqual(parts('/a/./b//c/../d', true), ['a', 'b', 'd']);
  assert.deepStrictEqual(parts('/../../x', true), ['x']);
  assert.throws(() => parts('/a\0b', false));
});

test('a stopped transfer leaves nothing and does not touch the old file', async () => {
  const big = path.join(here, 'stop');
  fs.writeFileSync(big, Buffer.alloc(20e6));
  let req, n = 0;
  await assert.rejects(c.upload(big, '/', 'a.txt', true, { onReq: (r) => { req = r; }, onData: () => { if (++n === 20) req.destroy(); } }), /interrupted/);
  await until(() => !fs.readdirSync(share).some((x) => /cmdr-part/.test(x)));
  assert.strictEqual(fs.readFileSync(path.join(share, 'a.txt'), 'utf8'), 'hello');
});

test('the other computer goes away: the file that runs, the next one and the list end with an error', async () => {
  fs.writeFileSync(path.join(share, 'gone'), Buffer.alloc(30e6));
  const soon = (p) => Promise.race([p, new Promise((_r, bad) => setTimeout(() => bad(new Error('NO ANSWER')), 3000))]);
  const x = await open();
  let n = 0;
  await assert.rejects(soon(x.download('/gone', path.join(here, 'gone'), { onData: () => { if (++n === 20) for (const k of host.host.clients) if (k.drive) k.conn._sock.destroy(); } })), /connection was lost/);
  await until(() => x.lost);
  await assert.rejects(soon(x.download('/a.txt', path.join(here, 'next'))), /connection was lost/);
  await assert.rejects(soon(x.upload(path.join(here, 'gone'), '/', 'up', true)), /connection was lost/);
  await assert.rejects(soon(x.list('/')), /connection was lost/);
  await x.logout();
  fs.rmSync(path.join(share, 'gone'));
  c = await open();
});

test('read only: everything can be read, nothing can be changed, at once', async () => {
  await host.set({ id, name: 'Docs', path: share, mode: 'ro' });
  await c.download('/a.txt', path.join(here, 'ro'));
  assert.strictEqual(fs.readFileSync(path.join(here, 'ro'), 'utf8'), 'hello');
  for (const f of [() => c.upload(path.join(here, 'ro'), '/', 'x', true), () => c.mkdir('/', 'x'), () => c.rename('/a.txt', 'x'), () => c.remove(['/a.txt']), () => wrap((cb) => c.sftp.utimes('/a.txt', 1, 1, cb))]) await assert.rejects(f(), /read only/);
  assert.strictEqual(host.load().drives[0].peers.length, 1, 'the paired computers stay');
});

test('a removed computer is thrown out at once; a transfer that runs ends with an error', async () => {
  fs.writeFileSync(path.join(share, 'large'), Buffer.alloc(60e6));
  let first;
  const started = new Promise((r) => { first = r; });
  const run = assert.rejects(c.download('/large', path.join(here, 'large'), { onData: first }));
  await started;
  await host.removePeer(id, peer.fp);
  await run;
  await assert.rejects(open(), (e) => e.code === 'LND_UNPAIRED');
  c = null;
});

test('the state survives a restart, the server ends with the last folder', async () => {
  const again = make('host');
  assert.strictEqual(again.load().key, host.load().key);
  assert.strictEqual(again.load().drives[0].name, 'Docs');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(path.join(TMP, 'host.json')).mode & 0o777, 0o600);
  await host.remove(id);
  assert.strictEqual(host.host, null);
  await assert.rejects(peer.pair({ ...at, drive: id }), (e) => e.code === 'LND_OFF');
});

test('a computer in between gets other numbers on the two sides, a changed number is noticed', async () => {
  const a = { hostFp: 'h', peerFp: 'p', drive: 'd', peerNonce: '1', hostNonce: '2' };
  const codes = new Set([a, { ...a, hostFp: 'm' }, { ...a, peerFp: 'm' }, { ...a, drive: 'e' }, { ...a, peerNonce: '3' }, { ...a, hostNonce: '3' }].map(pair.codeOf));
  assert.strictEqual(codes.size, 6);
  const wire = () => { const mk = () => new Duplex({ read() {}, write(d, _e, cb) { this.to.push(d); cb(); } }); const x = mk(), y = mk(); x.to = y; y.to = x; return [x, y]; };
  const [x, y] = wire();
  const r = assert.rejects(pair.answer(x, { ...a, name: 'h', drive: () => ({ id: 'd', name: 'D' }), ask: () => assert.fail('not asked') }), /strange/);
  pair.say(y, { drive: 'd', name: 'p', commit: pair.commitment('a'.repeat(64)) });
  await pair.reader(y)(1000);
  pair.say(y, { nonce: 'b'.repeat(64) });
  await r;
});

test('answers of the search are checked', () => {
  const good = { commander: 1, fp: 'a'.repeat(64), name: 'PC\u202e\n', port: 5, drives: [{ id: 'x1', name: 'D', mode: 'rw' }, { id: '../x' }, null] };
  assert.deepStrictEqual(parse(Buffer.from(JSON.stringify(good)), '10.0.0.1'), { fp: good.fp, name: 'PC', host: '10.0.0.1', port: 5, drives: [{ id: 'x1', name: 'D', mode: 'rw' }] });
  for (const bad of [{ ...good, fp: 'x' }, { ...good, port: 70000 }, { ...good, drives: 1 }, 7, null]) assert.strictEqual(parse(Buffer.from(JSON.stringify(bad)), '10.0.0.1'), null);
  assert.strictEqual(parse(Buffer.from('{'), '10.0.0.1'), null);
  assert.deepStrictEqual(cards({ a: [{ family: 'IPv4', address: '192.168.5.7', netmask: '255.255.252.0' }], b: [{ family: 'IPv4', address: '8.8.8.8', netmask: '255.0.0.0' }], lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }] }), [{ address: '192.168.5.7', broadcast: '192.168.7.255' }]);
});

test('the search finds a computer by its address', async () => {
  const b = beacon(() => ({ fp: 'c'.repeat(64), name: 'found', port: 9, drives: Array.from({ length: 60 }, (_x, i) => ({ id: 'd' + i, name: 'A long name of a drive ' + i, mode: 'ro' })) }), 48995);
  try {
    const list = await find({ port: 48995, host: '127.0.0.1', until: () => true });
    assert.strictEqual(list[0].name, 'found');
    assert.ok(list[0].drives.length > 5 && list[0].drives.length < 60); // as many as one packet holds
  } finally { b.stop(); }
});

/** a computer of its own for one test (other ports, so that the ones above do not answer) */
const solo = (name, tcp, udp, more = {}) => new Lnd({ ...host.o, file: path.join(TMP, 'solo', name + '.json'), name, tcp, udp, ...more });

test('sharing: only a folder that exists, the name of the folder when none is given, a change keeps the paired computers', async () => {
  let writes = 0;
  const h = solo('set', 48980, 48979, { seal: (t) => { writes++; return Buffer.from(t).toString('base64'); } });
  try {
    await h.start(); // nothing was ever shared: no file, no key, no server
    assert.strictEqual(fs.existsSync(h.o.file), false);
    assert.deepStrictEqual([h.host, writes], [null, 0]);
    for (const bad of ['', 'sub', path.join(TMP, 'not there'), path.join(share, 'a.txt')]) await assert.rejects(h.set({ path: bad }), /Choose a folder/, bad);
    assert.strictEqual(h.host, null);
    const k = await h.set({ name: '  ', path: secret, mode: 'everything' });
    h.load().drives[0].peers.push({ fp: 'f'.repeat(64), name: 'Ann' });
    assert.strictEqual(await h.set({ id: k, name: 'Other', path: share, mode: 'rw' }), k);
    const i = h.info();
    assert.deepStrictEqual(i.drives.map(({ name, path: p, mode, there, using, peers }) => [name, p, mode, there, using, peers.length]), [['Other', share, 'rw', true, 0, 1]]);
    assert.ok(i.port > 0);
    await h.removePeer(k, 'f'.repeat(64));
    assert.deepStrictEqual(h.info().drives[0].peers, []);
  } finally { h.stop(); }
  assert.strictEqual(solo('set', 1, 2).load().drives[0].name, 'Other'); // it is in the file
  assert.strictEqual(h.info().port, 0);
});

test('without a name and an access the folder gives the name and is read only', async () => {
  const h = solo('plain', 48978, 48977);
  try { await h.set({ path: secret }); assert.deepStrictEqual([h.info().drives[0].name, h.info().drives[0].mode], ['secret', 'ro']); } finally { h.stop(); }
});

test('a broken state file, or the key of another user: a new key, the folders that can be read stay', () => {
  const h = solo('broken', 1, 2);
  fs.mkdirSync(path.dirname(h.o.file), { recursive: true });
  fs.writeFileSync(h.o.file, '{ "drives": [');
  assert.deepStrictEqual(h.load().drives, []);
  assert.match(h.fp, /^[0-9a-f]{64}$/);
  fs.writeFileSync(h.o.file, JSON.stringify({ key: 'x', drives: [null, { id: '1' }, { id: '2', path: share, name: 'D', mode: 'odd', peers: 5 }] }));
  const other2 = solo('broken', 1, 2, { unseal: () => { throw new Error('not yours'); } });
  assert.deepStrictEqual(other2.load().drives, [{ id: '2', path: share, name: 'D', mode: 'ro', peers: [] }]);
  assert.notStrictEqual(other2.fp, h.fp);
});

test('a key that ssh2 made wrong (one of 256) is not kept', () => {
  const { utils } = require('ssh2'), real = utils.generateKeyPairSync;
  let made = 0;
  utils.generateKeyPairSync = (...a) => { const k = real(...a); return made++ < 2 ? { ...k, private: k.private.replace(/\n[^\n]{20}/, '\n' + 'A'.repeat(20)) } : k; };
  try {
    const h = solo('key', 1, 2);
    h.load();
    assert.ok(made >= 3);
    assert.ok(!(utils.parseKey(h.load().key) instanceof Error));
    assert.strictEqual(solo('key', 1, 2).load().key, h.load().key); // and it is the one in the file
  } finally { utils.generateKeyPairSync = real; }
});

test('search by address: what is wrong is told', async () => {
  const h = solo('find', 1, 48976);
  await assert.rejects(h.find('a b'), /Enter an address/);
  await assert.rejects(h.find('http://192.168.1.5'), /Enter an address/);
  await assert.rejects(h.find('8.8.8.8'), /not in the local network/);
  await assert.rejects(h.find('127.0.0.1'), /does not answer at 127\.0\.0\.1/);
});

test('the other computer has a new address: it is found by its key and opened there', async () => {
  const real = os.networkInterfaces;
  os.networkInterfaces = () => ({ lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.255.255.255', internal: false }] }); // the question stays on this computer
  const h = solo('moved', 48974, 48975), p = solo('guest', 1, 48975);
  let fsOf;
  try {
    const k = await h.set({ name: 'Moved', path: share, mode: 'ro' });
    p.load();
    h.load().drives[0].peers.push({ fp: p.fp, name: 'guest' });
    const r = await p.connect({ host: '127.0.0.1', port: 9, fp: h.fp, drive: k, onClose() {} });
    fsOf = r.fs;
    assert.deepStrictEqual([r.host, r.port], ['127.0.0.1', h.host.port]);
    assert.ok((await fsOf.list('/')).some((x) => x.name === 'a.txt'));
    await assert.rejects(p.connect({ host: '127.0.0.1', port: 9, fp: 'b'.repeat(64), drive: k, onClose() {} }), (e) => e.code !== 'LND_UNPAIRED'); // nobody has this key
    await assert.rejects(p.connect({ host: '127.0.0.1', port: 9, fp: 'short', drive: k, onClose() {} }), (e) => e.code === 'LND_UNPAIRED');
  } finally { os.networkInterfaces = real; if (fsOf) fsOf.logout(); h.stop(); }
});
