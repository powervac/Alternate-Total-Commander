'use strict';
// What is left of the page: settings and answers with something missing, keys that have nothing to do, dialogs that are asked for twice.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { const n = await get(() => modalCount); const w = await Promise.all(c.app.windows().filter((x) => x !== c.win).map((x) => x.locator('body').innerText().catch(() => ''))); assert.deepStrictEqual([n, w], [0, []], 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const get = (f, x) => c.win.evaluate(f, x);
/** the settings of the page are as after the installation while fn runs in the page */
const fresh = (fn, x) => get(async ([code, a]) => { const was = {}; for (const k of Object.keys(localStorage)) was[k] = localStorage.getItem(k); localStorage.clear(); try { return await new Function('return (' + code + ')')()(a); } finally { localStorage.clear(); for (const [k, v] of Object.entries(was)) localStorage.setItem(k, v); } }, [fn.toString(), x]);

test('the settings after the installation', async () => {
  assert.deepStrictEqual(await fresh(() => [indexCfg().on, editorCfg().mode, hotlistKey(), favKey(), favLoad().length]), [false, 'builtin', 'hotlist', 'favbar', 0]);
  const r = await fresh(async () => [await syncPassGet(), await syncSecretsCollect(), await syncSecretsApply({}, true), (await syncSnapshot()).format, syncWhere(), syncImport('nas', [{ id: 'a' }]), syncImport('cloudApp', { dropbox: { appKey: 'k' } })]);
  assert.deepStrictEqual(r, ['', {}, 0, 1, 'Dropbox', [{ id: 'a', pw: '', sec: '' }], { dropbox: { appKey: 'k', sec: '' } }]);
  await c.fake({ nasCrypt: {}, cloudDefaults: [null, { google: { clientId: 'I', clientSecret: 'S' } }], cloudConnect: { ok: true }, sshConnect: { ok: true }, stat: { exists: false }, keysRead: { error: 'x' }, keysWrite: { path: 'K' } }, async () => {
    const x = await fresh(async () => {
      const put = (k, v) => localStorage.setItem(k, JSON.stringify(v)); put('nas', 5); put('cloudApp', { gdrive: { sec: 'e' }, dropbox: null }); await syncSecretsCollect(); await syncSecretsApply({}, false); syncImport('nas', [{ id: 'a' }]);
      put('nas', [{ id: 'a', type: 'ssh', pw: 'p', sec: 's' }, { id: 'b', type: 'ssh' }, { id: 'g', type: 'gdrive', pw: 'x', name: 'G' }]); await syncSecretsCollect(); await syncSecretsApply({ a: { pw: 'n' }, 'key:a': { name: 'k', b64: '' }, 'key:g': {}, 'cloudApp:gdrive': { sec: 't' } }, true);
      const got = [syncImport('nas', [{ id: 'a' }, { id: 'b' }]), syncImport('cloudApp', { gdrive: {} })]; put('syncCfg', { target: 'gdrive', connId: 'g' }); put('cloudApp', {}); const conn = [await syncConn(), await syncConn()];
      put('cloudApp', { gdrive: { sec: 'wide', clientId: 'W' } }); conn.push(await syncConn()); put('syncCfg', { target: 'local' }); const where = syncWhere(); localStorage.setItem('cloudApp', 'null'); conn.push(await syncSecretsApply({}, false)); return { got, conn, where };
    }); assert.strictEqual(x.where, 'the folder '); assert.strictEqual(x.got[0][0].pw, 'p'); assert.strictEqual(x.conn[2].encSecret, 'wide'); assert.strictEqual(x.conn[1].clientSecret, 'S');
    await fresh(async () => { for (const [k, conn] of [['gdrive', { id: 'x', url: '', pw: 'p', sec: 's' }], ['gdrive', { id: 'x', url: '', clientId: 'c' }], ['dropbox', { id: 'x', url: '' }], ['ssh', { id: 'x', url: 'ssh://h', user: 'u' }], ['ssh', { id: 'x', url: 'h', keyPath: 'k' }]]) await remoteConnect(k, conn, 'p', {}).catch(() => 0); });
  });
});

