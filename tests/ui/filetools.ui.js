'use strict';
// The dialogs of the Files menu: attributes, properties, space, comments, checksums, split / combine, encode / decode, compare, test, WinSCP, pictures;
// the menu of a file (right button held down).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const files = (item) => c.menu('Files', item);
const run = (fn) => c.win.evaluate((f) => { eval(f)(); }, fn);
const FTS = ['ftAttributes', 'ftProperties', 'ftCalcSpace', 'ftComment', 'ftChecksumCreate', 'ftChecksumVerify', 'ftSplit', 'ftCombine', 'ftEncode', 'ftDecode', 'ftCompare', 'ftTestArchives'];

test('nothing of it works inside an archive, on [..] or while a dialog is open', async () => {
  await c.files({});
  for (const f of ['ftAttributes', 'ftProperties', 'ftCalcSpace', 'ftComment', 'ftChecksumCreate']) await run(f); // nothing in the folder, nothing happens
  for (const [f, re] of [['ftChecksumVerify', /Select a checksum file/], ['ftSplit', /cursor on a file first/], ['ftCombine', /part of a split file/], ['ftEncode', /cursor on a file/], ['ftDecode', /encoded file/], ['ftCompare', /Select two files/], ['ftTestArchives', /zip archives first/], ['ftConvertHeic', /HEIC, JPG or PNG/]]) { await run(f); await c.told(re); }
  await c.win.evaluate((l) => { modalCount++; for (const f of l) eval(f)(); modalCount--; }, [...FTS, 'ftConvertHeic', 'openWinscpImport', 'checkForUpdates']);
  assert.strictEqual(c.app.windows().length, 1);
  const zip = path.join(c.left, 'a.zip');
  assert.ok(!(await c.call('zipPack', { sources: [__filename], archive: zip, id: 1 })).error);
  await c.win.evaluate((d) => panels[0].load(d), c.left);
  await c.archive('a.zip');
  for (const f of FTS) { await run(f); await c.told(/out of the archive first/); }
  await run('ftConvertHeic'); await c.told(/out of the archive first/);
});

test('attributes, date and time', async () => {
  await c.files({ 'a.txt': 'a', sub: { 'b.txt': 'b' } });
  const file = path.join(c.left, 'a.txt');
  await c.to('a.txt');
  await c.closes(await c.opens(() => files('Change Attributes...')), 'Escape');
  let d = await c.opens(() => files('Change Attributes...'));
  await d.locator('.ft-a-ro').check(); await d.locator('.ft-setdate').check(); await d.locator('.ft-date').fill('2020-05-06T07:08');
  await d.locator('.ft-date').focus();
  await c.closes(d, () => d.locator('.ft-ok').click());
  await until('changed', () => fs.statSync(file).mtimeMs === new Date(2020, 4, 6, 7, 8).getTime() && !(fs.statSync(file).mode & 0o200));
  await c.keys('Control+a');
  d = await c.opens(() => files('Change Attributes...')); assert.match(await d.locator('.dlg').textContent(), /2 items/);
  await d.locator('.ft-a-ro').uncheck(); await d.locator('.ft-rec').check(); await c.closes(d, () => d.locator('.ft-ok').click());
  await until('writable', () => fs.statSync(file).mode & 0o200);
  await c.fake({ ftAttrsGet: { error: 'gone' } }, async () => { await run('ftAttributes'); await c.told(/gone/); });
  await c.fake({ ftAttrsSet: { errors: ['a.txt: denied'] } }, async () => { const w = await c.opens(() => files('Change Attributes...')); await c.closes(w, () => w.locator('.ft-ok').click()); await c.told(/a\.txt: denied/); });
});

