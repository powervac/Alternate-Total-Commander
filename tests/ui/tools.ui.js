'use strict';
// Multi-rename, comparing and synchronizing folders, the hotlist, jobs in the background, settings in the cloud or in a folder.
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

test('multi-rename: masks, replacing, presets, undo', async () => {
  await c.files({ 'one.TXT': '1', 'two.txt': '22', 'keep.txt': '', dir: {} });
  const mark = (...n) => get((names) => { panels[0].selectWhere(() => true, false); panels[0].selectWhere((x) => names.includes(x.name), true); }, n);
  await mark('one.TXT', 'two.txt', 'dir'); let d = await c.opens('Control+m');
  const st = (re) => until('the status ' + re, async () => re.test(await d.locator('.mr-status').textContent())), names = () => d.locator('.mr-row > div:nth-child(3)').allTextContents();
  const set = async (o) => { for (const [k, v] of Object.entries(o)) { const e = d.locator('.mr-' + k); if (typeof v === 'boolean') await e.setChecked(v); else if (k === 'case') await e.selectOption(v); else await e.fill(v); } };
  await st(/Nothing to rename/); await d.locator('.mr-result').click(); await c.told(/Nothing has been renamed/);
  await set({ nm: '[N]_[C]', cst: '5', cstep: '2', cd: '3' }); assert.deepStrictEqual(await names(), ['dir_005', 'one_007.TXT', 'two_009.txt']); await st(/3 of 3/);
  await set({ nm: '[N1][N2-][N1-2][N2,1][Nx][Q][N][Zz][][1]', em: '[E1-2]' }); assert.match((await names())[1], /^oneonn\[Nx\]\[Q\]one\[Zz\]\[\]\[1\]\.TX$/);
  await set({ nm: '[P][YMD][hms][Y][y][M][D][h][m][s][d][t][C1]' }); assert.match((await names())[1], /^left|^\w+\d{4}-\d\d-\d\d/); await set({ nm: '[N]', em: '[E]' });
  for (const [m, want] of [['upper', 'ONE.TXT'], ['lower', 'one.txt'], ['first', 'One.txt'], ['words', 'One.Txt'], ['keep', 'one.TXT']]) { await set({ case: m }); assert.ok((await names())[1].startsWith(want), m); }
  await set({ s: 'T', r: '$&' }); assert.strictEqual((await names())[2], '$&wo.$&x$&'); await set({ ie: false }); assert.strictEqual((await names())[2], '$&wo.txt'); await set({ cs: true }); assert.ok((await names())[2].startsWith('two.txt')); await set({ cs: false, '1x': true, re: true, s: '(o)' , r: '[$1]' }); assert.ok((await names())[1].startsWith('[o]ne.TXT')); await set({ s: '(' }); await st(/Invalid regular/); assert.ok(await d.locator('.mr-start').isDisabled()); await d.keyboard.press('Enter');
  await d.locator('.mr-reset').click(); await set({ nm: 'same' }); await st(/cannot be used/); await set({ nm: 'a?' }); await st(/cannot be used/); await set({ nm: 'keep' }); assert.match((await names())[2], /duplicate|exists/);
  await set({ nm: '' }); await d.locator('.mr-ins', { hasText: 'Counter' }).first().click(); assert.strictEqual(await d.locator('.mr-nm').inputValue(), '[C]'); await d.locator('.mr-em').focus(); await d.locator('.mr-ins', { hasText: 'Range' }).nth(1).click(); assert.match(await d.locator('.mr-em').inputValue(), /\[E1-2\]/);
  await d.locator('.mr-reset').click(); await set({ nm: 'n[C]' }); await c.closes(await c.opens(() => d.locator('.mr-save').click()), 'Escape'); let w = await c.opens(() => d.locator('.mr-save').click()); await w.locator('.dlg-input').fill('mine'); await c.closes(w, 'Enter'); await set({ nm: 'x' }); await d.locator('.mr-pre').selectOption(''); await d.locator('.mr-pre').selectOption({ label: 'mine' }); assert.strictEqual(await d.locator('.mr-nm').inputValue(), 'n[C]');
  await d.locator('.mr-nm').focus(); await c.closes(d, 'Enter'); await until('renamed', async () => (await c.names(0)).includes('n2.TXT')); assert.strictEqual(await get(() => panels[0].sel.size), 3);
  await mark('n2.TXT'); d = await c.opens('Control+m'); await d.locator('.mr-result').click(); await c.told(/one\.TXT +-> +n2\.TXT/); await c.closes(d, () => d.locator('.mr-undo').click()); await until('undone', async () => (await c.names(0)).includes('one.TXT'));
  await c.fake({ renameBatch: { errors: ['in use'] } }, async () => { for (const how of ['start', 'undo']) { await c.to('one.TXT'); d = await c.opens('Control+m'); if (how === 'start') await d.locator('.mr-nm').fill('q'); await c.closes(d, () => d.locator('.mr-' + how).click()); await c.told(/in use/); } });
  d = await c.opens('Control+m'); await c.closes(d, () => d.locator('.mr-close').click()); d = await c.opens('Control+m'); await c.closes(d, 'Escape');
  await mark(); await c.keys('Home', 'Control+m'); await get(() => { panels[0].arc = { file: 'x', inner: '' }; openMultiRename(); }); await c.told(/not supported here/); await get(() => { panels[0].arc = null; panels[0].rem = { type: 'nas' }; openMultiRename(); openSync(); compareDirectories(); openNone = 0; }).catch(() => 0);
  for (let i = 0; i < 3; i++) { const o = await c.sees(/\S/).catch(() => null); if (!o) break; await c.closes(o, 'Escape'); if (!(await get(() => dlgStack.length))) break; } await get(() => { panels[0].rem = null; });
});

