'use strict';
// Modules of the chip music formats, made here: no music of anybody. build[format](r) -> Uint8Array; r = random numbers (rng(seed)) for samples, ornaments
// and patterns, so that every command of a format comes up; `tune` = the bytes of the three channels instead of random ones.
/** repeatable random numbers: r(n) = 0 .. n-1 */
function rng(seed) { let s = seed * 2654435761 >>> 0; return (n) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s >>> 8) / 16777216 * n); }; }

class Image {
  constructor(size) { this.b = new Uint8Array(size); this.at = 0; }
  bytes(o, list) { this.b.set(list, o); return this; }
  word(o, v) { this.b[o] = v & 255; this.b[o + 1] = v >> 8 & 255; return this; }
  text(o, s) { for (let i = 0; i < s.length; i++) this.b[o + i] = s.charCodeAt(i); return this; }
  /** puts the bytes behind everything that is there; -> their place */
  add(list) { const o = this.at; this.bytes(o, list); this.at += list.length; return o; }
}
const some = (r, n, top = 256) => Array.from({ length: n }, () => r(top));
/** the three channels of a pattern: random commands (a command and its parameters are only bytes) and the mark of the end in the first one */
const streams = (r, tune, end, n = 60) => [0, 1, 2].map((c) => [...(tune ? tune[c] : some(r, n)), end, end, end, end, end, end]);
const small = (r) => 1 + r(8);

