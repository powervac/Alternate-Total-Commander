'use strict';
// The windows of the connections (NAS, SSH, FTP, WebDAV, Dropbox, Google Drive), the files of a server in a panel, the console, connecting by itself.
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

let c, nas, ssh, cloud, ftp, dav;
test.before(async () => {
  [nas, cloud, ftp, dav] = await Promise.all([synoServer(), cloudServer(), new MockFtp().start(), new MockDav({ auth: 'basic' }).start()]);
  c = await Commander.start({ env: cloud.env() });
  ssh = await sshServer(c.dir({ home: { 'a.txt': 'ssh text', sub: { 'b.txt': 'b' } } }));
  await c.app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
});
test.after(async () => { if (c) await c.end(); nas.close(); cloud.close(); if (ssh) ssh.close(); await ftp.stop(); await dav.stop(); });
test.afterEach(async () => {
  assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page');
  await c.win.evaluate(async () => { for (const p of panels) if (p.rem) await nasDisconnect(p); nasSave([]); store.set('cloudApp', {}); autoState.clear(); });
});

test('WebDAV: the address of the server is enough, the full one is written into the connection', async () => {
  const s = await new MockDav({ base: '/webdav/Volume_1', auth: 'basic', outside: 403 }).start();
  s.put('/disk.txt', 'x');
  const d = await net('WebDAV server...');
  await d.locator('.n-url').fill('127.0.0.1:' + s.port); await d.locator('.n-user').fill('test'); await d.locator('.n-pass').fill('secret');
  await c.closes(d, () => d.locator('.n-pass').press('Enter'));
  await same(() => c.win.evaluate(() => [panels[0].rem && panels[0].rem.type, panels[0].items.some((x) => x.name === 'disk.txt'), nasLoad()[0].url]), ['webdav', true, s.url]);
  await s.stop();
});

const net = (item) => c.opens(() => c.menu('Net', item));
const status = (d) => d.locator('.nas-status').textContent();
const says = (d, re) => until('the state ' + re, async () => re.test(await status(d)));
const rem = (i = 0) => c.win.evaluate((k) => panels[k].rem && panels[k].rem.type + ' ' + panels[k].rem.path, i);
const shows = (i, name) => until(name + ' in the panel', async () => (await c.names(i)).includes(name));
const saved = (rec) => c.win.evaluate((r) => nasSave([].concat(r).map((x) => ({ id: 'r1', name: 'one', url: 'h', port: '', user: 'user', keyPath: '', remember: false, pw: '', ...x }))), rec);

test('a NAS: what is missing is told, wrong and right password, saved, shown in the panel', async () => {
  await c.files({ 'l.txt': 'local' });
  let d = await net('Synology NAS...');
  assert.match(await d.locator('.nas-list').textContent(), /No saved Synology NAS connections/);
  await d.locator('.n-save').click(); await says(d, /address of the NAS/);
  await d.locator('.n-connect').click(); await says(d, /address of the NAS/);
  await d.locator('.n-url').fill(nas.url); await d.locator('.n-url').press('Enter'); await says(d, /user name/);
  await d.locator('.n-user').fill('user'); await d.locator('.n-connect').click(); await says(d, /Enter the password/);
  await d.locator('.n-pass').fill('wrong'); await d.locator('.n-connect').click(); await until('refused', async () => /bad/.test(await d.locator('.nas-status').getAttribute('class')));
  await d.locator('.n-auto').check(); assert.ok(await d.locator('.n-remember').isChecked()); await d.locator('.n-remember').uncheck(); assert.ok(!(await d.locator('.n-auto').isChecked())); await d.locator('.n-remember').check();
  await d.locator('.n-pass').fill('secret'); await d.locator('.n-save').click(); await says(d, /Saved/);
  assert.strictEqual(await d.locator('.nas-item.on').textContent(), '127.0.0.1'); assert.strictEqual(await d.locator('.n-pass').getAttribute('placeholder'), '(saved)');
  await c.closes(d, () => d.locator('.nas-item').dblclick());
  await until('connected', async () => (await rem()) === 'nas /');
  await c.fake({ nasConnect: [{ error: 'code', code: 403 }] }, async () => { await c.win.evaluate(() => { openConnections(); }); d = await c.sees(/File Station/); await d.locator('.n-connect').click(); await says(d, /code/); await c.closes(d, 'Escape'); });
});

