'use strict';
// OneDrive (src/main/cloud.js) against a small Microsoft Graph in memory. No real service is ever asked.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { folder } = require('./helpers/files');

let server, url, files, log, traps, tokens, refresh, page, sessions, OneDrive;
const parent = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const read = async (res) => { let t = ''; for await (const x of res) t += x; return t; };
before(async () => {
  server = http.createServer(async (req, res) => {
    const parts = []; try { for await (const c of req) parts.push(c); } catch { return; }
    const body = Buffer.concat(parts), u = new URL(req.url, url), line = `${req.method} ${decodeURIComponent(u.pathname)}`;
    log.push({ line, auth: req.headers.authorization, type: req.headers['content-type'], body });
    const send = (status, data, headers = {}) => { res.writeHead(status, headers); res.end(Buffer.isBuffer(data) ? data : data === undefined ? '' : JSON.stringify(data)); };
    const i = traps.findIndex((t) => t[0].test(line)); if (i >= 0) { const [t] = traps.splice(i, 1); return send(t[1], t[2]); }
    if (u.pathname === '/token') {
      const f = new URLSearchParams(body.toString());
      if (f.get('grant_type') === 'refresh_token' ? f.get('refresh_token') !== refresh : f.get('code') !== 'code') return send(400, { error: 'invalid_grant' });
      refresh = 'r' + ++tokens; return send(200, { access_token: 'a' + tokens, refresh_token: refresh, expires_in: 3600 });
    }
    if (u.pathname.startsWith('/store/')) {
      if (req.headers.authorization) return send(400, {}); // the login must not go to the storage
      const d = files.get(decodeURIComponent(u.pathname.slice(6))).data, r = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '');
      return r ? send(206, d.subarray(+r[1], +r[2] + 1)) : send(200, d);
    }
    if (u.pathname.startsWith('/session/')) {
      const s = sessions.get(u.pathname); if (req.method === 'DELETE') { sessions.delete(u.pathname); return send(204); }
      s.got.push(body); const [, to, all] = /-(\d+)\/(\d+)$/.exec(req.headers['content-range']);
      if (+to + 1 < +all) return send(202, {}); files.set(s.path, { data: Buffer.concat(s.got) }); return send(201, {});
    }
    if (req.headers.authorization !== 'Bearer a' + tokens) return send(401, { error: { code: 'InvalidAuthenticationToken' } });
    if (u.pathname === '/me') return send(200, { userPrincipalName: 'me@example.com' });
    if (u.pathname === '/me/drive') return send(200, { id: 'd' });
    const m = /^\/me\/drive\/root(?::(\/.*?)(?::(\/.*))?)?$/.exec(decodeURIComponent(u.pathname).replace(/^\/me\/drive\/root\/children$/, '/me/drive/root:/:/children')), p = m[1], what = m[2], f = files.get(p);
    if (what === '/children' && req.method === 'POST') { const n = JSON.parse(body).name, at = path.posix.join(p, n); if (files.has(at)) return send(409, { error: { code: 'nameAlreadyExists' } }); files.set(at, { dir: true }); return send(201, {}); }
    if (what === '/children') {
      if (p !== '/' && !f) return send(404, { error: { code: 'itemNotFound' } });
      const all = [...files].filter(([k]) => k !== '/' && parent(k) === p), from = +u.searchParams.get('from') || 0;
      return send(200, { value: all.slice(from, from + page).map(([k, v]) => ({ name: path.posix.basename(k), size: v.dir ? 9 : v.data.length, ...(v.dir ? { folder: {} } : {}), lastModifiedDateTime: '2026-01-02T03:04:05Z' })), ...(all.length > from + page ? { '@odata.nextLink': `${url}${u.pathname}?from=${from + page}` } : {}) });
    }
    if (what === '/createUploadSession') { if (f && JSON.parse(body).item['@microsoft.graph.conflictBehavior'] === 'fail') return send(409, { error: {} }); const id = '/session/' + (sessions.size + 1); sessions.set(id, { path: p, got: [] }); return send(200, { uploadUrl: url + id }); }
    if (what === '/content' && req.method === 'PUT') { files.set(p, { data: body }); return send(201, {}); }
    if (!f) return send(404, { error: { code: 'itemNotFound' } });
    if (what === '/content') return send(302, undefined, { Location: url + '/store' + encodeURI(p).replace(/#/g, '%23') });
    if (what === '/thumbnails/0/medium') return send(200, { url: url + '/store' + encodeURI(p).replace(/#/g, '%23') });
    if (req.method === 'PATCH') { files.delete(p); files.set(path.posix.join(parent(p), JSON.parse(body).name), f); return send(200, {}); }
    if (req.method === 'DELETE') { files.delete(p); return send(204); }
    return send(500, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { COMMANDER_ONEDRIVE_API: url, COMMANDER_ONEDRIVE_AUTH: url });
  ({ OneDrive } = require('../src/main/cloud'));
});
after(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { files = new Map([['/a #1.txt', { data: Buffer.from('alpha') }], ['/dir', { dir: true }], ['/dir/b.txt', { data: Buffer.from('b') }]]); log = []; traps = []; tokens = 0; refresh = 'r0'; page = 1000; sessions = new Map(); });
const open = async () => { const o = new OneDrive(); o.start = await o.connect({ appKey: 'app', refreshToken: refresh }); return o; };

test('sign-in: the browser comes back to localhost, the login is renewed with every connection', async () => {
  let asked;
  const openUrl = (x) => { asked = new URL(x); const b = new URL(asked.searchParams.get('redirect_uri')); assert.equal(b.hostname, 'localhost'); b.hostname = '127.0.0.1'; b.searchParams.set('state', asked.searchParams.get('state')); b.searchParams.set('code', 'code'); fetch(b).then((r) => r.text()); };
  assert.deepEqual(await OneDrive.signIn({ appKey: 'app', openUrl, switchAccount: true }), { refreshToken: 'r1' });
  assert.deepEqual([asked.pathname, asked.searchParams.get('code_challenge_method'), asked.searchParams.get('prompt'), asked.searchParams.get('scope').includes('offline_access')], ['/authorize', 'S256', 'select_account', true]);
  const o = await open();
  assert.deepEqual(o.start, { refreshToken: 'r2', account: 'me@example.com' });
  await assert.rejects(new OneDrive().connect({ appKey: 'app', refreshToken: 'old' }), /Sign in again/);
  await assert.rejects(new OneDrive().connect({ appKey: '', refreshToken: 'x' }), /application ID/);
  await assert.rejects(new OneDrive().connect({ appKey: 'x' }), /Sign in first/);
  await assert.rejects(OneDrive.signIn({}), /no Microsoft app key/);
});

test('lists, also in pages; an expired login is renewed on the way', async () => {
  const o = await open(); page = 1;
  assert.deepEqual((await o.list('/')).map((x) => [x.name, x.isDir, x.size, x.mtime]), [['a #1.txt', false, 5, Date.UTC(2026, 0, 2, 3, 4, 5)], ['dir', true, -1, Date.UTC(2026, 0, 2, 3, 4, 5)]]);
  o.access = 'gone'; assert.deepEqual((await o.list('/dir')).map((x) => x.name), ['b.txt']);
  await assert.rejects(o.list('/none'), /Not found in OneDrive/);
});

test('download, a part, a small picture; the login never goes to the storage', async (t) => {
  const o = await open(), to = path.join(folder(t), 'a'); let n = 0;
  await o.download('/a #1.txt', to, { onData: (x) => { n += x; } }); assert.deepEqual([fs.readFileSync(to, 'utf8'), n], ['alpha', 5]);
  assert.equal(await read(await o.openDownload('/a #1.txt', 'bytes=1-2')), 'lp');
  assert.equal(String(await o.thumbnail('/a #1.txt')), 'alpha'); assert.equal(await o.thumbnail('/none'), null);
  await assert.rejects(o.download('/none', to), /Not found/);
});

test('upload in pieces, empty, existing; an error ends the session', async (t) => {
  const o = await open(), f = path.join(folder(t), 'f'), big = Buffer.alloc(10 * 1024 * 1024 + 5, 'xyz'); fs.writeFileSync(f, big); let n = 0;
  await o.upload(f, '/dir', 'big', false, { onData: (x) => { n += x; } });
  assert.ok(files.get('/dir/big').data.equals(big)); assert.equal(n, big.length); assert.ok(log.filter((x) => /session/.test(x.line)).every((x) => !x.auth));
  await assert.rejects(o.upload(f, '/dir', 'b.txt', false), /Already exists/);
  sessions.clear(); traps.push([/^PUT \/session/, 507, { error: { code: 'quotaLimitReached' } }]);
  await assert.rejects(o.upload(f, '/dir', 'b.txt', true), /is full/); assert.equal(String(files.get('/dir/b.txt').data), 'b');
  fs.writeFileSync(f, ''); await o.upload(f, '/', 'empty', false); assert.equal(files.get('/empty').data.length, 0);
  traps.push([/^PUT .*content$/, 403, { error: { message: 'no' } }]); await assert.rejects(o.upload(f, '/', 'e2', false), /no permission/);
});

test('new folders, rename, delete, other errors', async () => {
  const o = await open();
  await o.mkdir('/', 'dir/x/y'); assert.ok(files.get('/dir/x/y').dir);
  await o.rename('/a #1.txt', 'c.txt'); assert.ok(files.has('/c.txt')); await o.remove(['/c.txt', '/dir/b.txt']); assert.ok(!files.has('/c.txt') && !files.has('/dir/b.txt'));
  traps.push([/children/, 429, {}], [/children/, 500, {}]); await assert.rejects(o.list('/'), /too many requests/); await assert.rejects(o.list('/'), /HTTP 500/);
  await o.logout(); assert.equal(o.access, '');
});
