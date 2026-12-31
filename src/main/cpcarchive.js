'use strict';
// Is a zip a game of the Amstrad CPC? Either a disk, a cassette, a snapshot or a cartridge lies in it, or the files of a disk themselves (AFTER, AFTER.001 ...):
// those have the header of AMSDOS, 128 bytes with a sum of the first 67. The plugin (plugins/cpc/disk.js) makes a disk of them. The program only asks because of it.
const yauzl = require('yauzl');

const MAX_FILES = 200, MAX_SIZE = 4e6, HEAD = 128;
const KINDS = { dsk: /^(MV - CPC|EXTENDED CPC)/, cdt: /^ZXTape!/, sna: /^MV - SNA/, cpr: /^RIFF[^]{4}(AMS!|CXME)/ };

function amsdos(b) {
  if (b.length < HEAD) return false;
  let sum = 0;
  for (let i = 0; i < 67; i++) sum += b[i];
  return sum > 0 && sum === b.readUInt16LE(67) && b[0] <= 15; // the first byte is the number of a user, 0 to 15
}
/** name = of the file, b = its first 128 bytes */
function isCpcFile(name, b) {
  const kind = KINDS[(/\.([a-z]+)$/i.exec(name) || ['', ''])[1].toLowerCase()];
  return kind ? kind.test(b.toString('latin1')) : amsdos(b);
}

/** only = the one file in the archive that is asked for, with its folders */
function isCpcArchive(file, only) {
  return new Promise((resolve) => yauzl.open(file, { lazyEntries: true }, (err, zip) => {
    if (err) return resolve(false);
    const end = (r) => { zip.close(); resolve(r); };
    if (zip.entryCount > MAX_FILES) return end(false);
    zip.on('error', () => end(false));
    zip.on('end', () => resolve(false));
    zip.on('entry', (e) => {
      const name = e.fileName.replace(/\\/g, '/');
      if (name.endsWith('/') || e.uncompressedSize <= HEAD || e.uncompressedSize > MAX_SIZE || (e.generalPurposeBitFlag & 1) || (only && name !== only)) return zip.readEntry();
      zip.openReadStream(e, (bad, s) => {
        if (bad) return end(false);
        const parts = [];
        let n = 0, done = false;
        const seen = () => {
          if (done) return;
          done = true;
          s.destroy();
          if (isCpcFile(name, Buffer.concat(parts))) end(true); else zip.readEntry();
        };
        s.on('data', (d) => { parts.push(d); n += d.length; if (n >= HEAD) seen(); });
        s.on('end', seen);
        s.on('error', () => { if (!done) { done = true; end(false); } });
      });
    });
    zip.readEntry();
  }));
}

module.exports = { isCpcArchive, isCpcFile };
