'use strict';
// 7z, tar, gz ... (src/main/sevenzip.js) with the real 7za, and LZH (lzh.js) through the same calls. RAR archives cannot be made here (only
// WinRAR writes them): the library that reads them is replaced by a small one that gives what it was told.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { folder, zip } = require('./helpers/files');
const seven = require('../src/main/sevenzip');

const names = async (a) => (await seven.list(a)).map((e) => (e.dir ? `[${e.name}]` : `${e.name} ${e.size}`)).sort();
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

describe('packing, listing, unpacking', () => {
  for (const [kind, ext] of [['7z', '7z'], ['zip', 'zip'], ['tar', 'tar'], ['tgz', 'tar.gz'], ['tbz2', 'tbz'], ['txz', 'txz']]) {
    it(kind, async () => {
      const d = folder({ in: { 'я.txt': 'letters', sub: { 'b.txt': 'bb' } } });
      const a = path.join(d, 'new', 'x.' + ext);
      const pct = [];
      await seven.pack(kind, d, ['in'], a, { onPct: (v) => pct.push(v), hold: {}, level: 1 });
      assert.deepEqual(await names(a), ['[in/sub]', '[in]', 'in/sub/b.txt 2', 'in/я.txt 7']);
      await seven.extract(a, ['in/sub'], path.join(d, 'one'));
      assert.deepEqual(fs.readdirSync(path.join(d, 'one', 'in')), ['sub']);
      await seven.unpackAll(a, path.join(d, 'all'), { onPct: (v) => pct.push(v), hold: {} });
      assert.equal(read(d, 'all', 'in', 'я.txt'), 'letters');
      fs.writeFileSync(path.join(d, 'all', 'in', 'я.txt'), 'mine');
      await seven.unpackAll(a, path.join(d, 'all'), { hold: {} });
      assert.equal(read(d, 'all', 'in', 'я.txt'), 'mine');
      await seven.unpackAll(a, path.join(d, 'all'), { overwrite: 'all' });
      assert.equal(read(d, 'all', 'in', 'я.txt'), 'letters');
      assert.ok(pct.every((v) => v >= 0 && v <= 100));
    });
  }
  for (const kind of ['gz', 'bz2', 'xz']) {
    it('one file as ' + kind, async () => {
      const d = folder({ 'a.txt': 'x'.repeat(5000), b: '' });
      const a = path.join(d, 'a.txt.' + kind);
      await seven.pack(kind, d, ['a.txt'], a);
      const [e] = await seven.list(a);
      assert.deepEqual([e.name, e.dir], ['a.txt', false]);
      await seven.extract(a, ['a.txt'], path.join(d, 'o'));
      assert.equal(read(d, 'o', 'a.txt').length, 5000);
      await assert.rejects(seven.pack(kind, d, ['a.txt', 'b'], a), /holds one file/);
    });
  }
  // all the names together are longer than a command line of Windows may be (32767): "spawn ENAMETOOLONG"
  for (const [kind, ext] of [['7z', '7z'], ['zip', 'zip'], ['tar', 'tar'], ['tgz', 'tar.gz']]) {
    it('very many names: ' + kind, async () => {
      const odd = [' space first.txt', '@at.txt', '-dash.txt', '[a](1).txt', 'я.txt'];
      const many = [...odd, ...Array.from({ length: 400 }, (_, i) => `${i} ${'long name '.repeat(10)}.txt`)];
      const d = folder({ in: { ...Object.fromEntries(many.map((n) => [n, n])), 'a.txt': 'not asked for', sub: { 'b.txt': 'bb' } } });
      const a = path.join(d, 'x.' + ext);
      const lists = () => fs.readdirSync(require('os').tmpdir()).filter((f) => f.startsWith('commander-list-'));
      const before = lists();
      assert.equal(await seven.pack(kind, path.join(d, 'in'), [...many, 'a.txt', 'sub'], a, { level: 1 }), '');
      assert.equal((await seven.list(a)).filter((e) => !e.dir).length, many.length + 2);
      await seven.extract(a, [...many, 'sub'], path.join(d, 'o'));
      assert.deepEqual(fs.readdirSync(path.join(d, 'o')).sort(), [...many, 'sub'].sort());
      assert.equal(read(d, 'o', 'я.txt'), 'я.txt');
      assert.equal(read(d, 'o', 'sub', 'b.txt'), 'bb');
      assert.deepEqual(lists().filter((f) => !before.includes(f)), [], 'the list file is removed');
    });
  }
  it('what cannot be done', async () => {
    const d = folder({ a: 'text', 'bad.7z': 'no', 'bad.tar.gz': 'no archive', 'cut.tgz': '' });
    await assert.rejects(seven.pack('tar', d, ['a'], path.join(d, 'x.tar'), { password: 'p' }), /Encryption works for/);
    await assert.rejects(seven.pack('arj', d, ['a'], path.join(d, 'x.arj')), /Unknown archive type/);
    for (const k of ['7z', 'tgz']) assert.match(await seven.pack(k, d, ['a', 'none'], path.join(d, 'w.' + k)), /none/, 'what is not in the archive is told');
    await assert.rejects(seven.pack('tgz', path.join(d, 'gone'), ['a'], path.join(d, 'x.tgz')), /ENOENT/);
    await assert.rejects(seven.list(path.join(d, 'bad.7z')));
    await assert.rejects(seven.list(path.join(d, 'bad.tar.gz')));
    await assert.rejects(seven.unpackAll(path.join(d, 'bad.tar.gz'), path.join(d, 'o'), { hold: {}, onPct: () => {} }));
    fs.writeFileSync(path.join(d, 'r'), require('crypto').randomBytes(300000));
    await seven.pack('tgz', d, ['r'], path.join(d, 'whole.tgz'));
    fs.writeFileSync(path.join(d, 'cut.tgz'), fs.readFileSync(path.join(d, 'whole.tgz')).subarray(0, 200000));
    await assert.rejects(seven.extract(path.join(d, 'cut.tgz'), ['r'], path.join(d, 'o')));
    await assert.rejects(seven.unpackAll(path.join(d, 'cut.tgz'), path.join(d, 'o2'), { hold: {} }), undefined, 'a damaged archive is not a success');
    assert.deepEqual(fs.readdirSync(d).filter((f) => /part/.test(f)), []);
    global.devlog = (_t, l) => log.push(l);
    const log = [];
    try { await assert.rejects(seven.run(['x'], path.join(d, 'gone')), /ENOENT/); await seven.run(['l', '-pSECRET', '-ba', path.join(d, 'whole.tgz')]); await seven.list(path.join(d, 'bad.7z')).catch(() => {}); } finally { delete global.devlog; }
    assert.ok(log.some((l) => /spawn ERROR/.test(l)) && !log.join().includes('SECRET'));
  });
  it('stopped while a tar.gz is unpacked', async () => {
    const d = folder({ r: require('crypto').randomBytes(40e6) });
    await seven.pack('tgz', d, ['r'], path.join(d, 'r.tgz'), { level: 1 });
    const hold = {};
    const p = seven.unpackAll(path.join(d, 'r.tgz'), path.join(d, 'o'), { hold });
    setTimeout(() => hold.kill(), 60);
    await assert.rejects(p);
  });
  it('passwords', async () => {
    const d = folder({ 'a.txt': 'secret', 'big.txt': 'b'.repeat(9000) });
    for (const kind of ['7z', 'zip']) {
      const a = path.join(d, 'x.' + kind);
      await seven.pack(kind, d, ['a.txt', 'big.txt'], a, { password: 'pw' });
      seven.setPassword(a, 'no');
      assert.equal(await seven.checkPassword(a, 'a.txt'), false);
      seven.setPassword(a, 'pw');
      assert.equal(await seven.checkPassword(a, 'a.txt'), true);
      assert.equal(await seven.checkPassword(a, 'a.txt'), true, 'remembered');
      assert.ok((await seven.list(a)).every((e) => e.enc));
      seven.setPassword(a, '');
      assert.equal(seven.hasPassword(a), false);
      await assert.rejects(seven.unpackAll(a, path.join(d, 'no' + kind), {}), (e) => seven.needsPassword(e.message));
      assert.ok(!fs.existsSync(path.join(d, 'no' + kind)), 'no empty files are left behind');
      await seven.unpackAll(a, path.join(d, 'o'), { password: 'pw' });
      assert.equal(read(d, 'o', 'a.txt'), 'secret');
      seven.setPassword(a, '');
    }
    await assert.rejects(seven.checkPassword(path.join(d, 'none.zip'), 'x'));
  });
  it('the kinds by name', () => {
    for (const n of ['a.7z', 'a.TAR.GZ', 'a.tbz2', 'a.rar', 'a.lzh', 'a.cab']) assert.ok(seven.isSevenArchive(n), n);
    for (const n of ['a.zip', '7z', 'a.txt']) assert.ok(!seven.isSevenArchive(n), n);
  });
});

