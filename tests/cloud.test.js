'use strict';
// Dropbox and Google Drive (src/main/cloud.js) and the settings kept there (src/main/settingsync.js), against small copies of both services
// in memory (tests/helpers/cloudserver.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { folder } = require('./helpers/files');
const { cloudServer } = require('./helpers/cloudserver');

let s, Dropbox, GDrive, sync;
before(async () => {
  s = await cloudServer();
  Object.assign(process.env, s.env());
  ({ Dropbox, GDrive } = require('../src/main/cloud'));
  sync = require('../src/main/settingsync');
});
after(() => s.close());
beforeEach(() => { s.dbx.clear(); s.drive.clear(); s.log.length = 0; s.page = 1000; s.expires = 14400; });

const dropbox = async () => { const d = new Dropbox(); await d.connect({ appKey: 'app', refreshToken: s.refresh }); return d; };
const google = async () => { const g = new GDrive(); await g.connect({ clientId: 'app', clientSecret: 'sec', refreshToken: s.refresh }); return g; };
const read = (f) => fs.readFileSync(f, 'utf8');
async function text(res) { let t = ''; for await (const c of res) t += c; return t; }
/** what the browser does after the sign-in page */
const browser = (answer) => (url) => { const u = new URL(url); const back = new URL(u.searchParams.get('redirect_uri')); for (const [k, v] of Object.entries(answer(u))) back.searchParams.set(k, v); fetch(back).then(async (r) => { browser.page = await r.text(); browser.status = r.status; }, () => {}); browser.url = u; };
const approve = browser((u) => ({ code: s.code, state: u.searchParams.get('state') }));

describe('sign-in through the browser', () => {
  before(() => { process.env.COMMANDER_OAUTH_PORT = ''; });
  it('Dropbox and Google give a refresh token', async () => {
    process.env.COMMANDER_OAUTH_PORT = '53999';
    assert.deepEqual(await Dropbox.signIn({ appKey: 'app', openUrl: approve, switchAccount: true }), { refreshToken: 'refresh-1' });
    assert.equal(browser.url.searchParams.get('force_reauthentication'), 'true');
    process.env.COMMANDER_OAUTH_PORT = '';
    assert.deepEqual(await GDrive.signIn({ clientId: 'app', openUrl: approve, switchAccount: true }), { refreshToken: 'refresh-1' });
    assert.equal(browser.url.searchParams.get('prompt'), 'select_account consent');
    assert.deepEqual(await GDrive.signIn({ clientId: 'app', clientSecret: 'x', openUrl: approve }), { refreshToken: 'refresh-1' });
    assert.match(browser.page, /Signed in to Google Drive/);
  });
  it('refused, a wrong state, cancelled, without a key, a busy port', async () => {
    await assert.rejects(GDrive.signIn({ clientId: 'app', openUrl: browser(() => ({ error: 'access_denied' })) }), /cancelled: access_denied/);
    await new Promise((r) => setTimeout(r, 50));
    assert.match(browser.page, /Sign-in was not completed/);
    await assert.rejects(GDrive.signIn({ clientId: 'app', openUrl: browser((u) => ({ state: u.searchParams.get('state') })) }), /no code/);
    const wait = GDrive.signIn({ clientId: 'app', openUrl: browser(() => ({ code: 'x', state: 'other' })) });
    const lost = assert.rejects(wait, /Sign-in was cancelled/);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(browser.status, 404);
    const second = GDrive.signIn({ clientId: 'app', openUrl: () => setTimeout(GDrive.cancelSignIn, 20) }); // a new one ends the first
    await assert.rejects(second, /Sign-in was cancelled/);
    await lost;
    GDrive.cancelSignIn();
    await assert.rejects(GDrive.signIn({}), /no Google app key/);
    await assert.rejects(Dropbox.signIn({}), /no Dropbox app key/);
    const busy = net.createServer();
    await new Promise((r) => busy.listen(0, '127.0.0.1', r));
    process.env.COMMANDER_OAUTH_PORT = String(busy.address().port);
    await assert.rejects(Dropbox.signIn({ appKey: 'app', openUrl: approve }), /port \d+ is busy/);
    process.env.COMMANDER_OAUTH_PORT = '';
    busy.close();
  });
  it('an answer without a refresh token; a wrong code', async () => {
    process.env.COMMANDER_OAUTH_PORT = '53998';
    const none = { status: 200, body: { access_token: 'a' } };
    s.once(/token/, none); await assert.rejects(Dropbox.signIn({ appKey: 'app', openUrl: approve }), /did not return a refresh token/);
    process.env.COMMANDER_OAUTH_PORT = '';
    s.once(/token/, none); await assert.rejects(GDrive.signIn({ clientId: 'app', openUrl: approve }), /did not return a refresh token/);
    await assert.rejects(new Dropbox().connect({ appKey: 'app', code: 'bad' }), /sign-in failed: wrong code/);
    await assert.rejects(new GDrive().connect({ clientId: 'app', refreshToken: 'bad' }), /Google sign-in failed: wrong code/);
    s.once(/token/, { status: 500 }); await assert.rejects(new Dropbox().connect({ appKey: 'app', code: 'x' }), /HTTP 500/);
    s.once(/token/, { status: 500, body: { error: 'e' } }); await assert.rejects(new GDrive().connect({ clientId: 'a', refreshToken: 'x' }), /failed: e/);
    s.once(/token/, { status: 500 }); await assert.rejects(new GDrive().connect({ clientId: 'a', refreshToken: 'x' }), /HTTP 500/);
    for (const [C, a, re] of [[Dropbox, {}, /app key/], [Dropbox, { appKey: 'a' }, /Sign in first/], [GDrive, {}, /client ID/], [GDrive, { clientId: 'a' }, /Sign in first/]]) await assert.rejects(new C().connect(a), re);
    assert.equal((await new Dropbox().connect({ appKey: 'app', code: ' the-code ' })).refreshToken, 'refresh-1');
    for (const [body, account] of [[{ name: { display_name: 'N' } }, 'N'], [{}, '']]) { s.once(/get_current/, { status: 200, body }); assert.equal((await new Dropbox().connect({ appKey: 'a', refreshToken: s.refresh })).account, account); }
    for (const [body, account] of [[{ user: { displayName: 'N' } }, 'N'], [{}, '']]) { s.once(/about/, { status: 200, body }); assert.equal((await new GDrive().connect({ clientId: 'a', refreshToken: s.refresh })).account, account); }
  });
});

