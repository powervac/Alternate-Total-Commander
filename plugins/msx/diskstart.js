'use strict';
// A disk without AUTOEXEC.BAS: a real MSX shows only "Ok" and waits for RUN"NAME". Here the program that starts the game is found by its contents, and
// the disk in the emulator gets a second name for it, AUTOEXEC.BAS (one more entry of the folder, the file itself stays one). What goes back to the user
// is without that entry.
const START_NAME = 'AUTOEXECBAS';
const nameAt = (d, e) => String.fromCharCode(...d.subarray(e, e + 11));

/**
 * -> { ready: the disk starts by itself, start: the program that surely starts it ('' = not sure), programs: all the names, the likely ones first }
 * Sure is: the only program; the one whose first line still says that it was AUTOEXEC.BAS; the one from which all the others are started.
 */
function diskStart(d) {
  const files = diskFiles(d), all = Object.keys(files), bas = all.filter((n) => n.endsWith('.BAS'));
  if (files['AUTOEXEC.BAS'] || files['MSXDOS.SYS'] || !bas.length) return { ready: !!(files['AUTOEXEC.BAS'] || files['MSXDOS.SYS']), start: '', programs: [] };
  const calls = {};
  for (const n of bas) {
    let text = '';
    for (const x of files[n]) text += String.fromCharCode(x);
    const names = [...text.toUpperCase().matchAll(/"(?:[A-H]:)?([^":.\0]{1,8})(?:\.BAS)?(?=["\0:\r\n,])/g)].map((m) => m[1].trim() + '.BAS');
    calls[n] = { was: /SAVE\s*"(?:[A-H]:)?AUTOEXEC/i.test(text.slice(0, 80)), to: new Set(names.filter((x) => x !== n && bas.includes(x))) };
  }
  const reach = (n, seen = new Set([n])) => { for (const x of calls[n].to) if (!seen.has(x)) { seen.add(x); reach(x, seen); } return seen; };
  const was = bas.filter((n) => calls[n].was), roots = bas.filter((n) => reach(n).size === bas.length && !bas.some((x) => calls[x].to.has(n)));
  const programs = bas.map((n, i) => [n, i]).sort((a, b) => reach(b[0]).size - reach(a[0]).size || a[1] - b[1]).map(([n]) => n);
  return { ready: false, start: bas.length === 1 ? bas[0] : was.length === 1 ? was[0] : roots.length === 1 ? roots[0] : '', programs };
}

/** the entries of the main folder: [first, behind the last] */
function rootOf(d) {
  const w = (p) => d[p] | (d[p + 1] << 8), from = ((w(14) || 1) + (d[16] || 2) * (w(22) || 3)) * 512;
  return [from, from + (w(17) || 112) * 32];
}
/** the disk with AUTOEXEC.BAS as a second name of the program; null = the folder is full */
function withStart(disk, name) {
  const [from, end] = rootOf(disk), [n, x = ''] = name.split('.'), d = disk.slice();
  let e = from, old = -1;
  for (; e < end && d[e]; e += 32) if (nameAt(d, e) === n.padEnd(8) + x.padEnd(3) && !(d[e + 11] & 0x18)) old = e;
  if (old < 0 || e >= end) return null;
  d.copyWithin(e, old, old + 32);
  for (let i = 0; i < 11; i++) d[e + i] = START_NAME.charCodeAt(i);
  return d;
}
/** the same disk without that name; an AUTOEXEC.BAS that a program has written itself stays */
function withoutStart(disk) {
  const [from, end] = rootOf(disk), w = (p) => disk[p] | (disk[p + 1] << 8);
  let mine = -1, last = -1;
  const owner = new Set();
  for (let e = from; e < end && disk[e]; e += 32) {
    last = e;
    if (disk[e] === 0xe5) continue;
    if (nameAt(disk, e) === START_NAME) mine = e; else if (w(e + 26)) owner.add(w(e + 26));
  }
  if (mine < 0 || !owner.has(w(mine + 26))) return disk;
  const d = disk.slice();
  if (mine === last) d.fill(0, mine, mine + 32); else d[mine] = 0xe5;
  return d;
}
