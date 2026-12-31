'use strict';
/**
 * An archive on a server (FTP, WebDAV, NAS, SSH, clouds) opened without fetching all of it. A file with holes is made on this computer, as
 * long as the archive; only the parts that are needed are written into it: first the list of the files, later the files that are taken out.
 * Everything else in the program (yauzl, 7za, unrar) reads that file as if it was the whole archive.
 * What has no list (tar.gz, tar.bz2, tar.xz, lzh) or answers without ranges is fetched whole.
 */
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

const BLOCK = 64 * 1024; // the smallest piece that is asked: a new request costs more than that
const JOIN = 512 * 1024; // two pieces with less than this between them are fetched together
const WRAPPED = /\.(tgz|tbz2?|txz|tar\.(gz|bz2|xz|lzma))$/i;

/** NTFS fills the space before the first written byte with zeros unless the file is marked: that would write gigabytes */
async function makeHoles(file, size) {
  await fsp.writeFile(file, '');
  if (process.platform === 'win32') {
    await new Promise((res, rej) => {
      const p = spawn('fsutil', ['sparse', 'setflag', file], { windowsHide: true, stdio: 'ignore' });
      p.on('error', rej);
      p.on('close', (c) => (c === 0 ? res() : rej(new Error('no files with holes here'))));
    });
  }
  await fsp.truncate(file, size);
}

class RemoteArc {
  /** open(range) -> a readable of the archive with statusCode; file = the copy with holes; deps: { zipEntries(file), names(file), blocks(file) } */
  constructor({ open, size, file, deps }) {
    Object.assign(this, { open, size, file, deps, have: [], queue: Promise.resolve(), items: null, listed: null, fetched: 0 });
  }

