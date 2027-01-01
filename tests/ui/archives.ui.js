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

test('an archive that is cut into parts opens on any part, like one archive', async () => {
  const cp = require('child_process'), bin = require('7zip-bin').path7za, big = require('crypto').randomBytes(250000);
  await c.files({ 'big.bin': big, sub: { 'two.txt': 'text two' } });
  const make = (name, ...more) => cp.execFileSync(bin, ['a', '-v100k', ...more, path.join(c.right, name), '.'], { cwd: c.left, stdio: 'ignore', windowsHide: true });
  make('x.7z'); make('y.zip'); make('p.7z', '-psecret', '-mhe=on');
  cp.execFileSync(bin, ['a', path.join(c.right, 'z.tar'), '.'], { cwd: c.left, stdio: 'ignore', windowsHide: true });
  cp.execFileSync(bin, ['a', '-v100k', path.join(c.right, 'z.tar.gz'), path.join(c.right, 'z.tar')], { stdio: 'ignore', windowsHide: true }); fs.rmSync(path.join(c.right, 'z.tar'));
  for (const f of fs.readdirSync(c.left)) fs.rmSync(path.join(c.left, f), { recursive: true });
  await c.keys('ControlOrMeta+r', 'Tab', 'ControlOrMeta+r'); await same(async () => (await c.names(1)).includes('x.7z.003'), true, 'the parts are in the panel');
  for (const part of ['x.7z.001', 'x.7z.002', 'y.zip.001', 'y.zip.003', 'z.tar.gz.001', 'z.tar.gz.002']) {
    await c.to(part); await c.keys('Enter'); await same(() => c.names(1), ['[..]', '[sub]', 'big.bin'], 'inside ' + part);
    await c.to('big.bin'); await c.closes(await c.opens('F5'), 'Enter'); await same(() => fs.existsSync(path.join(c.left, 'big.bin')) && fs.readFileSync(path.join(c.left, 'big.bin')).equals(big), true, 'copied out of ' + part); fs.rmSync(path.join(c.left, 'big.bin'));
    await same(() => c.win.evaluate(() => modalCount), 0, 'the progress is gone'); await same(() => c.names(1), ['[..]', '[sub]', 'big.bin'], 'still inside');
    await c.to('[sub]'); await c.keys('Enter'); await same(() => c.names(1), ['[..]', 'two.txt'], 'a folder in it'); await c.keys('Backspace'); await same(() => c.names(1), ['[..]', '[sub]', 'big.bin'], 'up'); await c.keys('Backspace'); await same(async () => (await c.names(1)).includes('x.7z.003'), true, 'back');
  }
  // with a password
  await c.to('p.7z.002'); const w = await c.opens('Enter'); await w.locator('input').fill('secret'); await c.closes(w, 'Enter'); await same(() => c.names(1), ['[..]', '[sub]', 'big.bin'], 'with the password'); await c.keys('Backspace');
  await same(async () => (await c.names(1)).includes('x.7z.003'), true, 'back');
  // Alt+F9 with all parts selected: the archive is unpacked once
  await c.win.evaluate(() => { for (const i of panels[1].items) if (/^x\.7z/.test(i.name)) panels[1].sel.add(i.name); });
  const u = await c.opens('Alt+F9'); assert.match(await u.locator('body').textContent(), /"x\.7z\.001"/); const over = await c.opens(() => u.keyboard.press('Enter').catch(() => {})); await c.closes(over, 'Enter');
  await same(() => fs.existsSync(path.join(c.left, 'sub', 'two.txt')) && fs.readFileSync(path.join(c.left, 'big.bin')).equals(big), true, 'unpacked'); await c.win.evaluate(() => { panels[1].sel.clear(); });
  // a part is missing: said in words, no question for a password
  fs.rmSync(path.join(c.right, 'x.7z.003')); await c.keys('ControlOrMeta+r'); await same(async () => (await c.names(1)).includes('x.7z.003'), false, 'gone');
  await c.to('x.7z.001'); const no = await c.opens('Enter'); assert.match(await no.locator('body').textContent(), /a part of the archive is missing/); await c.closes(no, 'Enter');
  fs.rmSync(path.join(c.right, 'y.zip.003')); await c.to('y.zip.001'); const no2 = await c.opens('Enter'); assert.match(await no2.locator('body').textContent(), /a part of the archive is missing/); await c.closes(no2, 'Enter');
});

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