/** what both services can do */
for (const [name, make] of [['Dropbox', dropbox], ['Google Drive', google]]) {
  describe(name, () => {
    it('folders, upload, list, download, rename, delete', async () => {
      const c = await make();
      const d = folder({ 'up.txt': 'hello', empty: '' });
      const names = async (p) => (await c.list(p)).map((e) => (e.isDir ? `[${e.name}]` : `${e.name} ${e.size}`)).sort();
      await c.mkdir('/', 'Папка');
      let sent = 0, reqs = 0;
      await c.upload(path.join(d, 'up.txt'), '/Папка', 'ü.txt', false, { onData: (n) => { sent += n; }, onReq: () => reqs++ });
      assert.ok(sent === 5 && reqs >= 1);
      await c.upload(path.join(d, 'empty'), '/Папка/new', 'e', true);
      assert.deepEqual(await names('/'), ['[Папка]']);
      assert.deepEqual(await names(''), ['[Папка]']);
      assert.deepEqual(await names('/Папка'), ['[new]', 'ü.txt 5']);
      await assert.rejects(c.upload(path.join(d, 'up.txt'), '/Папка', 'ü.txt', false), /already exists/i);
      fs.writeFileSync(path.join(d, 'up.txt'), 'second');
      await c.upload(path.join(d, 'up.txt'), '/Папка', 'ü.txt', true);
      let got = 0;
      await c.download('/Папка/ü.txt', path.join(d, 'down'), { onData: (n) => { got += n; } });
      assert.deepEqual([read(path.join(d, 'down')), got], ['second', 6]);
      await c.rename('/Папка/ü.txt', 'b.txt');
      assert.equal(await text(await c.openDownload('/Папка/b.txt')), 'second');
      const part = await c.openDownload('/Папка/b.txt', 'bytes=1-3');
      assert.deepEqual([part.statusCode, await text(part)], [206, 'eco']);
      await c.remove(['/Папка/b.txt']);
      assert.deepEqual(await names('/Папка'), ['[new]']);
      await assert.rejects(c.list('/none'), /Not found/);
      await assert.rejects(c.download('/none', path.join(d, 'x')), /Not found/);
      await c.logout();
      assert.deepEqual(await names('/'), ['[Папка]'], 'signs in again by itself');
    });
    it('long listings come in pages; the sign-in is renewed; big files go in pieces', async () => {
      const c = await make();
      for (let i = 0; i < 5; i++) { s.dbx.set('/f' + i, { data: Buffer.from('x') }); s.gfile('f' + i, 'x'); }
      s.page = 2;
      assert.equal((await c.list('/')).length, 5);
      s.tokens++; // the token that the program has is not valid any more
      assert.equal((await c.list('/')).length, 5);
      s.once(/list_folder$|v3.files$/, { status: 401, body: {} }); s.once(/list_folder$|v3.files$/, { status: 401, body: {} });
      await assert.rejects(c.list('/'), /no longer valid/);
      const d = folder({ big: Buffer.alloc(name === 'Dropbox' ? 101 << 20 : 9 << 20, 'ab') });
      let n = 0;
      await c.upload(path.join(d, 'big'), '/', 'big', true, { onData: (x) => { n += x; } });
      await c.download('/big', path.join(d, 'back'));
      assert.ok(fs.readFileSync(path.join(d, 'big')).equals(fs.readFileSync(path.join(d, 'back'))));
      assert.equal(n, fs.statSync(path.join(d, 'big')).size);
    });
    it('failures while something is transferred', async () => {
      const c = await make();
      const d = folder({ a: 'text' });
      s.dbx.set('/a', { data: Buffer.from('x') }); s.gfile('a', 'x');
      const dl = /download|files\/id/;
      s.once(dl, { cut: true }); await assert.rejects(c.download('/a', path.join(d, 'x')), /interrupted|aborted/);
      s.once(dl, { status: 500, body: 'oops' }); await assert.rejects(c.download('/a', path.join(d, 'x')), /oops/);
      s.once(/link\/|files\/id/, { status: 503 }); await assert.rejects(c.openDownload('/a'), /HTTP 503/);
      await assert.rejects(c.download('/a', path.join(d, 'no', 'x')), /ENOENT/);
      s.once(/upload/, { status: 500 }); await assert.rejects(c.upload(path.join(d, 'a'), '/', 'a', true), /HTTP 500/);
      await assert.rejects(c.upload(path.join(d, 'none'), '/', 'a', true), /ENOENT/);
      assert.ok(await c.thumbnail('/a') === null);
    });
  });
}

