'use strict';
// The panels with the mouse and the keyboard: columns, tabs, history, thumbnails, the drive list, dragging, the menus, the buttons, the border between the panels.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const get = (f, x) => c.win.evaluate(f, x);
const loc = (s) => c.win.locator(s);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const drag = async (s, dx, dy = 0, at = {}) => { const b = await loc(s).boundingBox(), x = b.x + (at.x ?? b.width / 2), y = b.y + (at.y ?? b.height / 2); await c.win.mouse.move(x, y); await c.win.mouse.down(); await c.win.mouse.move(x + dx, y + dy, { steps: 4 }); await c.win.mouse.up(); };

test('columns: their width, sorting with a click; attributes and hidden files', async () => {
  await c.files({ 'b.txt': '1', 'a.zz': '333', 'c.aa': '22', d1: {}, d2: {} }); const w = () => get(() => store.get('colw0', {}));
  await drag('#p0 .colhead [data-k=size] .rz', -30); assert.ok((await w()).size > 40); await drag('#p0 .colhead [data-k=ext] .rz', 400); assert.strictEqual((await w()).ext, 40); await loc('#p0 .colhead [data-k=size] .rz').dblclick(); assert.strictEqual((await w()).size, undefined); await get(() => { store.set('colw0', null); applyColWidths(); });
  const files = async () => (await c.names(0)).filter((n) => !n.startsWith('['));
  for (const [k, want] of [['ext', ['c.aa', 'b.txt', 'a.zz']], ['ext', ['a.zz', 'b.txt', 'c.aa']], ['size', ['b.txt', 'c.aa', 'a.zz']], ['attr', ['a.zz', 'b.txt', 'c.aa']], ['name', ['a.zz', 'b.txt', 'c.aa']]]) { await loc(`#p0 .colhead [data-k=${k}]`).click({ position: { x: 14, y: 5 } }); assert.deepStrictEqual(await files(), want, k); }
  await get(() => { store.set('dirSort', 'name'); A().setSort('time'); A().setSort('nothing'); A().setSort('name'); store.set('dirSort', 'like'); }); assert.deepStrictEqual(await get(() => [{ up: true }, { mode: 0o755 }, { mode: 5 }, { ro: true, hidden: true }, { isDir: true }].map((x) => A().attrOf(x))), ['----', '755', '005', 'rah-', '----']);
  await get(() => { A().items[0].hidden = true; store.set('showHidden', false); A().rebuild(); }); assert.strictEqual((await c.names(0)).length, 5); await get(() => { store.set('showHidden', true); store.set('dirBrackets', false); A().rebuild(); }); assert.ok((await c.names(0)).includes('d1')); await get(() => { store.set('dirBrackets', true); A().refresh(); });
});

test('a column that was widened in a big window leaves room for the names in a small one', async () => {
  await c.files({ 'a rather long name of a file.mp4': '1' }, {});
  const at = async (w) => { await c.app.evaluate(({ BrowserWindow }, x) => { const b = BrowserWindow.getAllWindows().find((v) => !v.getParentWindow()); b.setSize(x, 700); }, w); await until('the width ' + w, () => get((x) => Math.abs(innerWidth - x) < 40, w)); };
  const cols = () => get(() => [...document.querySelectorAll('#p0 .list .row')].at(-1).children).then(() => get(() => [...[...document.querySelectorAll('#p0 .list .row')].at(-1).children].map((x) => Math.round(x.getBoundingClientRect().width))));
  const main = (f, x) => c.app.evaluate(({ BrowserWindow }, [g, y]) => { const b = BrowserWindow.getAllWindows().find((v) => !v.getParentWindow()); return g === 'get' ? b.getBounds() : b.setBounds(y); }, [f, x]);
  const before = await main('get');
  await at(1500); await get(() => { store.set('colw0', { ext: 28, size: 400 }); applyColWidths(); });
  const list = () => get(() => panels[0].$list.clientWidth);
  await at(900);
  await until('room for the names', async () => (await cols())[0] >= (await list()) * 0.35);
  assert.ok((await cols())[1] >= 40, 'an old saved width that cut "mp4" off');
  assert.strictEqual(await get(() => store.get('colw0').size), 400, 'the saved width stays');
  await at(1500); const wide = (await list()) * 0.6; await until('wide again', async () => (await cols())[2] > 300 || (await cols())[2] > wide * 0.5);
  assert.deepStrictEqual(await get(() => [fitCols({}, 100), fitCols({ size: 300 }, 2000).size, fitCols({ size: 300 }, 0).size].map((x) => x.size || x)), [await get(() => COL_DEF.size), 300, 300]);
  await get(() => { store.set('colw0', null); applyColWidths(); });
  await main('set', before);
});