test('merging settings: records without a type or a name, only the newer side', async () => {
  const r = await fresh(() => { const put = (k, v) => localStorage.setItem(k, JSON.stringify(v)); put('nas', [{ id: 'a', name: 'mine' }, { id: 'b' }]); put('syncMeta', { nas: 1 }); const far = Date.now() + 1e6; const x = syncMerge({ meta: { nas: far }, data: { nas: [{ id: 'a', name: 'new' }, { id: 'c' }] } }, false); syncMerge({}, true); return [x.applied, JSON.parse(localStorage.getItem('nas')).map((y) => y.name || '-')]; });
  assert.ok(r[0].includes('nas'), JSON.stringify(r)); assert.ok(r[1].includes('new'));
  const box = { target: 'local', localDir: 'D:\\x', on: false, secrets: false, encrypt: false };
  await c.fake({ settingsCloud: [{ text: '{"data":{"nas":[{"id":"q"}]},"meta":{}}' }, { text: '{"data":{"nas":[]},"device":"d","updated":5}', secrets: {} }, { ok: true }, { never: true }] }, async () => {
    await get((b) => { syncWrite('syncCfg', b); syncNow(false, 'pull'); }, box); await c.told(/Retrieved from/); await get(() => { syncNow(false, 'sync'); }); await c.told(/up to date|uploaded|Updated/);
  });
  // nothing at all is thrown, a text is thrown
  await get(async () => { const d = devLog; window.devLog = () => { window.devLog = d; throw 'only a text'; }; syncNow(false).finally(() => { window.devLog = d; }); }); await get(() => new Promise((r2) => setTimeout(r2, 100)));
  for (const w of c.app.windows()) if (w !== c.win) await c.closes(w, 'Enter'); await get(() => { syncBusy = 0; localStorage.removeItem('syncCfg'); localStorage.removeItem('nas'); });
});

test('keys and buttons that have nothing to do', async () => {
  await c.files({ 'a.txt': 'a', sub: {} });
  await get(async () => {
    const p = panels[0], v = p.view, cur = p.cursor; p.view = []; p.cursor = 0; for (const f of [ftProperties, ftAttributes, ftComment, ftChecksumCreate]) await f(); p.view = v; p.cursor = cur;
    modalCount++; try { for (const f of [ftProperties, ftAttributes, ftCalcSpace, ftComment, ftChecksumCreate, openSyncDialog, pluginChoose, () => favEdit(p, 0), () => openConnections('x', 'nas'), () => openDrivePicker(p), () => openEditor(p), openAutoruns]) await f(); } finally { modalCount--; }
    await favEdit(p, 99);
  });
  await get(async () => { const p = panels[0]; p.list = { label: 'x' }; const cur = p.cur; try { for (const it of [{ name: 'a', srv: { conn: { id: 'x' }, path: '/a' } }, { name: 'a', arc: { file: 'z', inner: '' }, entry: 'a' }]) { p.cur = () => it; await openEditor(p); await new Promise((r) => setTimeout(r, 50)); document.querySelectorAll('.viewer').forEach((x) => x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))); } } finally { p.list = null; delete p.cur; } }); await c.keys('Escape'); await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
  await get(() => { const f = { conn: { id: 'i', name: 'n', type: 'ftp' }, path: '/' }; const p = panels[0]; p.rem = { id: 'i', name: 'n', type: 'ftp', path: '/' }; const a = favFromPanel(p); p.rem = null; p.arc = { file: 'z', inner: '' }; const b = favFromPanel(p); p.arc = null; return [f, a, b]; });
});

test('favorites: a picture of its own, a name of its own, the bar that was hidden', async () => {
  await c.files({ sub: {}, 'i.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', 'n.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>', 'i.ico': 'x' });
  await get(() => { favSave([]); if (favOn()) favToggle(); }); const pics = ['i.svg', 'n.svg', 'i.ico'].map((n) => path.join(c.left, n));
  await c.fake({ openFileDialog: pics }, async () => { const d = await c.opens(() => get(() => { favEdit(panels[0], -1); })); for (let i = 0; i < 3; i++) { await d.locator('.fv-file').click(); await d.waitForTimeout(150); } await d.locator('.fv-label').fill(''); await d.locator('.fv-name').fill(''); await d.locator('.fv-pick').first().click(); await c.closes(d, 'Enter'); });
  await until('the bar is shown', () => get(() => favOn() && favLoad().length === 1)); assert.ok(await get(() => favLoad()[0].label));
  await get(() => { favSave([{ label: '', path: 'C:\\', name: '' }, { label: '', path: 'C:\\', icon: 'none' }]); const d = drives[0]; const off = d.off; d.off = true; panels.forEach((p) => favRender(p)); d.off = off; panels.forEach((p) => favRender(p)); });
  await c.win.locator('#p0 .favbar .fb-add').click({ button: 'right' }); await c.closes(await c.opens(() => c.win.locator('.fm-item', { hasText: 'Add favorite' }).click()), 'Escape'); await get(() => { favSave([]); });
});

