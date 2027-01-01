'use strict';
// SSH / SFTP (src/main/sshclient.js) against a server in this process, PuTTY keys (ppk.js) that are written here as PuTTYgen writes them,
// and the folder with the keys of the program (sshkeys.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { folder } = require('./helpers/files');
const { sshServer } = require('./helpers/sshserver');
const { Sshfs } = require('../src/main/sshclient');
const ppk = require('../src/main/ppk');
const sshkeys = require('../src/main/sshkeys');

// ---------------------------------------------------------------- PuTTY key files
const str = (b) => { b = Buffer.from(b); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const mpint = (b64) => { let b = Buffer.from(b64, 'base64url'); while (b.length > 1 && !b[0]) b = b.subarray(1); return str(b[0] & 0x80 ? Buffer.concat([Buffer.alloc(1), b]) : b); };
/** the public and the private part of a new key, in the form of SSH */
function newKey(algo) {
  if (algo === 'ssh-rsa') {
    const k = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' });
    return { pub: Buffer.concat([str(algo), mpint(k.e), mpint(k.n)]), priv: Buffer.concat([mpint(k.d), mpint(k.p), mpint(k.q), mpint(k.qi)]) };
  }
  if (algo === 'ssh-ed25519') {
    const k = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
    return { pub: Buffer.concat([str(algo), str(Buffer.from(k.x, 'base64url'))]), priv: str(Buffer.from(k.d, 'base64url')) };
  }
  const [curve, name] = { 'ecdsa-sha2-nistp256': ['P-256', 'nistp256'], 'ecdsa-sha2-nistp384': ['P-384', 'nistp384'], 'ecdsa-sha2-nistp521': ['P-521', 'nistp521'] }[algo];
  const k = crypto.generateKeyPairSync('ec', { namedCurve: curve }).privateKey.export({ format: 'jwk' });
  return { pub: Buffer.concat([str(algo), str(name), str(Buffer.concat([Buffer.from([4]), Buffer.from(k.x, 'base64url'), Buffer.from(k.y, 'base64url')]))]), priv: mpint(k.d) };
}
async function putty(algo, { version = 3, pass = '', kd = 'Argon2id', key = newKey(algo), mac = true } = {}) {
  const sha1 = (...b) => crypto.createHash('sha1').update(Buffer.concat(b.map((x) => Buffer.from(x)))).digest();
  const enc = pass ? 'aes256-cbc' : 'none';
  let priv = key.priv, secret = priv, macKey = version === 2 ? sha1('putty-private-key-file-mac-key', pass) : Buffer.alloc(0);
  let head = '';
  if (pass) {
    const pad = (16 - (priv.length % 16)) % 16;
    priv = Buffer.concat([priv, sha1(priv).subarray(0, pad)]);
    let aes = Buffer.concat([sha1([0, 0, 0, 0], pass), sha1([0, 0, 0, 1], pass)]).subarray(0, 32), iv = Buffer.alloc(16);
    if (version === 3) {
      const salt = crypto.randomBytes(16);
      const out = Buffer.from(await require('hash-wasm')[kd.toLowerCase()]({ password: pass, salt, parallelism: 1, iterations: 2, memorySize: 256, hashLength: 80, outputType: 'binary' }));
      aes = out.subarray(0, 32); iv = out.subarray(32, 48); macKey = out.subarray(48);
      head = `Key-Derivation: ${kd}\r\nArgon2-Memory: 256\r\nArgon2-Passes: 2\r\nArgon2-Parallelism: 1\r\nArgon2-Salt: ${salt.toString('hex')}\r\n`;
    }
    const c = crypto.createCipheriv('aes-256-cbc', aes, iv); c.setAutoPadding(false);
    secret = Buffer.concat([c.update(priv), c.final()]);
  }
  const sum = crypto.createHmac(version === 2 ? 'sha1' : 'sha256', macKey).update(Buffer.concat([algo, enc, 'my key', key.pub, priv].map(str))).digest('hex');
  const lines = (n, b) => { const l = b.toString('base64').match(/.{1,64}/g); return `${n}: ${l.length}\r\n${l.join('\r\n')}\r\n`; };
  return `PuTTY-User-Key-File-${version}: ${algo}\r\nEncryption: ${enc}\r\nComment: my key\r\n${lines('Public-Lines', key.pub)}${head}${lines('Private-Lines', secret)}${mac ? `Private-MAC: ${sum}\r\n` : ''}`;
}
const publicKey = (text) => { const h = ppk.parse(text); return `${h.algo} ${h['Public-Lines'].toString('base64')}`; };

describe('PuTTY keys', () => {
  it('that cannot be used', async () => {
    const good = await putty('ssh-ed25519', { pass: 'pw' });
    await assert.rejects(ppk.pemFromPpk(good), (e) => e.needPassphrase === true);
    await assert.rejects(ppk.pemFromPpk(good, 'no'), /Wrong passphrase/);
    await assert.rejects(ppk.pemFromPpk('x'), /not a PuTTY key file/);
    await assert.rejects(ppk.pemFromPpk('PuTTY-User-Key-File-2: ssh-rsa\n\nPublic-Lines: 1\nAA=='), /incomplete/);
    await assert.rejects(ppk.pemFromPpk((await putty('ssh-ed25519')).replace('ssh-ed25519', 'ssh-dss')), /ssh-dss is not supported/);
    await assert.rejects(ppk.pemFromPpk((await putty('ssh-ed25519')).replace('my key', 'your key')), /damaged/);
    const a = newKey('ssh-ed25519'), b = newKey('ssh-ed25519');
    await assert.rejects(ppk.pemFromPpk(await putty('ssh-ed25519', { key: { pub: a.pub, priv: b.priv }, mac: false })), /does not match the public part/);
  });
  it('ed25519 with the private part as a number', async () => {
    const k = newKey('ssh-ed25519');
    const seed = Buffer.from(k.priv.subarray(4)).reverse();
    const r = await ppk.pemFromPpk(await putty('ssh-ed25519', { key: { pub: k.pub, priv: str(Buffer.concat([Buffer.alloc(1), seed])) } }));
    assert.deepEqual([r.algo, r.comment, r.version], ['ssh-ed25519', 'my key', 3]);
  });
});

describe('SFTP', () => {
  let root, s;
  const keyFiles = folder();
  before(async () => {
    const all = [];
    for (const [i, a] of [['ssh-rsa', { version: 2 }], ['ssh-rsa', { version: 2, pass: 'пароль' }], ['ssh-rsa', {}], ['ssh-ed25519', { pass: 'pw' }], ['ssh-ed25519', { pass: 'pw', kd: 'Argon2i' }], ['ecdsa-sha2-nistp256', { pass: 'pw', kd: 'Argon2d' }], ['ecdsa-sha2-nistp384', {}], ['ecdsa-sha2-nistp521', { version: 2 }]].entries()) { const t = await putty(...a); fs.writeFileSync(path.join(keyFiles, `k${i}.ppk`), t); all.push([publicKey(t), a[1].pass]); }
    const pem = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem', cipher: 'aes-128-cbc', passphrase: 'pw' }, publicKeyEncoding: { type: 'pkcs1', format: 'pem' } });
    fs.writeFileSync(path.join(keyFiles, 'id_rsa'), pem.privateKey);
    before.keys = all;
    root = folder({ home: {} });
    s = await sshServer(root, { keys: [...all.map((k) => k[0]), 'ssh-rsa ' + require('ssh2').utils.parseKey(pem.privateKey, 'pw').getPublicSSH().toString('base64')] });
  });
  after(() => s.close());
  beforeEach(() => { s.fail.clear(); s.silent.clear(); });
  const connect = async (o) => { const c = new Sshfs(); const r = await c.connect({ host: '127.0.0.1', port: s.port, user: 'user', ...(o && o.keyPath ? {} : { pass: 'secret' }), ...o }); c.info = r; return c; };

  it('every kind of key opens the connection', async () => {
    for (const [i, [, pass]] of before.keys.entries()) await (await connect({ keyPath: path.join(keyFiles, `k${i}.ppk`), passphrase: pass })).logout();
    await (await connect({ keyPath: path.join(keyFiles, 'id_rsa'), passphrase: 'pw' })).logout();
    await assert.rejects(connect({ keyPath: path.join(keyFiles, 'id_rsa') }), /encrypted: enter its passphrase/);
    await assert.rejects(connect({ keyPath: path.join(keyFiles, 'k3.ppk') }), /"Key passphrase" field/);
    await assert.rejects(connect({ keyPath: path.join(keyFiles, 'k3.ppk'), passphrase: 'no' }), /Wrong passphrase/);
    await assert.rejects(connect({ keyPath: path.join(keyFiles, 'none') }), /Cannot read the key file/);
  });
  it('what cannot be connected', async () => {
    await assert.rejects(connect({ host: '' }), /host name/);
    await assert.rejects(connect({ user: '' }), /user name/);
    await assert.rejects(connect({ pass: '' }), /password, or choose a key/);
    await assert.rejects(connect({ pass: 'no' }), /wrong user name, password or key/);
    await assert.rejects(connect({ host: 'no-such-host.invalid' }), /Host not found/);
    const free = net.createServer(); await new Promise((r) => free.listen(0, '127.0.0.1', r)); const port = free.address().port; await new Promise((r) => free.close(r));
    await assert.rejects(connect({ port }), /Connection refused/);
    await assert.rejects(connect({ verifyHost: async () => false }), /not trusted/);
    await assert.rejects(connect({ verifyHost: async () => { throw new Error('asked badly'); } }), /asked badly/);
  });
  it('the password as an answer to a question; the end of the connection is told', async () => {
    const k = await sshServer(root, { keyboard: true });
    let closed = 0, print = '';
    const c = await connect({ port: k.port, onClose: () => closed++, verifyHost: async (_h, _p, fp) => { print = fp; return true; } });
    assert.match(print, /^SHA256:[\w+/]{43}$/);
    assert.deepEqual([c.info.home, c.base], ['/home', `user@127.0.0.1:${k.port}`]);
    k.drop();
    for (let i = 0; i < 100 && !closed; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(closed, 1);
    k.close();
    s.fail.add('REALPATH');
    assert.equal((await connect()).home, '/');
  });
  it('files and folders', async () => {
    const c = await connect();
    const d = folder({ up: 'hello', two: 'second' });
    const when = new Date('2010-01-01T00:00:00Z');
    fs.utimesSync(path.join(d, 'up'), when, when);
    let sent = 0;
    await c.upload(path.join(d, 'up'), '/a/b', 'x.txt', false, { onData: (n) => { sent += n; }, onReq: () => {} });
    assert.equal(sent, 5);
    fs.symlinkSync(path.join(root, 'a', 'b'), path.join(root, 'a', 'link'), 'junction');
    fs.symlinkSync(path.join(root, 'gone'), path.join(root, 'a', 'broken'), 'junction');
    const list = (await c.list('/a')).sort((x, y) => (x.name < y.name ? -1 : 1));
    assert.deepEqual(list.map((e) => [e.name, e.isDir]), [['b', true], ['broken', false], ['link', true]]);
    assert.deepEqual((await c.list('/a/b')).map((e) => [e.name, e.size, e.mtime]), [['x.txt', 5, when.getTime()]]);
    assert.ok((await c.list()).some((e) => e.name === 'home'));
    await assert.rejects(c.upload(path.join(d, 'two'), '/a/b', 'x.txt', false), /already exists/);
    s.fail.add('SETSTAT');
    await c.upload(path.join(d, 'two'), '/a/b', 'x.txt', true);
    let got = 0;
    await c.download('/a/b/x.txt', path.join(d, 'down'), { onData: (n) => { got += n; }, onReq: () => {} });
    assert.deepEqual([fs.readFileSync(path.join(d, 'down'), 'utf8'), got], ['second', 6]);
    await c.rename('/a/b/x.txt', 'y.txt');
    fs.rmSync(path.join(root, 'a', 'link')); fs.rmSync(path.join(root, 'a', 'broken'));
    await c.mkdir('/a/b', 'c');
    await c.remove(['/a']);
    assert.ok(!fs.existsSync(path.join(root, 'a')));
    await c.logout();
    await new Sshfs().logout();
  });
  it('failures while something is transferred', async () => {
    const c = await connect();
    const d = folder({ up: 'hello' });
    await assert.rejects(c.download('/none', path.join(d, 'x')), /No such file|ENOENT/);
    fs.writeFileSync(path.join(root, 'big'), Buffer.alloc(3e6));
    await assert.rejects(c.download('/big', path.join(d, 'x'), { onReq: (r) => setTimeout(() => r.destroy(), 1) }), /interrupted/);
    await assert.rejects(c.download('/big', path.join(d, 'no', 'x')), /ENOENT/);
    await assert.rejects(c.upload(path.join(d, 'none'), '/', 'x', true), /ENOENT/);
    s.fail.add('OPEN');
    await assert.rejects(c.upload(path.join(d, 'up'), '/', 'x', true), /the test wants it/);
    await c.logout();
  });
  it('a lost connection: what runs and what is asked later ends with an error, nothing waits for ever', async () => {
    const d = folder({ up: Buffer.alloc(3e6) });
    fs.writeFileSync(path.join(root, 'big'), Buffer.alloc(30e6));
    const soon = (p) => Promise.race([p, new Promise((_r, bad) => setTimeout(() => bad(new Error('NO ANSWER')), 3000))]);
    const lost = { code: 'CONN_LOST', message: 'The connection was lost' };
    let c = await connect();
    assert.equal(c.lost, false);
    let first = true;
    await assert.rejects(soon(c.download('/big', path.join(d, 'x'), { onData: () => { if (first) { first = false; s.cut(); } } })), /lost|interrupted|No response/);
    for (let i = 0; i < 100 && !c.lost; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(c.lost, true);
    await assert.rejects(soon(c.download('/big', path.join(d, 'x'))), lost);
    await assert.rejects(soon(c.upload(path.join(d, 'up'), '/', 'y', true)), lost);
    await assert.rejects(soon(c.list('/')), lost);
    await assert.rejects(soon(c.rename('/big', 'z')), lost);
    await assert.rejects(soon(c.openDownload('/big')), lost);
    await c.logout();
    // a silent server: the end of the connection on this side ends the call, too
    s.silent.add('OPENDIR').add('OPEN');
    c = await connect();
    const list = assert.rejects(soon(c.list('/')), lost), down = assert.rejects(soon(c.download('/big', path.join(d, 'x'))), lost);
    await new Promise((r) => setTimeout(r, 50));
    await c.logout();
    await list; await down;
    fs.rmSync(path.join(root, 'big'));
  });
  it('a part of a file for the player', async () => {
    const c = await connect();
    fs.writeFileSync(path.join(root, 'v'), '0123456789'); fs.writeFileSync(path.join(root, 'empty'), '');
    const part = async (range, file = '/v') => { const r = await c.openDownload(file, range); let t = ''; for await (const x of r) t += x; return [r.statusCode, t, r.headers['content-range'], r.headers['content-length']]; };
    assert.deepEqual(await part(), [200, '0123456789', undefined, '10']);
    assert.deepEqual(await part('bytes=2-4'), [206, '234', 'bytes 2-4/10', '3']);
    assert.deepEqual(await part('bytes=7-99'), [206, '789', 'bytes 7-9/10', '3']);
    assert.deepEqual(await part('bytes=-3'), [206, '789', 'bytes 7-9/10', '3']);
    assert.deepEqual(await part(undefined, '/empty'), [200, '', undefined, '0']);
    await c.logout();
  });
  it('the console', async () => {
    const c = await connect();
    let out = '', closed = 0;
    const until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(f(), out); };
    c.writeShell('nobody listens'); c.resizeShell(1, 1);
    await c.openShell({}, (d) => { out += d; }, () => closed++);
    await until(() => out === '$ ');
    c.writeShell('ls'); c.resizeShell(100, 30);
    await until(() => out === '$ ls' && s.sizes.length === 2);
    assert.deepEqual(s.sizes, [[80, 24], [100, 30]]);
    c.writeShell('exit');
    await until(() => closed === 1 && /bye/.test(out));
    await c.openShell({ cols: 10, rows: 5 }, () => {}, () => closed++);
    await c.openShell({ cols: 10, rows: 5 }, () => {}, () => closed++);
    await until(() => closed === 2);
    await c.logout();
    s.fail.add('shell');
    await assert.rejects((await connect()).openShell({}, () => {}, () => {}));
  });
});

describe('the keys of the program', () => {
  const calls = {};
  const home = folder();
  sshkeys.register({ handle: (n, f) => { calls[n] = f; } }, { getPath: () => home });
  it('are copied, read, restored and looked at', async () => {
    const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nx';
    const d = folder({ 'my key': key, big: Buffer.alloc(70000) });
    const r = await calls['keys:store'](null, { path: path.join(d, 'my key'), id: 'c/1' });
    assert.deepEqual([r.path, r.name, r.supported], [path.join(home, 'ssh-keys', 'c_1__my_key'), 'my_key', true]);
    assert.match(path.basename((await calls['keys:store'](null, { path: path.join(d, 'my key') })).path), /^[0-9a-f]{8}__my_key$/);
    const t = await calls['keys:read'](null, { path: r.path });
    assert.equal(Buffer.from(t.b64, 'base64').toString(), key);
    const w = await calls['keys:write'](null, { id: 7, name: '', b64: t.b64 });
    assert.deepEqual([path.basename(w.path), fs.readFileSync(w.path, 'utf8')], ['7__key', key]);
    assert.equal((await calls['keys:inspect'](null, { path: path.join(d, 'big') })).error, 'Not a key file');
    assert.ok((await calls['keys:inspect'](null)).error);
  });
  it('kinds', () => {
    const k = (t) => { const r = sshkeys.inspect(t); return [r.format, r.supported]; };
    assert.deepEqual(k('PuTTY-User-Key-File-3: ssh-rsa\n'), ['ppk3', true]);
    assert.deepEqual(k('PuTTY-User-Key-File-2: ssh-dss\n'), ['ppk2', true]);
    assert.deepEqual(k('PuTTY-User-Key-File-3: ssh-dss\n'), ['ppk3', false]);
    assert.deepEqual(k('hello'), ['unknown', false]);
  });
});