test('the mouse on the files: cursor, selection, double click, dragging out', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b', d: { 'in.txt': '' } }); const r = (n) => loc('#p0 .list .row').filter({ hasText: n }); const sel = () => get(() => [...panels[0].sel]);
  await r('a').first().click(); await r('a').first().click({ modifiers: ['Control'] }); assert.deepStrictEqual(await sel(), ['a.txt']); await r('b').click({ button: 'right' }); assert.strictEqual((await sel()).length, 2); await r('b').click({ button: 'middle' });
  await loc('#p0 .list').evaluate((l) => { l.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); l.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); l.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
  await loc('#p0 .status').click(); await loc('#p0 .pathbar').click(); const dragged = (n) => get((x) => { const p = panels[0], i = p.view.findIndex((v) => v.name === x); (p.rowEl(i) || p.$list).dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true })); }, n);
  const drags = () => c.app.evaluate(() => global.drags);
  await c.app.evaluate(({ ipcMain }) => { global.drags = []; ipcMain.removeAllListeners('drag:start'); ipcMain.on('drag:start', (_e, l) => { global.drags.push(l); }); });
  await c.fake({ zipTemp: [{ file: 'T1' }, { error: 'no' }] }, async () => {
    await dragged('a.txt'); await get(() => panels[0].selectWhere(() => true, false)); await dragged('b.txt'); await dragged('..'); await dragged('none');
    await c.call('zipPack', { id: 1, sources: ['a.txt', 'd'].map((n) => path.join(c.left, n)), archive: path.join(c.left, 'z.zip') }); await c.archive('z.zip'); await dragged('a.txt'); await until('dragged out of the archive', async () => (await drags()).some((x) => x[0] === 'T1')); await dragged('d'); await dragged('a.txt'); await until('asked again', () => c.app.evaluate(() => global.faked.asked.filter((x) => x[0] === 'zipTemp').length === 2));
    await get(async () => { const p = panels[0]; const j = p.dragFromArchive(['a.txt']); dispatchEvent(new MouseEvent('mouseup')); await j; p.list = {}; }); await dragged('a.txt'); await get(() => { panels[0].list = null; });
  });
  assert.deepStrictEqual((await drags()).map((a) => a.length), [2, 1, 1]);
  await c.keys('Backspace'); await until('out', () => get(() => !panels[0].arc)); await r('[d]').dblclick(); await until('in the folder', async () => (await c.path(0)).includes('\\d\\'));
  await loc('#p0 .nav-up').click(); await until('up', async () => (await c.cursor()) === '[d]'); await loc('#p0 .nav-root').click(); await until('the top', () => get(() => /^[A-Z]:\\$/.test(panels[0].dir))); await get(() => { A().goUp(); }); await get(() => { modalCount++; document.querySelector('#p0 .nav-up').click(); modalCount--; }); await loc('#p0 .nav-fav').click(); await c.keys('Escape');
});

test('back, forward and the list of folders', async () => {
  await c.files({ d1: { e: {} }, d2: {} }); await get(async () => { const p = panels[0], d = p.dir; p.hist = []; p.hi = -1; for (const x of ['', 'd1', 'd2', 'd1']) await p.load(P.join(d, x)); }); const at = () => get(() => P.basename(panels[0].dir)), m = loc('.histmenu');
  await c.keys('Alt+ArrowLeft'); await until('back', async () => (await at()) === 'd2'); await c.keys('Alt+ArrowRight'); await until('forward', async () => (await at()) === 'd1'); await c.keys('Alt+ArrowRight', 'Alt+ArrowUp');
  await loc('#p0 .nav-hist').click(); assert.strictEqual(await m.locator('.it').count(), 3); await c.keys('ArrowDown', 'ArrowDown', 'ArrowUp', 'x', 'Enter'); await until('d2', async () => (await at()) === 'd2'); await loc('#p0 .nav-hist').click(); await m.locator('.it').nth(1).hover(); await m.locator('.it').nth(1).click(); await until('gone', async () => !(await m.count())); await loc('#p0 .nav-hist').click(); await c.keys('Escape'); await loc('#p0 .nav-hist').click(); await loc('#p1 .status').click(); assert.strictEqual(await m.count(), 0);
  await get(() => { const p = panels[0]; p.hist = [{ arc: { file: 'a.zip', inner: 'x' } }, { arc: { file: 'a.zip', inner: '' } }, { rem: { name: 'srv', path: '/a' } }]; p.openHistory(); }); assert.deepStrictEqual(await m.locator('.it').allTextContents(), ['srv: /a', 'a.zip', 'a.zip\\x']); await c.keys('Escape'); await get(() => { panels[0].hist = []; panels[0].openHistory(); panels[0].hi = -1; }); assert.strictEqual(await m.count(), 0);
});

