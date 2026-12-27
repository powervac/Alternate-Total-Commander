# Apple II

An Apple II Plus with 64 KB, or an Apple IIe with 128 KB, from parts of apple2js (MIT) with a page of our own.

- `apple2.js`: built with `node plugins/apple2/core/build.js <folder>` and esbuild 0.24.0 from
  apple2js `ee0aed25f73c69d0245e86a2a5fccb3324c3056c` and cpu6502 `dca469ab95e38a3fa1a63e95be2f65aa155dc86d`.
  The ROMs of Apple in its sources are left out (the build stops when one gets in), and so is apple2shader (GPL-2.0).
- `rom.js`: our own replacement, made by `node plugins/apple2/rom/build.js` from `rom/monitor.s` (the calls of the monitor that games use, HGR and HGR2),
  `rom/disk.s` (starts a disk, loads more sectors through C65C) and `rom/font.js` (the letters).

## With and without a ROM file

Without a ROM file, disks run that start by themselves and do not need BASIC. DOS 3.3 and ProDOS need the Applesoft BASIC in the ROM: the screen
then says so. With our own ROM the machine is always an Apple IIe with 128 KB, because many games ask for it. The user chooses one file: 12 KB = Apple II Plus, 16 KB = Apple IIe. The letters and the ROM of the disk controller are always our own.

## Disks

- `.dsk`, `.do`, `.po`, `.nib`, `.2mg`, `.woz`; `.hdv` through Files > Run in Emulator. `.dsk` is also the disk of the MSX: 143360 bytes = Apple II.
- The start of ProDOS copies parts of the ROM of Apple's disk controller. It is not here, so disks with a ProDOS volume go into the hard-disk card
  in slot 7. A game on such a disk that reads the drive itself does not run.
- Written disks are offered for saving, except `.woz`.
- The driver of the hard-disk card had two commands of the 65C02; `core/build.js` replaces them, else ProDOS does not start on an Apple II Plus.
