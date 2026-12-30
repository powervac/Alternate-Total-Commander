'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const TREE = { docs: { 'a.txt': 'a', inner: { 'deep.txt': 'd' } }, 'b.txt': 'bb', 'c.md': 'ccc', 'big.bin': Buffer.alloc(5000) };

test('the program starts with two panels, a menu and the function keys', async () => {
  assert.strictEqual(await c.win.title(), 'Alternate Commander');
  assert.strictEqual(await c.win.locator('.panel .colhead').count(), 2);
  assert.ok((await c.win.locator('#menubar .mi').allTextContents()).includes('Files'));
  assert.ok((await c.win.locator('#fkeys button').allTextContents()).includes('F5 Copy'));
});

test('a panel shows the folders first, then the files', async () => {
  await c.files(TREE);
  await same(() => c.names(0), ['[..]', '[docs]', 'b.txt', 'big.bin', 'c.md'], 'left panel');
  await same(() => c.names(1), ['[..]'], 'right panel');
});

test('Enter goes into a folder, Backspace comes back to it', async () => {
  await c.files(TREE);
  await c.to('[docs]');
  await c.keys('Enter');
  await same(() => c.names(0), ['[..]', '[inner]', 'a.txt'], 'inside docs');
  await c.keys('Backspace');
  await same(() => c.names(0), ['[..]', '[docs]', 'b.txt', 'big.bin', 'c.md'], 'back');
  await same(() => c.cursor(), '[docs]', 'the cursor is on the folder that was left');
});

test('Tab goes to the other panel, Ctrl+U swaps them', async () => {
  await c.files(TREE, { 'r.txt': 'r' });
  assert.strictEqual(await c.active(), 0);
  await c.keys('Tab');
  assert.strictEqual(await c.active(), 1);
  await c.keys('Tab', 'ControlOrMeta+u');
  await same(() => c.names(0), ['[..]', 'r.txt'], 'the right folder is on the left');
  await same(() => c.names(1), ['[..]', '[docs]', 'b.txt', 'big.bin', 'c.md'], 'the left folder is on the right');
});

test('Insert selects files, the status line counts them', async () => {
  await c.files(TREE);
  await c.to('b.txt');
  await c.keys('Insert', 'Insert');
  assert.strictEqual(await c.win.locator('#p0 .row.sel').count(), 2);
  assert.strictEqual(await c.cursor(), 'c.md');
  assert.match(await c.text(0), /in 2 \/ 3 file\(s\)/);
  await c.keys('ControlOrMeta+a');
  assert.match(await c.text(0), /in 3 \/ 3 file\(s\)/);
});

test('End and Home go to the last and the first line', async () => {
  await c.files(TREE);
  await c.keys('End');
  assert.strictEqual(await c.cursor(), 'c.md');
  await c.keys('ArrowUp');
  assert.strictEqual(await c.cursor(), 'big.bin');
  await c.keys('Home');
  assert.strictEqual(await c.cursor(), '[..]');
});

test('sorting by size, then by name again', async () => {
  await c.files(TREE);
  await c.win.locator('#p0 .colhead [data-k=size]').click();
  await until('sorted by size', async () => ['b.txt,c.md,big.bin', 'big.bin,c.md,b.txt'].includes((await c.names(0)).slice(-3).join()));
  await c.win.locator('#p0 .colhead [data-k=name]').click();
  await same(async () => (await c.names(0)).slice(-3), ['b.txt', 'big.bin', 'c.md'], 'by name');
});

test('Ctrl+T opens a tab, Ctrl+W closes it', async () => {
  await c.files(TREE);
  const tabs = c.win.locator('#p0 .tabs > *');
  await c.keys('ControlOrMeta+t');
  await same(() => c.win.evaluate(() => window.__commander.panels[0].tabs.length), 2, 'two tabs');
  assert.ok(await tabs.count() >= 2);
  await c.keys('ControlOrMeta+w');
  await same(() => c.win.evaluate(() => window.__commander.panels[0].tabs.length), 1, 'one tab');
});

test('cd in the command line changes the folder', async () => {
  await c.files(TREE);
  await c.win.keyboard.type('cd docs');
  await c.keys('Enter');
  await same(() => c.names(0), ['[..]', '[inner]', 'a.txt'], 'inside docs');
});

test('the folders are the same after the program was started again', async () => {
  await c.files(TREE, { 'r.txt': 'r' });
  await c.to('[docs]');
  await c.keys('Enter');
  await same(() => c.names(0), ['[..]', '[inner]', 'a.txt'], 'inside docs');
  await c.quit();
  await c.launch();
  await same(() => c.names(0), ['[..]', '[inner]', 'a.txt'], 'left after the start');
  await same(() => c.names(1), ['[..]', 'r.txt'], 'right after the start');
  assert.ok((await c.path(0)).includes(path.join('left', 'docs')));
});
