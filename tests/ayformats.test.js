'use strict';
// The decoders of the tracker formats of the chip player (src/main/ay/fmt_*.js, pt2.js) with modules made here (tests/helpers/aymodules.js):
// a short tune that is known note by note, and many modules of random commands, for which the values of the chip must stay possible and the music must end.
const test = require('node:test');
const assert = require('node:assert');
const { loadEngine } = require('./helpers/engine.js');
const { build, rng } = require('./helpers/aymodules.js');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'src', 'main', 'ay');
const files = ['ay.js', 'z80.js', 'pt2.js', ...fs.readdirSync(dir).filter((f) => /^fmt_.*\.js$/.test(f)).sort()]; // the order of aymusic-proc.js
const { FORMATS, renderModule, PT3_TABLES, PT2_TABLE, ST_TABLE } = loadEngine(files, ['FORMATS', 'renderModule', 'PT3_TABLES', 'PT2_TABLE', 'ST_TABLE']);
const create = (ext, b) => FORMATS.find((f) => f.exts.includes(ext)).create(b, ext);
const bytes = (s) => Uint8Array.from(Buffer.from(s, 'latin1'));

/** the registers of the chip frame by frame, until the music ends (at most n) */
function play(p, n = 3000) {
  const out = [], regs = new Uint8Array(32);
  while (out.length < n) { regs[13] = 255; if (!p.frame(regs)) break; out.push(regs.slice(0, 14)); }
  return out;
}
const possible = (f) => f[1] < 16 && f[3] < 16 && f[5] < 16 && f[7] < 64 && f[8] < 32 && f[9] < 32 && f[10] < 32 && (f[13] < 16 || f[13] === 255);

for (const ext of Object.keys(build)) {
  test(`${ext}: random commands give possible values of the chip and an end; the loop goes back`, () => {
    let sound = 0, frames = 0, again = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const b = build[ext](rng(seed));
      const p = create(ext, b);
      const got = play(p);
      const bad = got.find((f) => !possible(f));
      assert.ok(!bad, `${ext} ${seed}: ${bad}`);
      frames += got.length;
      sound += got.filter((f) => f[8] || f[9] || f[10]).length;
      if (got.length < 3000 && p.loopBack()) again += play(p, 50).length;
    }
    assert.ok(sound > frames / 10 && frames > 5000 && again > 40, `${sound} of ${frames}, ${again}`);
  });
  test(`${ext}: a damaged file is an error or music, never a hang`, () => {
    const r = rng(7);
    let refused = 0;
    for (let i = 0; i < 400; i++) {
      let b = build[ext](rng(i + 1)).slice();
      if (i % 4 === 0) b = b.subarray(0, r(b.length)); else for (let k = r(6); k >= 0; k--) b[r(i % 2 ? 110 : b.length)] = r(2) ? r(256) : 0;
      try { play(create(ext, b), 300); } catch (e) { assert.ok(/[а-я]/.test(e.message) || e instanceof Error, String(e.stack)); refused++; }
    }
    assert.ok(refused > 5, String(refused));
  });
}

test('a note is heard as its tone', () => {
  const r = rng(3);
  const tone = (p) => { const f = play(p, 4); return f[0][0] | f[0][1] << 8; };
  const p = (ext, tune, more) => tone(silent(create(ext, build[ext](r, { tune, ...more }))));
  /** samples and ornaments that change nothing: only the notes stay */
  function silent(x) { for (const k of ['samples', 'orns']) for (const s of Object.values(x.m[k])) for (const l of (s && (s.lines || s)) || []) for (const f of ['vib', 'effect', 'tone', 'toneOff', 'gliss', 'dev', 'note']) if (typeof l === 'object' && f in l) l[f] = 0; for (const o of Object.values(x.m.orns)) if (o) { const l = o.lines || o; if (typeof l[0] === 'number') l.fill(0); } return x; }
  const one = (n) => [[n], [n], [n]];
  assert.strictEqual(p('pt3', one(0x50 + 33), { version: 6, table: 1 }), PT3_TABLES.st[33]);
  assert.strictEqual(p('pt2', one(0x80 + 33)), PT2_TABLE[33]);
  assert.strictEqual(p('pt1', one(33)), PT2_TABLE[33]);
  assert.strictEqual(p('stc', one(33)), ST_TABLE[33]);
  assert.strictEqual(p('st3', one(33)), ST_TABLE[33]);
  assert.strictEqual(p('stp', one(34)), ST_TABLE[33]);
  assert.strictEqual(p('gtr', one(33)), PT3_TABLES.st[33]);
  assert.strictEqual(p('ftc', one(0x60 + 33), { table: 1 }), ST_TABLE[33]);
  assert.strictEqual(p('ftc', one(0x60 + 33), { table: 2 }), PT3_TABLES.ftc[33]);
  assert.strictEqual(p('asc', one(33)), PT3_TABLES.asc[33]);
  assert.strictEqual(p('psc', [[33, 0xc0], [33, 0xc0], [33, 0xc0]]), PT3_TABLES.asc[33]);
  assert.strictEqual(p('psm', one(15)), PT3_TABLES.psm[33]);
});