describe('RAR', () => {
  it('list, extract, a part of it, a password, stopped', async () => {
    const at = require.resolve('node-unrar-js');
    const old = require.cache[at];
    const d = folder({ 'x.rar': '' });
    const a = path.join(d, 'x.rar');
    const all = [{ name: 'dir', flags: { directory: true }, time: '2020-01-02T03:04:05Z' }, { name: 'dir\\in.txt', unpSize: 5, time: 'bad', flags: { encrypted: true } }, { name: 'top.txt' }];
    let password;
    require.cache[at] = { id: at, filename: at, loaded: true, exports: { createExtractorFromFile: async (o) => {
      ({ password } = o);
      return { getFileList: () => ({ fileHeaders: all }), extract: ({ files }) => ({ files: (function* go() { if (password !== 'pw') throw new Error('unknown'); for (const h of all) if (!h.flags?.directory && (!files || files(h))) { fs.writeFileSync(path.join(o.targetPath, path.basename(h.name.replace(/\\/g, '/'))), 'x'); yield h; } }()) }) };
    } } };
    try {
      assert.deepEqual((await seven.list(a)).map((e) => [e.name, e.size, e.mtime, e.dir, e.enc]), [['dir', -1, Date.UTC(2020, 0, 2, 3, 4, 5), true, false], ['dir/in.txt', 5, 0, false, true], ['top.txt', 0, 0, false, false]]);
      seven.setPassword(a, 'no'); assert.equal(await seven.checkPassword(a, 'dir/in.txt'), false);
      seven.setPassword(a, 'pw'); assert.equal(await seven.checkPassword(a, 'dir/in.txt'), true);
      await seven.extract(a, ['dir/'], path.join(d, 'o'));
      assert.deepEqual(fs.readdirSync(path.join(d, 'o')), ['in.txt']);
      let pct = 0;
      await seven.unpackAll(a, path.join(d, 'all'), { onPct: (v) => { pct = v; } });
      assert.deepEqual([fs.readdirSync(path.join(d, 'all')), pct], [['in.txt', 'top.txt'], 100]);
      fs.writeFileSync(path.join(d, 'all', 'top.txt'), 'mine');
      await seven.unpackAll(a, path.join(d, 'all')); assert.equal(read(d, 'all', 'top.txt'), 'mine', 'what exists is kept');
      await seven.unpackAll(a, path.join(d, 'all'), { overwrite: 'all' }); assert.equal(read(d, 'all', 'top.txt'), 'x');
      await seven.unpackAll(a, path.join(d, 'few'), { cancelled: () => true });
      assert.deepEqual(fs.readdirSync(path.join(d, 'few')), ['in.txt']);
    } finally { if (old) require.cache[at] = old; else delete require.cache[at]; }
  });
});

