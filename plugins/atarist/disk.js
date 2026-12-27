'use strict';
// Disk images of the Atari ST: what is on them, so that a game starts by itself.
/** .msa (packed tracks) and .dim -> the plain sectors like in a .st; null = cannot be read so (.stx: a disk with a protection) */
function stSectors(d) {
  if (d[0] === 0x0e && d[1] === 0x0f) {
    const w = (o) => d[o] << 8 | d[o + 1], track = w(2) * 512, count = (w(8) - w(6) + 1) * (w(4) + 1);
    if (!track || track > 512 * 40 || !(count > 0) || count > 200) return null;
    const out = new Uint8Array(track * count);
    for (let p = 10, t = 0; t < count; t++) {
      const n = w(p), end = p + 2 + n;
      let at = t * track;
      const stop = at + track;
      if (!n || end > d.length) return null;
      if (n === track) out.set(d.subarray(p + 2, end), at);
      else for (let i = p + 2; i < end && at < stop;) { if (d[i] === 0xe5 && i + 3 < end) { const len = w(i + 2); out.fill(d[i + 1], at, Math.min(stop, at + len)); at += len; i += 4; } else out[at++] = d[i++]; }
      p = end;
    }
    return out;
  }
  if (d[0] === 0x42 && d[1] === 0x42 && d.length % 512 === 32) return d.subarray(32);
  return d.length % 512 ? null : d;
}
/** the program that the desktop has to start, 'A:\GAME.PRG'; '' = the disk starts by itself, or it is not clear which one */
function stProgram(file) {
  const d = stSectors(file);
  if (!d || d.length < 7168) return '';
  let sum = 0;
  for (let i = 0; i < 512; i += 2) sum += d[i] << 8 | d[i + 1];
  if ((sum & 0xffff) === 0x1234) return '';                       // its boot sector is a program
  const g = (o) => d[o] | d[o + 1] << 8, root = (g(14) + d[16] * g(22)) * 512, count = g(17), data = root + count * 32, cluster = d[13] * 512;
  if (g(11) !== 512 || !cluster || !count || count > 1024 || data > d.length) return '';
  const files = (from, n) => {
    const out = [];
    for (let i = 0; i < n && from + i * 32 + 32 <= d.length; i++) {
      const e = d.subarray(from + i * 32, from + i * 32 + 32);
      if (!e[0]) break;
      if (e[0] === 0xe5 || e[11] & 8) continue;
      const part = (a, b) => String.fromCharCode(...e.subarray(a, b)).trim().toUpperCase();
      out.push({ name: part(0, 8), ext: part(8, 11), folder: !!(e[11] & 16), first: e[26] | e[27] << 8 });
    }
    return out;
  };
  const all = files(root, count), auto = all.find((f) => f.folder && f.name === 'AUTO');
  if (auto && files(data + (auto.first - 2) * cluster, cluster / 32).some((f) => !f.folder && f.ext === 'PRG')) return '';
  const programs = all.filter((f) => !f.folder && /^(PRG|TOS|APP)$/.test(f.ext) && /^[\w!#$%&'()@^`{}~-]+$/.test(f.name));
  return programs.length === 1 ? `A:\\${programs[0].name}.${programs[0].ext}` : '';
}
if (typeof module === 'object') module.exports = { stSectors, stProgram };