test('titles, two chips in one PT3, the sound of a whole module', () => {
  assert.strictEqual(create('pt3', build.pt3(rng(1))).title, 'Title - Author');
  for (const ext of ['ftc', 'stp', 'psm', 'gtr', 'psc', 'st3', 'pt1', 'pt2']) assert.ok([1, 2, 3, 4, 5, 6].some((i) => /^Title/.test(create(ext, build[ext](rng(i))).title)), ext);
  const two = create('pt3', build.pt3(rng(1), { version: 7, mode: 3 }));
  assert.match(two.constructor.name, /TS/);
  assert.ok(renderModule(two, { maxSeconds: 1, loops: 1 }).L.length > 1000);
  for (const ext of Object.keys(build)) { const w = renderModule(create(ext, build[ext](rng(5))), { maxSeconds: 1, loops: 2 }); assert.ok(w.L.every((x) => x >= 0 && x <= 1.5) && w.L.length > 1000, ext); }
});

// ------------------------------------------------------------ Vortex Tracker as text
const SAMPLE = ['TNE +000_ +00_ F_ L', 'tne -00F^ -1F^ 8+', 'tNe +123_ +02_ 1-'];
const vortex = ({ head = 'Version=3.5', order = 'L0,1', rows = [], more = '', speed = 'Speed=3', sample = SAMPLE } = {}) => bytes(`\n[Module]\n${head}\nTitle=Song\nAuthor=Me\nNoteTable=1\n${speed}\nPlayOrder=${order}\n\n[Ornament1]\nL0,3,-2\n\n[Sample1]\n${sample.join('\n')}\n\n${more}[Pattern0]\n${rows.join('\n')}\n\n[Pattern1]\n0100|05|C-4 1F.F ....|--- .... ....|R-- .... ....\n`);

test('Vortex text: notes, ornaments, envelopes, every command', () => {
  const p = create('txt', vortex({ rows: ['0123|1F|A-4 1E1F 1101|C#5 A... 22..|F-3 1F.8 B004', ...['1102', '2102', '3102', '4001', '5001', '6012', '9101', 'A101', 'B...', 'C...'].map((c) => `..20|..|C-4 1... ${c}|--- .... ....|D-4 .1.. ....`)] }));
  const f = play(p);
  assert.strictEqual(p.title, 'Song - Me');
  assert.ok(f.length >= 11 * 3 && f.every(possible));
  assert.strictEqual(f[0][13], 14);
  assert.strictEqual(p.loopBack(), true);
  assert.ok(play(p).length > 0);
  assert.strictEqual(create('txt', vortex({ order: '9' })).frame(new Uint8Array(16)), false, 'a pattern that is not there');
  assert.strictEqual(create('txt', bytes('[Module]\r\nSpeed=3\r\nPlayOrder=0\r\nAuthor=Me\r\n')).title, 'Me');
});
test('Vortex text: what is not right is refused', () => {
  const row = (r) => ({ rows: [r] });
  for (const [o, re] of [[{ head: 'Version=2.0' }, /версия/], [{ head: 'nothing' }, /строка заголовка/], [{ speed: 'Speed=0' }, /нет темпа/], [{ sample: ['TNE +000_ +00_'] }, /строка сэмпла/], [{ sample: ['TNE *000_ +00_ F_ L'] }, /знак/], [{ sample: ['TNE +000_ +00_ F_'] }, /метки цикла/],
    [row('0|1|x'), /строка паттерна/], [row('0|1|a b|a b c|a b c'), /канал/], [row('0|1|--- ... ....|--- .... ....|--- .... ....'), /параметры/], [row('0|1|--- .... ...|--- .... ....|--- .... ....'), /команда/], [row('0|1|H-9 .... ....|--- .... ....|--- .... ....'), /нота/], [row('0|Z|--- .... ....|--- .... ....|--- .... ....'), /неверное число/]]) assert.throws(() => create('txt', vortex(o)), re);
  assert.throws(() => create('txt', bytes('')), /Module/);
});

