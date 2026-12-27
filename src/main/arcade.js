'use strict';
// The zip files of arcade games (MAME) are recognised by themselves, without a list of games: they hold the contents of the chips of the machine. A chip has
// 2^n bytes, the files are named after the chip or its place on the board (a-3e-.bin, mpr-1234.ic5, 82s123.7f), there are no folders and no ordinary
// files, and the zip has the short name of the game. Newer sets also hold many tiny files of the logic chips (PAL, GAL: 279 bytes and the like), so the
// bytes are counted and not the files. The program only asks because of it, it never starts a game without a question.
const path = require('path');
const yauzl = require('yauzl');

const MAX_FILES = 400;
// types of files that no chip has: documents, pictures, programs, games of the other emulators ...
const ORDINARY = new Set(('txt nfo diz md htm html xml json yml yaml ini cfg conf log csv pdf doc docx xls xlsx ppt pptx rtf odt ods epub fb2 djvu jpg jpeg png gif bmp webp svg ico tif tiff psd ' +
  'mp3 wav flac ogg m4a mid mp4 avi mkv mov wmv exe dll com bat cmd msi sys lnk js ts css c h cpp hpp cs java py rb go rs php sh ps1 sql class jar apk zip rar 7z gz tar iso img cue mdf ' +
  'ttf otf woff woff2 db lib obj o a so pdb map asm s inc nes fds sfc smc gb gbc gba n64 z64 nds md gen smd sms gg 32x a26 a52 a78 lnx col int pce ws wsc ngp ngc vec d64 t64 prg crt tap tzx z80 sna trd scl ' +
  'adf ipf hdf st msa atr atx xex xfd car cas mx1 mx2 dsk bas nex wasm data').split(' '));
ORDINARY.delete('c'); ORDINARY.delete('h'); ORDINARY.delete('a'); ORDINARY.delete('s'); ORDINARY.delete('o'); // chips are named like this too: "rom.a"

const chipSize = (n) => (n >= 32 && Number.isInteger(Math.log2(n))) || (n > 0 && n % 1024 === 0); // some images are parts of a chip or several chips
const LOGIC = 8192; // a logic chip has fewer bytes

/** name = of the zip; files = [{ name, size }], name with its folders; packed = by TorrentZip, which collectors of such sets use */
function isArcadeSet(name, files, packed) {
  if (!/^[a-z0-9_]{2,16}\.zip$/i.test(name)) return false;
  if (files.length < (packed ? 1 : 2) || files.length > MAX_FILES) return false;
  let chips = 0, other = 0, count = 0;
  for (const f of files) {
    if (/[\\/]/.test(f.name)) return false;
    if (ORDINARY.has(path.extname(f.name).slice(1).toLowerCase())) return false;
    if (chipSize(f.size)) { chips += f.size; count++; } else if (f.size >= LOGIC || !packed) other += f.size;
  }
  return count > 0 && chips >= other * (packed ? 1 : 9);
}

/** only the directory of the zip is read */
function isArcade(file) {
  const name = path.basename(file);
  if (!isArcadeSet(name, [{ name: '1', size: 32 }, { name: '2', size: 32 }])) return Promise.resolve(false); // the name alone tells
  return new Promise((resolve) => yauzl.open(file, { lazyEntries: true }, (err, zip) => {
    if (err) return resolve(false);
    const files = [];
    if (zip.entryCount > MAX_FILES) { zip.close(); return resolve(false); }
    zip.on('error', () => { zip.close(); resolve(false); });
    zip.on('end', () => resolve(isArcadeSet(name, files, /^TORRENTZIPPED-[0-9A-F]{8}$/.test(String(zip.comment)))));
    zip.on('entry', (e) => { files.push({ name: e.fileName, size: e.uncompressedSize }); zip.readEntry(); });
    zip.readEntry();
  }));
}

module.exports = { isArcade, isArcadeSet };
