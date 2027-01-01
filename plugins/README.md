# Plugins

Parts of Alternate Commander that are downloaded from the site when they are needed. Today they are emulators.

    altcom.cc/plugins/catalog.json          the list: id, version, size, SHA-256, file name
    altcom.cc/plugins/<id>-<version>.zip    plugin.json + the files of the plugin
    <userData>/plugins/<id>/                an installed plugin
    <plugin>/user/                          BIOS files and the model the user has chosen (src/main/pluginbios.js); an update of the plugin keeps it

`node tools/plugins.js` builds everything into `dist-plugins/`; `--upload` also puts it on the site (server settings as for `npm run release`).
The emulators are not in this repository: `fetch` in `plugin.json` says where every file comes from, with its checksum.

## A new plugin

1. `plugins/<id>/plugin.json` (id: small letters, digits, `-`), and its own pages beside it if it needs them.
2. `node tools/plugins.js --pin` writes the checksums of the `fetch` list. Check what was downloaded.
3. Raise `version` for every later change: installed plugins are updated only when the version is higher.

| Field | Meaning |
|---|---|
| `ext` | Enter on such a file starts the plugin (one plugin per extension) |
| `menuExt` | only through Files > Run in Emulator, for extensions that mean many things (zip, bin, exe); Enter takes some of them when the contents are right (`.md` of the Mega Drive, `.rom` and `.bas` of the MSX: `pluginOpen` in src/renderer/plugins.js) |
| `magic` | how a file starts when other computers use the same extension: `{ "cas": ["46554a49"] }` (hex); a plugin that says nothing gets the rest |
| `sizes` | the same by the length of the file, when nothing at its start tells: `{ "dsk": [143360] }`; a `.po` of another length is no disk and opens as before; needs `format: 3` |
| `requires` | other plugins it needs; their files are served under the same address, its own files win |
| `hidden` | a common part, not shown in the list, removed with the last plugin that needs it |
| `ejs` | for `requires: ["ejs"]`: extension -> system of EmulatorJS, `*` = all others |
| `threads` | the core needs SharedArrayBuffer |
| `bios`, `biosNeeded` | extension -> the name the emulator knows the BIOS file by, a list of names when it needs several files: the page gets the others in `launch.moreBios` (the user chooses any file for it in Configuration > Emulators and it is copied to user/bios; its label is in pluginbios.js); extensions that do not start without it |
| `machines` | models of one computer, each with its own BIOS (`option`, `biosOption` of the core, `list`); `words` in the name of a game choose one, else `first`; `options` of a model are settings of the core for it (Amiga 500: exact timing of the processor, demos need it) |
| `keyboard` | a home computer: every key goes to it, without the hotkeys of RetroArch; arrows, Ctrl and Alt are the joystick too (page `ejs`) |
| `maxSkew` | how much faster or slower (0.12 = 12 %) a game may run so that each of its pictures is one picture of the screen: arcade machines with 55 Hz jerk on 60 Hz otherwise |
| `noBios` | what changes without the BIOS file: `options` of the core, `models` { model: the model that is used instead }, `frames` that run at full speed at the start |
| `cores` | page `ejs`: the cores that are tried one after another; the page reads in the log of the core whether the game started and says what is missing |
| `near` | the page gets the addresses of the other .zip files of the folder (`launch.near`): arcade games may need `neogeo.zip` or the zip of their first version; a list of extensions (`["cas"]`): the other files of the folder with the same extension as the opened one (the next cassettes of a game) |
| `disks` | page `ejs`: the extensions of disks that can be changed while the computer runs, see "Changing disks"; `disksByState`: the core cannot do it itself, the state is loaded with another disk in the drive (Amiga) |
| `altIs` | page `ejs`: the key of the computer that Alt is (the C= of the C64); Ctrl is then only the fire button |
| `siblings` | the other files of the folder are given to the page too |
| `packFolderFor`, `folders`, `dosPrograms` | DOS: the folder of the program goes to the emulator as a zip; folders can be started; Enter on a DOS .exe / .com |
| `native` | a program of its own per system instead of a page: `{ "win32-x64": { "exe": "app/dosbox.exe" } }`; needs `format: 2` |
| `minApp` | the oldest version of the program that can run it |
| `license`, `source` | required |
| `options` | settings of the core by the extension of the game, `*` = all others |
| `drive` | page `ejs`: the disks of the Amiga at full speed, see "Quick loading" |
| `fetch`, `append`, `share` | only for the build; `share` = files of the folder `plugins/` itself that go into the zip, too (`state.js`) |

The page (`index.html`) runs at `emu://<id>/` in a sandboxed window without network and without access to the program. It sets `window.__emuReady = true`
and gets `window.openInEmulator({ name, files: [{ name, url }], bios })`; the first file is the one that was started.