test('the list: folders, new, delete, another one is chosen', async () => {
  await saved([{ id: 'a', type: 'ssh', name: 'Work / Web / alpha', url: 'a' }, { id: 'b', type: 'ssh', name: 'Work / beta', keyPath: 'k' }, { id: 'c', name: 'a nas', url: 'n' }, { id: 'd', type: 'ssh', name: '', url: 'http://[', user: '' }]);
  const d = await net('SSH server...');
  assert.deepStrictEqual(await d.locator('.nas-folder').allTextContents(), ['▾Work', '▾Web']);
  assert.deepStrictEqual(await d.locator('.nas-item').allTextContents(), ['alpha', 'beta', 'http://[']);
  const fold = d.locator('.nas-folder').first();
  await fold.click(); assert.strictEqual(await d.locator('.nas-item').count(), 1); await fold.click(); assert.strictEqual(await d.locator('.nas-item').count(), 3);
  await d.locator('.nas-item', { hasText: 'beta' }).click(); assert.strictEqual(await d.locator('.n-pass-label').textContent(), 'Key passphrase:');
  await d.locator('.nas-list').click({ position: { x: 5, y: 150 } });
  await c.fake({ openFileDialog: [null, 'C:\\key'], puttyOpen: [{ error: 'no putty' }, { ok: true }] }, async () => {
    await d.locator('.n-browse').click(); await d.locator('.n-browse').click(); await same(() => d.locator('.n-key').inputValue(), 'C:\\key', 'the key file');
    await d.evaluate(() => { document.querySelector('.n-putty').hidden = false; }); await d.locator('.n-putty').click(); await says(d, /no putty/); await d.locator('.n-putty').click(); await says(d, /PuTTY started/);
  });
  await c.closes(await c.opens(() => d.locator('.n-del').click()), 'Escape'); assert.strictEqual(await d.locator('.nas-item').count(), 3);
  await c.closes(await c.opens(() => d.locator('.n-del').click()), 'Enter'); await same(() => d.locator('.nas-item').count(), 2, 'deleted');
  await d.locator('.n-new').click(); assert.strictEqual(await d.locator('.n-name').inputValue(), ''); await d.locator('.n-del').click();
  await d.locator('.n-save').click(); await says(d, /host name/); await d.locator('.n-connect').click(); await says(d, /host name/);
  await d.locator('.n-url').fill('h'); await d.locator('.n-user').fill('u'); await d.locator('.n-connect').click(); await says(d, /password, or choose a key/);
  await c.closes(d, () => d.locator('.n-close').click());
  assert.strictEqual(await c.win.evaluate(() => nasLoad().length), 3);
  await c.win.evaluate(() => { modalCount++; openConnections(); openCatalog(); modalCount--; store.set('nas', 5); }); assert.deepStrictEqual(await c.win.evaluate(() => nasLoad()), []);
});

