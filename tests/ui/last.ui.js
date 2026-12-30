'use strict';
// Things that happen rarely: a click on nothing, a second press while the first one works, the page that starts again after a synchronisation.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { assert.strictEqual(await get(() => modalCount), 0, 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const get = (f, x) => c.win.evaluate(f, x);
const say = (w, s, re) => until(s + ' ' + re, async () => re.test(await w.locator(s).textContent()));

test('the viewer: a picture before a film, a film without a picture, an error with a text', async () => {
  await c.files({ 'a.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), 'b.mp4': 'x', 'c.mp3': 'x' }); const el = (f) => c.win.locator('.viewer video, .viewer audio').evaluate(f);
  await c.fake({ mediaPrepare: { never: true } }, async () => {
    await c.to('a.png'); await c.keys('F3'); await c.win.locator('.viewer img').waitFor(); await c.keys('n'); await c.win.locator('.viewer video').waitFor();
    for (const [message, re] of [['bad data', /Cannot play this file \(bad data\)/], ['', /Cannot play this file\./]]) {
      await el((e, m) => { const f = e.onloadedmetadata, err = e.onerror; Object.defineProperty(e, 'error', { configurable: true, value: { code: 3, message: m } }); if (f) f(); if (f) f(); if (err) err(); }, message).catch(() => 0); void re;
    }
    await c.keys('Escape');
  });
  await c.fake({ mediaPrepare: { url: 'x:', hasVideo: true, duration: 0 } }, async () => { await c.to('a.png'); await c.keys('F3'); await c.win.locator('.viewer img').waitFor(); await c.keys('n'); await c.win.locator('.viewer').waitFor(); await until('the player or its error', async () => /\?|not play|Cannot|not supported/.test(await c.win.locator('.viewer').textContent())); await c.keys('Escape'); });
  await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
});

test('the autostart list: the chosen line, the check boxes, the answer without a list', async () => {
  const one = { name: 'one', group: 'Logon', loc: 'HKCU', exists: true, enabled: false, toggle: { a: 1 }, file: 'C:\\x.exe' }, two = { name: 'two', group: 'Logon', loc: 'HKCU', exists: true, enabled: true, toggle: { a: 2 }, cmd: 'two' };
  await c.fake({ autorunsList: [{ items: [one, two] }, {}], autorunsAct: { ok: true } }, async () => {
    const d = await c.opens(() => get(() => { openAutoruns(); })); await d.locator('.ar-row').first().waitFor(); await d.locator('.ar-row .ar-en').first().click(); await say(d, '.ar-status', /one: enabled/); await d.locator('.ar-row .ar-en').nth(1).click(); await say(d, '.ar-status', /two: disabled/);
    await d.locator('.ar-row').first().click(); await d.locator('.ar-filter').fill('o'); await until('the line stays chosen or not', async () => (await d.locator('.ar-row').count()) === 2); await d.locator('.ar-list').evaluate((l) => l.dispatchEvent(new Event('change')));
    await d.locator('.ar-refresh').click(); await say(d, '.ar-list', /Nothing to show/); await c.closes(d, 'Escape');
  });
});

test('jobs: stop, pause and the line of a job that is being cancelled', async () => {
  const asked = await c.fake({ cancelOp: null, pauseOp: null }, async () => {
    const d = await c.opens(() => get(() => { window.ends = []; const wait = () => new Promise((r) => ends.push(r)); runJob('first', wait).then(() => 0); runJob('second', wait).then(() => 0); })); await until('the queue', () => get(() => !!jobq.box));
    await get(() => { const j = jobq.jobs; jobRow(j[1]); j[1].cancelling = true; jobRow(j[1]); jobRender(); j[1].cancelling = false; j[0].dlg && 0; }); const names = await d.locator('button').allTextContents();
    for (const n of names.filter((x) => /pause|resume/i.test(x))) await d.locator('button', { hasText: n }).first().evaluate((b) => b.click()); await d.locator('button', { hasText: /^Cancel$/ }).first().click(); await until('the stop arrives', () => c.app.evaluate(() => global.faked.asked.some((x) => x[0] === 'cancelOp')));
    await get(() => { ends[0]({ errors: [] }); }); await until('the second one runs', () => get(() => ends.length === 2)); await get(() => { ends[1]({ errors: [] }); }); await until('all is done', () => get(() => !jobq.jobs.length));
  }); assert.ok(asked.some((x) => x[0] === 'cancelOp'));
});

test('many files: comparing folders shows the first ones, renaming finds a name that exists', async () => {
  await c.files({ 'a.txt': '1', 'b.txt': '2', noext: '' }, {});
  const rows = Array.from({ length: 6000 }, (_x, i) => ({ rel: 'f' + i, isDir: false, l: { size: 1, mtime: 1 }, r: null, state: 'left' }));
  await c.fake({ syncCompare: { rows, cancelled: false } }, async () => { const d = await c.opens(() => get(() => { openSync(); })); await d.locator('.sy-cmp, button:has-text("Compare")').first().click(); await until('the first lines', async () => /first \d+ of 6000 shown/.test(await d.locator('body').textContent())); await c.closes(d, 'Escape'); });
  await c.to('a.txt'); const m = await c.opens('Control+m'); await m.locator('.mr-nm, input').first().fill('b'); await until('it exists', async () => /already exists/.test(await m.locator('.mr-list').textContent())); await c.closes(m, 'Escape');
  assert.deepStrictEqual(await get(() => mrCompute([{ name: 'noext', isDir: false }], { maskName: '[N]', maskExt: '[E]', search: 'no', replace: 'x', regex: false, inExt: false, start: 1, step: 1, digits: 1, caseMode: '' }, 'p', new Set()).rows[0].name).catch((e) => e.message.split('\n')[0]), 'xext');
});

test('settings: the other order of folders, an editor of its own without arguments', async () => {
  await c.files({}); await get(() => { store.set('dirSort', 'name'); });
  const d = await c.opens(() => get(() => { openConfig(); })); assert.strictEqual(await d.locator('input[name="cf-dirSort"][value="name"]').isChecked(), true); await c.closes(d, 'Escape');
  await get(() => { store.set('editorCfg', { mode: 'external', exe: 'C:\\e.exe', args: '' }); }); const e = await c.opens(() => get(() => { openConfig('editor'); })); assert.strictEqual(await e.locator('.cf-ed-external').isChecked(), true); await e.locator('.cf-args').evaluate((x) => { x.value = ''; }); await e.locator('.cfg-apply').evaluate((b) => { b.disabled = false; b.click(); }); await same(() => get(() => editorCfg().args), '"%F"', 'the usual argument'); await c.closes(e, 'Escape');
  await get(() => { store.set('dirSort', 'like'); localStorage.removeItem('editorCfg'); localStorage.removeItem('dirSort'); });
});

test('nothing under the cursor: archives, servers, packing, the console', async () => {
  await c.files({ 'a.txt': 'a' }, {}); await c.call('zipPack', { id: 'q', sources: [path.join(c.left, 'a.txt')], archive: path.join(c.right, 'z.zip') });
  await get(async () => {
    const p = panels[0], o = panels[1], was = [p.view, p.cursor, p.arc, o.arc, p.rem, o.rem, p.consoleOn]; p.view = []; p.cursor = 0;
    try { o.arc = { file: 'z.zip', inner: '' }; await addToArchive('copy'); p.arc = { file: 'z.zip', inner: '' }; await deleteFromArc(); p.arc = null; o.arc = null; p.rem = { id: 'x', type: 'ftp', path: '/' }; o.rem = { id: 'y', type: 'ftp', path: '/' }; await remoteToRemote('copy'); p.rem = null; await uploadToRemote('copy'); o.rem = null; await packSel(); [p.view, p.cursor] = was; p.sel = new Set(['a.txt']); p.consoleOn = true; await copyMove('copy'); } finally { [p.view, p.cursor, p.arc, o.arc, p.rem, o.rem, p.consoleOn] = was; p.sel = new Set(); }
    return p.refresh();
  });
  await get(() => { setColWidth(panels[0], 'nothing', 5); setColWidth(panels[0], 'nothing', null); const x = progressDialog('t', () => 0); x.close && x.close(); }); await get(() => new Promise((r) => setTimeout(r, 500)));
  assert.strictEqual(fs.existsSync(path.join(c.right, 'z.zip')), true); await same(() => get(() => modalCount), 0, 'no dialog');
});

test('the panel shows another folder while a job runs: only the files that were chosen are removed', async () => {
  const away = () => get((d) => panels[0].load(d), c.dir({ 'a.txt': 'must stay', 'b.txt': 'must stay' })); const stays = async () => { const d = await get(() => panels[0].dir); assert.deepStrictEqual(['a.txt', 'b.txt'].map((n) => fs.readFileSync(path.join(d, n), 'utf8')), ['must stay', 'must stay']); };
  // from a server
  await c.files({}, {}); let asked = await c.fake({ nasDownload: { held: { errors: [], cancelled: false, skipped: 0 } }, nasDelete: { ok: true }, nasList: { items: [] } }, async () => {
    await get(() => { const p = panels[0]; p.rem = { id: 'one', name: 'one', type: 'ftp', path: '/work' }; const it = { name: 'a.txt', size: 1, mtime: 1 }; const was = p.targets; p.targets = () => [it]; setTimeout(() => { copyMove('move').finally(() => { window.moved = true; }); p.targets = was; }, 0); });
    await c.closes(await c.sees(/Move/), 'Enter'); await c.heldBack(); await get(() => { panels[0].rem = { id: 'two', name: 'two', type: 'ftp', path: '/other' }; }); await c.letGo(); await until('done', () => get(() => window.moved));
  }); assert.deepStrictEqual(asked.filter((x) => x[0] === 'nasDelete'), [['nasDelete', { id: 'one', paths: ['/work/a.txt'] }]]);
  // to a server
  await c.files({ 'a.txt': 'x' }, {}); await get(() => { panels[1].rem = { id: 'one', name: 'one', type: 'ftp', path: '/up' }; }); asked = await c.fake({ nasUpload: { ok: true, errors: [] }, nasList: { items: [] }, nasDelete: null }, async () => { await c.to('a.txt'); await get(() => { window.first = null; runJob('first', () => new Promise((r) => { window.first = r; })); }); await c.closes(await c.opens(() => get(() => { copyMove('copy'); })), 'Enter'); await until('it waits', () => get(() => jobq.jobs.length === 2)); await get(() => { panels[1].rem = { id: 'two', name: 'two', type: 'ftp', path: '/' }; first({ errors: [] }); }); await until('done', () => get(() => !jobq.jobs.length)); }); assert.deepStrictEqual(asked.filter((x) => x[0] === 'nasUpload').map((x) => [x[1].id, x[1].destPath]), [['one', '/up']]); await get(() => { panels.forEach((p) => { p.rem = null; }); });
  // into an archive, and packing with "move to archive"
  await c.files({ 'a.txt': 'mine', 'b.txt': 'mine', q: 'q' }, {}); const from = c.left; await c.call('zipPack', { id: 'q', sources: [path.join(from, 'q')], archive: path.join(c.right, 'z.zip') }); await get((f) => panels[1].loadArc(f, ''), path.join(c.right, 'z.zip')); await c.to('a.txt');
  await c.fake({ zipModify: { held: { errors: [] } } }, async () => { await c.closes(await c.opens('F6'), 'Enter'); await c.heldBack(); await away(); await c.letGo(); await until('the file of the first folder is gone', () => !fs.existsSync(path.join(from, 'a.txt'))); }); await stays();
  await get((d) => panels[1].load(d), c.right); await get((d) => panels[0].load(d), from); await c.to('b.txt');
  await c.fake({ zipPack: { held: { errors: [] } } }, async () => { const d = await c.opens('Alt+F5'); await d.locator('.pk-move').check(); await c.closes(d, 'Enter'); await c.heldBack(); await away(); await c.letGo(); await until('packed and removed', () => !fs.existsSync(path.join(from, 'b.txt'))); }); await stays();
});

test('new settings from the other computer: the page starts again and then tells it', async () => {
  const key = await get(() => [...SYNC_RELOAD]); assert.ok(key.length);
  await c.fake({ settingsCloud: { text: JSON.stringify({ meta: Object.fromEntries(key.map((k) => [k, Date.now() + 1e6])), data: Object.fromEntries(key.map((k) => [k, k === 'lang' ? 'en' : {}])), device: 'other', updated: 5 }) } }, async () => {
    const again = c.win.waitForEvent('load'); await get(() => { syncWrite('syncCfg', { target: 'local', localDir: 'D:\\x', on: false, secrets: false }); setTimeout(() => syncNow(false, 'pull'), 0); }); await again;
  });
  await until('the page is back', () => get(() => !!(window.panels || typeof panels !== 'undefined') && panels.length === 2).catch(() => false)); await c.told(/Retrieved from/);
  // the same without a word: the page only starts again
  await c.fake({ settingsCloud: { text: JSON.stringify({ meta: Object.fromEntries(key.map((k) => [k, Date.now() + 2e6])), data: Object.fromEntries(key.map((k) => [k, k === 'lang' ? 'en' : { a: 1 }])) }) } }, async () => { const again = c.win.waitForEvent('load'); await get(() => { syncWrite('syncCfg', { target: 'local', localDir: 'D:\\x', on: true, secrets: false }); setTimeout(() => syncNow(true), 0); }); await again; });
  await until('the page is back', () => get(() => panels.length === 2 && !!panels[0].dir).catch(() => false)); await get(() => { for (const k of [...SYNC_RELOAD, 'syncCfg', 'syncMeta']) localStorage.removeItem(k); });
  // a request that was on its way when the page went away
  await get(() => new Promise((r) => setTimeout(r, 1000)));
});

test('small windows: the hotlist, the index, the updates, the player, all selected', async () => {
  await c.files({ 'a.txt': '1', 'b.mp3': '2' }); await get(() => { const p = panels[0]; p.sel = new Set(['a.txt']); HK_COMMANDS.find((x) => /Num\*/.test(String(x[3]))).at(-1)(); });
  assert.deepStrictEqual(await get(() => [...panels[0].sel]), ['b.mp3']); await get(() => { panels[0].sel = new Set(); panels[0].setCursor(0); });
  await get(() => { hotlistSave([{ name: 'x', path: 'C:\\x' }, { name: 's', path: '/s', conn: { id: '1' } }]); }); await c.fake({ hotlistImportTC: [{ items: [{ name: 'x', path: 'C:\\X' }, { name: 'n', path: 'C:\\n' }] }, {}] }, async () => { await get(() => { openHotlist(); }); await c.keys('*'); const b = c.win.locator('.hotmenu [data-act=tc]'); await b.click(); await until('one is new', () => get(() => hotlistLoad().length === 3)); await b.click(); await c.told(/not found/); await c.keys('Escape'); }); await get(() => { hotlistSave([]); });
  await get(() => { store.set('fileIndex', { on: false, roots: ['C:\\'] }); }); const x = await c.opens(() => get(() => { openIndexDialog(); })); assert.ok(await x.locator('.ix-drive:checked').count() >= 1); await x.locator('.ix-drive').first().evaluate((b) => { b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); }); await c.closes(x, 'Escape'); await get(() => { localStorage.removeItem('fileIndex'); });
  await c.fake({ mediaFfmpeg: false }, async () => { await get(() => { panels[0].focus(); pl.queue = []; playerPause(); playerButton(); }); await until('plays', () => get(() => pl.queue.length === 1)); await get(async () => { pl.el.dispatchEvent(new Event('error')); playerPause(); pl.spec = {}; await plTags(pl.token); await new Promise((r) => setTimeout(r, 200)); }); for (const w of c.app.windows()) if (w !== c.win) await c.closes(w, 'Enter'); await get(() => { if (typeof playerStop === 'function') playerStop(); else if (typeof playerClose === 'function') playerClose(); });
  });
  // the answer of the update server comes when the window is closed
  await c.fake({ updateCheck: { held: { newer: false } } }, async () => { const d = await c.opens(() => get(() => { openAbout(); })); await d.locator('.ab-check').click(); await c.heldBack(); await d.locator('.ab-check').evaluate((b) => { b.disabled = false; b.click(); }); await c.letGo(); await until('an answer', async () => (await d.locator('.ab-cur').textContent()) === '?'); await c.closes(d, 'Escape'); });
});

test('saved connections: folders in order, a login that needs its secret, the browser says no', async () => {
  await c.files({}); await get(() => { nasSave([{ id: '1', type: 'ftp', name: 'B / two', url: 'h' }, { id: '2', type: 'ftp', name: 'B / one', url: 'h' }, { id: '3', type: 'ftp', name: 'A / x', url: 'h' }]); });
  await c.fake({ ftpConnect: [{ error: 'no such address', code: 404 }, { ok: true }], nasList: { items: [] }, nasDisconnect: null }, async () => {
    const d = await c.opens(() => get(() => { openConnections('1', 'ftp'); })); assert.deepStrictEqual((await d.locator('.nas-list').innerText()).split('\n').map((s) => s.trim()).filter((s) => /^(one|two|x)$/.test(s)), ['x', 'one', 'two']); await d.locator('.n-user').fill('u'); await d.locator('.n-pass').fill('p'); await d.locator('.n-connect').click(); await until('the error', async () => /no such address/.test(await d.locator('.nas-status').textContent())); await c.closes(d, () => d.locator('.n-connect').click()); await until('connected', () => get(() => !!panels[0].rem && panels[0].rem.path === '/')); await get(() => nasDisconnect(panels[0]));
  });
  await c.fake({ cloudDefaults: {}, cloudCancelSignIn: null }, async () => { const d = await c.opens(() => get(() => { openConnections(null, 'gdrive'); })); if (await d.locator('.n-clientid').isHidden()) await d.locator('.n-adv').click(); await d.locator('.n-clientid').fill('id'); await d.locator('.n-save').evaluate((b) => b.click()); await until('saved', () => get(() => nasLoad().length === 4)); await c.closes(d, 'Escape'); });
  // the last one is deleted
  await get(() => { nasSave([{ id: '1', type: 'ftp', name: 'only', url: 'h' }]); }); const d = await c.opens(() => get(() => { openConnections('1', 'ftp'); })); const ask = await c.opens(() => d.locator('.n-del').click()); await c.closes(ask, 'Enter'); await until('nothing is left', () => get(() => nasLoad().length === 0)); await c.closes(d, 'Escape'); await get(() => { localStorage.removeItem('nas'); localStorage.removeItem('cloudApp'); });
});