A page may also have `window.emuChanges()` -> `[{ name, data: Uint8Array, replaces }]` (or a promise of it): the files that were written in the emulator, `replaces`
= the opened file in its new state. The program asks for them when the window closes or another game is started in it, and offers to save them
(`src/main/emusave.js`). An empty list = nothing to save, no question.

## Changing disks: F9, drag and drop

`state.js` does it for every page that gives it `disks`: F9 (Alt+F9 on a computer that has the key itself) puts in the next disk of the game, and a file that is dragged
from a panel onto the window goes into the drive, too, also one in a .zip. The computer goes on. The disks of a game are the files beside the opened one (`near`) whose
names differ only in the number or in the letter of the side (`diskSet`). What was written on a disk stays on it while others are in the drive, and all written ones
are offered for saving at the end (`emuStates.changes()`). A saved state knows which disk was in the drive. Which machines can do it also stands in `PLUGIN_MEDIA` of
`src/renderer/pluginkeys.js`: the window with the keys tells it.

- `ejs` (C64, Amiga): only when a disk was opened, not with a program or a cartridge. The Amiga core stops when a disk is taken out, so the disk is changed through a state. The drive is empty
  for three seconds in between: programs wait until the old disk is out (Flashback). `drive.change` in `plugin.json` is the address of "disk changed", the time and
  "ready" of the drive DF0 in the memory of the pinned core.
- `msx`, `bbc`, `next`: disks and cassettes. `atari8`: disks, through a state. `atarist`: disks, the second one of a set also lies in the drive B. `apple2`: disks; the last disk of a set also lies in the second drive, only to be read.
- Consoles, MAME and the two DOSBox have nothing to change.

## Saved states: F7 and F8

`state.js` is the same in every plugin with a page: F7 saves, F8 loads, two buttons appear when the mouse moves. One state for each game, kept in the IndexedDB of
the plugin (`states`), so it is still there after the window was closed. A page gives it `save()`, `load(state)` and the name of the game (from its contents).
A computer that has the keys F7 and F8 itself gets them with Alt. `src/renderer/pluginkeys.js` adds the keys to every list. DOSBox Staging has no states.

- `ejs`: one kind of state per core, model and BIOS; with another one the page says so.
- `msx`: the core is asked directly, through the numbers of its functions in the memory (`CORE`, `SAVER` in `msx/index.html`), because RetroArch needs 8 seconds for its
  file. They are valid for the pinned core only. For a new core: `SAVER` is the pointer `boardInfo.saveState`, `CORE` are `retro_serialize_size`, `retro_serialize` and
  `retro_unserialize` in the list of functions of the core; save and load a cartridge, a disk and a cassette to test it.
- `next`: a snapshot (.sna) and what has no place in it: sound chip, disk, position of the tape.

## Quick loading

While a computer reads a disk or a tape it runs as fast as this one can, then at its own speed. The drives stay exact, so protected disks work as before.

- `atari8`, `atarist`, `bbc`, `apple2`, `next`: the page sees that the program talks to the drive. `msx`: its disks and tapes have no waiting in this emulator.
- `c64`: the core does it (`vice_autoloadwarp`), but only without the noise of the drive and, for disks, only while no music plays.
- `amiga`: the core does not tell. `drive.head` in `plugin.json` is the address of the position of the head in its memory, `drive.sound` the one of DMACON: when music
  plays, the program keeps its speed (demos load while they run). Both are valid for the pinned core only. For a new core compare the memory with a saved state
  (`DSK0`: the sixth byte of the data, `CHIP`: bytes 6 and 7) while a disk loads.

## Amiga without a Kickstart ROM

A Kickstart chosen by the user always goes first. Without one:

- Amiga 500: KickSlopStart (`amiga/free/`, MIT), a free replacement of the Kickstart 1.3 (`noBios.roms`). To update it, run
  `node tools/kickslop.js <new ROM>`, write the version and both SHA-256 into `amiga/free/LICENSE.txt` and try the games again. The tool repairs the end of `AllocMem`, which
  left the zero flag in any state (the loader of Cannon Fodder 2 - Not Very Festive said "Not enough free memory"); when it says that AllocMem looks different, see whether the
  new version has the repair itself.
  When it shows no picture for 12 seconds of the Amiga while the disk stands still and no key was pressed, the page starts again with AROS on an Amiga 600
  (`watchBlack`, `noBios.models`) and does so at once the next time (Prince of Persia of 1990 [cr Angels] needs it; December 2026, KickSlopStart 0.2.74). The same when the
  program crashes and the computer starts anew: then the desk of KickSlopStart is there again (`noBios.desk` = its colour; Flashback after the intro of the crackers). A start is
  known by the white screen with the head of the drive on track 0: some intros end with a white screen too.
  The window with the keys offers the ROMs before the start (`romChoices` in pluginkeys.js); the choice is kept for the game (`pluginRoms`), goes to `pick(m, file, rom)` and
  reaches the page as `launch.rom`: then nothing is changed by itself. `amigaBoot(disk, true)` sets the period of the sound channels to 4 as Kickstart 1.3 leaves it
  (KickSlopStart leaves 0: the punches of After the War were silent).