test('SSH: the files and the console of one server', async () => {
  await c.files({ 'up.txt': 'up', 'a.txt': 'mine' });
  const d = await net('SSH server...');
  await d.locator('.n-url').fill('ssh://127.0.0.1'); await d.locator('.n-port').fill(String(ssh.port)); await d.locator('.n-user').fill('user'); await d.locator('.n-pass').fill('secret'); await d.locator('.n-openas').selectOption('console'); await d.locator('.n-remember').check();
  await c.closes(d, 'Enter');
  await until('the console', () => c.win.evaluate(() => panels[0].consoleOn && [...termMap.values()][0].gotData));
  const typed = (t) => until('typed ' + t, () => ssh.typed.includes(t));
  await typed('__cmdr_cwd');
  await c.win.locator('#p0 .termbox').click(); await c.win.keyboard.type('hey'); await typed('hey');
  // the shell tells its folder, a name in its output can be dragged to the other panel
  const out = (t) => c.win.evaluate((x) => new Promise((r) => [...termMap.values()][0].term.write(x, r)), t);
  await out('\x1b]7;file://host/home\x1b\\\x1b]7;nonsense\x1b\\\x1b]7;file://host/home%zz\x1b\\\x1b]7;file://host/home\x1b\\\x1b[2J\x1b[H"a.txt"  sub/  other\r\n');
  await until('the names', () => c.win.evaluate(() => { const t = [...termMap.values()][0]; return t.files && t.files.has('sub'); }));
  assert.match(await c.text(0), /Console 127\.0\.0\.1:\/home/);
  const at = async (col, row = 0) => c.win.evaluate(([x, y]) => { const t = [...termMap.values()][0], r = t.host.querySelector('.xterm-screen').getBoundingClientRect(); return [r.left + (x + 0.5) * r.width / t.term.cols, r.top + (y + 0.5) * r.height / t.term.rows]; }, [col, row]);
  const drag = async (col, to, row) => { await until('nothing runs', () => c.win.evaluate(() => !modalCount && !jobq.jobs.length)); const [x, y] = await at(col, row); await c.win.mouse.move(x, y); await c.win.mouse.down(); await c.win.mouse.move(x + 2, y + 2); if (to) await c.win.mouse.move(...to, { steps: 4 }); await c.win.mouse.up(); };
  const b = await c.win.locator('#p1 .list').boundingBox(), other = [b.x + 50, b.y + 100];
  await drag(1, other); await until('copied', () => fs.existsSync(path.join(c.right, 'a.txt')));
  assert.strictEqual(fs.readFileSync(path.join(c.right, 'a.txt'), 'utf8'), 'ssh text');
  for (const key of ['Escape', 'Enter']) { const w = await c.opens(() => drag(1, other)); await c.closes(w, key); }
  await drag(9, other); await until('the folder', () => fs.existsSync(path.join(c.right, 'sub', 'b.txt')));
  await drag(1, [b.x - 300, b.y + 100]); await drag(16, other); await drag(1); await drag(30, other); // on its own panel, no file, no movement, nothing there
  await c.win.evaluate(() => { const t = [...termMap.values()][0], f = t.files; t.files = null; sshNameAt(t, {}); t.files = f; for (const [x, y] of [[-5, 0], [0, 0]]) sshNameAt(t, { clientX: x, clientY: y }); });
  await c.fake({ nasDownload: { error: 'gone' }, conflicts: [[]] }, async () => { await drag(1, other); await c.told(/gone/); });
  await c.win.evaluate(() => { panels[1].rem = { id: 'x' }; sshDragDownload(panels[0], panels[1], { name: 'a' }); panels[1].rem = null; }); await c.told(/local folder/);
  // files are dropped onto the console: uploaded to its folder
  await c.win.evaluate(([p]) => { const el = panels[0].$term; for (const t of ['dragover', 'dragleave', 'dragover']) el.dispatchEvent(new DragEvent(t)); const drop = new Event('drop'); drop.dataTransfer = { files: [] }; el.dispatchEvent(drop); doUpload(panels[0], [{ name: 'up.txt', abs: p }], 'copy'); }, [path.join(c.left, 'up.txt')]);
  await until('uploaded', async () => (await c.call('nasList', { id: await c.win.evaluate(() => panels[0].rem.id), path: '/home' })).items.some((x) => x.name === 'up.txt'));
  // Ctrl+O, the list beside the name, the other panel
  await out('\x1b]7;file://host/home/sub\x1b\\');
  await c.win.locator('#p0 .termbox').click(); await c.keys('Control+o'); await until('the folder of the console', async () => (await rem()) === 'sftp /home/sub');
  await c.win.locator('#p0 .sshmode').selectOption('console'); await until('the console', () => c.win.evaluate(() => panels[0].consoleOn));
  await c.win.evaluate(() => { sshSetMode(panels[0], 'console'); sshSetMode(panels[1], 'console'); sshShowConsole(panels[1]); panels[1].loadRem(panels[0].rem, '/home').then(() => sshShowConsole(panels[1])); });
  await until('only one panel shows it', () => c.win.evaluate(() => panels[1].consoleOn && !panels[0].consoleOn));
  await c.win.evaluate(() => { panels[1].load(panels[1].lastLocal); }); await until('the list', () => c.win.evaluate(() => !panels[1].rem && !panels[1].consoleOn));
  await c.win.evaluate(() => { panels[1].focus(); sshToggleConsole(); }); await until('the console of the other panel', () => c.win.evaluate(() => panels[0].consoleOn));
  // the shell ends, then the connection
  await c.win.evaluate(() => { window.ended = 0; api.onSshClosed(() => { ended++; }); }); // (the event: a console that is just being shown may start the shell again at once)
  await c.call('sshWrite', { id: await c.win.evaluate(() => panels[0].rem.id), data: 'exit' }); await until('ended', () => c.win.evaluate(() => ended > 0));
  const id = await c.win.evaluate(() => panels[0].rem.id);
  ssh.drop(); await c.told(/closed by the server/); assert.strictEqual(await rem(), null);
  // connected again by the picture of the live connection; a shell that is refused
  await c.win.evaluate((x) => { sshDispose(x); }, id);
  ssh.fail.add('shell'); await c.win.evaluate((x) => { openConnections(x); }, id); await c.closes(await c.sees(/SSH server/), 'Enter');
  await until('the error in the console', () => c.win.evaluate(() => { const t = [...termMap.values()][0]; return t && /error|refus|Unable|fail/i.test([0, 1, 2, 3].map((i) => t.term.buffer.active.getLine(i).translateToString()).join('')); }));
  ssh.fail.clear();
  await c.win.evaluate(() => { nasDisconnect(panels[0]); }); await until('disconnected', async () => (await rem()) === null);
  await c.win.evaluate(() => { sshToggleConsole(); }); await c.told(/not connected to an SSH server/);
});