  // ------------------------------------------------------------ parts of the file
  /** the pieces of [a, b) that are not here yet, whole blocks */
  missing(ranges) {
    const want = [];
    for (const [x, y] of ranges) {
      const a = Math.max(0, Math.floor(x / BLOCK) * BLOCK), b = Math.min(this.size, Math.ceil(y / BLOCK) * BLOCK);
      let at = a;
      for (const [p, q] of this.have) {
        if (q <= at) continue;
        if (p >= b) break;
        if (p > at) want.push([at, p]);
        at = Math.max(at, q);
      }
      if (at < b) want.push([at, b]);
    }
    want.sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [a, b] of want) {
      const last = out[out.length - 1];
      if (last && a - last[1] < JOIN) last[1] = Math.max(last[1], b); else out.push([a, b]);
    }
    return out;
  }
  bytes(ranges) { return this.missing(ranges).reduce((s, [a, b]) => s + b - a, 0); }
  get complete() { return this.size === 0 || (this.have.length === 1 && this.have[0][0] === 0 && this.have[0][1] >= this.size); }

  _got(a, b) {
    this.have.push([a, b]);
    this.have.sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const [x, y] of this.have) { const last = out[out.length - 1]; if (last && x <= last[1]) last[1] = Math.max(last[1], y); else out.push([x, y]); }
    this.have = out;
  }

  /** one after the other: two views of the same archive must not fetch the same part twice. quiet: the walk through the headers does not count as progress */
  ensure(ranges, ctx, quiet) {
    const run = async () => {
      const parts = this.missing(ranges);
      if (ctx && !quiet) ctx.total += parts.reduce((s, [a, b]) => s + b - a, 0);
      for (const [a, b] of parts) {
        for (let turn = 1; this.missing([[a, b]]).length; turn++) {
          if (ctx && ctx.cancel) throw new Error('cancelled');
          if (this.noRanges) this.have = []; // from the beginning, or not at all
          const [[from, to]] = this.noRanges ? [[0, this.size]] : this.missing([[a, b]]);
          try { await this._fetch(from, to, ctx, quiet); } catch (e) { if (turn >= 3 || (ctx && ctx.cancel) || e.last) throw e; }
        }
      }
    };
    const p = this.queue.then(run);
    this.queue = p.catch(() => {});
    return p;
  }

  async _fetch(a, b, ctx, quiet) {
    const s = await this.open(`bytes=${a}-${b - 1}`);
    let at = a;
    if (ctx) ctx.abort = () => s.destroy();
    let fd;
    try {
      if (s.statusCode === 416) throw Object.assign(new Error('The archive on the server has changed. Read the folder again.'), { last: true });
      if (s.statusCode === 200 && !(a === 0 && b === this.size)) {
        if (a !== 0) { this.noRanges = true; throw Object.assign(new Error('no ranges'), { last: true, whole: true }); } // the server sends the file from its beginning, whatever is asked
      }
      fd = await fsp.open(this.file, 'r+');
      for await (const chunk of s) {
        const part = chunk.length > b - at ? chunk.subarray(0, b - at) : chunk;
        await fd.write(part, 0, part.length, at);
        at += part.length;
        this.fetched += part.length;
        if (ctx && !quiet) { ctx.done += part.length; ctx.tick(); }
        if (at >= b || (ctx && ctx.cancel)) break;
      }
      if (at < b) throw new Error(ctx && ctx.cancel ? 'cancelled' : 'The connection was interrupted.');
    } finally {
      if (at > a) this._got(a, at); // what came before the interruption is kept
      if (fd) await fd.close();
      s.destroy();
      if (ctx) ctx.abort = null;
    }
  }

  all(ctx) { return this.ensure([[0, this.size]], ctx); }

  async read(pos, len, ctx) {
    const end = Math.min(this.size, pos + len);
    if (end <= pos) return Buffer.alloc(0);
    await this.ensure([[pos, end]], ctx, true);
    const fd = await fsp.open(this.file, 'r');
    try { const b = Buffer.alloc(end - pos); await fd.read(b, 0, b.length, pos); return b; } finally { await fd.close(); }
  }

  /** fn works with parts; when the server cannot send parts, or the archive is built in a way that is not understood, all of it is fetched */
  async _parts(fn, ctx) {
    if (this.complete) return;
    if (!this.whole) {
      try { if ((await fn()) !== false) return; } catch (e) { if (!e.whole) throw e; }
    }
    this.whole = true;
    await this.all(ctx);
  }

  // ------------------------------------------------------------ the list
  /** fetches what the list of the files needs */
  list(ctx) {
    if (!this.listed) this.listed = this._list(ctx).catch((e) => { this.listed = null; throw e; });
    return this.listed;
  }
  _list(ctx) {
    const f = this.file;
    return this._parts(async () => {
      if (this.size <= 1024 * 1024 || WRAPPED.test(f)) return false;
      await this.ensure([[0, BLOCK]], ctx, true);
      if (/\.zip$/i.test(f)) return this._zipList(ctx);
      if (/\.7z$/i.test(f)) return this._sevenList(ctx);
      if (/\.rar$/i.test(f)) return this._rarList(ctx);
      if (/\.tar$/i.test(f)) return this._tarList(ctx);
      if (/\.cab$/i.test(f)) return this._cabList(ctx);
      if (/\.(gz|bz2|xz)$/i.test(f)) { await this.ensure([[this.size - BLOCK, this.size]], ctx, true); return true; } // one file: its name is at the beginning, its size at the end
      return false;
    }, ctx);
  }

  async _zipList(ctx) {
    const from = Math.max(0, this.size - 65536 - 98), tail = await this.read(from, this.size - from, ctx);
    const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (at < 0 || at + 22 > tail.length) return true; // no zip: the reader says so
    let dir = tail.readUInt32LE(at + 16);
    if (dir === 0xffffffff || tail.readUInt16LE(at + 10) === 0xffff || tail.readUInt32LE(at + 12) === 0xffffffff) {
      const loc = at >= 20 ? tail.subarray(at - 20, at) : null;
      if (loc && loc.readUInt32LE(0) === 0x07064b50) {
        const pos = Number(loc.readBigUInt64LE(8)), rec = await this.read(pos, 56, ctx);
        if (rec.length < 56 || rec.readUInt32LE(0) !== 0x06064b50) return false;
        dir = Number(rec.readBigUInt64LE(48));
      }
    }
    if (dir > this.size) return false;
    await this.ensure([[dir, this.size]], ctx, true);
    return true;
  }

  async _sevenList(ctx) {
    const h = await this.read(0, 32, ctx);
    if (h.readUInt32BE(0) !== 0x377abcaf) return true;
    const pos = 32 + Number(h.readBigUInt64LE(12)), len = Number(h.readBigUInt64LE(20));
    if (pos + len > this.size) return true; // cut off: 7za says so
    const end = await this.read(pos, len, ctx);
    if (end[0] === 0x17 && end[1] === 6) { // the list itself is packed: it lies before its description
      const packed = 32 + sevenNumber(end, 2);
      if (packed > pos) return false;
      await this.ensure([[packed, pos]], ctx, true);
    }
    return true;
  }

  async _cabList(ctx) {
    const h = await this.read(0, BLOCK, ctx);
    if (h.toString('latin1', 0, 4) !== 'MSCF') return true;
    const flags = h.readUInt16LE(30);
    if (flags & 3) return false; // one of several volumes
    const at = 36 + (flags & 4 ? 4 + h.readUInt16LE(36) : 0);
    if (at + 4 > h.length) return false;
    await this.ensure([[0, Math.min(this.size, h.readUInt32LE(at))]], ctx, true);
    return true;
  }

  /** a tar has no list: from header to header, the contents are jumped over */
  async _tarList(ctx) {
    const items = [];
    let pos = 0, from = 0, long = '', pax = {};
    while (pos + 512 <= this.size) {
      const h = await this.read(pos, 512, ctx);
      if (h.every((x) => x === 0)) { await this.ensure([[pos, Math.min(this.size, pos + 1024)]], ctx, true); break; }
      let sum = 256;
      for (let i = 0; i < 512; i++) if (i < 148 || i > 155) sum += h[i];
      if (sum !== parseInt(text(h, 148, 8).trim(), 8)) return false;
      const type = String.fromCharCode(h[156]);
      if (type === 'S' || type === 'M') return false;
      let size = h[124] & 0x80 ? Number(h.readBigUInt64BE(128)) : parseInt(text(h, 124, 12).trim(), 8) || 0;
      const meta = 'LKxgX'.includes(type);
      if (!meta && pax.size) size = +pax.size;
      if (/[1-6]/.test(type)) size = 0;
      const next = pos + 512 + Math.ceil(size / 512) * 512;
      if (meta) {
        const data = await this.read(pos + 512, size, ctx);
        if (type === 'L') long = text(data, 0, data.length);
        else if (type !== 'K' && type !== 'g') pax = paxFields(data);
      } else {
        const ustar = h.toString('latin1', 257, 263) === 'ustar\0', prefix = ustar ? text(h, 345, 155) : '';
        items.push({ name: pax.path || long || (prefix ? prefix + '/' : '') + text(h, 0, 100), from, to: Math.min(this.size, next) });
        from = next; long = ''; pax = {};
      }
      pos = next;
    }
    this.items = items;
    return true;
  }

  /** from block to block; the names are taken from the list of unrar, which has the same order */
  async _rarList(ctx) {
    const sig = await this.read(0, 8, ctx), items = [];
    if (sig.toString('latin1', 0, 6) !== 'Rar!\x1a\x07') return true;
    const five = sig[6] === 1;
    let pos = five ? 8 : 7;
    while (pos + 7 <= this.size) {
      const h = await this.read(pos, 4096, ctx);
      let end, data, type, name = '';
      if (five) {
        const r = { b: h, i: 4 }, size = vint(r), start = r.i;
        if (!size) return false;
        type = vint(r);
        const flags = vint(r);
        if (flags & 1) vint(r);
        data = flags & 2 ? vint(r) : 0;
        end = pos + start + size;
        if (type === 4) return false; // the names are encrypted
        if (type === 1) this.solid = !!(vint(r) & 4);
        if (type === 3) { const ff = vint(r); vint(r); vint(r); if (ff & 2) r.i += 4; if (ff & 4) r.i += 4; vint(r); vint(r); const n = vint(r); name = h.toString('latin1', r.i, r.i + n); }
        if (type === 5) { await this.ensure([[pos, end]], ctx, true); break; }
        type = type === 2 ? 'file' : type === 3 ? 'extra' : '';
      } else {
        const t = h[2], flags = h.readUInt16LE(3), size = h.readUInt16LE(5);
        if (size < 7) return false;
        end = pos + size;
        data = t === 0x74 || t === 0x7a || flags & 0x8000 ? h.readUInt32LE(7) : 0;
        if ((t === 0x74 || t === 0x7a) && flags & 0x100) data += h.readUInt32LE(32) * 2 ** 32;
        if (t === 0x73) { if (flags & 0x80) return false; this.solid = !!(flags & 8); }
        if (t === 0x74 && flags & 0x10) this.solid = true;
        if (t === 0x7b) break;
        if (t === 0x7a) name = h.toString('latin1', 32, 32 + h.readUInt16LE(26));
        type = t === 0x74 ? 'file' : t === 0x7a ? 'extra' : '';
      }
      const next = end + data;
      if (!(next > pos)) return false;
      await this.ensure([[pos, type === 'extra' && name !== 'RR' ? next : end]], ctx, true); // (a comment, the list for quick opening; not the recovery record)
      if (type === 'file') items.push({ from: pos, to: Math.min(this.size, next) });
      pos = next;
    }
    this.items = items;
    return true;
  }

  // ------------------------------------------------------------ the files
  /** the parts of the archive with these files and everything inside these folders; null = all of it */
  async _rangesOf(paths) {
    const f = this.file, want = paths.map((p) => clean(p));
    const mine = (name) => { const n = clean(name); return want.some((w) => n === w || n.startsWith(w + '/')); };
    if (/\.zip$/i.test(f)) {
      const out = [];
      for (const en of (await this.deps.zipEntries(f)).filter((x) => mine(x.fileName))) {
        const at = en.relativeOffsetOfLocalHeader;
        out.push([at, at + 30 + en.fileNameLength + en.extraFieldLength + en.compressedSize + 512, at, en.compressedSize]);
      }
      return out;
    }
    if (/\.7z$/i.test(f)) {
      const { files, blocks } = await this.deps.blocks(f), at = new Map();
      let pos = 32;
      for (const n of [...blocks.keys()].sort((a, b) => a - b)) { at.set(n, [pos, pos + blocks.get(n)]); pos += blocks.get(n); }
      return files.filter((x) => x.block !== null && mine(x.name)).map((x) => at.get(x.block));
    }
    if (!this.items) return null;
    if (/\.rar$/i.test(f)) {
      const names = await this.deps.names(f);
      if (names.length !== this.items.length) return null;
      const hit = this.items.filter((_x, i) => mine(names[i]));
      return this.solid && hit.length ? [[0, hit[hit.length - 1].to]] : hit.map((x) => [x.from, x.to]); // solid: every file needs the ones before it
    }
    const hit = this.items.filter((x) => mine(x.name));
    return hit.length ? hit.map((x) => [x.from, x.to]) : null;
  }

  /** how much has to be fetched to take these files out */
  async cost(paths) {
    if (this.complete) return 0;
    const r = this.whole ? null : await this._rangesOf(paths);
    return this.bytes(r || [[0, this.size]]);
  }

  async files(paths, ctx) {
    await this.list(ctx);
    return this._parts(async () => {
      const r = await this._rangesOf(paths);
      if (!r) return false;
      await this.ensure(r, ctx);
      if (/\.zip$/i.test(this.file)) { // the header before the data can be longer than the list says
        const more = [];
        for (const [, , at, size] of r) { const h = await this.read(at, 30, ctx); more.push([at, at + 30 + h.readUInt16LE(26) + h.readUInt16LE(28) + size]); }
        await this.ensure(more, ctx);
      }
      return true;
    }, ctx);
  }
}

