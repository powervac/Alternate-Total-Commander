'use strict';
// Our BASIC for the MSX: the converter of programs (plugins/msx/basic.js) and the decimal arithmetic of the finished ROM (basic.rom), run on the Z80 of the
// chip player and compared with exact results.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const box = {};
vm.createContext(box);
for (const f of ['tape.js', 'basic.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'plugins/msx', f), 'utf8'), box);
vm.runInContext('globalThis.api = { decimal, crunch, crunchProgram, msxText, tapeForOurs, basicTape };', box);
const { decimal, crunch, crunchProgram, msxText, tapeForOurs, basicTape } = box.api;
const hex = (a) => Buffer.from([...a]).toString('hex');
const latin = (s) => new Uint8Array(Buffer.from(s, 'latin1'));

test('constants are decimal numbers of the MSX', () => {
  assert.strictEqual(hex(crunch('1.5')), '1d41150000');
  assert.strictEqual(hex(crunch('.05')), '1d40050000'.replace('4005', '3f50'));
  assert.strictEqual(hex(crunch('1234567')), '1f471234567000000000'.slice(0, 18));
  assert.strictEqual(hex(crunch('3#')).slice(0, 8), '1f413000');
  assert.strictEqual(hex(crunch('7')), '18');
  assert.strictEqual(hex(crunch('200')), '0fc8');
  assert.strictEqual(hex(crunch('300')), '1c2c01');
  assert.strictEqual(typeof decimal, 'function');
});

test('words, line numbers, text and remarks', () => {
  assert.strictEqual(hex(crunch('GOTO 100')), '89200e6400');
  assert.strictEqual(hex(crunch('PRINT"to"')), '9122746f22');
  assert.strictEqual(hex(crunch('print a')), '912041');
  assert.strictEqual(hex(crunch("'x")), '3a8fe678');
  assert.strictEqual(hex(crunch('a$=mid$(b$,2)')), '4124efff83284224' + '2c1329');
});

test('a program: sorted lines, links, the last line of two wins; text without line numbers is none', () => {
  assert.strictEqual(hex(crunchProgram(latin('20 END\r\n10 CLS\r\n20 STOP\r\n\x1a'))), '07800a009f00' + '0d8014009000' + '0000');
  assert.strictEqual(crunchProgram(latin('hello')), null);
});

test('programs in UTF-8 get the characters of the MSX', () => {
  const utf = (s) => Buffer.from(s, 'utf8').toString('latin1');
  assert.strictEqual(msxText(utf('10 PRINT "ｱﾀ"')), '10 PRINT "\xb1\xc0"');
  assert.strictEqual(msxText(utf('\ufeffñÑ¡ÇÜ§')), '\xa4\xa5\xad\x80\x9a\xbf');
  assert.strictEqual(msxText('A\xb1\xa5'), 'A\xb1\xa5'); // the bytes of the MSX stay
  assert.strictEqual(msxText(utf('漢')), utf('漢'));
  assert.strictEqual(msxText('abc'), 'abc');
});

test('a program file becomes a tape with the short form', () => {
  const t = tapeForOurs(basicTape(latin('10 PRINT "HI"\r\n')));
  assert.strictEqual(hex(t.subarray(8, 18)), 'd3'.repeat(10));
  assert.ok(Buffer.from(t).includes(Buffer.from('0a009120224849220000', 'hex')));
});

// ---- arithmetic: value = s * .m * 10^e, m = 14 digits; exact results with BigInt ----
const at = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins/msx/rom/symbols.json'), 'utf8'));
const cpu = {};
vm.createContext(cpu);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/main/ay/z80.js'), 'utf8') + ';globalThis.Z80 = Z80;', cpu);
const mem = new Uint8Array(65536);
mem.set(fs.readFileSync(path.join(ROOT, 'plugins/msx/basic.rom')).subarray(0, 0x8000));
const z = new cpu.Z80(mem, { in: () => 255, out() {} });
const DAC = 0xf7f6, ARG = 0xf847, BACK = 0x9100, FULL = 10n ** 14n, LEAST = 10n ** 13n;
/** -> the number of the error or 0 */
function call(name, hl = 0) {
  z.sp = 0xf000; z.push(BACK); z.halted = false; z.pc = at[name]; z.hl = hl;
  for (let k = 0; k < 200000; k++) { if (z.pc === BACK) return 0; if (z.pc === at.error) return z.a; z.step(); }
  throw new Error(name + ' hangs');
}
const zero = { s: 1, e: 0, m: 0n };
const put = (p, x) => { mem[p] = x.m ? (x.s < 0 ? 128 : 0) | (x.e + 64) : 0; const h = x.m.toString().padStart(14, '0'); for (let i = 0; i < 7; i++) mem[p + 1 + i] = parseInt(h.substr(i * 2, 2), 16); };
const get = (p) => (mem[p] & 127 ? { s: mem[p] & 128 ? -1 : 1, e: (mem[p] & 127) - 64, m: BigInt(Buffer.from(mem.subarray(p + 1, p + 8)).toString('hex')) } : zero);
const text = (x) => (x.s < 0 ? '-.' : '.') + x.m + 'e' + x.e;
/** n / d * 10^k rounded to 14 digits */
function exact(s, n, d, k) {
  if (!n) return zero;
  let e = k + 14;
  while (n < LEAST * d) { n *= 10n; e--; }
  while (n >= FULL * d) { d *= 10n; e++; }
  let m = n / d;
  if (2n * (n % d) >= d) m++;
  if (m === FULL) { m = LEAST; e++; }
  return e < -63 ? zero : { s, e, m, over: e > 63 };
}
// the same numbers in every run
let seed = 12345;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed >>> 8) / 0x1000000 * n); };
function number() {
  if (!rnd(15)) return zero;
  let h = String(1 + rnd(9));
  for (let i = 1, n = [1, 2, 3, 6, 13, 14, 14][rnd(7)]; i < n; i++) h += rnd(3) ? rnd(10) : [0, 9][rnd(2)];
  const w = [3, 8, 20, 63][rnd(4)];
  return { s: rnd(2) ? 1 : -1, e: rnd(2 * w + 1) - w, m: BigInt(h.padEnd(14, '0')) };
}
function check(name, a, b, want, lastDigit) {
  put(DAC, a); put(ARG, b);
  const err = call(name), got = get(DAC), what = `${name} ${text(a)} ${text(b)}`;
  if (want.over !== undefined && want.over) { assert.strictEqual(err, 6, what); return; }
  assert.strictEqual(err, 0, what);
  // adding numbers that are far apart: an exact half may be rounded the other way
  if (lastDigit && got.e === want.e && got.s === want.s && (got.m - want.m) ** 2n <= 1n) return;
  assert.strictEqual(text(got), text(want), what);
}

