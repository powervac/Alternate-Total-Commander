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
  assert.strictEqual(m.type('20 END', '30 PRINT ERR;ERL:RESUME NEXT', '10 ON ERROR GOTO 30:END', 'RUN', 'PRINT 1/0:PRINT"next"'), ' 11  65535\nnext\nOk\n'); // the trap of the program is also for commands
  assert.strictEqual(m.type('10 ON ERROR GOTO 0', 'RUN', 'PRINT 1/0'), 'Division by zero\nOk\n');
  assert.strictEqual(m.type('A$="ab"+"cd":PRINT A$;LEN(A$)'), 'abcd 4\nOk\n');
  assert.strictEqual(m.type('PRINT A$'), 'abcd\nOk\n');
  assert.strictEqual(m.type('PRINT "' + 'x'.repeat(230) + '"'), 'x'.repeat(230) + '\nOk\n');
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

// ---- files: disks (FAT12), cassettes, printer ----
const { emptyDisk, checkDisk } = require('./helpers/msxmachine.js');
const onDisk = (o = {}) => started({ kind: 3, disk: emptyDisk(), ...o });
const OK = 'Ok\n';

test('disk: SAVE and LOAD, short and as text; FILES, NAME, COPY, KILL, MERGE; the disk stays a valid one', () => {
  const m = onDisk();
  assert.strictEqual(m.type('10 PRINT "one":GOTO 30', '20 PRINT "no"', '30 PRINT "end"', 'RUN'), 'one\nend\n' + OK); // RUN puts addresses in place of the 30
  const list = m.type('LIST');
  assert.strictEqual(m.type('SAVE "test.bas"'), OK);
  assert.strictEqual(m.type('SAVE "TEXT",A'), OK);
  let f = checkDisk(m.disk);
  assert.deepStrictEqual(Object.keys(f), ['TEST.BAS', 'TEXT']);
  assert.strictEqual(hex(f['TEST.BAS']), 'ff' + hex(crunchProgram(latin('10 PRINT "one":GOTO 30\n20 PRINT "no"\n30 PRINT "end"\n'))));
  assert.strictEqual(f.TEXT.toString('latin1'), '10 PRINT "one":GOTO 30\r\n20 PRINT "no"\r\n30 PRINT "end"\r\n\x1a');
  for (const n of ['TEST.BAS', 'TEXT']) {
    assert.strictEqual(m.type('NEW', `LOAD "${n}"`), OK);
    assert.strictEqual(m.type('LIST'), list, n);
    assert.strictEqual(m.type('NEW', `RUN "a:${n.toLowerCase()}"`), 'one\nend\n' + OK);
  }
  m.type('NEW', '20 PRINT "merged"', '25 END', 'SAVE "PART",A', 'LOAD "TEST.BAS"');
  assert.strictEqual(m.type('MERGE "PART"'), OK);
  assert.strictEqual(m.type('LIST'), '10 PRINT "one":GOTO 30\n20 PRINT "merged"\n25 END\n30 PRINT "end"\n' + OK);
  assert.strictEqual(m.type('MERGE "TEST.BAS"'), 'Bad file mode\n' + OK);
  assert.strictEqual(m.type('FILES'), 'TEST    .BAS TEXT\nPART\n' + OK);
  assert.strictEqual(m.type('FILES "*.BAS"'), 'TEST    .BAS\n' + OK);
  assert.strictEqual(m.type('NAME "TEXT" AS "PROG.TXT"'), OK);
  assert.strictEqual(m.type('NAME "PART" AS "PROG.TXT"'), 'File already exists\n' + OK);
  assert.strictEqual(m.type('COPY "PROG.TXT" TO "SECOND.TXT"'), OK);
  f = checkDisk(m.disk);
  assert.deepStrictEqual(Object.keys(f), ['TEST.BAS', 'PROG.TXT', 'PART', 'SECOND.TXT']);
  assert.ok(f['PROG.TXT'].equals(f['SECOND.TXT']));
  assert.strictEqual(m.type('KILL "*.TXT"'), OK);
  assert.strictEqual(m.type('KILL "*.TXT"'), 'File not found\n' + OK);
  assert.strictEqual(m.type('LOAD "NONE"'), 'File not found\n' + OK);
  assert.deepStrictEqual(Object.keys(checkDisk(m.disk)), ['TEST.BAS', 'PART']);
  m.type('KILL "PART"', 'KILL "TEST.BAS"');
  assert.deepStrictEqual(checkDisk(m.disk), {});
  assert.strictEqual(m.type('PRINT DSKF(0)'), ' 713\n' + OK);
});

test('disk: several open files, PRINT # and INPUT #, APPEND, EOF, LOF, INPUT$', () => {
  const m = onDisk();
  m.type('10 MAXFILES=3:OPEN "A.TXT" FOR OUTPUT AS #1:OPEN "B.TXT" FOR OUTPUT AS #2', '20 FOR I=1 TO 300:PRINT#1,I;",";"line";I:PRINT#2,I*I:NEXT', '30 PRINT#1,"x","y":CLOSE',
    '40 OPEN "A.TXT" FOR INPUT AS #1:OPEN "B.TXT" FOR INPUT AS #2:S=0:T=0', '50 FOR I=1 TO 300:INPUT#1,A,A$:INPUT#2,B:S=S+A:T=T+B:NEXT', '60 LINE INPUT#1,L$:PRINT S;T;A$;":";L$;":";EOF(1);EOF(2);LOF(2)');
  const f = () => checkDisk(m.disk);
  assert.strictEqual(m.type('RUN'), ' 45150  9045050 line 300 :x             y:-1 -1  ' + [...Array(300)].reduce((n, _, i) => n + String((i + 1) ** 2).length + 4, 1) + '\n' + OK);
  let want = '';
  for (let i = 1; i <= 300; i++) want += ` ${i} ,line ${i} \r\n`;
  want += 'x             y\r\n\x1a';
  assert.strictEqual(f()['A.TXT'].toString('latin1'), want);
  m.type('NEW', '10 OPEN "A.TXT" FOR APPEND AS #1:PRINT#1,"more":PRINT#1,USING"##.#";2.25:END', 'RUN');
  assert.strictEqual(f()['A.TXT'].toString('latin1'), want.slice(0, -1) + 'more\r\n 2.3\r\n\x1a');
  assert.strictEqual(m.type('NEW', '10 OPEN"A.TXT"FOR INPUT AS#1:PRINT INPUT$(5,#1):PRINT INPUT$(3,1)', 'RUN'), ' 1 ,l\nine\n' + OK);
  assert.strictEqual(m.type('CLOSE', 'OPEN "B.TXT" FOR OUTPUT AS #1', 'CLOSE'), OK);
  assert.strictEqual(f()['B.TXT'].length, 1); // only the mark of the end; its old clusters are free
  assert.strictEqual(m.type('OPEN "B.TXT" FOR INPUT AS #4'), 'Bad file number\n' + OK);
  assert.strictEqual(m.type('OPEN "B.TXT" FOR INPUT AS #1', 'INPUT #1,A'), 'Input past end\n' + OK);
  assert.strictEqual(m.type('OPEN "B.TXT" FOR INPUT AS #1'), 'File already open\n' + OK);
  assert.strictEqual(m.type('PRINT #1,"x"'), 'Bad file number\n' + OK);
  assert.strictEqual(m.type('KILL "B.TXT"'), 'File still open\n' + OK);
  assert.strictEqual(m.type('CLOSE', 'PRINT #1,"x"'), 'File not OPEN\n' + OK);
  f();
});

test('disk: two drives with open files, COPY from one to the other', () => {
  const b = emptyDisk(), m = onDisk({ diskB: b });
  m.type('10 MAXFILES=4:OPEN"A:ONE"FOR OUTPUT AS#1:OPEN"B:ONE"FOR OUTPUT AS#2:OPEN"TWO"FOR OUTPUT AS#3:OPEN"B:TWO"FOR OUTPUT AS#4', '20 FOR I=1 TO 900:PRINT#1,I:PRINT#2,-I:IF I MOD 3=0 THEN PRINT#3,I*2:PRINT#4,I*3', '30 NEXT:CLOSE',
    '40 OPEN"ONE"FOR INPUT AS#1:OPEN"B:ONE"FOR INPUT AS#2:S=0:FOR I=1 TO 900:INPUT#1,A:INPUT#2,B:IF A<>-B THEN STOP', '50 S=S+A:NEXT:PRINT S:CLOSE');
  assert.strictEqual(m.type('RUN'), ' 405450\n' + OK);
  const text = (n, k) => [...Array(n)].map((_, i) => { const v = (i + 1) * k; return (v < 0 ? '' : ' ') + v + ' \r\n'; }).join('') + '\x1a';
  let one = checkDisk(m.disk), two = checkDisk(b);
  assert.deepStrictEqual([one.ONE, one.TWO, two.ONE, two.TWO].map((x) => x.toString('latin1')), [text(900, 1), text(300, 6), text(900, -1), text(300, 9)]);
  assert.strictEqual(m.type('COPY"ONE"TO"B:X.DAT":COPY"B:TWO"TO"A:Y.DAT":COPY"TWO"TO"B:"'), OK);
  one = checkDisk(m.disk); two = checkDisk(b);
  assert.ok(two['X.DAT'].equals(one.ONE) && one['Y.DAT'].toString('latin1') === text(300, 9) && two.TWO.equals(one.TWO));
  // a disk with a large FAT needs the room of both
  const big = new Uint8Array(4096 * 1024);
  big.set([0xeb, 0xfe, 0x90, ...Buffer.from('TESTDISK'), 0, 2, 4, 1, 0, 2, 112, 0, 0, 0x20, 0xf8, 7, 0]);
  big[19] = 0; big[20] = 0x20; for (const s of [1, 8]) big.set([0xf8, 255, 255], s * 512);
  m.diskB = big;
  assert.strictEqual(m.type('CLOSE:OPEN"ONE"FOR INPUT AS#1:PRINT DSKF(2)'), 'File still open\n' + OK);
  assert.strictEqual(m.type('CLOSE:PRINT DSKF(2);DSKF(1)'), ` 2042  ${713 - 7 - 3 - 3}\n` + OK);
  assert.strictEqual(m.type('OPEN"B:Q"FOR OUTPUT AS#1:PRINT#1,"x":FILES'), 'File still open\n' + OK);
  assert.strictEqual(m.type('CLOSE:OPEN"C:Q"FOR INPUT AS#1'), 'Bad drive name\n' + OK);
  checkDisk(m.disk);
});

test('disk: DSKI$ and DSKO$ at the address in F351h, CALL FORMAT', () => {
  const m = onDisk({ diskB: new Uint8Array(368640).fill(0xe5) }), old = m.disk;
  assert.strictEqual(m.type('A=PEEK(&HF351)+256*PEEK(&HF352):A$=DSKI$(0,0):PRINT LEN(A$);PEEK(A);PEEK(A+13);PEEK(A+21)'), ' 0  235  2  249\n' + OK);
  m.type('FOR I=0 TO 511:POKE A+I,I AND 255:NEXT:DSKO$ 1,1000');
  assert.deepStrictEqual([...m.disk.subarray(512000, 512512)], [...Array(512)].map((_, i) => i & 255));
  assert.strictEqual(m.type('POKE &HF351,0:POKE &HF352,&HC0:A$="Q"+DSKI$(1,1000)+"R":PRINT A$;PEEK(&HC1FF):POKE &HC000,77:DSKO$ 0,1001'), 'QR 255\n' + OK);
  assert.deepStrictEqual([...m.disk.subarray(512512, 512514)], [77, 1]);
  for (const [s, e] of [['A$=DSKI$(3,0)', 'Bad drive name'], ['A$=DSKI$(0,1440)', 'Disk I/O error'], ['DSKO$(0,1)', 'Syntax error'], ['PRINT DSKI$', 'Syntax error'], ['A=DSKI$(0,0)', 'Type mismatch'], ['CALL FORMAT(1)', 'Syntax error'], ['CALL FORMATS', 'Syntax error']]) assert.strictEqual(m.type(s), e + '\n' + OK, s);
  assert.strictEqual(m.type('SAVE"X"'), OK);
  const ask = (keys) => { m.type('CALL FORMAT'); m.press(...Buffer.from(keys)); return m.log; };
  assert.match(ask('xb1 '), /Drive name\? \(A,B\) B[^]*\? 1[^]*Format complete/i);
  assert.deepStrictEqual([m.diskB[21], m.diskB[22], m.diskB[26], m.diskB[512], m.diskB[1536], m.diskB[12 * 512], m.diskB[5 * 512]], [0xf8, 2, 1, 0xf8, 0xf8, 0xe5, 0]);
  assert.strictEqual(m.type('PRINT DSKF(2)'), ' 354\n' + OK);
  assert.match(ask('b2 '), /Disk I\/O error/);
  assert.match(ask('a2 '), /Format complete/);
  assert.deepStrictEqual(checkDisk(old), {});
  assert.strictEqual(m.type('SAVE"X"'), OK);
  assert.deepStrictEqual(Object.keys(checkDisk(old)), ['X']);
});

test('disk: the errors of the original, LOC, the date of files', () => {
  const m = onDisk({ msx2: true });
  const e = (s, want) => { m.type('CLOSE'); assert.strictEqual(m.type(s), want + '\n' + OK, s); };
  m.type('SET DATE"24/12/26":SET TIME"10:20:30":OPEN"T"FOR OUTPUT AS#1:FOR I=1 TO 60:PRINT#1,"HELLOHELLO";:NEXT:CLOSE:SET TIME"15:00:00"');
  const date = (n) => { for (let p = 7 * 512; ; p += 32) if (Buffer.from(m.disk.subarray(p, p + 11)).toString('latin1').trim() === n) { const t = m.disk[p + 22] | m.disk[p + 23] << 8, d = m.disk[p + 24] | m.disk[p + 25] << 8; return [1980 + (d >> 9), d >> 5 & 15, d & 31, t >> 11, t >> 5 & 63, (t & 31) * 2].join(' '); } };
  assert.strictEqual(date('T'), '2026 12 24 10 20 30');
  m.type('COPY"T"TO"C":NAME"T"AS"N":NAME"N"AS"T":OPEN"T"AS#1:GET#1,1:CLOSE:OPEN"R"AS#1:PUT#1,1:SET TIME"16:00:00":CLOSE');
  assert.deepStrictEqual(['T', 'C', 'R'].map(date), ['2026 12 24 10 20 30', '2026 12 24 10 20 30', '2026 12 24 16 0 0']);
  e('NAME"NO"AS"T"', 'File not found'); e('NAME"T"AS"T"', 'File already exists'); e('COPY"T"TO"T"', 'Illegal function call'); e('COPY"NO"TO"X"', 'File not found');
  e('OPEN"T"FOR INPUT AS#1:COPY"T"TO"X"', 'File still open'); e('OPEN"T"FOR INPUT AS#1:COPY"NO"TO"T"', 'File still open');
  e('OPEN"T"FOR INPUT AS#1:PRINT#1,"X"', 'Bad file number'); e('OPEN"Q"FOR OUTPUT AS#1:LINE INPUT#1,A$', 'Bad file number'); e('OPEN"Q"FOR OUTPUT AS#1:A$=INPUT$(1,1)', 'Input past end');
  e('OPEN"T"AS#1:PRINT#1,"X"', 'Bad file mode'); e('OPEN"T"AS#1:GET#1,0', 'Illegal function call'); e('OPEN"T"FOR INPUT AS#1:GET#1', 'Bad file mode');
  e('OPEN"CAS:X"AS#1', 'Bad file name'); e('OPEN"LPT:"FOR APPEND AS#1', 'Bad file name'); e('OPEN"C:T"FOR INPUT AS#1', 'Bad drive name');
  m.type('CLEAR 1000');
  e('OPEN"T"FOR INPUT AS#1:PRINT LOC(1);:A$=INPUT$(200,1):PRINT LOC(1);:A$=INPUT$(57,1):PRINT LOC(1);:A$=INPUT$(255,1):PRINT LOC(1);:A$=INPUT$(1,1):PRINT LOC(1)', ' 256  256  512  512  601');
  e('OPEN"T"FOR APPEND AS#1:PRINT LOC(1);LOF(1)', ' 512  601');
  checkDisk(m.disk);
});

