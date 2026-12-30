'use strict';
// The client of a Synology NAS (src/main/synology.js) with a small NAS in memory.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Syno } = require('../src/main/synology.js');
const { synoServer } = require('./helpers/synoserver.js');
const { folder } = require('./helpers/files.js');

const login = { user: 'user', pass: 'secret' };
let s;
test.beforeEach(async () => { s = await synoServer(); });
test.afterEach(() => { s.close(); delete global.devlog; });
const connect = async (more) => { const c = new Syno(); await c.connect({ url: s.url, ...login, ...more }); return c; };

test('files and folders: list, make, rename, delete', async () => {
  global.devlog = () => {};
  const c = await connect();
  assert.strictEqual(c.route, 'lan');
  s.put('/video');
  assert.deepStrictEqual(await c.list('/'), [{ name: 'home', isDir: true, size: -1, mtime: 1000000 }, { name: 'video', isDir: true, size: -1, mtime: 0 }]);
  s.put('/home/a.txt', 'abc'); s.put('/home/b.txt', ''); await c.mkdir('/home', 'имя');
  s.page = 2; // the answer comes in parts
  assert.deepStrictEqual(await c.list('/home'), [{ name: 'a.txt', isDir: false, size: 3, mtime: 2000000 }, { name: 'b.txt', isDir: false, size: 0, mtime: 2000000 }, { name: 'имя', isDir: true, size: -1, mtime: 0 }]);
  await c.rename('/home/a.txt', 'c.txt');
  await c.remove(['/home/b.txt', '/home/имя']);
  assert.deepStrictEqual((await c.list('/home')).map((x) => x.name), ['c.txt']);
  await assert.rejects(c.list('/none'), /No such file or directory/);
  await assert.rejects(c.call('SYNO.X', 'y'), /method does not exist/);
  s.once(/rename/, { error: 9999 });
  await assert.rejects(c.rename('/x', 'y'), /DSM error 9999/);
  s.once(/List list/, { status: 200, type: 'application/json', body: '{"success":true,"data":{}}' });
  assert.deepStrictEqual(await c.list('/home'), []);
  s.once(/list_share/, { status: 200, type: 'application/json', body: '{"success":true,"data":{}}' });
  assert.deepStrictEqual(await c.list(''), []);
  await c.logout(); await c.logout();
  assert.strictEqual(s.sids.size, 0);
});

test('deleting: an old DSM, an error of the task, no task, too long', async (t) => {
  let c = await connect();
  s.once(/Delete start/, { status: 200, type: 'application/json', body: '{"success":true,"data":{}}' });
  await c.remove(['/x']);
  for (const [e, re] of [[{ path: '/x', code: 5 }, /Cannot delete: \/x \(DSM error 5\)/], [{}, /Cannot delete: $/]]) {
    s.once(/Delete status/, { status: 200, type: 'application/json', body: JSON.stringify({ success: true, data: { finished: true, errors: [e] } }) });
    await assert.rejects(c.remove(['/x']), re);
  }
  s.deleteRounds = 99;
  const now = Date.now();
  let calls = 0;
  t.mock.method(Date, 'now', () => now + (calls++ ? 16 * 60000 : 0));
  await assert.rejects(c.remove(['/x']), /takes too long/);
  t.mock.restoreAll();
  s.apis = { 'SYNO.API.Auth': { path: 'auth.cgi' } };
  c = await connect();
  s.log.length = 0;
  await c.remove(['/x']);
  assert.deepStrictEqual(s.log, ['SYNO.FileStation.Delete delete']);
});

test('the login: wrong password, second step, unknown code', async () => {
  await assert.rejects(connect({ pass: 'no' }), (e) => /Wrong user name/.test(e.message) && e.code === 400);
  for (const [code, re] of [[105, /No permission/], [777, /Login failed \(code 777\)/]]) { s.once(/Auth login/, { error: code }); await assert.rejects(connect(), re); }
  const two = await synoServer({ otp: '123' });
  try {
    const c = new Syno();
    await assert.rejects(c.connect({ url: two.url, ...login }), /verification code is required/);
    await assert.rejects(c.connect({ url: two.url, ...login, otp: '9' }), /code is wrong/);
    assert.strictEqual((await c.connect({ url: two.url, ...login, otp: ' 123 ' })).base, two.url);
  } finally { two.close(); }
});

