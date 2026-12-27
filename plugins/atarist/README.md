# Atari ST and STE

Hatari 2.6.1 as the libretro core hatariB, compiled to WebAssembly (`hatari.js`, `hatari.wasm`), with the free EmuTOS inside: no ROM file is needed. GPL-2.0.

- `index.html` - the page: picture, sound, keys, mouse, disks, states. `disk.js` - reads `.st`, `.msa` and `.dim` to find the program of a disk that does not start by itself.
- `core/front.c` - the functions `st_...` of the page around the libretro core. `core/emutos.js` - our change of EmuTOS, see below. `core/build.js` - the build.

## Build

    git clone https://github.com/bbbradsmith/hatariB        (793b4e009125c2549a27b6c63ef43d0d929b6494)
    git submodule update --init zlib                         (570720b0c24f9686c33f35a1b3165c1f568b96be)
    node plugins/atarist/core/build.js <hatariB> [folder for the parts]

Only Emscripten is needed (7.0.5 was used; `EMSDK` = its folder). `ST_DEBUG=1` makes a second version with the debugger of Hatari in the folder of the parts:
`st_debug("m 0x400-0x500")`, `st_dis(address, count)`.

## EmuTOS and the keyboard

Some games copy the first 27 words of the keyboard handler of the system (KBDVECS + 0x20) and jump into the rest at fixed distances, as the code lies in the TOS of
Atari. With the order of EmuTOS they crash with the first key (Prince of Persia does). `core/emutos.js` puts a handler of our own into the empty end of the ROM, with
the entries at the places such a game expects. Nothing is taken from the TOS of Atari. The ROM of 1024 KB is used: more programs run with it than with the one of 192 KB.

Programs that use other secrets of the TOS need a real one: it is chosen in Configuration > Emulators (TOS 1.0 to 2.06; 1.06 and 1.62 switch to the STE).

## What the page does

- The machine is an ST with 1 MB and a colour monitor, an STE with 4 MB when the name of the file has the word STE. Shift+F12: monochrome monitor, kept for the game.
- The second disk of a set lies in the drive B, too. F9 and drag and drop change the disk in the drive A.
- A disk without a boot program and without a folder AUTO, but with one program in its main folder: the program is started.
- While the program talks to the disk controller and no sound plays, the computer runs as fast as it can; so do the first seconds after the start.
- What was written to a `.st` or `.msa` is offered for saving at the end. Not possible for `.stx` and `.dim`.

Tests: `tests/atarist.test.js`.
