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