test('folders: compared in the panels, synchronized in the window', async () => {
  const old = new Date(1e12);
  await c.files({ 'only.txt': 'l', 'new.txt': 'newer', 'same.txt': 's', 'size.txt': '12', sub: { 'x.txt': 'x' } }, { 'new.txt': 'old', 'same.txt': 's', 'size.txt': '123', 'right.txt': 'r' });
  for (const s of [c.left, c.right]) for (const n of ['same.txt', 'size.txt']) fs.utimesSync(path.join(s, n), old, old); fs.utimesSync(path.join(c.right, 'new.txt'), old, old);
  await get(async () => { for (const p of panels) await p.refresh(); }); await c.keys('Shift+F2'); assert.deepStrictEqual(await get(() => panels.map((p) => [...p.sel].sort())), [['new.txt', 'only.txt', 'size.txt'], ['right.txt', 'size.txt']]);
  let d = await c.opens(() => get(() => { openSync(); })); const st = (re) => until('the status ' + re, async () => re.test(await d.locator('.sy-status').textContent())), row = (n) => d.locator('.sy-row', { hasText: n });
  await st(/5 difference\(s\) found|6 difference/); await d.locator('.sy-f[data-s=eq]').check(); assert.ok(await row('same.txt').count()); await d.locator('.sy-f[data-s=eq]').uncheck();
  await row('only.txt').locator('.sy-act').click(); await row('size.txt').locator('.sy-act').click(); assert.match(await row('size.txt').locator('.sy-act').getAttribute('class'), /toR/); await row('size.txt').locator('.sy-act').click(); await row('only.txt').locator('.sy-act').click(); await row('only.txt').locator('.sy-n').click();
  await c.closes(await c.opens(() => d.locator('.sy-go').click()), 'Escape'); await c.closes(await c.opens(() => d.locator('.sy-go').click()), 'Enter'); await st(/identical/); assert.strictEqual(fs.readFileSync(path.join(c.right, 'new.txt'), 'utf8'), 'newer'); assert.ok(fs.existsSync(path.join(c.right, 'sub', 'x.txt')));
  await d.locator('.sy-content').check(); await d.locator('.sy-cmp').click(); await st(/identical/);
  await c.fake({ syncCompare: [{ error: 'gone' }, { cancelled: true, rows: [{ rel: 'a', state: 'left', l: { size: 1, mtime: 1 } }] }, { rows: [] }], syncRun: { errors: ['locked'] } }, async () => { await d.locator('.sy-cmp').click(); await st(/Error: gone/); await d.locator('.sy-cmp').click(); await st(/was cancelled/); await c.closes(await c.opens(() => d.locator('.sy-go').click()), 'Enter'); await c.told(/locked/); });
  await d.keyboard.press('a'); await c.closes(d, 'Escape'); d = await c.opens(() => get(() => { openSync(); })); await c.closes(d, () => d.locator('.sy-close').click());
  await get(() => { window.was = panels[1].dir; panels[1].dir = panels[0].dir; openSync(); }); await c.told(/same folder/); await get(() => { panels[1].dir = was; panels[1].arc = {}; openSync(); }); await c.told(/not archives/); await get(() => { compareDirectories(); }); await c.told(/normal folders/); await get(() => { panels[1].arc = null; });
});

