'use strict';
// Find Files (Alt+F7): the form, the results, saved searches, what the window asks the main window for, the database of a server.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');
const { synoServer } = require('../helpers/synoserver.js');

let c, f, nas;
test.before(async () => { nas = await synoServer(); c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); nas.close(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const q = (s) => f.locator(s);
const status = (re) => until('the status ' + re, async () => re.test(await q('.s-status').textContent()));
const rows = () => q('.s-row .s-n').allTextContents();
const open = async (key = 'Alt+F7') => { for (const w of c.app.windows()) if (/find\.html/.test(w.url())) await w.close().catch(() => 0); // (left by a test that failed)
  const w = c.app.waitForEvent('window'); await c.keys(key); f = await w; await q('.s-start').waitFor(); };
const shut = async (how) => { const gone = f.waitForEvent('close'); await how().catch((e) => { if (!/closed/.test(e.message)) throw e; }); await gone; };
const tab = (t) => q(`.s-tabs button[data-t="${t}"]`).click();
const again = () => q('.s-new').click();
const start = async () => { await q('.s-status').evaluate((e) => { e.textContent = ''; }); await q('.s-start').click(); await status(/^(Done|Error|Stopped)/); };

test('names: the results, sorting, the keys, view, edit, go to the file, into the panel', async () => {
  await c.files({ 'a.txt': 'aaa needle here', 'b.txt': 'bb', 'c.log': 'c', sub: { 'd.txt': 'dddd', deep: { 'e.txt': 'e' } } }, { 'r.txt': 'r' });
  await open();
  assert.strictEqual(await q('.s-dir').inputValue(), c.left);
  await q('.s-mask').fill('*.txt'); await q('.s-mask').press('Enter'); await status(/^Done: 4 files/);
  await q('.s-head [data-k=size]').click(); assert.deepStrictEqual(await rows(), ['e.txt', 'b.txt', 'd.txt', 'a.txt']); await q('.s-head [data-k=size]').click(); assert.strictEqual((await rows())[0], 'a.txt'); await q('.s-head [data-k=name]').click(); assert.strictEqual((await rows())[0], 'a.txt'); await q('.s-head [data-k=mtime]').click();
  await q('.s-head [data-k=name]').click(); await q('.s-list').focus();
  const cur = () => q('.s-row.cur .s-n').textContent();
  for (const [k, n] of [['End', 'e.txt'], ['Home', 'a.txt'], ['ArrowDown', 'b.txt'], ['ArrowUp', 'a.txt'], ['PageDown', 'e.txt'], ['PageUp', 'a.txt']]) { await f.keyboard.press(k); assert.strictEqual(await cur(), n, k); }
  await q('.s-row').nth(1).click(); assert.strictEqual(await cur(), 'b.txt');
  await f.keyboard.press('F3'); await until('the viewer', async () => /bb/.test(await c.win.locator('.viewer .v-body').textContent())); await c.keys('n'); await until('the next result', async () => /dddd/.test(await c.win.locator('.viewer .v-body').textContent())); await c.keys('Escape');
  await q('.s-edit').click(); await c.win.locator('.editor .e-ta').waitFor(); await c.keys('Escape');
  await c.closes(await c.opens(() => q('.s-help').click()), 'Escape');
  await shut(() => q('.s-row').nth(3).dblclick()); await until('in the folder', async () => /deep/.test(await c.path(0)) && (await c.cursor()) === 'e.txt');
  await c.files({ 'a.txt': '1', sub: { 'd.txt': 'x' } });
  await open(); assert.strictEqual(await q('.s-mask').inputValue(), '*.txt', 'the last search'); await f.evaluate(() => { document.querySelector('.s-feed').click(); }); await status(/nothing to put/); await f.evaluate(() => { document.querySelector('.s-view').click(); }); await status(/Select a file/); await f.evaluate(() => { document.querySelector('.s-goto').click(); });
  await start(); await shut(() => q('.s-feed').click()); await until('the list', async () => /Search result/.test(await c.path(0))); assert.strictEqual((await c.names(0)).length, 3);
  // the list in the panel: view, edit, rename, copy, no new folder, back
  await c.win.evaluate(() => panels[0].setCursor(1)); await c.keys('F3'); await c.win.locator('.viewer').waitFor(); await c.keys('Escape'); await c.keys('F7'); await c.told(/leave it first/);
  const w = await c.opens('F2'); await w.locator('.dlg-input').fill('new.txt'); await c.closes(w, 'Enter'); await until('renamed', async () => (await c.names(0)).some((x) => /new\.txt/.test(x)));
  await c.closes(await c.opens('F5'), 'Enter'); await until('copied', () => fs.existsSync(path.join(c.right, 'new.txt')));
  await c.keys('Backspace'); await until('the folder again', async () => (await c.win.evaluate(() => !panels[0].list && panels[0].dir)) === c.left);
});

test('text, attributes, dates, sizes, duplicates, archives, bad input', async () => {
  await c.files({ 'a.txt': 'one\ntwo needle\n', 'b.txt': 'same', 'c.txt': 'same', 'd.bin': Buffer.from([0xde, 0xad]), sub: {} });
  await c.call('zipPack', { id: 's', sources: [path.join(c.left, 'b.txt')], archive: path.join(c.left, 'z.zip') });
  await c.win.evaluate(() => panels[0].selectWhere((x) => x.name === 'a.txt', true));
  await open(); await q('.s-mask').fill('*');
  await q('.s-usetext').check(); await q('.s-text').fill('needle'); await start(); assert.deepStrictEqual(await rows(), ['a.txt']); assert.match(await q('.s-match').textContent(), /line 2:.*needle/);
  await again(); for (const x of ['.s-e-ansi', '.s-e-u8', '.s-e-u16', '.s-office', '.s-e-dos']) await q(x).uncheck(); await q('.s-start').click(); await status(/at least one text encoding/);
  await q('.s-hex').check(); assert.ok(await q('.s-case').isDisabled()); await q('.s-text').fill('de ad'); await start(); assert.deepStrictEqual(await rows(), ['d.bin']); await again(); await q('.s-hex').uncheck(); await q('.s-e-u8').check(); await q('.s-usetext').uncheck();
  await q('.s-selonly').check(); assert.ok(await q('.s-dir').isDisabled()); await start(); assert.deepStrictEqual(await rows(), ['a.txt']); await again(); await q('.s-selonly').uncheck();
  await q('.s-rxn').check(); await q('.s-mask').fill('('); await start(); await status(/^Error/); await again(); await q('.s-rxn').uncheck(); await q('.s-mask').fill('*');
  await q('.s-arc').check(); await q('.s-mask').fill('b.txt'); await start(); assert.strictEqual((await rows()).length, 2); await shut(async () => { await q('.s-row').nth((await q('.s-row .s-f').allTextContents()).findIndex((x) => /z\.zip/.test(x))).dblclick(); }); await until('in the archive', async () => /z\.zip/.test(await c.path(0))); await c.keys('Backspace');
  await open(); await q('.s-arc').uncheck(); await q('.s-mask').fill('*'); await tab('a');
  await q('.s-a-dir').click(); assert.ok(await q('.s-tabs .filters').count()); await start(); assert.deepStrictEqual(await rows(), ['sub']); await q('.s-edit').click(); await status(/Select a file/); await tab('a'); await q('.s-a-dir').click(); await q('.s-a-ro').click(); await q('.s-a-ro').click(); await q('.s-a-hid').click(); await q('.s-a-hid').click(); await start(); assert.strictEqual((await rows()).length, 5); await status(/filters on.*attributes/);
  await tab('a'); for (const x of ['ro', 'hid', 'dir']) while (!(await q('.s-a-' + x).evaluate((e) => e.indeterminate))) await q('.s-a-' + x).click();
  await q('.s-usesize').check(); await q('.s-sop').selectOption('>='); await q('.s-sv').fill('4'); await q('.s-su').selectOption('b').catch(() => q('.s-su').selectOption({ index: 0 })); await start(); await status(/filters on.*file size/); await tab('a'); await q('.s-sv').fill(''); await q('.s-usesize').uncheck();
  await q('.s-usedate').check(); await q('.s-df').fill('2001-01-01'); await q('.s-dt').fill('2099-01-01'); await q('.s-usenew').check(); await q('.s-nn').fill(''); await q('.s-useold').check(); await q('.s-on').fill(''); await start(); await status(/filters on.*date, age/); assert.deepStrictEqual(await rows(), []);
  await tab('a'); for (const x of ['.s-usedate', '.s-usenew', '.s-useold']) await q(x).uncheck(); await q('.s-df').evaluate((e) => { e.value = ''; });
  await q('.s-d-size').check(); await q('.s-d-cont').check(); await start(); assert.deepStrictEqual((await rows()).sort(), ['b.txt', 'c.txt']); await status(/1 group/); await q('.s-head [data-k=name]').click(); assert.ok(await q('.s-row.g1').count());
  await shut(() => q('.s-feed').click()); await until('groups', async () => (await c.win.locator('#p0 .row.grouped').count()) === 2);
  await c.win.evaluate(() => { const p = panels[0]; p.markDuplicates('older'); p.markDuplicates('newer'); p.setCursor(1); }); assert.strictEqual(await c.win.evaluate(() => panels[0].sel.size), 1); await c.keys('Backspace'); await c.win.evaluate(() => panels[0].markDuplicates('newer'));
  await open(); await q('.s-dir').fill('  '); await q('.s-start').click(); await status(/Enter the folder/); await q('.s-dir').fill('Q:\\none'); await q('.s-start').click(); await status(/Folder not found/);
  await q('.s-cur').click(); assert.strictEqual(await q('.s-dir').inputValue(), c.left + ';' + c.right);
  await q('.s-drives').click(); await q('.s-drvbox').waitFor(); await q('.s-drives').click(); assert.strictEqual(await q('.s-drvbox').count(), 0); await q('.s-drives').click(); await q('.s-drvbox input').first().click(); assert.match(await q('.s-dir').inputValue(), /^\w:/); await q('.s-drvbox input').first().click(); await q('.s-mask').click(); await until('the list of disks is closed', async () => (await q('.s-drvbox').count()) === 0);
  await shut(() => f.keyboard.press('Escape'));
});

test('saved searches; a running search is stopped; the context of the main window', async () => {
  await c.files({ 'a.txt': '1' }); await open(); await tab('l');
  await q('.s-tpl-save').click(); await q('.s-tpl-load').click(); await q('.s-tpl-del').click(); await q('.s-mask').evaluate((e) => { e.value = '*.one'; });
  await q('.s-tpl-name').fill('first'); await q('.s-tpl-name').press('Enter'); await q('.s-tpl-save').click(); await status(/Saved "first"/); await q('.s-tpl-save').click(); assert.strictEqual(await q('.s-tpl-it').count(), 1);
  await q('.s-mask').evaluate((e) => { e.value = 'x'; }); await q('.s-tpl-it').dblclick(); await status(/Loaded "first"/); assert.strictEqual(await q('.s-mask').inputValue(), '*.one'); await tab('l'); await q('.s-tpl-del').click(); assert.strictEqual(await q('.s-tpl-it').count(), 0); await tab('g');
  await q('.s-mask').fill('*'); await q('.s-dir').fill('C:\\'); await q('.s-start').click(); await until('it runs', async () => (await q('.s-start').textContent()) === 'Stop'); await q('.s-mask').press('Enter'); await q('.s-start').click(); await status(/^Stopped/);
  await q('.s-start').click(); await until('it runs', async () => (await q('.s-start').textContent()) === 'Stop'); await f.keyboard.press('Escape'); await status(/^Stopped/); await q('.s-mask').focus(); await f.keyboard.press('ArrowDown'); await q('.s-text').evaluate((e) => { e.disabled = false; e.focus(); }); await f.keyboard.press('ArrowDown');
  await q('.s-dir').fill(''); await c.keys('Alt+F7'); await same(() => q('.s-dir').inputValue(), c.left, 'the folder of the panel');
  await f.evaluate(() => { store.set('x', 1); localStorage.setItem('syncMeta', '{'); store.set('search2', {}); localStorage.setItem('x', '{'); return [store.get('x', 5), panels[0].targets(), panels[1].realDir()]; });
  assert.strictEqual(await f.evaluate(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('full'); }; store.set('search2', 1); Storage.prototype.setItem = s; localStorage.removeItem('syncMeta'); localStorage.removeItem('x'); return store.get('x', 7); }), 7);
  await shut(() => q('.s-close').click());
  // from an archive: the folder that holds it; what the window may ask for
  await c.call('zipPack', { id: 'n', sources: [path.join(c.left, 'a.txt')], archive: path.join(c.left, 'z.zip') }); await c.archive('z.zip'); await open(); assert.strictEqual(await q('.s-dir').inputValue(), c.left); await shut(() => f.keyboard.press('Escape')); await c.keys('Backspace');
  const act = (a) => c.call('findAction', a); await act(null); await act({ type: 'feed' }); await act({ type: 'view', list: [] }); await act({ type: 'goto' });
});

