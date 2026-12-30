# An open source BASIC for the MSX

It is version 1.8.3 of https://github.com/powervac/msx-basic and runs programs for MSX BASIC 1.0 and, on an MSX2, for MSX BASIC 2.0 from cassettes (`.cas`), disks (`.dsk`) and text files (`.bas`) without the ROM of a real MSX: the free C-BIOS does the
work of the BIOS, `basic.rom` is the BASIC. MIT licence (`../BASIC-LICENSE.txt`).

It was written from published descriptions of the language and of the system variables, and from what programs print on an original MSX. No code of the
original ROM was used, disassembled or copied, and the original ROM is not part of this repository or of the plugin.

## Build

`node plugins/msx/rom/build.js` with [SDCC](https://sdcc.sourceforge.net) (`SDCC=<folder>`) writes `../basic.rom` and `symbols.json` (addresses for the
tests). `MAP=<file>` keeps the map of the linker, `V=1` lists the calls between the banks. The list at the end shows how much room is left in every area.

| File | Contents |
|---|---|
| `rom.s` | start, search for the slots, calls to the BIOS and between the banks, interrupt, USR |
| `m.inc` | short calls for what is needed everywhere: a character that must or may follow, a byte, a whole number, the BIOS |
| `lib.s` | video memory, registers, small arithmetic for all modules |
| `fast.s` | what runs all the time: names, variables, expressions with whole numbers, LET, NEXT, IF, GOTO, GOSUB, RETURN; unusual cases go on in `expr.s` and `stmt.s` |
| `expr.s` | expressions, variables, arrays, strings and their clean-up |
| `stmt.s` | the statements, errors, events (ON KEY, STRIG, INTERVAL, SPRITE, STOP) |
| `strings.s` | MID$ on the left side, INSTR, INPUT$, LOCATE, VARPTR |
| `bcd.s`, `math.s` | decimal arithmetic: 14 digits, exponent excess 64, in DAC and ARG as on the MSX; SIN, COS, TAN, ATN, EXP, LOG, SQR, `^`, RND |
| `num.s`, `using.s` | numbers to text and back, PRINT USING |
| `edit.s` | the command line: screen editor, storing of lines, LIST, NEW, DELETE, AUTO, RENUM, CONT |
| `tok.s`, `words.h` | a typed line to the short form and back |
| `gfx.s` | PSET, LINE, CIRCLE, PAINT, COPY of pictures, text on graphics, for all screens; the commands of the V9938 |
| `msx2.s` | SCREEN, COLOR, palette, pages, sprites, VPOKE, DRAW, the entries for machine code |
| `sys.s` | VDP(n) and BASE(n), BEEP; MSX2: SET, GET DATE and TIME; MSX2+: SET SCROLL; turbo R: PAUSE, PCMPLAY, PCMREC |
| `more.s` | texts of the errors, function keys, WIDTH, CALL and `_`, CALL FORMAT |
| `play.s`, `music.s` | PLAY and SOUND, numbers and names in the texts of PLAY and DRAW; the part in the interrupt, three voices |
| `file.s` | cassettes, disks (FAT12) and the printer: programs, data files, records, FILES, KILL, NAME, COPY |
| `dos.s`, `boot.s` | the disk functions for machine code, disks that start with their first sector, programs of MSX-DOS |
| `../basic.js` | in the page: text programs to the short form (also from UTF-8), tapes and disks prepared for this BASIC, and what was written given back |

`basic.rom` has 48 KB: 32 KB for pages 0 and 1 of one slot (page 0 is what everything uses, page 1 is bank A), and 16 KB for page 1 of any other slot (bank B, it begins with the letters
PB). No mapper is needed. A function that the other bank uses, too, has a name with `_` at its end and is called without it: `build.js` makes the jump between the banks. Bank A has calls at the five
addresses that machine code may use, and the code for a jump to 4601h lies there, so its code lies in seven parts; the list `AREAS` in `build.js` has them.

### Slots and memory

Nothing is fixed: at the start the ROM looks where the BIOS, its own banks and the memory lie, also in expanded slots (FFFFh). It needs

- a BIOS that starts cartridges and calls H.STKE after the last of them (C-BIOS does),
- 32 KB of memory in pages 2 and 3; if the slot of page 3 has memory in page 2, too, that is taken, because programs with their own loader expect it,
- 16 KB more in page 2 of any other slot or subslot: the queues of PLAY, the FAT and the buffers of the open files. So programs find the memory of the MSX as
  they expect it. The system variables that programs read with PEEK are at their places (TXTTAB, VARTAB, HIMEM, DAC, JIFFY, ...).

### Disks

When a disk ROM has set the hook H.PHYD, sectors go through PHYDIO (0144h) of the BIOS, and its memory above HIMEM is left alone. Without one the bytes ED FE C9 at
4010h are used, where blueMSX reads and writes the sectors itself. Byte 4020h of the ROM says how to begin: 0 = the first program of the cassette, 1 = AUTOEXEC.BAS of the disk, 2 = the
command line, 3 = the command line on a machine with a disk.

