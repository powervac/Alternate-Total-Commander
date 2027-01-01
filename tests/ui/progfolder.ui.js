'use strict';
// Configuration > Program folder: what it shows, a folder that is refused, and a move that starts only after the question. (The move itself: tests/datafolder.test.js)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

test('the page Program folder', async () => {
  const c = await Commander.start();
  try {
    const profile = path.join(c.home, 'profile');
    const page = async () => { const w = await c.opens(() => c.win.evaluate(() => { openConfig('folder'); })); await w.locator('.pf-data', { hasText: /./ }).waitFor(); return w; };
    let w = await page();
    assert.strictEqual(await w.locator('.pf-data').textContent(), profile);
    assert.ok(await w.locator('.pf-move').isEnabled());
    assert.match((await c.call('programMove', path.join(profile, 'x'))).error, /belongs to the data/);
    await c.closes(w, 'Escape');
    await c.fake({ programFolder: { exe: 'D:\\old\\a.exe', data: 'D:\\old\\Commander-data', whole: true }, openFileDialog: 'D:\\new', programCheck: { error: '' }, programMove: { error: 'There is not enough space on this disk.' } }, async () => {
      w = await page();
      assert.ok(!(await w.locator('.pf-ask').isVisible()));
      await w.locator('.pf-move').click();
      await same(() => w.locator('.pf-to').textContent(), 'D:\\new');
      assert.match(await w.locator('.pf-what').textContent(), /^The program, its settings/);
      await w.locator('.pf-no').click();
      await same(() => w.locator('.pf-ask').isVisible(), false);
      await w.locator('.pf-move').click();
      await w.locator('.pf-go').click();
      await same(() => w.locator('.pf-state').textContent(), 'There is not enough space on this disk.');
      await c.closes(w, 'Escape');
    });
    await c.fake({ programFolder: { exe: 'D:\\old\\a.exe', data: 'D:\\old\\Commander-data', whole: true }, openFileDialog: 'D:\\old', programCheck: { error: 'The program is in this folder already.' } }, async () => {
      w = await page();
      await w.locator('.pf-move').click();
      await same(() => w.locator('.pf-state').textContent(), 'The program is in this folder already.');
      assert.ok(!(await w.locator('.pf-ask').isVisible()));
      await c.closes(w, 'Escape');
    });
    // the data came from another folder: the saved paths of files in there follow, others stay
    await c.win.evaluate(() => { localStorage.setItem('moveTest', JSON.stringify({ key: 'X:\\old\\ssh-keys\\k', other: 'X:\\older\\k' })); });
    await c.app.evaluate(({ ipcMain }) => { ipcMain.removeAllListeners('program:moved'); ipcMain.on('program:moved', (e) => { e.returnValue = { from: 'X:\\old', to: 'Y:\\new' }; }); });
    await c.win.reload();
    await same(() => c.win.evaluate(() => JSON.parse(localStorage.getItem('moveTest'))), { key: 'Y:\\new\\ssh-keys\\k', other: 'X:\\older\\k' });
    assert.deepStrictEqual(c.errors, []);
  } finally { await c.end(); }
});

test('the data go to another folder and are used there, the old folder has only a note', async () => {
  let to, home;
  const c = await Commander.start({ env: { get COMMANDER_MOVE() { return JSON.stringify({ to, pid: 99999999 }); } }, prepare: (h) => {
    home = h;
    to = path.join(h, 'new place');
    fs.mkdirSync(path.join(h, 'profile', 'faces'), { recursive: true });
    fs.writeFileSync(path.join(h, 'profile', 'faces', 'marker'), 'names');
  } });
  try {
    const data = path.join(to, 'Commander-data');
    assert.strictEqual((await c.call('programFolder')).data, data);
    assert.strictEqual(fs.readFileSync(path.join(data, 'faces', 'marker'), 'utf8'), 'names');
    await until('the old data are gone', () => fs.readdirSync(path.join(home, 'profile')).join() === 'folder.json');
    assert.match((await c.call('programCheck', to)).error, /in this folder already/);
    assert.deepStrictEqual(c.errors, []);
  } finally { await c.end(); }
});