test('disk: records with FIELD, LSET, RSET, GET, PUT; strings of a record that were assigned stay', () => {
  const m = onDisk();
  m.type('10 OPEN "R.DAT" AS #1 LEN=40:FIELD #1,10 AS N$,8 AS V$,2 AS I$,20 AS R$', '20 FOR I=1 TO 50:LSET N$="rec"+STR$(I):LSET V$=MKD$(I/7):LSET I$=MKI$(I):RSET R$="r":PUT #1,I:NEXT', '30 CLOSE',
    '40 OPEN "R.DAT" AS #1 LEN=40:FIELD #1,10 AS N$,8 AS V$,2 AS I$,20 AS R$', '50 GET #1,37:A$=N$:PRINT N$;"|";CVD(V$);CVI(I$):GET #1,50:PRINT A$;"|";N$;"|";LEN(R$);RIGHT$(R$,2);LOF(1);LOC(1)', '60 GET #1,2:LSET N$="new":PUT #1,2:GET #1:PRINT N$', '70 GET #1,51');
  assert.strictEqual(m.type('RUN'), 'rec 37    | 5.2857142857143  37\nrec 37    |rec 50    | 20  r 2000  50\nrec 3\nInput past end in 70\n' + OK);
  m.type('CLOSE');
  const d = checkDisk(m.disk)['R.DAT'];
  assert.strictEqual(d.length, 2000);
  assert.strictEqual(d.subarray(40, 50).toString(), 'new       ');
  assert.strictEqual(d.subarray(36 * 40, 36 * 40 + 10).toString(), 'rec 37    ');
  assert.strictEqual(m.type('OPEN "R.DAT" FOR INPUT AS #1', 'GET #1,1'), 'Bad file mode\n' + OK);
});

test('disk: BSAVE and BLOAD, also of the video memory; a full disk, a protected one, none at all', () => {
  const m = onDisk();
  m.type('FOR I=0 TO 2999:POKE &HC000+I,I AND 255:NEXT', 'BSAVE "M.BIN",&HC000,&HCBB7,&HC123', 'FOR I=0 TO 2999:POKE &HC000+I,0:NEXT', 'BLOAD "M.BIN"');
  const b = checkDisk(m.disk)['M.BIN'];
  assert.strictEqual(hex(b.subarray(0, 10)), 'fe00c0b7cb23c1000102');
  assert.strictEqual(b.length, 3007);
  assert.strictEqual(m.type('PRINT PEEK(&HC0FF);PEEK(&HCBB7)'), ' 255  183\n' + OK);
  m.type('VPOKE 9000,77:BSAVE "V",9000,9010,S', 'VPOKE 9000,1', 'BLOAD "V",S');
  assert.strictEqual(m.type('PRINT VPEEK(9000)'), ' 77\n' + OK);
  m.readOnly = true;
  assert.strictEqual(m.type('SAVE "X"'), 'Disk write protected\n' + OK);
  m.readOnly = false;
  // full: 713 KB
  m.type('NEW', '10 CLEAR 1000:MAXFILES=2:OPEN "BIG" AS #1:FIELD #1,255 AS A$:LSET A$=STRING$(255,"x")', '20 PUT #1,2800', '30 OPEN "TWO" FOR OUTPUT AS #2', '40 FOR I=1 TO 100:PRINT#2,STRING$(200,"y"):NEXT');
  assert.strictEqual(m.type('RUN'), 'Disk full in 40\n' + OK);
  const f = checkDisk(m.type('CLOSE') && m.disk);
  assert.strictEqual(f.BIG.length, 2800 * 256);
  assert.strictEqual(m.type('KILL "BIG"', 'SAVE "X"'), OK);
  checkDisk(m.disk);
  const none = started();
  assert.strictEqual(none.type('FILES'), 'Illegal function call\n' + OK);
});

test('disk: a program of the machine in pieces all over the disk is read in one go, wherever its sectors lie', () => {
  const m = onDisk();
  // two files grow in turn, so the clusters of both alternate; from 3000 on only the first one grows
  m.type('10 MAXFILES=2:OPEN "A" FOR OUTPUT AS #1:OPEN "B" FOR OUTPUT AS #2:FOR I=1 TO 7:READ X:PRINT #1,CHR$(X);:NEXT', '20 FOR I=0 TO 6999:PRINT #1,CHR$(((I MOD 4096)*7+I\\256) AND 255);:IF I<3000 THEN PRINT #2,"x";', '30 NEXT:CLOSE', '40 DATA 254,1,144,88,171,1,144');
  assert.strictEqual(m.type('RUN'), OK);
  let most = 0;
  const sectors = m.sectors;
  m.sectors = function () { most = Math.max(most, this.z.b); return sectors.call(this); };
  assert.strictEqual(m.type('BLOAD "A"'), OK);
  for (let i = 0; i < 7000; i++) assert.strictEqual(m.r8(0x9001 + i), (i * 7 + (i >> 8)) & 255, 'byte ' + i);
  assert.ok(most > 2, 'sectors at once: ' + most);
  checkDisk(m.disk);
});
test('disk: a file whose clusters end too early is an error and leaves the rest of the disk alone', () => {
  const m = onDisk();
  m.type('BSAVE "A",&H9000,&HA7FF', 'OPEN "A" AS #1 LEN=1:PRINT LOF(1):CLOSE');
  for (const s of [1, 4]) { m.disk[s * 512 + 6] = (m.disk[s * 512 + 6] & 0) | 0xff; m.disk[s * 512 + 7] |= 0x0f; } // the third cluster is the last one
  let most = 0;
  const sectors = m.sectors;
  m.sectors = function () { if (this.z.f & 1) most = Math.max(most, this.z.b); return sectors.call(this); };
  assert.notStrictEqual(m.type('BLOAD "A"'), OK);
  assert.strictEqual(m.type('OPEN "B" FOR OUTPUT AS #1:PRINT #1,"hello":CLOSE'), OK);
  assert.strictEqual(most, 1);
});
test('disk: a program is written in one go, too; pieces between other files, over an old file, a disk that gets full', () => {
  const m = onDisk();
  let calls = 0, most = 0;
  const sectors = m.sectors;
  m.sectors = function () { if (this.z.f & 1) { calls++; most = Math.max(most, this.z.b); } return sectors.call(this); };
  m.type('FOR I=0 TO 9999:POKE &H9000+I,((I MOD 4096)*7+I\\256) AND 255:NEXT');
  const want = Uint8Array.from({ length: 10000 }, (_, i) => (i * 7 + (i >> 8)) & 255), body = (n) => checkDisk(m.disk)[n].subarray(7);
  calls = 0;
  assert.strictEqual(m.type('BSAVE "A",&H9000,&HB70F'), OK);
  assert.ok(most > 15 && calls < 10, `${most} sectors at once, ${calls} calls`);
  assert.deepStrictEqual(Uint8Array.from(body('A')), want);
  assert.strictEqual(m.type('FOR I=1 TO 8:N$="F"+CHR$(48+I):BSAVE N$,&H9000,&H9000+I*700:NEXT:KILL "F2":KILL "F5":KILL "F7":BSAVE "B",&H9000,&HB70F'), OK); // into the holes
  assert.deepStrictEqual(Uint8Array.from(body('B')), want);
  assert.deepStrictEqual(Uint8Array.from(body('F8')), want.subarray(0, 5601));
  assert.strictEqual(m.type('BSAVE "A",&H9100,&HB70F:POKE &HB70F,1:POKE &H9000,2:BLOAD "B"'), OK);
  assert.deepStrictEqual(Uint8Array.from(body('A')), want.subarray(256));
  assert.strictEqual(m.r8(0xb70f), want[9999]); assert.strictEqual(m.r8(0x9000), want[0]);
  assert.strictEqual(m.type('COPY "B" TO "C"'), OK);
  assert.deepStrictEqual(checkDisk(m.disk).C, checkDisk(m.disk).B);
  m.type('10 ON ERROR GOTO 30', '20 I=I+1:BSAVE "G"+MID$(STR$(I),2),&H9000,&HB70F:GOTO 20', '30 PRINT ERR;DSKF(0):END');
  assert.strictEqual(m.type('RUN'), ' 66  0\n' + OK);
  const last = checkDisk(m.disk), n = Object.keys(last).filter((k) => /^G\d/.test(k)).length;
  for (let i = 1; i < n; i++) assert.deepStrictEqual(Uint8Array.from(last['G' + i].subarray(7)), want);
  const part = last['G' + n]; assert.ok(part.length % 1024 === 0 && part.length > 0, 'the rest of the disk is used: ' + part.length);
  assert.deepStrictEqual(Uint8Array.from(part.subarray(7)), want.subarray(0, part.length - 7));
});
test('disk: a long program as text and back; lines in any order, a line that is no program', () => {
  const m = onDisk();
  let text = '';
  for (let i = 1; i <= 120; i++) text += `${i * 10} A=A+${i}:IF A>100 THEN PRINT"line ${i}";CHR$(65+${i % 26}):GOSUB ${i * 10}\r\n`;
  const disk = emptyDisk();
  const b = Buffer.from(text + '\x1a', 'latin1'), put16 = (p, v) => { disk[p] = v; disk[p + 1] = v >> 8; };
  // written by hand from cluster 2 on
  disk.set(b, 14 * 512);
  const n = Math.ceil(b.length / 1024);
  for (let c = 2; c < 2 + n; c++) for (const s of [512, 2048]) { const v = c === n + 1 ? 0xfff : c + 1, p = s + c + (c >> 1); if (c & 1) { disk[p] = (disk[p] & 15) | ((v & 15) << 4); disk[p + 1] = v >> 4; } else { disk[p] = v; disk[p + 1] = v >> 8; } }
  disk.set(Buffer.from('LONG    BAS'), 3584); put16(3584 + 26, 2); put16(3584 + 28, b.length);
  m.disk = disk;
  checkDisk(disk);
  m.type('LOAD "LONG.BAS"', 'SAVE "OUT"', 'SAVE "OUT.TXT",A');
  const f = checkDisk(m.disk);
  assert.strictEqual(hex(f.OUT), 'ff' + hex(crunchProgram(latin(text))));
  assert.strictEqual(f['OUT.TXT'].toString('latin1'), b.toString('latin1'));
  m.type('NEW', 'OPEN "MIX" FOR OUTPUT AS #1', 'PRINT#1,"30 PRINT 3"', 'PRINT#1,"10 PRINT 1"', 'PRINT#1,"20 PRINT 2"', 'PRINT#1,"30 PRINT 4"', 'CLOSE');
  assert.strictEqual(m.type('RUN "MIX"'), ' 1\n 2\n 4\n' + OK);
  m.type('OPEN "BAD" FOR OUTPUT AS #1', 'PRINT#1,"hello"', 'CLOSE');
  assert.strictEqual(m.type('LOAD "BAD"'), 'Direct statement in file\n' + OK);
  m.type('NEW', '10 PRINT "auto"', 'SAVE "AUTOEXEC.BAS"');
  assert.strictEqual(started({ kind: 1, disk: m.disk }).screen()[1], 'auto');
});

test('cassette: CSAVE and CLOAD, text, BSAVE, a data file', () => {
  const m = started({ tape: [] });
  const back = () => { m.at = 0; };
  m.type('10 PRINT "tape"', '20 GOTO 40', '40 END', 'CSAVE "PROG"', 'SAVE "TEXT"', 'POKE &HC000,99', 'BSAVE "CAS:CODE",&HC000,&HC010');
  back();
  assert.strictEqual(m.type('NEW', 'CLOAD "PROG"', 'LIST'), '10 PRINT "tape"\n20 GOTO 40\n40 END\n' + OK);
  assert.strictEqual(m.type('NEW', 'LOAD "CAS:TEXT"', 'LIST'), '10 PRINT "tape"\n20 GOTO 40\n40 END\n' + OK);
  assert.strictEqual(m.type('POKE &HC000,0', 'BLOAD "CAS:CODE"', 'PRINT PEEK(&HC000)'), ' 99\n' + OK);
  m.tape = []; back();
  m.type('NEW', '10 OPEN "CAS:DATA" FOR OUTPUT AS #1:FOR I=1 TO 200:PRINT#1,I:NEXT:CLOSE');
  assert.strictEqual(m.type('RUN'), OK);
  assert.strictEqual(m.tape.length, 24 + Math.ceil((9 * 5 + 90 * 6 + 101 * 7 + 1) / 256) * 264);
  back();
  assert.strictEqual(m.type('NEW', '10 OPEN "CAS:DATA" FOR INPUT AS #1', '20 IF EOF(1) THEN PRINT S:END', '30 INPUT#1,A:S=S+A:GOTO 20', 'RUN'), ' 20100\n' + OK);
  // the memory below &HC000 only: the buffer lies in page 2, where our own memory is switched in
  m.tape = []; back();
  assert.strictEqual(m.type('NEW', '5 CLEAR 200,&HB000:MAXFILES=2', '10 OPEN "CAS:DATA" FOR OUTPUT AS #1:OPEN "LPT:" FOR OUTPUT AS #2', '20 FOR I=1 TO 60:PRINT#1,I:PRINT#2,I*2:NEXT:CLOSE', 'RUN'), OK);
  back();
  assert.strictEqual(m.type('NEW', '10 CLEAR 200,&HB000:OPEN "CAS:DATA" FOR INPUT AS #1:FOR I=1 TO 60:INPUT#1,A:S=S+A:NEXT:PRINT S', 'RUN'), ' 1830\n' + OK);
  assert.strictEqual(m.printed.split('\r\n').length, 61);
});

test('SCREEN with all its numbers, WIDTH and the commas, a program at another place', () => {
  const m = started();
  assert.strictEqual(m.type('NEW', 'SCREEN ,,0,2,1', 'PRINT PEEK(&HF3DB);PEEK(&HF417);PEEK(&HF406)=PEEK(&HF401)', 'SCREEN ,,,3').slice(-60).includes('Illegal function call'), true);
  assert.strictEqual(m.r8(0xf3db), 0); assert.strictEqual(m.r8(0xf417), 1); assert.strictEqual(m.w(0xf406), m.w(0xf401));
  m.type('SCREEN ,,1,1,0', 'WIDTH 20'); assert.strictEqual(m.r8(0xf3b2), 0); m.type('WIDTH 40'); assert.strictEqual(m.r8(0xf3b2), 14);
  assert.strictEqual(m.type('POKE &HC000,0:POKE &HF677,&HC0:NEW', '10 GOTO 30', '30 PRINT "moved"', 'RUN'), 'moved\n' + OK);
  assert.ok(m.w(0xc001) > 0xc000);
});
test('printer: LPRINT, LLIST, LPOS', () => {
  const m = started();
  assert.strictEqual(m.type('10 PRINT 1', 'LLIST', 'LPRINT "abc",5', 'LPRINT "xy";:PRINT LPOS(0)', 'PRINT LPOS(0)'), ' 0\n' + OK);
  assert.strictEqual(m.printed, '10 PRINT 1\r\nabc            5 \r\nxy\r\n');
});