test('FTP and WebDAV: the folders of the record, anonymous, the NAS makes', async () => {
  await c.files({}, { deep: {} });
  ftp.write && ftp.write('/pub/x.txt', 'x');
  let d = await net('FTP / FTPS server...');
  await d.locator('.n-anon').click(); assert.strictEqual(await d.locator('.n-user').inputValue(), 'anonymous');
  await d.locator('.n-save').click(); await says(d, /host name/);
  await c.fake({ ftpConnect: { home: '/' }, nasList: [{ error: 'no such folder' }, { items: [{ name: 'f.txt', size: 1, mtime: 1 }] }] }, async () => {
    await d.locator('.n-url').fill('ftp.example'); await d.locator('.n-rdir').fill('/none'); await d.locator('.n-ldir').fill(path.join(c.right, 'deep')); await d.locator('.n-keep').fill('30'); await d.locator('.n-cmds').fill('A;B');
    await c.closes(d, 'Enter'); await c.told(/no such folder/); await shows(0, 'f.txt'); await until('the local folder', async () => /deep/.test(await c.path(1)));
  });
  await c.win.evaluate(() => { liveConns.clear(); panels[0].rem = null; }); await c.files({});
  for (const [item, title] of [['QNAP NAS...', /QNAP/], ['UGREEN NAS...', /UGREEN/], ['WebDAV server...', /WebDAV server/]]) {
    d = await net(item); assert.match(await d.locator('.dlg-title').textContent(), title);
    await d.locator('.n-connect').click(); await says(d, /WebDAV server/); await d.locator('.n-save').click(); await says(d, /WebDAV server/);
    await d.locator('.n-url').fill('https://nas.example:1'); await d.locator('.n-save').click(); await says(d, /Saved/); await c.closes(d, 'Escape');
  }
  assert.deepStrictEqual(await c.win.evaluate(() => nasLoad().filter((x) => x.type === 'webdav').map((x) => x.vendor)), ['qnap', 'ugreen', undefined].map((x) => (x === undefined ? undefined : x)));
  d = await c.opens(() => c.win.evaluate(() => { openConnections(nasLoad().find((x) => x.vendor === 'qnap').id); })); assert.match(await d.locator('.dlg-title').textContent(), /QNAP/); await c.closes(d, 'Escape');
  assert.deepStrictEqual(await c.win.evaluate(() => ['https://a.b.quickconnect.to', 'x', 'http://['].map(nasDefaultName)), ['a', 'x', 'http://[']);
});

