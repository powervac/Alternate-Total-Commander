'use strict';
// The rarely used corners of the window: answers that come late, things without a name, servers and archives inside each other, the languages, all keys, dialog windows.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => {
  const open = await get(() => ({ n: modalCount, w: dlgStack.map((x) => x.win.document.body.innerText.slice(0, 80)), page: document.querySelector('#modal-root').innerText.slice(0, 80) })); assert.deepStrictEqual(open, { n: 0, w: [], page: '' }, 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page');
});
const get = (f, x) => c.win.evaluate(f, x);
const loc = (s, o) => c.win.locator(s, o);
/** functions of the page are replaced while fn runs; -> the names of those that were called */
const swap = async (names, fn) => { // { name: 'code of the function' }
  await get((l) => { window.asked = []; window.old = {}; for (const [n, code] of Object.entries(l)) { old[n] = window[n]; const f = new Function('return ' + code)(); window[n] = (...a) => { asked.push(n); return f(...a); }; } }, names);
  try { await fn(); } finally { await get(() => { for (const [n, f] of Object.entries(old)) window[n] = f; }); }
  return get(() => asked);
};

test('Enter: what the built-in windows take over, on servers, in archives and in lists', async () => {
  await c.files({ 'a.txt': 'a' }); const on = (o, name, isDir) => get(async ([x, n, d]) => { const p = panels[0], back = [p.arc, p.rem, p.list, p.view, p.cursor, p.dir]; Object.assign(p, { arc: null, rem: null, list: null }, x); p.view = [{ name: n, isDir: !!d, size: 1, mtime: 1, ...(x.item || {}) }]; p.cursor = 0; try { await p.enter(); } finally { [p.arc, p.rem, p.list, p.view, p.cursor, p.dir] = back; delete p.item; } }, [o, name, isDir]);
  const rem = { rem: { id: 'i', name: 'n', type: 'ftp', path: '/d' } }, arc = { arc: { file: 'z.zip', inner: 'in' } }, list = (entry, inner = 'x') => ({ list: { label: '' }, item: { arc: { file: 'C:\\z.zip', inner }, entry } });
  const all = (more = {}) => ({ playerStart: '() => 0', openViewer: '() => 0', pluginOpen: "async (n, f) => { if (!/xyz$/.test(n)) return false; window.temp = await f(); return true; }", arcadeOpen: '() => false', msxOpen: '() => true', ...more });
  await c.fake({ nasTemp: { file: 'T' }, zipTemp: { file: 'T.zip' }, zipList: { items: [] } }, async () => {
    const asked = await swap(all(), async () => { for (const o of [rem, arc]) for (const n of ['a.mp3', 'a.xyz', 'a.docx', 'a.png']) await on(o, n); for (const n of ['a.xyz', 'a.docx', 'a.zip']) await on(list(n), n); await on(list('b.lzh', ''), 'b.lzh'); await on({}, 'a.docx'); await on({}, 'a.lzh'); });
    assert.deepStrictEqual(asked.filter((x) => x === 'playerStart').length, 2); assert.strictEqual(asked.filter((x) => x === 'openViewer').length, 6); assert.strictEqual((await get(() => temp)).file, 'T.zip');
    await swap(all({ arcadeOpen: '() => true' }), async () => { await on(list('b.zip'), 'b.zip'); await on({}, 'b.zip'); }); await on(arc, 'sub', true); await get(() => { const p = panels[0]; const v = p.view; p.view = []; p.enter(); p.view = v; });
    // up out of folders in archives, also of an archive at the top of a server
    assert.strictEqual(await get(async () => { const p = panels[0]; p.arc = { file: 'z.zip', inner: 'a/b' }; await p.goUp(); const r = p.arc.inner; p.arc = null; return r; }), 'a');
    await c.fake({ nasList: { items: [] } }, async () => { assert.strictEqual(await get(async () => { const p = panels[0]; await p.loadArc('q.zip', 'a', { remote: { id: 'i', name: 'n', type: 'ftp', path: '/x.zip' } }); const shown = p.dir; p.arc.inner = ''; await p.goUp(); return shown + ' ' + p.rem.path; }), 'n:/x.zip/a /'); await get(async () => { await panels[0].loadRem({ id: 'u', name: 'u' }, '/'); }); assert.strictEqual(await get(() => panels[0].rem.type + remTitle('odd')), 'nasNAS'); }); });
  await get((d) => panels[0].load(d), c.left);
});

