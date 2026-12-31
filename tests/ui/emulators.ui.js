'use strict';
// Emulators: the page of the settings, Enter on a game, Files > Run in Emulator, BIOS files, what was written in an emulator.
// The emulators are small pages of this test (nothing of the real ones is downloaded), they come from a server of the test.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const yazl = require('yazl');
const { Commander, until, same } = require('./commander.js');

const files = new Map(), list = new Map();
let c, srv, hold = null;
const PAGE = '<!doctype html><title>x</title><script>window.openInEmulator = (l) => { window.launched = l; };window.__emuReady = true;</script>';
const WRITES = PAGE.replace('window.__emuReady', 'window.emuChanges = () => window.changes || []; window.__emuReady');
async function zip(entries) {
  const z = new yazl.ZipFile(), out = [];
  for (const [n, d] of Object.entries(entries)) z.addBuffer(Buffer.from(d), n);
  z.end();
  for await (const x of z.outputStream) out.push(x);
  return Buffer.concat(out);
}
/** a plugin with the description of the real one, but with the page of this test */
async function put(id, o = {}, page = PAGE) {
  const m = { ...JSON.parse(fs.readFileSync(path.join(__dirname, '../../plugins', id, 'plugin.json'), 'utf8')), version: '9.0.0', ...o };
  for (const k of ['fetch', 'append', 'share']) delete m[k];
  const b = await zip({ 'plugin.json': JSON.stringify(m), 'index.html': page, ...(m.native ? { 'app/a.exe': 'x' } : {}) }), name = `${id}-${m.version}.zip`;
  files.set('/' + name, b);
  const at = { file: name, size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') };
  list.set(id, { ...m, ...(m.native ? { files: { [process.platform + '-' + process.arch]: at } } : at) });
  files.set('/catalog.json', Buffer.from(JSON.stringify({ format: 1, plugins: [...list.values()] })));
}
const main = (f, a) => c.app.evaluate(f, a);
/** the answers to the questions of the system, one after the other; asked() = what was asked */
const answers = (...l) => main(({ dialog }, a) => { global.asked = []; for (const k of ['showMessageBox', 'showOpenDialog', 'showSaveDialog']) dialog[k] = async (...x) => { global.asked.push(x.at(-1)); return a.shift() || { response: 0, canceled: true, filePaths: [] }; }; }, l);
const asked = () => main(() => global.asked.map((x) => x.message || x.title));
const forget = () => c.win.evaluate(() => { pluginsUsed.clear(); pluginsTried.clear(); pluginsAsked = false; });
const emuWindow = () => c.app.windows().find((w) => /^emu:/.test(w.url()));
const launched = async () => { const w = await until('the emulator', async () => { const x = emuWindow(); return x && (await x.evaluate(() => !!window.launched)) && x; }); return w.evaluate(() => window.launched); };
const closeEmu = async () => { await main(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) if (/^emu:/.test(w.webContents.getURL())) w.destroy(); }); await until('the window is closed', () => !emuWindow()); };
const page = () => c.opens(() => c.menu('Configuration', 'Emulators...'));
const row = (d, id) => d.locator(`.plg-row[data-id="${id}"]`);
const idle = (d) => until('the work is done', () => d.locator('.plg-file').isEnabled());
const message = async (w, re) => { assert.match(await w.locator('.dlg').textContent(), re); await c.closes(w, 'Enter'); };