test('CALL and _: the name is not changed, without a cartridge that knows it: Syntax error', () => {
  const m = started();
  assert.strictEqual(m.type('10 CALL FORMAT:_format("print")', 'LIST'), '10 CALL FORMAT:_FORMAT("print")\n' + OK);
  assert.strictEqual(hex(m.mem.subarray(0x8005, m.w(0x8001) - 1)), hex(crunch('CALL FORMAT:_format("print")')));
  assert.strictEqual(m.type('RUN'), 'Syntax error in 10\n' + OK);
});

// ---- other machines ----
const PLACES = {
  'BIOS in slot 3, memory in slot 0': { bios: '3', rom: '1', banks: '2', ram: '0', own: '1' },
  'memory in an expanded slot': { ram: '3-2', own: '2' },
  'all in expanded slots': { bios: '0-0', rom: '3-0', banks: '1-3', ram: '3-2', own: '2-1' },
  'the ROM in the slot of the BIOS': { bios: '0-0', rom: '0-2', banks: '1', ram: '3', own: '2' },
  'both ROMs in one slot, both memories in another': { bios: '0', rom: '1-1', banks: '1-3', ram: '3-0', own: '3-1' },
  'everything in one slot': { bios: '2-0', rom: '2-1', banks: '2-2', ram: '2-3', own: '1' }
};
for (const [name, slots] of Object.entries(PLACES)) {
  test('slots: ' + name, () => {
    const m = onDisk({ slots });
    // calls into the other bank, the BIOS, a file, a program in machine code: ld a,(4000h) is seen as the BIOS
    m.type('10 PRINT SIN(1);VAL("12");HEX$(255):OPEN"X"FOR OUTPUT AS#1:PRINT#1,"file":CLOSE:OPEN"X"FOR INPUT AS#1:INPUT#1,A$:PRINT A$', '20 FOR I=0 TO 5:READ A:POKE &HD000+I,A:NEXT:DEFUSR=&HD000:A=USR(0):PRINT PEEK(&HD100)', '30 DATA &H3A,0,&H40,&H32,0,&HD1,&HC9', '40 PLAY "CDE":PRINT "end"');
    m.type('20 FOR I=0 TO 6:READ A:POKE &HD000+I,A:NEXT:DEFUSR=&HD000:A=USR(0):PRINT PEEK(&HD100)');
    const [bp, bs] = (slots.bios || '0').split('-').map(Number);
    m.pages.get(`${bp}-${bs || 0}-1`).data[0] = 123;
    assert.strictEqual(m.type('LIST 30'), '30 DATA &H3A,&H0,&H40,&H32,&H0,&HD1,&HC9\n'.replace(/&H0,/g, '0,') + OK);
    m.log = '';
    m.press(...Buffer.from('RUN'));
    m.keys.push(13);
    m.run(3e6, 997); m.run(3e6, 997);
    assert.match(m.log, /\.84147098480792 {2}12 FF\nfile\n 65 *\nend\nOk\n/);
    assert.strictEqual(checkDisk(m.disk).X.toString('latin1'), 'file\r\n\x1a');
  });
}

test('a disk drive with its own ROM: sectors through the BIOS, its memory is not touched', () => {
  const m = onDisk({ kind: 2, diskRom: true, slots: { ram: '3-0', own: '2' } });
  assert.strictEqual(m.type('10 PRINT "rom"', 'SAVE "R.BAS"', 'NEW', 'RUN "R.BAS"'), 'rom\n' + OK);
  m.type('10 ON KEY GOSUB 100:KEY(1) ON:PLAY "C":OPEN "F" FOR OUTPUT AS #1:PRINT#1,"x":CLOSE:END', '100 RETURN', 'RUN');
  assert.deepStrictEqual(Object.keys(checkDisk(m.disk)), ['R.BAS', 'F']);
  assert.ok(m.guarded());
});

// ---- the page: what was written goes back to the user ----
vm.runInContext('Object.assign(api, { newDisk, diskFiles, diskForOurs, diskBack, tapeBack, tapeBlocks, hasAutoexec });', box);
const { newDisk, diskFiles, diskForOurs, diskBack, tapeBack, tapeBlocks } = box.api;
const same = (a, b, t) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), t);

test('page: a disk that nobody wrote to comes back unchanged, also when its programs were converted; a changed one keeps the other texts', () => {
  const text = latin('10 PRINT "text"\r\n20 REM ' + 'x'.repeat(200) + '\r\n\x1a'), other = latin('10 PRINT 2\r\n\x1a');
  const d = newDisk({ 'AUTOEXEC.BAS': text, 'B.BAS': other, 'DATA.TXT': latin('10 no program') });
  assert.deepStrictEqual(Object.keys(checkDisk(d)), ['AUTOEXEC.BAS', 'B.BAS', 'DATA.TXT']);
  const ours = diskForOurs(d);
  assert.strictEqual(checkDisk(ours)['B.BAS'][0], 255);
  assert.strictEqual(checkDisk(ours)['DATA.TXT'].toString(), '10 no program');
  same(diskBack(d, ours), d);
  const m = started({ kind: 1, disk: ours.slice() });
  assert.strictEqual(m.screen()[1], 'text');
  m.type('NEW', '10 PRINT 3', 'SAVE "B.BAS"', 'NAME "AUTOEXEC.BAS" AS "OLD.BAS"', 'SAVE "NEW.BAS",A');
  const f = checkDisk(diskBack(d, m.disk));
  same(f['OLD.BAS'], text);
  assert.strictEqual(hex(f['B.BAS']), 'ff' + hex(crunchProgram(latin('10 PRINT 3\n'))));
  assert.strictEqual(f['NEW.BAS'].toString('latin1'), '10 PRINT 3\r\n\x1a');
  assert.deepStrictEqual(Object.keys(diskFiles(m.disk)), Object.keys(checkDisk(m.disk)));
  assert.strictEqual(newDisk({ BIG: new Uint8Array(714 * 1024) }), null);
});

test('page: a tape comes back with its own blocks and the new ones; CLOAD with a name passes short blocks', () => {
  const tape = basicTape(latin('10 PRINT "tape"\r\n')), ours = tapeForOurs(tape);
  same(tapeBack(tape, ours), tape);
  const m = started({ kind: 0, tape: [...ours] });
  m.type('20 PRINT "more"', 'CSAVE "TWO"');
  const back = tapeBack(tape, Uint8Array.from([...m.tape, ...Array(100).fill(0)]));
  same(back.subarray(0, tape.length), tape);
  assert.strictEqual(tapeBlocks(back).length, 4);
  // the emulator does not put its marks at multiples of 8: the first file is followed at once by the second
  const short = [...ours.slice(0, 24), ...ours.slice(24, 24 + 8 + 15), ...back.slice(tape.length)];
  const other = started({ tape: short });
  other.step8 = 1;
  assert.strictEqual(other.type('CLOAD "TWO"', 'LIST'), '10 PRINT "tape"\n20 PRINT "more"\n' + OK);
});

/** lines that put machine code into the memory */
const code = (at, hex) => { const b = hex.replace(/ /g, '').match(/../g), l = []; for (let i = 0; i < b.length; i += 20) l.push(`FOR I=0 TO ${Math.min(20, b.length - i) - 1}:READ A$:POKE &H${(at + i).toString(16)}+I,VAL("&H"+A$):NEXT:DATA ${b.slice(i, i + 20)}`); return l; };

test('CMD: a program adds statements to the BASIC and calls its entries', () => {
  const m = started();
  assert.strictEqual(m.type('CMD 1'), 'Illegal function call\n' + OK);
  // POP AF; 542Fh: a number -> (D010h); the comma; 4C64h: a text; 67D0h: where it is -> (D012h); 4666h: the comma; 521Ch: a byte -> (D020h)
  const hook = code(0xc100, 'F1 CD2F54 ED5310D0 23 CD644C E5 CDD067 4E 23 5E 23 56 EB 1112D0 0600 EDB0 E1 23 CD1C52 3220D0 7B 3221D0 C9');
  const set = ['F1', 'C3', '00', 'C1'].slice(1).map((x, i) => `POKE &HFE0D+${i},&H${x}`).join(':');
  const lines = [...hook, set, 'X=3:B$="bc"', 'CMD 60000-X , "a"+B$,2+X*4:PRINT "next"', 'PRINT PEEK(&HD010)+256*PEEK(&HD011);CHR$(PEEK(&HD012));CHR$(PEEK(&HD014));PEEK(&HD020);PEEK(&HD021)', 'CMD 1,B$+B$,256', 'PRINT "no"'];
  assert.strictEqual(m.type(...lines.map((l, i) => `${i + 1}0 ${l}`), 'RUN'), `next\n 59997 ac 14  14\nIllegal function call in ${lines.length - 1}0\n` + OK);
  assert.strictEqual(m.type('PRINT SIN(1)', 'POKE &HFE0D,201:CMD 1'), 'Illegal function call\n' + OK);
});

test('4601h: machine code gives BASIC a text and does not come back', () => {
  const m = started();
  // LD HL,D000h; JP 4601h. The text: :PRINT "hi";:GOTO 100
  const lines = [...code(0xc100, '2100D0 C30146'), ...code(0xd000, '3A 91 22 6869 22 3B 3A 89 0E 6400 00'), 'DEFUSR=&HC100:A=0:GOTO 100'];
  assert.strictEqual(m.type(...lines.map((l, i) => `${i + 1}0 ${l}`), '100 A=A+1:IF A<400 THEN B=1+USR(0):PRINT "no"', '110 PRINT:PRINT A:END', 'RUN').replace(/\n/g, ''), 'hi'.repeat(399) + ' 400Ok');
  // :NEW at the end of machine code, as LX40.BAS does it
  assert.strictEqual(m.type('POKE &HD001,&H94:POKE &HD002,0', 'PRINT 1+USR(0)'), OK);
  assert.strictEqual(m.type('LIST'), OK);
});

test('F37Dh: machine code opens, reads and writes files of the disk', () => {
  const m = onDisk();
  // DE = (D000h), HL = (D002h), C = (D004h); the answer to D005h and D006h
  const lines = [...code(0xc100, 'ED5B00D0 2A02D0 3A04D0 4F CD7DF3 3205D0 2206D0 C9'), 'DEFUSR=&HC100:GOTO 100'];
  const sub = ['100 F$="TEXT    DAT":GOSUB 500:OPEN "TEXT.DAT" FOR OUTPUT AS #1:FOR I=1 TO 300:PRINT #1,CHR$(48+I MOD 10);:NEXT:CLOSE',
    '110 FN=&H1A:D=&HD200+65536!:GOSUB 600:FN=15:D=&HD100+65536!:GOSUB 600:PRINT R;PEEK(&HD110)+256*PEEK(&HD111)',
    '120 POKE &HD10E,7:POKE &HD10F,0:POKE &HD121,2:H=3:FN=&H27:GOSUB 600:PRINT R;H;CHR$(PEEK(&HD200));PEEK(&HD121)',
    '130 H=100:GOSUB 600:PRINT R;H:GOSUB 600:PRINT R;H',
    '140 FN=&H14:GOSUB 600:PRINT R;PEEK(&HD120);CHR$(PEEK(&HD200)):GOSUB 600:GOSUB 600:PRINT R:GOSUB 600:PRINT R',
    '150 F$="NEW     BIN":GOSUB 500:FN=15:GOSUB 600:PRINT R:FN=&H16:GOSUB 600:PRINT R',
    '160 POKE &HD10E,4:FOR I=0 TO 7:POKE &HD200+I,65+I:NEXT:FN=&H26:H=2:GOSUB 600:PRINT R;H:POKE &HD121,3:H=1:GOSUB 600',
    '170 FN=16:GOSUB 600:FN=&H55:GOSUB 600:PRINT R:OPEN "NEW.BIN" FOR INPUT AS #1:PRINT LOF(1);INPUT$(8,1):END',
    '500 FOR I=0 TO 36:POKE &HD100+I,0:NEXT:FOR I=1 TO 11:POKE &HD100+I,ASC(MID$(F$,I,1)):NEXT:RETURN',
    '600 POKE &HD000,D-INT(D/256)*256:POKE &HD001,INT(D/256):POKE &HD002,H AND 255:POKE &HD003,H\\256:POKE &HD004,FN:A=USR(0):R=PEEK(&HD005):H=PEEK(&HD006)+256*PEEK(&HD007):RETURN'];
  const got = m.type(...lines.map((l, i) => `${i + 1}0 ${l}`), ...sub.map((l) => l.replace(/\bFN\b/g, 'N')), 'RUN');
  assert.strictEqual(got, ' 0  301\n 0  3 5 5\n 1  38\n 1  0\n 0  1 1\n 0\n 1\n 255\n 0\n 0  2\n 0\n 16 ABCDEFGH\n' + OK);
  checkDisk(m.disk);
});

const boots = (hex, files, more = {}) => {
  const d = emptyDisk(), m = started({ kind: 3, disk: d, ...more }); // the files are written by BASIC itself, then the machine starts again with the loader
  m.type(...files);
  d.set(m.disk); d.fill(0, 30, 512); d.set(Buffer.from(hex.replace(/ /g, ''), 'hex'), 30);
  return d;
};
const TEXTDAT = ['OPEN "TEXT.DAT" FOR OUTPUT AS #1:FOR I=0 TO 298:PRINT #1,CHR$(65+I MOD 26);:NEXT:CLOSE'];
// a loader that calls the function in D000h (C, DE, HL) after every key
const ASKS = 'D0 FD2AC0FC DD219F00 CD1C00 ED4B00D0 ED5B02D0 2A04D0 CD7DF3 3206D0 2204D0 18DF';

