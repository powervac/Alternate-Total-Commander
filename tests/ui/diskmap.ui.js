'use strict';
// Disk Usage Map: the window, the map of a folder, going to a file, viewing and deleting it from there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

const big = (n) => Buffer.alloc(n * 1024, 65);
let c, w;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors, []));

const text = (s) => w.locator(s).textContent();
const list = () => w.locator('.dm-row span').allTextContents();
const settled = () => until('the end of the scan', () => w.evaluate(() => document.querySelector('.dm-bar').style.visibility === 'hidden' && document.querySelectorAll('.dm-row').length > 0));
/** the middle of the map */
const middle = async () => { const b = await w.locator('.dm-map').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

test('a folder is read and shown', async () => {
  await c.files({ 'film.mkv': big(300), 'note.txt': big(40), pics: { 'a.jpg': big(200), 'b.jpg': big(100) } });
  w = await c.opens(() => c.menu('Commands', 'Disk Usage Map...'));
  await until('the hint', async () => /Choose one or several disks/.test(await text('.dm-empty')));
  assert.ok(await w.locator('.dm-disks input').count() > 0, 'the disks');
  await w.evaluate(() => document.querySelectorAll('.dm-disks input').forEach((x) => { x.checked = false; }));
  await w.locator('.dm-go').click();
  await same(() => text('.dm-ask .dlg-text'), 'Choose at least one disk or folder.');
  await w.keyboard.press('Enter');
  await w.locator('.dm-folder').fill(c.left + 'no');
  await w.locator('.dm-folder').press('Enter');
  await same(() => text('.dm-ask .dlg-text'), 'Not found: ' + c.left + 'no');
  await w.keyboard.press('Escape');
  await w.locator('.dm-folder').fill(c.left);
  await w.locator('.dm-folder').press('Enter');
  await settled();
  assert.deepStrictEqual(await list(), ['film.mkv', 'a.jpg', 'b.jpg', 'note.txt']);
  assert.match(await text('.dm-state'), /^4 files, 6\d\d KB$/);
  assert.match(await text('.dm-kind[data-k="1"]'), /Pictures300 KB47 %/);
});

test('the mouse: what a tile is, a folder larger and back, one kind', async () => {
  const [x, y] = await middle(), b = await w.locator('.dm-map').boundingBox();
  await w.mouse.move(b.x + 40, y);
  await until('the name', async () => /film\.mkv.*Video/.test(await text('.dm-tip')));
  await w.mouse.click(b.x + 40, y);
  await until('the chosen file', async () => (await text('.dm-sel')).startsWith(path.join(c.left, 'film.mkv')));
  await w.mouse.dblclick(b.x + b.width - 60, b.y + 40);
  await same(() => text('.dm-crumbs a.on'), 'pics');
  assert.deepStrictEqual(await list(), ['a.jpg', 'b.jpg']);
  await w.keyboard.press('Backspace');
  await same(list, ['film.mkv', 'a.jpg', 'b.jpg', 'note.txt']);
  await w.locator('.dm-kind[data-k="1"]').click();
  await same(list, ['a.jpg', 'b.jpg']);
  await w.locator('.dm-kind[data-k="1"]').click();
  await same(list, ['film.mkv', 'a.jpg', 'b.jpg', 'note.txt']);
  assert.ok(x > 0);
});

test('the keys: go to the file, view it, delete it', async () => {
  await w.locator('.dm-list').focus();
  await w.keyboard.press('Home');
  await w.keyboard.press('ArrowDown');
  await until('a.jpg', async () => /a\.jpg/.test(await text('.dm-sel')));
  await w.keyboard.press('Enter');
  await until('the panel', async () => (await c.cursor()) === 'a.jpg');
  await w.keyboard.press('End');
  await until('note.txt', async () => /note\.txt/.test(await text('.dm-sel')));
  await w.keyboard.press('F3');
  await c.win.locator('.viewer').waitFor();
  await c.win.keyboard.press('Escape');
  await w.keyboard.press('Delete');
  await until('the question', async () => /note\.txt/.test(await text('.dm-ask .dlg-text')));
  await w.keyboard.press('Escape');
  assert.ok(fs.existsSync(path.join(c.left, 'note.txt')));
  await w.keyboard.press('Delete');
  await w.locator('.dm-ask').waitFor();
  await w.keyboard.press('Enter');
  await same(list, ['film.mkv', 'a.jpg', 'b.jpg']);
  assert.ok(!fs.existsSync(path.join(c.left, 'note.txt')));
  assert.ok(fs.readdirSync(c.trash).some((n) => /note/.test(n)), 'it is in the bin');
});

test('opened again, the last map is still there', async () => {
  await c.closes(w, 'Escape');
  w = await c.opens(() => c.win.evaluate(() => { openDiskMap(); }));
  await same(list, ['film.mkv', 'a.jpg', 'b.jpg']);
  await c.closes(w, () => w.locator('.dm-close').click());
});