test.before(async () => {
  srv = http.createServer(async (q, r) => { if (hold && /zip/.test(q.url)) await hold; const b = files.get(q.url.split('?')[0]); r.writeHead(b ? 200 : 404, b ? { 'content-length': b.length } : {}); r.end(b); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  await put('ejs');
  for (const id of ['nes', 'amiga', 'mame', 'sega', 'atari8', 'apple2', 'dos', 'next', 'cpc']) await put(id);
  await put('msx', {}, WRITES);
  await put('dosbox', { native: { [process.platform + '-' + process.arch]: { exe: 'app/a.exe' } } });
  c = await Commander.start({ env: { COMMANDER_PLUGINS_URL: `http://127.0.0.1:${srv.address().port}/catalog.json` } });
});
test.after(async () => { if (c) await c.end(); srv.closeAllConnections(); srv.close(); });
test.afterEach(async () => { if (emuWindow()) await closeEmu(); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });

test('the page of the emulators: tick, download, remove, install from a file', async () => {
  const d = await page();
  await until('the sizes from the site', async () => /MB/.test(await d.locator('.plg-list').textContent()));
  assert.ok(await d.locator('.plg-get').isDisabled());
  await d.locator('.plg-all').click();
  assert.match(await d.locator('.plg-sum').textContent(), /^1\d/);
  await d.locator('.plg-all').click();
  assert.strictEqual(await d.locator('.plg-sum').textContent(), '');
  await row(d, 'nes').locator('input').check();
  await row(d, 'amiga').locator('input').check();
  await row(d, 'c64').locator('input').check(); // not on this site
  await row(d, 'amiga').locator('input').uncheck();
  await d.locator('.plg-get').click();
  await idle(d);
  assert.match(await d.locator('.plg-state').textContent(), /Commodore 64/);
  assert.match(await row(d, 'nes').textContent(), /9\.0\.0.*Installed.*Remove/);
  await row(d, 'c64').locator('input').uncheck();
  // from a file: cancelled, wrong, right, with a part that is missing
  const dir = c.dir({ 'bad.zip': 'no' });
  await answers({ canceled: true, filePaths: [] }, { canceled: false, filePaths: [path.join(dir, 'bad.zip')] }, { canceled: false, filePaths: [path.join(dir, 'good.zip')] });
  fs.writeFileSync(path.join(dir, 'good.zip'), await zip({ 'plugin.json': JSON.stringify({ ...list.get('bbc'), format: 1, id: 'bbc', name: 'BBC', version: '9.0.0', requires: ['part'] }) }));
  for (const re of [/^\s*$/, /./, /also needs: part/]) { await d.locator('.plg-file').click(); await idle(d); assert.match(await d.locator('.plg-state').textContent(), re); }
  await row(d, 'nes').getByText('Remove').click();
  await idle(d);
  assert.doesNotMatch(await row(d, 'nes').textContent(), /Installed/);
  await c.closes(d, 'Escape');
});

test('Enter on a game: the emulator is offered, downloaded and started; the window with the keys', async () => {
  await c.files({ 'a.nes': 'one', 'b.nes': 'two' });
  await c.to('a.nes');
  const q = await c.opens('Enter');
  assert.match(await q.locator('.dlg').textContent(), /emulator for it is not installed/);
  await c.closes(q, 'Escape');
  await c.closes(await c.opens('Enter'), 'Enter');
  let keys = await c.sees(/Button A/);
  await keys.locator('.plg-hide input').check();
  await c.closes(keys, 'Enter');
  assert.deepStrictEqual((await launched()).files.map((f) => f.name), ['a.nes']);
  assert.strictEqual(await emuWindow().evaluate(async () => (await fetch(launched.files[0].url)).text()), 'one');
  assert.deepStrictEqual(await emuWindow().evaluate(async () => [(await fetch('/none.js')).status, (await fetch('/%E0%A4%A')).status, (await fetch('/', { method: 'HEAD' })).headers.get('content-type'), (await fetch('/files/9/x')).status]), [404, 400, 'text/html; charset=utf-8', 404]);
  await emuWindow().evaluate(() => { window.open('emu://nes/'); location.href = 'https://example.invalid/'; });
  // the next game comes into the same window, without the window of the keys
  await c.to('b.nes');
  await c.keys('Enter');
  await until('the second game', async () => emuWindow() && (await emuWindow().evaluate(() => window.launched && launched.name)) === 'b.nes');
  await main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => /^emu:/.test(w.webContents.getURL())).close());
  await until('closed', () => !emuWindow());
  // Files > Run in Emulator always shows the keys; Cancel starts nothing
  keys = await c.opens(() => c.menu('Files', 'Run in Emulator...'));
  assert.ok(await keys.locator('.plg-hide input').isChecked());
  await c.closes(keys, 'Escape');
  keys = await c.opens(() => c.menu('Files', 'Run in Emulator...'));
  await c.closes(keys, () => keys.locator('.plg-no').click());
  assert.strictEqual(emuWindow(), undefined);
});

