'use strict';
// The editor (F4): encodings, line ends, find and replace, the clipboard, archives and servers, errors, a new file (Shift+F4).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const e = (s) => c.win.locator('.editor ' + s);
const edit = async (name) => { await c.to(name); await c.keys('F4'); await e('.e-ta').waitFor(); };
const gone = () => until('the editor is closed', async () => (await c.win.locator('.editor').count()) === 0);
const pos = (re) => until('the status ' + re, async () => re.test(await e('.e-pos').textContent()));
const saved = () => until('saved', async () => !(await e('.e-name').textContent()).startsWith('*'));
const bytes = (n) => fs.readFileSync(path.join(c.left, n));
const text = () => e('.e-ta').inputValue();

test('encodings and line ends are kept or changed', async () => {
  await c.files({ 'a.txt': 'one\ntwo', 'b.txt': '\ufeffbom\r\nx', 'c.txt': Buffer.from([0xcf, 0xf0, 0xe8]), 'd.txt': Buffer.from('\ufeffwide', 'utf16le'), 'n.txt': '' });
  await edit('a.txt'); assert.strictEqual(await e('.e-eol').textContent(), 'LF'); await e('.e-eol').click(); assert.strictEqual(await e('.e-eol').textContent(), 'CRLF');
  for (const [enc, want] of [['utf-8-bom', Buffer.from('\ufeffone\r\ntwo')], ['utf-16le', Buffer.from('\ufeffone\r\ntwo', 'utf16le')], ['utf-16be', Buffer.from('\ufeffone\r\ntwo', 'utf16le').swap16()], ['ibm866', Buffer.from('one\r\ntwo')], ['utf-8', Buffer.from('one\r\ntwo')]]) {
    if (!(await e('.e-name').textContent()).startsWith('*')) { await e('.e-ta').press('End'); await c.win.keyboard.type('!'); await c.keys('Backspace'); }
    await e('.e-enc').selectOption(enc); await e('.e-save').click(); await saved(); assert.deepStrictEqual(bytes('a.txt'), want, enc);
  }
  await e('.e-x').click(); await gone();
  await edit('b.txt'); assert.deepStrictEqual([await e('.e-enc').inputValue(), await e('.e-eol').textContent()], ['utf-8-bom', 'CRLF']); await c.keys('Escape'); await gone();
  await edit('c.txt'); assert.strictEqual(await text(), 'При'); await e('.e-enc').selectOption('windows-1252'); assert.strictEqual(await text(), 'Ïðè'); await e('.e-enc').selectOption('windows-1251');
  await e('.e-ta').press('End'); await c.win.keyboard.type('в€日');
  let w = await c.opens('Control+s'); assert.match(await w.locator('.dlg').textContent(), /1 character\(s\).*Windows-1251/s); await c.closes(w, 'Escape'); assert.strictEqual(bytes('c.txt').length, 3);
  w = await c.opens('Control+s'); await c.closes(w, () => w.getByText('Save with "?"').click()); await saved(); assert.deepStrictEqual(bytes('c.txt'), Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0x88, 63]));
  await c.win.keyboard.type('.'); await c.closes(await c.opens('Control+s'), 'Enter'); await saved(); assert.strictEqual(bytes('c.txt').toString(), 'Прив€日.'); await c.keys('Escape'); await gone();
  await edit('d.txt'); assert.match(await text(), /wide/); await c.keys('Escape'); await gone();
  await edit('n.txt'); assert.strictEqual(await e('.e-eol').textContent(), 'CRLF'); await c.keys('Escape'); await gone();
});