test('tabs: with the mouse, of archives and servers, at the next start', async () => {
  await c.files({ d1: {}, 'a.txt': 'a' }); await c.call('zipPack', { id: 1, sources: [path.join(c.left, 'a.txt')], archive: path.join(c.left, 'z.zip') }); await get(() => panels[0].refresh()); const tabs = (i = 0) => loc(`#p${i} .tab`).allTextContents();
  await c.to('[d1]'); await c.keys('Control+ArrowUp'); await until('the folder', async () => (await tabs())[1] === 'd1'); assert.strictEqual((await tabs(1)).length, 1); await loc('#p0 .tab').first().click(); await until('the first', () => get(() => panels[0].ti === 0)); await c.to('z.zip'); await c.keys('Control+ArrowUp'); await until('the archive', async () => (await tabs())[1] === 'z.zip'); await get(() => openInNewTab(A())); assert.strictEqual((await tabs()).length, 4);
  await loc('#p0 .tab').nth(3).click({ button: 'middle' }); await until('closed', async () => (await tabs()).length === 3); await loc('#p0 .tab').first().click({ button: 'right' }); await get(() => { const t = document.querySelector('#p0 .tabs'); t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }); await get(async () => { await A().switchTab(A().ti); await A().closeTab(0); }); assert.strictEqual((await tabs()).length, 2); await c.keys('Control+Tab', 'Control+Shift+Tab');
  await loc('#p0 .tab').nth(1).dblclick(); await until('one', () => get(() => panels[0].tabs.length === 1)); await get(() => A().closeTab()); await c.to('a.txt'); await get(() => openInNewTab(A())); assert.deepStrictEqual(await get(() => [{ rem: { name: 'S', path: '/' } }, { rem: { name: 'S', path: '/a/b' } }, { arc: { file: 'q\\x.zip', inner: 'a/b' } }, { dir: 'C:\\' }].map((n) => A().tabTitle(n))), ['S', 'b', 'b', 'C:\\']);
  // a tab whose folder is gone
  await get(() => { const p = panels[0]; p.tabs[0].nav = { dir: 'Q:\\gone' }; p.switchTab(0); }); await c.told(/Error/); await until('home', () => get(() => panels[0].dir === api.home)); await get((d) => panels[0].load(P.join(d, 'd1')), c.left); fs.rmSync(path.join(c.left, 'd1'), { recursive: true }); await get(() => { store.set('dir1', 'Q:\\x\\y'); });
  await c.saveCoverage(); await c.win.reload(); await c.ready(); await until('both tabs', async () => (await tabs()).length === 2); await until('the nearest folder', () => get((d) => panels[0].dir === d, c.left)); assert.strictEqual(await get(() => panels[1].dir === api.home), true); await get(async () => { while (panels[0].tabs.length > 1) await panels[0].closeTab(); });
});