test('a newer version comes before the start, or by itself after the start of the program', async () => {
  const version = () => c.call('pluginsList', {}).then((r) => r.plugins.find((p) => p.id === 'nes').installed);
  await put('nes', { version: '9.0.1' });
  await forget();
  await c.files({ 'a.nes': 'one' });
  await c.to('a.nes');
  await c.keys('Enter');
  await launched();
  assert.strictEqual(await version(), '9.0.1');
  await closeEmu();
  await put('nes', { version: '9.0.2' });
  await c.win.evaluate(() => pluginsUpdate());
  assert.strictEqual(await version(), '9.0.1', 'not while it was used');
  await forget();
  await c.win.evaluate(() => pluginsUpdate());
  assert.strictEqual(await version(), '9.0.2');
  // an update is running while the user starts a game
  await put('nes', { version: '9.0.3' });
  await forget();
  await c.win.evaluate(() => pluginsLoad(true));
  let go; hold = new Promise((r) => { go = r; });
  await c.win.evaluate(() => { window.updated = false; pluginsUpdate().then(() => { window.updated = true; }); });
  await until('the update runs', () => c.win.evaluate(() => !!pluginsUpdating));
  await c.keys('Enter');
  setTimeout(() => { go(); hold = null; }, 300);
  await launched(); await until('updated', () => c.win.evaluate(() => window.updated));
  assert.strictEqual(await version(), '9.0.3');
  await closeEmu();
  // an older version that does not know the type; the one of the site does not know it either
  await forget();
  await c.win.evaluate(() => { const p = pluginState.find((x) => x.id === 'nes'); p.newExt = ['nez']; window.oldList = pluginsLoad; pluginsLoad = async () => ({ plugins: pluginState }); });
  try {
    const f = path.join(c.left, 'x.nez'); fs.writeFileSync(f, 'x');
    await c.win.evaluate(() => panels[0].reload && panels[0].reload()); await c.win.evaluate((l) => panels[0].load(l), c.left);
    await c.to('x.nez');
    const q = await c.opens('Enter');
    await c.closes(q, 'Enter'); await message(await c.sees(/does not know this type of file yet/), /./);
  } finally { await c.win.evaluate(async () => { pluginsLoad = oldList; await pluginsLoad(); }); }
});

test('the site is gone in the middle: a message, nothing starts', async () => {
  const b = files.get('/next-9.0.0.zip');
  files.delete('/next-9.0.0.zip');
  await c.files({ 'g.tap': 'x' });
  await c.to('g.tap');
  const q = await c.opens('Enter');
  await c.closes(q, 'Enter');
  const w = await c.sees(/HTTP 404/);
  await c.closes(w, 'Enter');
  files.set('/next-9.0.0.zip', b);
});

