# Atari 800 / XL / XE

Atari800 (GPL-2.0) as WebAssembly with a page of our own. The system ROM and BASIC are the free AltirraOS and Altirra BASIC, which are part of the sources of
the emulator, so no ROM file of an Atari is needed.

- `atari800.js`, `atari800.wasm`: built with `node plugins/atari8/core/build.js <clone of github.com/libretro/libretro-atari800>` and Emscripten 7.0.5
  from commit `6e9be66945185083ad5eb58c19c22383a54b9f41` (23 December 2026) without changes, together with `core/host.c`.
- `core/host.c`: a frontend for the libretro core in 150 lines: one call per frame, a picture, the sound, keys, joysticks, the state.
- Cassettes (`.cas` that begin with `FUJI`; the MSX has the same extension) start by themselves. Cassettes and copy-protected disks
  need the slow, exact way of loading (`atari800_sioaccel` disabled), so the page runs at full speed while the motor of the recorder or the drive is on.
- `.com` is a program of the Atari when it begins with FF FF (DOS programs have the same extension), else it is not taken.
- F7 saves the state of the computer, F8 brings it back, also after the window was closed: one state for each game (known by its contents) in the IndexedDB of the
  page, with the disk when the game wrote on it. While the disk drive works, saving waits. F7 to F9 of the 1200XL are not on the keyboard any more.
- PAL is the default, F10 changes to NTSC and back, kept for each game.