test('the hotlist (Ctrl+D)', async () => {
  await c.files({ sub: {} }); await get(() => { hotlistSave([]); store.set('hotlistTcDone', false); });
  const it = (s) => c.win.locator('.hotmenu ' + s), on = () => it('.it.on .nm').textContent(), gone = () => until('closed', async () => (await c.win.locator('.hotmenu').count()) === 0);
  await c.fake({ hotlistImportTC: [{ items: [], file: '' }, { items: [], file: 'x' }, { items: [], file: '' }, { items: [{ name: 'TC', path: 'C:\\' }] }] }, async () => {
    await c.keys('Control+d'); assert.match(await it('.empty').textContent(), /No favourite/); await c.keys('Delete', 'Enter', 'F2', '1', 'End', 'x'); await c.keys('*'); await it('[data-act=tc]').click(); await c.told(/Nothing new/); await it('[data-act=tc]').click(); await c.told(/was not found/); await it('[data-act=tc]').click(); await until('imported', async () => (await it('.it:not(.act)').count()) === 1);
  });
  await it('[data-act=add]').click(); assert.strictEqual(await on(), path.basename(c.left)); await c.keys('Insert'); assert.strictEqual(await it('.it:not(.act)').count(), 2);
  await c.keys('Home'); assert.strictEqual(await on(), 'TC'); await c.keys('End', 'ArrowUp', 'ArrowDown'); await it('[data-act=cfg]').click(); await it('.sep').click();
  let w = await c.opens('F2'); await w.locator('.dlg-input').fill('Renamed'); await c.closes(w, 'Enter'); await until('renamed', async () => (await on()) === 'Renamed'); await c.closes(await c.opens('F2'), 'Escape');
  await c.keys('1'); await until('C:\\', () => get(() => panels[0].dir === 'C:\\')); await c.keys('Control+d'); await it('.it[data-i="1"]').click(); await until('back', async () => (await get(() => panels[0].dir)) === c.left);
  await c.keys('Control+d', 'Delete'); await gone().catch(() => 0); await c.keys('Escape'); await gone(); await c.keys('Control+d'); await c.win.locator('#p1 .list').click(); await gone();
  await get(() => { panels[0].arc = { file: 'x' }; panels[0].focus(); openHotlist(); }); await c.keys('+'); await c.told(/cannot be added/); await c.keys('Escape'); await get(() => { panels[0].arc = null; });
  // a folder of a server
  await get(() => { panels[0].rem = { id: 'h', name: 'srv', type: 'nas', path: '/' }; openHotlist(); }); await c.keys('Insert'); await get(() => { panels[0].rem.path = '/a/b'; }); await c.keys('Insert', 'Insert', 'Escape'); assert.deepStrictEqual(await get(() => { panels[0].rem = null; return hotlistLoad().filter((x) => x.conn).map((x) => x.name); }), ['srv', 'srv: b']);
  await get(() => { liveConns.set('h', { id: 'h', name: 'srv', type: 'nas' }); }); await c.fake({ nasList: [{ items: [] }] }, async () => { await c.keys('Control+d', 'End', 'Enter'); await until('the server', () => get(() => panels[0].rem && panels[0].rem.path === '/a/b')); }); await get(() => { panels[0].rem = null; liveConns.clear(); hotlistSave([]); store.set(hotlistKey(), 5); hotlistLoad(); hotlistSave([]); });
});