test('Dropbox and Google Drive: one button, the setup, another account, a login that expired', async () => {
  await c.files({});
  const app = (k, v) => c.win.evaluate(([a, b]) => store.set('cloudApp', { [a]: b }), [k, v]);
  let asked = await c.fake({ cloudDefaults: {}, cloudDropboxSignIn: [{ error: 'closed' }, { refreshToken: 'T' }, { refreshToken: 'T2' }, { refreshToken: 'T3' }], cloudConnect: [{ refreshToken: 'T', account: 'me@x' }, { error: 'Please sign in again' }, { refreshToken: 'T2' }, { error: 'boom' }], nasList: { items: [] }, openUrl: null, cloudCancelSignIn: null }, async () => {
    let d = await net('Dropbox...');
    await d.locator('.n-signin').click(); await says(d, /One-time step: Dropbox/); await d.locator('.n-helpbody .n-link').click();
    await d.locator('.n-save').click(); await says(d, /app key \/ client ID/);
    await d.locator('.n-appkey').fill('KEY'); await d.locator('.n-adv').click(); assert.ok(await d.locator('.n-simple').count()); await d.locator('.n-signin').click(); await says(d, /closed/);
    await c.closes(d, () => d.locator('.n-signin').click()); await until('connected', async () => (await rem()) === 'dropbox /');
    assert.strictEqual(await c.win.evaluate(() => nasLoad()[0].account), 'me@x');
    await c.win.evaluate(() => { panels[0].rem = null; }); d = await net('Dropbox...'); assert.match(await d.locator('.n-hero-sub').textContent(), /You are signed in/);
    await c.closes(d, () => d.locator('.n-connect').click()); await until('connected again', async () => (await rem()) === 'dropbox /');
    await c.win.evaluate(() => { panels[0].rem = null; }); d = await net('Dropbox...'); await d.locator('.n-switch').click(); await says(d, /boom/); await c.closes(d, 'Escape');
  });
  assert.match(asked.find((x) => x[0] === 'openUrl')[1], /dropbox\.com/);
  assert.ok(asked.filter((x) => x[0] === 'cloudDropboxSignIn').at(-1)[1].switchAccount);
  await c.win.evaluate(() => nasSave([])); await app('gdrive', {});
  asked = await c.fake({ cloudDefaults: { google: { clientSecret: 'S' } }, cloudGoogleSignIn: [{ error: 'closed' }, { refreshToken: 'G' }], cloudConnect: { refreshToken: 'G' }, nasList: { items: [] }, cloudCancelSignIn: null }, async () => {
    let d = await net('Google Drive...'); await d.locator('.n-signin').click(); await says(d, /One-time step: Google/);
    await d.locator('.n-clientid').fill('ID'); await d.locator('.n-signin').click(); await says(d, /closed/); await d.locator('.n-secret').fill('S2'); await d.locator('.n-remember').uncheck();
    await c.closes(d, () => d.locator('.n-signin').click()); await until('connected', async () => (await rem()) === 'gdrive /');
    await c.win.evaluate(async () => { panels[0].rem = null; const l = nasLoad(); l[0].pw = (await api.nasCrypt({ text: 'G' })).text; nasSave(l); });
    d = await net('Google Drive...'); await c.closes(d, () => d.locator('.n-connect').click()); await until('connected', async () => (await rem()) === 'gdrive /');
    await c.win.evaluate(() => remoteConnect('gdrive', nasLoad()[0], 'G')); await c.win.evaluate(() => remoteConnect('dropbox', nasLoad()[0], 'G'));
  });
  assert.deepStrictEqual(asked.filter((x) => x[0] === 'cloudConnect').map((x) => x[1].clientSecret), ['S2', 'S2', 'S2', undefined].map((x) => (x === undefined ? null : x)).map((x) => (x === null ? undefined : x)));
  await c.win.evaluate(() => { panels[0].rem = null; });
  // a login that is no longer valid: forgotten, and the window with the button is there again
  await c.fake({ cloudDefaults: { dropbox: { appKey: 'K' } }, nasList: { error: 'the login is no longer valid' }, nasDisconnect: null, cloudCancelSignIn: null }, async () => {
    await saved({ type: 'dropbox', pw: 'x', appKey: 'K' }); await c.win.evaluate(() => { panels[0].loadRem({ id: 'r1', name: 'one', type: 'dropbox' }); });
    const d = await c.sees(/Dropbox/); assert.ok(await d.locator('.n-signin').isVisible()); await c.closes(d, 'Escape');
  });
  assert.strictEqual(await c.win.evaluate(() => nasLoad()[0].pw), '');
});

