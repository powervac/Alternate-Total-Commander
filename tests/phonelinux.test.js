'use strict';
// Phones on Linux: the program "gio" is played by helpers/fakegio.js; on Linux itself the real gio does the same with a folder of this computer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-phonelinux-'));
const PHONE = path.join(tmp, 'phone'), HERE = path.join(tmp, 'here');
const FAKE = path.join(__dirname, 'helpers', 'fakegio.js');
process.env.COMMANDER_FAKE_PHONE = PHONE;
const phone = require('../src/main/phone');
const { parseVolumes, parseList, parseProgress } = require('../src/main/phonelinux');
const card = (...p) => path.join(PHONE, 'Internal storage', ...p);
const here = (n) => path.join(HERE, n);
const S = '/Internal storage';

test.before(() => { fs.mkdirSync(card(), { recursive: true }); fs.mkdirSync(HERE); });
test.after(() => { delete process.env.COMMANDER_GIO; fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const realGio = process.platform === 'linux' && spawnSync('gio', ['version']).status === 0;
for (const [kind, device, skip] of [['played gio', 'mtp://Test_Phone/', false], ['real gio', pathToFileURL(PHONE).href + '/', !realGio]]) {
  test(`${kind}: lists, copies both ways, renames, deletes`, { skip }, async () => {
    if (kind === 'played gio') process.env.COMMANDER_GIO = FAKE; else delete process.env.COMMANDER_GIO;
    const c = new phone.Phonefs();
    await c.connect({ device });
    assert.strictEqual(c.home, S);
    const dir = S + '/DCIM & 100% #1';
    await c.mkdir(S, 'DCIM & 100% #1');
    await assert.rejects(c.mkdir(S, 'DCIM & 100% #1'), (e) => e.code === 'EEXIST');
    fs.writeFileSync(here('a.jpg'), '0123456789');
    let sent = 0;
    await c.upload(here('a.jpg'), dir, 'фото ą 1.jpg', false, { onData: (n) => { sent += n; } });
    assert.strictEqual(sent, 10);
    const [it] = await c.list(dir);
    assert.deepStrictEqual([it.name, it.isDir, it.size], ['фото ą 1.jpg', false, 10]);
    assert.ok(Math.abs(it.mtime - Date.now()) < 120000);
    let got = 0;
    await c.download(dir + '/фото ą 1.jpg', here('b.jpg'), { onData: (n) => { got += n; } });
    assert.deepStrictEqual([fs.readFileSync(here('b.jpg'), 'utf8'), got], ['0123456789', 10]);
    await assert.rejects(c.upload(here('a.jpg'), dir, 'фото ą 1.jpg', false), /already exists/);
    fs.writeFileSync(here('a.jpg'), 'new');
    await c.upload(here('a.jpg'), dir, 'фото ą 1.jpg', true);
    assert.deepStrictEqual((await c.list(dir)).map((x) => [x.name, x.size]), [['фото ą 1.jpg', 3]], 'replaced, nothing left beside it');
    fs.writeFileSync(here('empty'), '');
    await c.upload(here('empty'), dir, '-empty', false);
    await c.download(dir + '/-empty', here('empty2'));
    assert.strictEqual(fs.statSync(here('empty2')).size, 0);
    await assert.rejects(c.rename(dir + '/-empty', 'фото ą 1.jpg'), (e) => e.code === 'EEXIST');
    await c.rename(dir + '/-empty', '-other');
    await c.mkdir(dir, 'in');
    await c.upload(here('a.jpg'), dir + '/in', 'c.jpg', false);
    await assert.rejects(c.upload(here('a.jpg'), dir, 'in', true), (e) => e.code === 'EISDIR');
    await assert.rejects(c.download(dir + '/in', here('x')), (e) => e.code === 'EISDIR');
    await assert.rejects(c.download(dir + '/none', here('x')), (e) => e.code === 'ENOENT');
    await c.remove([dir]);
    assert.ok(!fs.existsSync(card('DCIM & 100% #1')));
    await assert.rejects(c.remove([dir]), (e) => e.code === 'ENOENT');
    for (const p of [c.mkdir('/', 'x'), c.upload(here('a.jpg'), '/', 'x', false), c.rename(S, 'x'), c.remove([S])]) await assert.rejects(p, (e) => e.code === 'EROOT');
    await c.logout();
  });
}

test('finds the phone, mounts it by itself, tells when it is gone', async () => {
  process.env.COMMANDER_GIO = FAKE;
  assert.deepStrictEqual(await phone.devices(), [{ id: 'mtp://Test_Phone/', name: 'Test Phone' }]);
  const c = new phone.Phonefs();
  fs.writeFileSync(path.join(tmp, 'unmounted'), '');
  await c.connect({ device: 'mtp://Test_Phone/' });
  assert.ok(!fs.existsSync(path.join(tmp, 'unmounted')));
  fs.writeFileSync(path.join(tmp, 'unplugged'), '');
  await assert.rejects(c.list('/'), (e) => e.code === 'EGONE' && /Unlock it/.test(e.message));
  fs.rmSync(path.join(tmp, 'unplugged'));
  fs.renameSync(card(), path.join(tmp, 'away'));
  await assert.rejects(new phone.Phonefs().connect({ device: 'mtp://Test_Phone/' }), /Unlock it and choose/);
  fs.renameSync(path.join(tmp, 'away'), card());
  process.env.COMMANDER_GIO = path.join(tmp, 'no-such-program.js');
  assert.deepStrictEqual(await phone.devices(), [], 'a system without gio shows no phones');
  process.env.COMMANDER_GIO = FAKE;
});

test('a cancelled copy leaves nothing behind, a waiting one never starts', async () => {
  const c = new phone.Phonefs();
  await c.connect({ device: 'mtp://Test_Phone/' });
  for (const up of [false, true]) {
    fs.writeFileSync(up ? here('slow.bin') : card('slow.bin'), Buffer.alloc(300000));
    let req, req2;
    const opts = { onReq: (r) => { req = r; }, onData: (n) => { assert.strictEqual(n, 1000); req.destroy(); } };
    const first = up ? c.upload(here('slow.bin'), S, 'slow.bin', false, opts) : c.download(S + '/slow.bin', here('slow.bin'), opts);
    const second = c.download(S + '/slow.bin', here('second.bin'), { onReq: (r) => { req2 = r; } });
    second.catch(() => {});
    req2.destroy();
    await assert.rejects(first, (e) => e.code === 'ECANCEL');
    await assert.rejects(second, (e) => e.code === 'ECANCEL' || up);
    assert.ok(!fs.existsSync(up ? card('slow.bin') : here('slow.bin')) && !fs.existsSync(here('second.bin')));
    fs.rmSync(up ? here('slow.bin') : card('slow.bin'));
  }
});

test('reads what gio prints', () => {
  assert.deepStrictEqual(parseVolumes('Mount(0): Pixel -> mtp://Google_Pixel_123/\n  Type: GDaemonMount\nMount(1): data -> file:///data\n'), [{ id: 'mtp://Google_Pixel_123/', name: 'Pixel' }]);
  assert.deepStrictEqual(parseList('mtp://P/%D1%84\t0\t(directory)\nmtp://P/a%20b.txt\t12\t(regular)\ttime::modified=100\nmtp://P/%FF\t1\t(regular)\nnoise\n'),
    [{ name: 'ф', isDir: true, size: -1, mtime: 0 }, { name: 'a b.txt', isDir: false, size: 12, mtime: 100000 }]);
  assert.strictEqual(parseProgress('Transferred 1.0 kB out of 3.0 MB (1.0 kB/s)\r\x1b[KTransferred 1.5\u00a0MB out of 3.0\u00a0MB (1.5\u00a0MB/s)'), 1500000);
  assert.strictEqual(parseProgress('x'), null);
});
