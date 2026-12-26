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

// ---- the whole BASIC on a small MSX (tests/helpers/msxmachine.js): the command line ----
const { Machine } = require('./helpers/msxmachine.js');
const started = (o) => new Machine(o).run();
const LINES = ['A=1.5:B=.05:C=1E10:D=1D5:E=3#:F=4!:G=123456:H=1234567:I=32767:J=32768:K=5%:L=9:M=10:N=255:O=256', 'A=32767!:B=32768!:C=99999!:E=12345!',
  'FORI=1TO10STEP-1:NEXTI,J', 'IFA=1THEN100ELSE200', 'ON A GOTO 10,20,30:ONKEYGOSUB100,,300', 'PRINT"a;b":?"x', 'REM hello print 5', "A=1'comment goto 5",
  'DATA a,"b:c",12:PRINTA', 'A=&HFF+&O17+&h0', 'A$=LEFT$(B$,2)+MID$(C$,1)+CHR$(65)', 'INTERVALON:ONINTERVAL=60GOSUB50', 'PUTSPRITE0,(X,Y),15,1', 'DEFFNA(X)=X*2',
  'LINE(0,0)-(255,191),15,BF', 'VPOKE BASE(5)+1,PEEK(&HF3B0)', 'PRINTUSING"##.##";3.14159265', 'X1=5:X10=7', 'LIST10-20', 'A=1.23456789012345',
  'B=1E-20:C=.000001:D=12345.678', 'RESTORE100:RETURN200:RESUMENEXT', 'A=B\\C MOD D XOR NOT E', 'print tab(5);spc(3)', 'A=40000:B=100000:C=999999:D=1000000', 'PLAY"CDE","EFG"'];

test('command line: a typed line becomes the same short form as in basic.js, and LIST gives a text with the same meaning', () => {
  const m = started();
  for (const l of LINES) {
    const want = hex(crunch(l)), got = () => hex(m.mem.subarray(0x8005, m.w(0x8001) - 1));
    m.type('NEW', '10 ' + l);
    assert.strictEqual(got(), want, l);
    const text = m.type('LIST').replace(/\nOk\n$/, '');
    m.type('NEW', text);
    assert.strictEqual(got(), want, text);
  }
});

test('command line: lines are put in order, replaced and deleted; LIST, DELETE, NEW', () => {
  const m = started();
  assert.strictEqual(m.type('30 PRINT 3', '10 PRINT 1', '20 PRINT 2', '10 PRINT "longer than before"', 'LIST'), '10 PRINT "longer than before"\n20 PRINT 2\n30 PRINT 3\nOk\n');
  assert.strictEqual(m.type('RUN'), 'longer than before\n 2\n 3\nOk\n');
  assert.strictEqual(m.type('LIST 20'), '20 PRINT 2\nOk\n');
  assert.strictEqual(m.type('LIST -20'), '10 PRINT "longer than before"\n20 PRINT 2\nOk\n');
  assert.strictEqual(m.type('LIST 25-'), '30 PRINT 3\nOk\n');
  assert.strictEqual(m.type('20', 'LIST 11-'), '30 PRINT 3\nOk\n');
  assert.strictEqual(m.type('99'), 'Undefined line number\nOk\n');
  assert.strictEqual(m.type('DELETE 10', 'LIST'), '30 PRINT 3\nOk\n');
  assert.strictEqual(m.type('DELETE 77'), 'Illegal function call\nOk\n');
  assert.strictEqual(m.type('NEW', 'LIST'), 'Ok\n');
  assert.strictEqual(m.type('70000 END'), 'Syntax error\nOk\n');
});