test('a session that ended is opened again, once', async () => {
  const d = folder({ up: 'x' });
  s.put('/home/f', 'data');
  const c = await connect();
  const again = async (fn) => { s.sids.clear(); const n = s.logins; await fn(); assert.strictEqual(s.logins, n + 1); };
  await again(() => c.list('/home'));
  await again(() => c.download('/home/f', path.join(d, 'f')));
  await again(() => c.thumbnail('/home/f'));
  await again(async () => { for await (const _x of await c.openDownload('/home/f')); });
  for (let i = 0; i < 2; i++) s.once(/List list/, { error: 106 });
  await assert.rejects(c.list('/home'), /Session timed out/);
});

test('a 502 of the relay is tried again', async (t) => {
  const c = await connect();
  const wait = global.setTimeout;
  t.mock.method(global, 'setTimeout', (fn, ms, ...a) => wait(fn, ms > 900 && ms < 3000 ? 1 : ms, ...a));
  s.once(/List list/, { status: 502 }); s.once(/List list/, { status: 503 });
  assert.deepStrictEqual(await c.list('/home'), []);
  for (let i = 0; i < 3; i++) s.once(/List list/, { status: 504 });
  await assert.rejects(c.list('/home'), /HTTP 504/);
  s.once(/List list/, { status: 404 });
  await assert.rejects(c.list('/home'), /Not a Synology API response \(HTTP 404\)/);
});

test('download: the data, progress, errors, a broken connection', async () => {
  const lines = [];
  global.devlog = (_t, l) => lines.push(l);
  const d = folder({});
  const data = Buffer.alloc(9 << 20, 'abc');
  s.files.set('/home/big', { data });
  const c = await connect();
  let n = 0, req;
  await c.download('/home/big', path.join(d, 'big'), { onData: (x) => { n += x; }, onReq: (r) => { req = r; } });
  assert.ok(fs.readFileSync(path.join(d, 'big')).equals(data) && n === data.length && req);
  assert.ok(lines.some((l) => /download done/.test(l)));
  await assert.rejects(c.download('/home/none', path.join(d, 'x')), /No such file/);
  await assert.rejects(c.download('/home/big', path.join(d, 'no', 'x')), /ENOENT/);
  s.once(/Download/, { status: 500 });
  await assert.rejects(c.download('/home/big', path.join(d, 'x')), /HTTP 500/);
  s.once(/Download/, { error: 9999 });
  await assert.rejects(c.download('/home/big', path.join(d, 'x')), /DSM error 9999/);
  s.once(/Download/, { cut: true });
  await assert.rejects(c.download('/home/big', path.join(d, 'x')));
});

test('a stream for the player, with a range; thumbnails', async () => {
  const text = async (r) => { const b = []; for await (const x of r) b.push(x); return Buffer.concat(b).toString(); };
  s.put('/home/v.mp4', '0123456789');
  const c = await connect();
  assert.strictEqual(await text(await c.openDownload('/home/v.mp4')), '0123456789');
  const part = await c.openDownload('/home/v.mp4', 'bytes=2-4');
  assert.deepStrictEqual([part.statusCode, await text(part)], [206, '234']);
  await assert.rejects(c.openDownload('/home/no'), /No such file/);
  s.once(/Download/, { error: 9999 });
  await assert.rejects(c.openDownload('/home/no'), /DSM error 9999/);
  s.once(/Download/, { status: 500 });
  await assert.rejects(c.openDownload('/home/v.mp4'), /HTTP 500/);
  assert.strictEqual((await c.thumbnail('/home/v.mp4')).toString(), '0123456789');
  assert.strictEqual(await c.thumbnail('/home/no'), null);
  s.once(/Thumb/, { status: 404 });
  assert.strictEqual(await c.thumbnail('/home/v.mp4'), null);
  s.once(/Thumb/, { body: Buffer.alloc((8 << 20) + 1) });
  await assert.rejects(c.thumbnail('/home/v.mp4'), /too large/);
  delete c.apis['SYNO.FileStation.Thumb'];
  assert.strictEqual(await c.thumbnail('/home/v.mp4'), null);
});

