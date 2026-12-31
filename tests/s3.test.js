'use strict';
// Amazon S3 and compatible services (src/main/s3client.js) against a small S3 in memory (tests/helpers/s3server.js)
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { folder } = require('./helpers/files');
const { s3server } = require('./helpers/s3server');
const { S3fs, sign, regionOfHost } = require('../src/main/s3client');

let s, c;
const open = async (more = {}) => { const f = new S3fs(); const r = await f.connect({ url: s.url, user: 'KEY', pass: 'se/cret+1', ...more }); f.start = r; return f; };
const names = async (p) => (await c.list(p)).map((x) => (x.isDir ? x.name + '/' : x.name + ' ' + x.size)).sort();
const read = async (res) => { let t = ''; for await (const x of res) t += x; return t; };
before(async () => { s = await s3server(); });
after(() => s.close());
beforeEach(async () => { s.buckets.clear(); s.region = 'us-east-1'; s.page = 1000; s.noList = false; s.uploads.clear(); s.put('one', 'a.txt', 'alpha'); s.put('one', 'dir/b + ü & 100%.txt', 'beta'); s.put('one', 'dir/sub/c.txt', 'c'); s.put('one', 'dir/', ''); s.put('two', 'x', ''); c = await open(); s.log.length = 0; });

test('the signature is the one of the example that Amazon publishes', () => {
  const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const h = sign({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', uri: '/test.txt', headers: { Range: 'bytes=0-9', 'x-amz-content-sha256': empty }, region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z') });
  assert.match(h.Authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test('buckets, folders and files; long lists come in pages', async () => {
  assert.deepEqual(await names('/'), ['one/', 'two/']);
  assert.deepEqual(await names('/one'), ['a.txt 5', 'dir/']);
  assert.deepEqual(await names('/one/dir'), ['b + ü & 100%.txt 4', 'sub/']); // not the mark of the folder itself
  assert.equal((await c.list('/one')).find((x) => x.name === 'a.txt').mtime, Date.UTC(2026, 0, 2, 3, 4, 5));
  s.page = 1;
  assert.deepEqual(await names('/one/dir'), ['b + ü & 100%.txt 4', 'sub/']);
  await assert.rejects(c.list('/none'), /no bucket with this name/);
  assert.deepEqual([await c.exists('/one/a.txt'), await c.exists('/one/dir'), await c.exists('/one/di')], [true, true, false]);
});

test('login: wrong keys, a key for one bucket only, the region that the service tells', async () => {
  await assert.rejects(open({ user: 'NO' }), /access key ID is unknown/);
  await assert.rejects(open({ pass: 'no' }), /wrong secret key/);
  await assert.rejects(open({ pass: '' }), /Enter the access key ID/);
  await assert.rejects(open({ url: 'http://' }), /address is not valid/);
  s.noList = true;
  await assert.rejects(open(), /Enter the name of the bucket/);
  c = await open({ bucket: 'one/dir' });
  assert.equal(c.start.home, '/one/dir');
  assert.deepEqual(await names('/'), ['one/']);
  await assert.rejects(open({ bucket: 'gone' }), /no bucket with this name/);
  s.noList = false; s.region = 'eu-west-3';
  c = await open();
  assert.equal(c.region, 'eu-west-3');
  assert.deepEqual([regionOfHost('s3.us-west-004.backblazeb2.com'), regionOfHost('fra1.digitaloceanspaces.com'), regionOfHost('x.r2.cloudflarestorage.com'), regionOfHost('storage.yandexcloud.net'), regionOfHost('nas.local')], ['us-west-004', 'fra1', 'auto', 'ru-central1', '']);
});

test('Amazon: the address of a bucket with its region; names with dots stay in the path', async () => {
  const f = new S3fs(); Object.assign(f, { amazon: true, region: 'us-east-1', key: 'K', secret: 'S', timeoutMs: 1000 });
  const cloud = require('../src/main/cloud'), seen = []; assert.ok(cloud.request);
  f.regions.set('mine', 'eu-central-1'); f.regions.set('my.site', 'cn-north-1');
  const https = require('https'), was = https.request;
  https.request = (o, ...a) => { seen.push(String(o.href || (o.hostname || o.host) + (o.path || o.pathname))); return was({ host: '127.0.0.1', port: 1 }, ...a.filter((x) => typeof x === 'function')); };
  try { for (const [b, k] of [['mine', 'a b.txt'], ['my.site', 'x'], ['', '']]) await f.send('GET', b, k).catch(() => {}); } finally { https.request = was; }
  assert.equal(seen.length, 3);
  assert.match(seen[0], /mine\.s3\.eu-central-1\.amazonaws\.com.*\/a%20b\.txt/); assert.match(seen[1], /s3\.cn-north-1\.amazonaws\.com\.cn.*\/my\.site\/x/); assert.match(seen[2], /s3\.us-east-1\.amazonaws\.com/);
});

test('download, a part of a file, an error in the middle leaves no file', async (t) => {
  const dir = folder(t), to = path.join(dir, 'b'); let n = 0;
  await c.download('/one/dir/b + ü & 100%.txt', to, { onData: (x) => { n += x; } });
  assert.deepEqual([fs.readFileSync(to, 'utf8'), n], ['beta', 4]);
  assert.equal(await read(await c.openDownload('/one/a.txt', 'bytes=1-3')), 'lph');
  await assert.rejects(c.download('/one/none', path.join(dir, 'n')), /Not found/);
  assert.ok(!fs.existsSync(path.join(dir, 'n')));
});

test('upload: small, empty, existing, beside the buckets', async (t) => {
  const f = path.join(folder(t), 'f'); fs.writeFileSync(f, 'new'); let n = 0;
  await c.upload(f, '/one/dir', 'n.txt', false, { onData: (x) => { n += x; } });
  assert.deepEqual([String(s.buckets.get('one').get('dir/n.txt').data), n], ['new', 3]);
  await assert.rejects(c.upload(f, '/one', 'a.txt', false), /already exists/);
  await c.upload(f, '/one', 'a.txt', true);
  assert.equal(String(s.buckets.get('one').get('a.txt').data), 'new');
  fs.writeFileSync(f, ''); await c.upload(f, '/one', 'empty', false);
  assert.equal(s.buckets.get('one').get('empty').data.length, 0);
  await assert.rejects(c.upload(f, '/', 'x', false), /Open a bucket first/);
});

test('a big file goes in parts; a broken part is sent again; a failed upload leaves no parts', async (t) => {
  const f = path.join(folder(t), 'big'), data = Buffer.alloc(1050, 'abcdefg'); fs.writeFileSync(f, data); c.partSize = 100; let n = 0;
  s.once(/partNumber=3/, { cut: true }); s.once(/partNumber=5/, { status: 500, code: 'InternalError' });
  await c.upload(f, '/one', 'big', false, { onData: (x) => { n += x; } });
  assert.ok(s.buckets.get('one').get('big').data.equals(data)); assert.equal(n, 1050);
  s.once(/partNumber=2/, { status: 403, code: 'AccessDenied' });
  await assert.rejects(c.upload(f, '/one', 'big2', false), /Access denied/);
  assert.equal(s.uploads.size, 0);
  let req = null; // the user cancels
  await assert.rejects(c.upload(f, '/one', 'big3', false, { onReq: (r) => { req = r; }, onData: () => req.destroy() }));
  assert.deepEqual([s.buckets.get('one').has('big3'), s.uploads.size], [false, 0]);
  s.once(/^POST .*uploadId=up\d+$/, { status: 200, code: 'InternalError' }); // Amazon may say 200 and put the error into the text
  await assert.rejects(c.upload(f, '/one', 'big4', false), /InternalError|about/);
});

test('new folder and bucket, rename, delete', async () => {
  await c.mkdir('/one', 'new/deep'); assert.ok(s.buckets.get('one').has('new/deep/'));
  await c.mkdir('/', 'three'); assert.ok(s.buckets.has('three'));
  await assert.rejects(c.mkdir('/', 'two'), /name is taken/);
  await c.rename('/one/dir', 'moved');
  assert.deepEqual([...s.buckets.get('one').keys()].sort(), ['a.txt', 'moved/', 'moved/b + ü & 100%.txt', 'moved/sub/c.txt', 'new/deep/']);
  await c.rename('/one/moved/sub/c.txt', 'd.txt'); assert.ok(s.buckets.get('one').has('moved/sub/d.txt'));
  await assert.rejects(c.rename('/one/a.txt', 'moved'), /already exists/);
  await assert.rejects(c.rename('/one/none', 'x'), /Not found/);
  await assert.rejects(c.rename('/one', 'x'), /cannot be renamed/);
  s.once(/^PUT .*later\/sub/, { status: 403, code: 'AccessDenied' }); // the copy fails: nothing may be deleted
  await assert.rejects(c.rename('/one/moved', 'later'), /Access denied/);
  assert.ok(s.buckets.get('one').has('moved/sub/d.txt') && s.buckets.get('one').has('moved/b + ü & 100%.txt'));
  await assert.rejects(c.remove(['/one']), /not empty/);
  await c.remove(['/one/moved', '/one/a.txt', '/three']);
  assert.ok(![...s.buckets.get('one').keys()].some((k) => k.startsWith('moved') || k === 'a.txt')); assert.ok(!s.buckets.has('three'));
  await c.logout(); await assert.rejects(c.list('/'));
});