test('the search with the file index', async () => {
  await c.files({ 'a.txt': '1' });
  await c.win.evaluate(() => { store.set('fileIndex', { on: true }); indexState = { ...indexState, total: 1 }; }); await open(); await q('.s-useidx').uncheck(); await q('.s-useidx').check(); await start(); await shut(() => f.keyboard.press('Escape')); await c.win.evaluate(() => { store.set('fileIndex', {}); indexState = { ...indexState, total: 0 }; });
});

test('the files of a server: the database is built, searched and removed', async () => {
  await c.files({});
  await c.menu('Net', 'Server File Database...'); await c.told(/Open a server in the active panel first/);
  nas.files.set('/home/sub', { dir: true }); nas.files.set('/home/one.txt', { data: Buffer.from('server text') }); nas.files.set('/home/sub/two.txt', { data: Buffer.from('two') }); nas.files.set('/home/sub/one.txt', { data: Buffer.from('server text') });
  await c.win.evaluate(async (url) => { await api.nasConnect({ id: 'srv', url, user: 'user', pass: 'secret' }); await panels[0].loadRem({ id: 'srv', name: 'srv', type: 'nas' }, '/home'); }, nas.url);
  await open(); const state = (re) => until('the state ' + re, async () => re.test(await q('.s-srv-state').textContent()));
  await state(/no database/); assert.ok(await q('.s-usetext').isDisabled()); assert.ok(await q('.s-start').isDisabled()); assert.match(await f.title(), /srv/);
  await q('.s-srv-build').click(); await state(/In the database/); assert.strictEqual(await q('.s-srv-build').textContent(), 'Update');
  await q('.s-mask').fill('*.txt'); await start(); await status(/3 found.*database/); 
  await q('.s-list').focus(); await f.keyboard.press('F3'); await until('the viewer', async () => /server text/.test(await c.win.locator('.viewer .v-body').textContent())); await c.keys('Escape');
  await f.evaluate(() => { document.querySelector('.s-dir').value = '/other'; }); await q('.s-start').click(); await status(/not in the database/); await q('.s-cur').click(); assert.strictEqual(await q('.s-dir').inputValue(), '/home'); await q('.s-dir').fill('');
  await tab('a'); await q('.s-d-name').check(); await start(); await status(/1 group/); await tab('a'); await q('.s-d-name').uncheck(); await q('.s-a-dir').click(); await start(); await tab('a'); await q('.s-a-dir').click(); await q('.s-a-dir').click(); await tab('g');
  await q('.s-rxn').check(); await q('.s-mask').fill('('); await start(); await status(/^Error/); await q('.s-rxn').uncheck(); await q('.s-mask').fill('two*'); await start();
  // the scan is stopped, fails
  nas.wait = 400; await q('.s-srv-build').click(); await until('it can be stopped', async () => !(await q('.s-srv-stop').isDisabled())); await q('.s-srv-stop').click(); await state(/Stopped|In the database/); nas.wait = 0;
  await shut(() => q('.s-row').first().dblclick()); await until('there', async () => (await c.cursor()) === 'two.txt');
  await open(); await q('.s-mask').fill('one.txt'); await start(); nas.files.delete('/home/one.txt'); nas.files.delete('/home/sub/one.txt'); await shut(() => q('.s-row').first().dblclick()); await c.told(/not there any more/);
  await open(); await q('.s-mask').fill('two.txt'); await start(); await shut(() => q('.s-feed').click()); await until('the list', async () => /Found on srv/.test(await c.path(0)));
  await c.win.evaluate(() => panels[0].setCursor(1)); for (const k of ['F6', 'F8', 'F2']) { await c.keys(k); await c.told(/server/i); }
  await c.closes(await c.opens('F5'), 'Enter'); await until('copied', () => fs.existsSync(path.join(c.right, 'two.txt')));
  await c.keys('F3'); await c.win.locator('.viewer').waitFor(); await c.keys('Escape'); await c.keys('Enter'); await c.win.locator('.viewer').waitFor(); await c.keys('Escape');
  await c.keys('Backspace'); await until('the server again', async () => (await c.path(0)).startsWith('srv:'));
  await open(); await state(/In the database/); await q('.s-srv-del').click(); await state(/no database/);
  await c.win.evaluate(() => { panels[0].load(panels[0].lastLocal); }); await until('local', () => c.win.evaluate(() => !panels[0].rem)); await c.keys('Alt+F7'); await until('the window for the disks', async () => { try { return (await q('.s-srv').count()) === 0 && (await q('.s-start').count()) === 1; } catch { return false; } });
  await shut(() => f.keyboard.press('Escape'));
});