test('the window is closed while it connects; the system cannot encrypt; the NAS over the internet on a Mac', async () => {
  await c.files({});
  await c.fake({ nasConnect: { never: true }, nasDisconnect: null }, async () => { await saved({ pw: '' }); const d = await net('Synology NAS...'); await d.locator('.n-pass').fill('p'); await d.locator('.n-connect').click(); await says(d, /Connecting/); assert.ok(await d.locator('.n-save').isDisabled()); await d.keyboard.press('Enter'); await c.closes(d, () => d.locator('.n-close').click()); });
  await c.fake({ nasConnect: { ok: true, route: 'relay' }, nasCrypt: { text: '' }, nasList: { items: [{ name: 'q', isDir: true }] } }, async () => {
    const d = await net('Synology NAS...'); await d.locator('.n-pass').fill('p'); await d.locator('.n-remember').check(); await d.locator('.n-save').click(); await says(d, /Saved/); assert.ok(!(await d.locator('.n-remember').isChecked())); await d.locator('.n-pass').fill('p');
    await c.win.evaluate(() => { nasPendingPath = { id: 'r1', path: '/q' }; }); await c.closes(d, () => d.locator('.n-connect').click()); await until('the wanted folder', async () => (await rem()) === 'nas /q');
  });
  await c.win.evaluate(() => { panels[0].rem = null; liveConns.clear(); });
});

test('servers are connected by themselves and again when they are gone', async () => {
  await c.files({});
  const tick = async () => { await c.win.evaluate(() => autoTick()); await until('tried', () => c.win.evaluate(() => [...autoState.values()].every((s) => !s.busy))); return c.win.evaluate(() => { const s = autoState.get('r1'); return { tries: s.tries, stopped: s.stopped, error: s.error, live: liveConns.has('r1'), note: autoNote('r1') }; }); };
  await saved({ auto: true, pw: '' }); assert.deepStrictEqual(await tick(), { tries: 0, stopped: true, error: 'the password is not saved', live: false, note: 'the password is not saved' });
  await tick(); // stopped: nothing
  await c.win.evaluate(() => autoResume('r1')); await saved({ auto: true, pw: 'x', type: 'ftp' });
  await c.fake({ nasCrypt: { text: 'p' }, ftpConnect: [{ error: 'timeout' }, { throws: 'lost' }, { home: '/h' }, { error: 'Login failed' }], nasPing: [{ ok: true }, { error: 'gone' }] }, async () => {
    const again = () => c.win.evaluate(() => { const s = autoState.get('r1'); s.next = 0; s.pinged = 0; });
    assert.strictEqual((await tick()).tries, 1); assert.strictEqual((await tick()).tries, 1, 'not before its time'); await again();
    let r = await tick(); assert.deepStrictEqual([r.tries, /lost/.test(r.error)], [2, true]); await again();
    r = await tick(); assert.deepStrictEqual([r.live, r.error, r.note], [true, '', '']);
    await tick(); await again(); assert.ok((await tick()).live, 'it answers'); await again();
    r = await tick(); assert.deepStrictEqual([r.live, r.stopped], [false, true]);
  });
  await c.fake({ nasConnect: { route: 'lan' }, nasCrypt: {} }, async () => { await c.win.evaluate(() => autoState.clear()); await saved({ auto: true, pw: 'x', type: 'nas' }); assert.ok((await tick()).live); });
  await c.fake({ davConnect: null }, async () => { await c.win.evaluate(() => { autoState.clear(); liveConns.clear(); }); await saved({ auto: true, type: 'webdav', user: '' }); assert.strictEqual((await tick()).error, 'no answer'); });
  assert.deepStrictEqual(await c.win.evaluate(() => [autoCanConnect({ keyPath: 'k' }, 'ssh'), autoCanConnect({}, 'nas'), autoIsRefused('', 400, 'nas'), autoIsRefused(null, 1, 'ftp'), autoDelay(99)]), [true, false, true, false, 300000]);
  await c.win.evaluate(() => { liveConns.clear(); });
});

