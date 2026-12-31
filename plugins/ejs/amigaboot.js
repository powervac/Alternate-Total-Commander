'use strict';
// AROS, the free replacement of the Kickstart ROM, stops with "Software Failure" when the program in the boot block of a disk returns to it with other contents of
// the registers D2-D7 and A2-A6 than before; the real Kickstart does not mind (After the War, Dinamic 1989). amigaBoot() gives the emulator a copy of the disk whose
// boot program keeps them: its first instruction jumps into the empty end of the boot block, where the registers are saved, the instruction is put back,
// the program runs, and the registers return. The masks of the blitter are filled too: the real system reads disks with the blitter and leaves them so, and games
// (the same one) copy their pictures without setting them: with the zeros of AROS the screen stays black. The file of the user stays as it is.
// kss = for KickSlopStart: it leaves the period of the four sound channels at 0, the slowest there is, the real system at 4. The same game switches the channels on
// without setting it and waits for their end: its punches stayed silent. The period is set instead of the call for the caches, which an Amiga 500 with 1.3 does not have.
function amigaBoot(d, kss) {
  const SIZE = 1024, START = 12;
  if (d.length < 880 * SIZE || d[0] !== 0x44 || d[1] !== 0x4f || d[2] !== 0x53) return d; // "DOS"
  const sum = (b) => { let s = 0; for (let i = 0; i < SIZE; i += 4) if (i !== 4) { s += ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; if (s > 0xffffffff) s = (s % 0x100000000) + 1; } return (~s) >>> 0; };
  const long = (v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], word = (v) => [(v >> 8) & 255, v & 255];
  if (long(sum(d)).some((x, i) => x !== d[4 + i])) return d; // does not start at all
  const KEEP = 0x100, first = [...d.slice(START, START + 4)];
  const code = [
    0x48, 0xe7, 0xff, 0xfe,             // movem.l d0-d7/a0-a6,-(sp)
    0x41, 0xfa, 0, 0,                   // lea     start(pc),a0
    0x20, 0xbc, ...first,               // move.l  #first,(a0)
    ...(kss ? [0x43, 0xf9, 0x00, 0xdf, 0xf0, 0xa6, // lea AUD0PER,a1
      0x70, 0x03,                       // moveq   #3,d0
      0x32, 0xbc, 0x00, 0x04,           // move.w  #4,(a1)
      0x43, 0xe9, 0x00, 0x10,           // lea     16(a1),a1
      0x51, 0xc8, 0xff, 0xf6]           // dbra    d0,*-8
      : [0x2c, 0x78, 0x00, 0x04,        // movea.l 4.w,a6
        0x4e, 0xae, 0xfd, 0x84]),       // jsr     CacheClearU(a6)
    0x23, 0xfc, 0xff, 0xff, 0xff, 0xff, 0x00, 0xdf, 0xf0, 0x44, // move.l #-1,BLTAFWM (and BLTALWM)
    0x4c, 0xdf, 0x7f, 0xff,             // movem.l (sp)+,d0-d7/a0-a6
    0x48, 0xe7, 0x3f, 0x3e,             // movem.l d2-d7/a2-a6,-(sp)
    0x61, 0x00, 0, 0,                   // bsr.w   start
    0x4c, 0xdf, 0x7c, 0xfc,             // movem.l (sp)+,d2-d7/a2-a6
    0x4e, 0x75,                         // rts
  ];
  const at = SIZE - code.length;
  for (let i = at - 16; i < SIZE; i++) if (d[i]) return d; // no room: the program is as long as the block
  if (!d.slice(START, KEEP).some(Boolean)) return d;
  code.splice(6, 2, ...word(START - (at + 6)));
  const call = code.length - 8; // the distance of the bsr
  code.splice(call, 2, ...word(START - (at + call)));
  const out = new Uint8Array(d);
  out.set(code, at);
  out.set([0x60, 0x00, ...word(at - START - 2)], START); // bra.w
  out.set(long(sum(out)), 4);
  return out;
}
if (typeof module !== 'undefined') module.exports = { amigaBoot };
