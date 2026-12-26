# Plugins

Parts of Alternate Commander that are downloaded from the site when they are needed. Today they are emulators.

    altcom.cc/plugins/catalog.json          the list: id, version, size, SHA-256, file name
    altcom.cc/plugins/<id>-<version>.zip    plugin.json + the files of the plugin
    <userData>/plugins/<id>/                an installed plugin
    <userData>/plugin-bios/                 BIOS files of the user (never downloaded)

`node tools/plugins.js` builds everything into `dist-plugins/`; `--upload` also puts it on the site (server settings as for `npm run release`).
The emulators are not in this repository: `fetch` in `plugin.json` says where every file comes from, with its checksum.

## A new plugin

1. `plugins/<id>/plugin.json` (id: small letters, digits, `-`), and its own pages beside it if it needs them.
2. `node tools/plugins.js --pin` writes the checksums of the `fetch` list. Check what was downloaded.
3. Raise `version` for every later change: installed plugins are updated only when the version is higher.

| Field | Meaning |
|---|---|
| `ext` | Enter on such a file starts the plugin (one plugin per extension) |
| `menuExt` | only through Files > Run in Emulator, for extensions that mean many things (zip, bin, exe) |
| `requires` | other plugins it needs; their files are served under the same address, its own files win |
| `hidden` | a common part, not shown in the list, removed with the last plugin that needs it |
| `ejs` | for `requires: ["ejs"]`: extension -> system of EmulatorJS, `*` = all others |
| `threads` | the core needs SharedArrayBuffer |
| `bios`, `biosNeeded` | extension -> name of a file in the BIOS folder; extensions that do not start without it |
| `siblings` | the other files of the folder are given to the page too |
| `packFolderFor`, `folders`, `dosPrograms` | DOS: the folder of the program goes to the emulator as a zip; folders can be started; Enter on a DOS .exe / .com |
| `minApp` | the oldest version of the program that can run it |
| `license`, `source` | required |
| `fetch`, `append` | only for the build |

The page (`index.html`) runs at `emu://<id>/` in a sandboxed window without network and without access to the program. It sets `window.__emuReady = true`
and gets `window.openInEmulator({ name, files: [{ name, url }], bios })`; the first file is the one that was started.

## Licences

Snes9x, Genesis Plus GX and MAME 2003-Plus allow non-commercial use only. Never put games or copyrighted BIOS files into a plugin.
The page and the emulator of `next` come from github.com/powervac/byte01.
