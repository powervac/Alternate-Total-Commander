'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const ls = (dir) => fs.readdirSync(dir).sort();

test('F5 copies the file under the cursor into the other panel', async () => {
  await c.files({ 'one.txt': 'first', 'two.txt': 'second' });
  await c.to('one.txt');
  const d = await c.opens('F5');
  assert.match(await d.locator('.dlg-text').first().textContent(), /Copy "one\.txt" to:/);
  assert.strictEqual(await d.locator('.dlg-input').inputValue(), path.join(c.right, '*.*'));
  await c.closes(d, 'Enter');
  await same(() => c.names(1), ['[..]', 'one.txt'], 'the panel shows the copy');
  assert.strictEqual(read(c.right, 'one.txt'), 'first');
  assert.deepStrictEqual(ls(c.left), ['one.txt', 'two.txt']);
});

test('F5 copies selected files and folders with everything in them', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2', 'three.txt': '3', sub: { 'x.txt': 'x', more: { 'y.txt': 'y' } } });
  await c.to('[sub]');
  await c.keys('Insert', 'Insert');
  const d = await c.opens('F5');
  assert.match(await d.locator('.dlg-text').first().textContent(), /Copy 2 file\(s\)/);
  await c.closes(d, 'Enter');
  await same(() => c.names(1), ['[..]', '[sub]', 'one.txt'], 'the panel shows the copies');
  assert.strictEqual(read(c.right, 'sub', 'more', 'y.txt'), 'y');
});

test('Escape in the copy dialog copies nothing', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2' });
  await c.to('one.txt');
  await c.closes(await c.opens('F5'), 'Escape');
  await c.to('two.txt'); // a copy made after it: when that one is there, the first would be there too
  await c.closes(await c.opens('F5'), 'Enter');
  await same(() => c.names(1), ['[..]', 'two.txt'], 'only the second copy');
  assert.deepStrictEqual(ls(c.right), ['two.txt']);
});

test('an existing file is overwritten only when the user says so', async () => {
  for (const [button, text] of [['Skip existing', 'old'], ['Overwrite', 'new']]) {
    await c.files({ 'one.txt': 'new', 'z-last.txt': 'z' }, { 'one.txt': 'old' });
    await c.keys('ControlOrMeta+a');
    const d = await c.opens('F5');
    const q = await c.opens(() => c.closes(d, 'Enter'));
    assert.match(await q.locator('.dlg-text').first().textContent(), /Already exist in the target folder:\s*one\.txt/);
    await c.closes(q, () => q.locator('button', { hasText: button }).click());
    await same(() => c.names(1), ['[..]', 'one.txt', 'z-last.txt'], 'the file without a conflict is copied'); // so the copying is over
    assert.strictEqual(read(c.right, 'one.txt'), text, button);
  }
});

test('F6 moves a file, also under another name', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2' });
  await c.to('one.txt');
  await c.closes(await c.opens('F6'), 'Enter');
  await same(() => c.names(1), ['[..]', 'one.txt'], 'moved');
  await same(() => c.names(0), ['[..]', 'two.txt'], 'gone here');
  await c.to('two.txt');
  const d = await c.opens('F6');
  await d.locator('.dlg-input').fill(path.join(c.right, 'second.txt'));
  await c.closes(d, 'Enter');
  await same(() => c.names(1), ['[..]', 'one.txt', 'second.txt'], 'moved and renamed');
  assert.deepStrictEqual(ls(c.left), []);
});

test('F2 renames, the cursor stays on the file', async () => {
  await c.files({ 'one.txt': '1', 'zero.txt': '0' });
  await c.to('one.txt');
  const d = await c.opens('F2');
  await d.locator('.dlg-input').fill('renamed.txt');
  await c.closes(d, 'Enter');
  await same(() => c.names(0), ['[..]', 'renamed.txt', 'zero.txt'], 'new name');
  await same(() => c.cursor(), 'renamed.txt', 'cursor');
  assert.strictEqual(read(c.left, 'renamed.txt'), '1');
});

test('F7 makes a folder, also a folder in a folder', async () => {
  await c.files({});
  const d = await c.opens('F7');
  await d.locator('.dlg-input').fill('new/deep');
  await c.closes(d, 'Enter');
  await same(() => c.names(0), ['[..]', '[new]'], 'the folder is shown');
  await same(() => c.cursor(), '[new]', 'cursor');
  assert.ok(fs.statSync(path.join(c.left, 'new', 'deep')).isDirectory());
});

test('F8 asks, No keeps the file, Yes puts it into the Recycle Bin', async () => {
  await c.files({ 'del-me.txt': 'x', 'keep.txt': 'y' });
  await c.to('del-me.txt');
  let d = await c.opens('F8');
  assert.match(await d.locator('.dlg-text').first().textContent(), /Move "del-me\.txt" to the (Recycle Bin|Trash)\?/);
  await c.closes(d, 'Escape');
  assert.deepStrictEqual(ls(c.left), ['del-me.txt', 'keep.txt']);
  d = await c.opens('F8');
  await c.closes(d, 'Enter');
  await same(() => c.names(0), ['[..]', 'keep.txt'], 'the file is gone');
  assert.strictEqual(read(c.trash, 'del-me.txt'), 'x');
});

test('Shift+F8 deletes for good', async () => {
  await c.files({ 'gone.txt': 'x', 'keep.txt': 'y' });
  await c.to('gone.txt');
  const d = await c.opens('Shift+F8');
  assert.match(await d.locator('.dlg-text').first().textContent(), /Permanently delete "gone\.txt"\?/);
  await c.closes(d, 'Enter');
  await same(() => c.names(0), ['[..]', 'keep.txt'], 'the file is gone');
  assert.ok(!fs.existsSync(path.join(c.trash, 'gone.txt')));
});

test('Ctrl+M renames many files', async () => {
  await c.files({ 'a.txt': 'A', 'b.txt': 'B' });
  await c.keys('ControlOrMeta+a');
  const d = await c.opens('ControlOrMeta+m');
  await d.locator('.mr-nm').fill('photo-[C]');
  await d.locator('.mr-start').click();
  await same(() => ls(c.left), ['photo-1.txt', 'photo-2.txt'], 'new names');
  assert.strictEqual(read(c.left, 'photo-1.txt') + read(c.left, 'photo-2.txt'), 'AB');
  if (!d.isClosed()) await c.closes(d, () => d.locator('.mr-close').click());
});