test('a server that cannot be read, a database that is not complete, very many results', async () => {
  await c.files({}); await c.win.evaluate(async (url) => { await api.nasConnect({ id: 'srv', url, user: 'user', pass: 'secret' }); await panels[0].loadRem({ id: 'srv', name: 'srv', type: 'nas' }, '/home'); }, nas.url);
  const info = { root: '/', count: 5, built: 1, partial: true, failed: 2 }, item = (n) => ({ name: n, dir: '/', size: 1, mtime: 1 }); const state = (re) => until('the state ' + re, async () => re.test(await q('.s-srv-state').textContent()));
  await c.fake({ catalogInfo: { info }, catalogBuild: [{ error: 'no way' }, { cancelled: true, info: null }], catalogSearch: { items: [item('a'), item('b')], total: 900, ms: 5 } }, async () => {
    await open(); await state(/not complete.*could not be read: 2/); await q('.s-new').evaluate((b) => b.click()); await q('.s-srv-root').fill(''); await q('.s-start').click(); await status(/the first 2 are shown/);
    await q('.s-srv-build').click(); await state(/no way/); await q('.s-srv-build').click(); await state(/^Stopped\. $/); await f.keyboard.press('Escape').catch(() => 0); await until('closed', () => f.isClosed());
  });
  await c.win.evaluate(() => panels[0].load(panels[0].lastLocal || api.home));
});