test('a server that answers slowly', async () => {
  await c.files({}); await c.app.evaluate(({ ipcMain }) => { global.was = ipcMain._invokeHandlers.get('nas:list'); ipcMain._invokeHandlers.set('nas:list', () => new Promise((r) => { global.answer = () => r({ items: [] }); })); });
  await get(() => { window.job = panels[0].loadRem({ id: 'x', type: 'ftp' }, '/'); }); const box = loc('body > div', { hasText: 'Connecting and loading' }); await until('it says so', () => box.last().isVisible()); await get(() => { [...document.body.children].pop().dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true })); });
  await c.app.evaluate(({ ipcMain }) => { global.answer(); ipcMain._invokeHandlers.set('nas:list', global.was); }); await get(() => job); assert.strictEqual(await box.count(), 0); await get(() => { const off = remBusyOn({}); off(); off(); }); assert.strictEqual(await get(() => modalCount), 0); await get((d) => panels[0].load(d), c.left);
});

test('panels: what is missing has a default', async () => {
  await c.files({ 'a.txt': 'a', d: {} }); await loc('#p0 .drive').click(); await loc('.drivemenu').waitFor(); await c.keys('Escape');
  await get(async () => {
    const p = panels[0], d = p.dir; dialog({ title: 'x', buttons: [{ label: 'a', value: 1 }] });
    p.consoleOn = true; p.targets(); p.$mode; p.consoleOn = false; p.posMap = undefined; p.hist = [{ dir: d }, { dir: d }]; p.hi = 1; await p.back(-1); p.cursor = 0; await p.back(1);
    p.thumbs = true; p.thumbLoaded = undefined; p.setThumbSize(120); p.thumbs = false; clearTimeout(p.thumbTimer); store.set('thumbSize0', 112);
    p.loadList([{ dir: 'X:\\', name: 'a', group: 1 }, { dir: 'X:\\', name: 'a', group: 2 }]); await p.load(d);
    const l = panels[1]; l.lastDirOnDrive.clear(); const g = l.load; l.load = async (x) => { window.went = x; }; switchDrive(l, { path: 'Z:\\' }); l.lastDirOnDrive.set('Y:\\', 'Y:\\deep'); switchDrive(l, { path: 'Y:\\' }); l.load = g; p.focus();
    const old = p.load; p.dir = '/unix'; p.load = async (x) => { window.root = x; }; p.goRoot(); p.dir = '\\\\srv\\share\\x'; p.goRoot(); p.load = old; p.dir = d;
  }); assert.deepStrictEqual(await get(() => [went, root]), ['Y:\\deep', '\\\\srv\\share\\']); await c.closes(await c.sees(/x/), 'Enter');
  // the folder is left while its size is counted
  await c.fake({ ftSpace: { bytes: 1 } }, async () => { await c.to('[d]'); await get(async () => { const p = panels[0], j = p.spaceSelect(), d = p.dir; p.dir = 'elsewhere'; await j; p.dir = d; }); });
  await get(() => { const l = panels[0].$list; panels[0].thumbs = true; l.dispatchEvent(new WheelEvent('wheel', { metaKey: true, deltaY: 1, bubbles: true, cancelable: true })); panels[0].thumbs = false; store.set('thumbSize0', 112); }); await get(() => { MENUS[1][1].find((x) => x.l === 'Invert Selection').f(); MENUS[1][1].find((x) => x.l === 'Invert Selection').f(); store.set('hotkeys', {}); }); assert.strictEqual(await get(() => panels[0].sel.size), 1);
  await get(async () => { panels[0].setCursor(2); await openInNewTab(panels[0]); await panels[0].closeTab(); cmdEl.value = 'x'; cmdInsert(false); cmdEl.value = ''; MENUS[3][1].find((x) => x.dis).f(); }); await c.told(/Not implemented/); assert.deepStrictEqual(await get(() => [showErrors([]), 1]), [0, 1]); await get(() => { showErrors(Array(9).fill('e')); }); await c.told(/and 1 more/); await get(() => { store.set('openInternal', false); }); assert.strictEqual(await get(() => opensInViewer('a.png')), false); await get(() => store.set('openInternal', true));
  // progress: hours to go, nothing known
  await get(() => { store.set('dlgWindows', false); const n = Date.now; let t = n(); Date.now = () => t; window.pg = progressDialog('Copying x', () => 0); window.on = (ms, p) => { t += ms; pg.update(p); }; window.off = () => { Date.now = n; pg.close(); store.set('dlgWindows', true); }; }); await loc('.pg-cancel').waitFor(); await get(() => { on(1000, { done: 0, total: 0 }); on(1000, { done: 1000, total: 9e7 }); on(1000, { done: 2000, total: 8e6 }); }); assert.match(await loc('.pg-size').textContent(), /h \d+ min left/);
  // 7za tells whole percents only, the same one many times: the speed and the time left stay calm
  await get(() => { pg.close(); window.pg = progressDialog('Copying y', () => 0); }); await loc('.pg-cancel').waitFor();
  const seen = await get(() => { const MB = 1048576, r = []; for (let i = 1; i <= 12; i++) { on(600, { done: Math.floor(i / 4) * 4 * MB, total: 400 * MB, steps: true }); r.push(document.querySelector('.pg-speed').textContent); } return r; });
  assert.deepStrictEqual(seen, [...Array(3).fill(''), ...Array(9).fill('1.7 M/s')]); assert.match(await loc('.pg-size').textContent(), /3 min 53 s left/);
  await get(() => on(112600, { done: 12 * 1048576, total: 400 * 1048576, steps: true })); assert.match(await loc('.pg-head').textContent(), /, 2 min 0 s/); await get(() => off());
  // operations without answers for everything
  await get(() => { panels[1].consoleOn = false; }); await c.fake({ rarFind: '' }, async () => { await c.to('a.txt'); await get(() => { store.set('packKind', 'rar'); packSel(); }); const w = await c.sees(/Pack files/); assert.match(await w.locator('.pk-name').inputValue(), /a\.zip$/); await w.locator('.pk-name').fill('noext'); await w.locator('.pk-kind, [name=pk-kind]').first().evaluate((e) => { e.checked = false; }); await c.closes(w, () => w.locator('.ft-ok').click()); await until('packed', async () => (await c.names(0)).includes('noext.zip')); await get(() => store.set('packKind', 'zip')); });
});

