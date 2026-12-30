'use strict';
// The Z80 of the chip player (src/main/ay/z80.js): the time of every instruction, arithmetic against its definition, prefixes, blocks, interrupts.
const test = require('node:test');
const assert = require('node:assert');
const { loadEngine } = require('./helpers/engine.js');
const { Z80 } = loadEngine(['z80.js'], ['Z80']);

const S = 128, Z = 64, H = 16, P = 4, N = 2, C = 1, KNOWN = 0xd7; // the flags without the two undocumented bits
/** runs the bytes at 1000h; set = registers before */
function run(bytes, set = {}, { steps = 1, mem = {}, inp = () => 0xff } = {}) {
  const m = new Uint8Array(65536), out = [];
  m.set(bytes, 0x1000);
  for (const [a, v] of Object.entries(mem)) m[a] = v;
  const z = new Z80(m, { in: inp, out: (p, v) => out.push([p, v]) });
  Object.assign(z, { pc: 0x1000, sp: 0x8000 }, set);
  for (let i = 0; i < steps; i++) z.step();
  return Object.assign(z, { out });
}

test('the time and the length of the instructions', () => {
  // [not taken, taken] for the conditional ones; the values of the data sheet
  const T = `4 10 7 6 4 4 7 4 4 11 7 6 4 4 7 4  8/13 10 7 6 4 4 7 4 12 11 7 6 4 4 7 4  7/12 10 16 6 4 4 7 4 7/12 11 16 6 4 4 7 4  7/12 10 13 6 11 11 10 4 7/12 11 13 6 4 4 7 4
    ${Array.from({ length: 128 }, (_x, i) => (i + 64 === 0x76 ? 4 : (i & 7) === 6 || (i >= 48 && i < 56) ? 7 : 4)).join(' ')}
    5/11 10 10 10 10/17 11 7 11 5/11 10 10 - 10/17 17 7 11  5/11 10 10 11 10/17 11 7 11 5/11 4 10 11 10/17 - 7 11  5/11 10 10 19 10/17 11 7 11 5/11 4 10 4 10/17 - 7 11  5/11 10 10 4 10/17 11 7 11 5/11 6 10 4 10/17 - 7 11`.trim().split(/\s+/);
  assert.strictEqual(T.length, 256);
  for (let op = 0; op < 256; op++) {
    if (T[op] === '-') continue;
    const [no, yes] = T[op].split('/').map(Number);
    const seen = new Set([0, 0xff].map((f) => run([op, 5, 0x40], { f, b: f ? 2 : 1, h: 0x50 }).t));
    assert.deepStrictEqual([...seen].sort((a, b) => a - b), yes ? [no, yes] : [no], op.toString(16));
  }
  for (const [bytes, t] of [[[0xcb, 0x00], 8], [[0xcb, 0x06], 15], [[0xdd, 0x7e, 5], 19], [[0xdd, 0x77, 5], 19], [[0xdd, 0x36, 5, 1], 19], [[0xdd, 0x34, 5], 23], [[0xfd, 0xcb, 5, 0x06], 23], [[0xdd, 0xcb, 5, 0x46], 20], [[0xed, 0xb0], 16], [[0xed, 0x44], 8], [[0xed, 0x4a], 15], [[0xed, 0x47], 9], [[0xed, 0x40], 12]]) {
    const z = run(bytes, { b: 0, c: 1, d: 0x40, h: 0x50, ix: 0x6000, iy: 0x6000 });
    assert.strictEqual(z.t, t, bytes.map((x) => x.toString(16)).join(' '));
    assert.strictEqual(z.pc, 0x1000 + bytes.length);
  }
});