test('the disks: the index, a hundred thousand results, the keys of the list, a template that is clicked', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b' }); await open(); await q('.s-new').evaluate((b) => b.click());
  // a saved search is chosen with the mouse; the folder of a disk is ticked already
  await f.evaluate(() => { store.set('searchTemplates', [{ name: 'first', s: {} }, { name: 'second', s: {} }]); }); await tab('l');
  await f.evaluate(() => { const l = document.querySelector('.s-tpl-list'); l.innerHTML = '<div class="s-tpl-it" data-i="1">x</div>'; l.firstChild.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); }); assert.strictEqual(await f.evaluate(() => document.querySelector('.s-tpl-list .on').textContent), 'second'); await f.evaluate(() => { store.set('searchTemplates', []); }); await tab('g');
  await q('.s-dir').fill('C:\\'); await q('.s-drives').click(); await q('.s-drvbox').waitFor(); assert.ok(await q('.s-drvbox input:checked').count() >= 1); await q('.s-drives').click(); await q('.s-dir').fill(c.left);
  await c.fake({ search: { count: 1, ms: 1234, fromIndex: true, groups: 2 } }, async () => { await q('.s-start').click(); await status(/2 group.*from the index/); });
  await c.fake({ search: { held: { count: 100000, cancelled: true, ms: 1 } }, cancelOp: null }, async () => {
    await q('.s-start').click(); await c.heldBack(); await c.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /find\.html/.test(x.webContents.getURL())); for (const ch of ['search', 'search:progress', 'search:results', 'search:batch']) w.webContents.send(ch, { id: -1, items: [] }); }); await c.letGo();
  });
  await until('ready', async () => (await q('.s-start').textContent()) === 'Start search'); await q('.s-mask').fill('*.txt'); await start(); await q('.s-list').focus(); await f.keyboard.press('Home'); await shut(() => f.keyboard.press('Enter')); await until('there', async () => (await c.cursor()) === 'a.txt');
});
