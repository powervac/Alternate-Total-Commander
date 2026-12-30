'use strict';
// LZH / LHA archives (src/main/lzh.js) and games of the MSX in archives (src/main/msxarchive.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lzh = require('../src/main/lzh');
const sevenzip = require('../src/main/sevenzip');
const { isMsxRom, isMsxBasic } = require('../src/main/pluginrun');
const { find, maybeMsx, isDisk, makeDisk } = require('../src/main/msxarchive');

const dirs = [];
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lzh-')); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

/** writes bits, the highest first */
function bits() {
  const out = [];
  let n = 0;
  return { put(v, len) { for (let i = len - 1; i >= 0; i--, n++) { if (!(n & 7)) out.push(0); if ((v >> i) & 1) out[out.length - 1] |= 128 >> (n & 7); } }, bytes: () => Buffer.from(out) };
}
/** -lh5-: one block with codes of 9 bits for all 510 symbols (510 of 512) and 4 bits for distances; copies where the same three bytes came before */
function pack(d) {
  const items = [];
  for (let i = 0; i < d.length;) {
    let best = 0, back = 0;
    for (let b = 1; b <= Math.min(i, 8192); b++) { let n = 0; while (n < 256 && i + n < d.length && d[i + n - b] === d[i + n]) n++; if (n > best) { best = n; back = b; } }
    if (best >= 3) { items.push([best + 253, back - 1]); i += best; } else items.push([d[i++]]);
  }
  const w = bits();
  w.put(items.length, 16);
  w.put(0, 5); w.put(11, 5);        // all lengths have the same code: 11 - 2 = 9 bits
  w.put(510, 9);
  w.put(14, 4); for (let i = 0; i < 14; i++) w.put(4, 3);
  for (const [c, p] of items) {
    w.put(c, 9);
    if (p === undefined) continue;
    const n = p ? 32 - Math.clz32(p) : 0;
    w.put(n, 4);
    if (n > 1) w.put(p - (1 << (n - 1)), n - 1);
  }
  return w.bytes();
}
const u16 = (v) => [v & 255, (v >> 8) & 255], u32 = (v) => [...u16(v & 0xffff), ...u16(v >>> 16)];
function entry(level, name, data, { method = '-lh5-', dir = '', crc = lzh.crc16(data), system = 0x4d } = {}) {
  const body = method === '-lh5-' ? pack(data) : data, n = Buffer.from(name, 'latin1'), m = [...Buffer.from(method)];
  if (level === 2) {
    const ext = (k, b) => [k, ...b], list = [ext(1, n)];
    if (dir) list.push(ext(2, Buffer.from(dir.split('/').join('\xff') + '\xff', 'latin1')));
    const tail = [];
    list.forEach((x, i) => tail.push(...x, ...u16(i + 1 < list.length ? list[i + 1].length + 2 : 0)));
    return Buffer.concat([Buffer.from([...u16(26 + tail.length), ...m, ...u32(body.length), ...u32(data.length), ...u32(1000000000), 0x20, 2, ...u16(crc), system, ...u16(list[0].length + 2), ...tail]), body]);
  }
  const rest = level === 1 ? [system, 0, 0] : [];
  const h = [...m, ...u32(body.length), ...u32(data.length), ...u32(((2020 - 1980) << 25) | (5 << 21) | (17 << 16) | (12 << 11)), 0x20, level, n.length, ...n, ...u16(crc), ...rest];
  return Buffer.concat([Buffer.from([h.length, h.reduce((a, x) => (a + x) & 255, 0), ...h]), body]);
}
const archive = (...list) => { const f = path.join(temp(), 'a.lzh'); fs.writeFileSync(f, Buffer.concat([...list, Buffer.from([0])])); return f; };
const long = Buffer.from('ABCABCABC the same words, the same words, the same words '.repeat(400) + Array.from({ length: 999 }, (_, i) => String.fromCharCode((i * 37) & 255)).join(''), 'latin1');

