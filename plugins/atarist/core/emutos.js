'use strict';
// Games that take the keyboard over themselves (Prince of Persia is one) copy the first 27 words of the handler ikbdsys (KBDVECS + 0x20) and jump into the rest of
// it at fixed distances: they expect the order of the code in the TOS of Atari. EmuTOS has another order and such a game crashes with the first key. This is our own
// handler with the entries at those places (found by looking at what the game does), it ends in the routines of EmuTOS. It lies in the empty end of the ROM.
const AT = 0xff000, ROM = 0xe00000, VECTOR = 0xdfe, OLD = 0xef8;
const HANDLER = `
 43f8 fc00           00 lea     $fffffc00.w,a1     the game reads the key from 2(a1)
 1211                04 move.b  (a1),d1
 6a26                06 bpl.s   2e                 no interrupt from here
 0801 0000           08 btst    #0,d1
 6720                0c beq.s   2e                 no byte
 3f01                0e move.w  d1,-(a7)
 7000                10 moveq   #0,d0
 1029 0002           12 move.b  2(a1),d0
 6118                16 bsr.s   30
 321f                18 move.w  (a7)+,d1
 0801 0005           1a btst    #5,d1
 670e                1e beq.s   2e
 1038 fc02           20 move.b  $fffffc02.w,d0     an overrun
 2079 0000 30fc      24 movea.l $30fc,a0           KBDVECS: kbderr
 4e90                2a jsr     (a0)
 4e71                2c nop
 4e75                2e rts
 4a39 0000 311c      30 tst.b   $311c              KBDVECS: a packet is under way
 6610                36 bne.s   48
 0c40 00f6           38 cmp.w   #$f6,d0
 6414                3c bcc.s   52
 600e                3e bra.s   4e
 4e71 4e71 4e71 4e71 40
 4ef9 00e0 0f7c      48 jmp     the next byte of a packet
 6000 0008           4e bra.w   58                 a key
 4ef9 00e0 0f44      52 jmp     a packet begins
 4ef9 00e0 0f36      58 jmp     a key`;
/** the ROM etos1024k.img of EmuTOS 1.4 (hatariB) -> the same one with the handler; anything else is refused */
module.exports = function patch(rom) {
  const out = Buffer.from(rom), code = Buffer.from(HANDLER.split('\n').map((l) => l.slice(1, 21).replace(/ /g, '')).join(''), 'hex');
  const starts = (at, hex) => out.subarray(at).toString('hex', 0, hex.length / 2) === hex;
  if (out.length !== 1048576 || code.length !== 0x5e || out.readUInt32BE(VECTOR) !== ROM + OLD || !starts(OLD, '70001238fc00') || !starts(0xf36, '41f9000030d42f39') || !starts(0xf44, '13c000003120') ||
    !starts(0xf7c, '32390000311e') || out.subarray(AT).some(Boolean)) throw new Error('another EmuTOS: look at emutos.js again');
  code.copy(out, AT);
  out.writeUInt32BE(ROM + AT, VECTOR);
  return out;
};