const clean = (s) => String(s).replace(/\\/g, '/').replace(/^(\.\/+)+/, '').replace(/\/+$/, '');
const text = (b, a, n) => { const s = b.subarray(a, a + n), z = s.indexOf(0); return s.toString('utf8', 0, z < 0 ? s.length : z); };
function paxFields(b) {
  const out = {};
  for (let i = 0; i < b.length;) {
    const sp = b.indexOf(32, i), n = sp < 0 ? 0 : parseInt(b.toString('latin1', i, sp), 10);
    if (!n) break;
    const line = b.toString('utf8', sp + 1, i + n - 1), eq = line.indexOf('=');
    out[line.slice(0, eq)] = line.slice(eq + 1);
    i += n;
  }
  return out;
}
/** a number of RAR 5: 7 bits in a byte, the lowest first */
function vint(r) {
  let v = 0, m = 1;
  for (let n = 0; n < 10; n++) { const x = r.b[r.i++]; if (x === undefined) return v; v += (x & 0x7f) * m; if (!(x & 0x80)) break; m *= 128; }
  return v;
}
/** a number of 7z: the ones at the top of the first byte tell how many bytes follow */
function sevenNumber(b, i) {
  const first = b[i++];
  let v = 0, mask = 0x80;
  for (let n = 0; n < 8; n++) {
    if (!(first & mask)) return v + (first & (mask - 1)) * 2 ** (8 * n);
    v += b[i++] * 2 ** (8 * n);
    mask >>= 1;
  }
  return v;
}

module.exports = { RemoteArc, makeHoles };