test('LZH: files of all levels come out as they were', async () => {
  const f = archive(entry(0, 'DIR\\ONE.TXT', long), entry(1, 'TWO.BIN', Buffer.from('stored'), { method: '-lh0-' }), entry(2, 'three', long, { dir: 'x/y' }), entry(1, 'EMPTY', Buffer.alloc(0), { method: '-lh0-' }));
  assert.ok(pack(long).length < long.length / 3);
  const l = await sevenzip.list(f);
  assert.deepStrictEqual(l.map((x) => [x.name, x.size]), [['DIR/ONE.TXT', long.length], ['TWO.BIN', 6], ['x/y/three', long.length], ['EMPTY', 0]]);
  assert.strictEqual(new Date(l[0].mtime).getFullYear(), 2020);
  const to = temp();
  await sevenzip.unpackAll(f, to, { overwrite: 'all' });
  assert.ok(fs.readFileSync(path.join(to, 'DIR', 'ONE.TXT')).equals(long));
  assert.ok(fs.readFileSync(path.join(to, 'x', 'y', 'three')).equals(long));
  assert.strictEqual(fs.readFileSync(path.join(to, 'TWO.BIN'), 'latin1'), 'stored');
  const one = temp();
  await sevenzip.extract(f, ['x'], one);
  assert.deepStrictEqual(fs.readdirSync(one), ['x']);
});
test('LZH: Japanese names, names that would leave the folder', async () => {
  const f = archive(entry(1, '\x83\x51\x81\x5b\x83\x80.TXT', Buffer.from('1'), { method: '-lh0-' }), entry(0, '..\\..\\C:\\evil.txt', Buffer.from('2'), { method: '-lh0-' }));
  assert.deepStrictEqual((await lzh.list(f)).map((x) => x.name), ['ゲーム.TXT', 'C_/evil.txt']);
});
test('LZH: damage is noticed', async () => {
  const bad = async (f, re) => assert.rejects(lzh.extract(f, [], temp()), re);
  await bad(archive(entry(1, 'A', long, { crc: 1 })), /damaged: A/);
  await bad(archive(entry(1, 'A', long).subarray(0, 300)), /damaged/);
  await bad(archive(entry(1, 'A', long, { method: '-lh1-' })), /-lh1- of this archive is not supported/);
  await bad(archive(Buffer.from('this is not an archive at all, only text')), /damaged/);
  const e = entry(1, 'A', long);
  e.fill(0xff, 40, 90);
  await bad(archive(e), /damaged/);
});

/** the files of a FAT12 disk, by the numbers of its first sector */
function read(d) {
  const w = (p) => d.readUInt16LE(p), per = d[13] * 512, root = (1 + 2 * w(22)) * 512, data = root + w(17) * 32, out = {};
  for (let e = root; e < data && d[e]; e += 32) {
    const parts = [];
    for (let c = w(e + 26); c > 1 && c < 0xff0;) { parts.push(d.subarray(data + (c - 2) * per, data + (c - 1) * per)); const v = w(512 + c + (c >> 1)); c = c & 1 ? v >> 4 : v & 0xfff; }
    out[d.toString('latin1', e, e + 8).trim() + '.' + d.toString('latin1', e + 8, e + 11).trim()] = Buffer.concat(parts).subarray(0, d.readUInt32LE(e + 28));
  }
  return out;
}
test('files become a disk of the MSX, a larger one when they need it', () => {
  const small = makeDisk([{ name: 'autoexec.bas', data: Buffer.from('10 END') }, { name: 'a long name.data', data: long }, { name: 'a long name 2.data', data: Buffer.from('x') }]);
  assert.strictEqual(small.length, 737280);
  assert.ok(isDisk(small, small.length));
  const f = read(small);
  assert.deepStrictEqual(Object.keys(f), ['AUTOEXEC.BAS', 'A_LONG_N.DAT', 'A_LONG~1.DAT']);
  assert.ok(f['A_LONG_N.DAT'].equals(long));
  const many = Array.from({ length: 30 }, (_, i) => ({ name: `P${i}.IM8`, data: Buffer.alloc(100000, i + 1) }));
  const big = makeDisk(many);
  assert.ok(big.length > 3e6 && isDisk(big, big.length));
  const g = read(big);
  for (const m of many) assert.ok(g[m.name].equals(m.data), m.name);
  assert.strictEqual(makeDisk(Array.from({ length: 300 }, (_, i) => ({ name: 'F' + i, data: Buffer.alloc(1) }))), null);
});
test('games of the MSX are found in an archive, other archives are left alone', async () => {
  const look = (...list) => find(archive(...list.map(([n, b]) => entry(0, n, Buffer.from(b), { method: '-lh0-' }))), temp(), { sevenzip, isMsxRom, isMsxBasic });
  const rom = [0x41, 0x42, 0x10, 0x40, ...Array(8188).fill(0)], basic = [0xff, 7, 0x80, 10, 0, 0x81, 0, 0, 0], com = [0xc9];
  const labels = async (...l) => { const r = await look(...l); return r && r.list.map((x) => x.label); };
  assert.deepStrictEqual(await labels(['GAME.ROM', rom], ['READ.ME', [1]]), ['GAME.ROM']);
  assert.deepStrictEqual(await labels(['GAME.BAS', basic], ['GAME.BIN', [0xfe]]), ['a']);
  assert.deepStrictEqual(await labels(['P1\\MSXDOS.SYS', com], ['P1\\G.COM', com], ['P2\\MSXDOS.SYS', com], ['P2\\G.COM', com]), ['P1', 'P2']);
  assert.strictEqual(await labels(['BIOS.ROM', Array(8192).fill(0)]), null);
  assert.strictEqual(await labels(['OLD.BAS', Buffer.from('10 PRINT 1')]), null); // any computer
  assert.strictEqual(await labels(['COMMAND.COM', com], ['G.COM', com]), null);   // DOS of a PC
  assert.strictEqual(maybeMsx([{ name: 'a.txt', size: 1 }, { name: 'b.jpg', size: 5 }]), false);
});

