'use strict';
// The calls of the page to the main process that work with servers: NAS, SSH, FTP, WebDAV, Dropbox, Google Drive, the stream for the player,
// the file database of a server, the settings in the cloud. All servers are small ones on this computer (tests/helpers).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');
const { synoServer } = require('../helpers/synoserver.js');
const { sshServer } = require('../helpers/sshserver.js');
const { cloudServer } = require('../helpers/cloudserver.js');
const { MockFtp } = require('../helpers/ftpserver.js');
const { MockDav } = require('../helpers/davserver.js');

let c, nas, ssh, cloud, ftp, dav, out = '';
test.before(async () => {
  [nas, cloud, ftp, dav] = await Promise.all([synoServer(), cloudServer(), new MockFtp().start(), new MockDav({ auth: 'basic' }).start()]);
  c = await Commander.start({ env: cloud.env() });
  c.app.process().stdout.on('data', (d) => { out += d; });
  ssh = await sshServer(c.dir({ home: { 'a.txt': 'ssh text' } }));
});
test.after(async () => { if (c) await c.end(); nas.close(); cloud.close(); if (ssh) ssh.close(); await ftp.stop(); await dav.stop(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const main = (fn, arg) => c.app.evaluate(fn, arg);
const answer = (n) => main(({ dialog }, r) => { global.asked = null; dialog.showMessageBox = async (_w, o) => { global.asked = o.title; return { response: r }; }; }, n);
const nasLogin = { id: 'nas', user: 'user', pass: 'secret' };
const names = async (id, p) => (await c.call('nasList', { id, path: p })).items.map((x) => x.name).sort();

test('a NAS: connect, folders, single files, disconnect', async () => {
  assert.match((await c.call('nasConnect', { id: 'nas' })).error, /Enter the user name/);
  assert.match((await c.call('nasList', { id: 'nas', path: '/' })).error, /Not connected/);
  for (let i = 0; i < 2; i++) assert.strictEqual((await c.call('nasConnect', { ...nasLogin, url: nas.url })).route, 'lan');
  await same(() => nas.sids.size, 1, 'the first login is ended');
  const d = c.dir({ 'f.txt': 'data' });
  assert.ok((await c.call('nasMkdir', { id: 'nas', parent: '/home', name: 'x' })).ok);
  assert.ok((await c.call('nasPut', { id: 'nas', localFile: path.join(d, 'f.txt'), destFolder: '/home/x', name: 'f.txt' })).ok);
  assert.ok((await c.call('nasRename', { id: 'nas', path: '/home/x/f.txt', name: 'g.txt' })).ok);
  assert.strictEqual(fs.readFileSync((await c.call('nasTemp', { id: 'nas', path: '/home/x/g.txt' })).file, 'utf8'), 'data');
  assert.ok((await c.call('nasDelete', { id: 'nas', paths: ['/home/x/g.txt'] })).ok);
  assert.deepStrictEqual(await names('nas', '/home/x'), []);
  assert.deepStrictEqual(await c.call('nasPing', { id: 'nas' }), { ok: true });
  nas.once(/list_share/, { error: 105 });
  assert.match((await c.call('nasPing', { id: 'nas' })).error, /No permission/);
  await c.call('nasDisconnect', { id: 'nas' }); await c.call('nasDisconnect', { id: 'nas' });
  assert.match((await c.call('nasPing', { id: 'nas' })).error, /Not connected/);
});

test('folders to a server and back; what exists is kept or replaced; errors are told', async () => {
  await c.call('nasConnect', { ...nasLogin, url: nas.url });
  const d = c.dir({ t: { 'a.txt': 'a', sub: { 'b.txt': 'bb' } }, out: {} });
  const up = (overwrite, sources = [path.join(d, 't')]) => c.call('nasUpload', { id: 'nas', jobId: 'u', sources, destPath: '/home', overwrite });
  assert.deepStrictEqual(await up('skip'), { errors: [], cancelled: false });
  assert.match((await up('skip')).errors.join(), /a\.txt: .*exists/);
  assert.deepStrictEqual((await up('all')).errors, []);
  assert.match((await up('all', [path.join(d, 'none')])).error, /ENOENT/);
  const down = (o) => c.call('nasDownload', { id: 'nas', jobId: 'd', base: '/home', items: [{ name: 't', isDir: true }], destDir: path.join(d, 'out'), overwrite: 'skip', ...o });
  assert.deepStrictEqual((await down()).errors, []);
  assert.strictEqual(fs.readFileSync(path.join(d, 'out', 't', 'sub', 'b.txt'), 'utf8'), 'bb');
  assert.strictEqual((await down()).skipped, 2);
  await down({ rename: 'r' });
  assert.ok(fs.existsSync(path.join(d, 'out', 'r', 'a.txt')));
  await down({ items: [{ dir: '/home/t', name: 'a.txt', as: 'n.txt', mtime: 1.5e12, size: 1 }, { name: 'gone.txt' }], overwrite: 'all' });
  assert.strictEqual(fs.statSync(path.join(d, 'out', 'n.txt')).mtimeMs, 1.5e12);
  assert.match((await down({ items: [{ name: 'gone.txt' }] })).errors[0], /gone\.txt: No such file/);
  assert.ok(!fs.readdirSync(path.join(d, 'out')).some((n) => /part/.test(n)), 'nothing unfinished stays');
});

test('a transfer is cancelled', async () => {
  await c.call('nasConnect', { ...nasLogin, url: nas.url });
  nas.files.set('/home/big', { data: Buffer.alloc(60 << 20) });
  const d = c.dir({ big: Buffer.alloc(60 << 20), out: {} });
  nas.slow = true;
  const stopped = (call, o) => c.win.evaluate(([n, a]) => new Promise((resolve) => { const off = api.onProgress((p) => { if (p.done) { off(); api.cancelOp(a.jobId); } }); api[n](a).then(resolve); }), [call, o]);
  const r = await stopped('nasDownload', { id: 'nas', jobId: 'c1', base: '/home', items: [{ name: 'big', size: 60 << 20 }], destDir: path.join(d, 'out'), overwrite: 'all' });
  assert.deepStrictEqual([r.cancelled, r.errors, fs.readdirSync(path.join(d, 'out'))], [true, [], []]);
  const u = await stopped('nasUpload', { id: 'nas', jobId: 'c2', sources: [path.join(d, 'big')], destPath: '/home/t', overwrite: 'all' });
  assert.deepStrictEqual([u.cancelled, u.errors, nas.files.has('/home/t/big')], [true, [], false]);
  nas.slow = false;
});

test('SSH: the key of the host is asked once, a changed one again', async () => {
  const con = (more) => c.call('sshConnect', { id: 'ssh', host: '127.0.0.1', port: ssh.port, user: 'user', pass: 'secret', ...more });
  await answer(1);
  assert.ok((await con()).error);
  assert.strictEqual(await main(() => global.asked), 'New SSH host');
  await answer(0);
  assert.strictEqual((await con()).home, '/home');
  await answer(5);
  assert.ok((await con()).ok); assert.strictEqual(await main(() => global.asked), null);
  const known = path.join(c.home, 'known_hosts.json');
  const good = fs.readFileSync(known, 'utf8');
  fs.writeFileSync(known, good.replace(/": ".*"/, '": "other"'));
  await answer(0);
  assert.ok((await con()).error); assert.strictEqual(await main(() => global.asked), 'Host key changed');
  await answer(1);
  assert.ok((await con()).ok);
  assert.strictEqual(fs.readFileSync(known, 'utf8'), good);
  assert.deepStrictEqual(await names('ssh', '/home'), ['a.txt']);
});

test('SSH: the console, its end, the end of the connection', async () => {
  await c.win.evaluate(() => { window.got = ''; window.ends = []; api.onSshData((m) => { got += typeof m.data === 'string' ? m.data : new TextDecoder().decode(m.data); }); api.onSshClosed((m) => ends.push(!!m.connection)); });
  assert.ok((await c.call('sshShell', { id: 'ssh', cols: 80, rows: 24 })).ok);
  await c.call('sshResize', { id: 'ssh', cols: 100, rows: 30 });
  await c.call('sshWrite', { id: 'ssh', data: 'hello' });
  await c.win.evaluate(() => api.sshWrite({ id: 'ssh', data: new Uint8Array([33]) }));
  await until('the console answers', () => c.win.evaluate(() => /hello!/.test(got)));
  await until('the new size', () => ssh.sizes.some(([a]) => a === 100));
  await c.call('sshWrite', { id: 'ssh', data: 'exit' });
  await until('the console ends', () => c.win.evaluate(() => ends.length === 1));
  await c.call('sshWrite', { id: 'none', data: 'x' }); await c.call('sshResize', { id: 'none' });
  assert.match((await c.call('sshShell', { id: 'nas' })).error, /no console/);
  ssh.drop();
  await until('the window learns it', () => c.win.evaluate(() => ends.includes(true)));
  assert.match((await c.call('nasList', { id: 'ssh', path: '/' })).error, /Not connected/);
});

test('SSH: a lost connection ends the job with one error, Cancel leaves a server that is silent', async () => {
  const con = () => c.call('sshConnect', { id: 'cut', host: '127.0.0.1', port: ssh.port, user: 'user', pass: 'secret' });
  await answer(0);
  assert.ok((await con()).ok);
  const d = c.dir({ big: Buffer.alloc(40 << 20), b: 'b', dir: { c: 'c' }, out: { b: 'is there' } });
  await c.call('nasUpload', { id: 'cut', jobId: 'put', sources: ['big', 'b', 'dir'].map((x) => path.join(d, x)), destPath: '/up', overwrite: 'all' });
  const down = { id: 'cut', base: '/up', items: [{ name: 'big', size: 40 << 20 }, { name: 'b', size: 1 }, { name: 'dir', isDir: true }], destDir: path.join(d, 'out'), overwrite: 'skip' };
  const run = (call, a) => c.win.evaluate(([n, o]) => { window.got = null; window.moved = 0; api.onProgress((p) => { if (p.id === o.jobId && p.done) moved++; }); api[n](o).then((r) => { got = r; }); }, [call, a]);
  const moved = () => until('it runs', () => c.win.evaluate(() => moved > 0)), got = () => until('the end of the job', () => c.win.evaluate(() => got));
  await run('nasDownload', { ...down, jobId: 'l1' });
  await moved();
  ssh.cut();
  let r = await got();
  assert.deepStrictEqual(r.errors, ['The connection was lost. Files that were not copied: 2']); // (big and dir/c: b is there and was to be skipped)
  assert.deepStrictEqual(fs.readdirSync(path.join(d, 'out')), ['b'], 'nothing unfinished stays');
  assert.ok((await con()).ok);
  await run('nasUpload', { id: 'cut', jobId: 'l2', sources: [path.join(d, 'big'), path.join(d, 'dir')], destPath: '/up2', overwrite: 'all' });
  await moved();
  ssh.cut();
  r = await got();
  assert.deepStrictEqual(r.errors, ['The connection was lost. Files that were not copied: 2']);
  // the server is there, but says nothing
  for (const [silent, call, o] of [['OPEN', 'nasDownload', { ...down, overwrite: 'all' }], ['OPENDIR', 'nasDownload', { ...down, items: down.items.slice(2) }], ['OPEN', 'nasUpload', { id: 'cut', sources: [path.join(d, 'b')], destPath: '/up', overwrite: 'all' }]]) {
    assert.ok((await con()).ok);
    ssh.silent.add(silent);
    await run(call, { ...o, jobId: 'quiet' });
    await new Promise((ok) => setTimeout(ok, 300));
    assert.strictEqual(await c.win.evaluate(() => got), null);
    await c.win.evaluate(() => { api.cancelOp('quiet'); });
    r = await got();
    assert.deepStrictEqual([r.cancelled, r.errors], [true, []], call + ' ' + silent);
    ssh.silent.clear();
    await c.call('nasDisconnect', { id: 'cut' });
  }
});

test('FTP and WebDAV', async () => {
  ftp.put('a.txt', 'ftp text');
  for (const host of [`ftp://127.0.0.1:${ftp.port}/x`, '127.0.0.1']) assert.ok((await c.call('ftpConnect', { id: 'ftp', host, port: ftp.port, user: 'test', pass: 'secret', security: 'none', cmds: ['NOOP', ' '] })).ok, host);
  assert.deepStrictEqual(await names('ftp', '/'), ['a.txt']);
  assert.ok((await c.call('ftpConnect', { id: 'x', host: '127.0.0.1', port: ftp.port, user: 'test', pass: 'no', security: 'none' })).error);
  dav.put('/b.txt', 'dav');
  for (let i = 0; i < 2; i++) assert.ok((await c.call('davConnect', { id: 'dav', url: dav.url, user: 'test', pass: 'secret' })).ok);
  assert.deepStrictEqual(await names('dav', '/'), ['b.txt']);
  assert.match((await c.call('davConnect', { id: 'x', url: dav.url, user: 'test', pass: 'no' })).error, /Login failed/);
});

test('Dropbox and Google Drive: the sign-in in the browser and the connection', async () => {
  cloud.dbx.set('/d.txt', { data: Buffer.from('dbx') }); cloud.gfile('g.txt', 'gd');
  const signIn = async (call, o) => {
    out = '';
    const done = c.call(call, o);
    await until('the address for the browser', () => /open this address: (\S+)/.test(out));
    const u = new URL(/open this address: (\S+)/.exec(out)[1]);
    await fetch(`${u.searchParams.get('redirect_uri')}?code=${cloud.code}&state=${u.searchParams.get('state')}`);
    return done;
  };
  const g = await signIn('cloudGoogleSignIn', { clientId: 'i', clientSecret: 's' });
  assert.strictEqual(g.refreshToken, cloud.refresh, JSON.stringify(g));
  const b = await signIn('cloudDropboxSignIn', { appKey: 'k' });
  assert.strictEqual(b.refreshToken, cloud.refresh, JSON.stringify(b));
  await c.call('cloudCancelSignIn');
  for (let i = 0; i < 2; i++) assert.strictEqual((await c.call('cloudConnect', { id: 'dbx', kind: 'dropbox', appKey: 'k', refreshToken: cloud.refresh })).account, 'me@example.com');
  await c.call('cloudConnect', { id: 'gd', kind: 'gdrive', clientId: 'i', clientSecret: 's', refreshToken: cloud.refresh });
  assert.deepStrictEqual([await names('dbx', '/'), await names('gd', '/')], [['d.txt'], ['g.txt']]);
  assert.ok((await c.call('cloudConnect', { id: 'x', kind: 'gdrive', refreshToken: 'wrong' })).error);
  await main(() => { delete process.env.COMMANDER_NO_BROWSER; global.opened.length = 0; });
  const wait = c.call('cloudGoogleSignIn', { clientId: 'i', clientSecret: 's' });
  await until('the real browser would open', () => main(() => global.opened.length === 1));
  await c.call('cloudCancelSignIn');
  assert.ok((await wait).error);
  await main(() => { process.env.COMMANDER_NO_BROWSER = '1'; });
});

test('files of a server are played from an address of this computer only', async () => {
  nas.put('/home/v.mp4', '0123456789'); nas.put('/home/odd', 'x');
  const { url } = await c.call('nasStreamUrl', { id: 'nas', path: '/home/v.mp4' });
  assert.match(url, /^http:\/\/127\.0\.0\.1:/);
  const r = await fetch(url);
  assert.deepStrictEqual([r.status, r.headers.get('content-type'), await r.text()], [200, 'video/mp4', '0123456789']);
  const p = await fetch(url, { headers: { Range: 'bytes=2-4' } });
  assert.deepStrictEqual([p.status, p.headers.get('content-range'), await p.text()], [206, 'bytes 2-4/10', '234']);
  assert.strictEqual((await fetch((await c.call('nasStreamUrl', { id: 'nas', path: '/home/odd' })).url)).headers.get('content-type'), 'application/octet-stream');
  const u = new URL(url), [, token] = u.pathname.split('/');
  for (const [p2, status] of [['/wrong/nas/nas?p=/home/v.mp4', 403], [`/${token}/x`, 403], [`/${token}/nas/none?p=/x`, 404], [`/${token}/nas/nas`, 404], [`/${token}/nas?p=x`, 404], [`/${token}/tc/none`, 404], [`/${token}/nas/nas?p=/home/none`, 502]]) assert.strictEqual((await fetch(u.origin + p2)).status, status, p2);
  assert.match((await c.call('nasStreamUrl', { id: 'none', path: '/x' })).error, /Not connected/);
});

test('sound and video that the page cannot play are converted', async (t) => {
  const ffmpeg = require('ffmpeg-static');
  if (!await c.call('mediaFfmpeg')) return t.skip('no ffmpeg');
  const d = c.dir();
  const make = (...a) => assert.strictEqual(require('child_process').spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=duration=1', ...a]).status, 0);
  make('-c:a', 'ac3', path.join(d, 'a.ac3')); make('-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x64:rate=5', '-c:v', 'mpeg4', '-c:a', 'ac3', path.join(d, 'v.avi'));
  for (const [n, audioOnly, type] of [['a.ac3', true, 'audio/flac'], ['a.ac3', false, 'audio/mp4'], ['v.avi', false, 'video/mp4']]) {
    const m = await c.call('mediaPrepare', { kind: 'file', value: path.join(d, n), audioOnly });
    const r = await fetch(m.url + '?t=0.2');
    assert.strictEqual(r.headers.get('content-type'), type); assert.ok((await r.arrayBuffer()).byteLength > 100, n);
  }
  for (let i = 0; i < 50; i++) await c.call('mediaPrepare', { kind: 'file', value: path.join(d, 'a.ac3') });
  assert.ok((await c.call('mediaPrepare', { kind: 'file', value: path.join(d, 'none') })).error);
});

test('a player that goes away leaves no FTP connection open, and the refusal of a server is told', async () => {
  fs.writeFileSync(path.join(ftp.root, 'v.wmv'), Buffer.alloc(30e6));
  const r = await c.call('ftpConnect', { id: 'ftpv', host: '127.0.0.1', port: ftp.port, user: 'test', pass: 'secret', security: 'none' });
  assert.ok(!r.error, r.error);
  const { url } = await c.call('nasStreamUrl', { id: 'ftpv', path: '/v.wmv' });
  const open = () => ftp.connects - ftp.disconnects, before = open(), made = ftp.connects;
  for (let i = 0; i < 5; i++) { // the player leaves while the login still runs
    const q = require('http').get(url); q.on('error', () => {});
    q.on('finish', () => setTimeout(() => q.destroy(), 1));
    await until('asked', () => ftp.connects > made + i);
  }
  await until('the file is asked', () => ftp.commands.filter((x) => /^RETR/.test(x)).length >= 5 || open() === before);
  await new Promise((r2) => setTimeout(r2, 1000));
  await same(open, before, 'every connection is closed again');
  const { users } = ftp; ftp.users = {}; // now the server refuses the login
  try {
    assert.match((await c.call('mediaPrepare', { kind: 'url', value: url })).error, /did not give the file: .*(530|login|password)/i);
  } finally { ftp.users = users; }
  // a file that is opened: progress, and the end of it when the user cancels
  fs.writeFileSync(path.join(ftp.root, 'big.xyz'), Buffer.alloc(400e6));
  const r3 = await c.win.evaluate(async () => {
    let seen = 0; api.onProgress((p) => { if (p.id === 77 && p.done && !seen++) api.cancelOp(77); });
    const t = api.nasTemp({ id: 'ftpv', path: '/big.xyz', size: 400e6, jobId: 77 });
    return { r: await t, seen };
  });
  assert.deepStrictEqual([r3.r, r3.seen > 0], [{ cancelled: true }, true]);
  assert.ok((await names('ftpv', '/')).includes('big.xyz'), 'the connection works on');
  await c.call('nasDisconnect', { id: 'ftpv' });
});

test('the file database of a server', async () => {
  const key = 'nas:1', info = () => c.call('catalogInfo', { key });
  assert.strictEqual((await info()).info, null);
  assert.match((await c.call('catalogSearch', { key, params: {} })).error, /no database/);
  await c.win.evaluate(() => { window.walked = 0; api.onCatalogProgress(() => walked++); });
  const b = await c.call('catalogBuild', { jobId: 'k', id: 'nas', key, name: 'NAS', root: '/home' });
  assert.ok(b.info.count > 3 && !b.cancelled);
  assert.ok(await c.win.evaluate(() => walked > 0));
  assert.strictEqual((await c.call('catalogSearch', { key, params: { masks: 'v.mp4' } })).items.length, 1);
  const stopped = await c.win.evaluate(async (k) => { const r = api.catalogBuild({ jobId: 'k2', id: 'nas', key: k, root: '/home' }); api.cancelOp('k2'); return r; }, key);
  assert.deepStrictEqual([stopped.cancelled, stopped.info.count], [true, b.info.count], 'the old one stays');
  assert.ok((await c.call('catalogBuild', { jobId: 'k3', id: 'none', key, root: '/' })).error);
  await c.call('catalogDelete', { key });
  assert.strictEqual((await info()).info, null);
});

test('pictures of files on a server', async () => {
  const png = Buffer.from(await main(({ nativeImage }) => nativeImage.createFromBitmap(Buffer.alloc(64 * 32 * 4, 200), { width: 64, height: 32 }).toPNG().toString('base64')), 'base64');
  nas.files.set('/home/p.png', { data: png }); nas.files.set('/home/tall.webp', { data: png }); nas.put('/home/bad.png', 'x'); nas.put('/home/bad.heic', 'x'); nas.files.set('/home/fake.heic', { data: png });
  const thumb = (file, o) => c.call('thumbRemote', { id: 'nas', path: file, size: 32, key: file + JSON.stringify(o || ''), ...o });
  assert.match(await thumb('/home/p.png'), /^data:image/);
  assert.match(await thumb('/home/p.png'), /^data:image/);
  assert.match(await thumb('/home/p.png', { size: 200 }), /^data:image/);
  nas.once(/Thumb/, { status: 404 });
  assert.match(await thumb('/home/tall.webp'), /^data:image/, 'the file itself is taken');
  nas.once(/Thumb/, { status: 404 });
  assert.match(await thumb('/home/fake.heic'), /^data:image/);
  for (const f of ['/home/bad.png', '/home/bad.heic', '/home/none.png', '/home/v.txt']) assert.strictEqual(await thumb(f), null, f);
  assert.strictEqual(await thumb('/home/p.png', { id: 'none' }), null);
  assert.match((await c.win.evaluate((u) => api.ayRender({ url: u, ext: 'pt3' }), (await c.call('nasStreamUrl', { id: 'nas', path: '/home/odd' })).url)).error, /./);
});

test('settings in the cloud or in a folder, with and without a password', async () => {
  const enc = async (text) => (await c.call('nasCrypt', { text })).text;
  const secrets = { a: 'пароль', 'key:k1': { name: 'id rsa', b64: Buffer.from('KEY').toString('base64') } };
  const places = [{ kind: 'local', dir: path.join(c.dir(), 'new') }, { kind: 'dropbox', appKey: 'k', enc: await enc(cloud.refresh) }, { kind: 'gdrive', clientId: 'i', encSecret: await enc('s'), enc: await enc(cloud.refresh) }];
  for (const p of places) {
    const call = (o) => c.call('settingsCloud', { ...p, ...o });
    assert.deepStrictEqual(await call({ action: 'pull' }), { empty: true }, p.kind);
    assert.deepStrictEqual(await call({ action: 'push', text: '{"x":1}', secrets, password: 'pw 1' }), { ok: true });
    assert.deepStrictEqual(await call({ action: 'pull' }), { needPassword: true });
    assert.deepStrictEqual(await call({ action: 'pull', password: 'no' }), { wrongPassword: true });
    assert.deepStrictEqual(await call({ action: 'pull', password: 'pw 1' }), { text: '{"x":1}', secrets: { a: 'пароль', 'key:k1': { name: 'id_rsa', b64: Buffer.from('KEY').toString('base64') } }, encrypted: true });
    assert.deepStrictEqual(await call({ action: 'push', text: '{}' }), { ok: true });
    assert.deepStrictEqual(await call({ action: 'pull' }), { text: '{}', secrets: null, encrypted: false });
  }
  const { dir } = places[0];
  assert.match((await c.call('settingsCloud', { kind: 'local', dir: 'rel', action: 'pull' })).error, /Choose the folder/);
  assert.match((await c.call('settingsCloud', { ...places[0], action: 'push', text: '', password: 'a"b' })).error, /only Latin letters/);
  fs.writeFileSync(path.join(dir, 'settings.zip'), 'damaged');
  assert.ok((await c.call('settingsCloud', { ...places[0], action: 'pull' })).error);
  fs.rmSync(path.join(dir, 'settings.zip')); fs.writeFileSync(path.join(dir, 'settings.json'), 'old');
  assert.strictEqual((await c.call('settingsCloud', { ...places[0], action: 'pull' })).legacy, true);
  fs.rmSync(path.join(dir, 'settings.json')); fs.mkdirSync(path.join(dir, 'settings.json'));
  assert.ok((await c.call('settingsCloud', { ...places[0], action: 'pull' })).error);
  fs.mkdirSync(path.join(dir, 'settings.zip'));
  assert.ok((await c.call('settingsCloud', { ...places[0], action: 'pull' })).error);
  assert.ok((await c.call('settingsCloud', { ...places[1], enc: '', action: 'pull' })).error);
});

test('the program ends while connections are open', async () => {
  await c.quit();
  assert.ok(true);
});