test('pause: a paused copy that goes to the background says so and can be resumed there; the X of the window cancels', async () => {
  const many = Object.fromEntries(Array.from({ length: 1500 }, (_x, i) => [`f${i}.bin`, Buffer.alloc(60000, i)]));
  await c.files({ Many: many });
  await c.to('[Many]');
  const start = async () => { const q = await c.opens('F5'); await c.closes(q, 'Enter'); return c.sees(/From:/); };
  const box = (x) => c.win.locator('.jobq ' + x), idle = () => until('no job', () => get(() => !jobq.jobs.length && !modalCount));
  let w = await start();
  await w.locator('.pg-pause').click();
  await until('paused', () => get(() => jobq.jobs[0].paused));
  await c.closes(w, () => w.locator('.pg-bg').click());
  await until('it says so', async () => /^Paused, \d+ %$/.test(await box('.jq-cur').textContent()));
  const copied = () => fs.readdirSync(path.join(c.right, 'Many')).length;
  const n = copied();
  await new Promise((r) => setTimeout(r, 400));
  assert.strictEqual(copied(), n);
  assert.strictEqual(await box('.jq-pause').textContent(), 'Resume');
  await box('.jq-pause').click();
  await idle();
  assert.strictEqual(copied(), 1500);
  // the window is closed with its X
  fs.rmSync(path.join(c.right, 'Many'), { recursive: true });
  w = await start();
  await w.locator('.pg-pause').click();
  await c.closes(w, () => w.close());
  await idle();
  assert.ok(copied() < 1500, 'the copy was cancelled');
  // and so does the X of a question: it is answered with Cancel
  await get(() => { window.said = ''; dialog({ title: 'T', text: 'Really?', buttons: [{ label: 'Yes', value: 'yes', primary: true }, { label: 'No', value: 'no', cancel: true }] }).then((r) => { said = r.value; }); });
  const q = await c.sees(/Really/);
  await c.closes(q, () => q.close());
  await until('the answer', () => get(() => said === 'no' && !modalCount));
});