test('copying: the questions of the last kind', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b' }); const none = { errors: [], cancelled: false, skipped: 0 }, run = (x) => get((k) => { window.job = Promise.resolve(new Function('return ' + k)()); }, x), done = () => get(() => job.then(() => 1)), answer = async (re, how = 'Enter', t) => { const w = await c.sees(re); if (t !== undefined) await w.locator('.dlg-input').fill(t); await c.closes(w, how); };
  await get(() => { panels[1].list = {}; panels[0].setCursor(1); }); await run("copyMove('move')"); await c.told(/list of search results/); await get(() => { panels[1].list = null; panels[0].consoleOn = true; }); await run("copyMove('copy')"); await run('renameItem(A())'); await done(); await get(() => { panels[0].consoleOn = false; });
  const asked = await c.fake({ runOp: none, conflicts: [[]], nasList: { items: [] }, nasUpload: [{ errors: [], cancelled: false }, { cancelled: false }], nasDownload: { errors: [], cancelled: false }, nasDelete: {}, zipExtract: {}, zipList: [{ error: 'x' }, { items: [] }], zipModify: none, del: { errors: [] }, mkTemp: c.left }, async () => {
    await get((d) => panels[1].load(d), c.right); await get(() => panels[0].focus()); await run("copyMove('copy')"); await answer(/Copy/, 'Enter', '*.*'); await done();
    // into the folder of the console of a server
    await get(async () => { const o = panels[1]; await o.loadRem({ id: 'S', name: 's', type: 'sftp' }, '/r'); o.consoleOn = true; window.notes = []; window.oldCwd = sshCwd; window.oldNote = sshNote; sshCwd = () => '/cwd'; sshNote = (...a) => notes.push(a); panels[0].focus(); panels[0].setCursor(1); }); await run("copyMove('copy')"); await answer(/cwd/); await done(); assert.match((await get(() => notes))[0][1], /uploaded to \/cwd/); await get(() => { panels[1].consoleOn = false; sshCwd = oldCwd; sshNote = oldNote; }); await run("copyMove('copy')").catch(() => 0); await answer(/Copy "a/); await get(() => job.catch(() => 0));
    // server to server, an answer without a list of errors
    await get(async () => { await panels[0].loadRem({ id: 'T', name: 't', type: 'ftp' }, '/'); const p = panels[0]; p.items = p.view = [{ name: 'f', size: 1, mtime: 1 }, { name: 'g', size: 1, mtime: 1 }]; p.rebuild(); p.selectWhere(() => true, true); p.focus(); }); await run("copyMove('copy')"); await answer(/temporary folder/); await done(); await get(() => { const p = panels[0]; p.items = p.view = [{ name: 'f', size: 1, mtime: 1 }, { name: 'g', size: 1, mtime: 1 }]; p.selectWhere(() => true, true); }); await run('deleteSel()'); await answer(/2 selected item/, 'Escape'); await done();
    // lists: an item of a server at the top folder, everything moved into the folder itself
    await get((d) => { panels[1].load(d); }, c.right); await get(() => { panels[0].loadList([{ srv: { conn: { id: 'T' }, path: '/f' }, label: 'f', name: 'f', dir: '' }]); panels[0].setCursor(1); }); await run("copyMove('copy')"); await answer(/1 file/); await done();
    await get((d) => { panels[0].loadList([{ dir: d, name: 'a.txt' }, { dir: 'z.zip', name: 'q', arc: { file: 'z.zip', inner: '' } }]); panels[0].selectWhere(() => true, true); }, c.left); await run("copyMove('move')"); await answer(/2 file/, 'Enter', '*.*'); await done();
    // several files into an archive whose list cannot be read
    await get(async (d) => { await panels[0].load(d); panels[0].selectWhere(() => true, true); panels[1].arc = { file: 'z.zip', inner: '' }; panels[1].dir = 'z.zip'; }, c.left); await run("copyMove('copy')"); await answer(/2 file\(s\)\/dir\(s\) to archive/); await done(); await get(() => { panels[1].arc = null; });
  }); assert.strictEqual(asked.find((x) => x[0] === 'nasDownload' && x[1].base === '/' && x[1].items[0].dir)[1].items[0].dir, '/');
  await get(async ([l, r]) => { await panels[1].load(r); await panels[0].load(l); panels[0].focus(); panels[0].selectWhere(() => true, true); }, [c.left, c.right]); await c.fake({ del: { errors: [] } }, async () => { await run('deleteSel()'); await answer(/2 selected item/); await done(); });
  await c.fake({ zipInspect: { conflictCount: 0, encrypted: false, conflicts: [] }, zipUnpack: none, stat: { exists: false } }, async () => { await get(() => { panels[0].items = panels[0].view = [{ name: 'z.zip', size: 1 }]; panels[0].sel.clear(); panels[0].cursor = 0; }); await run('unpackSel()'); await answer(/Unpack/, 'Enter', '*.*'); await done(); });
  await c.fake({ zipTemp: { file: 'T' } }, () => swap({ arcadeOpen: '() => true', msxOpen: '() => true' }, async () => { await get(async () => { const p = panels[0]; p.arc = { file: 'z.zip', inner: '' }; await openInnerArchive(p, { name: 'i.zip' }); await openInnerArchive(p, { name: 'i.lzh' }); p.arc = null; await p.refresh(); }); }));
});