describe('LZH through the same calls', () => {
  it('a stored file', async () => {
    const data = Buffer.from('hello'), name = Buffer.from('a.txt');
    const crc = (b) => { let c = 0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1; } return c; };
    const h = Buffer.alloc(22 + name.length + 2);
    h[0] = h.length - 2; h.write('-lh0-', 2, 'latin1'); h.writeUInt32LE(5, 7); h.writeUInt32LE(5, 11); h.writeUInt32LE(0x50000000, 15); h[19] = 0x20; h[21] = name.length; name.copy(h, 22); h.writeUInt16LE(crc(data), 22 + name.length);
    h[1] = h.subarray(2).reduce((n, x) => (n + x) & 255, 0);
    const d = folder({ 'x.lzh': Buffer.concat([h, data, Buffer.alloc(1)]) });
    const a = path.join(d, 'x.lzh');
    assert.deepEqual(await names(a), ['a.txt 5']);
    assert.equal(await seven.checkPassword(a, 'a.txt'), true);
    await seven.extract(a, ['a.txt'], path.join(d, 'o')); await seven.unpackAll(a, path.join(d, 'all'));
    assert.deepEqual([read(d, 'o', 'a.txt'), read(d, 'all', 'a.txt')], ['hello', 'hello']);
    assert.ok(await zip({}));
  });
});

it('a big .tgz without a tar inside: the reader stops at once, the unpacker must not wait for it forever', { timeout: 20000 }, async () => {
  const d = folder({});
  const a = path.join(d, 'x.tgz');
  fs.writeFileSync(a, require('zlib').gzipSync(require('crypto').randomBytes(20e6), { level: 0 }));
  await assert.rejects(seven.unpackAll(a, path.join(d, 'out')), /no tar in x\.tgz/);
  fs.writeFileSync(a, require('zlib').gzipSync(Buffer.alloc(10240)));
  await seven.unpackAll(a, path.join(d, 'out')); // an empty tar is no error
});

it('tar -czf x.tar.gz . : names with ./ before them, and the PaxHeaders of other tars', async () => {
  const head = (name, size, type) => { const h = Buffer.alloc(512); h.write(name); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116); h.write(size.toString(8).padStart(11, '0') + '\0', 124); h.write('14700000000\0', 136); h.write('        ', 148); h.write(type, 156); h.write('ustar\x0000', 257); h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148); return h; };
  const file = (name, text) => { const b = Buffer.alloc(Math.ceil(text.length / 512) * 512); b.write(text); return Buffer.concat([head(name, text.length, '0'), b]); };
  const tar = Buffer.concat([head('./', 0, '5'), file('./a.txt', 'alpha'), head('./sub/', 0, '5'), file('./sub/b.txt', 'beta'), file('./PaxHeaders.77/a.txt', 'junk'), Buffer.alloc(1024)]);
  const d = folder({ 'dots.tar': tar, 'dots.tar.gz': require('zlib').gzipSync(tar) });
  for (const n of ['dots.tar', 'dots.tar.gz']) {
    const f = path.join(d, n), out = path.join(d, 'out-' + n);
    assert.deepStrictEqual((await seven.list(f)).map((e) => e.name + (e.dir ? '/' : '')).map((x) => x.replace(/\/+$/, '/')).sort(), ['a.txt', 'sub/', 'sub/b.txt']);
    await seven.extract(f, ['sub/b.txt', 'a.txt'], out);
    assert.strictEqual(fs.readFileSync(path.join(out, 'sub', 'b.txt'), 'utf8') + fs.readFileSync(path.join(out, 'a.txt'), 'utf8'), 'betaalpha');
  }
});
