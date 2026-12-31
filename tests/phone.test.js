'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-phonetest-'));
const PHONE = path.join(tmp, 'phone'), HERE = path.join(tmp, 'here');
process.env.COMMANDER_PHONE_HELPER = path.join(__dirname, 'helpers', 'fakephone.js');
process.env.COMMANDER_FAKE_PHONE = PHONE;
const phone = require('../src/main/phone');
const card = (...p) => path.join(PHONE, 'Internal storage', ...p);
const here = (n) => path.join(HERE, n);
const bytes = async (s) => { const c = []; for await (const x of s) c.push(x); return Buffer.concat(c).toString(); };
let c;

test.before(async () => {
  fs.mkdirSync(card('DCIM'), { recursive: true });
  fs.mkdirSync(HERE);
  fs.writeFileSync(card('DCIM', 'фото 1.jpg'), '0123456789');
  c = new phone.Phonefs();
  await c.connect({ device: 'fake' });
});
test.after(async () => { await c.logout(); phone.stop(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('finds the phone and goes straight into its only storage', async () => {
  assert.deepStrictEqual(await phone.devices(), [{ id: 'fake', name: 'Test Phone' }]);
  assert.strictEqual(c.home, '/Internal storage');
  fs.mkdirSync(path.join(PHONE, 'SD card'));
  const two = new phone.Phonefs();
  await two.connect({ device: 'fake' });
  assert.strictEqual(two.home, '/');
  fs.rmdirSync(path.join(PHONE, 'SD card'));
});

test('lists, copies both ways, renames, deletes', async () => {
  const dir = '/Internal storage/DCIM';
  assert.deepStrictEqual((await c.list(dir)).map((x) => [x.name, x.isDir, x.size]), [['фото 1.jpg', false, 10]]);
  let got = 0;
  await c.download(dir + '/фото 1.jpg', here('a.jpg'), { onData: (n) => { got += n; } });
  assert.strictEqual(fs.readFileSync(here('a.jpg'), 'utf8'), '0123456789');
  assert.strictEqual(got, 10);
  await assert.rejects(c.upload(here('a.jpg'), dir, 'фото 1.jpg', false), /already exists/);
  await c.mkdir(dir, 'new');
  await c.upload(here('a.jpg'), dir + '/new', 'b.jpg', false);
  await c.rename(dir + '/new/b.jpg', 'c.jpg');
  assert.strictEqual(fs.readFileSync(card('DCIM', 'new', 'c.jpg'), 'utf8'), '0123456789');
  await c.remove([dir + '/new']);
  assert.ok(!fs.existsSync(card('DCIM', 'new')));
  await assert.rejects(c.mkdir('/', 'x'), /Open a storage/);
});

test('a copy can be cancelled, the next question still gets its answer', async () => {
  fs.writeFileSync(card('slow.bin'), Buffer.alloc(300000));
  let req;
  const p = c.download('/Internal storage/slow.bin', here('slow.bin'), { onReq: (r) => { req = r; }, onData: () => req.destroy() });
  await assert.rejects(p, (e) => e.code === 'ECANCEL');
  assert.ok((await c.list('/Internal storage')).length >= 2);
  fs.rmSync(card('slow.bin'));
});

test('the player reads ranges of a copy, which is removed afterwards', async () => {
  const p = '/Internal storage/DCIM/фото 1.jpg';
  const all = await c.openDownload(p);
  assert.deepStrictEqual([all.statusCode, all.headers['content-length'], await bytes(all)], [200, '10', '0123456789']);
  const part = await c.openDownload(p, 'bytes=2-4');
  assert.deepStrictEqual([part.statusCode, part.headers['content-range'], await bytes(part)], [206, 'bytes 2-4/10', '234']);
  assert.strictEqual(await bytes(await c.openDownload(p, 'bytes=-3')), '789');
  assert.strictEqual(await bytes(await c.openDownload(p, 'bytes=8-')), '89');
  assert.strictEqual((await c.openDownload(p, 'bytes=50-')).statusCode, 416);
  const dir = c.copy.dir;
  c.dropCopy();
  for (let i = 0; i < 50 && fs.existsSync(dir); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!fs.existsSync(dir));
  await assert.rejects(c.openDownload('/Internal storage/none.mp4'), /Not found on the phone/);
  assert.strictEqual(c.copy, null);
});

test('a locked phone, an unplugged phone, a helper that stops', async () => {
  fs.renameSync(card(), path.join(tmp, 'away'));
  await assert.rejects(new phone.Phonefs().connect({ device: 'fake' }), /Unlock it and choose/);
  fs.renameSync(path.join(tmp, 'away'), card());
  fs.writeFileSync(path.join(PHONE, 'unplugged'), '');
  await assert.rejects(c.list('/'), (e) => e.code === 'EGONE');
  fs.rmSync(path.join(PHONE, 'unplugged'));
  await assert.rejects(c.ask('die'), /helper stopped/);
  assert.strictEqual((await c.list('/')).length, 1, 'a new helper is started');
});

test('the real helper of Windows or macOS starts, lists devices and explains a phone that is not there', { skip: !['win32', 'darwin'].includes(process.platform) }, async () => {
  phone.stop();
  delete process.env.COMMANDER_PHONE_HELPER;
  try {
    assert.ok(Array.isArray(await phone.devices()));
    const x = new phone.Phonefs();
    await assert.rejects(x.connect({ device: process.platform === 'darwin' ? 'usb:0000:0000:nothing' : '\\\\?\\usb#nothing' }), (e) => e.code === 'EGONE' && /File transfer/.test(e.message));
  } finally { phone.stop(); process.env.COMMANDER_PHONE_HELPER = path.join(__dirname, 'helpers', 'fakephone.js'); }
});