test('the contents of a file tell the computer: Atari or MSX, Apple II or nothing, .md, .rom, .bas, .com, DOS', async () => {
  for (const id of ['msx', 'atari8', 'apple2', 'sega', 'dos', 'dosbox', 'mame', 'amiga', 'nes', 'cpc']) assert.strictEqual((await c.call('pluginsInstall', { id })).error, undefined, id);
  await c.win.evaluate(async () => { await pluginsLoad(true); store.set('pluginKeysOff2', pluginState.map((p) => p.id)); });
  const rom = Buffer.alloc(0x2000); rom.write('AB'); rom.writeUInt16LE(0x4010, 2);
  const sega = Buffer.alloc(0x200); sega.write('SEGA', 0x100);
  const game = { 'ata.cas': 'FUJI1234', 'msx.cas': Buffer.from('1fa6debacc137d74', 'hex'), 'disk.do': Buffer.alloc(143360), 'work.do': 'a script', 'g.md': sega, 'g.bin': sega, 'r.rom': rom, 'p.bas': '10 PRINT 1\r\n', 'data.bas': '20 REM\r\n', 'a.com': Buffer.from([255, 255, 0, 6, 1, 6, 1]), 'odd.dsk': 'zz' };
  await c.files({ ...game, 'game.zip': await zip({ ...game, 'broken.cas': 'x' }) });
  const run = async (name, id) => { await c.to(name); await c.keys('Enter'); const l = await launched(); assert.match(emuWindow().url(), new RegExp('^emu://' + id + '/'), name); await closeEmu(); return l; };
  await run('ata.cas', 'atari8'); await run('msx.cas', 'msx'); await run('disk.do', 'apple2'); await run('g.md', 'sega'); await run('g.bin', 'sega'); await run('r.rom', 'msx'); await run('a.com', 'atari8');
  assert.deepStrictEqual((await run('p.bas', 'msx')).files.map((f) => f.name).slice(0, 1), ['p.bas']);
  // the same from an archive
  await c.archive('game.zip');
  await run('ata.cas', 'atari8'); await run('g.md', 'sega'); await run('r.rom', 'msx');
});