const build = {
  pt3(r, { tune, version = r(10), table = r(4), mode = 0x20 } = {}) {
    const m = new Image(6000); m.text(0, r(4) ? `ProTracker 3.${version}` : 'Vortex Tracker II 1.0 module').text(30, 'Title').text(66, 'Author');
    m.bytes(98, [mode, table, 1 + r(4), 0, r(2)]).word(103, 210).bytes(201, [0, 3, 6, 255]); m.at = 240;
    for (let i = 0; i < 3; i++) for (const [k, s] of streams(r, tune, 0).entries()) m.word(210 + i * 6 + k * 2, m.add(s));
    for (let i = 0; i < 32; i++) if (i % 5 !== 4) { const n = small(r); m.word(105 + i * 2, m.add([r(n), n, ...some(r, n * 4)])); }
    for (let i = 0; i < 16; i++) if (i !== 9) { const n = small(r); m.word(169 + i * 2, m.add([r(n), n, ...some(r, n)])); }
    return m.b.subarray(0, m.at);
  },
  pt2(r, { tune } = {}) {
    const m = new Image(6000); m.bytes(0, [1 + r(5), 3, r(2)]).text(101, 'Title').bytes(131, [0, 1, 255]).word(99, 140); m.at = 160;
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0).entries()) m.word(140 + i * 6 + k * 2, m.add(s));
    for (let i = 0; i < 32; i++) if (i % 5 !== 4) { const n = small(r); m.word(3 + i * 2, m.add([n, r(n), ...some(r, n * 3)])); }
    for (let i = 0; i < 16; i++) if (i !== 9) { const n = small(r); m.word(67 + i * 2, m.add([n, r(n), ...some(r, n)])); }
    return m.b.subarray(0, m.at);
  },
  pt1(r, { tune } = {}) {
    const m = new Image(6000); m.bytes(0, [2 + r(5), 2, r(2)]).text(69, 'Title').bytes(99, [0, 1, 255]).word(67, 102); m.at = 256;
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0).entries()) m.word(102 + i * 6 + k * 2, m.add(s));
    for (let i = 0; i < 16; i++) if (i % 5 !== 4) { const n = small(r); m.word(3 + i * 2, m.add([n, r(n), ...some(r, n * 3)])); }
    for (let i = 0; i < 16; i++) if (i !== 9) m.word(35 + i * 2, m.add(some(r, 64)));
    return m.b.subarray(0, m.at);
  },
  stc(r, { tune } = {}) {
    const m = new Image(8000); m.b[0] = 1 + r(5); m.text(7, r(2) ? 'My own song' : 'SONG BY ST COMPILE'); m.at = 27;
    for (let i = 0; i < 16; i++) m.add([i === 5 ? 200 : i, ...some(r, 96), r(34), r(20)]);
    m.word(3, m.at); for (let i = 0; i < 16; i++) m.add([i === 5 ? 200 : i, ...some(r, 32)]);
    m.word(1, m.add([2, 1, 0, 2, r(256), 3, 5]));
    const p = m.add(new Array(21).fill(0)); m.word(5, p); m.add([0xff]);
    for (let i = 0; i < 2; i++) { m.b[p + i * 7] = i + 1; for (const [k, s] of streams(r, tune, 0xff).entries()) m.word(p + i * 7 + 1 + k * 2, m.add(s)); }
    return m.b.subarray(0, m.at);
  },
  stp(r, { tune, delta = r(2) * 100 } = {}) {
    const m = new Image(6000), id = r(2); m.b[0] = 1 + r(5);
    if (id) m.text(10, 'KSA SOFTWARE COMPILATION OF ').text(38, 'Title');
    m.at = id ? 63 : 10;
    const at = [0, 1].map(() => streams(r, tune, 0).map((s) => m.add(s)));
    m.word(3, m.at); m.add(at.flat().flatMap((o) => [(o + delta) & 255, (o + delta) >> 8]));
    m.word(1, m.add([2, r(2), 0, 0, 6, r(256)]));
    const obj = (i, size) => { const n = small(r); return m.add([r(4) ? r(n) : 255, n, ...some(r, n * size)]) + delta; };
    const smp = Array.from({ length: 14 }, (_x, i) => obj(i, 4)), orn = Array.from({ length: 15 }, (_x, i) => obj(i, 1));
    m.word(7, m.add([...smp, 9999].flatMap((o) => [o & 255, o >> 8]))); m.word(5, m.add([...orn, 9999].flatMap((o) => [o & 255, o >> 8])));
    m.add([0]);
    return m.b.subarray(0, m.at);
  },
  asc(r, { tune, old = r(2), id = r(2) } = {}) {
    const m = new Image(12000), o = old ? 1 : 2; m.b[0] = r(5); if (!old) m.b[1] = r(2);
    m.bytes(o + 6, [2, 0, 1]); m.at = o + 9;
    if (id) { m.text(m.at, 'ASM COMPILATION OF ').text(m.at + 19, 'Title').text(m.at + 43, r(2) ? 'Author' : ''); m.at += 63; }
    const p = m.at; m.word(o, p); m.at += 12;
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0xff).entries()) m.word(p + i * 6 + k * 2, m.add(s) - p);
    const table = (at, size) => { const t = m.at; m.word(at, t); m.at += 64; for (let i = 0; i < 32; i++) { const n = small(r); m.word(t + i * 2, m.add(Array.from({ length: n }, (_x, j) => [(j === n - 1 ? 32 : 0) | (r(3) ? 0 : 128) | (r(3) ? 0 : 64) | r(32), ...some(r, size - 1)]).flat()) - t); } };
    table(o + 2, 3); table(o + 4, 2);
    if (r(2)) m.word(u(m.b, o + 4) + 62, m.at - u(m.b, o + 4) - 1); // the last ornament lies at the very end
    return m.b.subarray(0, m.at);
  },
  sqt(r, { tune, delta = 100 } = {}) {
    const m = new Image(16000); const W = (at, v) => m.word(at, v + delta); m.at = 10;
    m.add([0, 0]); // the place of the loop
    m.at = 10; W(2, 10); const smp = m.add(new Array(54).fill(0)); W(4, m.at); const orn = m.add(new Array(54).fill(0)); W(6, m.at); const pat = m.add(new Array(16).fill(0));
    for (let i = 1; i < 26; i++) { W(smp + i * 2, m.add([r(34), r(20), ...some(r, 96)])); W(orn + i * 2, m.add([r(34), r(20), ...some(r, 32)])); }
    for (let i = 1; i < 8; i++) W(pat + i * 2, m.add([tune ? tune[i % 3].length : 40, ...(tune ? tune[i % 3] : some(r, 100)), 0]));
    W(8, m.at); W(10, m.at + 7);
    for (let i = 0; i < 3; i++) m.add([0, 1, 2].flatMap(() => [1 + r(7) + 128 * r(2), r(256)]).concat(1 + r(6)));
    m.add([0, 0, 0, 0, 0, 0, 0]);
    return m.b.subarray(0, m.at);
  },
  gtr(r, { tune, version = r(2) ? 0x10 : 0x11 } = {}) {
    const m = new Image(8000), A = 0x100; m.bytes(0, [1 + r(5), 0, 0, 0, version]).word(5, A).text(7, 'Title').bytes(293, [2, r(2), 0, 6]); m.at = 300;
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0xff).entries()) m.word(101 + i * 6 + k * 2, m.add(s) + A);
    for (let i = 0; i < 15; i++) if (i % 5 !== 4) { const n = i === 3 ? 64 : small(r); m.word(39 + i * 2, m.add([r(n) * 4, n * 4 & 255, ...some(r, n * 4)]) + A); }
    for (let i = 0; i < 16; i++) if (i !== 9) { const n = r(8); m.word(69 + i * 2, m.add([r(n + 1), n, ...some(r, n)]) + A); }
    return m.b.subarray(0, m.at);
  },
  ftc(r, { tune, table = r(4), base = 50 } = {}) {
    const m = new Image(8000); if (r(3)) m.text(0, 'Module: ').text(8, 'Title'); m.b[50] = table; m.b[69] = 3 + r(4); m.b[70] = r(2);
    m.bytes(212, [0, 0, 1, r(256), 255]).word(75, 220); m.at = 234; // two patterns, FFFFh, the data
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0xff).entries()) m.word(220 + i * 6 + k * 2, m.add(s) + base);
    m.word(232, 0xffff);
    for (let i = 0; i < 32; i++) if (i % 5 !== 4) { const n = small(r); m.word(82 + i * 2, m.add([0, r(n), n - 1, ...some(r, n * 5)]) + base); }
    for (let i = 0; i < 33; i++) if (i !== 9) { const n = small(r); m.word(146 + i * 2, m.add([0, r(n), n - 1, ...some(r, n * 2)]) + base); }
    m.word(82 + 31 * 2, m.at - 4 + base); m.word(146 + 32 * 2, m.at - 4 + base); // cut off at the end of the file
    return m.b.subarray(0, m.at);
  },
  psc(r, { tune, version = ['1.00', '1.05', 'x.yz'][r(3)] } = {}) {
    const m = new Image(12000), isNew = version !== '1.00'; m.text(0, 'PSC V' + version + ' COMPILATION OF ').text(25, 'Title').text(45, ' BY ').text(49, r(2) ? 'Author' : ''); m.b[73] = 1 + r(5);
    const orn = 76 + 64, smp = orn + 64; m.word(74, orn); m.word(69, smp); m.at = smp;
    const seq = (size, last) => { const n = small(r); return Array.from({ length: n }, (_x, j) => { const v = some(r, size); v[last] = (v[last] & ~32) | (j < n - 1 ? 32 : 0); return v; }).flat(); };
    for (let i = 0; i < 32; i++) { m.word(76 + i * 2, m.add(seq(6, 4)) - (isNew ? 76 : 0)); m.word(orn + i * 2, m.add(seq(2, 0)) - (isNew ? orn : 0)); }
    const pos = [0, 1].map(() => [0, 20 + r(20), ...streams(r, tune, 0xc0).flatMap((s) => { const o = m.add(s); return [o & 255, o >> 8]; })]);
    m.word(71, m.add([...pos[0], ...pos[1], ...pos[0], r(3), 0xff])); m.add(new Array(8).fill(0));
    return m.b.subarray(0, m.at);
  },
  psm(r, { tune, sign = r(2) } = {}) {
    const m = new Image(8000); m.at = 8; if (sign) { m.text(8, 'psm1'); m.at += 5; } m.text(m.at, 'Title'); m.at += 5;
    m.word(0, m.add([0, 0, 1, r(256), 255, r(2) ? 255 : r(2)]));
    const pat = m.add(new Array(14).fill(0)); m.word(6, pat);
    for (let i = 0; i < 2; i++) { m.b[pat + i * 7] = r(5); for (const [k, s] of streams(r, tune, 0xfe).entries()) m.word(pat + i * 7 + 1 + k * 2, m.add(s)); }
    m.word(2, m.add(new Array(30).fill(0))); m.word(4, m.add(new Array(64).fill(0)));
    for (let i = 0; i < 15; i++) if (i % 5 !== 4) { const n = r(8); m.word(u(m.b, 2) + i * 2, m.add([n | r(8) << 5, r(8) << 5 | r(n + 2), ...some(r, (n + 1) * 3)])); }
    for (let i = 0; i < 32; i++) if (i % 5 !== 4) { const n = r(8); m.word(u(m.b, 4) + i * 2, m.add([n, r(2) << 7 | r(n + 2), ...some(r, n + 1)])); }
    if (r(4) === 0) m.word(4, pat); // no ornaments
    return m.b.subarray(0, m.at);
  },
  st1(r, { rows } = {}) {
    const b = new Uint8Array(3009 + 576 * 2), m = new Image(0); m.b = b;
    for (let i = 0; i < 15; i++) { m.bytes(i * 130, some(r, 128)); b[i * 130 + 128] = r(34); b[i * 130 + 129] = r(20); }
    m.bytes(1950, [1, 0, 2, r(256), 32, 0]); b[2462] = 2; m.bytes(2463, some(r, 544)); b[3007] = 1 + r(5); b[3008] = 16 + r(49);
    m.bytes(3009, rows || some(r, 576 * 2).map((v) => (r(3) ? v : 0)));
    return b;
  },
  st3(r, { tune } = {}) {
    const m = new Image(8000); m.b[0] = 1 + r(5); m.at = 64; if (r(2)) m.text(9, 'KSA SOFTWARE COMPILATION OF ').text(37, 'Title');
    m.word(1, m.add([2, 0, 0, r(256), 6]));
    const pat = m.add(new Array(12).fill(0)); m.word(7, pat);
    for (let i = 0; i < 2; i++) for (const [k, s] of streams(r, tune, 0xff).entries()) m.word(pat + i * 6 + k * 2, m.add(s));
    const smp = m.add(new Array(40).fill(0)), orn = m.add(new Array(40).fill(0)); m.word(3, smp); m.word(5, orn); m.b[smp] = 16; m.b[orn] = 16;
    for (let i = 0; i < 16; i++) { m.word(smp + 1 + i * 2, i === 5 ? 7999 : m.add([r(34), r(20), ...some(r, 128)])); m.word(orn + 1 + i * 2, i === 5 ? 7999 : m.add(some(r, 32))); }
    return m.b.subarray(0, m.at);
  },
};
const u = (b, o) => b[o] | (b[o + 1] << 8);

module.exports = { build, rng, Image };
