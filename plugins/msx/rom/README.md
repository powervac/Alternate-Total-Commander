# An open source BASIC for the MSX

It runs programs for MSX BASIC 1.0 from cassettes (`.cas`), disks (`.dsk`) and text files (`.bas`) without the ROM of a real MSX: the free C-BIOS does the
work of the BIOS, `basic.rom` is the BASIC. MIT licence (`../BASIC-LICENSE.txt`).

It was written from published descriptions of the language and of the system variables, and from what programs print on an original MSX. No code of the
original ROM was used, disassembled or copied, and the original ROM is not part of this repository or of the plugin.

## Build

`node plugins/msx/rom/build.js` with [SDCC](https://sdcc.sourceforge.net) (`SDCC=<folder>`) writes `../basic.rom` and `symbols.json` (addresses for the
tests). `FAST=1` optimises less, `MAP=<file>` keeps the map of the linker. The list at the end shows how much room is left in every area.

| File | Contents |
|---|---|
| `rom.s` | start, calls to the BIOS and between the banks, interrupt |
| `bcd.s` | decimal arithmetic: 14 digits, exponent excess 64, in DAC and ARG as on the MSX |
| `math.c` | SIN, COS, TAN, ATN, EXP, LOG, SQR, `^`, RND |
| `num.c`, `using.c` | numbers to text and back, PRINT USING |
| `expr.c` | expressions, variables, arrays, strings and their clean-up |
| `stmt.c` | the statements, errors, events (ON KEY, STRIG, INTERVAL, SPRITE, STOP) |
| `edit.c` | the command line: screen editor, storing of lines, LIST, NEW, DELETE, AUTO, RENUM, CONT |
| `tok.c`, `words.h` | a typed line to the short form and back |
| `gfx.c`, `video.s` | LINE, CIRCLE, PAINT, DRAW, sprites |
| `music.c` | PLAY in the background, three voices |
| `file.c` | cassettes and disks (FAT12, reading) |
| `../basic.js` | in the page: text programs to the short form (also from UTF-8), tapes and disks prepared for this BASIC |

The ROM has 48 KB: 32 KB in slot 2 and a second bank in page 1 of slot 1. PLAY keeps its queues in 16 KB of memory of its own in slot 2, so that programs
find the memory of the MSX as they expect it. The system variables that programs read with PEEK are at their places (TXTTAB, VARTAB, HIMEM, DAC, JIFFY, ...).

## What differs from the original

- Commands can be typed after `Ok`, with the screen editor (arrows, INS, DEL, BS, HOME), LIST, NEW, RUN, CONT, DELETE, AUTO, RENUM, LOAD, CLOAD, FILES and
  KEY LIST. SAVE, CSAVE and MERGE are missing. BASIC also starts without a program (byte 4020h of the ROM = 2).
- Files can only be read, one at a time, and only from a disk. Missing: FIELD, GET, PUT for files, BSAVE, CALL, data files on cassettes.
- Machine code that calls the original ROM's own routines for numbers or for BASIC does not work. Calls to the BIOS do.
- EXP(1) and TAN(1) differ in the 14th digit. A single-precision 999999.5 is printed as 1000000 (the original prints 100000, a known mistake).
- The machine is a European one with 50 pictures per second.
- Speed compared with an original (measured in December 2026): loops with whole numbers take about 1.6 times as long, arithmetic and GOSUB 1.4 to 1.5
  times, strings 1.3 times, PRINT and LINE about the same; loops with fractions, SIN, SQR, CIRCLE and PAINT are faster.

## Tests

`node --test tests/msxbasic.test.js` checks the converter, runs the arithmetic of the finished ROM on a Z80 against exact results, and types
commands and programs into the whole ROM on a small simulated MSX (`tests/helpers/msxmachine.js`). Ten programs from public
repositories were compared by eye with an original MSX BASIC 1.0 in WebMSX.

## Later: BASIC 2.0 (MSX2)

Not started. It needs SCREEN 4 to 8, COPY for pictures, SET PAGE and SET SCROLL, COLOR=(...), VDP with the new registers, SET and GET DATE / TIME, SET BEEP,
PROMPT, SCREEN, TITLE and PASSWORD. BASIC 3.0 and 4.0 (MSX2+, turbo R: SCREEN 10 to 12, CHGCPU, GETCPU, PCMPLAY, PCMREC) are not planned.
