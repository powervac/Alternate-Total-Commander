'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

// 0.1.958: a click on the program window hid the dialog behind it, and the program seemed to ignore every key
test('a dialog belongs to the program window, which is dark and leaves its keys to the dialog', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2' });
  await c.to('one.txt');
  const d = await c.opens('F5');
  const owner = await c.app.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows();
    const child = all.find((w) => w.getParentWindow());
    return child ? { parent: child.getParentWindow().getTitle(), modal: child.isModal() } : null;
  });
  assert.deepStrictEqual(owner, { parent: 'Alternate Commander', modal: false });
  assert.strictEqual(await c.win.locator('#dlg-shade').count(), 1, 'dark');
  await c.win.evaluate(() => { const w = dlgStack[0].win; window.fronts = 0; w.focus = () => { window.fronts++; }; }); // the windows of a test never take the real focus
  await c.keys('ArrowDown', 'F8');
  assert.strictEqual(await c.win.evaluate(() => window.fronts), 2, 'every key brings the dialog to the front');
  assert.strictEqual(await c.cursor(), 'one.txt', 'the panel does not move');
  assert.strictEqual(c.app.windows().length, 2, 'no second dialog');
  await c.closes(d, 'Escape');
  await same(() => c.win.locator('#dlg-shade').count(), 0, 'light again');
  await c.keys('ArrowDown');
  assert.strictEqual(await c.cursor(), 'two.txt', 'the keys work again');
});

test('a dialog closed with the X of its window is a Cancel', async () => {
  await c.files({ 'one.txt': '1', 'two.txt': '2' });
  await c.to('one.txt');
  const d = await c.opens('F5');
  await d.close();
  await until('the program is free again', () => c.win.evaluate(() => modalCount === 0));
  await c.to('two.txt');
  await c.closes(await c.opens('F5'), 'Enter');
  await same(() => c.names(1), ['[..]', 'two.txt'], 'only the second copy');
});

test('dialogs can stay inside the program window', async () => {
  await c.files({ 'one.txt': '1' });
  await c.win.evaluate(() => store.set('dlgWindows', false));
  try {
    await c.to('one.txt');
    await c.keys('F5');
    await c.win.locator('#modal-root .dlg-input').waitFor();
    await c.keys('Enter');
    await same(() => c.names(1), ['[..]', 'one.txt'], 'copied');
  } finally {
    await c.win.evaluate(() => store.set('dlgWindows', true));
  }
});

test('Configuration > Emulators lists the emulators', async () => {
  const d = await c.opens(() => c.menu('Configuration', 'Emulators...'));
  assert.strictEqual(await d.locator('.cfg-title').textContent(), 'Emulators');
  const names = d.locator('.plg-row b');
  await until('the list', async () => (await names.count()) > 10);
  const list = (await names.allTextContents()).join('\n');
  for (const n of ['Amiga', 'Atari ST', 'MSX', 'NES']) assert.ok(list.includes(n), n + ' is missing in:\n' + list);
  await c.closes(d, 'Escape');
});

test('Configuration: OK keeps a change, Cancel does not', async () => {
  const get = () => c.win.evaluate(() => store.get('confirmDelete', true));
  for (const [button, after] of [['.cfg-cancel', true], ['.cfg-ok', false]]) {
    const d = await c.opens(() => c.win.evaluate(() => { openConfig('copydelete'); }));
    await d.locator('.cf-confirmDelete').uncheck();
    await c.closes(d, () => d.locator(button).click());
    assert.strictEqual(await get(), after, button);
  }
  await c.win.evaluate(() => store.set('confirmDelete', true));
});

test('F1 opens the help', async () => {
  const d = await c.opens('F1');
  await until('the text', async () => (await d.locator('.help-win h2').count()) > 0);
  assert.ok(await d.locator('.help-win a[data-id]').count() > 5);
  await c.closes(d, 'Escape');
});

test('Alt+F7 finds a file by its name and by its text, and goes to it', async () => {
  await c.files({ a: { 'needle.txt': 'nothing' }, b: { c: { 'other.md': 'the needle is here' } }, 'x.txt': 'x' });
  const f = await c.opens('Alt+F7');
  const rows = f.locator('.s-list .s-row');
  await f.locator('.s-mask').fill('needle*');
  await f.locator('.s-start').click();
  await same(() => rows.count(), 1, 'found by name');
  assert.match(await rows.first().textContent(), /needle/);
  await f.locator('.s-new').click();
  await f.locator('.s-mask').fill('*');
  await f.locator('.s-usetext').check();
  await f.locator('.s-text').fill('needle is');
  await f.locator('.s-start').click();
  await until('found by text', async () => (await rows.count()) === 1 && /other/.test(await rows.first().textContent()));
  await rows.first().click();
  await f.locator('.s-goto').click();
  await same(() => c.names(0), ['[..]', 'other.md'], 'the panel shows the folder of the file');
  await same(() => c.cursor(), 'other.md', 'cursor');
});