describe('only Dropbox', () => {
  it('messages, thumbnails, deleted entries, a big file that fails', async () => {
    const d = await dropbox();
    const fails = async (status, body, re) => { s.once(/delete_v2/, { status, body }); await assert.rejects(d.remove(['/x']), re); };
    await fails(429, {}, /too many requests/);
    await fails(409, { error: { '.tag': 'insufficient_space' } }, /is full/);
    await fails(409, { error_summary: 'no_permission' }, /No permission/);
    await fails(409, { error_summary: 'other' }, /Dropbox: other/);
    await fails(500, 'plain', /Dropbox: plain/);
    await fails(500, undefined, /HTTP 500/);
    s.dbx.set('/i.jpg', { data: Buffer.from('i') }); s.dbx.set('/gone', { gone: true });
    assert.equal((await d.thumbnail('/i.jpg')).toString(), 'thumb');
    s.once(/thumbnail/, { status: 500, body: {} }); await assert.rejects(d.thumbnail('/i.jpg'), /HTTP 500/);
    assert.deepEqual((await d.list('/')).map((e) => e.name), ['i.jpg']);
    const f = folder({ big: Buffer.alloc((100 << 20) + 1) });
    s.once(/append_v2/, { status: 500, body: {} }); await assert.rejects(d.upload(path.join(f, 'big'), '/', 'b', true), /HTTP 500/);
    s.once(/get_current/, { status: 200 }); assert.deepEqual(await d.rpc('users/get_current_account'), {});
  });
});

