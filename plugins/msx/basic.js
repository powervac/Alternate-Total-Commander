'use strict';
// Prepares BASIC programs for our own BASIC (rom/, basic.rom), which plays tapes and disks when the user has not chosen the BIOS of a real MSX.
// It knows only the short form of a program (tokens): programs that are a text are crunched here, everything else stays as it is.
const WORDS = {
  END: 0x81, FOR: 0x82, NEXT: 0x83, DATA: 0x84, INPUT: 0x85, DIM: 0x86, READ: 0x87, LET: 0x88, GOTO: 0x89, RUN: 0x8a, IF: 0x8b, RESTORE: 0x8c, GOSUB: 0x8d, RETURN: 0x8e, REM: 0x8f,
  STOP: 0x90, PRINT: 0x91, CLEAR: 0x92, LIST: 0x93, NEW: 0x94, ON: 0x95, WAIT: 0x96, DEF: 0x97, POKE: 0x98, CONT: 0x99, CSAVE: 0x9a, CLOAD: 0x9b, OUT: 0x9c, LPRINT: 0x9d, LLIST: 0x9e, CLS: 0x9f,
  WIDTH: 0xa0, ELSE: 0xa1, TRON: 0xa2, TROFF: 0xa3, SWAP: 0xa4, ERASE: 0xa5, ERROR: 0xa6, RESUME: 0xa7, DELETE: 0xa8, AUTO: 0xa9, RENUM: 0xaa, DEFSTR: 0xab, DEFINT: 0xac, DEFSNG: 0xad, DEFDBL: 0xae, LINE: 0xaf,
  OPEN: 0xb0, FIELD: 0xb1, GET: 0xb2, PUT: 0xb3, CLOSE: 0xb4, LOAD: 0xb5, MERGE: 0xb6, FILES: 0xb7, LSET: 0xb8, RSET: 0xb9, SAVE: 0xba, LFILES: 0xbb, CIRCLE: 0xbc, COLOR: 0xbd, DRAW: 0xbe, PAINT: 0xbf,
  BEEP: 0xc0, PLAY: 0xc1, PSET: 0xc2, PRESET: 0xc3, SOUND: 0xc4, SCREEN: 0xc5, VPOKE: 0xc6, SPRITE: 0xc7, VDP: 0xc8, BASE: 0xc9, CALL: 0xca, TIME: 0xcb, KEY: 0xcc, MAX: 0xcd, MOTOR: 0xce, BLOAD: 0xcf,
  BSAVE: 0xd0, DSKO$: 0xd1, SET: 0xd2, NAME: 0xd3, KILL: 0xd4, IPL: 0xd5, COPY: 0xd6, CMD: 0xd7, LOCATE: 0xd8, TO: 0xd9, THEN: 0xda, 'TAB(': 0xdb, STEP: 0xdc, USR: 0xdd, FN: 0xde, 'SPC(': 0xdf,
  NOT: 0xe0, ERL: 0xe1, ERR: 0xe2, STRING$: 0xe3, USING: 0xe4, INSTR: 0xe5, VARPTR: 0xe7, CSRLIN: 0xe8, ATTR$: 0xe9, DSKI$: 0xea, OFF: 0xeb, INKEY$: 0xec, POINT: 0xed,
  '>': 0xee, '=': 0xef, '<': 0xf0, '+': 0xf1, '-': 0xf2, '*': 0xf3, '/': 0xf4, '^': 0xf5, AND: 0xf6, OR: 0xf7, XOR: 0xf8, EQV: 0xf9, IMP: 0xfa, MOD: 0xfb, '\\': 0xfc
};
['LEFT$', 'RIGHT$', 'MID$', 'SGN', 'INT', 'ABS', 'SQR', 'RND', 'SIN', 'LOG', 'EXP', 'COS', 'TAN', 'ATN', 'FRE', 'INP', 'POS', 'LEN', 'STR$', 'VAL', 'ASC', 'CHR$', 'PEEK', 'VPEEK', 'SPACE$', 'OCT$', 'HEX$', 'LPOS', 'BIN$', 'CINT',
  'CSNG', 'CDBL', 'FIX', 'STICK', 'STRIG', 'PDL', 'PAD', 'DSKF', 'FPOS', 'CVI', 'CVS', 'CVD', 'EOF', 'LOC', 'LOF', 'MKI$', 'MKS$', 'MKD$'].forEach((w, i) => { WORDS[w] = 0xff81 + i; });