test('thumbnails: the grid, its keys, the size, servers', async () => {
  const pics = {}; for (let i = 0; i < 30; i++) pics[`p${String(i).padStart(2, '0')}.png`] = PNG; await c.files({ ...pics, d: {} }); await get(() => A().setThumbs(true)); const cur = () => get(() => A().cursor); await until('a picture', () => get(() => !!document.querySelector('#p0 .th-box.real'))); const cols = await get(() => A().thumbCols()); assert.ok(cols > 1);
  await c.keys('Home', 'ArrowDown'); assert.strictEqual(await cur(), cols); await c.keys('ArrowUp', 'ArrowRight', 'Shift+ArrowRight', 'ArrowLeft'); assert.strictEqual(await cur(), 1); await c.keys('PageDown'); assert.ok((await cur()) > cols); await c.keys('PageUp', 'End', 'Space'); assert.ok((await c.text(0)).length);
  await loc('#p0 .thumbzoom').evaluate((z) => { z.value = '200'; z.dispatchEvent(new Event('input')); z.dispatchEvent(new Event('change')); }); assert.strictEqual(await get(() => A().thumbSize()), 200); await c.win.waitForTimeout(250); await loc('#p0 .list').hover(); await c.win.keyboard.down('Control'); await c.win.mouse.wheel(0, -100); await c.win.mouse.wheel(0, 100); await c.win.mouse.wheel(0, 100); await c.win.keyboard.up('Control'); await c.win.mouse.wheel(0, 50); assert.strictEqual(await get(() => A().thumbSize()), 184); await loc('#p0 .thumbzoom').dblclick(); assert.strictEqual(await get(() => A().thumbSize()), 112); await get(() => { A().setThumbSize(384); A().thumbs = false; }); await c.win.waitForTimeout(250); await get(() => { A().thumbs = true; A().setThumbSize(112); A().setSort('name', true); A().setSort('name', true); A().toggleSel(0, true); A().toggleSel(0, false); });
  await get(() => { const p = A(); p.view = []; p.renderThumbs(); p.page(); p.rebuild(); thumbLoad(p, { dataset: { i: 999 } }); thumbQueue.push({ cell: document.createElement('i') }); thumbPump(); });
  await c.fake({ nasList: { items: [{ name: 'r.png', isDir: false, size: 5, mtime: 1 }, { name: 's.png', isDir: false, size: 5, mtime: 1 }] }, thumbRemote: ['data:image/png;base64,' + PNG.toString('base64'), { throws: 'x' }], thumb: { throws: 'x' } }, async () => { await get(() => A().loadRem({ id: 'T', name: 't', type: 'ftp' }, '/a')); await until('the picture of the server', () => get(() => document.querySelectorAll('#p0 .th-box.real').length === 1)); await get(async (d) => { thumbCache.clear(); await panels[0].load(d); }, c.left); await c.win.waitForTimeout(100); await get(() => { A().render(); }); });
  await c.call('zipPack', { id: 1, sources: [path.join(c.left, 'p00.png')], archive: path.join(c.left, 'z.zip') }); await c.archive('z.zip'); await c.keys('Backspace'); await until('out', () => get(() => !A().arc)); await get(() => { A().loadList([{ srv: { conn: { id: 'T' }, path: '/x.png' }, label: 'x.png', name: 'x.png', dir: '' }]); }); await c.keys('Backspace'); await until('no list', () => get(() => !A().list)); await get(() => { A().setThumbs(false); });
});

test('duplicates in the panel: groups, the marks', async () => {
  await c.files({ 'a.txt': 'a' }); const f = (d, name, group, mtime) => ({ dir: 'X:\\' + d, name, size: 3, mtime, group }); await get((l) => { A().loadList(l); }, [f('1', 'b', 2, 5), f('2', 'b', 2, 9), f('1', 'a', 1, 5), f('2', 'a', 1, 5), f('3', 'a', 1, 7), f('9', 'a', 3, 1), f('8', 'a', 3, 1)]);
  const sel = () => get(() => [...A().sel].sort()); await loc('#p0 [data-mark=newer]').click(); assert.strictEqual((await sel()).length, 4); await loc('#p0 .dupbar button').nth(1).click(); assert.strictEqual((await sel()).length, 4); await get(() => { document.querySelector('#p0 .dupbar').click(); A().selectWhere(() => true, false); A().setCursor(1); }); assert.match(await c.text(0), /X:\\/); await get(async () => { await A().refresh(); const l = A().list; A().list = null; A().markDuplicates('newer'); A().list = l; A().goRoot(); });
  await until('the folder', () => get(() => !A().list)); await get(() => { A().loadList([]); }); await get(() => { A().listFrom = null; A().realDir(); A().snap(); A().goUp(); }); await until('home', () => get(() => !A().list && A().dir === api.home));
});

test('Space: the size of a folder, the selection', async () => {
  await c.files({ d: { 'a.txt': '12345' }, e: {}, 'b.txt': 'b' }); await c.to('[d]'); await c.keys('Space'); await until('the size', () => get(() => A().rowEl(A().cursor).children[2].textContent === '5')); await c.keys('Space', 'Space', 'Home', 'Space'); await get(() => { A().toggleSel(0); });
  await c.fake({ ftSpace: { error: 'x' } }, async () => { await c.to('[e]'); await c.keys('Space'); await until('given up', () => get(() => /DIR/.test(A().rowEl(A().cursor).children[2].textContent))); }); await c.keys('Escape', 'Shift+ArrowDown', 'Shift+ArrowUp', 'PageDown', 'PageUp');
});