// ------------------------------------------------------------ dumps of the registers, samples, programs
const { lh5 } = require('./helpers/lh5.js');
const be32 = (v) => [v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255], be16 = (v) => [v >> 8 & 255, v & 255], le32 = (v) => be32(v).reverse();
const str = (...a) => a.flatMap((s) => [...Buffer.from(s, 'latin1'), 0]);
const raw = (...parts) => Uint8Array.from(parts.flat());
/** the same frames, all values of register 0 first, then register 1 ... */
const turned = (frames) => frames[0].flatMap((_x, i) => frames.map((f) => f[i]));
const FRAMES = [0, 1, 2].map((f) => Array.from({ length: 16 }, (_x, i) => (i === 13 ? 255 : f * 3 + (i === 1 || i === 3 ? 1 : i))));
const first14 = FRAMES.map((f) => f.slice(0, 14));
const ym = (sig, frames, { attrs = 1, clock = 2000000, rate = 50, loop = 0, drums = [], extra = 0, count = frames.length } = {}) => raw(str(sig + 'LeOnArD!').slice(0, 12), be32(count), be32(attrs), be16(drums.length), be32(clock), be16(rate), be32(loop), be16(extra), new Array(extra).fill(9), drums.flatMap((d) => [...be32(d.length), ...d]), str('Song', 'Me', 'note'), attrs & 1 ? turned(frames) : frames.flat());

