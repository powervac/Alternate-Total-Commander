'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('F3 shows a text, 3 shows it in hex, Escape closes the viewer', async () => {
  await c.files({ 'hello.txt': 'Hello, viewer\nПривет\n' });
  await c.to('hello.txt');
  await c.keys('F3');
  const body = c.win.locator('.viewer .v-body');
  await until('the text', async () => /Hello, viewer/.test(await body.textContent()));
  assert.match(await body.textContent(), /Привет/);
  await c.keys('3');
  await until('the hex view', async () => /48 65 6c 6c 6f/i.test(await body.textContent()));
  await c.keys('Escape');
  await same(() => c.win.locator('.viewer').count(), 0, 'closed');
  await c.keys('Home');
  assert.strictEqual(await c.cursor(), '[..]', 'the keys belong to the panel again');
});

test('F3 shows a picture, n goes to the next file', async () => {
  await c.files({ 'a.png': PNG, 'b.txt': 'next file' });
  await c.to('a.png');
  await c.keys('F3');
  await until('the picture', () => c.win.locator('.viewer .v-body img').evaluate((i) => i.naturalWidth === 1));
  await c.keys('n');
  await until('the next file', async () => /next file/.test(await c.win.locator('.viewer .v-body').textContent()));
  await c.keys('Escape');
  await same(() => c.win.locator('.viewer').count(), 0, 'closed');
});

test('F4 edits a file, Ctrl+S saves it', async () => {
  await c.files({ 'edit.txt': 'old text' });
  await c.to('edit.txt');
  await c.keys('F4');
  const ta = c.win.locator('.editor .e-ta');
  await ta.waitFor();
  assert.strictEqual(await ta.inputValue(), 'old text');
  await ta.fill('new text');
  await c.keys('ControlOrMeta+s');
  await same(() => fs.readFileSync(path.join(c.left, 'edit.txt'), 'utf8'), 'new text', 'saved');
  await same(() => c.win.locator('.editor .e-name').textContent(), 'edit.txt', 'no star: nothing is left to save');
  await c.keys('Escape');
  await same(() => c.win.locator('.editor').count(), 0, 'closed');
});

/** the next renames of files fail this many times, as on Windows while another program reads the file */
const busyRenames = (times) => c.app.evaluate((_e, n) => {
  const p = process.getBuiltinModule('fs').promises;
  const real = global.realRename || (global.realRename = p.rename);
  global.renamesLeft = n;
  p.rename = n ? async (...a) => { if (global.renamesLeft-- > 0) throw Object.assign(new Error('EPERM: busy'), { code: 'EPERM' }); return real(...a); } : real;
}, times);

test('saving waits while another program reads the file; when it never ends, the text stays in the editor', async () => {
  await c.files({ 'edit.txt': 'old' });
  await c.to('edit.txt');
  await c.keys('F4');
  const ta = c.win.locator('.editor .e-ta');
  await ta.waitFor();
  try {
    await busyRenames(3);
    await ta.fill('second');
    await c.keys('ControlOrMeta+s');
    await same(() => onDisk(), 'second', 'saved after some tries');
    await same(() => c.win.locator('.editor .e-name').textContent(), 'edit.txt', 'nothing is left to save');
    await busyRenames(1000);
    await ta.fill('third');
    const w = await c.opens('ControlOrMeta+s');
    assert.match(await w.locator('.dlg').textContent(), /EPERM/);
    await c.closes(w, 'Enter');
    assert.strictEqual(onDisk(), 'second');
    assert.strictEqual(await ta.inputValue(), 'third');
    assert.deepStrictEqual(fs.readdirSync(c.left), ['edit.txt'], 'no temporary file is left');
  } finally { await busyRenames(0); }
  await c.keys('ControlOrMeta+s');
  await same(() => onDisk(), 'third', 'saved when the file is free');
  await same(() => c.win.locator('.editor .e-name').textContent(), 'edit.txt', 'saved');
  await c.keys('Escape');
  await same(() => c.win.locator('.editor').count(), 0, 'closed');
});

/** every save of the editor takes this long, as on a server */
const slowSaves = (ms) => c.app.evaluate(({ ipcMain }, wait) => {
  const real = global.realFileWrite || (global.realFileWrite = ipcMain._invokeHandlers.get('file:write'));
  ipcMain.removeHandler('file:write');
  ipcMain.handle('file:write', wait ? async (...a) => { await new Promise((r) => setTimeout(r, wait)); return real(...a); } : real);
}, ms);
const onDisk = () => fs.readFileSync(path.join(c.left, 'edit.txt'), 'utf8');

test('text typed while the file is saved is not lost', async () => {
  await slowSaves(600);
  try {
    await c.files({ 'edit.txt': 'old' });
    await c.to('edit.txt');
    await c.keys('F4');
    const ta = c.win.locator('.editor .e-ta'), name = () => c.win.locator('.editor .e-name').textContent();
    await ta.fill('one');
    await c.keys('ControlOrMeta+s', 'End');
    await c.win.keyboard.type(' two');
    await same(onDisk, 'one', 'the first save');
    await c.win.waitForFunction(() => document.activeElement === document.querySelector('.editor .e-ta'));
    await new Promise((r) => setTimeout(r, 200)); // the save is over in the page too
    assert.strictEqual(await name(), '* edit.txt', 'the rest is not saved yet');
    // closing asks for it, and Save writes it
    const d = await c.opens('Escape');
    await c.closes(d, 'Enter');
    await same(() => c.win.locator('.editor').count(), 0, 'closed');
    assert.strictEqual(onDisk(), 'one two');
  } finally { await slowSaves(0); }
});

test('Escape right after Ctrl+S waits for the save and asks nothing; two saves end with the newer text', async () => {
  await slowSaves(400);
  try {
    await c.files({ 'edit.txt': 'old' });
    await c.to('edit.txt');
    await c.keys('F4');
    await c.win.locator('.editor .e-ta').fill('one');
    await c.keys('ControlOrMeta+s', 'End');
    await c.win.keyboard.type(' two');
    await c.keys('ControlOrMeta+s', 'Escape', 'Escape');
    await same(() => c.win.locator('.editor').count(), 0, 'closed');
    assert.strictEqual(c.app.windows().length, 1, 'no question');
    assert.strictEqual(onDisk(), 'one two');
    assert.strictEqual(await c.win.evaluate(() => modalCount), 0, 'the panels are free');
  } finally { await slowSaves(0); }
});

test('the editor asks before changes are thrown away', async () => {
  await c.files({ 'edit.txt': 'old text' });
  await c.to('edit.txt');
  await c.keys('F4');
  await c.win.locator('.editor .e-ta').fill('changed');
  const d = await c.opens('Escape');
  assert.match(await d.locator('.dlg-text').first().textContent(), /Save changes to "edit\.txt"\?/);
  await c.closes(d, 'Escape');
  assert.strictEqual(await c.win.locator('.editor').count(), 1, 'Cancel keeps the editor open');
  const again = await c.opens('Escape');
  await c.closes(again, () => again.locator('button', { hasText: /^(No|Don't save|Discard)/ }).click());
  await same(() => c.win.locator('.editor').count(), 0, 'closed');
  assert.strictEqual(fs.readFileSync(path.join(c.left, 'edit.txt'), 'utf8'), 'old text');
});