test('PuTTY and the drive list: nothing saved, a server that is gone, several disks with one letter', async () => {
  await c.files({}); await c.fake({ puttyFind: 'p', puttyOpen: {}, nasList: { items: [] }, drives: [[{ label: 'x', path: 'X:\\' }, { label: 'xa', path: 'XA' }]], places: [[]] }, async () => {
    await get(async () => { await panels[0].loadRem({ id: 'P', name: 'p', type: 'sftp' }, '/'); panels[0].focus(); nasSave([{ id: 'P', type: 'ssh' }, { id: 'Q', type: 'ssh', name: 'gone', auto: true }, { id: 'R' }]); await openInPutty(); autoState.set('Q', { error: 'no answer' }); drives = []; places = []; });
    await get(() => openDrivePicker(panels[0])); await until('the disks', async () => (await loc('.drivemenu .it').allTextContents()).some((x) => /^xa/.test(x.trim()))); await c.keys('x'); assert.match(await loc('.drivemenu .it.on').textContent(), /xa|x/); await c.keys('x', 'x', '\\'); assert.match((await loc('.drivemenu .it').allTextContents()).join(), /no answer.*gone/); await c.keys('ArrowUp', 'ArrowUp', 'ArrowRight', 'Backspace', 'ArrowRight', 'Escape'); });
  await get(async (d) => { autoState.delete('Q'); nasSave([]); drives = await api.drives(); places = await api.places(); await panels[0].load(d); }, c.left);
});