describe('only Google Drive', () => {
  it('Google documents are taken as Office files, others cannot be', async () => {
    const g = await google();
    s.gfile('Doc', '', { mimeType: 'application/vnd.google-apps.document' }); s.gfile('Map', '', { mimeType: 'application/vnd.google-apps.map', size: undefined, modifiedTime: undefined });
    const d = folder();
    await g.download('/Doc.docx', path.join(d, 'x'));
    assert.match(read(path.join(d, 'x')), /exported as .*wordprocessingml/);
    await assert.rejects(g.download('/Map', path.join(d, 'x')), /cannot be downloaded/);
  });
  it('two files with one name; a shortcut is read as its file, but renamed and deleted by itself', async () => {
    const g = await google();
    const id = s.gfile('a.txt', 'first'); s.gfile('a.txt', 'second');
    const sub = s.gfile('dir', null); s.gfile('inside', 'i', { parents: [sub] });
    const cut = s.gfile('cut', undefined ?? '', { mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: id, targetMimeType: 'text/plain' } });
    s.gfile('odd', '', { mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: id } });
    const names = (await g.list('/')).map((e) => e.name);
    assert.ok(names.includes('a.txt') && names.some((n) => /^a\.txt \(id\d+\)$/.test(n)));
    assert.equal(await text(await g.openDownload('/cut')), 'first');
    assert.equal(await text(await g.openDownload('/dir/inside')), 'i');
    await g.rename('/cut', 'cut2');
    assert.deepEqual([s.drive.get(cut).name, s.drive.get(id).name], ['cut2', 'a.txt']);
    await g.remove(['/cut2']);
    assert.deepEqual([s.drive.get(cut).trashed, s.drive.get(id).trashed], [true, undefined]);
  });
  it('thumbnails and messages', async () => {
    const g = await google();
    s.gfile('p', 'x', { thumbnailLink: s.url + '/thumb?x=s220' });
    assert.equal((await g.thumbnail('/p')).toString(), 'thumb ?x=s256');
    s.once(/thumb/, { status: 404 }); assert.equal(await g.thumbnail('/p'), null);
    s.once(/thumb/, { status: 401 }); assert.ok(await g.thumbnail('/p'));
    const fails = async (status, body, re) => { s.once(/v3.files$/, { status, body }); await assert.rejects(g.list('/'), re); };
    await fails(403, { error: { message: 'rateLimitExceeded' } }, /quota or rate limit/);
    await fails(403, {}, /no permission/);
    await fails(404, {}, /Not found/);
    await fails(500, { error: { status: 'BROKEN' } }, /BROKEN/);
    await fails(500, { error_description: 'desc' }, /desc/);
    s.once(/v3.files$/, { status: 200 }); assert.deepEqual(await g.list('/'), []);
    const d = folder({ a: 'x' });
    s.once(/session/, { status: 500, body: {} }); await assert.rejects(g.upload(path.join(d, 'a'), '', 'a', true), /HTTP 500/);
    assert.equal(await g.mkdirp(''), 'root');
  });
});

describe('the settings of the program', () => {
  const secrets = () => ({ 'conn:1': 'pw', 'key:my id': { name: 'id_rsa', b64: Buffer.from('KEY').toString('base64') }, 'key:2': { name: '', b64: '' } });
  const back = { 'conn:1': 'pw', 'key:my_id': { name: 'id_rsa', b64: Buffer.from('KEY').toString('base64') }, 'key:2': { name: 'key', b64: '' } };
  for (const kind of ['local', 'dropbox', 'gdrive']) {
    it(`are kept in ${kind}, with a password and without`, async () => {
      const st = { kind, dir: path.join(folder(), 'new'), appKey: 'a', clientId: 'a', clientSecret: 'b', token: s.refresh };
      assert.deepEqual(await sync.pull(st), { empty: true });
      await sync.push(st, '{"a":1}', null, '');
      assert.deepEqual(await sync.pull(st), { text: '{"a":1}', secrets: null, encrypted: false });
      await sync.push(st, '{"a":2}', secrets(), 'p w1!');
      assert.deepEqual(await sync.pull(st), { needPassword: true });
      assert.deepEqual(await sync.pull(st, 'no'), { wrongPassword: true });
      assert.deepEqual(await sync.pull(st, 'p w1!'), { text: '{"a":2}', secrets: back, encrypted: true });
    });
  }
  it('the older plain file; a damaged zip; passwords that cannot be used; no folder', async () => {
    const dir = folder({ 'settings.json': 'old' });
    global.devlog = () => {};
    assert.deepEqual(await sync.pull({ kind: 'local', dir }), { text: 'old', secrets: null, legacy: true });
    fs.writeFileSync(path.join(dir, 'settings.zip'), 'no zip');
    await assert.rejects(sync.pull({ kind: 'local', dir }));
    delete global.devlog;
    for (const pw of ['я', 'a"b', 'a\\b']) await assert.rejects(sync.push({ kind: 'local', dir }, '', null, pw), /only Latin letters/);
    for (const d of ['', 'rel']) await assert.rejects(sync.pull({ kind: 'local', dir: d }), /Choose the folder/);
    await assert.rejects(sync.pull({ kind: 'local', dir: path.join(folder({ 'settings.zip': {} })) }));
    await assert.rejects(sync.pull({ kind: 'local', dir: path.join(folder({ 'settings.json': {} })) }));
  });
});
