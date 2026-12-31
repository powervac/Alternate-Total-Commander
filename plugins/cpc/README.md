# Amstrad CPC 464, 664, 6128 and Plus

Caprice32 as the libretro core cap32, compiled to WebAssembly (`cap32.js`, `cap32.wasm`). GPL-2.0; the ROMs are inside the core, see `LICENSE.txt`.

- `index.html` - the page: picture, sound, keys, disks, states. `disk.js` - reads archives and makes a disk of single files.
- `core/front.c` - the functions `cpc_...` of the page around the libretro core. `core/build.js` - the build.

## Build

    git clone https://github.com/libretro/libretro-cap32        (53ad3c3757fb8a7db1e77188248414be21ae20a0)
    node plugins/cpc/core/build.js <libretro-cap32> [folder for the parts]

Only Emscripten is needed (`EMSDK` = its folder). The core of EmulatorJS is not used: it crashes with every disk.

## What the page does

- `.dsk`, `.cdt`, `.sna`, `.cpr`; without a file BASIC 1.1 of the CPC 6128. The program of a disk is found and started by the core. `(464)` or `(664)` in the name
  of a game chooses that model, a cartridge gets the 6128 Plus.
- `.zip`: the disk, cassette or snapshot inside; or the files of a disk with their AMSDOS headers. Of those a disk is made in the memory (178 KB, more disks when
  they do not fit). Only when such a disk was written to is it offered for saving, as a `.dsk`; the archive is never changed.
- The second disk of a set lies in the drive B, too. F9 and drag and drop change the disk in the drive A.
- While a disk or a tape is read and no sound plays, the computer runs as fast as it can.
- A state is a snapshot with the disk as it was and the place of the tape.