test('the drive list (Alt+F1, Alt+F2)', async () => {
  await c.files({}); const it = (s) => loc('.drivemenu .it' + s), txt = async () => (await it('').allTextContents()).join('|'), open = async (k = 'Alt+F1') => { await c.keys(k); await it('').first().waitFor(); }, gone = () => until('closed', async () => !(await loc('.drivemenu').count()));
  await open(); await c.win.waitForTimeout(100); assert.match(await txt(), /Computer.*My Documents.*Network/); await c.keys('ArrowDown', 'ArrowUp', 'q', '+'); assert.match(await txt(), /Desktop/); await c.keys('ArrowLeft', '\\'); assert.match(await txt(), /Synology NAS/); await c.keys('Backspace', 'End', 'Escape'); await gone();
  await open('Alt+F2'); await c.keys('c'); await gone().catch(() => c.keys('Enter')); await until('the disk', () => get(() => /^C:/.test(panels[1].dir))); await open('Alt+F2'); await loc('#p0 .status').click(); await gone(); await open(); await c.keys('*'); await gone(); await until('documents', () => get(() => /documents/i.test(panels[0].dir)));
  // more disks, favourites, servers
  const D = (label, o = {}) => ({ label, path: label.toUpperCase() + ':\\', ...o }); await get(() => { liveConns.set('L', { id: 'L', name: 'live', type: 'ftp', who: 'me' }); liveConns.set('M', { id: 'M', name: 'live2', type: 'odd' }); nasSave([{ id: 'L', type: 'ftp', name: 'live' }, { id: 'S', type: 'ssh', url: 'host', user: 'u' }, { id: 'N', type: 'odd', name: 'n', url: 'https://x' }]); favSave([{ label: 'F', name: 'fav', path: 'C:\\' }]); });
  await c.fake({ drives: [[D('c', { vol: 'Sys' }), D('x', { vol: 'V', net: '\\\\s\\x' }), D('y', { off: true, net: '\\\\s\\y' }), D('z', { off: true })]], nasList: { items: [] } }, async () => {
    await open(); await until('the new disks', async () => /not connected/.test(await txt())); assert.match(await txt(), /V {3}\\\\s\\x.*\\\\s\\y {3}\(not connected\).*z\(not ready\)/s); await c.keys('ArrowRight'); await it('', { hasText: 'x' }).nth(1).hover(); await c.keys('\\', 'ArrowDown'); assert.match(await txt(), /live {3}me {3}\(connected\)/); await it('').filter({ hasText: 'live ' }).first().click(); await gone(); await until('the server', () => get(() => !!panels[0].rem));
    await open(); await c.keys('\\'); await c.closes(await c.opens(() => it('').filter({ hasText: 'u' }).last().dispatchEvent('mousedown')), 'Escape'); await until('no window', () => get(() => modalCount === 0));
    await open(); await c.keys('+'); await it('').filter({ hasText: 'fav' }).dispatchEvent('mousedown'); await gone(); await until('the favourite', () => get(() => panels[0].dir === 'C:\\')); await get(() => { liveConns.clear(); nasSave([]); favSave([]); });
    await open(); await c.keys('\\', 'ArrowDown'); await c.closes(await c.opens('Enter'), 'Escape'); await until('no window', () => get(() => modalCount === 0));
    await get(() => { modalCount++; openDrivePicker(panels[0]); modalCount--; }); assert.strictEqual(await loc('.drivemenu').count(), 0);
  });
  await get(async (d) => { drives = await api.drives(); await panels[1].load(P.dirname(d)); await panels[0].load(d); }, c.left); await get(() => switchDrive(panels[1], driveFor(panels[0].dir))); assert.strictEqual(await get(() => panels[1].dir), c.left);
});