test('files on a server: make, rename, delete, upload, download, from server to server', async () => {
  await c.files({ 'u.txt': 'up', 'v.txt': 'v' }, { 'z.txt': 'z' });
  nas.files.set('/home/n.txt', { data: Buffer.from('nas') });
  await c.win.evaluate(async ([url, port]) => { await api.nasConnect({ id: 'n', url, user: 'user', pass: 'secret' }); await api.sshConnect({ id: 's', host: '127.0.0.1', port, user: 'user', pass: 'secret' }); }, [nas.url, ssh.port]);
  const go = (i, id, type, p) => c.win.evaluate(([k, a, t, q]) => panels[k].loadRem({ id: a, name: a, type: t }, q), [i, id, type, p]);
  await go(1, 'n', 'nas', '/');
  // the list of the shared folders cannot be changed
  await c.win.evaluate(() => panels[1].focus()); await c.keys('ArrowDown');
  for (const k of ['F7', 'F8', 'Shift+F6']) { await c.keys(k); await c.told(/[Ss]hared folder/); }
  await c.win.evaluate(() => panels[0].focus()); await c.to('u.txt'); await c.keys('F5'); await c.told(/list of shared folders/);
  await go(1, 'n', 'nas', '/home');
  await c.closes(await c.opens('F5'), 'Escape'); await c.closes(await c.opens('F5'), 'Enter'); await shows(1, 'u.txt');
  for (const key of ['Escape', 'Enter']) { await c.closes(await c.opens('F5'), 'Enter'); await c.closes(await c.sees(/Already exist/), key); }
  await c.closes(await c.opens('F5'), 'Enter'); { const w = await c.sees(/Already exist/); await c.closes(w, () => w.getByText('Skip existing').click()); }
  await c.to('v.txt'); await c.closes(await c.opens('F6'), 'Enter'); await shows(1, 'v.txt'); await until('moved', () => !fs.existsSync(path.join(c.left, 'v.txt')));
  // on the server
  await c.win.evaluate(() => panels[1].focus());
  await c.closes(await c.opens('F7'), 'Escape'); let w = await c.opens('F7'); await w.locator('.dlg-input').fill('made'); await c.closes(w, 'Enter'); await shows(1, '[made]');
  await c.keys('Home'); await c.keys('Shift+F6'); await c.to('v.txt');
  for (const [name, re] of [['v.txt'], ['a/b', /slashes/]]) { w = await c.opens('Shift+F6'); await w.locator('.dlg-input').fill(name); await c.closes(w, 'Enter'); if (re) await c.told(re); }
  w = await c.opens('Shift+F6'); await w.locator('.dlg-input').fill('w.txt'); await c.closes(w, 'Enter'); await shows(1, 'w.txt');
  await c.closes(await c.opens('F8'), 'Escape'); await c.closes(await c.opens('F8'), 'Enter'); await until('deleted', async () => !(await c.names(1)).includes('w.txt'));
  await c.fake({ nasRename: { error: 'rename no' }, nasMkdir: { error: 'mkdir no' }, nasDelete: { error: 'delete no' } }, async () => {
    await c.to('u.txt'); w = await c.opens('Shift+F6'); await w.locator('.dlg-input').fill('q'); await c.closes(w, 'Enter'); await c.told(/rename no/);
    w = await c.opens('F7'); await w.locator('.dlg-input').fill('q'); await c.closes(w, 'Enter'); await c.told(/mkdir no/);
    await c.closes(await c.opens('F8'), 'Enter'); await c.told(/delete no/);
    for (const [t, re] of [['dropbox', /Dropbox's deleted/], ['gdrive', /Google Drive Trash/], ['ftp', /from the server/]]) { await c.win.evaluate((x) => { panels[1].rem.type = x; }, t); w = await c.opens('F8'); assert.match(await w.locator('.dlg').textContent(), re); await c.closes(w, 'Escape'); }
    await c.win.evaluate(() => { panels[1].rem.type = 'nas'; });
  });
  // download
  await c.to('n.txt'); w = await c.opens('F5'); await c.closes(w, 'Enter'); await until('downloaded', () => fs.existsSync(path.join(c.left, 'n.txt')));
  // server to server
  await go(0, 's', 'sftp', '/home'); await c.to('n.txt');
  await c.closes(await c.opens('F5'), 'Escape'); await c.closes(await c.opens('F5'), 'Enter'); await shows(0, 'n.txt');
  await c.closes(await c.opens('F5'), 'Enter'); await c.closes(await c.sees(/Already exist/), 'Escape');
  await c.closes(await c.opens('F5'), 'Enter'); w = await c.sees(/Already exist/); await c.closes(w, () => w.getByText('Skip existing').click());
  await c.closes(await c.opens('F6'), 'Enter'); await c.closes(await c.sees(/Already exist/), 'Enter'); await until('moved', async () => !(await c.names(1)).includes('n.txt'));
  await c.win.evaluate(() => panels[0].focus()); await c.to('n.txt');
  const jobs = async (fakes, re) => c.fake({ mkTemp: path.join(c.home, 'no'), del: {}, nasList: { items: [{ name: 'n.txt', size: 1, mtime: 1 }].slice(0, 0) }, nasDownload: { errors: [] }, nasUpload: { errors: [] }, ...fakes }, async () => { await c.win.evaluate(() => { panels[0].items = panels[0].view = [{ name: 'n.txt', size: 1, mtime: 1 }]; panels[0].cursor = 0; panels[0].sel.clear(); }); await c.closes(await c.opens(() => c.win.evaluate(() => { copyMove('move'); })), 'Enter'); await c.told(re); });
  await jobs({ nasDownload: { error: 'no down' } }, /no down/); await jobs({ nasUpload: { error: 'no up' } }, /no up/); await jobs({ nasDelete: { error: 'no del' } }, /no del/); await jobs({ nasList: [{ error: 'no list' }, { items: [] }] }, /no list/); await jobs({ nasDownload: { errors: ['one bad'] } }, /one bad/);
  await go(1, 'n', 'nas', '/'); await c.win.evaluate(() => { panels[0].items = panels[0].view = [{ name: 'n.txt' }]; panels[0].cursor = 0; panels[0].focus(); copyMove('copy'); }); await c.told(/list of shared folders/);
  // an archive on the server opens as a folder, it cannot be changed
  const z = path.join(c.left, 'z.zip'); await c.call('zipPack', { id: 'z', sources: [path.join(c.left, 'u.txt')], archive: z });
  nas.files.set('/home/z.zip', { data: fs.readFileSync(z) });
  await go(1, 'n', 'nas', '/home'); await c.win.evaluate(() => panels[1].focus()); await c.to('z.zip'); await c.keys('Enter'); await shows(1, 'u.txt');
  await until('the archive', async () => /n:\/home\/z\.zip/.test(await c.path(1)));
  await c.to('u.txt'); for (const k of ['F7', 'F8', 'Shift+F6']) { await c.keys(k); await c.told(/read-only here/); }
  await c.keys('Home', 'Enter'); await shows(1, 'z.zip'); await c.to('z.zip'); await c.keys('Enter'); await shows(1, 'u.txt'); await c.keys('Backspace'); await shows(1, 'z.zip');
  await c.fake({ stat: {}, nasDownload: [{ error: 'e1' }, { errors: ['e2'] }, { cancelled: true }] }, async () => { for (const re of [/e1/, /e2/]) { await c.keys('Enter'); await c.told(re); } await c.keys('Enter'); });
  // F3 on a server, Enter on a file that another program opens
  await c.to('u.txt'); await c.keys('F3'); await c.win.locator('.viewer').waitFor(); await c.keys('Escape');
  await c.win.evaluate(async () => { await nasDisconnect(panels[1]); await nasDisconnect(panels[0]); });
});