test('a DOS program: the fast DOSBox, the web version, one that needs protected mode', async () => {
  await c.files({ 'game.exe': 'MZ', 'quake.exe': 'MZ..go32stub', 'big.txt': '1' });
  await main(() => { global.started = []; });
  await c.to('game.exe'); await c.keys('Enter');
  const [s] = await until('started', async () => { const l = await main(() => global.started); return l.length && l; });
  assert.match(s[0], /dosbox[\\/]app[\\/]a\.exe$/); assert.strictEqual(s[2].cwd, c.left); assert.ok(s[1].includes('GAME.EXE'));
  // the folder itself, chosen from the list of both
  await until('the start is over', () => c.win.evaluate(async () => { await new Promise((r) => setTimeout(r, 1600)); return true; }));
  await c.call('pluginsRemove', { id: 'dosbox' }); // ends the program that is running
  await c.win.evaluate(() => pluginsLoad(false));
  await c.keys('Enter');
  const l = await launched(); assert.match(l.files[0].name, /^left\.zip$/); assert.match(emuWindow().url(), /^emu:\/\/dos\//);
  await closeEmu();
  await c.to('quake.exe');
  const q = await c.opens('Enter'); assert.match(await q.locator('.dlg').textContent(), /DOSBox Staging/); await c.closes(q, 'Escape');
  await main(() => { global.cannotStart = /a\.exe$/; });
  await c.call('pluginsInstall', { id: 'dosbox' }); await c.win.evaluate(() => pluginsLoad(false));
  await message(await c.opens('Enter'), /did not start/);
  await main(() => { global.cannotStart = null; });
});

test('Files > Run in Emulator: a folder, two emulators for one type, nothing that fits, archives', async () => {
  const run = () => c.menu('Files', 'Run in Emulator...');
  await c.files({ dos: { 'a.exe': 'MZ' }, 'text.xyz': 'x', 'z.zip': await zip({ 'a.txt': '1' }), 'x.cas': 'neither' });
  await run(); // on [..]: nothing
  await c.to('text.xyz'); await message(await c.opens(run), /No emulator knows/);
  await c.to('[dos]');
  let pick = await c.opens(run);
  assert.deepStrictEqual(await pick.locator('option').allTextContents(), ['DOS (DOSBox Pure)', 'DOS, fast (DOSBox Staging)']);
  await c.closes(pick, 'Escape');
  pick = await c.opens(run); await c.closes(pick, () => pick.locator('.plg-no').click());
  pick = await c.opens(run);
  const keys = await c.opens(() => c.closes(pick, 'Enter')); await c.closes(keys, 'Enter');
  assert.strictEqual((await launched()).name, 'dos'); await closeEmu();
  pick = await c.opens(run); await pick.locator('select').selectOption('dosbox');
  const k2 = await c.opens(() => c.closes(pick, () => pick.locator('option').nth(1).dblclick())); await c.closes(k2, 'Escape');
  await c.to('x.cas');
  await c.win.evaluate(() => { pluginState = pluginState.filter((p) => p.id !== 'msx'); }); // the Atari knows how its cassettes start
  await message(await c.opens(run), /No emulator knows/); await message(await c.opens('Enter'), /No emulator knows/);
  await c.win.evaluate(() => pluginsLoad(false));
  await c.archive('z.zip');
  await c.to('a.txt'); await message(await c.opens(run), /Copy the file to a local disk first/);
});

test('an arcade game and an archive with games of the MSX: run or enter', async () => {
  const roms = {}; for (let i = 0; i < 6; i++) roms['ic' + i + '.bin'] = Buffer.alloc(0x2000, i + 1);
  const cas = Buffer.from('1fa6debacc137d74' + '00'.repeat(16), 'hex');
  await c.files({ 'kungfum.zip': await zip(roms), 'neogeo.zip': await zip({ a: '1' }), 'tapes.zip': await zip({ 'One.cas': cas, 'Two.cas': cas }), 'single.zip': await zip({ 'One.cas': cas }) });
  await c.to('kungfum.zip');
  let q = await c.opens('Enter'); assert.match(await q.locator('.dlg').textContent(), /looks like a game for MAME/); await c.closes(q, 'Escape');
  await c.closes(await c.opens('Enter'), 'Enter');
  assert.ok((await launched()).near.some((n) => n.name === 'neogeo.zip')); await closeEmu();
  q = await c.opens('Enter'); await c.closes(q, () => q.locator('.dlg-btns button').nth(1).click());
  await until('in the archive', async () => (await c.names(0)).includes('ic0.bin')); await c.win.evaluate((l) => panels[0].load(l), c.left);
  await c.to('single.zip');
  q = await c.opens('Enter'); assert.match(await q.locator('.dlg').textContent(), /holds a game for the MSX/); await c.closes(q, 'Enter');
  assert.strictEqual((await launched()).name, 'One.cas'); await closeEmu();
  await c.to('tapes.zip');
  q = await c.opens('Enter'); await c.closes(q, 'Escape');
  q = await c.opens('Enter'); let pick = await c.opens(() => c.closes(q, 'Enter')); await c.closes(pick, 'Escape');
  q = await c.opens('Enter'); pick = await c.opens(() => c.closes(q, 'Enter')); await pick.locator('select').selectOption('1'); await c.closes(pick, () => pick.locator('.primary').click());
  assert.strictEqual((await launched()).name, 'Two.cas'); await closeEmu();
  q = await c.opens('Enter'); await c.closes(q, () => q.locator('.dlg-btns button').nth(1).click());
  await until('in the archive', async () => (await c.names(0)).includes('One.cas'));
});

test('an archive with the files of a disk of the Amstrad CPC: run, enter, or run from inside', async () => {
  const d = Buffer.alloc(200, 65); d.fill(0, 0, 128); d.write('AFTER      ', 1); d[18] = 22; d.writeUInt16LE(d.subarray(0, 67).reduce((n, x) => n + x, 0), 67);
  await c.files({ 'After.zip': await zip({ AFTER: d, 'file_id.diz': 'text' }), 'outer.zip': await zip({ 'Inner.zip': await zip({ AFTER: d }) }) });
  await c.to('After.zip');
  let q = await c.opens('Enter'); assert.match(await q.locator('.dlg').textContent(), /holds a game for the Amstrad CPC/); await c.closes(q, 'Escape');
  q = await c.opens('Enter'); await c.closes(q, 'Enter');
  assert.strictEqual((await launched()).name, 'After.zip'); await closeEmu();
  q = await c.opens('Enter'); await c.closes(q, () => q.locator('.dlg-btns button').nth(1).click());
  await until('in the archive', async () => (await c.names(0)).includes('AFTER'));
  await c.to('AFTER'); q = await c.opens('Enter'); assert.strictEqual(await q.locator('.dlg-btns button').count(), 2); await c.closes(q, 'Enter');
  assert.strictEqual((await launched()).name, 'After.zip'); await closeEmu();
  await c.win.evaluate((l) => panels[0].load(l), c.left); await c.to('outer.zip'); await c.keys('Enter');
  await until('in the outer one', async () => (await c.names(0)).includes('Inner.zip'));
  await c.to('Inner.zip'); q = await c.opens('Enter'); await c.closes(q, 'Enter');
  assert.strictEqual((await launched()).name, 'Inner.zip'); await closeEmu();
  await c.win.evaluate((l) => panels[0].load(l), c.left);
});

test('the Amiga: the window before the start lets choose the system ROM, and the game keeps it', async () => {
  const dir = c.dir({ 'kick13.rom': 'k' });
  await c.win.evaluate(async () => { await pluginsLoad(true); store.set('pluginKeysOff2', pluginState.map((p) => p.id).filter((x) => x !== 'amiga')); store.set('pluginRoms', {}); });
  await c.files({ 'war.adf': 'a', 'other.adf': 'b' });
  const start = async (id) => { await c.keys('Enter'); const q = await c.sees(/System ROM/); const was = await q.locator('[name=plgrom]:checked').getAttribute('value'); if (process.env.ROM_SHOT && !id) await q.screenshot({ path: process.env.ROM_SHOT }); if (id !== undefined) await q.locator(`[name=plgrom][value="${id}"]`).check(); await c.closes(q, 'Enter'); return was; };
  const got = async () => { const l = await launched(); await closeEmu(); return [l.rom, !!l.bios, l.options.puae_model]; };
  await c.to('war.adf');
  assert.strictEqual(await start(''), ''); assert.deepStrictEqual(await got(), ['', false, 'A500']);
  assert.strictEqual(await start('aros'), ''); assert.deepStrictEqual(await got(), ['aros', false, 'A500']);
  assert.strictEqual(await start('A500'), 'aros'); assert.deepStrictEqual(await got(), ['A500', false, 'A500']);
  await c.to('other.adf'); assert.strictEqual(await start(), ''); assert.deepStrictEqual(await got(), ['', false, 'A500']); // only for the one game
  await answers({ canceled: true, filePaths: [] }, { canceled: false, filePaths: [path.join(dir, 'kick13.rom')] });
  await c.keys('Enter'); const q = await c.sees(/System ROM/); await q.locator('[name=plgrom][value="file"]').check(); await q.locator('.primary').click();
  await until('asked', async () => (await asked()).length === 1); assert.ok(await q.locator('[name=plgrom]').first().isVisible()); // no file: the window stays
  await c.closes(q, 'Enter'); assert.deepStrictEqual(await got(), ['', true, 'A500']);
  await c.keys('Enter'); const e = await c.sees(/System ROM/); assert.match(await e.locator('.plg-rom').textContent(), /Automatic: kick13\.rom \(your own file\)/); await c.closes(e, 'Escape');
  await c.call('pluginsBios', { id: 'amiga', name: 'kick34005.A500', file: '' });
  await c.win.evaluate(async () => { store.set('pluginRoms', {}); await pluginsLoad(false); store.set('pluginKeysOff2', pluginState.map((p) => p.id)); });
});

test('BIOS files: chosen on the page, asked for when a game needs one; the model of the Amiga', async () => {
  const dir = c.dir({ 'kick.rom': 'k', 'empty.rom': '' }), yes = (n) => ({ canceled: false, filePaths: [path.join(dir, n)] });
  await answers(yes('kick.rom'), { canceled: true, filePaths: [] }, yes('empty.rom'));
  const d = await page();
  const slot = d.locator('.plg-bios[data-id="amiga"][data-bios]').first();
  await slot.locator('.plg-bsel').click(); await until('chosen', async () => /✓ kick\.rom/.test(await slot.textContent()));
  await slot.locator('.plg-bclr').click(); await until('cleared', async () => /free KickSlopStart instead/.test(await slot.textContent()));
  await slot.locator('.plg-bsel').click(); await until('asked twice', async () => (await asked()).length === 2);
  await message(await c.opens(() => slot.locator('.plg-bsel').click()), /not a BIOS file/);
  await d.locator('.plg-model').selectOption('A1200');
  await until('the model is kept', async () => (await c.call('pluginsList', {})).plugins.find((p) => p.id === 'amiga').machine === 'A1200');
  await d.locator('.plg-row[data-id="msx"] .plg-run').click(); // Start BASIC
  assert.deepStrictEqual((await launched()).files, []); await closeEmu();
  await c.closes(d, 'Escape');
  await put('nes', { version: '9.1.0', bios: { nes: 'need.rom' }, biosNeeded: ['nes'] });
  await forget(); await c.files({ 'a.nes': 'one' }); await c.to('a.nes');
  await answers({ canceled: true, filePaths: [] }, yes('kick.rom'));
  await c.keys('Enter');
  await c.closes(await c.sees(/needs a BIOS/), 'Enter');
  await until('asked', async () => (await asked()).length === 1);
  await c.keys('Enter'); await c.closes(await c.sees(/needs a BIOS/), 'Enter');
  assert.ok((await launched()).bios); await closeEmu();
});

test('files that were written in the emulator are offered when its window closes', async () => {
  await c.files({ 'p.bas': '10 REM\r\n' });
  const start = async () => { await c.to('p.bas'); await c.keys('Enter'); await launched(); };
  const close = () => main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => /^emu:/.test(w.webContents.getURL())).close());
  await start();
  await emuWindow().evaluate(() => { window.changes = [{ name: 'p.bas', data: new TextEncoder().encode('20 END'), replaces: true }]; });
  await answers({ response: 2 }); await close(); await until('asked', async () => (await asked()).length === 1);
  assert.ok(emuWindow(), 'Cancel: the game goes on');
  await answers({ response: 0 }); await close(); await until('closed', () => !emuWindow());
  assert.strictEqual(fs.readFileSync(path.join(c.left, 'p.bas'), 'utf8'), '20 END');
  await start();
  await emuWindow().evaluate(() => { window.emuChanges = () => { throw new Error('broken'); }; });
  await answers({ response: 1 }); await close(); await until('asked', async () => (await asked()).length === 1); assert.ok(emuWindow());
  // the plugin is removed while its window is open: no Cancel then
  assert.strictEqual((await c.call('pluginsRemove', { id: 'msx' })).error, undefined);
  await until('closed', () => !emuWindow());
  assert.match((await c.call('pluginsRun', { id: 'msx', file: '' })).error, /not installed/);
  assert.match((await c.call('pluginsRun', { id: 'nes', file: '' })).error, /Not a file/);
  assert.match((await c.call('pluginsRun', { id: 'nes', file: c.left })).error, /Not a file/);
  assert.ok((await c.call('pluginsBios', { id: 'msx', name: 'x', file: '' })).error);
  for (const f of ['pluginsIsMsxRom', 'pluginsIsSegaRom', 'pluginsIsMsxBasic', 'pluginsIsArcade', 'pluginsIsDos']) assert.strictEqual(await c.call(f, { file: path.join(c.left, 'none.com') }), false, f);
  assert.deepStrictEqual(await c.call('pluginsByContent', { file: 'none', list: [{ id: 'q' }] }), ['q']);
});