test('find, replace, go to a line, the clipboard', async () => {
  await c.files({ 'a.txt': Array.from({ length: 200 }, (_, i) => `row ${i} Abc`).join('\n') });
  await edit('a.txt'); const sel = () => e('.e-ta').evaluate((x) => x.value.slice(0, x.selectionStart).split('\n').length + ':' + x.value.slice(x.selectionStart, x.selectionEnd));
  await e('.e-next').click(); await e('.e-rep').click(); await e('.e-all').click(); // nothing to find
  await c.keys('Control+f'); await e('.e-find').fill('abc'); await c.keys('Enter'); assert.strictEqual(await sel(), '1:Abc'); await c.keys('Shift+Enter'); assert.strictEqual(await sel(), '200:Abc'); await c.keys('Escape', 'F3'); assert.strictEqual(await sel(), '1:Abc'); await c.keys('F3', 'Shift+F3'); assert.strictEqual(await sel(), '1:Abc');
  await e('.e-case').check(); await e('.e-next').click(); await pos(/Not found: abc/); await e('.e-all').click(); await pos(/Not found/); await e('.e-find').fill('Abc'); await e('.e-ta').focus(); await c.keys('Control+Home', 'F3');
  await c.keys('Control+h'); await e('.e-repl').fill('Z'); await c.keys('Enter'); assert.match(await text(), /^row 0 Z\n/); await e('.e-case').uncheck(); await e('.e-find').fill('abc'); await e('.e-rep').click(); assert.match(await text(), /row 1 Z\n/); await e('.e-all').click(); await pos(/198 replaced/);
  await e('.e-ta').focus();
  const line = async (v, key) => { const w = await c.opens('Control+g'); await w.locator('.dlg-input').fill(v); await c.closes(w, key); };
  await line('50', 'Enter'); await pos(/Ln 50, Col 1/); await line('x', 'Enter'); await line('7', 'Escape'); await pos(/Ln 50/); await line('999', 'Enter'); await pos(/Ln 200/);
  await c.keys('Tab'); assert.match(await text(), /\n\trow 199/);
  await c.keys('Control+c', 'Shift+Home', 'Control+c', 'Control+x', 'Control+v', 'Control+v'); assert.match(await text(), /\n\t\trow 199/);
  await c.fake({ clipRead: '' }, async () => { await c.keys('Control+v'); }); assert.match(await text(), /\n\t\trow 199/);
  // a page where the command for typing does not work
  await c.win.evaluate(() => { document.execCommand = () => false; }); await c.keys('Tab', 'Shift+Home', 'Control+x', 'Control+v'); assert.match(await text(), /\n\t\t\trow 199/); await c.win.evaluate(() => { delete document.execCommand; });
  await c.closes(await c.opens('Escape'), 'Escape'); const w = await c.opens('Escape'); await c.closes(w, () => w.getByText("Don't save").click()); await gone();
  assert.match(bytes('a.txt').toString(), /^row 0 Abc/);
});

test('what cannot be edited or saved is told', async () => {
  await c.files({ 'a.txt': 'x', 'b.bin': Buffer.from([1, 0, 2]), 'big.txt': 'y', 'ro.txt': 'read only', sub: {} });
  await c.keys('Home', 'F4'); await c.to('[sub]'); await c.keys('F4'); assert.strictEqual(await c.win.locator('.editor').count(), 0);
  await c.fake({ open: ['', 'no program'] }, async () => { await c.to('b.bin'); await c.closes(await c.opens('F4'), 'Escape'); await c.closes(await c.opens('F4'), 'Enter'); await c.closes(await c.opens('F4'), 'Enter'); await c.told(/no program/); });
  await c.fake({ viewRead: [{ error: 'gone' }, { size: 9e6, data: new Uint8Array(1) }] }, async () => { await c.to('a.txt'); await c.keys('F4'); await c.told(/gone/); await c.closes(await c.opens('F4'), 'Escape'); });
  fs.chmodSync(path.join(c.left, 'ro.txt'), 0o444);
  await edit('ro.txt'); await c.win.keyboard.type('!'); await c.closes(await c.opens('Control+s'), 'Escape'); await c.closes(await c.opens('Control+s'), 'Enter'); await saved(); assert.strictEqual(bytes('ro.txt').toString(), '!read only'); fs.chmodSync(path.join(c.left, 'ro.txt'), 0o666);
  await c.fake({ writeFile: { error: 'disk full' } }, async () => { await c.win.keyboard.type('?'); await c.keys('Control+s'); await c.told(/disk full/); await c.closes(await c.opens('Escape'), 'Enter'); await c.told(/disk full/); });
  await c.closes(await c.opens('Escape'), 'Enter'); await gone(); assert.strictEqual(bytes('ro.txt').toString(), '!?read only');
});

