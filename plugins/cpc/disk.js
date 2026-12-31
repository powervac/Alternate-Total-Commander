'use strict';
// Files of the Amstrad CPC. Many games are not kept as a picture of a disk but as the files of one, in a .zip: cpcDisk() makes a disk of them in the memory.

/** the files of a .zip -> [{ name, data }] */
async function cpcUnzip(d) {
  const v = new DataView(d.buffer, d.byteOffset, d.length), out = [];
  let end = d.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('the archive is damaged');
  for (let p = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0; n--) {
    if (p + 46 > d.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('the archive is damaged');
    const len = v.getUint16(p + 28, true), name = new TextDecoder().decode(d.subarray(p + 46, p + 46 + len)).split('/').pop(), size = v.getUint32(p + 24, true);
    if (name && size <= 4e6) {
      const how = v.getUint16(p + 10, true), at = v.getUint32(p + 42, true);
      if (v.getUint16(p + 8, true) & 1) throw new Error('the archive has a password');
      if (how !== 0 && how !== 8) throw new Error('the archive cannot be read');
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = d.slice(from, from + v.getUint32(p + 20, true));
      out.push({ name, data: how ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw });
    }
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

/** a file of the CPC with its header? 128 bytes, the sum of the first 67 stands behind them */
function cpcHeader(d) {
  if (d.length < 129) return false;
  let sum = 0;
  for (let i = 0; i < 67; i++) sum += d[i];
  return sum > 0 && sum === (d[67] | d[68] << 8);
}

const CPC_BLOCK = 1024, CPC_DISK = 180 * 1024; // the usual format: 40 tracks of 9 sectors with 512 bytes, one side
/** [{ name, data }] -> [disk, ...]: as many as the files need (178 KB each) */
function cpcDisks(files) {
  const disks = [];
  let now = null;
  for (const f of files) {
    const [, base, ext] = /^(.*?)(?:\.([^.]*))?$/.exec(f.name.toUpperCase().replace(/[^\x21-\x7e]/g, '')), blocks = Math.ceil(f.data.length / CPC_BLOCK), entries = Math.max(1, Math.ceil(blocks / 16));
    if (blocks > 178) throw new Error(f.name + ' does not fit on a disk');
    if (!now || now.block + blocks > 180 || now.entry + entries > 64) disks.push(now = { data: new Uint8Array(CPC_DISK).fill(0xe5), block: 2, entry: 0 });
    now.data.set(f.data, now.block * CPC_BLOCK);
    const name = [...(base.slice(0, 8).padEnd(8) + (ext || '').slice(0, 3).padEnd(3))].map((c) => c.charCodeAt(0));
    for (let e = 0; e < entries; e++) {
      const at = now.entry++ * 32, part = Math.min(16, blocks - e * 16), records = Math.ceil((f.data.length - e * 16384) / 128);
      now.data.fill(0, at, at + 32);
      now.data.set(name, at + 1);
      now.data[at + 12] = e;
      now.data[at + 15] = Math.min(128, records);
      for (let i = 0; i < part; i++) now.data[at + 16 + i] = now.block++;
    }
  }
  return disks.map((d) => cpcImage(d.data));
}
/** 180 KB of a disk -> a .dsk file */
function cpcImage(data) {
  const TRACK = 256 + 9 * 512, out = new Uint8Array(256 + 40 * TRACK), text = (s, at) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text('MV - CPCEMU Disk-File\r\nDisk-Info\r\n', 0);
  text('Commander', 34);
  out[48] = 40; out[49] = 1; out[50] = TRACK & 255; out[51] = TRACK >> 8;
  for (let t = 0; t < 40; t++) {
    const at = 256 + t * TRACK;
    text('Track-Info\r\n', at);
    out.set([t, 0, 0, 0, 2, 9, 0x4e, 0xe5], at + 16);
    [1, 6, 2, 7, 3, 8, 4, 9, 5].forEach((s, i) => { // the order of the sectors on a real disk
      out.set([t, 0, 0xc0 + s, 2], at + 24 + i * 8);
      out.set(data.subarray((t * 9 + s - 1) * 512, (t * 9 + s) * 512), at + 256 + i * 512);
    });
  }
  return out;
}

const cpcExt = (n) => (/\.([a-z0-9]+)$/i.exec(n) || ['', ''])[1].toLowerCase();
/** what is in an archive -> { game: { name, data }, near: [the other disks or cassettes] }, null = nothing for this computer */
function cpcChoose(files, name) {
  const sorted = files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const starts = (d, s) => s.length <= d.length && [...s].every((c, i) => d[i] === c.charCodeAt(0));
  const right = { dsk: (d) => starts(d, 'MV - CPC') || starts(d, 'EXTENDED'), cdt: (d) => starts(d, 'ZXTape!'), sna: (d) => starts(d, 'MV - SNA'), cpr: (d) => starts(d, 'RIFF') };
  for (const ext of ['dsk', 'cdt', 'sna', 'cpr']) {
    const all = sorted.filter((f) => cpcExt(f.name) === ext && right[ext](f.data));
    if (all.length) return { game: all[0], near: all.slice(1) };
  }
  if (!sorted.some((f) => cpcHeader(f.data))) return null;
  // the texts of the people who packed it are not files of the game
  const own = sorted.filter((f) => cpcHeader(f.data) || !/\.(diz|nfo|txt|htm|html|url|jpg|png|gif|pdf|me)$/i.test(f.name));
  const start = own.findIndex((f) => cpcHeader(f.data) && /^(disc|disk)?(\.bas)?$/i.test(f.name.replace(/^[^.]*/, (x) => (/^dis[ck]$/i.test(x) ? x : ''))));
  if (start > 0) own.unshift(...own.splice(start, 1)); // the file that starts the game goes on the first disk
  const base = name.replace(/\.[^.]*$/, ''), disks = cpcDisks(own);
  return { game: { name: disks.length > 1 ? base + ' 1.dsk' : base + '.dsk', data: disks[0] }, near: disks.slice(1).map((data, i) => ({ name: `${base} ${i + 2}.dsk`, data })) };
}
if (typeof module !== 'undefined') module.exports = { cpcUnzip, cpcHeader, cpcDisks, cpcImage, cpcChoose };