test('YM: versions 2, 3, 3b, 5 and 6, both orders of the bytes, packed with LHA', () => {
  const y3 = raw([...Buffer.from('YM3!')], turned(first14));
  assert.deepStrictEqual(play(create('ym', y3)).map((f) => [...f]), first14);
  const b = create('ym', raw([...Buffer.from('YM3b')], turned(first14), be32(2)));
  play(b); assert.strictEqual(b.loopBack(), true); assert.strictEqual(play(b).length, 1);
  const none = create('ym', y3); assert.strictEqual(none.loopBack(), false);
  for (const attrs of [0, 1]) { const p = create('ym', ym('YM5!', FRAMES, { attrs, extra: 3, clock: 5, rate: 0 })); assert.deepStrictEqual([p.title, p.clock, p.frameRate], ['Song - Me', 2000000, 50]); assert.deepStrictEqual(play(p).map((f) => [...f]), first14); }
  assert.strictEqual(play(create('ym', ym('YM5!', FRAMES, { count: 99 }))).length, 3, 'fewer frames than the header says');
  const packed = (method, data) => { const h = [0, 0, ...Buffer.from(`-lh${method}-`), ...le32(data.length), ...le32(y3.length), 0, 0, 0, 0, 0x20, 0, 1, 65, 0, 0]; h[0] = h.length - 2; return raw(h, [...data]); };
  assert.deepStrictEqual(play(create('ym', packed(0, y3))).map((f) => [...f]), first14);
  assert.deepStrictEqual(play(create('ym', packed(5, lh5(y3)))).map((f) => [...f]), first14);
  assert.throws(() => create('ym', packed(1, y3)), /не поддерживается/);
  assert.throws(() => create('ym', bytes('what is this')), /неизвестная/);
  assert.throws(() => create('ym', bytes('YM6!LeOnAr??' + '0'.repeat(99))), /сигнатура/);
  assert.throws(() => create('ym', bytes('YM3!12')), /нет данных/);
});
test('YM: digital drums, SID voices, the sync buzzer', () => {
  const fx = (sig, set, drums = [[1, 15, 200]]) => { const f = new Array(16).fill(0); f[13] = 255; Object.entries(set).forEach(([i, v]) => { f[i] = v; }); const p = create('ym', ym(sig, [f], { drums, attrs: 5 })); play(p); return [...p.fx].map(({ type, voice, freq, vol, shape, data }) => [type, voice, Math.round(freq), vol ?? shape ?? data.length]); };
  const T = Math.round(2457600 / (4 * 10));
  assert.deepStrictEqual(fx('YM6!', { 1: 0x10, 6: 0x20, 14: 10, 8: 7 }), [['sid', 0, T, 7]]);
  assert.deepStrictEqual(fx('YM6!', { 1: 0x60, 6: 0x20, 14: 10, 9: 0 }), [['drum', 1, T, 3]]);
  assert.deepStrictEqual(fx('YM6!', { 3: 0xf0, 8: 0x20, 15: 10, 10: 9 }), [['sync', undefined, T, 9]]);
  assert.deepStrictEqual([fx('YM6!', { 1: 0x90, 6: 0x20, 14: 10 }), fx('YM6!', { 1: 0x10 }), fx('YM6!', { 1: 0xd0 }), fx('YM6!', { 1: 0x50, 6: 0x20, 14: 10, 8: 5 })], [[], [], [], []]);
  assert.deepStrictEqual(fx('YM5!', { 1: 0x20, 6: 0x20, 14: 10, 9: 5, 3: 0x30, 8: 0x20, 15: 10 }), [['sid', 1, T, 5], ['drum', 2, T, 3]]);
  assert.deepStrictEqual(fx('YM5!', { 1: 0x20 }), []);
  const mad = (r) => { const f = new Array(14).fill(0); Object.entries(r).forEach(([i, v]) => { f[i] = v; }); const p = create('ym', raw([...Buffer.from('YM2!')], f)); return [play(p)[0], p.fx]; };
  const [regs, list] = mad({ 10: 0x81, 11: 5, 12: 10 });
  assert.deepStrictEqual([regs[7] & 0x24, regs[11], regs[12], regs[13], list[0].voice, list[0].data.length], [0x24, 5, 0, 10, 2, 631]);
  assert.deepStrictEqual([mad({ 13: 255 })[0][13], mad({ 10: 0xff, 12: 1 })[1].length], [255, 0]);
});
test('VTX: the header, the packed registers, what is refused', () => {
  const vtx = ({ id = 'ay', clock = 1750000, rate = 50, size = 42, author = 'Me' } = {}) => raw([...Buffer.from(id)], 1, [2, 0], le32(clock), rate, [0, 0], le32(size), str('Song', author, 'a', 'b', 'c'), [...lh5(Uint8Array.from(turned(first14)))]);
  const p = create('vtx', vtx());
  assert.deepStrictEqual([p.title, p.clock, p.frameRate], ['Song - Me', 1750000, 50]);
  assert.deepStrictEqual(play(p).map((f) => [...f]), first14);
  assert.strictEqual(p.loopBack(), true);
  const q = create('vtx', vtx({ id: 'ym', clock: 1, rate: 0, author: '' })); assert.deepStrictEqual([q.title, q.clock, q.frameRate], ['Song', 1773400, 50]);
  assert.throws(() => create('vtx', vtx({ id: 'zz' })), /сигнатура/); assert.throws(() => create('vtx', vtx({ size: 5 })), /размер/);
});
test('the unpacker of LHA: long repeats, a single symbol, every length of a code, damaged data', () => {
  const { lh5Decode } = loadEngine(files, ['lh5Decode']);
  const r = rng(9);
  for (const data of [new Uint8Array(5000), Uint8Array.from({ length: 20000 }, () => r(256)), Uint8Array.from({ length: 30000 }, (_x, i) => (i % 700 < 600 ? i % 7 : r(200))), bytes('abc'.repeat(3000) + 'x'), Uint8Array.from({ length: 70000 }, () => Math.min(255, Math.floor(-Math.log2(1 - r(65536) / 65536) * 3)))]) {
    assert.ok(Buffer.from(lh5Decode(lh5(data), 0, data.length)).equals(Buffer.from(data)));
  }
  let errors = 0;
  for (let i = 0; i < 300; i++) { const junk = Uint8Array.from({ length: 200 }, () => r(256)); try { lh5Decode(junk, 0, 500); } catch (e) { assert.match(e.message, /LH5/); errors++; } }
  assert.ok(errors > 0);
});
test('AYC: the packed streams of the registers, damaged files', () => {
  /** every stream: the first bytes as they are, then a repeat from the window */
  const ayc = (n, sizes = new Array(14).fill(1), end = []) => {
    const head = [n & 255, n >> 8], body = []; let at = 50;
    const one = sizes.map((s, reg) => [reg, 0b00000001, reg + 1, 7, 7, 7, 7, 7, 7, (256 - (n - 8)) & 255, 0, ...(s === 4 ? [0] : []), 0]);
    one.forEach((s, reg) => { head.push(sizes[reg], (at - reg * 3 - 4) & 255, (at - reg * 3 - 4) >> 8); body.push(...s); at += s.length; });
    while (head.length < 50) head.push(0);
    return raw(head, body, end);
  };
  const f = play(create('ayc', ayc(12, [1, 4, ...new Array(12).fill(1)])));
  assert.strictEqual(f.length, 12);
  assert.deepStrictEqual(f.slice(0, 10).map((x) => x[4]), [4, 5, 7, 7, 7, 7, 7, 7, 4, 5]);
  assert.strictEqual(play(create('ayc', ayc(8 + 256))).length, 264, 'the window is used round and round');
  const bad = (change, re) => { const b = ayc(12); change(b); assert.throws(() => create('ayc', b), re); };
  bad((b) => { b[0] = 0; }, /нет кадров/); bad((b) => { b[2] = 3; }, /заголовок/); bad((b) => { b[0] = 9; }, /ошибка данных/);
  assert.throws(() => create('ayc', new Uint8Array(9)), /короткий/);
  assert.throws(() => create('ayc', ayc(12).slice(0, -3)), /конец данных/);
});
test('MIX1 and YM-Tracker: samples', () => {
  const mix = ({ attr = 0, blocks = [[0, 100, 2, 22050]], sign = 'LeOnArD!', n = blocks.length } = {}) => raw(str('MIX1' + sign).slice(0, 12), be32(attr), be32(200), be32(n), blocks.flatMap(([s, l, rep, f]) => [...be32(s), ...be32(l), ...be16(rep), ...be16(f)]), str('Song', 'Me', ''), new Array(200).fill(192));
  const m = create('ym', mix({ blocks: [[0, 100, 2, 22050], [0, 100, 1, 0], [150, 100, 1, 8000]] }));
  assert.strictEqual(m.title, 'Song - Me');
  const w = renderModule(m, { maxSeconds: 10, loops: 2 }); assert.strictEqual(w.L.length, 200 * 2 * 2); assert.ok(Math.abs(w.L[50] - 0.45) < 0.01);
  assert.ok(m.renderPCM({}).L.length === 400); assert.ok(create('ym', mix({ attr: 1 })).renderPCM({}).L[5] < 0);
  assert.throws(() => create('ym', mix({ sign: 'LeOnAr??' })), /MIX1/); assert.throws(() => create('ym', mix({ n: 0 })), /блоков/);
  const ymt = ({ sig = 'YMT1', voices = 2, rate = 50, frames = 3, loop = 0, attr = 0, sign = 'LeOnArD!', score = [[0, 63, 0x20, 0], [1, 0x40 | 63, 0x20, 0], [0xff, 63, 0x20, 0], [9, 63, 0x20, 0], [0, 0, 0, 0], [0xff, 0, 0, 0]], cut = 0 } = {}) => {
    const s = attr & 1 ? turned([0, 1, 2].map((f) => score.slice(f * 2, f * 2 + 2).flat())) : score.flat();
    return raw(str(sig + sign).slice(0, 12), be16(voices), be16(rate), be32(frames), be32(loop), be16(2), be32(attr), str('Song', '', ''), [300, 50].flatMap((n) => [...be16(n), ...(sig === 'YMT2' ? [...be16(20), 0, 0] : []), ...new Array(n).fill(255)]), s.slice(0, s.length - cut));
  };
  const sound = (o, more = {}) => create('ym', ymt(o)).renderPCM(more).L;
  const plain = sound({}); assert.strictEqual(plain.length, 882 * 3); assert.ok(plain[10] > 0);
  assert.deepStrictEqual([...sound({ attr: 1 })], [...plain], 'the other order of the bytes');
  assert.strictEqual(sound({ loop: 1, rate: 0 }, { loops: 2 }).length, 882 * 5); assert.strictEqual(sound({ loop: 99 }, { loops: 2, maxSeconds: 0.05 }).length, 882 * 3);
  assert.ok(sound({ sig: 'YMT2', attr: 0x10000000 }).some((x) => x > 0));
  for (const [o, re] of [[{ sign: 'LeOnAr??' }, /YMT/], [{ voices: 0 }, /заголовок/], [{ voices: 9 }, /заголовок/], [{ frames: 0 }, /заголовок/], [{ cut: 3 }, /не хватает/]]) assert.throws(() => create('ym', ymt(o)), re);
});
test('ZXAYEMUL: a program of the Z80 plays', () => {
  const word = (v) => be16(v & 0xffff);
  /** header, one song: strings, points, blocks */
  const ay = ({ code = [0x01, 0xfd, 0xff, 0x3e, 0x08, 0xed, 0x79, 0x06, 0xbf, 0x3e, 0x0f, 0xed, 0x79, 0xc9], play: pl = 0x8010, init = 0x8000, len = 0, sign = 'ZXAYEMUL', points = 60, blocks = 66, addr = 0x8000, cut = 0, data = 40, songs = 26, song = 0, irq = [0x3e, 13, 0x01, 0xfd, 0xff, 0xed, 0x79, 0x06, 0xbf, 0x3e, 10, 0xed, 0x79, 0xed, 0x78, 0xd3, 0xfe, 0xaf, 0xd3, 0xfe, 0xc9], size = 64, block2 = [] } = {}) => {
    const b = raw([...Buffer.from(sign)], [0, 1, 0, 0], word(14 + 80 - 12), word(0), 0, song, word(songs ? songs - 18 : 0));
    const m = new Uint8Array(260); m.set(b.subarray(0, 20)); const w = (o, v) => m.set(word(v), o);
    w(12, 100 - 12); w(18, songs ? songs - 18 : 0); w(26, 110 - 26); w(28, data ? data - 28 : 0);
    m.set([1, 2, 3, 4], 40); w(44, len); w(46, 0); m.set([0x12, 0x34], 48); w(50, points ? points - 50 : 0); w(52, blocks ? blocks - 52 : 0);
    w(60, 0xf000); w(62, init); w(64, pl);
    w(66, addr); w(68, size); w(70, 130 - 70); m.set(block2, 72);
    m.set(str('Me'), 100); m.set(str('Song'), 110); m.set(code, 130); m.set(irq, 146);
    return m.subarray(0, m.length - cut);
  };
  const p = create('ay', ay()); const f = play(p, 5);
  assert.strictEqual(p.title, 'Song - Me'); assert.deepStrictEqual([f[4][8], f[4][13], p.beeper.ev.length], [15, 10, 2]);
  // without an author; the program reads a register of the chip and writes it to another one
  const quiet = ay({ code: [0x01, 0xfd, 0xff, 0x3e, 0x08, 0xed, 0x79, 0xed, 0x78, 0xc9] }); quiet[12] = quiet[13] = 0; const q = create('ay', quiet); play(q, 2); assert.strictEqual(q.title, 'Song');
  assert.strictEqual(play(create('ay', ay({ len: 7 })), 20).length, 7);
  assert.strictEqual(play(create('ay', ay({ init: 0, play: 0, code: [0xfb, 0x76, 0x18, 0xfc] })), 3).length, 3, 'a program without an interrupt routine');
  assert.strictEqual(play(create('ay', ay({ size: 9999, block2: [0xff, 0xf0, 0, 99, 0, 60, 0, 0] })), 3).length, 3, 'blocks that are longer than the file or the memory');
  assert.strictEqual(play(create('ay', ay({ code: [0x18, 0xfe] })), 3).length, 3, 'without interrupts');
  assert.strictEqual(play(create('ay', ay({ block2: [1, 1], cut: 186 })), 1).length, 1);
  for (const [o, re] of [[{ sign: 'ZXAYxxxx' }, /сигнатур/], [{ songs: 0 }, /списка/], [{ data: 0 }, /данных песни/], [{ points: 0 }, /точек/], [{ blocks: 0 }, /точек/], [{ addr: 0 }, /блоков/]]) assert.throws(() => create('ay', ay(o)), re);
});