## What differs from the original

- Files may be open on two drives at the same time, but not on a third one, and not beside a disk whose FAT has more than 6 sectors. On an MSX, which has no clock, files get the date 1984-01-01. No folders of MSX-DOS 2.
- A file for output is on the disk after CLOSE, END or a new program, as on the original.
- CALL and `_` ask the cartridges as the original does, but only extensions that get along with the BIOS alone work. CALL SYSTEM gives an error without MSX-DOS, as on the original; with it the machine starts anew. CALL FORMAT writes an empty file system on a disk image (360 or 720 KB), it does not magnetize a new disk.
- CMD belongs to programs that set the hook H.CMD, as on the original. A cassette cannot be wound back by a program: in the page Ctrl+Home does it.
- Machine code that calls the original ROM's own routines for numbers or for BASIC does not work, except the five that new statements need: 4666h CHRGTR, 4C64h FRMEVL, 521Ch GETBYT,
  542Fh (a number up to 65535) and 67D0h FRESTR. A jump to 4601h works, too: BASIC goes on with the text at HL. It sees them in page 1; another call there comes back at once. Calls to the BIOS work.
- Machine code finds the disk functions at F37Dh when the page gives the disk: reading and writing in sequence, at random and by blocks, search, delete, rename,
  free room, whole sectors, the console (00h-1Bh, 21h-24h, 26h-28h, 2Fh, 30h). An unknown one answers 0. F341h-F344h hold the slot of the memory, so the buffer of the disk
  lies below them (F141h).
- A disk may start with its first sector (`boot.s`). The loader finds what the ROM of a disk drive gives: the first 512 bytes of the disk at C000h, C01Eh called twice (the second time with
  the carry flag, HL = F323h, DE = F368h and memory in page 0), F365h-F37Fh, the functions above, sectors at 4010h and PHYDIO, 000Ch, 0014h, 001Ch, 0024h, 0030h, 0038h in memory;
  4022h or RET starts BASIC. Below F380h it has memory up to EB00h. The usual first sector, which only looks for MSXDOS.SYS, is not started: such a disk goes straight to BASIC, or to its programs:
- Programs of MSX-DOS run without MSX-DOS: a disk with AUTOEXEC.BAT (and MSXDOS.SYS, or without AUTOEXEC.BAS) has its lines read one by one, the program NAME.COM is loaded to 0100h and
  finds memory in all four pages (top in 0006h: EA06h), the functions at 0005h and F37Dh, the calls to other slots at 000Ch-0030h, its parameters at 0080h, 005Ch and 006Ch. When it ends,
  the next line follows, then BASIC. Of the commands of DOS only MODE is known, all other lines without a program are skipped. No prompt, no functions of MSX-DOS 2, no EXTBIO for the
  memory mapper (programs that look at its ports find 512 KB). The files MSXDOS.SYS and COMMAND.COM of the disk are never read.
- A `.bas` file gets the other files of its folder on its disk (`siblings` in plugin.json, `filesForDisk` in basic.js): up to 600 KB, the ones it names first. Other `.bas` files are not among them.
- The page gives Japanese programs (it looks at their texts) the Japanese letters of C-BIOS (`../font_jp.bin`, BSD licence, see `cbios.txt`) and on the MSX2 60 pictures in a second.
- SQR, EXP, SIN, COS, TAN, LOG and `^` are calculated so that they come out as on the original, also where that is less exact: SIN and COS gave the same 14 digits in about 98 of 100
  tries, SQR and 2^x in about 3 of 4, the others in about half. What is left is a difference in the last digits: EXP(1) is 2.7182818284589 here and 2.7182818284588 there.
- The free memory (FRE, and how much a program may take before "Out of memory") differs by some hundred bytes.
- Some lines that the original refuses are taken: a blank behind STRIG or MID$, for example.
- The machine of the plugin is a European one with 50 interrupts per second. The BASIC itself takes the number from the BIOS (bit 7 of 002Bh), so PLAY has the right tempo
  with 60, too. TIME and ON INTERVAL count interrupts, as on the original.
- CIRCLE with a radius above 8191 draws nothing.
- Speed: 52 small loops (arithmetic, functions, strings, arrays, jumps, text, graphics, sprites, sound) were timed with TIME in December 2026, this ROM in the emulator of the
  plugin and the original MSX BASIC 1.0 in WebMSX, both machines with 50 interrupts per second. 51 of them were faster here, PRINT of numbers took the same time (before it became faster). Against an original MSX2 in openMSX (28 tests, `examples/bench.bas` of msx-basic) all are faster, 1.58 times on average, PRINT 1.64 times: it writes letters straight into the video memory (`puts`) and leaves the ends of lines, control codes and scrolling to the BIOS. Shares of the time of the
  original: FOR 0.25 (with a whole-number variable 0.8), whole-number arithmetic 0.6, multiplication and division 0.5 to 0.7, TAN and LOG 0.3, SIN 0.7, GOSUB 0.45, strings 0.7,
  arrays 0.65 to 0.9, LINE 0.9, CIRCLE 0.4, arcs 0.6, PAINT 0.5, PUT SPRITE 0.6. The two emulators are different programs, so take differences of a few percent for nothing.