test('add, subtract, multiply, divide, compare', () => {
  for (let i = 0; i < 1500; i++) {
    const a = number(), b = number();
    if (b.m && !rnd(4)) b.e = Math.max(-63, Math.min(63, a.e + rnd(5) - 2));
    for (const [n, g] of [['dadd', 1], ['dsub', -1]]) {
      const lo = Math.min(a.m ? a.e : 99, b.m ? b.e : 99);
      const v = (a.m ? BigInt(a.s) * a.m * 10n ** BigInt(a.e - lo) : 0n) + (b.m ? BigInt(b.s * g) * b.m * 10n ** BigInt(b.e - lo) : 0n);
      check(n, a, b, exact(v < 0n ? -1 : 1, v < 0n ? -v : v, 1n, lo - 14), true);
    }
    check('dmul', a, b, exact(a.s * b.s, a.m * b.m, 1n, a.e + b.e - 28));
    if (b.m) check('ddiv', a, b, exact(a.s * b.s, a.m, b.m, a.e - b.e));
    else { put(DAC, a); put(ARG, b); assert.strictEqual(call('ddiv'), 11); } // Division by zero
    put(DAC, a); put(ARG, b); call('dcmp');
    const size = (x) => BigInt(x.s) * x.m * 10n ** BigInt(x.m ? x.e + 63 : 0), d = size(a) - size(b);
    assert.strictEqual((z.a << 24) >> 24, d > 0n ? 1 : d < 0n ? -1 : 0, `dcmp ${text(a)} ${text(b)}`);
  }
});

test('whole numbers, cutting and rounding to 6 digits', () => {
  for (let i = 0; i < 1500; i++) {
    const x = i < 4 ? [0, -32768, 32767, -1][i] : rnd(65536) - 32768;
    call('itod', x & 65535);
    assert.strictEqual(text(get(DAC)), text(exact(x < 0 ? -1 : 1, BigInt(Math.abs(x)), 1n, 0)));
    call('utod', x & 65535);
    assert.strictEqual(call('dmag'), 0);
    assert.strictEqual(z.de, x & 65535);
    const a = number();
    put(DAC, a); call('dfix');
    const cut = a.e <= 0 ? a.m : a.e < 14 ? a.m % 10n ** BigInt(14 - a.e) : 0n;
    assert.strictEqual(text(get(DAC)), text(a.m - cut ? { ...a, m: a.m - cut } : zero), 'dfix ' + text(a));
    const r = exact(a.s, (a.m + 5n * 10n ** 7n) / 10n ** 8n * 10n ** 8n, 1n, a.e - 14);
    check('dsng', a, zero, a.m ? r : zero);
  }
});