test('upload: the file, an existing one, errors', async () => {
  const d = folder({ 'f.bin': Buffer.alloc(200000, 7) });
  const f = path.join(d, 'f.bin');
  const c = await connect();
  let n = 0;
  await c.upload(f, '/home', 'имя.bin', false, { onData: (x) => { n += x; } });
  assert.ok(s.files.get('/home/имя.bin').data.equals(fs.readFileSync(f)) && n === 200000);
  await assert.rejects(c.upload(f, '/home', 'имя.bin', false), /already exists/);
  await c.upload(f, '/home', 'имя.bin', true);
  await c.upload(f, '/home', 'a"b', true);
  assert.ok(s.files.has('/home/a_b'));
  s.once(/Upload/, { status: 502, body: '<html>' });
  await assert.rejects(c.upload(f, '/home', 'x', true), /HTTP 502/);
  s.once(/Upload/, { error: 9999 });
  await assert.rejects(c.upload(f, '/home', 'x', true), /DSM error 9999/);
  await assert.rejects(c.upload(path.join(d, 'none'), '/home', 'x', true), /ENOENT/);
  await assert.rejects(c.upload(d, '/home', 'x', true), /EISDIR|ENOENT/, 'a file that cannot be read');
});

test('an old DSM without the list of its programs still gets the usual addresses', async () => {
  s.put('/home/f', 'x');
  s.apis = {};
  const d = folder({ f: 'y' });
  const c = await connect();
  await c.download('/home/f', path.join(d, 'g'));
  await c.upload(path.join(d, 'f'), '/home', 'f', true);
  for await (const x of await c.openDownload('/home/f')) assert.strictEqual(String(x), 'y');
});

test('addresses: redirects, a server that is silent, bad input', async (t) => {
  const seen = [];
  const web = http.createServer((q, r) => {
    seen.push(q.method);
    if (q.url.startsWith('/webapi')) { r.writeHead(302, { Location: s.url + q.url }); r.end(); } else if (q.url === '/303') { r.writeHead(303, { Location: s.url + '/webapi/query.cgi?api=SYNO.API.Info' }); r.end(); }
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${web.address().port}`;
  try {
    const c = new Syno();
    assert.strictEqual((await c.connect({ url, ...login })).base, s.url, 'the address after the redirect is used from then on');
    assert.ok((await Syno.fetchJson(url + '/303', { method: 'POST', body: 'x' })).data.success);
    await assert.rejects(Syno.fetchJson(url + '/silent', { timeout: 60 }), /timed out/);
  } finally { web.closeAllConnections(); web.close(); }
  for (const [u, re] of [['', /Enter the address/], ['http://[', /not valid/]]) await assert.rejects(Syno.candidates(u), re);
  s.once(/Info/, { error: 100 });
  await assert.rejects(connect(), /did not answer the API info/);
  const real = Syno.fetchJson;
  t.after(() => { Syno.fetchJson = real; });
  const asked = [];
  Syno.fetchJson = async (u) => { asked.push(u); if (/global/.test(u)) throw new Error('down'); return { data: { server: { interface: [{ ip: '8.8.8.8' }, { ip: 'fe80::1' }], ddns: ['a.b', 5, 'NULL'] } } }; };
  const list = await Syno.candidates('https://nas.fr.quickconnect.to');
  assert.deepStrictEqual(asked, ['https://global.quickconnect.to/Serv.php', 'https://fr.quickconnect.to/Serv.php']);
  assert.deepStrictEqual(list.map((x) => x.url), ['https://[fe80::1]:5001', 'https://8.8.8.8:5001', 'https://a.b:5001', 'https://nas.fr.quickconnect.to']);
  Syno.fetchJson = async () => ({ data: { server: 5, service: null, smartdns: { lan: {} } } });
  assert.strictEqual((await Syno.candidates('nas')).length, 1);
  Syno.fetchJson = async () => ({ data: { server: { interface: 5 } } });
  assert.deepStrictEqual((await Syno.candidates('nas')).map((x) => x.route), ['relay']);
});