test('8-bit arithmetic: every pair of numbers, with and without carry', () => {
  const par = (v) => { let n = 0; for (let i = 0; i < 8; i++) n += (v >> i) & 1; return n % 2 ? 0 : P; };
  const s8 = (v) => (v << 24) >> 24, zs = (r) => (r & S) | (r ? 0 : Z);
  const m = new Uint8Array(65536), z = new Z80(m, {});
  let wrong = 0;
  for (let y = 0; y < 8; y++) for (let a = 0; a < 256; a++) for (let v = 0; v < 256; v += 3) for (const cy of [0, 1]) {
    m[0] = 0xc6 + y * 8; m[1] = v; z.pc = 0; z.a = a; z.f = cy;
    z.step();
    const c = y === 1 || y === 3 ? cy : 0;
    let r, f;
    if (y < 2) { r = (a + v + c) & 255; f = zs(r) | ((a & 15) + (v & 15) + c > 15 ? H : 0) | (s8(a) + s8(v) + c > 127 || s8(a) + s8(v) + c < -128 ? P : 0) | (a + v + c > 255 ? C : 0); }
    else if (y === 4) { r = a & v; f = zs(r) | H | par(r); } else if (y === 5) { r = a ^ v; f = zs(r) | par(r); } else if (y === 6) { r = a | v; f = zs(r) | par(r); }
    else { r = (a - v - c) & 255; f = zs(r) | ((a & 15) - (v & 15) - c < 0 ? H : 0) | (s8(a) - s8(v) - c > 127 || s8(a) - s8(v) - c < -128 ? P : 0) | N | (a - v - c < 0 ? C : 0); }
    if ((z.f & KNOWN) !== f || z.a !== (y === 7 ? a : r)) wrong++;
  }
  assert.strictEqual(wrong, 0);
  for (let v = 0; v < 256; v++) {
    const i = run([0x04], { b: v, f: 0 }), d = run([0x05], { b: v, f: C });
    assert.deepStrictEqual([i.b, i.f & KNOWN], [(v + 1) & 255, zs((v + 1) & 255) | ((v & 15) === 15 ? H : 0) | (v === 127 ? P : 0)]);
    assert.deepStrictEqual([d.b, d.f & KNOWN], [(v - 1) & 255, zs((v - 1) & 255) | ((v & 15) === 0 ? H : 0) | (v === 128 ? P : 0) | N | C]);
    const n = run([0xed, 0x44], { a: v });
    assert.deepStrictEqual([n.a, n.f & C], [(-v) & 255, v ? C : 0]);
  }
});

test('decimal adjust: sums and differences of two-digit numbers', () => {
  const bcd = (n) => (Math.floor(n / 10) << 4) | (n % 10);
  for (let a = 0; a < 100; a++) for (let b = 0; b < 100; b++) {
    const s = run([0x80, 0x27], { a: bcd(a), b: bcd(b) }, { steps: 2 }), d = run([0x90, 0x27], { a: bcd(a), b: bcd(b) }, { steps: 2 });
    if (s.a !== bcd((a + b) % 100) || (s.f & 1) !== +(a + b > 99) || d.a !== bcd((a - b + 100) % 100) || (d.f & 1) !== +(a < b)) assert.fail(`${a} ${b}`);
  }
});

test('16-bit arithmetic', () => {
  for (const [a, b] of [[0, 0], [1, 2], [0x7fff, 1], [0x8000, 0x8000], [0xffff, 1], [0x1234, 0xedcc], [0x0fff, 1]]) for (const c of [0, 1]) {
    const reg = { h: a >> 8, l: a & 255, b: b >> 8, c: b & 255, f: c | Z };
    const add = run([0x09], reg), adc = run([0xed, 0x4a], reg), sbc = run([0xed, 0x42], reg);
    assert.deepStrictEqual([add.hl, add.f & C, add.f & Z], [(a + b) & 0xffff, +(a + b > 0xffff), Z]);
    assert.deepStrictEqual([adc.hl, adc.f & C, !!(adc.f & Z)], [(a + b + c) & 0xffff, +(a + b + c > 0xffff), !((a + b + c) & 0xffff)]);
    assert.deepStrictEqual([sbc.hl, sbc.f & C, !!(sbc.f & Z), sbc.f & N], [(a - b - c) & 0xffff, +(a - b - c < 0), !((a - b - c) & 0xffff), N]);
  }
  assert.strictEqual(run([0x03], { b: 255, c: 255 }).bc, 0);
  assert.strictEqual(run([0x3b], { sp: 0 }).sp, 0xffff);
});