test('a disk starts with its first sector: the functions of the disk answer as those of an original', () => {
  for (const more of [{}, { msx2: true, slots: { ram: '3-2' } }]) {
    const disk = boots(ASKS, TEXTDAT, more), m = new Machine({ kind: 3, disk, ...more }).run();
    assert.ok(m.idle && !m.log.includes('basic'));
    const call = (c, de = 0xd100, hl = 0) => { m.w16(0xd000, c); m.w16(0xd002, de); m.w16(0xd004, hl); m.press(32); return m.r8(0xd006); };
    const fcb = (name) => { for (let i = 0; i < 37; i++) m.w8(0xd100 + i, i && i < 12 ? name.charCodeAt(i - 1) : 0); };
    const size = () => m.w(0xd110), at = (n) => m.r8(0xd100 + n), hl = () => m.w(0xd004), text = (a, n) => Buffer.from(m.mem.subarray(a, a + n)).toString('latin1');
    fcb('TEXT    DAT');
    assert.deepStrictEqual([call(0x1a, 0x9000), call(0x0f), size(), at(15), at(24)], [0, 0, 300, 3, 0x40]);
    assert.deepStrictEqual([call(0x14), call(0x14), at(32), call(0x14), at(32), call(0x14), at(32)], [0, 0, 2, 0, 3, 1, 3]);
    assert.strictEqual(m.r8(0x9000 + 44), 0);                      // the last record is filled with zeros
    m.w8(0xd121, 1); assert.deepStrictEqual([call(0x21), at(32), text(0x9000, 3)], [0, 1, 'YZA']);
    m.w16(0xd10e, 1); m.w16(0xd121, 298); assert.deepStrictEqual([call(0x27, 0xd100, 10), hl(), m.w(0xd121)], [1, 2, 300]);
    assert.deepStrictEqual([call(0x23), at(33), call(0x10)], [0, 3, 0]);
    // the memory of the caller lies in pages 0 and 1, where the ROMs are now
    fcb('TEXT    DAT'); call(0x1a, 0x3ff0); call(0x0f); m.w16(0xd10e, 1);
    assert.deepStrictEqual([call(0x27, 0xd100, 0x300), hl()], [1, 300]);
    const ram = (p) => m.pages.get(`${more.slots ? '3-2' : '3-0'}-${p}`).data;
    assert.deepStrictEqual([ram(0)[0x3ff0], ram(0)[0x3fff], ram(1)[0]], [65, 80, 81]);
    // new files: written, longer, shorter, another name, away
    fcb('new     bin'); assert.deepStrictEqual([call(0x16), text(0xd101, 11)], [0, 'new     bin']);
    call(0x1a, 0x9000); m.w8(0xd121, 9); assert.deepStrictEqual([call(0x22), size(), call(0x10)], [0, 1280, 0]);
    fcb('NEW     BIN'); call(0x0f); m.w16(0xd10e, 1); m.w8(0xd121, 100); assert.deepStrictEqual([call(0x26, 0xd100, 0), size(), call(0x10)], [0, 100, 0]);
    assert.deepStrictEqual(Object.entries(checkDisk(m.disk)).map(([n, b]) => [n, b.length]), [['TEXT.DAT', 300], ['NEW.BIN', 100]]);
    fcb('????????DAT'); assert.deepStrictEqual([call(0x11), text(0x9000, 12), call(0x12)], [0, '\x01TEXT    DAT', 255]);
    fcb('NEW     BIN'); 'TEXT    DAT'.split('').forEach((c, i) => m.w8(0xd111 + i, c.charCodeAt(0))); assert.strictEqual(call(0x17), 255);
    m.w8(0xd111, 65); assert.deepStrictEqual([call(0x17), Object.keys(checkDisk(m.disk))], [0, ['TEXT.DAT', 'AEXT.DAT']]);
    fcb('????????DAT'); assert.deepStrictEqual([call(0x13), call(0x13), Object.keys(checkDisk(m.disk))], [0, 255, []]);
    assert.deepStrictEqual([call(0x1b, 0), hl(), call(0x18), call(0x19), call(0x0e, 0), call(0x55)], [2, 713, 3, 0, 2, 0]);
    assert.deepStrictEqual([call(0x2f, 0, 0x100), text(0x9003, 8), call(0x30, 1439, 0x100), Buffer.from(m.disk.subarray(1439 * 512 + 3)).toString('latin1', 0, 8)], [0, 'TESTDISK', 0, 'TESTDISK']);
  }
});

/** a disk with files { name: bytes }, 1440 or 2880 sectors: the numbers in its first sector are the ones that count */
function dosDisk(files, total = 1440) {
  const big = total > 1440, d = new Uint8Array(total * 512), fs = big ? 5 : 3, root = 1 + 2 * fs, fat = [big ? 0xff0 : 0xff9, 0xfff];
  d.set([0xeb, 0xfe, 0x90, ...Buffer.from('TESTDISK'), 0, 2, 2, 1, 0, 2, 112, 0, total & 255, total >> 8, big ? 0xf0 : 0xf9, fs, 0, big ? 18 : 9, 0, 2, 0]);
  Object.entries(files).forEach(([name, b], i) => {
    const [a, x = ''] = name.split('.'), e = root * 512 + i * 32, c = fat.length, n = Math.ceil(b.length / 1024);
    for (let k = 1; k <= n; k++) fat.push(k < n ? c + k : 0xfff);
    d.set(b, (root + 7 + (c - 2) * 2) * 512);
    d.set([...Buffer.from(a.padEnd(8) + x.padEnd(3))], e); d.set([c & 255, c >> 8, b.length & 255, (b.length >> 8) & 255, b.length >> 16], e + 26);
  });
  fat.forEach((v, i) => { for (const s of [1, 1 + fs]) { const p = s * 512 + i + (i >> 1); if (i & 1) { d[p] |= (v & 15) << 4; d[p + 1] = v >> 4; } else { d[p] = v & 255; d[p + 1] |= v >> 8; } } });
  return d;
}
test('F341h-F344h: the slot of the memory for machine code; a disk that names the MSX2 gets one', () => {
  const m = new Machine({ kind: 3, disk: emptyDisk(), msx2: true, slots: { ram: '3-2' } }).run();
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => m.r8(0xf341 + i)), [0x8b, 0x8b, 0x8b, 0x8b]);
  assert.strictEqual(m.type('SAVE "X":PRINT PEEK(&HF342)'), ' 139\n' + OK);
  vm.runInContext('Object.assign(api, { diskWantsMsx2 });', box);
  const says = (t) => box.api.diskWantsMsx2(dosDisk({ 'A.BAS': Uint8Array.from([0xff, 20, 0x80, 10, 0, 0x91, 34, ...Buffer.from(t), 34, 0, 0, 0]) }));
  assert.deepStrictEqual([says('2 Megas MSX2'), says('for MSX')], [true, false]);
});

test('programs of MSX-DOS: AUTOEXEC.BAT starts them one after the other, then comes BASIC', () => {
  // prints "Hi" and its parameters, puts the top of the memory to D000h and both names to D010h; ends with RET, or with function 0 when the parameter is B
  const hi = Buffer.from('1137010E09CD05002181007EFE0D280B5F0E02E5CD0500E12318F02A06002200D0215C001110D0012000EDB03A5D00FE42C00E00CD0500486924'.replace(/ /g, ''), 'hex');
  const bat = (t) => Buffer.from(t), far = Buffer.concat([hi, Buffer.alloc(3000, 0x5a), Buffer.from('end')]);
  for (const more of [{}, { msx2: true, slots: { ram: '3-2' } }]) for (const total of [1440, 2880]) {
    // on the large disk the program lies behind the end of a 720 KB one
    const disk = dosDisk({ 'MSXDOS.SYS': bat('x'), 'AUTOEXEC.BAT': bat('mode 40\r\n\r\nhi one.tx? a:*.c\r\nnothing 1\r\nHI.COM b\r\n\x1a'), 'FILLER.DAT': new Uint8Array(total > 1440 ? 800000 : 3000), 'HI.COM': far, 'HI.BAS': bat('x') }, total);
    const m = new Machine({ kind: 3, disk, ...more }).run();
    assert.strictEqual(m.log.replace(/^\*/, ''), 'Hi ONE.TX? A:*.CHi BCustom open source basic by Powervac\nOk\n');
    const ram = (p) => m.pages.get(`${more.slots ? '3-2' : '3-0'}-${p}`).data;
    assert.strictEqual(m.w(0xd000), 0xea06);
    assert.strictEqual(Buffer.from(m.mem.subarray(0xd010, 0xd01c)).toString('latin1'), '\0B          ');
    assert.deepStrictEqual([ram(0)[0], ram(0)[5], ram(0)[0x38], Buffer.from(ram(0).subarray(0x100, 0x100 + far.length)).equals(far)], [0xc3, 0xc3, 0xc3, true]);
    assert.strictEqual(m.type('PRINT 6*7'), ' 42\n' + OK);
  }
  // the first program only: its names; no MSXDOS.SYS is needed, but then AUTOEXEC.BAS goes first
  const one = new Machine({ kind: 3, disk: dosDisk({ 'AUTOEXEC.BAT': bat('hi one.tx? a:*.c'), 'HI.COM': hi }) }).run();
  assert.strictEqual(Buffer.from(one.mem.subarray(0xd010, 0xd02c)).toString('latin1'), '\0ONE     TX?\0\0\0\0\x01????????C  ');
  vm.runInContext('Object.assign(api, { startsItself });', box);
  const rule = (f) => [box.api.startsItself(dosDisk(f)), new Machine({ kind: 3, disk: dosDisk(f) }).run().log.includes('Hi')];
  const b = { 'AUTOEXEC.BAT': bat('hi\r\n'), 'HI.COM': hi }, bas = { 'AUTOEXEC.BAS': bat('10 END\r\n') };
  assert.deepStrictEqual([rule(b), rule({ ...b, ...bas }), rule({ ...b, ...bas, 'MSXDOS.SYS': bat('x') }), rule({ 'HI.COM': hi, 'MSXDOS.SYS': bat('x') })], [[true, true], [false, false], [true, true], [false, false]]);
});

test('a loader calls other slots, switches pages and goes back to BASIC', () => {
  // sectors at 4010h into page 1; RDSLT, WRSLT; memory into page 1, the BIOS into page 0 (ENASLT); CALLF; PHYDIO; the answers from D100h on
  const hex = 'D0 311FF5 210150 110E00 01F902 AF CD1040 78 3200D1 CD6BF3 210150 1100D2 014000 EDB0 CD68F3' +
    '3A42F3 210341 1E77 CD1400 3A42F3 210341 CD0C00 3201D1 3A42F3 2640 CD2400 3A0341 3202D1' +
    'FD2AC0FC DD214401 210190 110100 01F901 AF CD1C00 3A0190 3203D1 3AC1FC 2600 CD2400 3E2A CDA200 CD68F3 C32240';
  for (const more of [{}, { msx2: true, slots: { ram: '3-2' } }]) {
    const disk = boots(hex, TEXTDAT, more), m = new Machine({ kind: 3, disk, ...more }).run();
    assert.strictEqual(m.log, '*Custom open source basic by Powervac\nOk\n');
    assert.deepStrictEqual([0, 1, 2, 3].map((i) => m.r8(0xd100 + i)), [0, 0x77, 0x77, 0xf9]);
    assert.deepStrictEqual(Buffer.from(m.mem.subarray(0xd200, 0xd240)), Buffer.from(disk.subarray(14 * 512, 14 * 512 + 64)));
    assert.strictEqual(m.type('SAVE "X":FILES'), 'TEXT    .DAT X\n' + OK);
    checkDisk(m.disk);
  }
  // the sector of every formatted disk, one without a program and one that looks for MSX-DOS, is not started
  for (const h of ['C9', '00', 'D0 1100C1 C9' + Buffer.from('MSXDOS  SYS').toString('hex')]) assert.strictEqual(new Machine({ kind: 3, disk: boots(h, []) }).run().log, 'Custom open source basic by Powervac\nOk\n');
  vm.runInContext('Object.assign(api, { startsItself });', box);
  assert.deepStrictEqual([hex, 'C9', '00', 'D0C9' + Buffer.from('MSXDOS  SYS').toString('hex')].map((h) => box.api.startsItself(boots(h, []))), [true, false, false, false]);
});

test('small programs print what an original MSX2 prints (written down in openMSX)', () => {
  const clean = (t) => t.split(/[\r\n\x0c]+/).map((l) => l.trimEnd()).filter((l) => l && l.trim() !== 'RUN').join('\n');
  const bad = [];
  let m = null;
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/helpers/msx-original.json'), 'utf8')).forEach(([lines, want], i) => {
    if (i % 30 === 0) m = started({ kind: 2, msx2: true });
    m.type('SCREEN 0:WIDTH 80:KEY OFF', 'NEW', ...lines.split('|'), 'CLEAR 200');
    const got = clean(m.type('RUN'));
    if (got !== want + '\nOk') { bad.push([lines, got, want]); m = started({ kind: 2, msx2: true }); }
  });
  assert.deepStrictEqual(bad, []);
});

test('Japanese programs are recognized by their texts', () => {
  vm.runInContext('Object.assign(api, { kana, isKana, japaneseBios });', box);
  const prog = (...texts) => Buffer.concat([...texts.map((t) => Buffer.concat([Buffer.from([1, 128, 10, 0, 0x91]), Buffer.from('"'), Buffer.from(t), Buffer.from('"\0')])), Buffer.from([0, 0])]);
  const is = (...texts) => box.api.isKana([box.api.kana(prog(...texts))]);
  const name = [0xe5, 0xef, 0x94, 0x86, 0x20, 0x92, 0xfa, 0xe3, 0x98];
  assert.strictEqual(is(name, name, name), true);
  assert.strictEqual(is([0xb1, 0xb2, 0xb3], [0xb6, 0xc5, 0xdd], [0xc3, 0xbd, 0xc4]), true); // katakana
  assert.strictEqual(is(name), false);                                                       // once can be chance
  assert.strictEqual(is([0xf0, 0xf2, 0xe9, 0xf7, 0xe5, 0xf4], [0xcd, 0xc9, 0xd2, 0xd9], [0xc4, 0xc1, 0xd7]), false); // Cyrillic
  assert.strictEqual(is([0xdb, 0xdc, 0xdd, 0xdb], [0xc0, 0xd2, 0xdf], [0x4e, 0x81, 0x4d]), false); // graphic signs, an accent
  const rom = new Uint8Array(32768), font = new Uint8Array(2048).fill(7);
  rom[4] = 0xbf; rom[5] = 0x1b; rom[0x2b] = 0xa1;
  const j = box.api.japaneseBios(rom, font, true);
  assert.deepStrictEqual([j[0x2b], j[0x1bbf], j[0x1bbf + 2047], j[0x1bbf + 2048], rom[0x1bbf]], [0x20, 7, 7, 0, 0]);
  assert.strictEqual(box.api.japaneseBios(rom, font, false)[0x2b], 0xa0);
});

test('CLEAR with little memory; BLOAD ,R of a program that comes back', () => {
  const m = started({ tape: [] });
  assert.strictEqual(m.type('10 CLEAR 10,&H8310', '20 OPEN "GRP:" AS 1:PRINT "ok"', 'RUN'), 'ok\n' + OK);
  assert.strictEqual(m.type('CLEAR 200,&HF380', 'NEW', '10 CLEAR 10,&H8310:OPEN "CAS:X" FOR OUTPUT AS #1', 'RUN'), 'Out of memory in 10\n' + OK);
  assert.strictEqual(m.type('CLEAR 200,&HF380', 'NEW', '10 CLEAR 10,&H8100', 'RUN'), 'Out of memory in 10\n' + OK);
  const d = onDisk();
  d.type('POKE &HC000,&H3E:POKE &HC001,77:POKE &HC002,&H32:POKE &HC003,0:POKE &HC004,&HD0:POKE &HC005,&HC9:BSAVE "M",&HC000,&HC005', 'NEW');
  assert.strictEqual(d.type('10 POKE &HD000,0:BLOAD "M",R:PRINT PEEK(&HD000)', '20 PRINT "back"', 'RUN'), ' 77\nback\n' + OK);
});