const BY_LENGTH = Object.keys(WORDS).sort((a, b) => b.length - a.length);
const LINE_WORDS = new Set(['GOTO', 'GOSUB', 'THEN', 'ELSE', 'RESTORE', 'RESUME', 'RUN', 'RETURN', 'LIST', 'DELETE', 'AUTO', 'RENUM']);
const START = 0x8001;

/** the digits of a number in the program ("1.5", "E", "-3") -> a decimal number of the MSX: sign and exponent (excess 64), then two digits per byte */
function decimal(digits, exp, size) {
  const [whole, part = ''] = digits.split('.');
  let d = (whole + part).replace(/^0+/, ''), e = whole.length + exp - ((whole + part).length - d.length);
  const n = (size - 1) * 2;
  if (!d) return Array(size).fill(0);
  if (d.length > n) {
    const up = d[n] >= '5', k = (BigInt(d.slice(0, n)) + (up ? 1n : 0n)).toString();
    if (k.length > n) e++;
    d = k.slice(0, n);
  }
  d = d.padEnd(n, '0');
  if (e < -63) return Array(size).fill(0);
  const out = [Math.min(e, 63) + 64];
  for (let i = 0; i < n; i += 2) out.push(parseInt(d.substr(i, 2), 16));
  return out;
}

/** one line without its number -> tokens */
function crunch(s) {
  const out = [];
  let i = 0, lines = false, name = false;
  while (i < s.length) {
    const c = s[i], u = s.slice(i, i + 8).toUpperCase();
    if (c === '"') {
      let e = s.indexOf('"', i + 1);
      e = e < 0 ? s.length : e + 1;
      for (; i < e; i++) out.push(s.charCodeAt(i));
      name = lines = false;
      continue;
    }
    if (c === ' ') { out.push(32); i++; name = false; continue; }
    if (c === "'") { out.push(0x3a, 0x8f, 0xe6); for (i++; i < s.length; i++) out.push(s.charCodeAt(i)); break; }
    if (c === '?') { out.push(0x91); i++; name = lines = false; continue; }
    if (name && /[0-9]/.test(c)) { out.push(c.charCodeAt(0)); i++; continue; }
    if (/[0-9.]/.test(c)) {
      if (lines && c !== '.') {
        const m = /^[0-9]+/.exec(s.slice(i))[0];
        out.push(0x0e, +m & 255, (+m >> 8) & 255);
        i += m.length;
        continue;
      }
      const m = /^([0-9]*\.?[0-9]*)(?:([EDed])([+-]?[0-9]+))?([%!#]?)/.exec(s.slice(i));
      const v = +(m[1] === '.' ? 0 : m[1]) * (m[3] ? 10 ** +m[3] : 1);
      if (Number.isInteger(v) && v < 32768 && !m[1].includes('.') && !m[3] && m[4] !== '!' && m[4] !== '#') {
        if (v < 10) out.push(0x11 + v); else if (v < 256) out.push(0x0f, v); else out.push(0x1c, v & 255, v >> 8);
      } else {
        const long = m[4] !== '!' && (m[4] === '#' || /d/i.test(m[2] || '') || m[1].replace('.', '').replace(/^0+/, '').length > 6);
        out.push(long ? 0x1f : 0x1d, ...decimal(m[1], +(m[3] || 0), long ? 8 : 4));
      }
      i += m[0].length;
      lines = false;
      continue;
    }
    if (c === '&' && /[HO]/.test(u[1])) {
      const hex = u[1] === 'H', m = (hex ? /^[0-9A-Fa-f]*/ : /^[0-7]*/).exec(s.slice(i + 2))[0], v = parseInt(m || '0', hex ? 16 : 8);
      out.push(hex ? 0x0c : 0x0b, v & 255, (v >> 8) & 255);
      i += 2 + m.length;
      lines = false;
      continue;
    }
    const w = BY_LENGTH.find((x) => u.startsWith(x) || (x.length > 8 && s.slice(i, i + x.length).toUpperCase() === x));
    if (w) {
      const t = WORDS[w];
      if (w === 'ELSE') out.push(0x3a);
      if (t > 255) out.push(0xff, t & 255); else out.push(t);
      i += w.length;
      name = false;
      lines = LINE_WORDS.has(w);
      if (w === 'REM') { for (; i < s.length; i++) out.push(s.charCodeAt(i)); break; }
      if (w === 'DATA') { let q = false; for (; i < s.length && (q || s[i] !== ':'); i++) { if (s[i] === '"') q = !q; out.push(s.charCodeAt(i)); } }
      continue;
    }
    if (c !== ',') lines = false;
    name = /[A-Za-z]/.test(c);
    out.push((name ? u : c).charCodeAt(0));
    i++;
  }
  return out;
}

/** programs that were saved on a modern computer: UTF-8 -> the characters of the MSX (the international set, and the half-width kana of the Japanese one) */
const LETTERS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»ÃãĨĩÕõŨũĲĳ¾∽◊‰¶§';
function msxText(text) {
  if (!/[\x80-\xff]/.test(text)) return text;
  let u;
  try { u = decodeURIComponent(escape(text)); } catch { return text; } // no UTF-8: these are the characters of the MSX already
  let out = '';
  for (const c of u) {
    const n = c.codePointAt(0), at = LETTERS.indexOf(c);
    if (n < 128) out += c;
    else if (n >= 0xff61 && n <= 0xff9f) out += String.fromCharCode(n - 0xff61 + 0xa1);
    else if (at >= 0) out += String.fromCharCode(0x80 + at);
    else if (n !== 0xfeff) return text; // a character the MSX does not have
  }
  return out;
}

/** a program as text -> its short form (without the first byte FFh), null = this is no program with line numbers */
function crunchProgram(d) {
  const lines = new Map();
  let text = '';
  for (const x of d) { if (x === 0x1a) break; text += String.fromCharCode(x); }
  for (const l of msxText(text).split(/\r\n|\n\r|\r|\n/)) {
    if (!l.trim()) continue;
    const m = /^\s*(\d+) ?(.*)$/.exec(l);
    if (!m || +m[1] > 65529) return null;
    lines.set(+m[1], m[2]);
  }
  if (!lines.size) return null;
  const out = [];
  for (const [n, s] of [...lines].sort((a, b) => a[0] - b[0])) {
    const t = crunch(s), next = START + out.length + 5 + t.length;
    out.push(next & 255, next >> 8, n & 255, n >> 8, ...t, 0);
  }
  out.push(0, 0);
  return new Uint8Array(out);
}

/**
 * A loader that reads the signal of the tape itself: the emulator only gives the bytes of a tape through the BIOS. Its routine (IX = to, DE = length,
 * first a type byte, at the end a checksum) gets a replacement of the same meaning; the part that switches the BIOS on works at FFE0h.
 */
const TURBO = [0xf3, 0x08, 0xd9, 0xc5, 0xd5, 0xe5, 0x21, 0xa6, 0xfc, 0x06, 0x0c, 0x2b, 0x56, 0x2b, 0x5e, 0xd5, 0x10, 0xf9];
const TURBO_BASE = 0x028c;
function fastLoader(d) {
  const at = d.findIndex((x, i) => x === TURBO[0] && TURBO.every((y, k) => d[i + k] === y));
  if (at < 0) return d;
  // ld (FFF9),sp / ld sp,FFFF / ld a,F0 / out (A8),a / call TAPIN / ex af,af' / ld a,FF / out (A8),a / ex af,af' / ld sp,(FFF9) / ret: the stack of the loader lies in page 0
  const inner = [0xed, 0x73, 0xf9, 0xff, 0x31, 0xff, 0xff, 0x3e, 0xf0, 0xd3, 0xa8, 0xcd, 0xe4, 0x00, 0x08, 0x3e, 0xff, 0xd3, 0xa8, 0x08, 0xed, 0x7b, 0xf9, 0xff, 0xc9];
  const code = [
    0xf3, 0xc5, 0xd5, 0xe5,                               // di, push bc de hl
    0x21, 0, 0, 0x11, 0xe0, 0xff, 0x01, inner.length, 0, 0xed, 0xb0, // the inner part to FFE0
    0x3e, 0xe1, 0x32, 0xec, 0xff, 0xcd, 0xe0, 0xff,       // TAPION first
    0x3e, 0xe4, 0x32, 0xec, 0xff, 0xcd, 0xe0, 0xff,       // the type byte
    0xe1, 0xd1, 0xc1,
    0x7a, 0xb3, 0x28, 0x0b,                               // loop: until DE = 0
    0xcd, 0xe0, 0xff, 0xdd, 0x77, 0x00, 0xdd, 0x23, 0x1b, 0x18, 0xf1,
    0x37, 0xc9                                            // scf, ret
  ];
  const from = TURBO_BASE + code.length;
  code[5] = from & 255; code[6] = from >> 8;
  const out = d.slice();
  out.set([...code, ...inner], at);
  return out;
}

/** a tape whose BASIC programs are all in the short form */
function tapeForOurs(d) {
  const at = [];
  for (let i = 0; i + 8 <= d.length; i++) if (CAS.every((x, k) => d[i + k] === x)) { at.push(i); i += 7; }
  const parts = at.map((p, n) => d.subarray(p + 8, at[n + 1] === undefined ? d.length : at[n + 1]));
  const out = [];
  const block = (b) => { while (out.length % 8) out.push(0); for (const x of CAS) out.push(x); for (const x of b) out.push(x); };
  const kind = (b) => (b.length >= 16 && [0xd0, 0xd3, 0xea].includes(b[0]) && b.subarray(0, 10).every((x) => x === b[0]) ? b[0] : 0);
  for (let i = 0; i < parts.length; i++) {
    const k = kind(parts[i]);
    let e = i + 1;
    while (e < parts.length && !kind(parts[e])) e++;
    if (k === 0xea) {
      const text = [];
      for (let n = i + 1; n < e; n++) text.push(...parts[n].subarray(0, 256));
      const p = crunchProgram(text);
      if (p) { block([...Array(10).fill(0xd3), ...parts[i].subarray(10, 16)]); block([...p, 0, 0, 0, 0, 0, 0, 0]); i = e - 1; continue; }
    }
    if (k === 0xd3 && e > i + 1) { block(parts[i]); block(parts[i + 1]); for (let n = i + 2; n < e; n++) block(parts[n]); i = e - 1; continue; }
    block(parts[i].length < 8192 ? fastLoader(parts[i]) : parts[i]);
  }
  return new Uint8Array(out);
}

/** the BASIC programs in the main folder of a disk (FAT12), changed in a copy of it */
function diskForOurs(disk) {
  const d = disk.slice(), w = (p) => d[p] | (d[p + 1] << 8);
  const per = d[13] || 2, res = w(14) || 1, fats = d[16] || 2, entries = w(17) || 112, fat = w(22) || 3;
  const root = (res + fats * fat) * 512, data = root + Math.ceil(entries / 16) * 512, size = per * 512;
  for (let e = root; e < data && d[e]; e += 32) {
    if (d[e] === 0xe5 || d[e + 11] & 0x18 || String.fromCharCode(...d.subarray(e + 8, e + 11)) !== 'BAS') continue;
    const len = w(e + 28) | (w(e + 30) << 16), places = [];
    for (let c = w(e + 26); c > 1 && c < 0xff0 && places.length * size < len;) {
      places.push(data + (c - 2) * size);
      const v = w(res * 512 + c + (c >> 1));
      c = c & 1 ? v >> 4 : v & 0xfff;
    }
    if (!len || places.length * size < len) continue;
    const file = new Uint8Array(places.length * size);
    places.forEach((p, n) => file.set(d.subarray(p, p + size), n * size));
    if (file[0] === 0xff) continue;
    {
      const p = file[0] === 0xfe ? null : crunchProgram(file.subarray(0, len));
      if (!p || p.length + 1 > file.length) continue;
      file.fill(0);
      file[0] = 0xff;
      file.set(p, 1);
      const n = p.length + 1;
      [n & 255, (n >> 8) & 255, n >> 16, 0].forEach((x, k) => { d[e + 28 + k] = x; });
    }
    places.forEach((p, n) => d.set(file.subarray(n * size, (n + 1) * size), p));
  }
  return d;
}

/**
 * C-BIOS 0.23 with a better keyboard: it takes ; : ' " and ` for the function keys F3 to F5 (it only counts the rows of the key matrix, and the counter
 * starts again for the rows 6 to 10), and HOME, INS, DEL and SELECT have wrong codes or none. Another version stays as it is.
 */
function cbiosForOurs(rom) {
  const d = rom.slice(), T = 0x279b, FREE = 0x1b00;    // the table of the rows 6 to 10, a gap
  const find = (b) => d.findIndex((x, i) => x === b[0] && b.every((y, n) => d[i + n] === y));
  const at = find([0x78, 0xfe, 0x05, 0x28, 0x07, 0xfe, 0x04, 0x28, 0x1c, 0xc3]);
  if (at < 0 || d[T + 16] !== 32 || d.subarray(FREE, FREE + 24).some((x) => x)) return d;
  const ascii = [d[at + 10], d[at + 11]];
  // push hl, push de, ld de,T, or a, sbc hl,de, pop de, pop hl, jp c,ascii, ld a,b, cp 5, jp at + 3
  d.set([0xe5, 0xd5, 0x11, T & 255, T >> 8, 0xb7, 0xed, 0x52, 0xd1, 0xe1, 0xda, ...ascii, 0x78, 0xfe, 0x05, 0xc3, (at + 3) & 255, (at + 3) >> 8], FREE);
  d.set([0xc3, FREE & 255, FREE >> 8], at);
  d.set([0x18], T + 14);
  d.set([0x0b, 0x12, 0x7f], T + 17);
  return d;
}

/** C-BIOS with our BASIC: 32 KB in slot 2 with 16 KB of memory for its music, 16 KB more in slot 1. 66 = the cassette routines of the emulator */
const OUR_MACHINE = `[Video]
version=TMS9929A
vram size=16kB

[CMOS]
Enable CMOS=0
Battery Backed=0

[Subslotted Slots]
slot 0=0
slot 1=0
slot 2=0
slot 3=0

[External Slots]
slot A=1 0
slot B=2 0

[FDC]
Count=2
[CPU]
Z80 Frequency=3579545Hz
[Board]
type=MSX
[Slots]
0 0 0 0 84 "" ""
0 0 0 4 66 "Machines/MSX/cbios.rom" ""
0 0 4 2 20 "Machines/MSX - C-BIOS/cbios_logo_msx1.rom" ""
1 0 2 2 20 "Machines/MSX/basic2.rom" ""
2 0 0 4 20 "Machines/MSX/basic1.rom" ""
2 0 4 2 23 "" ""
3 0 0 8 23 "" ""
`;
