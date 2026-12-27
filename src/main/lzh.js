'use strict';
// LZH / LHA archives (Japan, the MSX, the Amiga): the list and the unpacking. The 7za of the 7zip-bin package cannot read them.
// Headers of level 0 to 3; methods -lh0- and -lz4- (stored), -lh4- to -lh7- (LZ77 with static Huffman codes in blocks), -lhd- (a folder).
// Not done: -lh1- (before 1990), -lzs-, -lz5-, -pm?- (CP/M). Every unpacked file is checked with its CRC-16.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MAX_FILE = 1 << 30;
const METHODS = { '-lh4-': [12, 14, 4], '-lh5-': [13, 14, 4], '-lh6-': [15, 16, 5], '-lh7-': [16, 17, 5] }; // bits of the window, codes for distances, bits of their number

const CRC = new Uint16Array(256).map((_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; return c; });
function crc16(d) { let c = 0; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >> 8); return c; }

const damaged = (what) => new Error('The archive is damaged: ' + what);

function text(b, system) {
  if (b.every((x) => x < 0x80)) return Buffer.from(b).toString('latin1');
  if (system !== 0x41) { // A = Amiga; the others are Japanese more often than not
    try { return new TextDecoder('shift_jis', { fatal: true }).decode(b); } catch { /* not Japanese */ }
  }
  return Buffer.from(b).toString('latin1');
}
/** a name that is safe on every system and never leaves the folder it is unpacked into */
function cleanName(s) {
  return s.replace(/\\/g, '/').split('/').map((x) => x.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '')).filter(Boolean).join('/');
}
const dosTime = (v) => (v ? new Date(1980 + (v >>> 25), ((v >>> 21) & 15) - 1, (v >>> 16) & 31, (v >>> 11) & 31, (v >>> 5) & 63, (v & 31) * 2).getTime() : 0);

/** one header at a place of the file -> the entry with next = where the following header is; null = the end */
async function header(fh, at, end) {
  const read = async (pos, n) => { const b = Buffer.alloc(n); const { bytesRead } = await fh.read(b, 0, n, pos); return b.subarray(0, bytesRead); };
  const h = await read(at, Math.min(4096, Math.max(0, end - at)));
  if (!h.length || h[0] === 0) { if (h.length < 21 || h[20] !== 2) return null; }
  if (h.length < 22) throw damaged('a header is cut off');
  const method = h.toString('latin1', 2, 7), level = h[20];
  if (!/^-l[hz][0-9a-z]-$|^-pm[0-9s]-$/.test(method)) throw damaged('no header where one should be');
  if (level > 3) throw damaged('an unknown header');
  let packed = h.readUInt32LE(7);
  const e = { method, size: h.readUInt32LE(11), mtime: level < 2 ? dosTime(h.readUInt32LE(15)) : h.readUInt32LE(15) * 1000 };
  let name = [], dir = [], system = 0, pos, next, wide = 2;
  if (level < 2) {
    const len = h[0] + 2, n = h[21];
    if (h.length < len || 22 + n + 2 > len) throw damaged('a header is cut off');
    let sum = 0;
    for (let i = 2; i < len; i++) sum = (sum + h[i]) & 255;
    if (sum !== h[1]) throw damaged('a header has a wrong check sum');
    name = [...h.subarray(22, 22 + n)];
    e.crc = h.readUInt16LE(22 + n);
    if (level === 1) { system = h[24 + n]; next = h.readUInt16LE(len - 2); } else { if (len > 24 + n) system = h[24 + n]; next = 0; }
    pos = at + len;
  } else if (level === 2) {
    e.crc = h.readUInt16LE(21); system = h[23]; next = h.readUInt16LE(24); pos = at + 26;
  } else {
    if (h.length < 32 || h.readUInt16LE(0) !== 4) throw damaged('an unknown header');
    e.crc = h.readUInt16LE(21); system = h[23]; next = h.readUInt32LE(28); pos = at + 32; wide = 4;
  }
  // more headers: kind, data, length of the next one
  for (let count = 0; next; count++) {
    if (next < 1 + wide || next > 65536 || count > 100 || pos + next > end) throw damaged('a header is cut off');
    const x = await read(pos, next), data = x.subarray(1, next - wide);
    if (x.length < next) throw damaged('a header is cut off');
    if (x[0] === 1) name = [...data];
    else if (x[0] === 2) dir = [...data];
    else if (x[0] === 0x54 && data.length >= 4) e.mtime = data.readUInt32LE(0) * 1000;
    pos += next;
    if (level === 1) packed -= next; // the size counts them
    next = wide === 2 ? x.readUInt16LE(next - 2) : x.readUInt32LE(next - 4);
  }
  if (level === 2) pos = Math.max(pos, at + h.readUInt16LE(0)); // one byte may fill it up
  if (level === 3) pos = Math.max(pos, at + h.readUInt32LE(24));
  if (packed < 0 || pos + packed > end) throw damaged('a file is cut off');
  // the parts of a path are divided by FFh, in old headers also by \ or /
  const parts = [];
  let part = [];
  for (const x of [...dir, 0xff, ...name, 0xff]) if (x === 0xff) { if (part.length) parts.push(text(Uint8Array.from(part), system)); part = []; } else if (x) part.push(x);
  e.name = cleanName(parts.join('/'));
  e.dir = method === '-lhd-';
  return { ...e, packed, at: pos, next: pos + packed };
}