test('all keys of the list of commands do their work', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b' }); const called = await get(async () => {
    const own = new Set(['cmdInsert']), names = new Set(); for (const x of HK_COMMANDS) for (const m of String(x[4]).matchAll(/(?<![.\w])([a-z]\w+)\(/g)) if (typeof window[m[1]] === 'function' && !own.has(m[1])) names.add(m[1]);
    const real = {}, calls = []; for (const n of names) { real[n] = window[n]; window[n] = () => { calls.push(n); }; } for (const x of HK_COMMANDS) if (x[0] !== 'quit') { const r = x[4](); if (r && r.then) await r; } for (const n of names) window[n] = real[n]; cmdEl.value = ''; return [[...names].filter((n) => !calls.includes(n)), names.size]; });
  assert.deepStrictEqual(called[0], []); assert.ok(called[1] > 25); await c.fake({ quit: null }, () => get(() => { HK_BY_ID.get('quit')[4](); }));
  await get(async (d) => { while (A().tabs.length > 1) await A().closeTab(); for (const p of panels) { p.setThumbs(false); p.setSort('name'); } store.set('hotkeys', {}); hkReset(); await panels[0].load(d); panels[0].focus(); }, c.left);
  // a key is taken away and given back: that is no change any more
  const d = await c.opens(() => get(() => { openHotkeys(); })); const row = d.locator('.hk-row[data-id=copy]'); await row.locator('.hk-del').click(); await row.locator('.hk-add').click(); await d.keyboard.press('F5'); assert.strictEqual(await row.locator('.hk-mod').count(), 0); await c.closes(d, () => d.locator('.hk-close').click()); assert.deepStrictEqual(await get(() => store.get('hotkeys')), {});
});

test('the keys of the emulators', async () => {
  const all = await get(() => Object.fromEntries(Object.entries(PLUGIN_KEYS).map(([id, f]) => [id, ['', 'gba', 'gg', 'sms', 'md', 'a52', 'a26', 'cas', 'uef', 'd64', 'adf', 'st', 'tap', 'trd', 'ssd'].map((e) => f(e).length)])));
  assert.ok(Object.keys(all).length > 14 && Object.values(all).every((l) => l.every((n) => n > 0))); assert.match(await get(() => JSON.stringify(PLUGIN_KEYS.c64('d64'))), /Next disk/); assert.match(await get(() => JSON.stringify(PLUGIN_KEYS.bbc('uef'))), /Next cassette.*Alt\+F9/);
  await get(() => { window.ans = null; store.set('pluginKeysOff2', ['none']); pluginKeys({ id: 'c64', name: 'C64' }, 'x.d64').then((r) => { ans = r; }); }); let w = await c.sees(/Keys/); assert.match(await w.locator('.plg-tip').textContent(), /another disk/); await c.closes(w, () => w.locator('.primary').click()); await until('start', () => get(() => ans === true)); assert.strictEqual(await get(() => pluginKeys({ id: 'nothing' }, '')), true); await get(() => { localStorage.removeItem('pluginKeysOff2'); pluginKeys({ id: 'dos', name: 'D' }, ''); }); w = await c.sees(/Keys/); await c.closes(w, 'Escape');
});

