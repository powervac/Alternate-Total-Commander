'use strict';
// An archive on a server is read in parts (src/main/remotearc.js): the same list and the same files as from a whole copy, but little is fetched.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const yauzl = require('yauzl');
const seven = require('../src/main/sevenzip');
const { RemoteArc, makeHoles } = require('../src/main/remotearc');
const { rar4, rar5 } = require('./helpers/rarfile');

const MB = 1024 * 1024;
let dir, src, no = 0;
const LONG = 'deep/' + 'a-very-long-name-of-a-folder/'.repeat(5) + 'файл.bin';
const FILES = { 'big1.bin': 3 * MB, 'sub/big2.bin': 3 * MB, 'sub/small.txt': 40, 'last.bin': 3 * MB, [LONG]: 2 * MB };
const bin7 = (...a) => seven.run(a, src);

/** all entries of a zip */
const zipEntries = (f) => new Promise((res, rej) => yauzl.open(f, (e, z) => { if (e) return rej(e); const l = []; z.on('entry', (x) => l.push(x)); z.on('end', () => res(l)); z.on('error', rej); }));
const deps = { zipEntries, names: async (f) => (await seven.list(f)).map((x) => x.name), blocks: seven.blocks };

/** the archive `full` as a server would give it */
async function remote(full, o = {}) {
  const size = fs.statSync(full).size, d = path.join(dir, 'r' + ++no), file = path.join(d, path.basename(full)), asked = [];
  fs.mkdirSync(d);
  await makeHoles(file, size);
  const open = async (range) => {
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range).map(Number);
    asked.push([a, b + 1]);
    if (o.fail && o.fail(asked.length)) throw new Error('gone');
    const s = o.cut && o.cut(asked.length) ? Readable.from([fs.readFileSync(full).subarray(a, a + 1000)]) : fs.createReadStream(full, o.plain ? {} : { start: a, end: b });
    s.statusCode = o.status || (o.plain ? 200 : 206);
    return s;
  };
  return Object.assign(new RemoteArc({ open, size, file, deps }), { asked });
}
const ctx = () => ({ cancel: false, done: 0, total: 0, tick() {} });
const sum = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
const list = async (f) => (/\.zip$/.test(f) ? (await zipEntries(f)).map((x) => [x.fileName, x.uncompressedSize]) : (await seven.list(f)).map((x) => [x.name, x.size]));

/** the list and one file from the parts, compared with the whole archive */
async function same(full, name, limit, o) {
  const r = await remote(full, o);
  await r.list();
  assert.deepEqual(await list(r.file), await list(full), 'the same list');
  const forList = r.fetched;
  assert.ok(forList < limit.list, `the list took ${forList} bytes`);
  const c = ctx(), cost = await r.cost([name]);
  await r.files([name], c);
  assert.ok(r.fetched - forList <= limit.file, `the file took ${r.fetched - forList} bytes`);
  assert.ok(Math.abs(c.total - cost) <= 65536 && c.done >= c.total, `progress ${c.done} of ${c.total}, cost ${cost}`);
  const out = path.join(dir, 'out' + ++no);
  await seven.extract(r.file, [name], out);
  assert.equal(sum(path.join(out, name)), sum(path.join(src, name)), name);
  return r;
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdr-remotearc-'));
  src = path.join(dir, 'src');
  for (const [n, size] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(src, n)), { recursive: true }); fs.writeFileSync(path.join(src, n), crypto.randomBytes(size)); }
});
after(() => { for (const p of ['a.zip', 's.zip', 'a.7z']) seven.setPassword(path.join(dir, p), ''); fs.rmSync(dir, { recursive: true, force: true }); });

