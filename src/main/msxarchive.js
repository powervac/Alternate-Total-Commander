'use strict';
// Games of the MSX in an archive (zip, lzh, 7z, rar): a cartridge, a cassette, a disk, or the files of a disk: programs in BASIC or for MSX-DOS with their data.
// The archive is unpacked into a temporary folder and looked at by its contents; files of a disk become a disk (.dsk).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MAX_FILES = 1000, MAX_BYTES = 48e6;
const CAS = Buffer.from('1fa6debacc137d74', 'hex');
const ext = (n) => path.extname(n).slice(1).toLowerCase();
/** can there be a game of the MSX in it? By the names alone, so that other archives open without a delay. files = [{ name, size, dir }] */
function maybeMsx(files) {
  const f = files.filter((x) => !x.dir);
  if (!f.length || f.length > MAX_FILES || f.reduce((n, x) => n + Math.max(0, x.size), 0) > MAX_BYTES) return false;
  return f.some((x) => /\.(rom|mx1|mx2|cas|dsk|bas)$|(^|\/)msxdos2?\.sys$/i.test(x.name));
}

/** a disk of the MSX: 512 bytes a sector, the numbers of its FAT in the first one (the disks of an Apple II and an Amstrad have the same extension) */
function isDisk(b, size) {
  if (size < 163840 || size % 512 || b.length < 32) return false;
  return [0xeb, 0xe9].includes(b[0]) && b.readUInt16LE(11) === 512 && b[16] > 0 && b[16] < 3 && b[13] > 0 && b.readUInt16LE(17) > 0;
}
async function head(file, n = 512) {
  const h = await fsp.open(file, 'r');
  try { const { buffer, bytesRead } = await h.read(Buffer.alloc(n), 0, n, 0); return buffer.subarray(0, bytesRead); } finally { await h.close(); }
}

/** a folder with everything that was unpacked -> [{ label, file } | { label, files: [paths] }], the second ones are to become a disk */
async function games(dir, title, { isMsxRom, isMsxBasic }) {
  const out = [];
  const look = async (at, name) => {
    const list = (await fsp.readdir(at, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const files = list.filter((x) => x.isFile() && !x.name.startsWith('._')).map((x) => path.join(at, x.name));
    let single = 0, basic = false, dos = false;
    for (const f of files) {
      const x = ext(f);
      let ok = false;
      if (x === 'rom' || x === 'mx1' || x === 'mx2') ok = await isMsxRom(f);
      else if (x === 'cas') ok = (await head(f, 8)).equals(CAS);
      else if (x === 'dsk') ok = isDisk(await head(f), (await fsp.stat(f)).size);
      else if (x === 'bas') {
        // plain text with line numbers can belong to any computer, unless the MSX starts it by itself
        if (/^autoexec\.bas$/i.test(path.basename(f)) ? await isMsxBasic(f) : (await head(f, 1))[0] === 0xff && await isMsxBasic(f)) basic = true;
      } else if (/^msxdos2?\.sys$/i.test(path.basename(f))) dos = true;
      if (ok) { out.push({ label: path.basename(f), file: f }); single++; }
    }
    if (!single && (basic || (dos && files.some((f) => ext(f) === 'com')))) out.push({ label: name, files });
    for (const d of list) if (d.isDirectory() && d.name !== '__MACOSX') await look(path.join(at, d.name), d.name);
  };
  await look(dir, title);
  return out;
}

/** a name as MSX-DOS has it: 8 + 3 letters */
function dosName(name, used) {
  const p = name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9_$#&!%'(){}@^~.-]/g, '_');
  const i = p.lastIndexOf('.'), x = i > 0 ? p.slice(i + 1, i + 4) : '';
  const n = (i > 0 ? p.slice(0, i) : p).replace(/\./g, '_') || '_';
  let s = n.slice(0, 8);
  for (let k = 1; used.has(s + '.' + x); k++) s = n.slice(0, 7 - String(k).length) + '~' + k;
  used.add(s + '.' + x);
  return s.padEnd(8) + x.padEnd(3);
}
/** a disk with these files: [{ name, data }] -> Buffer. 720 KB as usual, a larger one with the same layout when they need it; null = too much for a FAT with 12 bits */
function makeDisk(files) {
  const need = (cluster) => files.reduce((n, f) => n + Math.ceil(f.data.length / cluster), 0);
  let per = 2, entries = 112, fat = 3, sectors = 1440, media = 0xf9;
  if (need(1024) > 713 || files.length > 112) {
    media = 0xf8; entries = 240;
    if (files.length > entries) return null;
    while (need(per * 512) + 64 > 4084) if ((per *= 2) > 16) return null;
    const clusters = need(per * 512) + 64; // some room for what a program saves
    fat = Math.ceil(((clusters + 2) * 1.5) / 512);
    sectors = 1 + 2 * fat + entries / 16 + clusters * per;
  }
  const d = Buffer.alloc(sectors * 512), root = (1 + 2 * fat) * 512, data = root + entries * 32;
  d.set([0xeb, 0xfe, 0x90]); d.write('ALTCOM  ', 3, 'latin1');
  d.writeUInt16LE(512, 11); d[13] = per; d.writeUInt16LE(1, 14); d[16] = 2; d.writeUInt16LE(entries, 17); d.writeUInt16LE(sectors, 19); d[21] = media;
  d.writeUInt16LE(fat, 22); d.writeUInt16LE(9, 24); d.writeUInt16LE(2, 26);
  d[30] = 0xc9; // no program that starts the disk itself
  const set = (n, v) => { for (const s of [512, 512 + fat * 512]) { const p = s + n + (n >> 1); d.writeUInt16LE(n & 1 ? (d.readUInt16LE(p) & 15) | (v << 4) : (d.readUInt16LE(p) & 0xf000) | v, p); } };
  set(0, 0xf00 | media); set(1, 0xfff);
  const used = new Set();
  let c = 2, e = root;
  for (const f of files) {
    const many = Math.ceil(f.data.length / (per * 512));
    d.write(dosName(f.name, used), e, 'latin1');
    d.writeUInt16LE(0x0821, e + 24); d.writeUInt16LE(many ? c : 0, e + 26); d.writeUInt32LE(f.data.length, e + 28);
    f.data.copy(d, data + (c - 2) * per * 512);
    for (let i = 0; i < many; i++, c++) set(c, i === many - 1 ? 0xfff : c + 1);
    e += 32;
  }
  return d;
}

/** -> { list: [{ label, file }] }, null = no game of the MSX. The caller deletes the folder tmp when it is not needed any more */
async function find(archive, tmp, { sevenzip, isMsxRom, isMsxBasic }) {
  if (!maybeMsx(await sevenzip.list(archive))) return null;
  const src = path.join(tmp, 'files');
  await sevenzip.unpackAll(archive, src, { overwrite: 'skip' });
  const list = [];
  for (const g of await games(src, path.basename(archive).replace(/\.[^.]*$/, ''), { isMsxRom, isMsxBasic })) {
    if (g.file) { list.push(g); continue; }
    const disk = makeDisk(await Promise.all(g.files.map(async (f) => ({ name: path.basename(f), data: await fsp.readFile(f) }))));
    if (!disk) continue;
    const dir = path.join(tmp, 'disk' + list.length), file = path.join(dir, g.label.replace(/[<>:"/\\|?*]/g, '_') + '.dsk');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file, disk);
    list.push({ label: g.label, file });
  }
  return list.length ? { list } : null;
}

module.exports = { find, maybeMsx, isDisk, makeDisk, games };
