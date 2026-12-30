'use strict';
// The favourites bar, the hotkeys, Help, About and the updates, Configuration, the file index, the autostart programs, the menu of the right mouse button.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const get = (f, x) => c.win.evaluate(f, x);

test('the favourites bar: folders, disks, icons, the menu, the .ini file', async () => {
  await c.files({ docs: {}, 'pic.png': PNG, 'bad.png': 'x', 'none.ini': '[x]\nPath=1' }, {});
  await get(() => { favSave([]); if (!favOn()) favToggle(); });
  const bar = (s) => c.win.locator('#p0 .favbar ' + s);
  const menu = async (at, item) => { await at.click({ button: 'right' }); const it = c.win.locator('.fmenu .fm-item', { hasText: item }); await it.waitFor(); await it.click(); };
  let d = await c.opens(() => bar('.fb-add').click()); await d.locator('.fv-label').fill('L'); await d.locator('.fv-name').fill('Left'); await d.locator('.fv-pick[data-icon=star]').click(); await c.closes(d, 'Enter'); await until('a button', async () => (await bar('.fb-fav').count()) === 1);
  assert.ok(await bar('.fb-fav.on').count());
  await c.to('[docs]'); await c.keys('Enter'); await until('in docs', async () => /docs/.test(await c.path(0)));
  d = await c.opens(() => bar('.fb-add').click()); assert.strictEqual(await d.locator('.fv-label').inputValue(), 'DOC'); await d.locator('.fv-label').fill('');
  await c.fake({ openFileDialog: ['', path.join(c.left, 'bad.png'), path.join(c.left, 'pic.png')] }, async () => { await d.locator('.fv-file').click(); await d.locator('.fv-file').click(); await until('no picture', async () => /not a picture/.test(await d.locator('.fv-own').textContent())); await d.locator('.fv-file').click(); await d.locator('.fv-own .fv-pick').click(); });
  await c.closes(d, 'Enter'); await until('two', async () => (await bar('.fb-fav').count()) === 2); assert.ok(await bar('.fb-fav img').count());
  await c.fake({ viewRead: [{ error: 'gone' }, { size: 5e6 }] }, async () => assert.deepStrictEqual(await get(async () => { const r = []; for (let i = 0; i < 2; i++) await favPicture('x.svg').catch((e) => r.push(e.message)); return r; }), ['gone', 'The picture is larger than 4 MB']));
  await get(async () => { for (const n of ['a.svg', 'a.ico']) await favPicture(n).catch(() => 0); });
  await bar('.fb-fav').first().click(); await until('there', async () => !/docs/.test(await c.path(0))); await bar('[data-go=up]').click(); await until('up', async () => (await get(() => panels[0].dir)) !== c.left); await bar('[data-go=home]').click(); await until('home', () => get(() => panels[0].dir === api.home)); await bar('.fb-drive').first().click();
  await menu(bar('.fb-fav').first(), 'Move right'); assert.deepStrictEqual(await get(() => favLoad().map((x) => x.label)), ['', 'L']); await menu(bar('.fb-fav').nth(1), 'Move left'); await get(() => favMove(0, -1));
  await bar('.fb-fav').first().click({ button: 'right' }); await c.win.locator('.fm-item.off', { hasText: 'Move left' }).click({ force: true }); await c.keys('Escape'); await until('no menu', async () => (await c.win.locator('.fmenu').count()) === 0);
  await bar('.fb-fav').first().click({ button: 'right' }); await get(() => new Promise((r) => setTimeout(r, 20))); await c.win.locator('#p1 .list').click(); assert.strictEqual(await c.win.locator('.fmenu').count(), 0);
  d = await c.opens(() => menu(bar('.fb-fav').first(), 'Edit favorite')); await d.locator('.fv-path').fill('%TEMP%'); await c.closes(d, 'Enter'); await bar('.fb-fav').first().click(); await until('the folder of the variable', () => get(() => /temp/i.test(panels[0].dir)));
  d = await c.opens(() => menu(bar('.fb-fav').first(), 'Edit favorite')); await d.locator('.fv-path').fill(''); await c.closes(d, 'Enter'); await c.told(/nothing was saved/); await c.closes(await c.opens(() => get(() => { favEdit(panels[0], 0); })), 'Escape');
  await get(() => { const l = favLoad(); l[0].full = 'x'; l.push({ label: 'N', path: 'Q:\\none' }); favSave(l); }); await bar('.fb-fav').first().click(); await bar('.fb-fav').nth(2).click(); await c.told(/not found/i); await get(() => favRemove(2));
  // import, export
  const ini = path.join(c.left, 'f.ini');
  await c.fake({ saveFileDialog: ['', ini, 'Q:\\x\\y.ini'] }, async () => { await get(() => { favExport(); }); await get(() => { favExport(); }); await c.told(/2 favorite\(s\) saved/); await menu(bar('.fb-drive').first(), 'Export to'); await c.closes(await c.sees(/\S/), 'Enter'); });
  await c.fake({ openFileDialog: ['', 'Q:\\none', path.join(c.left, 'none.ini'), ini, ini, ini] }, async () => {
    await menu(bar('.fb-add'), 'Import from'); await get(() => { favImport(); }); await c.closes(await c.sees(/\S/), 'Enter'); await get(() => { favImport(); }); await c.told(/No favorites were found/);
    await get(() => { favImport(); }); await c.closes(await c.sees(/2 favorite\(s\) in the file/), 'Escape'); await get(() => { favImport(); }); await c.closes(await c.sees(/2 favorite/), 'Enter'); await get(() => { favImport(); }); d = await c.sees(/2 favorite/); await c.closes(d, () => d.getByText('Replace the list').click()); await same(() => get(() => favLoad().length), 2, 'replaced');
  });
  await get(() => { modalCount++; favEdit(panels[0], 0); favImport(); favExport(); openAbout(); openHotkeys(); openConfig(); openIndexDialog(); openAutoruns(); openSyncDialog(); openMultiRename(); openSync(); openHotlist(); fmShow(panels[0], {}); modalCount--; });
  await menu(bar('.fb-fav').first(), 'Remove favorite'); await get(() => { favSave([]); favExport(); }); await c.told(/no favorites to export/);
  // servers, lists, archives
  assert.deepStrictEqual(await get(() => [favFromPanel({ arc: {} }), favFromPanel({ rem: { id: 'i', type: 'nas', name: 'nas', path: '/' } }).label, favFromPanel({ rem: { id: 'i', type: 'nas', name: 'nas', path: '/my docs' } }).label, favAutoLabel('--')]), [null, 'NAS', 'MD', '?']);
  await get(() => { liveConns.set('r', { id: 'r', name: 'srv', type: 'nas' }); favSave([{ label: 'S', path: '/f', conn: { id: 'r', type: 'nas', name: 'srv' } }]); });
  await c.fake({ nasList: { items: [] } }, async () => { await bar('.fb-fav').click(); await until('the server', () => get(() => !!panels[0].rem)); d = await c.opens(() => get(() => { favEdit(panels[0], 0); })); assert.ok(!(await d.locator('.fv-path').isEditable())); await c.closes(d, 'Enter'); assert.ok(await bar('.fb-fav.on').count()); });
  await get(() => { liveConns.clear(); panels[0].rem = null; favRenderAll(); }); await c.files({}); await c.closes(await c.opens(() => bar('.fb-fav').click()), 'Escape');
  await menu(bar('.fb-drive').first(), 'Hide this bar'); assert.ok(!(await bar('.fb-add').count())); await get(() => { store.set(favKey(), 5); return favLoad(); });
  await get(() => { favSave([]); });
});