test('properties, occupied space, comments', async () => {
  await c.files({ 'a.txt': 'a'.repeat(3000), sub: { 'b.txt': 'b' } });
  await run('ftProperties'); await run('ftComment'); // on [..]
  await c.to('a.txt');
  await c.closes(await c.opens('Control+z'), 'Escape');
  let d = await c.opens('Control+z'); await d.locator('.dlg-input').fill(' my note '); await c.closes(d, 'Enter');
  await until('written', () => fs.existsSync(path.join(c.left, 'descript.ion')));
  await c.keys('Alt+Enter'); await c.told(/3,000 bytes \(2\.9 KB\)[^]*Comment +my note/);
  await c.to('[sub]'); await c.keys('Alt+Enter'); await c.told(/Folder[^]*1 bytes in 1 file\(s\), 0 folder/);
  await c.keys('Control+l'); await c.told(/Files: +1/);
  await c.keys('Home', 'Control+l'); await c.told(/Files: +2[^]*Folders: +1/);
  const base = { name: 'x', dir: 'd', size: 5e6, bytes: 5e9, files: 1, dirs: 1, mtime: 1, birth: 1, atime: 1 };
  await c.to('a.txt');
  await c.fake({ ftProps: [{ error: 'cannot read' }, { ...base, isDir: true, cancelled: true, ro: true, hidden: true, system: true, archive: true }, base] }, async () => {
    await run('ftProperties'); await c.told(/cannot read/); await run('ftProperties'); await c.told(/4\.66 GB\) in 1 file[^]*stopped[^]*read-only, hidden, system, archive/); await run('ftProperties'); await c.told(/4\.77 MB[^]*Attributes +-/);
  });
  await c.fake({ ftSpace: [{ error: 'no' }, { cancelled: true, files: 1, dirs: 0, bytes: 1, onDisk: 4096 }], ftCommentSet: { error: 'read-only' } }, async () => {
    await run('ftCalcSpace'); await c.told(/no/); await run('ftCalcSpace'); await c.told(/Stopped\. So far/);
    d = await c.opens('Control+z'); await d.locator('.dlg-input').fill(''); await c.closes(d, 'Enter'); await c.told(/read-only/);
  });
});

test('a long operation can be stopped', async () => {
  await c.files({ 'a.txt': 'a' }); await c.to('a.txt');
  const asked = await c.fake({ ftProps: { never: true }, cancelOp: null }, async () => {
    const w = await c.opens(() => run('ftProperties'));
    await w.keyboard.press('a'); await w.keyboard.press('Escape'); await w.locator('button').click();
    await until('stopped twice', () => c.app.evaluate(() => global.faked.asked.filter((x) => x[0] === 'cancelOp').length === 2));
  });
  assert.strictEqual(asked[1][1], asked[0][1].id);
  await c.saveCoverage(); await c.win.reload(); await c.ready();
  for (const w of c.app.windows()) if (w !== c.win) await w.close();
});

test('checksums: made and checked', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b' });
  await c.to('a.txt'); await c.closes(await c.opens(() => files('Create Checksum File(s)...')), () => c.app.windows().at(-1).locator('.ft-cancel').click());
  await c.keys('Control+a');
  let d = await c.opens(() => files('Create Checksum File(s)...'));
  await d.locator('.ft-algo').selectOption('sha256'); await d.locator('.ft-sep').check(); await c.closes(d, () => d.locator('.ft-ok').click());
  await c.told(/Created:[^]*\.txt\.sha256\s*[ab]\.txt\.sha256/);
  await c.keys('Control+a'); await files('Verify Checksums...'); await c.told(/All files are intact[^]*OK +a\.txt[^]*OK +b\.txt/);
  fs.writeFileSync(path.join(c.left, 'b.txt'), 'changed');
  await files('Verify Checksums...'); await c.told(/1 problem/);
  await c.fake({ ftChecksumVerify: [{ error: 'damaged' }, { cancelled: true, results: Array.from({ length: 70 }, () => ({ ok: true, name: 'x' })) }], ftChecksumCreate: [{ error: 'full' }, { cancelled: true }] }, async () => {
    await files('Verify Checksums...'); await c.told(/a\.txt\.sha256: damaged[^]*\.\.\.$|damaged/);
    for (const re of [/full/, /Stopped/]) { d = await c.opens(() => files('Create Checksum File(s)...')); await c.closes(d, () => d.locator('.ft-ok').click()); await c.told(re); }
  });
});