async function entries(archive) {
  const fh = await fsp.open(archive, 'r');
  try {
    const end = (await fh.stat()).size, out = [];
    for (let at = 0; at < end && out.length < 200000;) {
      const e = await header(fh, at, end);
      if (!e) break;
      if (e.name) out.push(e);
      at = e.next;
    }
    if (!out.length) throw damaged('there is nothing in it');
    return out;
  } finally { await fh.close(); }
}

/** the table of a Huffman code from the lengths of its codes: 16 bits -> symbol and length */
function table(lengths, bits) {
  const t = new Uint32Array(1 << bits), long = new Map();
  let code = 0;
  for (let n = 1; n <= 16; n++) {
    for (let s = 0; s < lengths.length; s++) if (lengths[s] === n) {
      if (code >= 1 << n) throw damaged('a wrong code');
      if (n <= bits) t.fill((s << 5) | n, code << (bits - n), (code + 1) << (bits - n)); else long.set((n << 16) | code, s);
      code++;
    }
    code <<= 1;
  }
  return { t, bits, long, only: -1 };
}
function decode(src, size, [windowBits, NP, PBIT]) {
  const out = Buffer.alloc(size), window = 1 << windowBits;
  let at = 0, buf = 0, have = 0; // the next bits, 24 at most at a time
  const fill = () => { while (have <= 16) { buf = ((buf << 8) | (at < src.length ? src[at] : 0)) >>> 0; at++; have += 8; } };
  const peek = (n) => { fill(); return (buf >>> (have - n)) & ((1 << n) - 1); };
  const skip = (n) => { have -= n; buf = have ? buf & (2 ** have - 1) : 0; };
  const get = (n) => { if (!n) return 0; const v = peek(n); skip(n); return v; };
  const symbol = (c) => {
    if (c.only >= 0) return c.only;
    const x = c.t[peek(c.bits)];
    if (x) { skip(x & 31); return x >> 5; }
    for (let n = c.bits + 1; n <= 16; n++) { const s = c.long.get((n << 16) | peek(n)); if (s !== undefined) { skip(n); return s; } }
    throw damaged('a wrong code');
  };
  const only = (s) => ({ only: s });
  const lengthsOf = (count, bits, gap) => { // the short table of lengths
    const n = get(bits);
    if (!n) return only(get(bits));
    if (n > count) throw damaged('a wrong table');
    const l = new Uint8Array(count);
    for (let i = 0; i < n;) {
      let c = get(3);
      if (c === 7) while (get(1)) if (++c > 16) throw damaged('a wrong table');
      l[i++] = c;
      if (i === gap) { let z = get(2); while (z-- && i < count) l[i++] = 0; }
    }
    return table(l, 8);
  };
  let left = 0, chars = null, dist = null, pos = 0;
  while (pos < size) {
    if (!left) {
      if (at - (have >> 3) >= src.length) throw damaged('a file is cut off');
      left = get(16);
      if (!left) throw damaged('an empty block');
      const lens = lengthsOf(19, 5, 3), n = get(9);
      if (!n) chars = only(get(9)); else {
        if (n > 510) throw damaged('a wrong table');
        const l = new Uint8Array(510);
        for (let i = 0; i < n;) {
          const c = symbol(lens);
          if (c > 2) l[i++] = c - 2; else i += c === 0 ? 1 : c === 1 ? get(4) + 3 : get(9) + 20;
        }
        chars = table(l, 12);
      }
      dist = lengthsOf(NP, PBIT, -1);
    }
    left--;
    const c = symbol(chars);
    if (c < 256) { out[pos++] = c; continue; }
    const p = symbol(dist), back = (p > 1 ? (1 << (p - 1)) + get(p - 1) : p) + 1;
    if (back > window) throw damaged('a wrong distance');
    for (let n = Math.min(c - 253, size - pos); n > 0; n--, pos++) out[pos] = back > pos ? 0x20 : out[pos - back]; // before the start: spaces
  }
  return out;
}