test('a file of an archive and of a server is written back', async () => {
  await c.files({ 'a.txt': 'in archive' });
  await c.call('zipPack', { id: 'e', sources: [path.join(c.left, 'a.txt')], archive: path.join(c.left, 'z.zip') });
  await c.archive('z.zip');
  await c.fake({ zipTemp: { error: 'locked' } }, async () => { await c.to('a.txt'); await c.keys('F4'); await c.told(/locked/); });
  await edit('a.txt'); assert.match(await e('.e-info').textContent(), /in archive z\.zip/); await c.win.keyboard.type('changed '); 
  await c.fake({ zipModify: { errors: ['no space'] } }, async () => { await c.keys('Control+s'); await c.told(/no space/); });
  await c.keys('Control+s'); await saved(); await c.keys('Escape'); await gone();
  assert.strictEqual(fs.readFileSync((await c.call('zipTemp', { archive: path.join(c.left, 'z.zip'), inner: '', name: 'a.txt' })).file, 'utf8'), 'changed in archive');
  await c.win.evaluate(() => { panels[0].arc.remote = { id: 'x', path: '/z.zip' }; openEditor(); }); await c.told(/read-only here/); await c.win.evaluate(() => { delete panels[0].arc.remote; });
  await c.fake({ nasTemp: [{ error: 'no way' }, { file: path.join(c.left, 'a.txt') }], nasPut: [{ error: 'refused' }, { ok: true }], nasList: { items: [{ name: 'a.txt', size: 1, mtime: 1 }] } }, async () => {
    const on = (p) => c.win.evaluate((x) => { panels[0].arc = null; panels[0].rem = { id: 'r', name: 'srv', path: x, type: 'nas' }; openEditor(); }, p);
    await on('/'); await on('/f'); await c.told(/no way/); await on('/f'); await e('.e-ta').waitFor(); assert.match(await e('.e-info').textContent(), /on NAS srv/);
    await e('.e-ta').focus(); await c.win.keyboard.type('1'); await c.keys('Control+s'); await c.told(/refused/); await c.keys('Control+s'); await saved(); await c.keys('Escape'); await gone();
  });
  await c.win.evaluate(() => { panels[0].rem = null; });
});

test('Shift+F4 makes a new file', async () => {
  await c.files({ sub: {}, 'old.txt': 'old' });
  const make = async (name) => { const w = await c.opens('Shift+F4'); await w.locator('.dlg-input').fill(name); await c.closes(w, 'Enter'); };
  await c.closes(await c.opens('Shift+F4'), 'Escape'); await make('a?b'); await c.told(/not allowed/); await make('sub'); await c.told(/folder with this name/);
  await make('new.txt'); await e('.e-ta').waitFor(); await c.keys('Escape'); await gone(); assert.strictEqual(bytes('new.txt').length, 0);
  await make('old.txt'); await until('the old text', async () => (await text()) === 'old'); await c.keys('Escape'); await gone();
  await c.fake({ writeFile: { error: 'no right' } }, async () => { await make('n2.txt'); await c.told(/no right/); });
  await c.win.evaluate(() => { panels[0].rem = { id: 'r' }; newFileEdit(); }); await c.told(/not supported/); await c.win.evaluate(() => { panels[0].rem = null; });
  await same(() => c.win.locator('.editor').count(), 0, 'no editor');
});