test('split and combine, the Tree button', async () => {
  await c.files({ 'big.bin': Buffer.alloc(2500, 7) });
  await c.to('big.bin');
  await c.closes(await c.opens(() => files('Split File...')), 'Escape');
  let d = await c.opens(() => files('Split File...'));
  assert.strictEqual(await d.locator('.ft-dir').inputValue(), c.right);
  await c.fake({ openFileDialog: [null, c.left] }, async () => { const t = d.getByText('Tree', { exact: true }); await t.click(); await t.click(); await same(() => d.locator('.ft-dir').inputValue(), c.left, 'chosen'); });
  await d.locator('.ft-dir').fill(''); await d.locator('.ft-size').fill('1 KB'); await c.closes(d, 'Enter');
  await c.told(/3 part\(s\)/);
  assert.deepStrictEqual(fs.readdirSync(c.right).sort(), ['big.bin.001', 'big.bin.002', 'big.bin.003', 'big.bin.crc']);
  d = await c.opens(() => files('Split File...')); await d.locator('.ft-size').fill('many'); await c.closes(d, 'Enter'); await c.told(/Enter the bytes per file/);
  await c.keys('Tab'); await c.to('big.bin.001');
  await c.closes(await c.opens(() => files('Combine Files...')), 'Escape');
  fs.unlinkSync(path.join(c.left, 'big.bin'));
  await c.closes(await c.opens(() => files('Combine Files...')), 'Enter'); await c.told(/3 part\(s\) joined/);
  assert.ok(fs.readFileSync(path.join(c.left, 'big.bin')).equals(Buffer.alloc(2500, 7)));
  await c.fake({ ftSplit: [{ error: 'disk full' }, { cancelled: true }], ftCombine: [{ error: 'a part is missing' }, { cancelled: true }] }, async () => {
    for (const [f, ...l] of [['Combine Files...', /missing/, /Stopped/], ['Split File...', /disk full/, /Stopped/]]) for (const re of l) { d = await c.opens(() => files(f)); if (await d.locator('.ft-size').count()) await d.locator('.ft-size').fill('1,5 m'); await c.closes(d, () => d.locator('.ft-ok').click()); await c.told(re); }
  });
});

test('encode and decode', async () => {
  await c.files({ 'a.txt': 'hello' });
  await c.to('a.txt');
  await c.closes(await c.opens(() => files('Encode File (MIME, UUE)...')), 'Escape');
  let d = await c.opens(() => files('Encode File (MIME, UUE)...')); await d.locator('.ft-kind').selectOption('uue'); await c.closes(d, () => d.locator('.ft-ok').click()); await c.told(/Created a\.txt\.uue/);
  await c.to('a.txt.uue'); await c.closes(await c.opens(() => files('Decode File (MIME, UUE)...')), 'Escape');
  d = await c.opens(() => files('Decode File (MIME, UUE)...')); await d.locator('.dlg-input').fill(''); await c.closes(d, 'Enter'); await c.told(/Created a\.txt/);
  assert.strictEqual(fs.readFileSync(path.join(c.right, 'a.txt'), 'utf8'), 'hello');
});

test('compare two files by their contents', async () => {
  await c.files({ 'a.txt': 'one\ntwo\nthree\n', 'b.txt': 'one\n2\nthree\nfour\n', 'c.txt': 'one\ntwo\nthree\n', 'x.bin': Buffer.from([1, 2, 0, 4]) }, { 'a.txt': 'one\ntwo\nthree\n', 'y.bin': Buffer.from([1, 2, 0, 5, 6]) });
  await c.to('a.txt'); await c.win.evaluate(() => panels[1].setCursor(1));
  await files('Compare By Content...'); await c.told(/identical/);
  await c.to('x.bin'); await c.win.evaluate(() => panels[1].setCursor(2));
  await files('Compare By Content...'); await c.told(/binary[^]*offset 3 \(0x3\)/);
  await c.win.evaluate(() => { const p = panels[0]; p.sel.add('a.txt'); p.sel.add('b.txt'); p.render(); });
  const v = c.win.locator('.viewer');
  await files('Compare By Content...'); await v.waitFor();
  assert.match(await v.locator('.v-info').textContent(), /3 different/);
  assert.strictEqual(await v.locator('.df-r.del').count(), 1); assert.strictEqual(await v.locator('.df-r.add').count(), 2);
  await c.keys('F7', 'n', 'a'); await v.locator('.df-next').click(); await c.keys('Escape'); assert.strictEqual(await v.count(), 0);
  await c.fake({ ftCompare: [{ error: 'locked' }, { diff: [{ t: '=', a: 'x', b: 'x' }], truncated: true }] }, async () => {
    await files('Compare By Content...'); await c.told(/locked/);
    await files('Compare By Content...'); await v.waitFor(); assert.match(await v.textContent(), /first 20000 shown/); await v.locator('.df-next').click(); await v.locator('.v-x').click(); assert.strictEqual(await v.count(), 0);
  });
});

