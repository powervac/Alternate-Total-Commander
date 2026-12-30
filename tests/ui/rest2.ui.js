'use strict';
// The second half of rare cases: answers that say little, buttons pressed twice, the look of the first start.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { assert.strictEqual(await get(() => modalCount), 0, 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const get = (f, x) => c.win.evaluate(f, x);

test('favorites: the root of a server, a path without a name, the bar that was off, a click beside the panels', async () => {
  await c.files({});
  assert.deepStrictEqual(await get(() => { const p = panels[0]; p.rem = { id: 'i', name: 'srv', type: 'ftp', path: '/' }; const a = favFromPanel(p); p.rem = null; const d = p.dir; p.dir = 'C:\\'; const b = favFromPanel(p); p.dir = d; return [a.name, b.path]; }), ['srv: srv', 'C:\\']);
  await c.fake({ expandPath: '' }, async () => { assert.strictEqual(await get(() => favExpand('C:\\x')), 'C:\\x'); });
  await get(() => { panels[0].list = { label: 'l' }; }); await c.closes(await c.opens(() => get(() => { favEdit(panels[0], -1); })), 'Escape'); await get(() => { panels[0].list = null; });
  const d = await c.opens(() => get(() => { favEdit(panels[0], -1); })); await d.locator('.fv-label').fill(''); await d.locator('.fv-name').fill(''); await d.locator('.fv-path').fill('C:\\'); await c.closes(d, 'Enter'); await until('saved', () => get(() => favLoad().some((x) => x.path === 'C:\\')));
  await get(() => { const b = document.createElement('div'); b.className = 'favbar'; document.body.appendChild(b); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); b.remove(); favSave([]); });
});

test('the page of the emulators: the model that was chosen, an update, a second click, a size nobody knows', async () => {
  const p = (id, more) => ({ id, name: id, ext: [id], menuExt: [], requires: [], installed: '1', ready: true, ...more }); await get(() => pluginsReady);
  const list = [p('amiga', { machines: { list: [{ id: 'a500', name: 'A500' }, { id: 'a1200', name: 'A1200' }] }, machine: 'a1200', biosFiles: [] }), p('old', { update: true, size: 0 }), p('none', { installed: null, ready: false })];
  await c.fake({ pluginsList: { plugins: list }, pluginsRemove: { throws: 'locked' }, pluginsInstall: { never: true } }, async () => {
    await get(() => pluginsLoad(false)); const d = await c.opens(() => get(() => { openConfig('software'); })); await until('the page', async () => /Update available/.test(await d.locator('body').textContent())); assert.strictEqual(await d.locator('.plg-model').inputValue(), 'a1200');
    const rm = d.locator('.plg-row[data-id=old] button', { hasText: /Remove|Delete/ }).first(); if (await rm.count()) { await rm.click(); for (const w of c.app.windows()) if (w !== c.win && w !== d) await c.closes(w, 'Enter'); await until('the error', async () => /locked/.test(await d.locator('body').textContent())); }
    await c.app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('plugins:progress', { id: 'zzz', done: 1, total: 0 }); }); await c.closes(d, 'Escape');
  }); await get(() => pluginsLoad(false));
});

test('settings of the multi-rename tool under a name that exists; the editor: the ends of lines twice', async () => {
  await c.files({ 'a.txt': 'one\r\ntwo' }); await get(() => { store.set('mrPresets', [{ name: 'x', o: {} }, { name: 'y', o: {} }]); }); await c.to('a.txt'); const m = await c.opens('Control+m'); const s = await c.opens(() => m.locator('.mr-save').click()); await s.locator('.dlg-input').fill('x'); await c.closes(s, 'Enter'); await until('replaced', () => get(() => store.get('mrPresets', []).map((x) => x.name).join() === 'y,x')); await c.closes(m, 'Escape'); await get(() => { localStorage.removeItem('mrPresets'); });
  await c.keys('F4'); await c.win.locator('.editor .e-ta').waitFor(); await get(() => { const b = document.querySelector('.editor .e-eol'); b.click(); b.click(); }); await c.win.locator('.editor .e-ta').press('Control+s'); await until('saved', async () => !/^\*/.test(await get(() => document.querySelector('.editor').textContent))); await c.keys('Escape'); await until('closed', async () => (await c.win.locator('.editor').count()) === 0); assert.strictEqual(fs.readFileSync(path.join(c.left, 'a.txt'), 'utf8'), 'one\r\ntwo');
});

test('joining and comparing files: no folder typed, no check sum, a server in the other panel; names on macOS', async () => {
  await c.files({ 'a.001': 'x', 'b.txt': '1' }, { 'b.txt': '2' }); await c.fake({ ftCombine: { parts: 1, out: 'C:\\a' } }, async () => { await c.to('a.001'); const d = await c.opens(() => get(() => { ftCombine(); })); await d.locator('.ft-dir').fill(''); await c.closes(d, 'Enter'); await c.told(/1 part\(s\) joined into/); });
  await get(async () => { const o = panels[1]; o.rem = { id: 'x', type: 'ftp', path: '/' }; try { const f = typeof ftCompare === 'function' ? ftCompare : null; if (f) f(); } finally { setTimeout(() => { o.rem = null; }, 50); } }); await get(() => new Promise((r) => setTimeout(r, 200))); for (const w of c.app.windows()) if (w !== c.win) await c.closes(w, 'Enter');
  assert.deepStrictEqual(await get(() => { const p = panels[0]; p.sel = new Set(['a.001', 'b.txt']); showFileMenu(p, 5, 5); const n = document.querySelectorAll('.fm-item').length; fmClose(); p.sel = new Set(); const x = document.createElement('div'); x.textContent = ''; dlgPlace(x, 0, 0, { w: 9999, h: 9999, left0: 0, top0: 0 }); return n > 3; }), true);
});

test('the first start: the look of the lists', async () => {
  await get(() => { localStorage.removeItem('tcLook'); store.set('dirBrackets', false); setTimeout(() => location.reload(), 0); }); await c.win.waitForEvent('load'); await until('the brackets are on', () => get(() => store.get('dirBrackets', null) === true && panels.length === 2 && !!panels[0].dir).catch(() => false));
});
