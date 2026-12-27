'use strict';
// The Atari ST (plugins/atarist): a disk that starts, is written to, goes into a state and comes back; the reader of disk images. All disks are made here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { stSectors, stProgram } = require('../plugins/atarist/disk.js');
const Hatari = require('../plugins/atarist/hatari.js');

/** an empty disk, 80 tracks, 2 sides, 9 sectors. files = names in the main folder, boot = code for the boot sector */
function disk({ files = [], auto = [], boot } = {}) {
  const d = Buffer.alloc(737280);
  d.writeUInt16BE(0x601c, 0);
  d.writeUInt16LE(512, 11); d[13] = 2; d.writeUInt16LE(1, 14); d[16] = 2; d.writeUInt16LE(112, 17); d.writeUInt16LE(1440, 19); d[21] = 0xf9; d.writeUInt16LE(3, 22); d.writeUInt16LE(9, 24); d.writeUInt16LE(2, 26);
  const entry = (at, name, attr, first) => { const [n, x = ''] = name.split('.'); d.write(n.padEnd(8) + x.padEnd(3), at, 'latin1'); d[at + 11] = attr; d.writeUInt16LE(first, at + 26); };
  const root = 7 * 512, data = root + 112 * 32;
  files.forEach((f, i) => entry(root + i * 32, f, 0, 5));
  if (auto.length) { entry(root + files.length * 32, 'AUTO', 16, 2); auto.forEach((f, i) => entry(data + i * 32, f, 0, 5)); }
  if (boot) {
    Buffer.from(boot, 'hex').copy(d, 0x1e);
    let sum = 0;
    for (let i = 0; i < 510; i += 2) sum += d.readUInt16BE(i);
    d.writeUInt16BE((0x1234 - sum) & 0xffff, 510);
  }
  return d;
}
/** as .msa: runs are packed */
function msa(d) {
  const out = [Buffer.from('0e0f000900010000004f', 'hex')];
  for (let t = 0; t < 160; t++) {
    const s = d.subarray(t * 4608, (t + 1) * 4608), p = [];
    for (let i = 0; i < s.length;) { let n = 1; while (i + n < s.length && s[i + n] === s[i]) n++; if (n > 3 || s[i] === 0xe5) p.push(0xe5, s[i], n >> 8, n & 255); else for (let k = 0; k < n; k++) p.push(s[i]); i += n; }
    const b = Buffer.from(p.length < 4608 ? p : s), n = Buffer.alloc(2);
    n.writeUInt16BE(b.length);
    out.push(n, b);
  }
  return Buffer.concat(out);
}
// Floprw: the boot sector is written to track 5, side 0, sector 3; then a loop
const WRITE = '3f3c00013f3c00003f3c00053f3c00033f3c000042a7487affca3f3c00094e4e4fef001460fe';
const THERE = (5 * 2 * 9 + 2) * 512;

async function computer(d, name) {
  const m = await Hatari({ print() {}, printErr() {} });
  m.FS.mkdir('/system'); m.FS.mkdir('/save');
  for (const [k, v] of Object.entries({ tos: '<etos1024k>', emutos_region: 3, emutos_framerate: 1, res2x: 0, statusbar: 0, show_welcome: 0, boot_alert: 0, save_floppy: 0, savestate_floppy_modify: 0 })) m.ccall('st_option', null, ['string', 'string'], ['hatarib_' + k, String(v)]);
  m._st_start(0);
  const p = d ? m._malloc(d.length) : 0;
  if (d) m.HEAPU8.set(d, p);
  assert.ok(m.ccall('st_load', 'number', ['string', 'number', 'number'], [name || null, p, d ? d.length : 0]));
  return m;
}
const run = (m, n) => { for (let i = 0; i < n; i++) m._st_run(); };
const picture = (m) => { const w = m._st_width(), h = m._st_height(), p = m._st_pitch(), at = m._st_video(); return Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.from(m.HEAPU8.slice(at + y * p, at + y * p + w * 4)))); };
const save = (m) => { const n = m._st_state_size(), p = m._malloc(n); assert.ok(m._st_save(p, n)); const s = m.HEAPU8.slice(p, p + n); m._free(p); return s; };
const load = (m, s) => { const p = m._malloc(s.length); m.HEAPU8.set(s, p); const ok = m._st_restore(p, s.length); m._free(p); return ok; };
const inDrive = (m) => Buffer.from(m.HEAPU8.slice(m._st_disk(), m._st_disk() + m._st_disk_size()));

test('Atari ST: the program of a disk is found', () => {
  assert.strictEqual(stProgram(disk({ files: ['GAME.PRG', 'READ.ME'] })), 'A:\\GAME.PRG');
  assert.strictEqual(stProgram(msa(disk({ files: ['GAME.TOS'] }))), 'A:\\GAME.TOS');
  assert.strictEqual(stProgram(disk({ files: ['A.PRG', 'B.PRG'] })), '', 'two programs');
  assert.strictEqual(stProgram(disk({ files: ['A.PRG'], auto: ['B.PRG'] })), '', 'the folder AUTO');
  assert.strictEqual(stProgram(disk({ files: ['A.PRG'], boot: '60fe' })), '', 'a boot sector');
  assert.strictEqual(stProgram(new Uint8Array(737280)), '');
  assert.strictEqual(stProgram(new Uint8Array(100)), '');
});
test('Atari ST: .msa and .dim are read', () => {
  const d = disk({ files: ['GAME.PRG'], boot: WRITE }), dim = Buffer.concat([Buffer.alloc(32), d]);
  dim[0] = dim[1] = 0x42;
  assert.ok(Buffer.from(stSectors(msa(d))).equals(d));
  assert.ok(Buffer.from(stSectors(dim)).equals(d));
  assert.strictEqual(stSectors(msa(d).subarray(0, 500)), null, 'cut');
  assert.strictEqual(stSectors(Buffer.from('RSY\0 something', 'latin1')), null);
});
test('Atari ST: what a program writes is on the disk, in the state, and comes back', async () => {
  const d = disk({ boot: WRITE }), a = await computer(d, 'a.st');
  assert.strictEqual(a._st_written(), 0);
  run(a, 500);
  assert.strictEqual(a._st_written(), 1);
  const now = inDrive(a);
  assert.ok(now.subarray(THERE, THERE + 512).equals(d.subarray(0, 512)));
  const s = save(a), b = await computer(d, 'a.st');
  run(b, 5);
  assert.ok(load(b, s));
  run(b, 2);
  assert.strictEqual(b._st_written(), 1);
  assert.ok(inDrive(b).equals(now));
});
test('Atari ST: a written .msa is a file again', async () => {
  const d = disk({ boot: WRITE }), a = await computer(msa(d), 'a.msa');
  run(a, 500);
  assert.strictEqual(a._st_written(), 2);
  const back = stSectors(new Uint8Array(a.FS.readFile('/save/written.msa')));
  assert.ok(Buffer.from(back).subarray(THERE, THERE + 512).equals(d.subarray(0, 512)));
});
test('Atari ST: the desktop starts without a disk, the state brings the picture back', async () => {
  const a = await computer();
  run(a, 1300); // EmuTOS looks for a disk first
  const s = save(a), before = picture(a);
  a._st_mouse(60, 40, 0);
  run(a, 5);
  const moved = picture(a);
  assert.ok(!moved.equals(before), 'the mouse moves');
  run(a, 5);
  assert.ok(load(a, s));
  a._st_mouse(60, 40, 0);
  run(a, 5);
  assert.ok(picture(a).equals(moved));
});