test('a disk is chosen by its letter with a Russian layout, too', async () => {
  await c.files({});
  const D = (label) => ({ label, path: label.toUpperCase() + ':\\' }), row = loc('.drivemenu .it');
  // what the keyboard sends with the Russian layout: the letter of that layout and the place of the key
  const press = (key, code) => get(([key, code]) => { document.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true })); }, [key, code]);
  await c.fake({ drives: [[D('c'), D('d'), D('z')]] }, async () => {
    await get(() => { window.chosenDisks = []; window.realSwitch = switchDrive; switchDrive = (p, d) => { chosenDisks.push(panels.indexOf(p) + d.label); }; });
    try {
      for (const [open, key, code] of [['Alt+F1', '\u0441', 'KeyC'], ['Alt+F2', '\u0432', 'KeyD'], ['Alt+F1', '\u042f', 'KeyZ'], ['Alt+F2', 'd', 'KeyD'], ['Alt+F1', 'z', 'KeyY']]) { // the last one: a German keyboard, the typed letter counts
        await c.keys(open); await until('the disks', async () => (await row.allTextContents()).some((x) => /^z/.test(x.trim())));
        if (code === 'KeyY') { await press('y', 'KeyZ'); assert.strictEqual(await loc('.drivemenu').count(), 1); } // no disk Y: not the disk Z
        await press(key, code); await until('closed', async () => !(await loc('.drivemenu').count()));
      }
      assert.deepStrictEqual(await get(() => chosenDisks), ['0c', '1d', '0z', '1d', '0z']);
    } finally { await c.keys('Escape'); await get(() => { switchDrive = realSwitch; }); }
  });
  await get(async () => { drives = await api.drives(); });
});

test('every menu entry, toolbar button and function key does its work', async () => {
  await c.files({ 'a.txt': 'a' });
  const names = await get(() => {
    const own = new Set(['closeMenu', 'openMenu', 'themeMode']), all = [...MENUS.flatMap((m) => m[1].filter((x) => x.f).map((x) => x.f)), ...FKEYS.map((x) => x[1]), ...TB_ITEMS.filter((x) => x !== '-').map((x) => x[3])], found = new Set();
    for (const f of all) for (const m of String(f).matchAll(/(?<![.\w])([a-z]\w+)\(/g)) if (!own.has(m[1]) && typeof window[m[1]] === 'function') found.add(m[1]);
    window.calls = []; window.real = {}; for (const n of found) { real[n] = window[n]; window[n] = () => { calls.push(n); }; } return [...found];
  });
  assert.ok(names.length > 45, String(names.length)); assert.ok(names.includes('openViewer') && names.includes('qvToggle'));
  await c.fake({ quit: null, themeSet: null }, async () => {
    const tops = await loc('#menubar .mi').count(); for (let i = 0; i < tops; i++) { await get((k) => { openMenu(k); }, i); const n = await loc('.dropdown .it').count(); for (let j = 0; j < n; j++) await get(async ([k, x]) => { if (menuOpen !== k) openMenu(k); const e = document.querySelectorAll('.dropdown .it')[x]; e.click(); closeMenu(); await new Promise((r) => setTimeout(r, 5)); }, [i, j]); }
    for (const s of ['#fkeys button', '#toolbar .tb-btn']) { const n = await loc(s).count(); for (let j = 0; j < n; j++) await get(async ([q, x]) => { const b = document.querySelectorAll(q)[x]; b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); b.click(); await new Promise((r) => setTimeout(r, 5)); }, [s, j]); } });
  const called = await get(() => { for (const n of Object.keys(real)) window[n] = real[n]; return [...new Set(calls)]; }); assert.deepStrictEqual(names.filter((n) => !called.includes(n)), [], 'called by nothing');
  await get(async (d) => { while (A().tabs.length > 1) await A().closeTab(); A().setThumbs(false); store.set('onePanel', false); applyLayout(); applyToolbarVisibility(true); setThemeMode('off'); await panels[1].load(P.dirname(d)); await panels[0].load(d); panels[0].focus(); }, c.left);
  // the menu itself: open, another one under the mouse, closed by a click or Escape
  await loc('#menubar .mi').first().click(); await loc('#menubar .mi').nth(1).hover(); assert.strictEqual(await get(() => menuOpen), 1); await c.keys('x', 'Escape'); assert.strictEqual(await get(() => menuOpen), -1); await loc('#menubar .mi').first().click(); await loc('#menubar .mi').first().click(); assert.strictEqual(await get(() => menuOpen), -1); await loc('#menubar .mi').first().click(); await loc('#p1 .status').click(); assert.strictEqual(await get(() => menuOpen), -1); await get(() => { toggleToolbar(); openMenu(MENUS.findIndex((m) => m[0] === 'Configuration')); }); assert.match(await loc('.dropdown').textContent(), / {4}Show toolbar/); await get(() => { closeMenu(); toggleToolbar(); store.set('darkMode', 'system'); openMenu(5); closeMenu(); store.set('darkMode', 'on'); openMenu(5); closeMenu(); setThemeMode('off'); });
  await get(() => { const old = MENUS[6][1]; MENUS[6][1] = () => { window.direct = 1; }; const bar = document.querySelector('#menubar'); openMenu(6); bar.innerHTML = ''; buildMenu(); bar.children[6].click(); bar.children[0].click(); bar.children[6].dispatchEvent(new MouseEvent('mouseenter')); MENUS[6][1] = old; bar.innerHTML = ''; buildMenu(); }); assert.strictEqual(await get(() => direct), 1);
});

