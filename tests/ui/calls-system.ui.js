'use strict';
// The calls of the page to the main process: the system around the program (other programs, the browser, updates, windows, pictures, plugins).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { build, rng } = require('../helpers/aymodules.js');
const { Commander, until, same } = require('./commander.js');

let c, web, site;
test.before(async () => {
  site = { files: {}, log: [] }; // path -> { status, body } of a small web server
  web = http.createServer((q, r) => { const u = q.url.split('?')[0]; site.log.push(`${q.method} ${u}`); const f = site.files[u] || { status: 404 }; if (f.cut) { r.writeHead(200, { 'Content-Length': 99 }); r.write('x'); return void setTimeout(() => q.socket.destroy(), 10); } r.writeHead(f.status || 200); r.end(q.method === 'HEAD' ? '' : f.body || ''); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  site.url = `http://127.0.0.1:${web.address().port}`;
  const home = fs.mkdtempSync(path.join(require('os').tmpdir(), 'commander-tc-'));
  site.home = home;
  c = await Commander.start({ env: { COMMANDER_UPDATE_URL: site.url + '/latest.json', COMMANDER_KEYS_URL: site.url + '/keys.json', COMMANDER_NO_DEFAULTS: '1', COMMANDER_TC_INI: path.join(home, 'wincmd.ini'), PORTABLE_EXECUTABLE_FILE: '', COMMANDER_USER_DATA: 'x', CMDR_TEST: 'value', COMMANDER_SHOTS_DIR: path.join(home, 'shots'), COMMANDER_DEBUG: '1', COMMANDER_DEBUG_FIT: '1' } });
});
test.after(async () => { if (c) await c.end(); web.close(); fs.rmSync(site.home, { recursive: true, force: true }); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const main = (fn, arg) => c.app.evaluate(fn, arg);
/** what was started / opened since the last question */
const started = () => main(() => global.started.splice(0));
const opened = () => main(() => global.opened.splice(0));

test('paths with names of folders', async () => {
  const home = require('os').homedir();
  for (const [p, r] of [['~', home], ['~\\x', home + '\\x'], ['%CMDR_TEST%/a', 'value/a'], ['$CMDR_TEST-${CMDR_TEST}', 'value-value'], ['$HOME', home], ['%home%', home], ['%NOT_THERE_1% $NOT_THERE_1', '%NOT_THERE_1% $NOT_THERE_1'], ['a~b', 'a~b'], [null, '']]) assert.strictEqual(await c.call('expandPath', p), r, String(p));
});

test('the clipboard of the program, the browser, the file manager', async () => {
  const old = await c.call('clipRead');
  try { await c.call('clipWrite', 'from a test'); assert.strictEqual(await c.call('clipRead'), 'from a test'); } finally { await c.call('clipWrite', old); }
  await opened();
  await c.call('openUrl', 'https://altcom.cc/'); await c.call('openUrl', 'file:///c:/x.exe'); await c.call('openUrl', 5);
  await c.call('reveal', 'C:\\x');
  assert.strictEqual(await c.call('open', 'C:\\y'), null);
  assert.deepStrictEqual(await opened(), [['openExternal', 'https://altcom.cc/'], ['showItemInFolder', 'C:\\x'], ['openPath', 'C:\\y']]);
});

test('dark mode is remembered', async () => {
  assert.strictEqual(await c.call('themeSet', 'on'), true);
  assert.strictEqual(await main(({ nativeTheme }) => nativeTheme.themeSource), 'dark');
  await c.call('themeSet', 'system');
  assert.strictEqual(await main(({ nativeTheme }) => nativeTheme.themeSource), 'system');
  assert.strictEqual(await c.call('themeSet', 'nonsense'), false);
  assert.strictEqual(fs.readFileSync(path.join(c.home, 'profile', 'theme.json'), 'utf8'), '{"mode":"off"}');
});

test('commands, PuTTY, an editor of the user', async () => {
  const d = c.dir({ 'a & b.txt': '', 'ed.exe': '', 'ed.cmd': '', 'putty.exe': '', 'k.ppk': '' });
  await started();
  assert.strictEqual(await c.call('run', 'dir', d), null);
  const [cmd] = await started();
  assert.strictEqual(cmd[0], 'cmd.exe'); assert.strictEqual(cmd[2].cwd, d);
  const f = path.join(d, 'a & b.txt'), exe = path.join(d, 'ed.exe');
  assert.deepStrictEqual(await c.call('editorOpen', { exe, args: '-n "two words" --x=%F', file: f }), { ok: true });
  assert.deepStrictEqual(await c.call('editorOpen', { exe, args: '', file: f }), { ok: true });
  assert.deepStrictEqual(await c.call('editorOpen', { exe: path.join(d, 'ed.cmd'), file: f }), { ok: true });
  assert.deepStrictEqual(await started(), [[exe, ['-n', 'two words', '--x=' + f], { shell: false }], [exe, [f], { shell: false }], [`"${path.join(d, 'ed.cmd')}"`, [`"${f}"`], { shell: true }]].map(([a, b, o]) => [a, b, { cwd: undefined, ...o }]));
  for (const [o, re] of [[{ exe: 'ed.exe', file: f }, /full path/], [{ exe: path.join(d, 'no.exe'), file: f }, /not found: /], [{ exe }, /file was not found/], [{ exe, file: path.join(d, 'no') }, /file was not found/]]) assert.match((await c.call('editorOpen', o)).error, re);
  await main((_e, dir) => { process.env.PATH = dir + ';' + process.env.PATH; for (const k of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'LOCALAPPDATA']) process.env[k] = dir; }, d);
  const putty = path.join(d, 'putty.exe');
  assert.strictEqual(await c.call('puttyFind'), putty);
  assert.strictEqual(await c.call('puttyFind'), putty);
  await c.call('puttyOpen', { host: 'h', port: 2222, user: 'u', keyPath: path.join(d, 'k.ppk') });
  await c.call('puttyOpen', { host: 'h', port: 22, user: 'a b', keyPath: 'x.pem' });
  assert.deepStrictEqual((await started()).map((x) => x.slice(0, 2)), [[putty, ['-ssh', '-l', 'u', '-P', '2222', '-i', path.join(d, 'k.ppk'), 'h']], [putty, ['-ssh', 'h']]]);
  for (const host of ['', 'a b', '-oProxy']) assert.match((await c.call('puttyOpen', { host })).error, /host name/);
});

test('favourites of Total Commander', async () => {
  assert.deepStrictEqual(await main(({ ipcMain }) => ipcMain._invokeHandlers.get('hotlist:importTC')({}).then((r) => (r.file && /GHISLER/.test(r.file) ? 'of the user' : r))).then((r) => (r === 'of the user' ? [] : r.items)), []);
  fs.writeFileSync(path.join(site.home, 'wincmd.ini'), Buffer.from('[Other]\r\nmenu1=no\r\n[DirMenu]\r\nmenu1=&Work\r\ncmd1=cd "C:\\w"\r\nmenu2=-\r\nmenu3=App\r\ncmd3=cd %cmdr_test%\\%none1%\r\nmenu4=x\r\ncmd4=em_y\r\nmenu6=far\r\ncmd6=cd c:\\\r\n', 'latin1'));
  assert.deepStrictEqual(await c.call('hotlistImportTC'), { items: [{ name: 'Work', path: 'C:\\w' }, { name: 'App', path: 'value\\' }], file: path.join(site.home, 'wincmd.ini') });
});

test('the keys of the cloud services: from the site once, then from the settings folder', async () => {
  assert.deepStrictEqual(await c.call('cloudDefaults'), {});
  site.files['/keys.json'] = { body: '{"dropbox":{}}' };
  assert.deepStrictEqual(await c.call('cloudDefaults'), {});
  const keys = { google: { clientId: 'g' } };
  site.files['/keys.json'] = { body: JSON.stringify(keys) };
  assert.deepStrictEqual(await c.call('cloudDefaults'), keys);
  site.files['/keys.json'] = { status: 500 };
  assert.deepStrictEqual(await c.call('cloudDefaults'), keys);
});

test('windows to choose a file', async () => {
  await main(({ dialog }) => { dialog.showSaveDialog = async (_w, o) => { global.asked = o; return { canceled: !!o.title, filePath: 'S' }; }; dialog.showOpenDialog = async (_w, o) => { global.asked = o; return { canceled: !!o.title, filePaths: ['O'] }; }; });
  assert.strictEqual(await c.call('saveFileDialog', { defaultPath: 'x' }), 'S');
  assert.strictEqual(await c.call('saveFileDialog', { title: 'no' }), null);
  assert.strictEqual(await c.call('openFileDialog', {}), 'O');
  assert.deepStrictEqual(await main(() => global.asked.properties), ['openFile', 'showHiddenFiles']);
  assert.strictEqual(await c.call('openFileDialog', { title: 'no', folder: true }), null);
  assert.deepStrictEqual(await main(() => global.asked.properties), ['openDirectory', 'createDirectory']);
});

test('the log for developers', async () => {
  await c.win.evaluate(() => { store.set('devMode', true); api.devLog('page', 'before it is on'); }); // the page repeats its setting soon after the start
  const opens = c.app.waitForEvent('window');
  assert.strictEqual(await c.call('devSet', true), true);
  const log = await opens;
  await c.win.evaluate(() => { api.devLog('page', 'hello log'); });
  await until('the line is in the window', async () => (await log.evaluate(() => document.body.textContent)).includes('hello log'));
  await c.win.evaluate(() => { for (let i = 0; i < 3010; i++) api.devLog('p', 'n' + i); });
  await until('only the last lines are kept', async () => (await c.call('devBuffer')).length === 3000);
  await until('the window has drawn them all', async () => (await log.evaluate(() => document.body.textContent.slice(-3000))).includes('n3009'), 60000); // (it cannot be closed while it draws)
  await c.win.evaluate(() => store.set('devMode', false));
  assert.strictEqual(await c.call('devSet', false), false);
  await until('it is closed', () => log.isClosed());
});

test('a picture of the window for the tests', async () => {
  await main(({ webContents }) => { for (const w of webContents.getAllWebContents()) w.capturePage = async () => ({ toPNG: () => Buffer.from('png') }); });
  assert.strictEqual(await c.call('debugShot', 'a/b'), true);
  assert.deepStrictEqual(fs.readdirSync(path.join(site.home, 'shots')), ['a_b.png']);
});

test('the menu of the right mouse button in text fields', async () => {
  await main(({ Menu }) => { global.menus = []; Menu.buildFromTemplate = (t) => { global.menus.push(t.map((x) => x.role || x.type)); return { popup() {} }; }; });
  const click = (p) => main(({ BrowserWindow }, params) => { BrowserWindow.getAllWindows().find((w) => /index\.html/.test(w.webContents.getURL())).webContents.emit('context-menu', {}, params); }, p);
  await click({ isEditable: false, selectionText: '' }); await click({ isEditable: false, selectionText: 'x' }); await click({ isEditable: true, selectionText: '' });
  assert.deepStrictEqual(await main(() => global.menus), [['copy'], ['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'separator', 'selectAll']]);
});

test('files are dragged out of the program', async () => {
  const d = c.dir({ a: '' });
  await main(({ webContents }) => { global.drags = []; for (const w of webContents.getAllWebContents()) w.startDrag = (o) => { if (global.drags.length) throw new Error('second'); global.drags.push(o.files); }; });
  for (const l of ['no list', [5, 'rel', path.join(d, 'none')], [path.join(d, 'a')], [path.join(d, 'a')]]) await c.win.evaluate((x) => api.dragOut(x), l);
  await same(() => main(() => global.drags), [[path.join(d, 'a')]], 'only what is there');
});

test('a second copy shows the first one; a window that is asked twice', async () => {
  await main(({ app }) => { app.emit('second-instance'); });
  assert.deepStrictEqual(await c.call('shellMenu', { files: ['rel', null], x: 1, y: 1 }), { error: 'no files' });
  assert.deepStrictEqual(await c.call('shellMenu', { files: 'x', x: 1, y: 1 }), { error: 'no files' });
  await main(({ app }) => { app.emit('activate'); });
});

test('updates: the check', async () => {
  const check = () => c.call('updateCheck');
  site.files['/latest.json'] = { status: 404 };
  assert.strictEqual((await check()).error, 'HTTP 404');
  site.files['/latest.json'] = { body: '{}' };
  assert.strictEqual((await check()).error, 'The update server did not answer');
  site.files['/latest.json'] = { body: '{"version":"0.0.1"}' };
  assert.strictEqual((await check()).newer, false);
  site.files['/latest.json'] = { body: '{"version":"0.0.1","winPortable":{"version":"99.0"}}' };
  const r = await check();
  assert.deepStrictEqual([r.newer, r.latest, r.current], [true, '99.0', await c.call('appVersion')]);
});

test('updates: the file is taken from the first address that gives a good one', async () => {
  const body = Buffer.alloc(300000, 'exe'), sha256 = crypto.createHash('sha256').update(body).digest('hex');
  Object.assign(site.files, { '/bad.exe': { body: 'bad' }, '/cut.exe': { cut: true }, '/good.exe': { body } });
  const get = (info) => c.call('updateInstall', { info });
  assert.match((await get({})).error, /No Windows installer/);
  assert.match((await get({ win: { url: 'ftp://x' } })).error, /No Windows installer/);
  const u = (n) => `${site.url}/${n}.exe`;
  for (const [n, re] of [['none', /HTTP 404/], ['bad', /checksum mismatch/], ['cut', /./]]) assert.match((await get({ win: { url: u(n), sha256 } })).error, re);
  await started();
  await main(({ app }) => { global.realQuit = app.quit; app.quit = () => { global.quits = (global.quits || 0) + 1; }; });
  const win = { urls: [u('none'), u('cut'), u('bad'), u('good')], url: u('good'), sha256: sha256.toUpperCase(), size: 1 };
  assert.deepStrictEqual(await get({ win }), { ok: true });
  const [[file, args]] = await started();
  assert.deepStrictEqual([path.basename(file), args, fs.readFileSync(file).equals(body)], ['Commander-Update-Setup.exe', ['/S', '--force-run'], true]);
  fs.rmSync(file);
  await main(({ app }, d) => { app.getPath = ((real) => (n) => (n === 'downloads' ? d : real.call(app, n)))(app.getPath); }, site.home);
  const saved = await get({ version: '9', winPortable: win });
  assert.strictEqual(saved.saved, path.join(site.home, 'Commander-Portable-9.exe'));
  await main((_e, f) => { process.env.PORTABLE_EXECUTABLE_FILE = f; }, path.join(site.home, 'P.exe'));
  assert.match((await get({ win })).error, /No portable version/);
  assert.deepStrictEqual(await get({ winPortable: win }), { ok: true });
  const [[cmd, a]] = await started();
  assert.strictEqual(cmd, 'cmd.exe'); assert.match(a[2], /move \/y ".*P\.exe\.new" ".*P\.exe"/);
  await until('the program ends', () => main(() => global.quits === 2));
  await main(({ app }) => { app.quit = global.realQuit; process.env.COMMANDER_UPDATE_DRYRUN = '1'; });
  assert.strictEqual((await get({ winPortable: win })).dry, true);
  assert.match((await main(({ ipcMain }) => ipcMain._invokeHandlers.get('update:install')({}, {}))).error, /./);
});

test('passwords are kept encrypted, with the key of the system or with an own one', async () => {
  for (const system of [true, false]) {
    await main(({ safeStorage }, on) => { if (!on) safeStorage.isEncryptionAvailable = () => false; }, system);
    const { text } = await c.call('nasCrypt', { text: 'пароль' });
    assert.ok(!Buffer.from(text, 'base64').toString().includes('пароль'));
    assert.strictEqual((await c.call('nasCrypt', { text, decrypt: true })).text, 'пароль');
  }
  assert.strictEqual(fs.statSync(path.join(c.home, 'profile', 'local-key.bin')).size, 32);
});

test('what is only in the cloud is explained', async () => {
  const r = await main(({ ipcMain }) => { ipcMain.handle('x:cloud', () => ({ error: 'UNKNOWN: unknown error, read', errors: ['a: UNKNOWN: unknown error, open', 'b'] })); ipcMain.handle('x:text', () => 'UNKNOWN: unknown error, read'); return Promise.all(['x:cloud', 'x:text'].map((n) => ipcMain._invokeHandlers.get(n)({}))); });
  assert.match(r[0].error, /only in the cloud/); assert.match(r[0].errors[0], /^a: this file is only/); assert.strictEqual(r[0].errors[1], 'b'); assert.match(r[1], /only in the cloud/);
});

test('pictures of files, HEIC there and back', async () => {
  const png = Buffer.from(await main(({ nativeImage }) => nativeImage.createFromBitmap(Buffer.alloc(64 * 32 * 4, 200), { width: 64, height: 32 }).toPNG().toString('base64')), 'base64');
  const d = c.dir({ 'p.png': png, 't.txt': 'x', 'fake.heic': png, 'bad.heic': 'nothing of a picture', 'gif.heic': 'GIF89a..........', 'j.jpg': '', out: {} });
  const f = (n) => path.join(d, n);
  await main(({ nativeImage }, file) => { require('fs').writeFileSync(file, nativeImage.createFromPath(file.replace('j.jpg', 'p.png')).toJPEG(90)); }, f('j.jpg')).catch(() => {});
  const conv = (files, more) => c.call('heicConvert', { id: 'h', files, destDir: f('out'), quality: 80, ...more });
  assert.deepStrictEqual(await conv([f('p.png')]), { errors: [], cancelled: false });
  assert.match((await conv([f('p.png')])).errors[0], /exists already/);
  assert.match((await conv([f('t.txt'), f('none.png')])).errors.join(), /only HEIC, JPG and PNG.*not there/);
  const heic = f('out/p.heic');
  const v = await c.win.evaluate(async (file) => { const r = await api.heicView({ file, max: 32 }); return [r.width, r.height, r.data[0]]; }, heic);
  assert.deepStrictEqual(v, [64, 32, 0xff]);
  fs.renameSync(heic, f('q.heic'));
  assert.deepStrictEqual((await conv([f('q.heic')])).errors, []);
  assert.strictEqual(fs.readFileSync(f('out/q.jpg'))[0], 0xff);
  assert.ok((await c.win.evaluate((file) => api.heicView({ file }).then((r) => r.data.length), f('fake.heic'))) > 0);
  assert.ok((await c.win.evaluate((file) => api.heicView({ file }).then((r) => !!r.data), f('gif.heic'))));
  assert.match((await c.call('heicView', { file: f('bad.heic') })).error, /./);
  assert.match((await conv([f('gif.heic'), f('fake.heic')])).errors.join(), /gif\.heic/);
  fs.writeFileSync(f('file'), '');
  assert.ok((await conv([f('p.png')], { destDir: f('file') })).errors.length);
  const thumb = (file, key, size = 32) => c.call('thumb', { file, size, key });
  assert.match(await thumb(f('q.heic'), 'k1'), /^data:image/);
  assert.match(await thumb('not asked again', 'k1'), /^data:image/);
  assert.strictEqual(await thumb(f('bad.heic'), 'k2'), null);
});

test('chip music and lists of other programs: errors are told', async () => {
  const d = c.dir({ 'x.pt3': 'bad', 'big.ym': Buffer.alloc((16 << 20) + 1) });
  assert.ok((await c.call('ayExts')).includes('pt3'));
  assert.match((await c.call('ayRender', {})).error, /No file/);
  assert.match((await c.call('ayRender', { file: path.join(d, 'no.pt3'), ext: 'pt3' })).error, /ENOENT/);
  assert.match((await c.call('ayRender', { file: path.join(d, 'big.ym'), ext: 'ym' })).error, /too big/);
  assert.match((await c.call('ayRender', { file: path.join(d, 'x.pt3'), ext: 'PT3' })).error, /./);
  assert.match((await c.call('ayRender', { url: site.url + '/latest.json', ext: 'exe' })).error, /Not a chip music format/);
  const song = c.dir({ 'a.pt3': Buffer.from(build.pt3(rng(1))) });
  const wav = await c.win.evaluate(async (file) => { const r = await window.api.ayRender({ file, ext: 'pt3' }); return { ...r, wav: String.fromCharCode(...r.wav.slice(0, 4)), size: r.wav.length }; }, path.join(song, 'a.pt3'));
  assert.deepStrictEqual([wav.title, wav.wav, wav.size], ['Title - Author', 'RIFF', 44 + Math.round(wav.seconds * 44100) * 4]);
  const stopped = c.call('ayRender', { file: path.join(song, 'a.pt3'), ext: 'pt3' });
  await main(({ app }) => new Promise((r) => { const t = setInterval(() => { const n = app.getAppMetrics().filter((x) => x.serviceName === 'node.mojom.NodeService' && x.name === 'Chip music decoder'); if (n.length) { clearInterval(t); process.kill(n[0].pid); r(); } }, 5); }));
  assert.match((await stopped).error, /decoder stopped/);
  assert.ok((await c.call('winscpList', { iniPath: path.join(d, 'none.ini') })));
});

test('emulators: questions about files, and what cannot be done', async () => {
  const d = c.dir({ x: 'text' });
  const file = path.join(d, 'x'), none = path.join(d, 'none');
  for (const n of ['pluginsIsMsxRom', 'pluginsIsSegaRom', 'pluginsIsMsxBasic', 'pluginsIsArcade', 'pluginsIsDos']) for (const f of [file, none]) assert.strictEqual(await c.call(n, { file: f }), false, n);
  assert.deepStrictEqual(await c.call('pluginsByContent', { list: [{ id: 'a' }], file: none }), ['a']);
  assert.strictEqual(await c.call('pluginsMsxArchive', { file: none }), null);
  assert.ok((await c.call('pluginsList')).plugins.length > 5);
  for (const [n, a] of [['pluginsInstall', { id: 'msx' }], ['pluginsInstall', { id: 'none' }], ['pluginsInstallFile', { file }], ['pluginsRun', { id: 'none', file }], ['pluginsBios', { id: 'none', name: 'x' }], ['pluginsMachine', { id: 'none', machine: 'x' }]]) assert.ok((await c.call(n, a)).error, n);
});