test('a dialog window that the user makes larger; the log of the developers', async () => {
  const w = await c.opens(() => get(() => { msg('', 'text'); })); assert.strictEqual(await w.title(), 'Commander'); await c.win.waitForTimeout(800); const size = () => w.evaluate(() => [innerWidth, document.querySelector('.dlg').style.width]);
  const resize = (dw, user = true) => c.app.evaluate(({ BrowserWindow }, [d, u]) => { const x = BrowserWindow.getAllWindows().find((y) => y.getParentWindow()); if (u) x.webContents.send('win:byUser'); const [a, b] = x.getContentSize(); x.setContentSize(a + d, b + d); }, [dw, user]);
  await resize(1, false); await resize(120, false); await c.win.waitForTimeout(150); assert.strictEqual((await size())[1], '');
  await get(() => { dlgStack[0].win.dispatchEvent(new Event('resize')); }); await resize(60); await until('the dialog follows', async () => /px/.test((await size())[1])); await get(() => { dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })); dispatchEvent(new MouseEvent('mousedown')); }); await c.closes(w, 'Enter');
  await get(() => { store.set('devMode', true); devLog('t', 'x'); dispatchEvent(new ErrorEvent('error', { message: 'm', filename: 'f', lineno: 1 })); const e = new Event('unhandledrejection'); e.reason = new Error('r'); dispatchEvent(e); const g = new Event('unhandledrejection'); g.reason = 'text'; dispatchEvent(g); dispatchEvent(new Event('unhandledrejection')); store.set('devMode', false); });
  // a window that cannot be opened: the dialog stays in the page
  await get(() => { const o = window.open; window.open = () => null; msg('Here', 'x'); window.open = () => { throw new Error('no'); }; msg('Here too', 'x'); window.open = o; }); assert.strictEqual(await loc('#modal-root .dlg').count(), 2); await c.keys('Enter'); await loc('#modal-root .dlg button').first().click(); assert.strictEqual(await get(() => modalCount), 0);
});

test('every language: the choice of the language, the texts', async () => {
  const lang = async (l) => { const n = c.win.waitForEvent('load'); await get((x) => { store.set('lang', x); location.reload(); }, l); await n; await until(l, () => get((x) => LANG === x && !!window.__commander, l)); };
  for (const [l, title] of [['ru', 'Язык'], ['uk', 'Мова'], ['be', 'Мова'], ['pl', 'Język'], ['pt', 'Idioma'], ['es', 'Idioma'], ['de', 'Sprache'], ['it', 'Lingua']]) { await lang(l); const d = await c.opens(() => get(() => { openLanguageDialog(); openLanguageDialog(); })); assert.strictEqual(await d.locator('.dlg-title').textContent(), title); await d.keyboard.press('x'); await c.closes(d, l === 'ru' ? 'Enter' : l === 'uk' ? () => d.locator('.lang-cancel').click() : l === 'be' ? () => d.locator('.lang-ok').click() : 'Escape'); }
  assert.deepStrictEqual(await get(() => [tr('  Copy  '), i18nNode(null), i18nNode(document.createComment('x')), i18nWatch(null)].length), 4);
  const d = await c.opens(() => get(() => { openLanguageDialog(); })); await d.locator('input[value=en]').check(); const n = c.win.waitForEvent('load'); await d.locator('.lang-ok').click().catch(() => 0); await n; await until('English', () => get(() => LANG === 'en' && !!window.__commander)); assert.strictEqual((await c.opens(() => get(() => { openLanguageDialog(); })).then(async (x) => { const t = await x.locator('.dlg-title').textContent(); await c.closes(x, 'Escape'); return t; })), 'Language');
});

test('what the Find window asks for', async () => {
  await c.files({ 'a.txt': 'a' }); const send = (a) => c.app.evaluate(({ BrowserWindow }, x) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('find:action', x); }, a); await send(null); await send({ type: 'help' }); await c.closes(await c.sees(/Help/), 'Escape'); await until('closed', () => get(() => modalCount === 0));
  await get(() => { const f = findFakePanel([{ srv: {}, label: 'l' }, { dir: 'd', name: 'n', arc: {}, size: 1, mtime: 1 }], 1); f.setCursor(0); f.focus(); f.refresh(); f.cur(); needLocalWas = 0; panels[0].rem = null; });
  await c.fake({ nasList: [{ error: 'gone' }, { items: [] }] }, async () => { const r = { srv: { conn: { id: 'F', name: 'f', type: 'ftp' } }, dir: '/', name: 'n' }; await send({ type: 'goto', r, panelIdx: 0 }); await c.told(/gone/); await send({ type: 'goto', r }); await c.told(/not there any more/); }); await get((d) => panels[0].load(d), c.left); await same(() => c.path(0).then((x) => x.endsWith('*.*')), true, 'the folder');
  await c.fake({ findOpen: true }, async () => { const q = await get(() => { const p = panels[0]; p.rem = { id: 'r', name: 'r', type: 'ftp', path: '' }; openSearch(); p.rem = null; p.list = null; }); void q; });
});