test('hotkeys: other keys for a command', async () => {
  await c.files({ 'a.txt': '' });
  let d = await c.opens(() => get(() => { openHotkeys(); })); const row = (id) => d.locator(`.hk-row[data-id=${id}]`), st = (re) => until('the status ' + re, async () => re.test(await d.locator('.hk-status').textContent()));
  await d.locator('.hk-filter').fill('zzz'); assert.match(await d.locator('.hk-list').textContent(), /No commands match/); await d.locator('.hk-filter').fill('swap'); assert.strictEqual(await d.locator('.hk-row').count(), 1);
  const add = async (id, ...keys) => { await row(id).locator('.hk-add').click(); await st(/Press the new/); for (const k of keys) await d.keyboard.press(k); };
  await d.locator('.hk-list').click({ position: { x: 5, y: 3 } });
  await add('swap', 'Escape'); await st(/^$/); await add('swap', 'Shift', 'Home'); await st(/moving around the list/); await add('swap', 'Control+Alt+j'); await st(/now runs "Swap panels"/); assert.match(await row('swap').textContent(), /changed.*Ctrl\+Alt\+J/);
  await add('swap', 'Control+Alt+j'); await row('swap').locator('.hk-add').click(); await c.closes(await c.opens(() => d.keyboard.press('F5')), 'Enter'); await st(/^$/);
  await row('swap').locator('.hk-add').click(); const w = await c.opens(() => d.keyboard.press('F5')); await c.closes(w, () => w.getByText('Take over').click()); await st(/F5 now runs/);
  await row('swap').locator('.hk-del').first().click(); await c.closes(d, 'Escape');
  const p = c.left; await c.keys('Control+Alt+j'); await until('swapped', () => get((x) => panels[1].dir === x, p)); await c.keys('F5'); await until('swapped back', () => get((x) => panels[0].dir === x, p));
  d = await c.opens(() => get(() => { openHotkeys(); })); await row('swap').locator('.hk-def').click(); assert.ok(!/changed/.test(await row('swap').textContent())); await d.locator('.hk-resetall').click(); await st(/default keys again/); await c.closes(d, () => d.locator('.hk-close').click());
  assert.deepStrictEqual(await get(() => ['NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'Digit5', 'x'].map((code) => hkCombo({ key: 'a', code })).concat(hkCombo({ key: ' ' }), hkCombo({ key: 'Shift' }), hkCombo({ key: 'F2', metaKey: true, altKey: true, shiftKey: true }), hkNorm('Alt+Cmd+X'), hkLabel('none'), String(hkKeys('none').length))), ['Num+', 'Num-', 'Num*', 'Num/', '5', 'A', 'Space', null, 'Ctrl+Alt+Shift+F2', 'Alt+Ctrl+X', '', '0']);
  // a command that fails is written to the console only
  const errs = await get(async () => { const old = console.error, l = []; console.error = (a) => l.push(a); const e = { key: 'F9', preventDefault() {} }, cmd = hkMap().get('F9'), f = cmd[4]; cmd[4] = () => { throw new Error('x'); }; hkDispatch(e, false); cmd[4] = async () => { throw new Error('y'); }; hkDispatch(e, false); await new Promise((r) => setTimeout(r, 5)); cmd[4] = f; console.error = old; store.set('hotkeys', []); hkReset(); hkDispatch({ key: 'Shift' }); return l; });
  assert.deepStrictEqual(errs, ['hotkey menu', 'hotkey menu']);
});

test('Help: contents, search, links, keys', async () => {
  let d = await c.opens('F1'); const main = () => d.locator('.help-main').textContent(), on = () => d.locator('.help-toc a.on').getAttribute('data-id');
  await d.keyboard.press('ArrowDown'); assert.strictEqual(await on(), 'panels'); await d.keyboard.press('ArrowUp'); await d.keyboard.press('ArrowUp'); assert.strictEqual(await on(), 'start');
  await d.locator('.help-toc a[data-id=keys]').click(); assert.match(await main(), /Swap panels/); await d.keyboard.press('F1');
  await d.keyboard.press('Control+f'); await d.locator('.help-search').fill('panel'); await until('marks', async () => (await d.locator('.help-main mark').count()) > 3); assert.match(await d.locator('.help-count').textContent(), /\d/); await d.locator('.help-toc a').nth(1).click();
  await d.locator('.help-search').fill('qqqzzz'); assert.ok(await d.locator('.help-toc .help-none').count()); await d.keyboard.press('Escape'); assert.strictEqual(await d.locator('.help-search').inputValue(), '');
  await d.locator('.help-main').focus(); await d.keyboard.press('/'); await d.keyboard.press('PageDown'); await d.keyboard.press('PageUp');
  await get(() => { openHelp('ssh'); }); await until('the section', async () => (await on()) === 'ssh'); await get(() => { openHelp(); helpWin.go('none'); helpWin.focusSearch(); });
  await d.locator('.help-main').evaluate((m) => { m.innerHTML = '<p>text</p><a href="#" data-go="nas" id="g">go</a>'; }); await d.locator('.help-main p').click(); await d.locator('#g').click(); assert.strictEqual(await on(), 'nas');
  const asked = await c.fake({ openUrl: null }, async () => { await d.locator('.help-main').evaluate((m) => { m.innerHTML = '<a href="#" data-u="https://altcom.cc" id="u">x</a><a href="#" id="n">y</a>'; }); await d.locator('#n').click(); await d.locator('#u').click(); await until('opened', () => true); }); assert.deepStrictEqual(asked, [['openUrl', 'https://altcom.cc']]);
  await d.locator('.help-search').fill('ftp'); await get(() => helpWin.go('ftp')); await c.closes(d, () => d.locator('.help-close').click());
  await get(() => { helpOpening = true; openHelp(); helpOpening = false; modalCount++; openHelp(); }); await get(() => new Promise((r) => setTimeout(r, 30))); await get(() => { modalCount--; });
  assert.strictEqual(await get(() => { const a = HELP_TEXT.en; HELP_TEXT.en = undefined; const r = helpData().sections[0].t; HELP_TEXT.en = { ui: {}, sections: [{ id: 'start' }] }; helpData(); HELP_TEXT.en = a; return r; }), 'start');
});

test('About and the updates', async () => {
  const about = (o) => c.opens(() => get((x) => { openAbout(x); }, o)); const info = { version: '9.9.9', notes: 'many things' };
  let d = await about(); await until('the version', async () => /^\d+\.\d+/.test(await d.locator('.ab-cur').textContent()));
  await c.fake({ openUrl: null, devSet: null }, async () => { await d.locator('.ab-links a').first().click(); await d.locator('.ab-devmode').check(); await d.locator('.ab-devmode').uncheck(); });
  await c.fake({ updateCheck: [{ error: 'no net', current: '1' }, { current: '1', info: { notes: 'old' } }, { newer: true, current: '1', latest: '9.9.9', info, platform: 'win32' }], updateInstall: [{ error: 'no disk' }, { saved: 'C:\\x.exe' }, { terminal: true }, { ok: true }] }, async () => {
    const st = (re) => until('the state ' + re, async () => re.test(await d.locator('.ab-state').textContent())), check = () => d.locator('.ab-check').click();
    await check(); await d.keyboard.press('Escape'); await st(/could not be checked: no net/); await check(); await st(/newest version/); assert.match(await d.locator('.ab-notes').textContent(), /Last release: old/); await check(); await st(/new version is 9\.9\.9/);
    for (const re of [/update failed: no disk/, /saved here: C:\\x\.exe/, /Follow the Terminal/]) { await d.locator('.ab-update').click(); await st(re); }
    await c.closes(d, () => d.locator('.ab-close').click()); d = await about({ result: { newer: true, current: '1', latest: '9.9.9', info, platform: 'darwin' } }); assert.strictEqual(await d.locator('.ab-update').textContent(), 'Update');
    await d.locator('.ab-update').click(); await st(/program restarts/); await get(() => { const w = dlgStack[0].win; w.document.querySelector('.ab-close').disabled = false; w.document.querySelector('.ab-close').click(); }); assert.ok(!d.isClosed()); await d.evaluate(() => window.close());
    await until('the X closes it only when it is ready', () => get(() => dlgStack.length === 0));
    d = await about({ result: { newer: true, current: '1', latest: '9.9.9', info, platform: 'win32' } }); await c.closes(d, () => d.locator('.ab-skip').click()); assert.strictEqual(await get(() => store.get('updateSkip')), '9.9.9');
  });
  await c.fake({ updateCheck: { newer: true, current: '1', latest: '9.9.9', info } }, async () => { d = await about({ check: true }); await c.closes(d, 'Escape').catch(() => 0); await until('ready', async () => d.isClosed() || !(await d.locator('.ab-check').isDisabled())); if (!d.isClosed()) await c.closes(d, 'Escape'); });
  await c.fake({ updateInstall: { never: true } }, async () => {
    d = await about({ result: { newer: true, current: '1', latest: '2', info } }); await d.locator('.ab-update').click(); const send = (x) => c.app.evaluate(({ BrowserWindow }, p) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:progress', p); }, x);
    await send({ done: 1 }); await send({ done: 512, total: 1024 }); await until('half', async () => /50 %/.test(await d.locator('.ab-state').textContent()));
  });
  await c.closes(d, () => get(() => { dlgStack[0].win.close(); }));
  // the quiet check
  await until('no dialog', () => get(() => modalCount === 0));
  await c.fake({ updateCheck: [{ error: 'e' }, { newer: false }, { newer: true, latest: '9.9.9', info }, { newer: true, latest: '10', current: '1', info }] }, async () => { await get(async () => { for (let i = 0; i < 3; i++) await checkForUpdates(true); }); d = await c.opens(() => get(() => { checkForUpdates(true); })); await c.closes(d, 'Escape'); });
  d = await c.opens(() => get(() => { openAbout(); })); await c.closes(await c.opens(() => d.locator('.ab-help').click()).catch(() => d), 'Escape'); if (!d.isClosed()) await c.closes(d, 'Escape');
});

test('Configuration: every page, OK, Apply, Cancel, the language', async () => {
  await c.files({ '.hidden': '', 'a.txt': '', sub: {} });
  let d = await c.opens(() => c.menu('Configuration', 'Configuration...'));
  for (const p of await d.locator('.cfg-it').evaluateAll((l) => l.map((x) => x.dataset.p))) { await d.locator(`.cfg-it[data-p=${p}]`).click(); assert.ok(await d.locator(`.cfg-page[data-p=${p}]`).isVisible()); }
  const page = (p) => d.locator(`.cfg-it[data-p=${p}]`).click();
  await page('display'); await d.locator('.cf-dirBrackets').uncheck(); await d.locator('.cf-showHidden').uncheck(); await d.locator('input[name=cf-dirSort][value=name]').check(); await d.locator('input[name=cf-dark][value=on]').check(); assert.ok(!(await d.locator('.cfg-apply').isDisabled())); await d.locator('.cfg-apply').click(); assert.ok(await d.locator('.cfg-apply').isDisabled());
  await until('no brackets', async () => (await c.names(0)).includes('sub')); await page('display'); await d.locator('.cf-dirBrackets').check(); await d.locator('.cf-showHidden').check(); await d.locator('input[name=cf-dark][value=off]').check(); await d.locator('input[name=cf-dirSort][value=like]').check();
  await page('editor'); await c.fake({ openFileDialog: ['', 'C:\\ed.exe'] }, async () => { await d.locator('.cf-browse').click(); await d.locator('.cf-browse').click(); await until('the program', async () => (await d.locator('.cf-exe').inputValue()) === 'C:\\ed.exe'); });
  await page('hotkeys'); await d.locator('.hk-filter').fill('copy'); await d.locator('.hk-row[data-id=copy] .hk-add').click(); await d.keyboard.press('Escape'); await d.locator('.hk-filter').press('Escape').catch(() => 0);
  if (d.isClosed()) { d = await c.opens(() => get(() => { openConfig('editor'); })); await d.locator('.cf-exe').fill('C:\\ed.exe'); await d.locator('.cf-ed-external').check(); }
  await c.closes(d, () => d.locator('.cfg-ok').click()); assert.strictEqual(await get(() => editorCfg().mode), 'external');
  await c.fake({ editorOpen: [{ ok: true }, { error: 'not found' }] }, async () => { await c.to('a.txt'); await c.keys('F4'); await c.keys('F4'); await c.told(/not found/); }); await get(() => store.set('editorCfg', {}));
  for (const [p, b, re] of [['index', '.cf-open-index', /File index/], ['sync', '.cf-open-sync', /Settings sync/], ['updates', '.cf-check', /About/]]) { d = await c.opens(() => get((x) => { openConfig(x); }, p)); await c.fake({ updateCheck: { current: '1' } }, async () => { await d.locator(b).click().catch((e) => { if (!/closed/.test(e.message)) throw e; }); const w = await c.sees(re); await until('ready', async () => p !== 'updates' || !(await w.locator('.ab-close').isDisabled())); await c.closes(w, 'Escape'); }); }
  d = await c.opens(() => get(() => { openConfig('language'); })); await c.closes(d, () => d.locator('.cfg-cancel').click()); d = await c.opens(() => get(() => { openConfig('none'); })); await c.closes(d, 'Escape');
  d = await c.opens(() => get(() => { openConfig('language'); })); await d.locator('input[name=cf-lang][value=ru]').check(); const loaded = c.win.waitForEvent('load'); await d.locator('.cfg-ok').click().catch(() => 0); await loaded; await until('Russian', () => get(() => LANG === 'ru' && !!window.__commander)); await until('its window is gone', () => d.isClosed());
  await c.closes(await c.opens('F1'), 'Escape'); const l2 = c.win.waitForEvent('load'); await get(() => { store.set('lang', 'en'); store.set('cfgPage', 'display'); location.reload(); }); await l2; await until('English', () => get(() => LANG === 'en' && !!window.__commander));
});

test('the file index: the window', async () => {
  await c.files({ 'a.txt': '', sub: { b: '' } });
  let d = await c.opens(() => get(() => { openIndexDialog(); })); const st = (re) => until('the state ' + re, async () => re.test(await d.locator('.ix-state').textContent()));
  await st(/index is empty/); await d.locator('.ix-now').click(); await st(/at least one disk/); await d.locator('.ix-extra').fill(c.left); await d.locator('.ix-gentle').uncheck(); await d.locator('.ix-now').click(); await st(/In the index: \d/);
  const state = (s) => get((x) => { indexState = { ...indexState, ...x }; indexPaint(); }, s); await state({ building: true, progress: { root: 'C:\\', done: 1, files: 2, current: 'x', pct: 30 } }); await st(/Scanning C:\\ +30 %: 3 items/); await state({ progress: { root: 'C:\\', files: 2 } }); await st(/Scanning C:\\: 2 items/); await d.locator('.ix-stop').click(); await until('stopped', () => true); await state({ building: false, error: 'disk' }); await st(/Error: disk/); await state({ error: '' });
  await d.locator('.ix-auto').selectOption('start'); await c.closes(d, () => d.locator('.ix-ok').click()); assert.strictEqual(await get(() => indexUsable()), true);
  d = await c.opens(() => get(() => { openIndexDialog(); })); await d.locator('.ix-extra').fill(c.left + ';' + c.right); await d.locator('.ix-ex').fill('x; y'); await c.closes(d, () => d.locator('.ix-ok').click()); await until('scanned', () => get(() => !indexState.building && indexState.roots.length === 2));
  await get(async () => { await indexStart(); }); d = await c.opens(() => get(() => { openIndexDialog(); })); await d.locator('.ix-del').click(); await st(/index is empty/); await d.locator('.ix-on').uncheck(); await c.closes(d, () => d.locator('.ix-ok').click()); await get(async () => { await indexStart(); });
  d = await c.opens(() => get(() => { openIndexDialog(); })); await d.keyboard.press('a'); await c.closes(d, 'Escape'); await get(() => store.set('fileIndex', {}));
});

test('the programs that start with the computer', async () => {
  const items = [{ group: 'Logon', loc: 'HKCU Run', name: 'one', cmd: 'C:\\a.exe', file: 'C:\\a.exe', exists: true, enabled: true, toggle: { type: 'run' }, time: 1e12, desc: 'first', pub: 'Me' }, { group: 'Tasks', loc: '\\', name: 'two', cmd: 'b', exists: false, enabled: false, toggle: { type: 'task' } }, { group: 'Services', loc: 'x', name: 'ms', cmd: 'c', file: 'C:\\Windows\\c.exe', exists: true }, { group: 'Logon', loc: 'HKCU Run', name: 'aaa', cmd: 'd', exists: true, toggle: { type: 'startup' } }];
  const asked = await c.fake({ autorunsList: [{ error: 'no list' }, { items }], autorunsAct: [{ error: 'denied' }, { ok: true }, { error: 'no right' }, { ok: true }], reveal: null }, async () => {
    const d = await c.opens(() => get(() => { openAutoruns(); })); const st = (re) => until('the status ' + re, async () => re.test(await d.locator('.ar-status').textContent())), row = (n) => d.locator('.ar-row', { hasText: n });
    await until('the error', async () => /no list/.test(await d.locator('.ar-list').textContent())); await d.locator('.ar-del').click(); await d.locator('.ar-open').click(); await d.locator('.ar-refresh').click(); await st(/3 entries, 1 with a missing/);
    await d.locator('.ar-ms').uncheck(); await st(/4 entries/); await d.locator('.ar-tabs [data-g=Tasks]').click(); await st(/1 entries/); await d.locator('.ar-filter').fill('zz'); assert.match(await d.locator('.ar-list').textContent(), /Nothing to show/); await d.locator('.ar-filter').fill(''); await d.locator('.ar-list').click({ position: { x: 3, y: 3 } });
    await row('two').click(); await d.locator('.ar-del').click(); await st(/Only entries of the Run keys/); await d.locator('.ar-tabs [data-g=all]').click();
    await row('one').locator('.ar-en').click(); await st(/denied/); await row('one').locator('.ar-en').click(); await st(/one: disabled/);
    await row('first').click(); await d.locator('.ar-open').click(); await c.closes(await c.opens(() => d.locator('.ar-del').click()), 'Escape');
    const del = async () => { const w = await c.opens(() => d.locator('.ar-del').click()); await c.closes(w, () => w.getByText('Delete', { exact: true }).click()); }; await del(); await st(/no right/); await del(); await st(/"one" was removed/); assert.strictEqual(await row('one').count(), 0);
    await get(() => { openAutoruns(); }); await d.keyboard.press('a'); await c.closes(d, 'Escape');
  });
  assert.ok(asked.some((x) => x[0] === 'reveal' && x[1] === 'C:\\a.exe'));
});

test('the right mouse button held on a file', async () => {
  await c.files({ 'a.txt': 'x', 'b.txt': '', sub: {} });
  const hold = async (name) => { const b = await c.win.locator('#p0 .row', { hasText: name }).first().boundingBox(); await c.win.mouse.move(b.x + 40, b.y + 5); await c.win.mouse.down({ button: 'right' }); await get(() => new Promise((r) => setTimeout(r, 520))); await c.win.mouse.up({ button: 'right' }); };
  const item = (t) => c.win.locator('.fm-item', { hasText: t }).first();
  const asked = await c.fake({ shellMenu: [{ ok: true }, { rename: true }, { error: 'no menu' }], reveal: null }, async () => {
    await hold('b '); const w = await c.opens(() => hold('b ')); await c.closes(w, 'Escape'); await hold('b '); await item('Show in Folder').click(); await until('shown', () => true);
  }); assert.strictEqual(asked.filter((x) => x[0] === 'shellMenu').length, 3); assert.ok(asked.some((x) => x[0] === 'reveal'));
  const show = () => get(() => showFileMenu(panels[0], 9999, 9999)); await get(() => panels[0].selectWhere(() => true, false));
  for (const t of ['Copy to', 'Move to', 'Rename', 'Compress', 'Delete']) { await c.to('a.txt'); await show(); const w = await c.opens(() => item(t).click()); try { await c.closes(w, 'Escape'); } catch (e) { throw new Error(t + ': ' + e.message + ' ' + (await w.evaluate(() => document.body.outerHTML + ' focus ' + document.activeElement.outerHTML).catch((x) => x.message)).slice(-900)); } }
  await c.to('a.txt'); await show(); await item('Properties').click(); await c.closes(await c.sees(/Properties/), 'Escape'); // (a window that says "wait" may come before it)
  await show(); await item('View').click(); await c.win.locator('.viewer').waitFor(); await c.keys('Escape'); await show(); await item('Edit').click(); await c.win.locator('.editor').waitFor(); await c.keys('Escape'); await show(); await item('Copy path').click();
  await c.to('[sub]'); await show(); await item('Open').click(); await until('in the folder', async () => /sub/.test(await c.path(0))); await show(); assert.strictEqual(await c.win.locator('.fmenu').count(), 0); await get(() => fmShow(panels[0], { clientX: 1, clientY: 1 })); await c.keys('Backspace');
  assert.deepStrictEqual(await get(() => fmLocalFiles({ arc: {} })), []);
  await get(() => { for (const [t, x] of [[document.body, {}], [panels[0].$list, {}]]) t.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true, ...x })); document.dispatchEvent(new Event('dragstart')); });
});