test('archives are tested', async () => {
  await c.files({ 'a.txt': 'hello hello hello' });
  assert.ok(!(await c.call('zipPack', { sources: [path.join(c.left, 'a.txt')], archive: path.join(c.left, 'good.zip'), id: 1 })).error);
  fs.writeFileSync(path.join(c.left, 'no.zip'), 'nothing');
  await c.win.evaluate((d) => panels[0].load(d), c.left);
  await c.to('good.zip'); await files('Test Archive(s)'); await c.told(/All archives are fine[^]*OK \(1 file/);
  await c.to('no.zip'); await files('Test Archive(s)'); await c.told(/1 archive\(s\) have problems/);
  await c.fake({ ftTestArchive: { bad: ['a', 'b'], files: 3 } }, async () => { await files('Test Archive(s)'); await c.told(/2 bad file\(s\)/); });
});

test('the check for updates at the start speaks only when there is something new', async () => {
  await c.win.evaluate(() => { window.realAbout = openAbout; window.about = []; openAbout = (o) => { about.push(o); }; });
  const n = { newer: true, latest: '9.9.9' };
  try {
    await c.fake({ updateCheck: [{ error: 'x' }, { newer: false }, n, n, n] }, async () => {
      await c.win.evaluate(async () => {
        await checkForUpdates(true); await checkForUpdates(true); await checkForUpdates(true);
        store.set('updateSkip', '9.9.9'); await checkForUpdates(true); store.set('updateSkip', '');
        const p = checkForUpdates(true); modalCount++; await p; modalCount--;
        await checkForUpdates(false);
      });
    });
    assert.deepStrictEqual(await c.win.evaluate(() => about), [{ result: n }, { check: true }]);
  } finally { await c.win.evaluate(() => { openAbout = realAbout; }); }
});

test('connections of WinSCP are taken over', async () => {
  const item = () => c.menu('Net', 'Import from WinSCP...');
  const s = (o) => ({ name: 'n', user: 'u', host: 'h', port: 22, protocol: 'SFTP', kind: 'ssh', importable: true, dir: '', ftps: 0, keyFile: '', ...o });
  const list = { source: 'registry', sessions: [s({ name: 'key', keyFile: 'k1' }), s({ name: 'badkey', keyFile: 'k2', host: 'h2' }), s({ name: 'oddkey', keyFile: 'k3', host: 'h3' }), s({ kind: 'ftp', port: 21, dir: '/pub' }), s({ kind: 'ftp', port: 990, ftps: 1, host: 'f2' }), s({ kind: 'ftp', port: 2121, ftps: 2, host: 'f3' }),
    s({ kind: 'webdav', port: 443, ftps: 1, dir: '/dav', host: 'w1' }), s({ kind: 'webdav', port: 8080, dir: 'dav', host: 'w2' }), s({ kind: 's3', importable: false, name: 'cloud' })] };
  await c.win.evaluate(() => nasSave([]));
  await c.fake({ winscpList: [{ error: 'no access' }, { sessions: [] }, { sessions: [] }, { sessions: [] }, list, list, list, { ...list, source: 'a.ini' }], openFileDialog: [null, 'a.ini'], keysStore: [{ path: 'stored', supported: true }, { error: 'gone' }, { path: 'odd', supported: false, reason: 'old format' }] }, async () => {
    await item(); await c.told(/no access/);
    await item(); await c.closes(await c.sees(/No WinSCP sessions/), 'Escape');
    await item(); await c.closes(await c.sees(/No WinSCP sessions/), 'Enter');
    await item(); await c.closes(await c.sees(/No WinSCP sessions/), 'Enter'); await c.closes(await c.sees(/9 session/), () => c.app.windows().at(-1).locator('.ft-cancel').click());
    await item(); let w = await c.sees(/9 session/); assert.match(await w.locator('.wsc-list').textContent(), /cloud.*not supported/);
    await w.evaluate(() => document.querySelectorAll('.wsc-row input').forEach((x) => { x.checked = false; })); await c.closes(w, () => w.locator('.ft-ok').click());
    await item(); w = await c.sees(/9 session/); await c.closes(w, () => w.locator('.ft-ok').click());
    await c.told(/8 connection\(s\) added[^]*2 key file[^]*badkey: key file not copied \(gone\)[^]*oddkey: old format/);
    await item(); w = await c.sees(/a\.ini/); assert.strictEqual(await w.locator('.wsc-list input:checked').count(), 0); assert.match(await w.locator('.wsc-list').textContent(), /already added/); await c.closes(w, () => w.locator('.ft-ok').click());
  });
  const got = await c.win.evaluate(() => { const l = nasLoad(); nasSave([]); return l.map((x) => [x.type, x.url, x.port, x.keyPath, x.security]); });
  assert.deepStrictEqual(got, [['ssh', 'h', '22', 'stored', null], ['ssh', 'h2', '22', 'k2', null], ['ssh', 'h3', '22', 'odd', null], ['ftp', 'h', '', '', 'none'], ['ftp', 'f2', '', '', 'implicit'], ['ftp', 'f3:2121', '', '', 'explicit'], ['webdav', 'https://w1/dav', '', '', null], ['webdav', 'http://w2:8080/dav', '', '', null]].map((x) => x.map((v) => (v === null ? undefined : v))));
});

test('pictures: HEIC and JPG, on this computer and on a server', async () => {
  await c.files({ 'a.heic': 'h', 'b.jpg': 'j', 'c.txt': 't' });
  const item = () => files('Convert HEIC / JPG...'), ok = (w) => c.closes(w, () => w.locator('.ft-ok').click());
  await c.keys('Control+a');
  await c.closes(await c.opens(item), 'Escape');
  let asked = await c.fake({ heicConvert: { errors: ['b.jpg: broken'] } }, async () => { const w = await c.opens(item); assert.match(await w.locator('.dlg').textContent(), /HEIC → JPG: 1, +JPG \/ PNG → HEIC: 1/); await w.locator('.hc-q').fill('500'); await ok(w); await c.told(/broken/); });
  assert.deepStrictEqual([asked[0][1].files.length, asked[0][1].destDir, asked[0][1].quality], [2, c.right, 100]);
  let w = await c.opens(item); await w.locator('.hc-dir').fill(''); await ok(w); // no folder: nothing
  await c.fake({ heicConvert: { cancelled: true, errors: [] } }, async () => { w = await c.opens(item); await ok(w); await until('done', () => c.win.evaluate(() => modalCount === 0)); });
  // a panel with files of a server
  const show = () => c.win.evaluate(() => { window.remOf = { id: 'srv', name: 'NAS', type: 'nas', path: '/pics' }; const p = panels[0]; p.list = null; p.rem = remOf; p.items = p.view = ['a.heic', 'b.jpg'].map((name) => ({ name, size: 1, mtime: 1 })); p.sel = new Set(['a.heic', 'b.jpg']); });
  const T = path.join(c.home, 'none');
  const convert = async (fakes, where, re, before = show) => { if (before) await before(); return c.fake({ mkTemp: T, del: {}, stat: { exists: true }, heicConvert: { errors: [] }, nasDownload: { errors: [] }, nasUpload: { errors: [] }, nasList: { items: [] }, ...fakes }, async () => {
    w = await c.opens(() => c.win.evaluate(() => { window.heicDone = false; ftConvertHeic().then(() => { heicDone = true; }); }));
    if (where) await w.locator('.hc-where').selectOption({ label: where });
    await ok(w);
    if (re) await c.told(re);
    await until('done', () => c.win.evaluate(() => heicDone));
  }); };
  const calls = (l) => l.map((x) => x[0]);
  assert.deepStrictEqual(calls(await convert({}, 'Next to the originals on the server')).filter((x) => /nas|heic/.test(x) && x !== 'nasList'), ['nasDownload', 'heicConvert', 'nasUpload']);
  await convert({ nasList: { items: [{ name: 'a.jpg' }, { name: 'b.heic' }] } }, 'Next to the originals on the server', /exists already in the target folder/);
  await convert({ nasList: [{ error: 'offline' }, { items: [] }] }, 'Next to the originals on the server', /NAS:\/pics: offline/);
  await convert({ nasDownload: { error: 'no download' } }, 'This computer', /no download/);
  await convert({ nasDownload: { cancelled: true } }, 'This computer');
  await convert({ stat: { exists: false } }, 'This computer');
  await convert({ nasUpload: { error: 'no room', errors: ['x: y'], cancelled: true } }, 'Next to the originals on the server', /no room/);
  // a list of files that were found on a server; the other panel on the server
  const found = () => c.win.evaluate(() => { const p = panels[0]; p.rem = null; p.list = { label: 'x' }; p.items = p.view = [{ name: 'NAS:/pics/a.jpg', size: 1, mtime: 1, srv: { conn: remOf, path: '/pics/a.jpg' } }, { name: 'NAS:/b.jpg', size: 1, mtime: 1, srv: { conn: remOf, path: '/b.jpg' } }]; p.sel = new Set(p.items.map((x) => x.name)); panels[1].rem = remOf; });
  const l = await convert({}, 'Server NAS', undefined, found); assert.strictEqual(calls(l).filter((x) => x === 'nasUpload').length, 2);
  await c.win.evaluate(() => { panels[0].list = null; panels[0].rem = null; panels[1].rem = null; });
  // both panels: a found file of this computer, the other panel is a list too
  await c.files({ 'a.jpg': 'j' });
  await c.win.evaluate(() => { const p = panels[0]; const full = P.join(p.dir, 'a.jpg'); p.list = { label: 'x' }; p.items = p.view = [{ name: full, size: 1, mtime: 1 }]; p.sel = new Set([full]); panels[1].list = { label: 'x' }; });
  asked = await convert({}, undefined, undefined, null); assert.strictEqual(asked.find((x) => x[0] === 'heicConvert')[1].destDir, c.left);
  await c.win.evaluate(() => { panels[0].list = null; panels[1].list = null; });
});

test('the menu of a file: the right button is held down', async () => {
  await c.files({ 'a.txt': 'a', sub: {} });
  const row = c.win.locator('#p0 .row', { hasText: 'sub' }), menu = c.win.locator('.fmenu');
  const hold = async (r = row) => { await r.click({ button: 'right', delay: 600 }); };
  await c.win.locator('#p0 .pathbar').click({ button: 'right' }); await c.win.locator('#p0 .colhead').click();
  await c.to('[sub]');
  const seen = await c.fake({ shellMenu: [{ error: 'no helper' }, { rename: true }, { ok: true }, { error: 'x' }] }, async () => {
    await hold(); await menu.waitFor(); await c.keys('a', 'Escape'); assert.strictEqual(await menu.count(), 0);
    const d = await c.opens(() => hold()); await c.closes(d, 'Escape'); // Rename of the Explorer menu
    fs.writeFileSync(path.join(c.left, 'new.txt'), ''); await hold(); await until('the panel is read again', async () => (await c.names(0)).includes('new.txt'));
    await hold(); await menu.waitFor(); await c.win.mouse.click(5, 300); assert.strictEqual(await menu.count(), 0);
    await hold(); await menu.waitFor(); await menu.getByText('Open', { exact: true }).click(); await until('in the folder', async () => /sub\W/.test(await c.path(0)));
  });
  assert.ok(seen[0][1].files[0].endsWith('sub'));
  await c.win.evaluate((l) => panels[0].load(l), c.left);
  const show = (n) => c.win.evaluate((x) => { const p = panels[0]; p.focus(); p.setCursor(p.view.findIndex((i) => i.name === x)); p.sel.clear(); showFileMenu(p, 9999, 9999); }, n);
  for (const [label, check] of [
    ['View', async () => { await c.win.locator('.viewer').waitFor(); await c.keys('Escape'); }], ['Edit', async () => { await c.win.locator('.editor, .ed').first().waitFor(); await c.keys('Escape'); }],
    ['Show in Folder', () => until('shown', () => c.app.evaluate(() => global.opened.some((x) => x[0] === 'showItemInFolder')))],
    ['Copy path', () => {}], ...['Copy to...', 'Move to...', 'Rename...', 'Compress...', 'Delete', 'Properties'].map((l) => [l, async () => { await c.closes(await c.sees(/./), 'Escape'); }])]) {
    await show('a.txt'); await menu.getByText(label, { exact: true }).click(); await check(); await until('free again after ' + label, () => c.win.evaluate(() => modalCount === 0));
  }
  await c.win.evaluate(() => { modalCount++; fmShow(panels[0], {}); modalCount--; });
  // inside an archive or on a server: only what works there
  await c.win.evaluate(() => { const p = panels[0]; p.rem = { id: 'x' }; showFileMenu(p, 1, 1); fmShow(p, { clientX: 1, clientY: 1 }); p.rem = null; });
  assert.strictEqual(await menu.getByText('Show in Folder').count(), 0); await c.keys('Escape');
  await c.files({}); await c.win.evaluate(() => showFileMenu(panels[0], 1, 1)); assert.strictEqual(await menu.count(), 0);
});