- the other models: AROS (part of the core), which is made for the later systems. It needs about 1000 frames to start, so they run at full speed (`noBios.frames`), and the
  messages of the core are hidden.

AROS is stricter with old disks. A program in the boot block that returns with changed registers D2-D7 / A2-A6 stops it ("Software Failure"), and it leaves the masks of the
blitter ($DFF044) empty, so that a game that does not set them copies black pictures (both: After the War by Dinamic). `ejs/amigaboot.js` gives the core a copy of the disk
whose boot block takes care of both; the file of the user stays as it is. KickSlopStart and the real Kickstart need nothing of this.

## MSX without the BIOS of an MSX

Cassettes, disks and BASIC programs run with the free C-BIOS and our own BASIC (`msx/basic.rom`, sources, limits and tests in `msx/rom/README.md`). With a BIOS
chosen by the user the original BASIC is used instead.

## Atari ST (`atarist`)

Hatari with EmuTOS, compiled here. Build, limits and our change of EmuTOS: `atarist/README.md`.

## Amstrad CPC (`cpc`)

Caprice32, compiled here, with the ROMs of Amstrad (allowed by them for emulators). Build, archives and limits: `cpc/README.md`.

## BBC Micro (`bbc`)

jsbeeb (GPL-3.0) from its npm package with a page of our own: Model B, 32 KB, disc drive. The package holds the ROMs of Acorn, which are not free: only the listed
files are taken, never `public/roms`. The user chooses three ROMs (OS 1.20, BASIC, DFS); a cassette needs no DFS. Discs start with Shift+Break, cassettes with
`CHAIN ""`. A disc that was written to is offered for saving.

## Apple II (`apple2`)

See `apple2/README.md`. Games that start by themselves need no ROM of Apple, programs in BASIC do.

## Native plugins (`dosbox`)

`dosbox` is DOSBox Staging as an ordinary program. The web version has no dynamic core and crashes on programs with protected mode of their own (DJGPP /
CWSDPMI, for example Quake); the native one runs Quake at about 160 frames per second.

- One zip per system (`<id>-<version>-<system>.zip`), in the catalog under `files`. A system that is not in `native` does not see the plugin and keeps
  the web version (`dos`). Today: only `win32-x64`. `format: 2` hides it from program versions up to 0.1.952, which cannot start it.
- It runs **without a sandbox**. Therefore it is installed only from the catalog (never with "Install from file..."), no configuration file beside a game is
  read, and secure mode is switched on after the folder of the game is mounted as C:, so that a game cannot mount other folders.
- `fetch` entries may have `unzip` (folder inside the zip), `skip` and `system`. The manuals (41 MB) and the debugger are left out, the licences stay.
- `mount` does not take paths with `%` or letters outside the code page, so DOSBox is started in the folder of the game and mounts `.`.
- Which one starts (`pluginDos`): the native one when it is installed, else the web version; a go32 program always asks for the native one.

## Licences

Snes9x, Genesis Plus GX and MAME 2003-Plus allow non-commercial use only. Never put games or copyrighted BIOS files into a plugin.
The page and the emulator of `next` come from github.com/powervac/byte01.

## DOSBox: why it is special

- `keepZip`: EmulatorJS unpacks every zip and starts one file of it. DOSBox Pure must get the whole zip (drive C:), otherwise a game loses its folders.
- `newerCore`: the core of EmulatorJS 4.2.3 crashes ("memory access out of bounds") on every game that DOSBox Pure knows by the name and size of a
  file (its gamepad database; for example LEVEL5.MAP of Flashback). The build of July 2026 (`nightly` on the CDN) does not. It asks for EmulatorJS 4.3.0, the page
  skips that check and connects the volume buttons to its other sound output. `nightly` changes: when the checksum does not fit any more, take
  the files from the published `dos-<version>.zip` or test a newer build and run `--pin`. Test with a known game, not only with a small program of your own.

DOSBox for macOS: the .dmg of DOSBox Staging can only be opened on a Mac, so the job `mac-archive` of the workflow "Check DOSBox plugin" (started by
hand) makes a .tar.gz of the program, which lies at altcom.cc/plugins/parts/. The program is signed and notarized by its author: no file in the bundle may
be changed or left out. One zip serves both kinds of Mac.