test('slots: the program lies in the slot of page 3, although the BIOS chose another memory for page 2', () => {
  for (const slots of [{}, { ram: '3-2', own: '3-0' }, { ram: '3-0', own: '1-1', banks: '1-2' }]) {
    const m = started({ slots, first: true });
    assert.strictEqual(m.type('10 PLAY "C":PRINT "x"', 'RUN'), 'x\n' + OK);
    assert.strictEqual((m.a8 >> 4) & 3, m.a8 >> 6);
    assert.strictEqual((m.sub[3] >> 4) & 3, slots.ram ? +slots.ram[2] : 0);
  }
});

test('PLAY: a note lasts as long with 60 interrupts in a second as with 50', () => {
  for (const [byte, ticks] of [[0x80, 25], [0x91, 25], [0, 30], [0x11, 30]]) {
    const m = started();
    m.pages.get('0-0-0').data[0x2b] = byte;
    assert.strictEqual(m.type('PLAY "T120L4C"'), OK);
    assert.deepStrictEqual([...m.pages.get('2-0-2').data.subarray(0, 3)], [3, ticks, 0]); // the first packet: a note, its length
  }
});

test('counts, jumps and whole numbers: the short ways of fast.s end where the long ones do', () => {
  const run = (...l) => started().type(...l, 'RUN');
  assert.strictEqual(run('10 FOR I=1 TO 2:FOR J%=3 TO 1 STEP -1:PRINT I;J%;:NEXT J%,I:PRINT I;J%'), ' 1  3  1  2  1  1  2  3  2  2  2  1\n 3  0\n' + OK);
  assert.strictEqual(run('10 FOR I=32766 TO 32767:PRINT I;:NEXT:PRINT I'), ' 32766  32767  32768\n' + OK);
  assert.strictEqual(run('10 FOR I=1 TO 3:I=I+.5:PRINT I;:NEXT:PRINT I'), ' 1.5  3  4\n' + OK);
  assert.strictEqual(run('10 FOR I=1 TO 9:FOR J=1 TO 9:NEXT I:PRINT I:NEXT J'), ' 10\nNEXT without FOR in 10\n' + OK);
  assert.strictEqual(run('10 GOSUB 30:GOSUB 30:PRINT "x"', '20 GOTO 40', '30 PRINT "s";:RETURN', '40 RETURN'), 'ssx\nRETURN without GOSUB in 40\n' + OK);
  assert.strictEqual(run('10 GOSUB 10'), 'Out of memory in 10\n' + OK);
  assert.strictEqual(run('10 A=1:FOR I=1 TO 2:IF A THEN IF I=1 THEN 20 ELSE PRINT "e" ELSE PRINT "n"', '20 PRINT I;:NEXT'), ' 1 e\n 2\n' + OK);
  assert.strictEqual(run('10 IF 0 THEN PRINT ":ELSE":IF 1 THEN 10 ELSE 10 ELSE PRINT "y"', '20 IF 1 GOTO 30 ELSE 10', '30 IF 1,THEN PRINT "z"'), 'y\nz\n' + OK);
  assert.strictEqual(run('10 PRINT 200*200;-181*181;-1*-32768!;256*128;-256*127;-256*128;0*-5', '20 PRINT 30000+30000;-30000-30000;-32768!-1;5 OR 2;7 AND -2;6 MOD 4'), ' 40000 -32761  32768  32768 -32512\n-32768  0\n 60000 -60000 -32769  7  6  2\n' + OK);
  assert.strictEqual(run('10 PRINT -30000<30000;30000>-30000;2=>2;2><2;1=<0;NOT 1=2;"a"+"b"="ab"'), '-1 -1 -1  0  0 -1 -1\n' + OK);
});

test('the functions are exact but for the last digits; mostly they give the number of the original', () => {
  const ONE = 10n ** 60n, times = (a, b) => a * b / ONE;
  const exp = (x) => { let t = ONE, r = ONE; for (let i = 1n; t; i++) { t = times(t, x) / i; r += t; } return r; };
  const tan = (x) => { let t = ONE, i = 1n, a = 0n, b = 0n; for (let k = 0; t; k++, i++) { if (k & 1) a += k & 2 ? -t : t; else b += k & 2 ? -t : t; t = times(t, x) / i; } return a * ONE / b; };
  const root = (x) => { let r = ONE * 10n ** 7n; for (let n = ONE * 10n ** 6n; n < r;) { r = n; n = (r + x * ONE / r) / 2n; } return r; };
  const wave = (x, odd) => { let t = ONE, r = 0n; for (let k = 0; t; k++) { if ((k & 1) === odd) r += k & 2 ? -t : t; t = times(t, x) / BigInt(k + 1); } return r; };
  const ln = (x) => { let y = BigInt(Math.round(Math.log(Number(x) / 1e60) * 1e15)) * 10n ** 45n; for (let i = 0; i < 4; i++) { const e = exp(y); y += 2n * (x - e) * ONE / (x + e); } return y; };
  const atn = (x) => { let y = BigInt(Math.round(Math.atan(Number(x) / 1e60) * 1e15)) * 10n ** 45n; for (let i = 0; i < 5; i++) { const n = wave(y, 1), c = wave(y, 0); y += times(times(x, c) - n, c); } return y; };
  const m = started();
  const value = (t) => { const q = m.type('PRINT ' + t).match(/^([ -])(\d*)\.?(\d*)(?:E([+-]\d+))?/); return BigInt(q[1] + '1') * BigInt(q[2] + q[3]) * 10n ** BigInt(60 - q[3].length + +(q[4] || 0)); };
  const size = (v) => (v < 0n ? -v : v);
  for (const [name, fn, list] of [['EXP', exp, [1, 2, -1, 0.5, 0.05, 3.7, 10, -10, 40.123, -0.35]], ['TAN', tan, [1, 0.5, 0.05, 0.0641, 0.78, 0.79, 1.5, 1.6, -1, 3, 10, 22]], ['SQR', root, [2, 3, 5, 0.1, 0.5, 10, 99, 0.012345, 12345.678, 1e10]],
    ['SIN', (x) => wave(x, 1), [1, 0.5, 0.01, 1.57, 2, 3, 6, 10, -4, 31]], ['COS', (x) => wave(x, 0), [1, 0.5, 0.01, 1.5, 2, 3, 6, 10, -4, 31]],
    ['LOG', ln, [2, 3, 10, 0.5, 0.01, 0.9, 1.1, 1.001, 1234.5, 1e10]], ['ATN', atn, [1, 0.5, 0.01, 2, 10, 100, -1, 0.1, 0.9, 1.1]]]) {
    for (const x of list) {
      const want = fn(BigInt(Math.round(x * 1e6)) * 10n ** 54n), got = value(`${name}(${x})`);
      assert.ok(size(got - want) <= 10n ** 49n * (1n + size(want) / ONE), `${name}(${x}): ${got} ${want}`);
    }
  }
  assert.strictEqual(m.type('PRINT SIN(1);COS(1);TAN(.5):PRINT LOG(2);ATN(1);2^.5:PRINT 10^2.5;SIN(3);COS(1.5):PRINT LOG(1);COS(0);SIN(0);COS(1.5707963267949#)'),
    ' .84147098480792  .54030230586811\n .54630248984381\n .69314718055993  .78539816339745\n 1.414213562373\n 316.22776601675  .14112000805978\n .070737201667659\n 0  1  0 -6.2831853071796E-14\n' + OK);
  assert.strictEqual(m.type('PRINT EXP(1);TAN(1);SQR(2)'), ' 2.7182818284589  1.557407724655\n 1.414213562373\n' + OK); // the original: ...4588, ...6549, ...373
  assert.strictEqual(m.type('PRINT SQR(0);SQR(144);SQR(1E-30);SQR(.25);EXP(0);TAN(0);EXP(-147)>0'), ' 0  12  1E-15  .5  1  0 -1\n' + OK);
  assert.strictEqual(m.type('PRINT EXP(146)'), 'Overflow\n' + OK);
  assert.strictEqual(m.type('PRINT EXP(-200)'), 'Overflow\n' + OK); // as in the original; .5^300 is 0
  assert.strictEqual(m.type('PRINT .5^300'), ' 0\n' + OK);
});

test('powers: 14 digits, the last one may be the next one; whole powers, zero and negative numbers', () => {
  const m = started();
  assert.strictEqual(m.type('PRINT 2^.5;10^2.5'), ' 1.414213562373  316.22776601675\n' + OK);
  assert.strictEqual(m.type('PRINT 0^0;0^2;(-2)^3;(-2)^2;2^-1;4^.5;2^10'), ' 1  0 -8  4  .5  2  1024\n' + OK);
  assert.strictEqual(m.type('PRINT (-2)^.5'), 'Illegal function call\n' + OK);
  assert.strictEqual(m.type('PRINT 0^-1'), 'Division by zero\n' + OK);
  assert.strictEqual(m.type('PRINT 10^70'), 'Overflow\n' + OK);
});

test('CIRCLE draws the wanted part of the circle only', () => {
  const at = (args, points) => {
    const m = started(); m.cls = () => {};
    m.type('10 SCREEN2:CLS:CIRCLE(100,90),40,15' + args + ':A$=""');
    points.forEach(([x, y], i) => m.type(`${20 + i} A$=A$+STR$(-(POINT(${x},${y})=15))`));
    m.type('90 SCREEN0:PRINT A$'); return m.type('RUN').match(/( [01])+/)[0].replace(/ /g, '');
  };
  const round = [[140, 90], [100, 50], [60, 90], [100, 130]];    /* right, top, left, bottom */
  assert.strictEqual(at('', round), '1111');
  assert.strictEqual(at(',.2,3', round), '0100');
  assert.strictEqual(at(',3,.2', round), '1011');
  assert.strictEqual(at(',,1', [[140, 90], [100, 50], [128, 118]]), '100');
  assert.strictEqual(at(',.1,3,.5', [[100, 70], [100, 50], [140, 90]]), '100');
  assert.strictEqual(at(',.1,3,2', [[100, 50], [80, 90], [120, 90]]), '100');
  assert.strictEqual(at(',-1.5708,-3.1416', [[100, 70], [80, 90], [100, 110], [120, 90]]), '1100');
});

// ---- MSX2 ----
const msx2 = (o) => new Machine({ kind: 2, msx2: true, ...o }).run();
/** a program whose picture stays on the screen -> a number for every 8 lines */
function picture(lines) {
  const m = msx2();
  lines.forEach((l, i) => m.type(i * 10 + 10 + ' ' + l));
  m.type('9000 GOTO 9000');
  for (const c of 'RUN\r') m.keys.push(c.charCodeAt(0));
  assert.throws(() => m.run(6e6), /come back/);
  const wide = m.r8(0xfcaf) > 6 ? 256 : 128, out = [];
  for (let y = 0; y < 212; y += 8) { let s = 0; for (let i = y * wide; i < Math.min(y + 8, 212) * wide; i++) s = (s * 31 + m.vram[i]) >>> 0; out.push(s.toString(36)); }
  return out.join(' ');
}
// the numbers are those of the pictures that the BASIC of a real MSX2 draws with the same programs
const PICTURES = {
  lines: [[
    'SCREEN5:COLOR15,0,0:CLS',
    'FORI=0TO15:LINE(I*16,0)-(255-I*16,211),I:NEXT',
    'FORI=0TO12:LINE(0,I*16)-(255,200-I*16),I+1,,XOR:NEXT',
    'LINE(10,10)-(100,60),5,BF:LINE(30,30)-(130,90),9,BF,AND:LINE(50,50)-(150,120),3,B,XOR:LINE(61,71)-(98,99),6,BF,PRESET'
  ], 'd5zodt 1g0jvkn 1bw6alc 1hnbki0 1q5nvyf 6bgl8j 16s4pzd 1qto0a1 1nr3awx 4fjcf9 1i3m8ks r8xvzi 18gi5sm a3mt9e cnukle 1hka5i1 r05395 1iwstux 8q7lva 1xl3h6n ccbs5m ft3r9 anecm2 4m0gtq pakpa u0ll6q ob8ws0'],
  circ: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'CIRCLE(60,60),50,8:CIRCLE(150,60),40,9,,,.5:CIRCLE(200,150),40,10,,,2:CIRCLE(60,150),40,11,.5,4',
    'CIRCLE(130,150),30,12,-1,-2'
  ], 'm90cg0 eh8e68 12ula80 114l3pc jhkykg p9phqo 146ieg0 igubls 1yyvpc 1rwqgzk jhi28g 1dxvvuo bwpuo0 1n6901c 14ifaow b93jwo 1w9tjc6 31bjnf ropg4w qn0mhn 17pq1ce lxelrd 1wugk8w 1xloisg m90cg0 m90cg0 fkbocg'],
  circ7: [[
    'SCREEN7:COLOR15,4,4:CLS',
    'CIRCLE(100,60),50,8:CIRCLE(250,60),80,9,,,.5:CIRCLE(400,150),40,10,,,2:CIRCLE(200,150),60,11,,,1'
  ], '8zgnwg 8zgnwg mfomi8 1ms310g 1v5bvz4 drqf5s 1027xnk h9eohs 1vbz7nk 1seoyrk iy7hnk 1t1u70l 1wa99yz 1cu1fi8 mbz9s0 1n9cb0g 2yksw0 7lw24g jco0zk 1fwnytc s6fzi8 13zdpxc 15jljgg 9enx9c 12wsi68 5xlyww 15ykjhs'],
  paint: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'CIRCLE(100,100),60,8:LINE(60,60)-(140,140),8:PAINT(110,90),8:PAINT(80,110),3,8:LINE(180,20)-(240,80),9,B:PAINT(200,40),7,9'
  ], 'm90cg0 m90cg0 1msvrfk m3e4jk m3e4jk 1f9pugw 1weo874 10v4y2o 10dc3cw uotmkg 2bxtlc 1syzi4g z07fgg u2s2yo 1gzrbwg n364u8 90fzls bdhcao 19yz69s 188rx4w y5iuyo m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 fkbocg'],
  copy: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'FORI=0TO30:LINE(I,I)-(60-I,40),I MOD16:NEXT',
    'COPY(0,0)-(60,40)TO(100,20):COPY(0,0)-(60,40)TO(20,10):COPY(0,0)-(60,40),0TO(50,100),1,XOR',
    'SET PAGE0,1:LINE(200,100)-(250,150),7,BF:SET PAGE0,0:COPY(200,100)-(250,150),1TO(150,150),0'
  ], '134jjr8 dqd55i 1b0g6g2 1ltqvdz zfijlv 1isy642 so1ada 1sd9acw m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 10cu2va 18lpkbc 18lpkbc 18lpkbc 18lpkbc 18lpkbc 18lpkbc 1h1pkw3 fkbocg'],
  dir: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'FORI=0TO30:LINE(I,I)-(60-I,40),I MOD16:NEXT',
    'COPY(60,40)-(0,0)TO(200,150):COPY(0,40)-(60,0)TO(100,150):COPY(60,0)-(0,40)TO(100,50),,TPSET:COPY(0,0)-(60,40)TO(230,50):COPY(0,0)-(20,20)TO(150,200)'
  ], '134jjr8 fi4c0l eaeyva 1wkmtik mwb9ks 92avv dg74gs 1nyuq68 1ldzhzj 1bl002j 1uhb7gc n0pjze m90cg0 d61a1v kjbkkb e0okyh vtui1g 232ofw 1t17ltg m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 1qin5x8 10zxnvx'],
  clip: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'FORI=0TO30:LINE(I,I)-(60-I,40),I MOD16:NEXT',
    'COPY(0,0)-(20,30)TO(100,250):COPY(-10,5)-(20,25)TO(100,100):COPY(0,20)-(300,30)TO(0,60):COPY(10,10)-(40,30)TO(300,100):COPY(10,10)-(40,30)TO(-9,120):PUTSPRITE2,(5,5),25,1'
  ], '134jjr8 fi4c0l eaeyva 1wkmtik mwb9ks 92avv m90cg0 703c9e 16oi468 m90cg0 m90cg0 m90cg0 1bfop36 z0uwfo gk4ilh 16q8bzn 67hctd 1xuhcip m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 1wqv5mo'],
  clip2: [[
    'SCREEN5:COLOR15,4,4:CLS:DIMA%(700)',
    'FORI=0TO30:LINE(I,I)-(60-I,40),I MOD16:NEXT',
    'COPY(0,0)-(60,40)TOA%:COPYA%TO(230,60):COPYA%,1TO(20,120):COPYA%,2TO(100,20):COPYA%TO(100,200)'
  ], '3a3n0m 1w07w1y 4ffpy2 1wkmtik mwb9ks 92avv m90cg0 gsxk3h 4pip8 heo6uy khp23z m90cg0 m90cg0 m90cg0 m90cg0 bentx8 185ioij u1sev4 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 fybsn8 xryp2r'],
  arr: [[
    'SCREEN5:COLOR15,4,4:CLS:DIMA%(700)',
    'FORI=0TO30:LINE(I,I)-(60-I,40),I MOD16:NEXT',
    'COPY(0,0)-(60,40)TOA%:COPYA%TO(100,20):COPYA%,1TO(200,100):COPYA%,2TO(20,150),0,XOR'
  ], '134jjr8 fi4c0l bron1l g44gow ocfk7m k478j0 2usbtg 1sd9acw m90cg0 m90cg0 m90cg0 m90cg0 t4q5ml 1c0j12p 12rz9eg 1tlnzwp zdd76c 1acep3k 11um16l m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 fkbocg'],
  scr6: [[
    'SCREEN6:COLOR3,0,0:CLS',
    'FORI=0TO31:LINE(I*16,0)-(511-I*16,211),I MOD4:NEXT:CIRCLE(250,100),60,2:LINE(301,51)-(401,101),1,BF'
  ], 'ym3l8h 1lntx3z 1uiwz1i 17mbwle 3gcjyg andxhb ldyt2j 1rbrsur yedf9y mc9osu 1hh1ges 14ptaf1 1si1wx7 1udur2s 1xixsc7 1l8pm7k 17i2b37 u238od 12n0nfx 1whvd01 1qoib1d 2u7b59 4snhdw 1hbq26w ja49n0 1oxoybg hud5p4'],
  scr8: [[
    'SCREEN8:COLOR255,0,0:CLS',
    'FORI=0TO255:LINE(I,0)-(I,60),I:NEXT:CIRCLE(100,140),50,28:PAINT(100,140),224,28:LINE(10,100)-(240,190),200,B'
  ], 'g5j4sg g5j4sg g5j4sg g5j4sg g5j4sg g5j4sg g5j4sg 1kpvhc0 0 0 0 fm5fus 17yy8rk 11tllz4 uy04ds 10rc6hc iox3jk 1y6t5ts 17tmj5s 1vo8igw 1axjt6o 1jygg3k gym27s 1shgfds 0 0 0'],
  over: [[ // PAINT goes over points that have its colour already: only the border ends it
    'SCREEN5:COLOR15,4,4:CLS:DEFINTA-Z:R=RND(-3):FORI=1TO40:LINE(RND(1)*120,RND(1)*100)-(RND(1)*120,RND(1)*100),RND(1)*3+6:NEXT',
    'FORI=1TO9:PAINT(RND(1)*120,RND(1)*100),RND(1)*3+6,RND(1)*3+6:NEXT'
  ], 'xdiio0 xdiio0 xdiio0 1omb81q 15zzfv9 s4qlw 1n4nk9y 1w7f270 12c50rm wx1hvi czxmke xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 xdiio0 nchiio'],
  draw: [[
    'SCREEN5:COLOR15,4,4:CLS',
    'DRAW"BM50,50C8R40D40L40U40E20F20":DRAW"BM150,100C3S8U10R10D10L10A1U20":PSET(200,200),5:PSETSTEP(5,5),6',
    'VPOKE1000,255:VPOKE33000,18:PRESET(50,50)'
  ], 's45hph m90cg0 m90cg0 1u5s0xs vvaqyo rccveo 28575s 15l6dq8 15l6dq8 15l6dq8 19eu5kg pczpds 1vek380 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 m90cg0 cmrv3i fkbocg']
};
for (const [name, [lines, want]] of Object.entries(PICTURES)) test('MSX2: the picture "' + name + '" is that of the original', () => assert.strictEqual(picture(lines), want));