test('command line: RENUM and AUTO', () => {
  const m = started();
  m.type('10 FORI=1TO3:PRINTI;:NEXT:GOTO 30', '20 PRINT"no"', '30 PRINT"yes":GOSUB50', '40 END', '50 RETURN', 'RENUM 100,10,5');
  assert.strictEqual(m.type('LIST'), '100 FORI=1TO3:PRINTI;:NEXT:GOTO 110\n105 PRINT"no"\n110 PRINT"yes":GOSUB120\n115 END\n120 RETURN\nOk\n');
  assert.strictEqual(m.type('RUN'), ' 1  2  3 yes\nOk\n');
  m.type('AUTO 200,20', 'PRINT 1', 'PRINT 2');
  m.press(3);
  assert.strictEqual(m.type('LIST 200-'), '200 PRINT 1\n220 PRINT 2\nOk\n');
});

test('command line: STOP and CONT, errors with and without a line number, variables stay', () => {
  const m = started();
  assert.strictEqual(m.type('10 A=5:PRINT"x":STOP:PRINT A', '20 PRINT"end"', 'RUN'), 'x\nBreak in 10\nOk\n');
  assert.strictEqual(m.type('A=7', 'CONT'), ' 7\nend\nOk\n');
  assert.strictEqual(m.type('CONT'), "Can't CONTINUE\nOk\n");
  assert.strictEqual(m.type('PRINT 1/0'), 'Division by zero\nOk\n');
  assert.strictEqual(m.type('NEXT'), 'NEXT without FOR\nOk\n');
  assert.strictEqual(m.type('10 GOTO 30', 'RUN'), 'Undefined line number in 10\nOk\n');
  assert.strictEqual(m.type('10 ON ERROR GOTO 30:PRINT 1/0', '20 END', '30 PRINT ERR;ERL:RESUME 20', 'RUN'), ' 11  10\nOk\n');
  assert.strictEqual(m.type('PRINT 1/0'), 'Division by zero\nOk\n'); // the trap of the program is not for commands
  assert.strictEqual(m.type('A$="ab"+"cd":PRINT A$;LEN(A$)'), 'abcd 4\nOk\n');
  assert.strictEqual(m.type('PRINT A$'), 'abcd\nOk\n');
  assert.strictEqual(m.type('PRINT "' + 'x'.repeat(230) + '"'), 'Line buffer overflow\nOk\n');
  m.type('NEW', '10 INPUT A', '20 PRINT A*2', 'RUN');
  assert.strictEqual(m.type('21'), ' 42\nOk\n');
  assert.strictEqual(m.type('KEY LIST'), 'color\nauto\ngoto\nlist\nrun\ncolor 15,4,4\ncload"\ncont\nlist.\n run\nOk\n');
});

test('command line: a listed line is changed on the screen; insert, delete, long lines, also when the screen moves up', () => {
  const m = started();
  const [RIGHT, UP, INS, DEL, BS] = [28, 30, 18, 127, 8];
  m.type('10 PRINT 123', 'LIST');
  m.press(UP, UP, ...Array(9).fill(RIGHT), DEL, INS, 57, 57, 13); // 123 -> 23 -> 9923
  assert.strictEqual(m.type('', 'LIST'), '10 PRINT 9923\nOk\n');
  m.press(...Buffer.from('PRINT 78'), BS, 53);
  assert.strictEqual(m.type(''), ' 75\nOk\n');
  const long = '20 PRINT "' + 'abcdefghij'.repeat(9) + '"';
  for (let i = 0; i < 12; i++) assert.strictEqual(m.type(long, 'LIST 20'), long + '\nOk\n', 'pass ' + i);
  assert.strictEqual(m.type('RUN 20'), 'abcdefghij'.repeat(9) + '\nOk\n');
});

test('a cassette starts by itself, then its program can be listed; BASIC without a program only waits', () => {
  const m = started({ kind: 0, tape: tapeForOurs(basicTape(latin('10 PRINT "HI"\r\n'))) });
  assert.deepStrictEqual(m.screen().slice(0, 3), ['Custom open source basic by Powervac', 'HI', 'Ok']);
  assert.strictEqual(m.type('LIST'), '10 PRINT "HI"\nOk\n');
  assert.deepStrictEqual(started().screen().slice(0, 3), ['Custom open source basic by Powervac', 'Ok', '']);
});