test('after the end every player stays silent', () => {
  for (const ext of Object.keys(build)) {
    let p;
    for (let seed = 1; ; seed++) { p = create(ext, build[ext](rng(seed), { tune: ext === 'sqt' ? [[0x6f], [0x6f], [0x6f]] : ext === 'psc' ? [[0xc0], [0xc0], [0xc0]] : undefined })); if (play(p, 20000).length < 20000) break; assert.ok(seed < 40, ext); }
    assert.strictEqual(p.frame(new Uint8Array(16)), false, ext);
  }
});
test('tables that are empty, cut off or point outside', () => {
  const u16 = (b, o) => b[o] | b[o + 1] << 8;
  const change = (ext, f, opt) => { const b = build[ext](rng(4), opt).slice(); const c = f(b); return () => create(ext, c || b); };
  for (const [ext, f, re] of [
    ['psc', (b) => { b[u16(b, 71) + 1] = 255; }, /пустой/], ['pt3', (b) => { b[201] = 255; }, /пустой/], ['ftc', (b) => { b[212] = 255; }, /пустой/], ['ftc', (b) => { b[212] = 254; return b.subarray(0, 900); }, /номер паттерна/],
    ['psm', (b) => { b[u16(b, 0)] = 255; }, /пустой/], ['pt1', (b) => { b[99] = 255; }, /список позиций/], ['pt1', (b) => { b[99] = 31; return b.subarray(0, 257); }, /указатель/], ['stp', (b) => { b[u16(b, 1) + 2] = 255; b[3] = (b.length - 100) & 255; b[4] = (b.length - 100) >> 8; }, /паттерна/],
    ['pt2', (b) => { b[131] = 255; }, /пустой/], ['gtr', (b) => { b[293] = 0; }, /пустой/], ['st1', (b) => { b[3007] = 0; }, /заголовок/], ['st1', (b) => { b[1950] = 0; }, /номер паттерна/], ['st3', (b) => { b[u16(b, 1) + 2] = 252; b[7] = (b.length - 100) & 255; b[8] = (b.length - 100) >> 8; }, /номер паттерна/]]) assert.throws(change(ext, f), re, ext);
  /** a table at the very end of the file: what is missing is not read */
  const atEnd = (ext, o, list) => change(ext, (b) => { const c = new Uint8Array(b.length + list.length); c.set(b); c.set(list, b.length); c[o] = b.length & 255; c[o + 1] = b.length >> 8; return c; })();
  assert.strictEqual(atEnd('stc', 1, [9, 1, 0]).m.pos.length, 1);
  assert.strictEqual(atEnd('stp', 1, [9, 0, 0, 0]).m.pos.length, 1);
  assert.strictEqual(atEnd('st3', 1, [9, 0, 0]).m.pos.length, 1);
  assert.strictEqual(create('stc', raw([3, 40, 0, 50, 0, 60, 0], new Array(33).fill(0), [0, 1, 0], new Array(100).fill(0))).m.pos.length, 1, 'a file that ends inside the samples');
  assert.strictEqual(create('sqt', build.sqt(rng(4)).slice(0, -1)).m.pos.length, 3);
  const psc = build.psc(rng(4), { version: '1.05' }), long = new Uint8Array(psc.length + 7); long.set(psc);
  for (const [o, base] of [[76, 76], [140, 140]]) { const at = long.length - 7 - base; long[o] = at & 255; long[o + 1] = at >> 8; } long.fill(0x20, psc.length); // the last sample and the last ornament have no end
  assert.ok(create('psc', long).m.samples[0].length === 1);
});
test('rare commands', () => {
  const end = [0xc0]; // PSC: envelope on without values, a glide of speed 0
  assert.ok(play(create('psc', build.psc(rng(4), { tune: [[33, ...end], [0x7a, 0, 0, 0, 0x6d, 0, 33, 0xc0, 0x7a, 0, 5, 0, 0xc0, 0x7a, 3, 0, 0, 0xc0], [33, ...end]] }))).every(possible));
  assert.ok(play(create('asc', build.asc(rng(4), { tune: [[0xf9, 0, 33], [0xf9, 0, 0x56], [33]] }))).every(possible));
  assert.ok(play(create('txt', vortex({ order: '0', rows: ['1..|.|C-4 1.1F ....|--- .... ....|C-4 1E.. ....'] }))).length > 0);
  assert.throws(() => create('txt', bytes('[Module]\nSpeed=3\nPlayOrder=0\n\n[Pattern0]\n..|..|C-4 Z... ....|--- .... ....|--- ..*. ....\n')), /число/);
  assert.strictEqual(create('txt', bytes('[Module]\nSpeed=3\nPlayOrder=0\n\n[Ornament1]')).m.orns[1].lines.length, 1);
});