// the quick ways: whole bytes of a box and of a copy, rows of an array without a command, PAINT that looks at a row only once
const QUICK = ['CIRCLE(90,80),60,9:CIRCLE(110,90),30,9:LINE(20,60)-(170,75),9:LINE(60,20)-(75,140),9:PAINT(60,90),7,9:PAINT(110,100),3,9', 'COPY(41,30)-(120,99)TO(151,101):COPY(40,31)-(101,60)TO(1,150)',
  'COPY(33,41)-(93,80)TOA%:COPYA%TO(100,2):COPYA%,1TO(250,60):COPYA%,2TO(181,50)', 'LINE(201,5)-(250,40),5,BF'];
for (const [mode, want] of [[5, '1aimxvm umsuyd 1e61olh rm6iou 1vit9sj 9yka84 1np1zjo p1dswd n7di84 rd10ic dxva8t 143x8os 1ssdtho 4odoix 1r9zhp7 yg5hto 7junwi 12uqv6v 1jiiug6 1qmoteo htjqsd 1ls8dqw l4bjuo m90cg0 m90cg0 m90cg0 fkbocg'], [8, '132tmqq fg2ncu 1fw5jz6 1bkrsm3 14hlaio 1nzl534 p7x5ti op2ww0 1ips6zw 1s4mvui 3kroij pxloi4 1axefka 17g6fd6 2xrln8 v45uwd 1759g4l uuqxvh 16ahq1h wv8bbo vdewyz 5yjjl6 bzumi4 pljcow pljcow pljcow uk1ou8']]) {
  test('MSX2: PAINT, boxes and copies in SCREEN ' + mode + ' are those of the original', () => assert.strictEqual(picture(['SCREEN ' + mode + ':COLOR 15,4,4:CLS:DIM A%(2000)', ...QUICK]), want));
}

test('MSX2: 50 pictures per second when the BIOS says so', () => assert.strictEqual(msx2().type('PRINT VDP(10) AND 2'), ' 2\n' + OK));

test('MSX2: errors of the statements in SCREEN 5 and 8', () => {
  const list = [['PSET(3,3),16', 5, 0], ['PSET(3,3),4,TAND', 0, 0], ['PSET(3,3),4,TOR', 0, 0], ['LINE(0,0)-(3,3),4,,XOR', 0, 0], ['PAINT(3,3),1,16', 5, 0], ['COPY(0,0)-(300,9)TO(3,3)', 0, 0], ['COPY(0,0)-(99,99)TOA%', 5, 5],
    ['COPY(0,0)-(3,3)TO(3,3),2', 0, 5], ['COPYA%,4TO(3,3)', 5, 5], ['SET PAGE 4,0', 5, 5], ['SET PAGE', 24, 24], ['COLOR=(16,1,1,1)', 5, 5], ['COLOR=(1,8,1,1)', 5, 5], ['COLOR=NEW', 0, 0], ['COLORSPRITE(32)=1', 5, 5], ['VDP(48)=1', 5, 5], ['VDP(24)=0', 0, 0],
    ['A=VDP(-10)', 5, 5], ['A=BASE(45)', 5, 5], ['BASE(44)=0', 5, 5], ['SET ADJUST(9,0)', 5, 5], ['SET ADJUST(-7,8)', 0, 0], ['SET TITLE "ABCDEFG"', 0, 0], ['SET TITLE "A",5', 5, 5], ['SET BEEP', 24, 24], ['SET BEEP 1,0', 5, 5], ['SET PROMPT 5', 13, 13], ['SET BEEP 5,1', 5, 5], ['SET DATE "99/99/99"', 5, 5], ['SET TIME "1"', 2, 2], ['GET TIME A', 13, 13], ['WIDTH 81', 5, 5]];
  [5, 8].forEach((mode, k) => {
    const m = msx2();
    m.type('10 ON ERROR GOTO 900:DIM E(99),A%(20):SCREEN ' + mode);
    list.forEach(([s], i) => m.type(20 + i * 10 + ' N=' + i + ':' + s));
    m.type('800 ON ERROR GOTO 0:SCREEN 0:WIDTH 40:FOR I=0 TO N:PRINT E(I);:NEXT:END'); m.type('900 E(N)=ERR:RESUME NEXT');
    const got = m.type('RUN').match(/\d+/g).map(Number);
    list.forEach((l, i) => assert.strictEqual(got[i], l[1 + k], l[0] + ' in SCREEN ' + mode));
  });
});

test('MSX2: an MSX says no to all of it', () => {
  const m = started();
  for (const s of ['SCREEN 5', 'WIDTH 80', 'SET PAGE 0,0', 'A=VDP(9)', 'A=BASE(20)']) assert.strictEqual(m.type(s), 'Illegal function call\n' + OK, s);
});

test('MSX2: the clock, the pages, the memory of the picture, sprites', () => {
  const m = msx2();
  assert.strictEqual(m.type('SET TIME "12:34:56":SET DATE "27/12/26":GET TIME A$:GET DATE B$:PRINT A$;" ";B$'), '12:34:56 27/12/26\n' + OK);
  m.type('10 SCREEN 5:COLOR 15,4,4:CLS:SET PAGE 0,1:CLS:PSET(0,0),7:VPOKE 100,99:A=VPEEK(100):SET PAGE 0,0:B=VPEEK(100):SET PAGE 1,1:C=POINT(0,0):D=VDP(2):SCREEN 0:PRINT A;B;C;D');
  assert.strictEqual(m.type('RUN'), ' 99  68  7  63\n' + OK);
  m.type('NEW'); m.type('10 SCREEN 5,2:PUT SPRITE 3,(-3,50),8,1:COLOR SPRITE(4)=70:COLOR SPRITE$(5)="ab":SPRITE$(1)="xyz":GOTO 20'); m.type('20 GOTO 20');
  for (const c of 'RUN\r') m.keys.push(c.charCodeAt(0));
  assert.throws(() => m.run(3e6), /come back/);
  assert.deepStrictEqual([...m.vram.subarray(0x760c, 0x760f)], [50, 29, 4]);
  assert.deepStrictEqual([m.vram[0x7430], m.vram[0x743f], m.vram[0x7440], m.vram[0x7450], m.vram[0x7451], m.vram[0x7452]], [0x88, 0x88, 70, 97, 98, 15]);
  assert.strictEqual(String.fromCharCode(...m.vram.subarray(0x7820, 0x7823)), 'xyz');
  assert.deepStrictEqual([...m.pal].map((x) => x.toString(16)).slice(0, 4), ['0', '0', '1106', '3307']);
});

test('SET PROMPT and SET BEEP: kept in the memory of the clock as on an original; the four sounds', () => {
  const m = msx2(), block = (n) => [...m.clock[n].subarray(0, 13)].map((x) => x.toString(16)).join('');
  assert.strictEqual(m.type('SET PROMPT "Hello!"'), 'Hello!\n');
  assert.strictEqual(block(3), '28456c6c6f612');
  assert.strictEqual(block(2).slice(0, 12), 'a00052f44310');
  assert.strictEqual(m.type('PRINT 1/0'), 'Division by zero\nHello!\n');
  assert.strictEqual(m.type('SET PROMPT "abcdefgh"'), 'abcdef\n');
  assert.strictEqual(m.type('SET PROMPT "ab"'), 'ab\n');
  const heard = (s) => { m.sound = []; m.type(s); const reg = [], out = []; for (const [r, v] of m.sound) { reg[r] = v; if (r === 10 || (r === 8 && (reg[7] & 63) === 62 && reg[0] === 85 && v && !reg[9])) out.push([reg[0], (reg[7] & 2) ? 0 : reg[2], reg[8]].join()); } return out.filter((x) => !x.endsWith(',0')).join(' '); };
  const fade = (a, b, v) => [...Array(v)].map((_, i) => `${a},${b},${v - i}`).join(' ');
  assert.strictEqual(heard('BEEP'), '85,0,7');
  m.type('SET BEEP 2,1');
  assert.strictEqual(block(2)[10], '4');
  assert.strictEqual(heard('BEEP'), fade(166, 167, 4));
  m.type('SET BEEP ,3');
  assert.strictEqual(heard('PRINT CHR$(7);'), fade(166, 167, 10));
  m.type('SET BEEP 3');
  assert.strictEqual(heard('BEEP'), fade(42, 0, 10) + ' ' + fade(53, 0, 10));
  m.type('SET BEEP 4,4');
  assert.strictEqual(heard('BEEP'), [107, 71, 85].map((x) => fade(x, 0, 15)).join(' '));
  assert.strictEqual(started().type('BEEP'), OK);
});

test('MSX2: 80 columns: long lines, inserting, LIST', () => {
  const m = msx2();
  m.type('WIDTH 80');
  m.type('10 PRINT "' + 'abcdefghi '.repeat(12) + '"');
  assert.strictEqual(m.type('LIST').replace(/\n/g, ''), '10 PRINT "' + 'abcdefghi '.repeat(12) + '"Ok');
  assert.strictEqual(m.type('RUN').replace(/\n/g, ''), 'abcdefghi '.repeat(12).trimEnd() + 'Ok');
  assert.strictEqual(m.type('WIDTH 40:PRINT 7'), ' 7\n' + OK);
});

test('MSX2: pictures in arrays and files', () => {
  for (const [mode, k, bytes] of [[5, 4, '5 0 2 0 84 50 21 67 33'], [6, 0, '5 0 2 0 78 83 144'], [8, 4, '5 0 2 0 5 4 3 2 1 5 4 3 2 1']]) {
    const m = msx2({ kind: 3, disk: newDisk() });
    m.type('10 SCREEN' + mode + ':DIM A%(20),B%(20):FORY=0TO1:FORX=0TO6:PSET(X,Y),(X+Y*8+1)AND3+' + k + ':NEXT:NEXT');
    m.type('20 COPY(4,1)-(0,0)TO"X.PIC":COPY(4,1)-(0,0)TOA%:COPYA%TO"Y.PIC":COPY"X.PIC"TOB%:COPY"X.PIC"TO(9,9):COPYB%,3TO(30,30):E=0');
    m.type('30 FORI=0TO4:FORJ=0TO1:IF POINT(9+I,9+J)<>POINT(4-I,1-J)OR POINT(30-I,30-J)<>POINT(4-I,1-J)THEN E=E+1');
    m.type('40 NEXT:NEXT:SCREEN0:PRINT E');
    assert.strictEqual(m.type('RUN'), ' 0\n' + OK);
    const f = diskFiles(m.disk);
    assert.strictEqual([...f['X.PIC']].join(' '), bytes);
    assert.strictEqual(f['Y.PIC'].length, 42);
    assert.strictEqual([...f['Y.PIC'].subarray(0, f['X.PIC'].length)].join(' '), bytes);
  }
});