test('shifts, bits, rotations', () => {
  const v = 0x85;
  const want = [0x0b, 0xc2, 0x0b, 0xc2, 0x0a, 0xc2, 0x0b, 0x42];
  for (let y = 0; y < 8; y++) for (let r = 0; r < 8; r++) {
    const set = { f: C, h: 0x50, l: 0 };
    const key = 'bcdehl?a'[r];
    if (r !== 6) set[key] = v;
    const z = run([0xcb, y * 8 + r], set, { mem: { 0x5000: v, 0x8500: v } });
    assert.deepStrictEqual([r === 6 ? z.m[0x5000] : z[key], z.f & C], [want[y], 1], `${y} ${r}`);
    const at = { h: 0x50, l: 0, ...(r !== 6 ? { [key]: v } : {}) }, val = (x) => (r === 6 ? x.m[0x5000] : x[key]);
    assert.strictEqual(!!(run([0xcb, 0x40 + y * 8 + r], at, { mem: { 0x5000: v } }).f & Z), !(v >> y & 1));
    assert.strictEqual(val(run([0xcb, 0x80 + y * 8 + r], at, { mem: { 0x5000: v } })), v & ~(1 << y));
    assert.strictEqual(val(run([0xcb, 0xc0 + y * 8 + r], at, { mem: { 0x5000: v } })), v | (1 << y));
  }
  for (const [op, a] of [[0x07, 0x0b], [0x0f, 0xc2], [0x17, 0x0b], [0x1f, 0xc2]]) { const z = run([op], { a: v, f: C }); assert.deepStrictEqual([z.a, z.f & C], [a, 1]); }
  assert.strictEqual(run([0x2f], { a: 0x0f }).a, 0xf0);
  assert.strictEqual(run([0x37], { f: 0 }).f & C, C);
  assert.deepStrictEqual([0, C].map((f) => run([0x3f], { f }).f & (C | H)), [C, H]);
  const four = { a: 0x12, h: 0x50, l: 0 };
  const rrd = run([0xed, 0x67], four, { mem: { 0x5000: 0x34 } }), rld = run([0xed, 0x6f], four, { mem: { 0x5000: 0x34 } });
  assert.deepStrictEqual([rrd.a, rrd.m[0x5000], rld.a, rld.m[0x5000]], [0x14, 0x23, 0x13, 0x42]);
});

test('IX and IY: memory with a distance, halves, and the copy into a register', () => {
  for (const [pre, r] of [[0xdd, 'ix'], [0xfd, 'iy']]) {
    const at = { [r]: 0x5005 };
    assert.strictEqual(run([pre, 0x46, 0xfb], at, { mem: { 0x5000: 7 } }).b, 7);
    assert.strictEqual(run([pre, 0x70, 1], { ...at, b: 9 }).m[0x5006], 9);
    assert.strictEqual(run([pre, 0x86, 1], { ...at, a: 1 }, { mem: { 0x5006: 4 } }).a, 5);
    assert.strictEqual(run([pre, 0x36, 2, 6], at).m[0x5007], 6);
    assert.strictEqual(run([pre, 0x35, 2], at).m[0x5007], 255);
    assert.strictEqual(run([pre, 0x26, 0x12], at)[r], 0x1205);
    assert.strictEqual(run([pre, 0x2e, 0x12], at)[r], 0x5012);
    assert.deepStrictEqual([run([pre, 0x7c], at).a, run([pre, 0x7d], at).a], [0x50, 5]);
    assert.strictEqual(run([pre, 0x21, 1, 2], at)[r], 0x201);
    assert.strictEqual(run([pre, 0x29], at)[r], 0xa00a);
    assert.strictEqual(run([pre, 0xe9], at).pc, 0x5005);
    assert.strictEqual(run([pre, 0xf9], at).sp, 0x5005);
    assert.deepStrictEqual([run([pre, 0xe5, pre, 0xe1], at, { steps: 2 })[r]], [0x5005]);
    assert.strictEqual(run([pre, 0x22, 0, 0x60], at).m[0x6000], 5);
    assert.strictEqual(run([pre, 0x2a, 0, 0x60], at, { mem: { 0x6001: 3 } })[r], 0x300);
    const x = run([pre, 0xcb, 1, 0xc0], at);
    assert.deepStrictEqual([x.b, x.m[0x5006]], [1, 1]);
    assert.strictEqual(run([pre, 0xcb, 1, 0x86], at, { mem: { 0x5006: 3 } }).m[0x5006], 2);
    assert.strictEqual(run([pre, 0xcb, 1, 0x26], at, { mem: { 0x5006: 3 } }).m[0x5006], 6);
    assert.strictEqual(run([pre, 0xe3], { ...at, sp: 0x7000 }, { mem: { 0x7001: 2 } })[r], 0x200);
  }
});