test('jobs in the background: the queue, order, cancel, moving the windows', async () => {
  await c.files({ 'a.txt': 'a' });
  await get(() => { window.go = {}; window.res = []; window.add = (n, bg) => { runJob(n, () => new Promise((r) => { go[n] = r; }), { bg }).then((r) => res.push(n + (r.cancelled ? ' x' : ''))); }; add('one'); });
  const w = await c.sees(/one/); await c.closes(w, () => w.getByRole('button', { name: /Background/ }).click()); const box = (s) => c.win.locator('.jobq ' + s); await box('.jq-row').waitFor();
  await get(() => { add('two'); add('three', true); add('four', true); }); const names = () => box('.jq-name').allTextContents(); assert.deepStrictEqual(await names(), ['one', 'two', 'three', 'four']);
  await box('.jq-row:nth-child(2) .jq-dn').click(); assert.deepStrictEqual(await names(), ['one', 'three', 'two', 'four']); await box('.jq-row:nth-child(4) .jq-up').click(); assert.deepStrictEqual(await names(), ['one', 'three', 'four', 'two']); await get(() => { const j = jobq.jobs; jobMove(j[1], -1); jobMove(j[3], 1); jobMove(j[0], 1); });
  await c.app.evaluate(({ BrowserWindow }, id) => { for (const x of BrowserWindow.getAllWindows()) { x.webContents.send('op:progress', { id, done: 1, total: 2, current: 'f' }); x.webContents.send('op:progress', { id: 1, done: 1, total: 2 }); } }, await get(() => jobq.jobs[0].id)); await get(() => jobRow({ key: 'none' }));
  await box('.jq-min').click(); assert.ok(await c.win.locator('.jobq.collapsed').count()); await box('.jq-min').click();
  const t = await box('.jq-title').boundingBox(); await c.win.mouse.move(t.x + 20, t.y + 5); await c.win.mouse.down(); await c.win.mouse.move(t.x - 80, t.y - 90, { steps: 3 }); await c.win.mouse.up(); assert.ok(await get(() => store.get('jobqPos').x > 0));
  await box('.jq-row:nth-child(4) .jq-x').click(); await box('.jq-row:nth-child(1) .jq-x').click(); assert.match(await box('.jq-row:nth-child(1) .jq-cur').textContent(), /Cancelling/);
  await get(() => { go.one({ errors: [] }); }); await until('the next runs', () => get(() => !!go.three)); await get(() => { go.three({ errors: [] }); }); await until('the last', () => get(() => !!go.four)); await get(() => { go.four({ errors: [] }); }); await until('the window is gone', async () => (await c.win.locator('.jobq').count()) === 0); assert.deepStrictEqual(await get(() => res), ['two x', 'one', 'three', 'four']);
  await get(() => { add('five', true); }); await box('.jq-row').waitFor(); await get(() => { jobRow(jobq.jobs[0]); go.five({ cancelled: false }); }); assert.strictEqual(await get(() => runJob('bad', () => { throw new Error('no'); }, { bg: true }).catch((e) => e.message)), 'no');
  // F2: into the queue
  const d = await c.opens(() => c.to('a.txt').then(() => c.keys('F5'))); await c.closes(d, 'F2'); await until('copied', () => fs.existsSync(path.join(c.right, 'a.txt')));
  // the title of a dialog drags it (dialogs in the page)
  await get(() => { store.set('dlgWindows', false); msg('Title', 'text'); }); const h = await c.win.locator('.dlg-title').boundingBox(), at = () => c.win.locator('.dlg').evaluate((x) => x.style.transform);
  await c.win.mouse.move(h.x + 20, h.y + 5); await c.win.mouse.down(); await c.win.mouse.move(h.x + 60, h.y + 45, { steps: 3 }); await c.win.mouse.up(); assert.match(await at(), /translate\((39|40|41)/); await get(() => { window.dispatchEvent(new Event('resize')); const t2 = document.querySelector('.dlg-title'); t2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 1, clientY: 1 })); t2.dispatchEvent(new PointerEvent('pointermove', { buttons: 0 })); });
  await c.win.locator('.dlg-title').dblclick(); assert.strictEqual(await at(), ''); await c.keys('Enter'); await until('closed', async () => (await c.win.locator('.dlg').count()) === 0);
  await get(() => { const x = document.createElement('div'); x.className = 'dlg-title'; document.body.appendChild(x); x.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); x.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 })); x.remove(); store.set('dlgWindows', true); });
});