test('page: which programs need an MSX2', () => {
  vm.runInContext('Object.assign(api, { wantsMsx2, diskWantsMsx2, tapeWantsMsx2, OUR_MACHINE2 });', box);
  const w = (s) => box.api.wantsMsx2(crunchProgram(latin(s)));
  for (const s of ['10 SCREEN 5', '10 PRINT 1\n20 SCREEN8', '10 COLOR=(1,2,3,4)', '10 COPY (0,0)-(1,1) TO (2,2)', '10 WIDTH 80', '10 VDP(9)=1', '10 SET PAGE 1,1', '10 COLOR SPRITE$(1)="A"']) assert.strictEqual(w(s), true, s);
  for (const s of ['10 SCREEN 2:A=5', '10 PRINT "SCREEN 8:SET"', '10 WIDTH 40', '10 REM SET PAGE', '10 DATA SET,5\n20 VDP(1)=2', '10 A=VDP(8)', '10 COPY "A" TO "B"', '10 COLOR 5,6', "10 A=8 'SCREEN 5"]) assert.strictEqual(w(s), false, s);
  assert.strictEqual(box.api.diskWantsMsx2(diskForOurs(newDisk({ 'A.BAS': latin('10 PRINT 1'), 'B.BAS': latin('10 SCREEN 7') }))), true);
  assert.strictEqual(box.api.diskWantsMsx2(diskForOurs(newDisk({ 'A.BAS': latin('10 PRINT 1') }))), false);
  assert.strictEqual(box.api.tapeWantsMsx2(tapeForOurs(basicTape(latin('10 SCREEN 5')))), true);
  assert.strictEqual(box.api.tapeWantsMsx2(tapeForOurs(basicTape(latin('10 SCREEN 1')))), false);
  assert.match(box.api.OUR_MACHINE2, /V9938[\s\S]*128kB[\s\S]*slot 3=1[\s\S]*cbios_logo_msx2\.rom[\s\S]*cbios_sub\.rom/);
});

test('files beside a program: those with a name for the MSX go on its disk, the ones it names first, and never more than fits', () => {
  vm.runInContext('Object.assign(api, { filesForDisk });', box);
  const pick = (text, files) => Array.from(box.api.filesForDisk(latin(text), files.map(([name, size]) => ({ name, size }))), (f) => f.name + (f.named ? '!' : ''));
  assert.deepStrictEqual(pick('10 BLOAD"A:alien.scr",S:BLOAD"MIRA",R', [['note.txt', 10], ['Alien.scr', 16391], ['MIRA', 5], ['a long name.txt', 5], ['x.jpeg', 5], ['autoexec.bas', 5]]), ['ALIEN.SCR!', 'MIRA!', 'NOTE.TXT']);
  assert.deepStrictEqual(pick('10 BLOAD"B.BIN"', [['A.BIN', 500 * 1024], ['B.BIN', 200 * 1024], ['C.BIN', 1000]]), ['B.BIN!', 'C.BIN']);
  assert.strictEqual(pick('10 END', Array.from({ length: 200 }, (_, i) => ['F' + i, 10])).length, 90);
});

test('a program shows the picture that lies beside it', () => {
  const pic = Uint8Array.from([0xfe, 0, 0x18, 2, 0x18, 0, 0, 65, 66, 67]);
  const m = msx2({ kind: 1, disk: diskForOurs(newDisk({ 'AUTOEXEC.BAS': latin('10 BLOAD"A:P.SCR",S\r\n20 PRINT VPEEK(&H1800);VPEEK(&H1802)\r\n'), 'P.SCR': pic })) });
  assert.match(m.screen().join('\n'), /65 +67/);
});

test('ON INT(X) GOTO is not ON INTERVAL', () => {
  for (const [on, want] of [['INT (1.5)+1', 'B'], ['INT(2.5)', 'B'], ['INT (RND(1)*0)+1', 'A'], ['INT(-1)', 'Illegal function call in 10']]) {
    const m = msx2();
    m.type('10 ON ' + on + ' GOTO 30,40', '20 PRINT "NONE":END', '30 PRINT "A":END', '40 PRINT "B"');
    assert.strictEqual(m.type('RUN').split('\n')[0].trim(), want, on);
  }
});

// ---- found with 18 BASIC games, each compared with the original ----
/** RUN with a clock -> the lines that follow */
const timed = (m) => { m.type('CLS'); for (const c of 'RUN\r') m.keys.push(c.charCodeAt(0)); m.run(3e7, 4000); const l = m.screen(); return l.slice(l.indexOf('RUN') + 1).map((x) => x.trimEnd()).filter(Boolean); };
test('TIME= does not disturb ON INTERVAL; one that comes while it is stopped waits', () => {
  const m = msx2();
  m.type('10 DEFINT A-Z:ON INTERVAL=10 GOSUB 100:INTERVAL ON:TIME=0', '20 IF TIME<45 THEN 20', '30 TIME=0', '60 IF TIME<41 THEN 60',
    '70 INTERVAL OFF:PRINT K;:FOR I=1 TO K:PRINT T(I)\\10;:NEXT:END', '100 K=K+1:T(K)=TIME:RETURN');
  assert.strictEqual(timed(m)[0], ' 8  1  2  3  4  0  1  2  3');
  m.type('NEW', '10 DEFINT A-Z:ON INTERVAL=10 GOSUB 100:INTERVAL ON:TIME=0', '20 IF TIME<25 THEN 20', '30 INTERVAL STOP', '40 IF TIME<65 THEN 40', '50 INTERVAL ON:A=K:A=A+0:B=K',
    '60 IF TIME<85 THEN 60', '70 INTERVAL OFF:PRINT A;B;K:END', '100 K=K+1:RETURN');
  assert.strictEqual(timed(m)[0], ' 3  3  5');
});

test('ON SPRITE: once in a picture, not for one from before SPRITE ON', () => {
  const m = msx2();                                          // F3E7h: the status of the last picture, bit 5 = two sprites met
  m.type('5 DEFINT A-Z:T=TIME', '6 IF TIME=T THEN 6', '10 ON SPRITE GOSUB 100:POKE &HF3E7,32:TIME=0:SPRITE ON:A=K:A=K:PRINT K', '20 PRINT 0:TIME=0',
    '30 IF TIME<20 THEN 30', '40 SPRITE OFF:PRINT K>9;K<24', '50 END', '100 K=K+1:RETURN');
  assert.deepStrictEqual(timed(m), [' 0', ' 0', '-1 -1', 'Ok']);
});

test('DRAW goes on with the last colour; A and S stay for the next DRAW', () => {
  const colour = (what) => { const m = started(); m.cls = () => {}; m.type('10 COLOR 7:SCREEN 2:CLS:' + what + ':DRAW"BM20,100R40":A=POINT(40,100):SCREEN 0:PRINT A'); return +m.type('RUN').match(/\d+/)[0]; };
  assert.deepStrictEqual(['PSET(5,5),10', 'LINE(0,0)-(9,9),8,BF', 'CIRCLE(50,50),9,6', 'DRAW"C5R5"', 'PSET(5,5),10:PSET(6,6)', 'PSET(5,5),10:COLOR 3', 'PSET(5,5),10:CLS'].map(colour), [10, 8, 6, 5, 7, 3, 10]);
  const m = started(); m.cls = () => {};
  m.type('10 SCREEN 2:CLS:DRAW"S8A1":DRAW"BM20,100R20":A=POINT(20,60):B=POINT(20,59):C=POINT(21,100):SCREEN 0:PRINT A=C;A=B');
  assert.strictEqual(m.type('RUN').match(/[- ]\d [- ]?\d/)[0], ' 0  0');
});

test('WIDTH leaves the pictures of the letters and the registers of the screen', () => {
  const m = started(), mode = m.mode.bind(m); let n = 0;      // only the change between 40 and 80 columns starts the screen anew
  m.mode = (x) => { n++; mode(x); };
  m.type('10 SCREEN 1:WIDTH 30:WIDTH 26:PRINT "OK"');
  m.type('RUN');
  assert.strictEqual(n, 1);
  assert.strictEqual(m.r8(0xf3b0), 26);
});

test('PRINT: letters written straight into the video memory look as through the BIOS', () => {
  const lines = ['PRINT STRING$(39,"A");"B";"C"', 'PRINT "ABC"+CHR$(127)+"D"+CHR$(9)+"E"+CHR$(1)+"A"+"F"', 'FOR I=1 TO 30:PRINT I;"MSX";I*1.5,:NEXT', 'PRINT STRING$(200,"x")', 'PRINT "";:PRINT:PRINT TAB(5);"a";SPC(20);"b",1,2,3',
    'LOCATE 3,20:FOR I=1 TO 8:PRINT "LINE";I:NEXT', 'PRINT USING "##.# &";1.5;"abc"', 'PRINT STRING$(79,"y");"z";"w"', 'LOCATE 30,23:PRINT "over the end of the last line";:PRINT 12345', 'PRINT CHR$(27)+"x5 "+CHR$(27)+"Y%%here"+CHR$(255);', 'PRINT -1.5E+20;1/3;STRING$(20,"-");123456', 'LOCATE ,,1:PRINT "with a cursor":LOCATE ,,0:PRINT "and without"'];
  for (const start of ['SCREEN 0:WIDTH 40', 'SCREEN 0:WIDTH 37', 'SCREEN 1:WIDTH 32', 'SCREEN 1:WIDTH 29', 'SCREEN 0:WIDTH 80', 'SCREEN 0:WIDTH 73']) {
    const two = [0xc9, 0].map((hook) => {
      const m = new Machine({ msx2: true }); m.run(); m.w8(0xfda4, hook); m.type(start);
      const seen = lines.map((l) => { m.type(l); return m.screen().join('\n') + [m.r8(0xf3dc), m.r8(0xf3dd), m.log, ...m.mem.slice(0xfbb2, 0xfbca)].join(' '); });
      return { seen, fast: m.fast };
    });
    assert.ok(two[0].fast > 50 && !two[1].fast, start + ' ' + two.map((x) => x.fast));
    lines.forEach((l, i) => assert.strictEqual(two[0].seen[i], two[1].seen[i], start + ': ' + l));
  }
});

test('ERR and ERL stay until the next error or RESUME; POINT in the text modes; a line with little memory left', () => {
  const m = started();
  assert.strictEqual(m.type('PRINT ERR;ERL'), ' 0  0\nOk\n');
  m.type('10 ERROR 5', 'RUN');
  assert.strictEqual(m.type('PRINT ERR;ERL'), ' 5  10\nOk\n');
  assert.strictEqual(m.type('NEW', '10 PRINT ERR;ERL', 'RUN'), ' 5  10\nOk\n');
  assert.strictEqual(m.type('CLEAR', 'PRINT ERR;ERL'), ' 5  10\nOk\n');
  m.type('FOO');
  assert.strictEqual(m.type('PRINT ERR;ERL'), ' 2  65535\nOk\n');
  m.type('NEW', '10 ON ERROR GOTO 30', '20 ERROR 6', '25 PRINT ERR;ERL:END', '30 PRINT ERR;ERL:RESUME NEXT');
  assert.strictEqual(m.type('RUN'), ' 6  20\n 0  20\nOk\n');
  assert.strictEqual(m.type('NEW', '10 STOP', 'RUN', 'PRINT ERR;ERL'), ' 0  20\nOk\n');
  m.type('SCREEN 1', 'VPOKE 0,90:VPOKE 6143,90');
  assert.strictEqual(m.type('PRINT POINT(0,0);POINT(1,0);POINT(255,191);POINT(-1,0);POINT(0,192)'), ' 5  10  10 -1 -1\nOk\n');
  m.type('SCREEN 0', 'NEW', 'CLEAR 200', 'CLEAR FRE(0)-20');
  assert.strictEqual(m.type('10 PRINT "HI"', 'RUN'), 'HI\nOk\n');
});
test('CLEAR and MAXFILES that ask for too much change nothing: the command line goes on', () => {
  const m = started({ kind: 2 });
  assert.strictEqual(m.type('A=5:CLEAR 30000'), 'Out of memory\n' + OK);
  assert.strictEqual(m.type('PRINT FRE("");A'), ' 200  5\n' + OK);
  assert.strictEqual(m.type('NEW', '10 PRINT "HI"', 'RUN'), 'HI\n' + OK);
  assert.strictEqual(m.type('CLEAR 200,&H8050'), 'Out of memory\n' + OK);
  assert.strictEqual(m.type('RUN'), 'HI\n' + OK);
  assert.strictEqual(m.type('CLEAR 27000:PRINT FRE("")'), ' 27000\n' + OK);
  const d = started({ kind: 3, disk: new Uint8Array(737280) });
  const free = Number(d.type('CLEAR 200:PRINT FRE(0)').split('\n')[0]);
  assert.strictEqual(d.type(`CLEAR ${free - 2000}:MAXFILES=15`), 'Out of memory\n' + OK);
  assert.strictEqual(d.type('NEW', '10 PRINT "HI"', 'RUN'), 'HI\n' + OK);
});

test('errors that the original gives: NEW, DELETE, RENUM, DIM, ERROR, SCREEN, VPEEK, FPOS, VARPTR(#)', () => {
  for (const msx2 of [false, true]) {
    const m = started({ kind: 2, msx2 }), e = (line, what) => assert.strictEqual(m.type(line), what + '\n' + OK, line);
    m.type('10 REM', '20 REM', '30 REM', '40 REM');
    e('NEW 1', 'Syntax error');
    for (const x of ['DELETE -25', 'DELETE 20-35', 'DELETE 25', 'DELETE 30-20', 'DELETE 20-', 'DELETE', 'RENUM 20,30', 'RENUM 1,90,1', 'RENUM 10,,0']) e(x, 'Illegal function call');
    assert.strictEqual(m.type('LIST'), '10 REM\n20 REM\n30 REM\n40 REM\n' + OK);
    assert.strictEqual(m.type('DELETE 15-30', 'RENUM 11,40', 'LIST'), '10 REM\n11 REM\n' + OK);
    e('DIM A(10000)', 'Subscript out of range'); e('DIM B(200,200)', 'Subscript out of range'); e('DIM C(5000)', 'Out of memory'); e('DIM D%(32766)', 'Out of memory');
    e('ERROR 1,1', 'Syntax error'); e('ERROR 0,1', 'Syntax error'); e('ERROR 300,1', 'Illegal function call'); e('ERROR 0', 'Illegal function call'); e('ERROR 1', 'NEXT without FOR');
    e('SCREEN ,,,,,,', 'Syntax error'); if (!msx2) e('SCREEN 0,,,,,1', 'Syntax error');
    if (!msx2) { e('PRINT VPEEK(16384)', 'Illegal function call'); e('VPOKE 16384,1', 'Illegal function call'); }
    e('A=FPOS(1)', 'Internal error'); e('A=FPOS(16)', 'Bad file number'); e('A=FPOS(-1)', 'Illegal function call'); e('A=FPOS("A")', 'Type mismatch');
    e('A=VARPTR(#16)', 'Bad file number'); e('A=VARPTR(#-1)', 'Illegal function call'); e('A=VARPTR(#"A")', 'Type mismatch'); e('A=VARPTR(#)', 'Syntax error'); e('A=VARPTR(ZZ)', 'Illegal function call');
    assert.strictEqual(m.type('Q=1:PRINT PEEK(VARPTR(Q))'), ' 65\n' + OK);
  }
});