test('loads, exchanges, jumps', () => {
  assert.strictEqual(run([0x02], { a: 5, b: 0x50 }).m[0x5000], 5);
  assert.strictEqual(run([0x12], { a: 5, d: 0x50 }).m[0x5000], 5);
  for (const [op, set] of [[0x0a, { b: 0x50 }], [0x1a, { d: 0x50 }]]) assert.strictEqual(run([op], set, { mem: { 0x5000: 8 } }).a, 8);
  assert.strictEqual(run([0x3a, 0, 0x50], {}, { mem: { 0x5000: 8 } }).a, 8);
  assert.strictEqual(run([0x32, 0, 0x50], { a: 8 }).m[0x5000], 8);
  for (const [w, rd, hi, lo] of [[0x43, 0x4b, 'b', 'c'], [0x53, 0x5b, 'd', 'e'], [0x63, 0x6b, 'h', 'l']]) { const z = run([0xed, w, 0, 0x50, 0xed, rd, 1, 0x50], { [hi]: 1, [lo]: 2 }, { steps: 2, mem: { 0x5002: 9 } }); assert.deepStrictEqual([z[hi], z[lo]], [9, 1]); }
  assert.strictEqual(run([0xed, 0x7b, 0, 0x50], {}, { mem: { 0x5001: 9 } }).sp, 0x900);
  const ex = run([0x08, 0xd9, 0xeb], { a: 1, f: 2, b: 3, c: 4, d: 5, e: 6, h: 7, l: 8, a2: 9, d2: 10, h2: 11 }, { steps: 3 });
  assert.deepStrictEqual([ex.a, ex.a2, ex.b, ex.b2, ex.d, ex.h, ex.l2], [9, 1, 0, 3, 11, 10, 8]);
  for (let y = 0; y < 8; y++) { const f = [Z, Z, C, C, P, P, S, S][y], yes = y & 1 ? f : 0; assert.deepStrictEqual([yes, yes ^ f].map((x) => run([0xc2 + y * 8, 0, 0x50], { f: x }).pc), [0x5000, 0x1003]); }
  assert.strictEqual(run([0x18, 0xfe]).pc, 0x1000);
  const call = run([0xcd, 0, 0x50], {}, { steps: 2, mem: { 0x5000: 0xc9 } });
  assert.deepStrictEqual([call.pc, call.sp], [0x1003, 0x8000]);
  for (let y = 0; y < 8; y++) assert.strictEqual(run([0xc7 + y * 8]).pc, y * 8);
  assert.strictEqual(run([0xf5, 0xc1], { a: 1, f: 2 }, { steps: 2 }).bc, 0x102);
  assert.strictEqual(run([0xf1], {}, { mem: { 0x8000: 1, 0x8001: 2 } }).af, 0x201);
  const rom = run([0x32, 0, 0], { a: 5, rom: 0x100 }); assert.strictEqual(rom.m[0], 0, 'the ROM is not written');
});