test('the emulators: answers with something missing', async () => {
  const p = (id, more) => ({ id, name: id, ext: [], menuExt: [], requires: [], ...more }); await c.files({ 'a.rom': 'x', 'a.md': 'x', 'a.dsk': 'x', 'a.xyz': 'x' }); await get(() => pluginsReady);
  const list = [p('one', { ext: ['xyz'], installed: '1', ready: true, dosPrograms: true, requires: ['two'] }), p('two'), p('msx', { menuExt: ['rom'], installed: '1', ready: true }), p('sega', { menuExt: ['md'], installed: '1', ready: true }), p('d1', { ext: ['dsk'], magic: { dsk: 1 }, sizes: { dsk: 1 }, installed: '1', ready: true })];
  const asked = await c.fake({ pluginsList: { plugins: list }, pluginsByContent: [[]], pluginsRun: [{ error: 'e', bios: 'b' }, null], pluginsIsArcade: true, pluginsMsxArchive: { list: [{ file: 'g', label: 'g' }] }, pluginsIsMsxRom: true, pluginsIsSegaRom: true, pluginsInstall: { throws: 'x' } }, async () => {
    await get(() => pluginsLoad(false)); assert.strictEqual(await get((d) => pluginOpen('a.dsk', async () => ({ file: d }), d), path.join(c.left, 'a.dsk')), false); assert.strictEqual(await get(() => arcadeOpen('a.zip', 'z')), false);
    for (const n of ['a.dsk', 'a.rom', 'a.md', 'a.xyz']) { await get((x) => { pluginOpen(x, async () => ({ error: 'no copy' })); }, n); if (n === 'a.xyz') await get(() => 0); await c.told(/no copy/); }
    assert.strictEqual(await get(() => { const was = pluginState; pluginState = was.filter((x) => x.id !== 'msx'); return msxOpen('a.zip', 'z').finally(() => { pluginState = was; }); }), false);
    assert.strictEqual(await get(() => pluginOpen('noext', async () => ({}))), false); assert.strictEqual(await get(() => [pluginSize({ requires: ['two'] }), pluginDos().id, (() => { const was = pluginState; pluginState = [{ dosPrograms: true, id: 'z' }]; try { return pluginDos().id; } finally { pluginState = was; } })()].join()), '0,one,z');
    await get(() => { const q = panels[0], d = q.dir; q.dir = ''; pluginRun({ id: 'gone', name: 'G' }, 'f', 'no').finally(() => { q.dir = d; }); }); await c.told(/^G|e/);
  }); assert.ok(asked.length); await get(() => pluginsLoad(false));
});

test('the queue, the columns, the help: numbers and words with a default', async () => {
  await c.files({}); await get(() => { for (const css of ['width:4000px;height:4000px', 'width:40px;height:40px']) { const el = document.createElement('div'); el.className = 'dlg'; el.style.cssText = 'position:fixed;left:0;top:0;' + css; document.body.appendChild(el); window.dispatchEvent(new Event('resize')); dlgPlace(el, 5, 5, dlgBase(el)); dlgPlace(el, -9999, -9999, dlgBase(el)); delete el.dataset.dx; el.dataset.dy = '3'; window.dispatchEvent(new Event('resize')); el.remove(); } });
  const d = await c.opens('F1'); await d.locator('input').first().fill('copy'); await d.waitForTimeout(200); await d.locator('.help-body, .dlg').first().click({ position: { x: 5, y: 5 } }).catch(() => 0); await c.closes(d, 'Escape').catch(() => 0); if (!d.isClosed()) await c.closes(d, 'Escape');
});