const small = { list: 400 * 1024, file: 3.3 * MB };
describe('archives on a server, read in parts', () => {
  for (const [name, args] of [['a.zip', []], ['locked.zip', ['-psecret']], ['a.7z', ['-ms=off']], ['plain.7z', ['-ms=off', '-mhc=off']], ['a.tar', []]]) {
    it(name, async () => {
      const full = path.join(dir, name);
      await bin7('a', '-mx=1', ...(/tar$/.test(name) ? [] : args), full, 'big1.bin', 'sub', 'last.bin', 'deep');
      if (/locked/.test(name)) {
        const r = await remote(full);
        await r.list(); assert.ok(r.fetched < small.list);
        await r.files(['last.bin']); seven.setPassword(r.file, 'secret');
        await seven.extract(r.file, ['last.bin'], path.join(dir, 'locked')); assert.equal(sum(path.join(dir, 'locked', 'last.bin')), sum(path.join(src, 'last.bin')));
        assert.ok(r.fetched < 4 * MB);
      } else for (const n of ['last.bin', 'sub/big2.bin', LONG]) await same(full, n, small);
    });
  }

  it('a folder of an archive: all of it, and not more', async () => {
    const r = await remote(path.join(dir, 'a.zip'));
    await r.files(['sub'], ctx());
    assert.ok(r.fetched < 3.6 * MB, String(r.fetched));
    const out = path.join(dir, 'folder'); await seven.extract(r.file, ['sub'], out);
    for (const n of ['sub/big2.bin', 'sub/small.txt']) assert.equal(sum(path.join(out, n)), sum(path.join(src, n)));
  });

  it('a solid 7z: the whole block', async () => {
    const full = path.join(dir, 'solid.7z');
    await bin7('a', '-mx=1', '-ms=on', full, 'big1.bin', 'sub', 'last.bin');
    await same(full, 'last.bin', { list: small.list, file: 20 * MB });
  });

  it('rar 4 and 5', async () => {
    const data = ['big1.bin', 'sub/big2.bin', 'sub/small.txt', 'last.bin'].map((n) => [n, fs.readFileSync(path.join(src, n))]);
    for (const [n, buf] of [['four.rar', rar4(data)], ['five.rar', rar5(data)]]) {
      const full = path.join(dir, n); fs.writeFileSync(full, buf);
      for (const f of ['last.bin', 'sub/small.txt']) await same(full, f, { list: 500 * 1024, file: 3.3 * MB });
    }
    const solid = path.join(dir, 'solid.rar'); fs.writeFileSync(solid, rar5(data, { solid: true }));
    const r = await remote(solid); await r.files(['sub/small.txt']);
    assert.ok(r.fetched > 5.9 * MB && r.fetched < 7 * MB, 'solid: everything before the file, nothing after it');
  });

  it('cab, gz, bz2, xz: the list only; the file needs the whole archive', async () => {
    const all = ['one.gz', 'one.bz2', 'one.xz'];
    for (const n of all) await bin7('a', path.join(dir, n), 'big1.bin');
    if (process.platform === 'win32') { execFileSync('makecab', ['/D', 'CompressionType=MSZIP', path.join(src, 'big1.bin'), path.join(dir, 'one.cab')], { stdio: 'ignore', windowsHide: true }); all.push('one.cab'); }
    for (const n of all) {
      const full = path.join(dir, n), r = await remote(full);
      await r.list();
      const names = (l) => l.map((x) => x[0]);
      assert.deepEqual(names(await list(r.file)), names(await list(full)), n);
      assert.ok(r.fetched < 300 * 1024, `${n}: ${r.fetched}`);
      await r.files(['big1.bin']); assert.ok(r.complete);
      assert.equal(sum(r.file), sum(full), n);
    }
  });

  it('tar.gz and small archives are fetched whole', async () => {
    fs.writeFileSync(path.join(dir, 'x.tar.gz'), crypto.randomBytes(2 * MB)); fs.writeFileSync(path.join(dir, 'tiny.zip'), crypto.randomBytes(5000));
    for (const n of ['x.tar.gz', 'tiny.zip']) { const r = await remote(path.join(dir, n)); await r.list(); assert.ok(r.complete); assert.equal(sum(r.file), sum(path.join(dir, n))); assert.equal(await r.cost(['x']), 0); }
  });

  it('a server that cannot give parts: the whole archive, correct', async () => {
    const full = path.join(dir, 'a.zip'), r = await remote(full, { plain: true });
    await r.list(ctx());
    assert.ok(r.complete); assert.equal(sum(r.file), sum(full));
  });

  it('an interrupted connection goes on where it stopped; a server that is gone says so; a changed archive too', async () => {
    const full = path.join(dir, 'a.zip');
    const r = await remote(full, { cut: (n) => n % 2 === 1 }); await r.all(); assert.equal(sum(r.file), sum(full));
    await assert.rejects((await remote(full, { fail: () => true })).list(), /gone/);
    await assert.rejects((await remote(full, { status: 416 })).list(), /has changed/);
    const once = await remote(full, { fail: (n) => n < 4 }); await assert.rejects(once.list(), /gone/); await once.list(); assert.equal((await list(once.file)).length, (await list(full)).length);
  });

  it('Cancel stops; the next time only the rest is fetched', async () => {
    const full = path.join(dir, 'a.zip'), r = await remote(full), c = ctx();
    c.tick = () => { if (c.done > MB) c.cancel = true; };
    await assert.rejects(r.all(c), /cancelled/);
    const had = r.fetched; assert.ok(had >= MB && had < 3 * MB);
    await r.all(); assert.ok(r.fetched <= r.size + 65536 * 2); assert.equal(sum(r.file), sum(full));
  });

  it('damaged archives and names that lie: no endless walk, no crash', async () => {
    for (const n of ['bad.zip', 'bad.7z', 'bad.rar', 'bad.tar', 'bad.cab']) { fs.writeFileSync(path.join(dir, n), crypto.randomBytes(3 * MB)); await (await remote(path.join(dir, n))).list(); }
    for (const n of ['a.zip', 'a.7z', 'a.tar', 'five.rar']) { const cut = path.join(dir, 'cut-' + n); fs.writeFileSync(cut, fs.readFileSync(path.join(dir, n)).subarray(0, 5 * MB)); await (await remote(cut)).list(); }
  });
});