// ------------------------------------------------------------ every kind of header, every kind of table
const { lh5 } = require('./helpers/lh5.js');
const raw = (...parts) => { const f = path.join(temp(), 'r.lzh'); fs.writeFileSync(f, Buffer.concat(parts.map((x) => Buffer.from(x)))); return f; };
test('LZH: headers of level 3, more headers with a folder and a time, the system of the names, folders', async () => {
  const data = Buffer.from('level three');
  const ext = (list, wide) => { const out = []; list.forEach((x, i) => { const n = i + 1 < list.length ? list[i + 1].length + wide : 0; out.push(...x, ...(wide === 2 ? u16(n) : u32(n))); }); return out; };
  const list = [[1, ...Buffer.from('deep.txt')], [2, ...Buffer.from('a\xffb\xff', 'latin1')], [0x54, ...u32(1500000000)]];
  const e3 = ext(list, 4), three = [...u16(4), ...Buffer.from('-lh0-'), ...u32(data.length), ...u32(data.length), ...u32(1), 0x20, 3, ...u16(lzh.crc16(data)), 0x55, ...u32(32 + e3.length), ...u32(list[0].length + 4), ...e3, ...data];
  const e1 = ext([[1, ...Buffer.from('one.txt')], [2, ...Buffer.from('caf\xe9\xff', 'latin1')]], 2), n1 = Buffer.from('short');
  const h1 = [...Buffer.from('-lh0-'), ...u32(data.length + e1.length), ...u32(data.length), ...u32(0), 0x20, 1, n1.length, ...n1, ...u16(lzh.crc16(data)), 0x41, ...u16(8 + 2)];
  const one = [h1.length, h1.reduce((a, x) => (a + x) & 255, 0), ...h1, ...e1, ...data];
  const h0 = [...Buffer.from('-lhd-'), ...u32(0), ...u32(0), ...u32(0), 0x10, 0, 4, ...Buffer.from('dir\\'), 0, 0, 0x41];
  const zero = [h0.length, h0.reduce((a, x) => (a + x) & 255, 0), ...h0];
  const f = raw(three, one, zero, entry(1, 'EMPTY.LZ', Buffer.alloc(0), { method: '-lh5-' }), [0]);
  const l = await lzh.list(f);
  assert.deepStrictEqual(l.map((x) => [x.name, x.size, x.dir]), [['a/b/deep.txt', 11, false], ['café/one.txt', 11, false], ['dir', -1, true], ['EMPTY.LZ', 0, false]]);
  assert.deepStrictEqual([l[0].mtime, l[1].mtime], [1500000000000, 0]);
  const to = temp(), seen = [];
  await lzh.extract(f, [], to, { onPct: (p) => seen.push(p) });
  assert.deepStrictEqual([fs.readFileSync(path.join(to, 'a', 'b', 'deep.txt'), 'utf8'), fs.statSync(path.join(to, 'dir')).isDirectory(), seen.at(-1)], ['level three', true, 100]);
  fs.writeFileSync(path.join(to, 'a', 'b', 'deep.txt'), 'mine');
  await lzh.extract(f, ['a\\b'], to, { overwrite: 'skip' });
  assert.strictEqual(fs.readFileSync(path.join(to, 'a', 'b', 'deep.txt'), 'utf8'), 'mine');
  const none = temp(); await lzh.extract(f, [], none, { cancelled: () => true }); assert.deepStrictEqual(fs.readdirSync(none), []);
});
test('LZH: tables of all shapes', async () => {
  const cases = [Buffer.alloc(9000, 65), Buffer.from('ab'.repeat(20) + 'c'), Buffer.from(Array.from({ length: 20000 }, (_x, i) => (i * i * 7 + (i >> 3)) & 255)), Buffer.from(Array.from({ length: 40000 }, (_x, i) => Math.min(255, Math.clz32(Math.imul(i, 2654435761) >>> 0) * 9)))];
  for (const d of cases) {
    const h = [...Buffer.from('-lh5-'), ...u32(0), ...u32(d.length), ...u32(0), 0x20, 0, 1, 65, ...u16(lzh.crc16(d))], body = lh5(d);
    h.splice(5, 4, ...u32(body.length));
    const to = temp();
    await lzh.extract(raw([h.length, h.reduce((a, x) => (a + x) & 255, 0), ...h], body, [0]), [], to);
    assert.ok(fs.readFileSync(path.join(to, 'A')).equals(d));
  }
});
test('LZH: every kind of damage has its own answer', async () => {
  const get = (b) => lzh.extract(raw(b), [], temp());
  const small = [...entry(0, 'A', Buffer.from('x'), { method: '-lh0-' })];
  const change = (f) => { const b = small.slice(); return f(b) || b; };
  const sum = (b) => { b[1] = b.slice(2, b[0] + 2).reduce((a, x) => (a + x) & 255, 0); return b; };
  for (const [b, re] of [
    [[], /nothing in it/], [[0], /nothing in it/], [small.slice(0, 10), /cut off/], [change((x) => { x[20] = 7; }), /unknown header/], [change((x) => { x[21] = 200; return sum(x); }), /cut off/], [change((x) => { x[1]++; }), /check sum/],
    [change((x) => { x[20] = 3; }), /unknown header/], [entry(2, 'A', Buffer.from('x'), { method: '-lh0-' }).subarray(0, 30), /cut off/],
    [change((x) => { x[7] = 99; return sum(x); }), /cut off/], [change((x) => { x[14] = 0x7f; return sum(x); }), /too large/]]) await assert.rejects(get(b), re, String(re));
  /** the bits of a packed file of 5 bytes */
  const packed = (fill) => { const w = bits(); fill(w); const body = w.bytes(); const h = [...Buffer.from('-lh5-'), ...u32(body.length), ...u32(5), ...u32(0), 0x20, 0, 1, 65, 0, 0]; return get(Buffer.concat([Buffer.from([h.length, h.reduce((a, x) => (a + x) & 255, 0), ...h]), body])); };
  const text = (w, dist) => { w.put(0, 5); w.put(0, 5); w.put(0, 9); w.put(dist === undefined ? 65 : 256, 9); if (dist !== undefined) { w.put(0, 4); w.put(dist, 4); } else { w.put(0, 4); w.put(0, 4); } };
  await assert.rejects(packed((w) => { w.put(0, 16); w.put(0, 16); }), /empty block/);
  await assert.rejects(packed((w) => { w.put(1, 16); w.put(31, 5); w.put(0, 30); }), /wrong table/);
  await assert.rejects(packed((w) => { w.put(1, 16); w.put(3, 5); w.put(0xffff, 16); w.put(0xffff, 16); w.put(0xffff, 16); }), /wrong table/);
  await assert.rejects(packed((w) => { w.put(1, 16); w.put(4, 5); w.put(1, 3); w.put(1, 3); w.put(1, 3); w.put(0, 2); w.put(1, 3); w.put(0, 30); }), /wrong code/);
  await assert.rejects(packed((w) => { w.put(1, 16); w.put(0, 5); w.put(5, 5); w.put(511, 9); w.put(0, 30); }), /wrong table/);
  await assert.rejects(packed((w) => { w.put(1, 16); w.put(3, 5); w.put(2, 3); w.put(0, 3); w.put(0, 3); w.put(0, 2); w.put(0x1ff, 9); w.put(0xffff, 16); }), /wrong/);
  await assert.rejects(packed((w) => { w.put(5, 16); text(w, 14); w.put(0xffff, 16); }), /distance|damaged/);
  await assert.rejects(packed((w) => { w.put(1, 16); text(w, 1); }), /cut off|damaged/); // three spaces from before the start, then nothing more
});
test('files of the MSX: cassettes, disks, BASIC that starts itself, what is no game', async () => {
  const dir = temp(), msx = require('../src/main/msxarchive');
  const put = (n, d) => { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  put('t.cas', Buffer.from('1fa6debacc137d7400', 'hex')); put('bad.cas', 'no'); put('d.dsk', makeDisk([{ name: 'A', data: Buffer.alloc(0) }, { name: '.x', data: Buffer.from('1') }])); put('short.dsk', 'x'); put('apple.dsk', Buffer.alloc(204800));
  put('auto/AUTOEXEC.BAS', '10 PRINT 1\r\n20 END\r\n'); put('__MACOSX/x.rom', 'x'); put('dos/MSXDOS.SYS', 'x');
  assert.deepStrictEqual((await msx.games(dir, 'T', { isMsxRom, isMsxBasic })).map((x) => [x.label, !!x.file]), [['d.dsk', true], ['t.cas', true], ['auto', false]]);
  assert.strictEqual(makeDisk([{ name: 'A', data: Buffer.alloc(70e6) }]), null);
  assert.strictEqual(maybeMsx([]), false);
  const none = await msx.find('x.zip', temp(), { sevenzip: { list: async () => [{ name: 'a.bas', size: 9 }], unpackAll: async (_a, to) => { fs.mkdirSync(to, { recursive: true }); for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(to, i + '.bas'), Buffer.from([255, 7, 128, 10, 0, 129, 0, 0, 0])); } }, isMsxRom, isMsxBasic });
  assert.strictEqual(none, null, 'too many files for a disk');
});

