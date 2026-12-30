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

for (const kind of ['zip', '7z', 'tar.gz']) {
  test(kind + ': pack with Alt+F5, go in with Enter, copy a file out with F5', async () => {
    await c.files({ 'one.txt': 'text one', sub: { 'two.txt': 'text two' } });
    await c.keys('ControlOrMeta+a');
    await c.to('[sub]');
    if (!(await c.win.locator('#p0 .row.sel').count())) await c.keys('ControlOrMeta+a');
    const d = await c.opens('Alt+F5');
    await d.locator('.pk-name').fill(path.join(c.right, 'packed.' + kind));
    await c.closes(d, () => d.locator('.dlg-btns button.primary').click());
    await same(() => c.names(1), ['[..]', 'packed.' + kind], 'the archive is there');

    await c.keys('Tab');
    await c.to('packed.' + kind);
    await c.keys('Enter');
    await same(() => c.names(1), ['[..]', '[sub]', 'one.txt'], 'inside the archive');
    await c.to('[sub]');
    await c.keys('Enter');
    await same(() => c.names(1), ['[..]', 'two.txt'], 'a folder in the archive');
    await c.to('two.txt');
    await c.closes(await c.opens('F5'), 'Enter');
    await same(() => c.names(0), ['[..]', '[sub]', 'one.txt', 'two.txt'], 'copied out');
    assert.strictEqual(fs.readFileSync(path.join(c.left, 'two.txt'), 'utf8'), 'text two');

    await c.keys('Backspace');
    await same(() => c.names(1), ['[..]', '[sub]', 'one.txt'], 'one folder up');
    await c.keys('Backspace');
    await same(() => c.names(1), ['[..]', 'packed.' + kind], 'out of the archive');
  });
}

test('a file is added to a zip with F5', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2' });
  await c.to('one.txt');
  let d = await c.opens('Alt+F5');
  await d.locator('.pk-name').fill(path.join(c.right, 'x.zip'));
  await c.closes(d, () => d.locator('.dlg-btns button.primary').click());
  await same(() => c.names(1), ['[..]', 'x.zip'], 'packed');
  await c.keys('Tab');
  await c.to('x.zip');
  await c.keys('Enter');
  await same(() => c.names(1), ['[..]', 'one.txt'], 'inside');
  await c.keys('Tab');
  await c.to('two.txt');
  d = await c.opens('F5');
  await c.closes(d, 'Enter');
  await same(() => c.names(1), ['[..]', 'one.txt', 'two.txt'], 'added');
});