test('settings sync: a folder, the cloud, passwords, keys, merging', async () => {
  await c.files({ 'id_rsa': 'KEY', store: {} }); const dir = path.join(c.left, 'store'), zip = path.join(dir, 'settings.zip');
  const raw = (k) => get((x) => syncRaw(x, null), k), dialog = () => c.opens(() => get(() => { openSyncDialog(); })), btn = (d, x) => d.locator(x).click().catch((e) => { if (!/closed/.test(e.message)) throw e; });
  await get(() => { syncNow(true); }); await get(() => { syncNow(false); }); await c.told(/Choose where the settings go/);
  let d = await dialog(); await btn(d, '.ft-cancel'); await until('closed', () => d.isClosed());
  d = await dialog(); await c.closes(d, () => btn(d, '.ft-ok')); await c.told(/Sign in to Dropbox/); d = await dialog(); await d.locator('.sy-target').selectOption('local'); await c.closes(d, () => btn(d, '.ft-ok')); await c.told(/Choose the folder/);
  const enc = (t) => c.call('nasCrypt', { text: t }).then((r) => r.text);
  await get((l) => { nasSave(l); store.set('cloudApp', { dropbox: { appKey: 'K', sec: l[0].pw } }); store.set('mrPresets', [{ name: 'p' }]); }, [{ id: 's1', type: 'ssh', name: 'S', url: 'h', user: 'u', keyPath: path.join(c.left, 'id_rsa'), pw: await enc('pass1'), sec: await enc('sec1') }, { id: 's2', type: 'ssh', name: 'T', url: 'h', keyPath: 'Q:\\none' }]);
  const fill = async (o) => { d = await dialog(); await d.locator('.sy-target').selectOption('local'); await d.locator('.sy-dir').fill(o.dir || dir); await d.locator('.sy-sec').setChecked(o.sec !== false); await d.locator('.sy-enc').setChecked(!!o.enc); if (o.on !== undefined) await d.locator('.sy-on').setChecked(o.on); if (o.pass) await d.locator('.sy-pass').fill(o.pass); await c.closes(d, () => btn(d, o.press || '.ft-ok')); };
  await c.fake({ openFileDialog: ['', dir] }, async () => { d = await dialog(); await d.locator('.sy-target').selectOption('local'); await btn(d, '.sy-browse'); await btn(d, '.sy-browse'); await until('the folder', async () => (await d.locator('.sy-dir').inputValue()) === dir); await c.closes(d, 'Escape'); });
  await fill({ enc: true }); await c.told(/Enter a password for the zip/); await fill({ enc: true, pass: 'пароль' }); await c.told(/only Latin letters/); await fill({ enc: true, pass: 'a"b' }); await c.told(/only Latin letters/);
  await c.fake({ nasCrypt: { text: '' } }, async () => { await fill({ enc: true, pass: 'pw' }); await c.told(/cannot store the password/); });
  await fill({ enc: true, pass: 'pw', on: false }); await c.told(/Sync is off/); await fill({ enc: true, press: '.sy-push' }); await c.told(/Saved to the folder.*protected with a password, with 1 password\(s\) and 1 key/s); assert.ok(fs.existsSync(zip));
  // "Retrieve" on another computer: nothing is there
  await get(() => { for (const k of ['nas', 'cloudApp', 'mrPresets', 'syncMeta']) localStorage.removeItem(k); }); await fill({ enc: true, press: '.sy-pull' }); await c.closes(await c.sees(/Replace the settings of this computer/), 'Escape');
  await fill({ enc: true, press: '.sy-pull' }); let w = await c.sees(/Replace the settings/); const again = c.win.waitForEvent('load').catch(() => 0); await btn(w, '.ft-ok'); w = await c.sees(/Retrieved from/); assert.match(await w.locator('.dlg').textContent(), /value\(s\) were restored/); await c.closes(w, 'Enter');
  const back = await raw('nas'); assert.strictEqual((await c.call('nasCrypt', { text: back[0].pw, decrypt: true })).text, 'pass1'); assert.strictEqual(fs.readFileSync(back[0].keyPath, 'utf8'), 'KEY'); void again;
  // sync: up to date, newer here, newer there, a wrong password
  await fill({ enc: true, on: true }); await c.told(/up to date|uploaded/); await get(() => store.set('mrPresets', [{ name: 'p2' }])); await get(() => { syncNow(false); }); await c.told(/uploaded to the folder/); await get(() => { syncNow(false); }); await c.told(/up to date/);
  await get(() => { const m = syncMeta(); m.mrPresets = 1; m.nas = 1; syncWrite('syncMeta', m); syncWrite('mrPresets', []); syncWrite('nas', [{ id: 'own', name: 'only here' }, { id: 's1', name: 'old', pw: 'x' }]); }); await get(() => { syncNow(false); }); await c.told(/Updated from.*\n?Your newer settings were uploaded/s); assert.deepStrictEqual((await raw('nas')).map((x) => x.name).sort(), ['S', 'T', 'only here']);
  await get(async () => { const p = syncRaw('syncPassEnc'); await syncPassSet('other'); syncWrite('keepPass', p); }); await get(() => { syncNow(false); }); await c.told(/does not fit/); await get(() => { syncWarned = false; syncNow(true); }); await c.told(/does not fit/); await get(() => syncNow(true));
  await get(() => { const x = syncCfg(); x.encrypt = false; syncWrite('syncCfg', x); syncNow(false); }); await c.told(/protected by a password/); await get(() => { const x = syncCfg(); x.encrypt = true; syncWrite('syncCfg', x); syncWrite('syncPassEnc', ''); syncNow(false); }); await c.told(/password of the zip is not available/);
  await fill({ sec: true, press: '.sy-push' }); await c.closes(await c.sees(/NOT protected/), 'Escape'); w = await c.sees(/Keep connections/); await c.closes(w, 'Escape'); await fill({ press: '.sy-push' }); w = await c.sees(/NOT protected/); await c.closes(w, () => btn(w, '.ft-ok')); await c.told(/no password, with/); await fill({ sec: false, press: '.sy-push' }); await c.told(/WITHOUT passwords/);
  // other answers of the main process
  await c.fake({ settingsCloud: [{ error: 'no net' }, { text: '{' }, {}, { text: '{}', legacy: true }, { error: 'full' }, { throws: 'crash' }, { text: JSON.stringify({ data: { mrPresets: 1 }, meta: { mrPresets: 9e15 } }) }, { ok: true }] }, async () => {
    const go = (m) => get((x) => { syncNow(false, x); }, m); await go('sync'); await c.told(/no net/); await go('sync'); await c.told(/damaged/); await go('pull'); await c.told(/no settings in/); await go('sync'); await c.told(/full/); await go('push'); await c.told(/crash/); await go('pull'); await c.told(/written by "\?"/); await get(() => syncNow(true));
  });
  await get(() => { syncBusy = Date.now(); syncNow(true); syncNow(false); }); await c.told(/still running/); await get(() => { syncBusy = 0; });
  // the clouds
  await get(async () => { const pw = (await api.nasCrypt({ text: 't' })).text; nasSave([{ id: 'd', type: 'dropbox', name: 'D', pw, appKey: '' }, { id: 'g', type: 'gdrive', name: 'G', pw, sec: pw }, { id: 'g2', type: 'gdrive', name: 'G2', pw: '' }]); store.set('cloudApp', {}); });
  await c.fake({ settingsCloud: { ok: true }, cloudDefaults: [null, { google: { clientId: 'I', clientSecret: 'S' } }] }, async () => {
    const to = async (x) => { await get((y) => { syncWrite('syncCfg', { ...syncCfg(), ...y }); }, x); return get(() => syncConn()); };
    assert.strictEqual((await to({ target: 'dropbox', connId: 'd' })).appKey, ''); await get(() => { syncNow(false); }); await c.told(/Choose where/); assert.strictEqual((await to({ target: 'gdrive', connId: 'g' })).clientId, ''); assert.strictEqual((await to({ connId: 'g' })).clientId, 'I'); assert.strictEqual(await to({ connId: 'g2' }), null); assert.strictEqual(await to({ target: 'local', localDir: '' }), null);
    d = await dialog(); await d.locator('.sy-target').selectOption('gdrive'); assert.match(await d.locator('.sy-conn').textContent(), /not signed in/); await d.locator('.sy-conn').selectOption('g'); await d.locator('.sy-sec').uncheck(); await d.locator('.sy-enc').uncheck(); await c.closes(d, () => btn(d, '.sy-push')); await c.told(/Saved to Google Drive/);
  });
  // a change is sent by itself; a page that has to be read again
  await c.fake({ settingsCloud: { ok: true } }, async () => { await get((x) => { syncWrite('syncCfg', { on: true, target: 'local', localDir: x }); window.st = setTimeout; syncSchedule(1); }, dir); await until('sent', () => get(() => syncCfg().last > 0)); await get(() => { store.set('toolbar', true); clearTimeout(syncTimer); }); });
  await c.fake({ settingsCloud: { text: JSON.stringify({ data: { favbarOn: false }, meta: { favbarOn: 9e15 } }) } }, async () => { const l = c.win.waitForEvent('load'); await get(() => { setTimeout(() => syncNow(true), 0); }); await l; }).catch(() => 0);
  await until('the page again', () => get(() => !!window.__commander)); await get(() => { syncWrite('syncCfg', { on: false }); nasSave([]); store.set('cloudApp', {}); });
});