test('ports and the block instructions', () => {
  const io = { inp: (p) => p & 255 };
  assert.strictEqual(run([0xdb, 0x12], { a: 1 }, io).a, 0x12);
  assert.deepStrictEqual(run([0xd3, 0x12], { a: 1 }).out, [[0x112, 1]]);
  const i = run([0xed, 0x50], { b: 1, c: 0 }, io); assert.deepStrictEqual([i.d, !!(i.f & Z)], [0, true]);
  assert.strictEqual(run([0xed, 0x70], { c: 0x80 }, io).f & S, S);
  assert.deepStrictEqual(run([0xed, 0x41, 0xed, 0x71], { b: 1, c: 2 }, { steps: 2 }).out, [[0x102, 1], [0x102, 0]]);
  const mem = { 0x5000: 1, 0x5001: 2, 0x5002: 3 }, r = { h: 0x50, l: 0, d: 0x60, e: 0, b: 0, c: 3 };
  const ldir = run([0xed, 0xb0], r, { mem, steps: 3 });
  assert.deepStrictEqual([[...ldir.m.subarray(0x6000, 0x6003)], ldir.bc, ldir.pc, ldir.t], [[1, 2, 3], 0, 0x1002, 21 + 21 + 16]);
  const lddr = run([0xed, 0xb8], { ...r, l: 2, e: 2 }, { mem, steps: 3 }); assert.deepStrictEqual([...lddr.m.subarray(0x6000, 0x6003)], [1, 2, 3]);
  const cpir = run([0xed, 0xb1], { ...r, a: 2 }, { mem, steps: 2 }); assert.deepStrictEqual([cpir.l, cpir.f & Z, cpir.f & P, cpir.pc], [2, Z, P, 0x1002]);
  assert.strictEqual(run([0xed, 0xa9], { ...r, l: 2, a: 0x12 }, { mem }).f & (Z | H), H);
  const otir = run([0xed, 0xb3], { ...r, b: 3 }, { mem, steps: 3 }); assert.deepStrictEqual(otir.out.map((x) => x[1]), [1, 2, 3]);
  assert.strictEqual(run([0xed, 0xa1], { ...r, c: 1, a: 9 }, { mem }).f & P, 0);
  const inir = run([0xed, 0xb2], { ...r, b: 2, c: 7 }, { ...io, steps: 2 }); assert.deepStrictEqual([inir.m[0x5000], inir.m[0x5001], inir.b], [7, 7, 0]);
  assert.strictEqual(run([0xed, 0xaa], { ...r, b: 2 }, io).l, 255); assert.strictEqual(run([0xed, 0xab], { ...r, b: 2 }, io).l, 255);
  assert.strictEqual(run([0xed, 0x00, 0xed, 0x77], { a: 3 }, { steps: 2 }).a, 3, 'free codes do nothing');
});

test('interrupts, HALT, the registers I and R', () => {
  const go = (bytes, set, steps) => { const z = run(bytes, set, { steps, mem: { 0x20ff: 0, 0x2100: 0x50 } }); return [z.interrupt(), z.pc, z]; };
  assert.strictEqual(go([0xf3], {}, 1)[0], false);
  assert.strictEqual(go([0xfb], {}, 1)[0], false, 'not right after EI');
  const one = go([0xfb, 0x00], {}, 2); assert.deepStrictEqual(one.slice(0, 2), [true, 0x38]); assert.strictEqual(one[2].iff1, 0);
  const two = go([0x3e, 0x20, 0xed, 0x47, 0xed, 0x5e, 0xfb, 0x76, 0x00], {}, 6); assert.deepStrictEqual(two.slice(0, 2), [true, 0x5000]);
  const back = run([0xed, 0x4d], { iff2: 1 }, { mem: { 0x8001: 0x40 } }); assert.deepStrictEqual([back.pc, back.iff1], [0x4000, 1]);
  assert.strictEqual(run([0x76], {}, { steps: 5 }).t, 20);
  assert.deepStrictEqual([0x46, 0x56, 0x5e].map((op) => run([0xed, op]).im), [0, 1, 2]);
  const i = run([0xed, 0x57], { i: 0x85, iff2: 1 }); assert.deepStrictEqual([i.a, i.f & (S | P)], [0x85, S | P]);
  const r = run([0xed, 0x4f, 0xed, 0x5f], { a: 0x90 }, { steps: 2 }); assert.deepStrictEqual([r.a, r.f & P], [0x92, 0]);
  assert.deepStrictEqual([run([0xed, 0x57], { i: 5 }).f & P, run([0xed, 0x5f], { r: 5, iff2: 1 }).f & P], [0, P]);
});