async function unpack(fh, e) {
  if (e.size > MAX_FILE) throw new Error(e.name + ' is too large');
  const stored = e.method === '-lh0-' || e.method === '-lz4-';
  if (!stored && !METHODS[e.method]) throw new Error(`${e.name}: the method ${e.method} of this archive is not supported`);
  const src = Buffer.alloc(e.packed);
  await fh.read(src, 0, e.packed, e.at);
  const d = stored ? src.subarray(0, e.size) : e.size ? decode(src, e.size, METHODS[e.method]) : Buffer.alloc(0);
  if (d.length !== e.size || crc16(d) !== e.crc) throw damaged(e.name);
  return d;
}

/** [{ name: 'dir/file', size, mtime, dir }] */
async function list(archive) {
  return (await entries(archive)).map((e) => ({ name: e.name, size: e.dir ? -1 : e.size, mtime: Number.isFinite(e.mtime) ? e.mtime : 0, dir: e.dir }));
}

/** paths = files or folders of the archive, none = all. overwrite: 'all' | 'skip' */
async function extract(archive, paths, destDir, { overwrite = 'all', onPct, cancelled } = {}) {
  const want = paths && paths.length ? paths.map((x) => String(x).replace(/\\/g, '/').replace(/\/+$/, '')) : null;
  const all = (await entries(archive)).filter((e) => !want || want.some((w) => e.name === w || e.name.startsWith(w + '/')));
  const total = all.reduce((n, e) => n + e.size, 0) || 1;
  await fsp.mkdir(destDir, { recursive: true });
  const fh = await fsp.open(archive, 'r');
  try {
    let done = 0;
    for (const e of all) {
      if (cancelled && cancelled()) return;
      const to = path.join(destDir, ...e.name.split('/'));
      if (e.dir) { await fsp.mkdir(to, { recursive: true }); continue; }
      if (overwrite === 'skip' && fs.existsSync(to)) { done += e.size; continue; }
      const d = await unpack(fh, e);
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.writeFile(to, d);
      if (e.mtime > 0) await fsp.utimes(to, new Date(e.mtime), new Date(e.mtime)).catch(() => {});
      done += e.size;
      if (onPct) onPct(Math.floor((done / total) * 100));
      await new Promise((r) => setImmediate(r)); // the window stays alive
    }
  } finally { await fh.close(); }
}

const isLzh = (f) => /\.(lzh|lha)$/i.test(f);
module.exports = { isLzh, list, extract, crc16, cleanName };
