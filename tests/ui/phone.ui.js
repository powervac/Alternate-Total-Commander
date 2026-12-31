'use strict';
// A phone on a USB cable: chosen in the drive list, then the usual keys. The phone is a folder (tests/helpers/fakephone.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

const PHONE = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-uiphone-'));
const card = (...p) => path.join(PHONE, 'Internal storage', ...p);
let c;
test.before(async () => {
  fs.mkdirSync(card('DCIM'), { recursive: true });
  fs.writeFileSync(card('DCIM', 'photo.txt'), 'from the phone');
  c = await Commander.start({ env: { COMMANDER_PHONE_HELPER: path.join(__dirname, '..', 'helpers', 'fakephone.js'), COMMANDER_FAKE_PHONE: PHONE } });
});
test.after(async () => { if (c) await c.end(); fs.rmSync(PHONE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const where = () => c.win.evaluate(() => panels[0].rem && panels[0].rem.type + ' ' + panels[0].rem.path);
const row = () => c.win.locator('.drivemenu .it', { hasText: 'Test Phone' });
const shows = (i, name) => until(name + ' in the panel', async () => (await c.names(i)).includes(name));

test('the phone is in the drive list; copy, new folder, rename, delete with the usual keys', async () => {
  await c.files({}, { 'local.txt': 'from here' });
  await c.keys('Alt+F1');
  await row().waitFor();
  await row().dispatchEvent('mousedown');
  await until('the phone is open', async () => (await where()) === 'phone /Internal storage');
  await shows(0, '[DCIM]');
  assert.match(await c.win.locator('#p0').textContent(), /Phone/);
  await c.to('[DCIM]');
  await c.keys('Enter');
  await shows(0, 'photo.txt');
  // to this computer
  await c.to('photo.txt');
  await c.closes(await c.opens('F5'), 'Enter');
  await same(() => fs.existsSync(path.join(c.right, 'photo.txt')) && fs.readFileSync(path.join(c.right, 'photo.txt'), 'utf8'), 'from the phone', 'copied from the phone');
  // to the phone
  await c.keys('Tab');
  await shows(1, 'photo.txt');
  await c.to('local.txt');
  await c.closes(await c.opens('F5'), 'Enter');
  await same(() => fs.existsSync(card('DCIM', 'local.txt')) && fs.readFileSync(card('DCIM', 'local.txt'), 'utf8'), 'from here', 'copied to the phone');
  await c.keys('Tab');
  await shows(0, 'local.txt');
  // a folder
  let d = await c.opens('F7');
  await d.locator('input').first().fill('made');
  await c.closes(d, 'Enter');
  await until('the folder', () => fs.existsSync(card('DCIM', 'made')));
  await shows(0, '[made]');
  // delete: the question names the phone
  await c.to('[made]');
  d = await c.opens('F8');
  assert.match(await d.locator('.dlg').textContent(), /from the phone/);
  await c.closes(d, 'Enter');
  await until('deleted', () => !fs.existsSync(card('DCIM', 'made')));
});

test('an unplugged phone tells what to do and works again when it is back', async () => {
  fs.writeFileSync(path.join(PHONE, 'unplugged'), '');
  const d = await c.opens('Control+r');
  assert.match(await d.locator('.dlg').textContent(), /choose "File transfer"/);
  await c.closes(d, 'Enter');
  fs.rmSync(path.join(PHONE, 'unplugged'));
  fs.writeFileSync(card('DCIM', 'later.txt'), 'x');
  await c.keys('Control+r');
  await shows(0, 'later.txt');
});

test('a phone that is taken away disappears from the list', async () => {
  fs.renameSync(PHONE, PHONE + '-away');
  try {
    await c.keys('Alt+F1');
    await until('the phone is gone', async () => (await c.win.locator('.drivemenu').count()) === 1 && (await row().count()) === 0);
    await c.keys('Escape');
  } finally { fs.renameSync(PHONE + '-away', PHONE); }
});