test('X name; in DRAW and PLAY: the text of the variable stands there', () => {
  const m = started({ kind: 2 });
  const sum = (draw) => { m.type('NEW', '10 A$="R20D9":B$="C7xa$;L9":N=6:C$(2)="E8"', '20 SCREEN 2:PSET(50,50),15:DRAW ' + draw, '30 S=0:FOR I=1024 TO 3000:S=S+VPEEK(I)*(I AND 63):NEXT:SCREEN 0:PRINT S'); return m.type('RUN'); };
  const same = (a, b) => { const x = sum(a); assert.match(x, /^ [1-9]/); assert.strictEqual(x, sum(b), a); };
  same('"U5XA$;L3"', '"U5R20D9L3"'); same('"U5XB$;D=N;"', '"U5C7R20D9L9D6"'); same('"XC$(2);F3"', '"E8F3"');
  const e = (line, what) => assert.strictEqual(m.type('NEW', '10 ' + line, 'RUN'), what + ' in 10\n' + OK, line);
  e('A=1:PLAY "XA;"', 'Type mismatch'); e('A$="C":PLAY "XA$"', 'Illegal function call'); e('A$="XA$;":PLAY A$', 'Out of memory'); e('PLAY "X;"', 'Illegal function call');
  same('"d=n;xc$(2);"', '"D6E8"');
  assert.strictEqual(m.type('NEW', '10 A$="L64CDE":PLAY "XA$;","V9XA$;O3XA$;":PRINT "x"', 'RUN'), 'x\n' + OK);
});

test('a number out of range: the line is refused as it is typed', () => {
  const m = started({ kind: 2 });
  for (const x of ['1E63', '-1E70', '5E63', '1E999', '10E62', '1E-66', '1E-999', '1' + '0'.repeat(66), '9.99999999999999E62']) assert.strictEqual(m.type('PRINT ' + x), 'Overflow\n' + OK, x);
  for (const [x, y] of [['1E62', ' 1E+62'], ['9.9999999999999E62', ' 9.9999999999999E+62'], ['.01E64', ' 1E+62'], ['1E-64', ' 1E-64'], ['1E-65', ' 0'], ['0E99', ' 0']]) assert.strictEqual(m.type('PRINT ' + x), y + '\n' + OK, x);
  m.type('NEW', '10 REM');
  assert.strictEqual(m.type('10 A=1E63'), 'Overflow\n' + OK);
  assert.strictEqual(m.type('LIST'), '10 REM\n' + OK);
});

// what follows was written down on a Panasonic FS-A1WSX (MSX2+) and FS-A1ST (turbo R) in openMSX
const newer = (version) => started({ kind: 2, msx2: true, version });
const errors = (m) => (line, n) => assert.strictEqual(m.type('NEW', '10 ON ERROR GOTO 30', '20 ' + line + ':END', '30 E=ERR:RESUME 40', '40 SCREEN 0:PRINT E', 'E=0:RUN'), n ? ` ${n}\n` + OK : OK, line);
test('MSX2+: SCREEN 10 to 12 and SET SCROLL are known only from BASIC 3.0 on', () => {
  for (const [version, last] of [[1, 8], [2, 12], [3, 12]]) {
    const m = newer(version), e = errors(m);
    for (let i = 0; i < 14; i++) e('SCREEN ' + i, i > last || i === 9 ? 5 : 0);
    e('SET SCROLL 1,1', version > 1 ? 0 : 2); e('X=VDP(26)', version > 1 ? 0 : 5); e('X=BASE(50)', version > 1 ? 0 : 5);
  }
});
test('MSX2+: points of SCREEN 10 keep the bits of their neighbours; SCREEN 11 and 12 take whole bytes', () => {
  const m = newer(2), p = (...lines) => m.type('NEW', ...lines.map((l, i) => (i + 1) * 10 + ' ' + l), 'RUN');
  assert.strictEqual(p('SCREEN 10:COLOR 3,4,5:CLS:PSET(3,3):PRESET(4,4)', 'A=VPEEK(0):B=VPEEK(771):C=VPEEK(1028):D=POINT(3,3)', 'SCREEN 0:PRINT A;B;C;D'), ' 72  56  72  3\n' + OK);
  assert.strictEqual(p('SCREEN 10:VPOKE 5,&H5B:VPOKE 6,&H13:VPOKE 7,&HF7:PSET(5,0),2:LINE(6,0)-(7,0),9', 'A=VPEEK(5):B=VPEEK(6):C=VPEEK(7):VPOKE 5,&H13:D=POINT(5,0)', 'SCREEN 0:PRINT HEX$(A);" ";HEX$(B);" ";HEX$(C);D'), '2B 9B 9F 255\n' + OK);
  assert.strictEqual(p('SCREEN 12:PSET(5,0),201:A=POINT(5,0)', 'SCREEN 10:B=VPEEK(5):VPOKE 5,255:SCREEN 11:C=VPEEK(5)', 'SCREEN 8:D=PEEK(&HFFFA):SCREEN 0:PRINT A;B;C;D'), ' 201  193  255  0\n' + OK);
  const e = errors(m); e('SCREEN 10:PSET(1,1),16', 5); e('SCREEN 11:PSET(1,1),16', 0); e('SCREEN 10:PAINT(1,1),1,16', 5);
});
test('MSX2+: SET SCROLL and the registers 25 to 27', () => {
  const m = newer(2), e = errors(m), at = (t) => m.type('NEW', '10 SCREEN 5:' + t, '20 A=VDP(26):B=VDP(27):C=VDP(28):D=VDP(24):SCREEN 0:PRINT A;B;C;D', 'RUN');
  assert.strictEqual(at('SET SCROLL 9,7'), ' 0  2  7  7\n' + OK);
  assert.strictEqual(at('SET SCROLL 511,255,1,1'), ' 3  0  1  255\n' + OK);
  assert.strictEqual(at('SET SCROLL ,,1:SET SCROLL ,3'), ' 2  0  0  3\n' + OK);
  e('SET SCROLL 512,0', 5); e('SET SCROLL -1', 5); e('SET SCROLL 0,256', 5); e('SET SCROLL 0,0,2', 5); e('SET SCROLL', 24); e('SET SCROLL 1,1,1,1,1', 2); e('X=VDP(29)', 5);
});
test('turbo R: CALL PAUSE, PCMPLAY, PCMREC; there is no recorder', () => {
  const m = newer(3), e = errors(m);
  e('CALL PAUSE(3)', 0); e('CALL PAUSE', 2); e('CALL PAUSE(65536)', 6); e('CALL PAUSE("A")', 13);
  m.pcm = [];
  m.type('NEW', '10 CALL PCMPLAY(@&HC000,&HC0FF,3):CALL PCMPLAY(@&H100,131071!,0,S):CALL PCMREC(@50000!,50000!,1,64,1)', 'RUN');
  assert.deepStrictEqual(m.pcm, [['play', 3, 0xc000, 256], ['play', 128, 256, 131071 - 255], ['record', 1 | 64 | 4, 50000, 1]]);
  e('DIM A%(9):CALL PCMPLAY(A%,,1)', 0); assert.strictEqual(m.pcm.pop()[3], 20);
  e('DIM A%(9):CALL PCMPLAY(A%,21,1)', 5); e('CALL PCMPLAY(A%,,1)', 5); e('DIM A%(9):CALL PCMREC(A%,4,4)', 5); e('CALL PCMPLAY(@2,1,1)', 5); e('CALL PCMPLAY(@0,65536,1)', 5); e('CALL PCMREC(@0,9,1,128)', 5); e('CALL PCMPLAY(@0,9)', 2);
  e('MOTOR ON', 2); e('CLOAD', 2); e('LOAD "CAS:"', 56);
  const old = errors(newer(2)); old('CALL PAUSE(3)', 2); old('MOTOR ON', 0);
});
test('disk: names with ? and * in COPY, NAME and KILL', () => {
  const m = started({ kind: 3, disk: emptyDisk() });
  m.type('10 REM', 'SAVE "A1.BAS"', 'SAVE "A2.BAS"', 'SAVE "B.TXT"');
  assert.strictEqual(m.type('NAME "A?.BAS" AS "C?.BAK"'), OK);
  assert.match(m.type('FILES'), /B\s*\.TXT/); assert.match(m.type('FILES'), /C1\s*\.BAK/); assert.match(m.type('FILES'), /C2\s*\.BAK/);
  assert.strictEqual(m.type('COPY "C*.BAK" TO "D*.BAK"', 'KILL "C*.*"'), OK);
  const f = m.type('FILES'); assert.match(f, /D1\s*\.BAK/); assert.match(f, /D2\s*\.BAK/); assert.doesNotMatch(f, /C1/);
});
test('TRON, a line of 254 characters, digits with spaces', () => {
  const m = started({ kind: 2 });
  assert.strictEqual(m.type('10 PRINT 1 2;', '20 PRINT', 'TRON', 'RUN'), '[10] 12 [20]\n' + OK); m.type('TROFF');
  assert.strictEqual(m.type('NEW', '10 A$="' + 'X'.repeat(247) + '"', 'RUN', 'PRINT LEN(A$)'), ' 247\n' + OK);
});
test('as the original with old programs from magazines: FOR, INPUT, CALL, COLOR=, COPY SCREEN, PAD, names in DRAW, line 0', () => {
  const m = msx2(), e = errors(m), p = (...lines) => m.type('NEW', ...lines.map((l, i) => (i + 1) * 10 + ' ' + l), 'RUN');
  // the same FOR again takes the place of the old one; one with the same variable somewhere else does not
  assert.strictEqual(p('FOR N=1 TO 3:IF N<2 THEN NEXT N', 'FOR I=1 TO 2:FOR N=1 TO 2:NEXT N:PRINT I;:NEXT I'), ' 1  2\n' + OK);
  assert.strictEqual(p('FOR N=1 TO 2:FOR I=1 TO 2:K=K+1:IF K<999 THEN 10', 'NEXT:PRINT I;:NEXT:PRINT N'), ' 3  3  3\n' + OK);
  // only RETURN: the variables stay
  m.type('NEW', '10 A$="K":B=7:INPUT A$,B:PRINT A$;B', 'RUN'); assert.strictEqual(m.type(''), 'K 7\n' + OK);
  // machine code in the queues of PLAY, also while lines are typed
  p('FOR I=&HF975 TO &HFA74:POKE I,I AND 255:NEXT'); m.type('PRINT 1');
  assert.strictEqual(m.type('A=0:FOR I=&HF975 TO &HFA74:A=A-(PEEK(I)<>(I AND 255)):NEXT:PRINT A'), ' 0\n' + OK);
  assert.strictEqual(m.type('NEW', '0 PRINT', 'LIST').includes('0  PRINT'), true);
  for (const [s, n] of [['COLOR=(1,2)', 0], ['COLOR=(1,,3)', 0], ['COLOR=(1)', 2], ['COLOR=(1,2,)', 2], ['COPY SCREEN', 0], ['COPY SCREEN 1,255', 0], ['COPY SCREEN 2', 5], ['PLAY#1,"A"', 2], ['SCREEN 5:PUT KANJI(1,1),&H2422,9', 0], ['PUT KANJI(1,1),&H2422', 5], ['SCREEN 5:PUT KANJI(1,1),&H2422,16', 5]]) e(s, n);
  assert.strictEqual(p('SCREEN 2:DIM A(3):A(1)=8:DRAW "BM0,0R=a(1);D2":A=POINT(8,2):SCREEN 0:PRINT A'), ' 15\n' + OK);
});
test('disk: a file with wrong addresses of the lines; names that are none', () => {
  const m = started({ kind: 3, disk: emptyDisk() }), e = errors(m);
  m.type('10 PRINT "A":B=300', '20 PRINT B', 'POKE &H8001,PEEK(&H8001)+7:SAVE "X.BAS"');
  m.type('NEW'); assert.match(m.type('LOAD "X.BAS"', 'RUN'), /A\n 300\nOk\n$/);
  for (const [s, n] of [['OPEN "A.B.C" FOR INPUT AS #1', 56], ['OPEN "A B" FOR INPUT AS #1', 56], ['OPEN "ABCDEFGHI" FOR INPUT AS #1', 56], ['OPEN ".A" FOR INPUT AS #1', 56], ['OPEN "ABC. " FOR INPUT AS #1', 53], ['LOAD "A:"', 56], ['FILES "Q*Q"', 53]]) e(s, n);
});
test('what 2000 old programs have shown: the row of the keys, graphic signs, texts with TAB, GOTO, WIDTH, text on graphic screens', () => {
  const m = msx2(), p = (...lines) => m.type('NEW', ...lines.map((l, i) => (i + 1) * 10 + ' ' + l), 'RUN');
  // outside of a text graphic signs and foreign letters get lost
  assert.strictEqual(m.type('PRINT 1\xc85'), ' 1  5\n' + OK);
  assert.strictEqual(m.type('PRINT "A\xc8B"'), 'A\xc8B\n' + OK);
  // with an address in place of its number a GOTO still finds its line, also after a change of the program
  p('GOTO 30', 'PRINT 2', 'PRINT 3'); m.type('5 REM'); assert.strictEqual(m.type('RUN'), ' 3\n' + OK);
  assert.match(m.type('LIST 10'), /10 GOTO 30/);
  // WIDTH on a graphic screen counts for the next SCREEN 0
  p('SCREEN 5:WIDTH 60:SCREEN 0', 'PRINT PEEK(&HF3B0)'); assert.match(m.type('RUN'), / 60\n/);
  m.type('SCREEN 0:WIDTH 40');
  // SCREEN 3: a point of a letter is a block of 4 x 4; a letter is 32 wide
  assert.match(p('SCREEN 3:OPEN "GRP:" AS #1:PSET(0,0):PRINT#1,"A";', 'A=PEEK(&HFCB7):SCREEN 0:CLOSE:PRINT A'), / 32\n/);
  // USR with a string: DE is the address of its length and address, A the type. The program copies the length and the first letter
  assert.match(p('FOR I=0 TO 16:READ A:POKE &HD000+I,A:NEXT:DEFUSR=&HD000', 'X$=USR("KLM"):PRINT PEEK(&HD100);PEEK(&HD101);PEEK(&HD102)', 'DATA 50,2,209,235,126,50,0,209,35,94,35,86,26,50,1,209,201', 'END'), / 3  75  3\n/);
  assert.match(p('FOR I=0 TO 6:READ A:POKE &HD000+I,A:NEXT:DEFUSR=&HD000', 'X$=USR("K"+"LMN"):PRINT PEEK(&HD100)', 'DATA 58,122,246,50,0,209,201', 'END'), / 4\n/);
  // the right edge: the next row
  assert.match(p('SCREEN 2:OPEN "GRP:" AS #1:PRESET(248,0):PRINT#1,"AB";', 'A=PEEK(&HFCB7):B=PEEK(&HFCB9):SCREEN 0:CLOSE:PRINT A;B'), / 8  8\n/);
});
