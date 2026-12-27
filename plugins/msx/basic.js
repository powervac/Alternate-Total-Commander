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
const LINE_WORDS = new Set(['GOTO', 'GOSUB', 'THEN', 'ELSE', 'RESTORE', 'RESUME', 'RUN', 'RETURN', 'LIST', 'DELETE', 'AUTO', 'RENUM', 'LLIST', 'ERL']);
const SIGNS = new Set(['>', '=', '<', '+', '-', '*', '/', '^', '\\']);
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

/** a line number at i, spaces inside of it do not count: [number, where it ends] */
function lineNumber(s, i) {
  let n = 0, end = i;
  for (; i < s.length; i++) { if (s[i] === ' ') continue; if (!/[0-9]/.test(s[i]) || n > 6552) break; n = n * 10 + +s[i]; end = i + 1; }
  return [n, end];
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
    if (c === ' ') { out.push(32); i++; continue; }
    if (c === "'") { out.push(0x3a, 0x8f, 0xe6); for (i++; i < s.length; i++) out.push(s.charCodeAt(i)); break; }
    if (c === '?') { out.push(0x91); i++; name = lines = false; continue; }
    if (name && /[0-9.]/.test(c)) { out.push(c.charCodeAt(0)); i++; continue; }
    if (lines && /[0-9]/.test(c)) {
      const [n, end] = lineNumber(s, i);
      out.push(0x0e, n & 255, n >> 8);
      i = end;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && !lines)) {
      // spaces inside of a number do not count; E and D need no digits, but 5ELSE and 5EQV stay apart; behind an exponent % ! # are left alone
      const m = /^([0-9](?: *[0-9])*(?: *\.(?: *[0-9])*)?|\.(?: *[0-9])*)(?: *([Dd]|[Ee](?![LlQq]))((?: *[+-])?(?: *[0-9])*)| *([%!#]))?/.exec(s.slice(i));
      const all = m[0].length;
      m[1] = m[1].replace(/ /g, ''); m[3] = (m[3] || '').replace(/ /g, '').replace(/^[+-]$/, '');
      let v = +(m[1] === '.' ? 0 : m[1]);
      if (m[4] === '%') v = Math.floor(v);
      if (Number.isInteger(v) && v < 32768 && (m[4] === '%' || (!m[1].includes('.') && !m[2] && !m[4]))) {
        if (v < 10) out.push(0x11 + v); else if (v < 256) out.push(0x0f, v); else out.push(0x1c, v & 255, v >> 8);
      } else {
        const long = m[4] !== '!' && (m[4] === '#' || /d/i.test(m[2] || '') || m[1].replace('.', '').replace(/^0+/, '').length > 6);
        out.push(long ? 0x1f : 0x1d, ...decimal(m[1], +(m[3] || 0), long ? 8 : 4));
      }
      i += all;
      continue;
    }
    if (c === '&' && /[HO]/.test(u[1])) {
      const hex = u[1] === 'H', m = (hex ? /^[0-9A-Fa-f]*/ : /^[0-7]*/).exec(s.slice(i + 2))[0], v = parseInt(m || '0', hex ? 16 : 8);
      out.push(hex ? 0x0c : 0x0b, v & 255, (v >> 8) & 255);
      i += 2 + m.length;
      name = false;
      continue;
    }
    const call = () => { for (; s[i] === ' '; i++) out.push(32); for (; i < s.length && !/[(: ]/.test(s[i]); i++) out.push(s[i].toUpperCase().charCodeAt(0)); name = lines = false; }; // the name of a CALL is no text of the program
    if (c === '_') { out.push(0x5f); i++; call(); continue; }
    const goto = /^GO +TO/i.exec(s.slice(i, i + 80));
    if (goto) { out.push(0x89); i += goto[0].length; name = false; lines = true; continue; }
    const w = BY_LENGTH.find((x) => u.startsWith(x) || (x.length > 8 && s.slice(i, i + x.length).toUpperCase() === x));
    if (w) {
      const t = WORDS[w];
      if (w === 'ELSE') out.push(0x3a);
      if (t > 255) out.push(0xff, t & 255); else out.push(t);
      i += w.length;
      name = false;
      if (SIGNS.has(w)) continue; // LIST 10-20, ERL=10
      lines = LINE_WORDS.has(w);
      if (w === 'CALL') call();
      if (w === 'REM') { for (; i < s.length; i++) out.push(s.charCodeAt(i)); break; }
      if (w === 'DATA') { let q = false; for (; i < s.length && (q || s[i] !== ':'); i++) { if (s[i] === '"') q = !q; out.push(s.charCodeAt(i)); } }
      continue;
    }
    name = /[A-Za-z]/.test(c);
    if (name || c === ':') lines = false;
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
    const m = /^\s*(\d.*)$/.exec(l);
    if (!m) return null;
    const [n, end] = lineNumber(m[1], 0);
    if (n > 6552 && /^ *[0-9]/.test(m[1].slice(end))) return null;
    lines.set(n, m[1].slice(end).replace(/^ /, ''));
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

/** the data between the marks of a .cas file */
function tapeBlocks(d) {
  const at = [];
  for (let i = 0; i + 8 <= d.length; i++) if (CAS.every((x, k) => d[i + k] === x)) { at.push(i); i += 7; }
  return at.map((p, n) => d.subarray(p + 8, at[n + 1] === undefined ? d.length : at[n + 1]));
}
/** the tape as our BASIC left it, now = what the emulator has in its memory -> a .cas file; blocks that are as we made them become the original ones */
function tapeBack(original, now) {
  const from = [], old = tapeBlocks(tapeForOurs(original, from)), src = tapeBlocks(original), out = [];
  const same = (a, b) => { if (!a) return false; for (let i = 0; i < a.length || i < b.length; i++) if ((a[i] || 0) !== (b[i] || 0)) return false; return true; }; // zeros at the end do not count
  const block = (b) => { while (out.length % 8) out.push(0); for (const x of CAS) out.push(x); for (const x of b) out.push(x); };
  tapeBlocks(now).forEach((b, n) => { if (same(old[n], b)) for (let k = from[n][0]; k < from[n][1]; k++) block(src[k]); else block(b); });
  return new Uint8Array(out);
}

/** a tape whose BASIC programs are all in the short form */
function tapeForOurs(d, from = []) { // from: for every block of the new tape the numbers of the blocks it was made of, [first, behind the last]
  const parts = tapeBlocks(d);
  const out = [];
  let first = 0, last = 0;
  const block = (b) => { from.push([first, last]); while (out.length % 8) out.push(0); for (const x of CAS) out.push(x); for (const x of b) out.push(x); };
  const kind = (b) => (b.length >= 16 && [0xd0, 0xd3, 0xea].includes(b[0]) && b.subarray(0, 10).every((x) => x === b[0]) ? b[0] : 0);
  for (let i = 0; i < parts.length; i++) {
    const k = kind(parts[i]);
    let e = i + 1;
    while (e < parts.length && !kind(parts[e])) e++;
    first = i; last = i + 1;
    if (k === 0xea) { // the text ends in the block with its 1Ah: what follows is data that the program loads itself
      for (let n = i + 1; n < e; n++) if (parts[n].subarray(0, 256).includes(0x1a)) e = n + 1;
      const text = [];
      for (let n = i + 1; n < e; n++) text.push(...parts[n].subarray(0, 256));
      const p = crunchProgram(text);
      if (p) { block([...Array(10).fill(0xd3), ...parts[i].subarray(10, 16)]); first = last; last = e; block([...p, 0, 0, 0, 0, 0, 0, 0]); i = e - 1; continue; }
    }
    if (k === 0xd3 && e > i + 1) { for (let n = i; n < e; n++) { first = n; last = n + 1; block(parts[n]); } i = e - 1; continue; }
    block(parts[i].length < 8192 ? fastLoader(parts[i]) : parts[i]);
  }
  return new Uint8Array(out);
}

/** the .BAS files of a disk -> [{ e: where the entry is, len, places: where its clusters are }] */
const basFiles = (d) => allFiles(d, 'BAS');
function allFiles(d, ext) {
  const w = (p) => d[p] | (d[p + 1] << 8), files = [];
  const per = d[13] || 2, res = w(14) || 1, fats = d[16] || 2, entries = w(17) || 112, fat = w(22) || 3;
  const root = (res + fats * fat) * 512, data = root + Math.ceil(entries / 16) * 512, size = per * 512;
  for (let e = root; e < data && d[e]; e += 32) {
    if (d[e] === 0xe5 || d[e + 11] & 0x18 || (ext && String.fromCharCode(...d.subarray(e + 8, e + 11)) !== ext)) continue;
    const len = w(e + 28) | (w(e + 30) << 16), places = [];
    for (let c = w(e + 26); c > 1 && c < 0xff0 && places.length < 720;) {
      places.push(data + (c - 2) * size);
      const v = w(res * 512 + c + (c >> 1));
      c = c & 1 ? v >> 4 : v & 0xfff;
    }
    if ((len || !ext) && places.length * size >= len && places.every((p) => p + size <= d.length)) files.push({ e, len, places, size });
  }
  return files;
}
/** the files in the main folder -> { NAME.EXT: bytes } */
function diskFiles(d) {
  const files = {};
  allFiles(d, '').forEach(({ e, len, places, size }) => {
    const b = new Uint8Array(places.length * size), part = (a, n) => String.fromCharCode(...d.subarray(e + a, e + a + n)).trim();
    places.forEach((p, n) => b.set(d.subarray(p, p + size), n * size));
    files[part(0, 8) + (part(8, 3) ? '.' + part(8, 3) : '')] = b.slice(0, len);
  });
  return files;
}
const hasAutoexec = (d) => Object.keys(diskFiles(d)).some((n) => n === 'AUTOEXEC.BAS');
/** does it start a program of MSX-DOS (AUTOEXEC.BAT)? The same rule as dosdisk() in rom/shell.c */
const startsDos = (d) => { const f = diskFiles(d); return !!f['AUTOEXEC.BAT'] && (!!f['MSXDOS.SYS'] || !f['AUTOEXEC.BAS']); };
/** has the disk a loader of its own in the first sector? The usual one only looks for MSXDOS.SYS. The same rule as boot_() in rom/dos.c */
const startsItself = (d) => ((d[0] === 0xeb || d[0] === 0xe9) && ![0, 0xc9, 0xff, 0xe5, 0xf6].includes(d[30]) && !String.fromCharCode(...d.subarray(30, 512)).includes('MSXDOS')) || startsDos(d);
/** programs that were saved as a text (SAVE "X",A) get the short form in place: it is read faster */
function diskForOurs(disk) {
  const d = disk.slice();
  for (const { e, len, places, size } of basFiles(d)) {
    const file = new Uint8Array(places.length * size);
    places.forEach((p, n) => file.set(d.subarray(p, p + size), n * size));
    if (file[0] === 0xff || file[0] === 0xfe) continue;
    const p = crunchProgram(file.subarray(0, len));
    if (!p || p.length + 1 > file.length) continue;
    file.fill(0);
    file[0] = 0xff;
    file.set(p, 1);
    const n = p.length + 1;
    [n & 255, (n >> 8) & 255, n >> 16, 0].forEach((x, k) => { d[e + 28 + k] = x; });
    places.forEach((q, k) => d.set(file.subarray(k * size, (k + 1) * size), q));
  }
  return d;
}
/** the disk as our BASIC left it -> for the user: programs that diskForOurs() changed and nobody touched since are the original text again */
function diskBack(original, now) {
  const d = now.slice(), ours = diskForOurs(original), key = (f) => f.places.join();
  const before = new Map(basFiles(ours).map((f) => [key(f), f])), was = new Map(basFiles(original).map((f) => [key(f), f]));
  for (const f of basFiles(now)) {
    const o = before.get(key(f)), t = was.get(key(f));
    if (!o || !t || o.len !== f.len || t.len === o.len || !f.places.every((p) => { for (let i = p; i < p + f.size; i++) if (now[i] !== ours[i]) return false; return true; })) continue;
    for (const p of f.places) d.set(original.subarray(p, p + f.size), p);
    d.set(original.subarray(t.e + 28, t.e + 32), f.e + 28);
  }
  return d;
}
/** an empty disk of 720 KB with files { name: bytes } */
function newDisk(files = {}) {
  const d = new Uint8Array(737280), w = (p, v) => { d[p] = v & 255; d[p + 1] = v >> 8; };
  d.set([0xeb, 0xfe, 0x90, ...[...'ALTCOM  '].map((c) => c.charCodeAt(0)), 0, 2, 2, 1, 0, 2, 112, 0, 0xa0, 5, 0xf9, 3, 0, 9, 0, 2, 0]);
  d[30] = 0xc9; // a program that starts the disk itself: there is none
  const fat = new Array(715).fill(0);
  let e = 7 * 512, c = 2;
  for (const [name, b] of Object.entries(files)) {
    const [n, x = ''] = name.split('.'), many = Math.ceil(b.length / 1024);
    if (c + many > 715) return null;
    for (let i = 0; i < 11; i++) d[e + i] = (n.padEnd(8) + x.padEnd(3)).charCodeAt(i);
    w(e + 24, 0x0821); // 1984-01-01, the date that our BASIC gives, too
    w(e + 26, many ? c : 0); w(e + 28, b.length); w(e + 30, b.length >> 16);
    d.set(b, (14 + (c - 2) * 2) * 512);
    for (let i = 0; i < many; i++, c++) fat[c] = i === many - 1 ? 0xfff : c + 1;
    e += 32;
  }
  fat[0] = 0xff9; fat[1] = 0xfff;
  for (const s of [512, 2048]) fat.forEach((v, n) => { const p = s + n + (n >> 1); if (n & 1) { d[p] |= (v & 15) << 4; d[p + 1] = v >> 4; } else w(p, v); });
  return d;
}

/**
 * The files beside a program that go on its disk, because it may load them (BLOAD "ALIEN.SCR",S). beside = [{ name, size }] -> [{ at: the number in beside,
 * name: as it is on the disk, named: the program has the name in quotes }], the named ones first, and only what leaves some room for files that are written.
 */
function filesForDisk(program, beside) {
  let text = '', room = 600 * 1024;
  for (const b of program) text += String.fromCharCode(b);
  text = text.toUpperCase();
  const seen = new Set(['AUTOEXEC.BAS']);
  return beside.map((f, at) => ({ at, size: f.size, name: f.name.toUpperCase() }))
    .filter((f) => /^[A-Z0-9_$#&!%'(){}@^~-]{1,8}(\.[A-Z0-9_$#&!%'(){}@^~-]{1,3})?$/.test(f.name) && !seen.has(f.name) && seen.add(f.name))
    .map(({ at, size, name }) => ({ at, size, name, named: text.includes('"' + name + '"') || text.includes(':' + name + '"') }))
    .sort((a, b) => b.named - a.named)
    .filter((f) => f.size <= room && (room -= Math.ceil(f.size / 1024) * 1024) >= 0)
    .slice(0, 90).map(({ at, name, named }) => ({ at, name, named }));
}

/**
 * C-BIOS 0.23 with a better keyboard: it takes ; : ' " and ` for the function keys F3 to F5 (it only counts the rows of the key matrix, and the counter
 * starts again for the rows 6 to 10), and HOME, INS, DEL and SELECT have wrong codes or none. Another version stays as it is.
 */
function cbiosForOurs(rom) {
  const d = rom.slice(), T = 0x279b;                   // the table of the rows 6 to 10
  const FREE = [0x1b00, 0x1b80].find((p) => d.subarray(p, p + 24).every((x) => !x)); // a gap: the MSX has the first one, the MSX2 the second one
  const find = (b) => d.findIndex((x, i) => x === b[0] && b.every((y, n) => d[i + n] === y));
  const at = find([0x78, 0xfe, 0x05, 0x28, 0x07, 0xfe, 0x04, 0x28, 0x1c, 0xc3]);
  if (at < 0 || d[T + 16] !== 32 || !FREE) return d;
  const ascii = [d[at + 10], d[at + 11]];
  // push hl, push de, ld de,T, or a, sbc hl,de, pop de, pop hl, jp c,ascii, ld a,b, cp 5, jp at + 3
  d.set([0xe5, 0xd5, 0x11, T & 255, T >> 8, 0xb7, 0xed, 0x52, 0xd1, 0xe1, 0xda, ...ascii, 0x78, 0xfe, 0x05, 0xc3, (at + 3) & 255, (at + 3) >> 8], FREE);
  d.set([0xc3, FREE & 255, FREE >> 8], at);
  d.set([0x18], T + 14);
  d.set([0x0b, 0x12, 0x7f], T + 17);
  return d;
}

/** does a program in the short form (at = its first byte) need an MSX2? SCREEN 4 to 8, SET, COPY (, COLOR = or SPRITE, WIDTH over 40, VDP(9) and more */
function wantsMsx2(d, at = 0) {
  const w = (p) => d[p] | (d[p + 1] << 8);
  while (at + 4 < d.length && w(at)) {
    at += 4;
    for (let c; (c = d[at]); ) {
      if (c === 0x22) { for (at++; d[at] && d[at] !== 0x22; at++); if (d[at]) at++; continue; }
      if (c === 0x8f) { while (d[at]) at++; continue; }                                        // REM
      if (c === 0x84) { while (d[at] && d[at] !== 0x3a) at++; continue; }                      // DATA
      if (c === 0xd2) return true;
      at += c === 0xff ? 2 : [0x0b, 0x0c, 0x0d, 0x0e, 0x1c].includes(c) ? 3 : c === 0x0f ? 2 : c === 0x1d ? 5 : c === 0x1f ? 9 : 1;
      if (![0xa0, 0xbd, 0xc5, 0xc8, 0xd6].includes(c)) continue;
      let p = at;
      const skip = () => { while (d[p] === 0x20) p++; };
      skip();
      if (c === 0xd6 && d[p] === 0x28) return true;
      if (c === 0xbd && (d[p] === 0xef || d[p] === 0xc7)) return true;
      if (c === 0xc8 && d[p] === 0x28) { p++; skip(); }
      const n = d[p] >= 0x11 && d[p] <= 0x1a ? d[p] - 0x11 : d[p] === 0x0f ? d[p + 1] : -1;
      if (c === 0xc5 ? n >= 4 && n <= 8 : c === 0xa0 ? n > 40 && n <= 80 : c === 0xc8 && n > 8) return true;
    }
    at++;
  }
  return false;
}
/** the same for a tape (as tapeForOurs() made it) or a disk */
const tapeWantsMsx2 = (d) => { const b = tapeBlocks(d); return b.some((x, i) => i > 0 && b[i - 1].length >= 16 && b[i - 1].subarray(0, 10).every((y) => y === 0xd3) && wantsMsx2(x)); };
const diskWantsMsx2 = (d) => Object.entries(diskFiles(d)).some(([n, b]) => /\.BAS$/.test(n) && b[0] === 0xff && (wantsMsx2(b, 1) || /MSX ?-?2/i.test(String.fromCharCode(...b.subarray(0, 4096))))); // or it says so in its texts

/**
 * Are the texts of a program (short form, at = its first byte) Japanese? Counts the runs of letters above 127 in strings, DATA and REM: kana use 86h-FDh, the
 * graphic signs and the Cyrillic letters of other machines lie only from C0h up, accents stand alone between letters below 128. -> [kana, others]
 */
function kana(d, at = 0) {
  let yes = 0, no = 0, text = [], low = 0, high = 0;
  const end = () => { if (new Set(text).size > 2) { if (low) yes++; else no++; } text = []; low = high = 0; };
  const see = (c) => { if (c >= 0x86 && c < 0xfe && !(c >= 0xa0 && c < 0xa6)) { text.push(c); if (c < 0xc0) low++; else high++; } else if (c < 0xa0 || c >= 0xa6) end(); };
  while (at + 4 < d.length && (d[at] | d[at + 1])) {
    at += 4;
    for (let c, mode = 0; (c = d[at]); ) {             // mode: 1 = a string, 2 = to the end of the line, 3 = DATA
      if (mode) { if (c === 0x22) { mode = mode === 1 ? 0 : mode; end(); } else if (mode === 3 && c === 0x3a) { mode = 0; end(); } else see(c); at++; continue; }
      if (c === 0x22) mode = 1; else if (c === 0x8f) mode = 2; else if (c === 0x84) mode = 3;
      at += c === 0xff ? 2 : [0x0b, 0x0c, 0x0d, 0x0e, 0x1c].includes(c) ? 3 : c === 0x0f ? 2 : c === 0x1d ? 5 : c === 0x1f ? 9 : 1;
    }
    end(); at++;
  }
  return [yes, no];
}
const isKana = (all) => { const yes = all.reduce((n, x) => n + x[0], 0), no = all.reduce((n, x) => n + x[1], 0); return yes > 2 && yes > no; };
const tapeIsJapanese = (d) => { const b = tapeBlocks(d); return isKana(b.filter((x, i) => i > 0 && b[i - 1].length >= 16 && b[i - 1].subarray(0, 10).every((y) => y === 0xd3)).map((x) => kana(x))); };
const diskIsJapanese = (d) => isKana(Object.entries(diskFiles(d)).filter(([n, b]) => /\.BAS$/.test(n) && b[0] === 0xff).map(([, b]) => kana(b, 1)));
/** a BIOS with Japanese letters (font_jp.bin, from C-BIOS) and 60 pictures in a second; the picture chip of our MSX1 always makes 50 */
function japaneseBios(rom, font, msx2) {
  const d = rom.slice();
  d.set(font, d[4] | (d[5] << 8));
  d[0x2b] &= msx2 ? 0x70 : 0xf0;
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
1 0 2 4 6 "Machines/MSX/basic2.rom" ""
2 0 0 4 20 "Machines/MSX/basic1.rom" ""
2 0 4 2 23 "" ""
3 0 0 8 23 "" ""
`;
/** the same as an MSX2: another picture chip with 128 KB, a clock, the second ROM of the BIOS */
const OUR_MACHINE2 = OUR_MACHINE.replace('TMS9929A', 'V9938').replace('16kB', '128kB').replace('Enable CMOS=0', 'Enable CMOS=1').replace('slot 3=0', 'slot 3=1').replace('type=MSX\n', 'type=MSX-S1985\n')
  .replace('0 0 0 0 84 "" ""', '0 0 0 0 84 "" ""\n0 0 0 0 32 "" ""').replace('MSX - C-BIOS/cbios_logo_msx1', 'MSX2 - C-BIOS/cbios_logo_msx2').replace('3 0 0 8 23 "" ""', '3 0 0 2 20 "Machines/MSX2 - C-BIOS/cbios_sub.rom" ""\n3 2 0 64 22 "" ""');
