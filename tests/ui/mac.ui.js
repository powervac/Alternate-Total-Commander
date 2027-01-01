'use strict';
// The words, keys and folders of macOS and Linux in the windows (the program only believes to run there).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');

const start = async (platform, fn) => {
  const c = await Commander.start({ platform }); const get = (f, x) => c.win.evaluate(f, x), text = (w) => w.locator('body').innerText();
  try { await fn(c, get, text); assert.strictEqual(await get(() => modalCount), 0, 'no dialog is left open'); assert.deepStrictEqual(c.errors, []); } finally { await c.end(); }
};

test('macOS: names of the menus, keys, the drive list, the windows', () => start('darwin', async (c, get, text) => {
  await get(async (d) => { await panels[0].load(d); panels[0].focus(); }, c.dir({ 'a.txt': 'a', sub: {} }));
  await get(() => { panels[0].selectWhere(() => true, false); }); const b = await c.win.locator('#p0 .row', { hasText: 'a' }).last().boundingBox(); await c.win.keyboard.down('Meta'); await c.win.mouse.click(b.x + 30, b.y + 5); await c.win.keyboard.up('Meta'); assert.strictEqual(await get(() => panels[0].sel.size), 1);
  await get(() => { showFileMenu(panels[0], 10, 10); }); const menu = await c.win.locator('.fmenu').innerText(); for (const x of ['Move to Bin', 'Show in Enclosing Folder', 'Get Info']) assert.ok(menu.includes(x), menu); await c.keys('Escape'); await get(() => { document.querySelectorAll('.fmenu').forEach((x) => x.remove()); });
  assert.deepStrictEqual(await get(() => [hkLabel('quit'), hkShow('Ctrl+Shift+F'), favKey(), hotlistKey()]), ['Cmd+Q', 'Cmd+Shift+F', 'favbar_darwin', 'hotlist_darwin']);
  let d = await c.opens(() => get(() => { openConfig('operation'); })); assert.match(await text(d), /./); assert.strictEqual(await d.locator('.cf-exe').getAttribute('placeholder'), '/Applications/Sublime Text.app'); await c.fake({ openFileDialog: '' }, async () => { await d.locator('.cfg-it[data-p=editor]').click(); await d.locator('.cf-browse').click(); }); await c.closes(d, 'Escape');
  await get(() => { openDrivePicker(panels[0]); }); await c.win.locator('.drivemenu').waitFor(); assert.strictEqual(await c.win.locator('.drivemenu.tc').count(), 0); await c.keys('Escape');
  await get(() => { panels[0].setCursor(panels[0].view.findIndex((x) => x.name === 'a.txt')); }); d = await c.opens(() => get(() => { deleteSel(); })); assert.match(await text(d), /to the Trash/); await c.closes(d, 'Escape');
  await c.fake({ ftAttrsGet: { mac: true, ro: false, hidden: false } }, async () => { d = await c.opens(() => get(() => { ftAttributes(); })); assert.ok(await d.locator('.ft-a-system').isDisabled()); assert.ok(await d.locator('.ft-a-hidden').isEnabled()); await c.closes(d, () => d.locator('.ft-ok').click()); });
  for (const w of c.app.windows()) if (w !== c.win && !w.isClosed()) await c.closes(w, 'Escape');
  await c.fake({ autorunsList: { items: [{ name: 'x', group: 'Logon', exists: true }] } }, async () => { d = await c.opens(() => get(() => { openAutoruns(); })); assert.match(await text(d), /Login items/); await c.closes(d, 'Escape'); });
  await c.fake({ mediaFfmpeg: false }, async () => { await get(() => { playerStart(panels[0], { name: 'a.mp3', size: 1 }); }); await until('the bar', () => get(() => !!document.querySelector('.pl-prev'))); assert.match(await get(() => document.querySelector('.pl-prev').title), /Cmd/); await get(() => playerStop()); });
  await c.fake({ nasConnect: { ok: true, home: '/', lanFailed: { blocked: true, errors: ['no route'] } }, nasList: { items: [] }, nasDisconnect: null }, async () => { d = await c.opens(() => get(() => { openConnections('', 'nas'); })).catch(() => null); if (!d) d = await c.opens(() => c.menu('Net', 'Synology NAS...')); await d.locator('.n-url').fill('h'); await d.locator('.n-user').fill('u'); await d.locator('.n-pass').fill('p'); await c.closes(d, 'Enter'); await c.told(/could not be reached in the local network/); await get(() => nasDisconnect(panels[0])); });
  const asked = await c.fake({ openFileDialog: '' }, async () => { d = await c.opens(() => c.menu('Net', 'SSH server...')); await d.locator('.n-browse').first().click(); await until('asked', () => c.app.evaluate(() => faked.asked.length > 0)); await c.closes(d, 'Escape'); }); assert.match(asked[0][1].defaultPath, /\/\.ssh$/);
  d = await c.opens(() => get(() => { openIndexDialog(); })); await c.closes(d, 'Escape'); await c.fake({ hotlistImportTC: { items: [{ name: 'n', path: '/n' }] } }, async () => { await get(() => { store.set('hotlist_darwin', []); openHotlist(panels[0]); }); await until('the list', () => get(() => modalCount > 0)); await c.keys('Escape'); });
}));

test('Linux: names, the folder of the pictures, paths with large and small letters', () => start('linux', async (c, get) => {
  await get(async (d) => { await panels[0].load(d); panels[0].focus(); panels[0].setCursor(1); }, c.dir({ 'a.txt': 'a' })); await get(() => { showFileMenu(panels[0], 10, 10); }); assert.match(await c.win.locator('.fmenu').innerText(), /Move to Trash/); await get(() => { document.querySelectorAll('.fmenu').forEach((x) => x.remove()); });
  assert.deepStrictEqual(await get(() => [hotSame('/A', '/a'), hotSame('/a', '/a')]), [false, true]);
  const asked = await c.fake({ openFileDialog: '' }, async () => { const d = await c.opens(() => get(() => { favEdit(panels[0], -1); })); assert.match(await d.locator('body').innerText(), /\$HOME/); await d.locator('.fv-file').click(); await until('asked', () => c.app.evaluate(() => faked.asked.length > 0)); await c.closes(d, 'Escape'); }); assert.strictEqual(asked[0][1].defaultPath, '/usr/share/icons');
}));

test('Mac: a paired Local Network Drive is one line among the disks, not once more among the connections', () => start('darwin', async (c) => {
  const before = await c.win.evaluate(() => { const old = nasLoad(); nasSave([...old, { id: 'lnd-t', type: 'lnd', name: 'Common', url: '192.168.1.5:48622', fp: 'a'.repeat(64), drive: 'd' }]); return old; });
  const line = c.win.locator('.drivemenu .it', { hasText: 'Common' });
  const look = async () => {
    await c.win.evaluate(() => { openDrivePicker(panels[0]); });
    await line.first().waitFor();
    assert.strictEqual(await line.count(), 1);
    assert.match(await line.textContent(), /Common\s+192\.168\.1\.5$/);
    await c.keys('Escape');
  };
  await look();
  await c.win.evaluate(() => { liveConns.set('lnd-t', { id: 'lnd-t', name: 'Common', type: 'lnd', home: '/', who: '' }); }); // the same while it is connected
  await look();
  await c.win.evaluate((old) => { liveConns.delete('lnd-t'); nasSave(old); }, before);
}));