test('the Mark menu, names to the clipboard, the command line', async () => {
  await c.files({ 'a.txt': 'a', 'b.TXT': 'b', 'my file.x': '', d: {} }); const sel = () => get(() => [...A().sel].sort()); const run = (x) => get((k) => { new Function(k)(); }, x);
  for (const [how, text, want] of [['Escape', '*.txt', []], ['Enter', ' ', []], ['Enter', '*.txt; ?y*', ['a.txt', 'b.TXT', 'my file.x']], ['Enter', '*.*', ['a.txt', 'b.TXT', 'my file.x']]]) { const w = await c.opens(() => run('selectGroup(true)')); await w.locator('.dlg-input').fill(text); await c.closes(w, how); await same(sel, want, 'the selection'); } await c.closes(await c.opens(() => run('selectGroup(false)')), 'Enter'); await same(sel, [], 'nothing');
  await get(() => { A().setCursor(0); selectSameExt(); A().setCursor(1); selectSameExt(); }); await c.to('a.txt'); await get(() => selectSameExt()); await same(sel, ['a.txt', 'b.TXT'], '.txt');
  await get(() => { window.clip = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { clip.push(t); return Promise.reject(new Error('no')); } } }); copyNames(false); copyNames(true); }); assert.deepStrictEqual(await get(() => clip), ['a.txt\nb.TXT', ['a.txt', 'b.TXT'].map((n) => path.join(c.left, n)).join('\n')]);
  await get(() => { A().selectWhere(() => true, false); cmdEl.value = ''; A().setCursor(0); cmdInsert(false); }); await c.to('my file.x'); await get(() => { cmdInsert(false); cmdInsert(true); }); assert.strictEqual(await get(() => cmdEl.value), `"my file.x" "${path.join(c.left, 'my file.x')}" `); await c.keys('Home', 'End', 'ArrowLeft', 'Escape'); assert.strictEqual(await get(() => cmdEl.value), '');
  const cd = async (x) => { await get(() => cmdEl.focus()); await c.win.keyboard.type(x); await c.keys('Enter'); }, at = (d) => until('the folder ' + d, () => get((y) => A().dir === y, d));
  await cd('cd d'); await at(path.join(c.left, 'd')); await cd('cd ..'); await at(c.left); await cd('cd /d "d"'); await at(path.join(c.left, 'd')); await cd('cd'); await at(await get(() => api.home)); await cd('cd ~\\Documents\\..'); await at(await get(() => api.home)); await cd('cd C:'); await at('C:\\'); await get((d) => commandCd(P.join(d, 'a.txt')), c.left); await at(c.left); assert.strictEqual(await c.cursor(), 'a.txt'); await cd('cd nowhere'); await c.told(/was not found/); await get(() => cmdEl.focus()); await c.keys('Escape');
  await c.fake({ run: ['', 'cannot start'] }, async () => { await cd('dir'); await cd('bad'); await c.told(/cannot start/); }); await get(() => { cmdEl.value = ''; runCommand(); });
  await get(() => { document.activeElement.blur(); }); await c.keys('F11', 'Control+F12', 'Control+y', 'Shift'); await c.keys('w'); assert.strictEqual(await get(() => cmdEl.value), 'w'); await c.keys('Escape', 'Alt+Enter'); await c.closes(await c.sees(/Attributes/), 'Escape'); // (not the small window "Reading ..." before it, which has the same title)
});

