'use strict';
// node tools/kickslop.js <KickSlopStart-vX.rom>: writes the ROM as plugins/amiga/free/kick34005.A500, with one repair, and prints its SHA-256 (for LICENSE.txt).
// AllocMem must come back with the zero flag telling whether it got the memory (the real Kickstart does, and docs/analysis/exec-memory-semaphores-v34.md of KickSlopStart says so).
// The ROM calls Permit last, which leaves the flag in any state: the loader of Cannon Fodder 2 - Not Very Festive read "Not enough free memory" out of it with 456 KB free.
// The end of AllocMem (movem.l (sp)+,d1-d5/a2-a4; rts) becomes a jump into the empty end of the ROM, where tst.l d0 comes first. movem does not touch the flags.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SIZE = 262144, BASE = 0xfc0000, SUM = SIZE - 24, ROOM = 0x3fe00;
const END = Buffer.from('204c22404eaeff764cdf1c3e4e75', 'hex'); // movea.l a4,a0; movea.l d0,a1; jsr Permit(a6); movem.l; rts
const FIXED = Buffer.from('4a804cdf1c3e4e75', 'hex'); // tst.l d0; movem.l; rts

/** the sum of all longs with the carry added: 0xffffffff in a good ROM */
function sum(d) { let s = 0; for (let i = 0; i < d.length; i += 4) { s += d.readUInt32BE(i); if (s > 0xffffffff) s = (s % 0x100000000) + 1; } return s; }

function repair(rom) {
  if (rom.length !== SIZE || sum(rom) !== 0xffffffff) throw new Error('not a good ROM of 256 KB');
  const at = rom.indexOf(END);
  if (at < 0 || rom.indexOf(END, at + 1) >= 0) throw new Error('AllocMem looks different now: is it repaired already?');
  const d = Buffer.from(rom);
  if (d.subarray(ROOM, ROOM + 64).some(Boolean)) throw new Error('no empty place at the end of the ROM');
  FIXED.copy(d, ROOM);
  d.writeUInt16BE(0x4ef9, at + 8); // jmp
  d.writeUInt32BE(BASE + ROOM, at + 10);
  d.writeUInt32BE(0, SUM);
  d.writeUInt32BE(~sum(d) >>> 0, SUM);
  return d;
}

module.exports = { repair, sum };
if (require.main === module) {
  const d = repair(fs.readFileSync(process.argv[2]));
  fs.writeFileSync(path.join(__dirname, '..', 'plugins', 'amiga', 'free', 'kick34005.A500'), d);
  console.log('SHA-256', crypto.createHash('sha256').update(d).digest('hex'));
}