test('LZH: long codes, headers that are cut off in the middle, a header whose first byte is zero', async () => {
  const { lh5 } = require('./helpers/lh5.js'); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const d = Buffer.from(Array.from({ length: 50000 }, () => Math.min(255, Math.floor(-Math.log2(1 - rnd()) * 1.0) * 7 + (rnd() < 0.002 ? Math.floor(rnd() * 200) : 0)))); const body = lh5(d);
  const whole = entry(0, 'A', d, { method: '-lh0-' }), h = Buffer.from(whole.subarray(0, whole.length - d.length)); h.write('-lh5-', 2, 'latin1'); h.writeUInt32LE(body.length, 7); h[1] = h.subarray(2).reduce((a, x) => (a + x) & 255, 0);
  const to = temp(); await sevenzip.unpackAll(archive(Buffer.concat([h, body])), to, { overwrite: 'all' }); assert.ok(fs.readFileSync(path.join(to, 'A')).equals(d));
  const two = entry(2, 'n'.repeat(100), Buffer.from('x'), { method: '-lh0-', dir: 'd'.repeat(100) });
  for (const cut of [40, 140, 200]) { const f = path.join(temp(), 'c.lzh'); fs.writeFileSync(f, two.subarray(0, cut)); await assert.rejects(sevenzip.list(f), /cut off|damaged/i); }
  const grow = fs.promises.open; try { fs.promises.open = async (...a) => { const fh = await grow(...a); return { read: async (b, o, n, pos) => (pos > 0 ? { bytesRead: 0 } : fh.read(b, o, n, pos)), stat: () => fh.stat(), close: () => fh.close() }; }; const f = path.join(temp(), 'g.lzh'); fs.writeFileSync(f, two); await assert.rejects(sevenzip.list(f), /cut off|damaged/i); } finally { fs.promises.open = grow; }
  for (let n = 1; n < 256; n++) { const z = entry(2, 'z'.repeat(n), Buffer.from('x'), { method: '-lh0-' }); if (z[0]) continue; const f = path.join(temp(), 'z.lzh'); fs.writeFileSync(f, z); assert.strictEqual((await sevenzip.list(f)).length, 1); }
});