## Tests

`node --test tests/msxbasic.test.js` checks the converter, runs the arithmetic of the finished ROM on a Z80 against exact results, and types
commands and programs into the whole ROM on a small simulated MSX (`tests/helpers/msxmachine.js`). Ten programs from public
repositories were compared by eye with an original MSX BASIC 1.0 in WebMSX.

In December 2026 this BASIC was compared with the original of an MSX2 in openMSX: some 600 random programs and 1600 typed lines, and 300 pictures of lines, arcs, boxes and PAINT, point by point.
Then 500 whole programs: 431 were the same, 52 depend on the clock or on chance on the original, too, 17 differ (free memory, time, last digits). Of 2000 more programs 1525 were the same, 356 depend on the clock or on chance, 119 differ. `tests/helpers/msx-original.json` has 424 small programs with what the original printed; the test runs them all.

The simulated MSX can have its parts in any slots, a drive with its own ROM and a BIOS that chooses another memory. The disks that the tests write are read back and checked: both
FATs, all chains, sizes, lost clusters.

## Saving what was written

`window.emuChanges()` of the page (`../index.html`) gives the program around it a list of `{ name, data, replaces }`:

| Opened | What comes back |
|---|---|
| `.dsk` | the whole disk, `replaces: true`. Programs that the page had put into the short form are the original text again, unless they were saved anew |
| `.cas` | the whole cassette, `replaces: true`, in the same way. The emulator keeps it only in its memory: the page finds it by 32 bytes before the first block |
| `.bas` | the page starts it as AUTOEXEC.BAS of a disk of its own. Only the files that BASIC wrote come back; AUTOEXEC.BAS has the name of the opened file and `replaces: true` |
| nothing | `BASIC.dsk` with everything that was saved |

An empty list = nothing was written. A program that was typed but not saved is not in the list.

## MSX2

The same ROM works on an MSX (BASIC 1.0) and on an MSX2 (BASIC 2.0): it looks at the byte 002Dh of the BIOS. On an MSX the words of BASIC 2.0 give an
"Illegal function call". The page takes an MSX2 for the command line without a program and when a program has SCREEN 4 to 8, SET, COLOR= or COLOR SPRITE, COPY (,
WIDTH above 40 or VDP(9) and more (`wantsMsx2` in `../basic.js`); also for a disk that starts from its first sector or with AUTOEXEC.BAT, and for one with a BASIC program that has "MSX2"
in its text (`startsItself`, `diskWantsMsx2`). All other programs run on an MSX as before. Machine code itself is not looked at.

What there is: SCREEN 0 to 8 with WIDTH up to 80, SET PAGE, COLOR=(...), COLOR=NEW, COLOR=RESTORE, COLOR SPRITE and COLOR SPRITE$, the logical operations (AND, OR, XOR, PSET,
PRESET and the same with T) behind PSET, PRESET, LINE and COPY and for PRINT #, COPY between the screen, its pages, arrays and files in all forms, VDP(n) and BASE(n) with the new
numbers, VPEEK and VPOKE in the page that is drawn to, SET ADJUST, SET and GET DATE and TIME.

What differs:

- SET PROMPT and SET BEEP are kept in the memory of the clock as on an original. SET SCREEN, TITLE, PASSWORD and VIDEO are read and checked, but do nothing. There is no memory disk (CALL MEMINI) and no text of a second character set (Kanji).
- Checked against an original MSX2 in WebMSX, in December 2026: twelve pictures point by point (the tests have their numbers), 84 statements for their errors in SCREEN 2 to 8, the files and
  arrays of COPY byte by byte.
- Speed: 14 small loops in SCREEN 5, both BASICs in the same emulator (WebMSX, 50 interrupts per second), December 2026. None is slower than the original. Shares of its time: PSET, LINE and
  POINT 0.5, boxes 0.7, filled boxes 0.25, CIRCLE 0.65, PAINT 0.9, PRINT # 0.85, PUT SPRITE 0.7, COPY from the screen into an array 0.4, from an array 0.9, from screen to screen 1.0 (whole bytes
  that do not overlap go faster).

The ROM also knows the words of BASIC 3.0 and 4.0 (MSX2+: SCREEN 10 to 12, SET SCROLL; turbo R: CALL PAUSE, PCMPLAY, PCMREC), but the page starts our BASIC only on an MSX or an MSX2,
where they are errors as on the original.