test('the border between the panels, one panel, PuTTY', async () => {
  await c.files({ 'a.txt': 'a' }); await until('the border moves', async () => { await drag('#splitter', 150); if (await get(() => store.get('split') > 0.55)) return true; throw new Error('what is there: ' + await get(() => { const r = document.querySelector('#splitter').getBoundingClientRect(), e = document.elementFromPoint(r.x + 2, r.y + r.height / 2); return JSON.stringify([e && e.outerHTML.slice(0, 200), store.get('split'), innerWidth, modalCount]); })); }); await drag('#splitter', 3000); assert.ok(await get(() => panels[1].el.getBoundingClientRect().width >= 179)); await loc('#splitter').click({ button: 'right' }); await loc('#splitter').dblclick(); assert.strictEqual(await get(() => store.get('split')), 0.5); await get(() => { dispatchEvent(new Event('resize')); store.set('split', 'x'); applyLayout(); store.set('split', 0.5); });
  await c.keys('Control+q'); await until('quick view', () => get(() => qvIdx !== null)); await get(() => { A().focus(); panels[qvIdx].focus(); panels[qvIdx].updateHeader(); toggleOnePanel(); }); assert.strictEqual(await get(() => qvIdx), null); await c.keys('Tab'); await loc('#p1 .otherpanel').click(); await until('the left one', async () => (await c.active()) === 0); await get(() => toggleOnePanel());
  await get(() => { const m = document.querySelector('#p0 .sshmode'); m.hidden = false; m.value = 'files'; m.dispatchEvent(new Event('change')); A().renderTabs(); });
  const go = () => get(() => { openInPutty(); }); await c.fake({ puttyFind: ['', 'putty.exe'], puttyOpen: [{ error: 'no putty' }, {}], nasList: { items: [] } }, async () => { await go(); await c.told(/was not found/); await go(); await c.told(/Connect to an SSH server first/); await get(async () => { await panels[1].loadRem({ id: 'P', name: 'p', type: 'sftp' }, '/'); panels[0].focus(); }); await go(); await c.told(/not saved/); await get(() => nasSave([{ id: 'P', type: 'ssh', url: 'ssh://h', port: 22 }])); await go(); await c.told(/no putty/); await get(() => openInPutty()); }); await get((d) => { nasSave([]); return panels[1].load(d); }, c.left);
});

test('questions and progress inside the program window', async () => {
  await c.files({}); await get(() => store.set('dlgWindows', false)); const d = (s) => loc('#modal-root .dlg ' + s), answer = () => get(() => window.ans);
  const ask = () => get(() => { window.ans = null; dialog({ title: 'T', text: 'x', note: '1 < 2', input: 'abc', inputType: 'password', buttons: [{ label: 'A', value: 'a', key: 'F2' }, { label: 'B', value: 'b' }, { label: 'C', value: 'c' }] }).then((r) => { ans = r; }); });
  await ask(); assert.strictEqual(await d('.dlg-input').getAttribute('type'), 'password'); await c.keys('Tab', 'Tab', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'Shift+Tab', 'x', 'Enter'); await until('answered', async () => !!(await answer())); assert.strictEqual((await answer()).value, 'a'); await ask(); await c.keys('F2'); await ask(); await c.keys('Escape'); assert.strictEqual((await answer()).value, 'c');
  await get(() => { window.log = []; window.pg = progressDialog('Copying things', () => log.push('cancel'), () => log.push('bg'), (p) => log.push('pause ' + p)); pg.update({ done: 0, total: 0 }); }); await d('.pg-cancel').waitFor(); const up = (p) => get((x) => pg.update(x), p);
  await c.win.waitForTimeout(550); await up({ done: 3e6, total: 9e9, fdone: 5, ftotal: 10, from: 'F', to: 'T', n: 1, nt: 3, pausable: true }); assert.match(await d('').first().evaluate((x) => x.closest('.dlg').textContent), /kbytes\/s.*From: F.*To: T.*50 %.*0 %.*1 \/ 3.*8\.4 G.*(h|min)/s); await c.win.waitForTimeout(550); await up({ done: 8.9e9, total: 9e9, current: 'cur' }); assert.match(await d('.pg-speed').textContent(), /M\/s|G\/s/); await get(() => { const n = Date.now; Date.now = () => n() + 1000; pg.update({ done: 8.95e9, total: 9e9 }); Date.now = () => n() + 1510; pg.update({ done: 5e10, total: 6e10 }); Date.now = n; });
  await d('.pg-pause').click(); await up({ done: 1, total: 2, pausable: true }); assert.match(await d('.pg-head').textContent(), /paused/); await d('.pg-pause').click(); await d('.pg-bg').click(); await c.keys('x', 'Escape'); assert.deepStrictEqual(await get(() => { pg.close(); return log; }), ['pause true', 'pause false', 'bg', 'cancel']); await get(async () => { const p = progressDialog('x', () => 0); p.close(); const q = progressDialog('x', () => 0); await new Promise((r) => setTimeout(r, 300)); q.close(); store.set('dlgWindows', true); });
});
