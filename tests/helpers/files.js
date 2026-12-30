'use strict';
// Folders and zip files for the tests, removed when the test file ends.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { after } = require('node:test');

const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

/** { 'a.txt': 'text', sub: { ... } } -> files in dir */
function write(dir, tree) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, v] of Object.entries(tree)) {
    const p = path.join(dir, name);
    if (typeof v === 'string' || Buffer.isBuffer(v)) fs.writeFileSync(p, v); else write(p, v);
  }
  return dir;
}
/** a new folder with these files */
function folder(tree = {}) {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'commander-test-')));
  made.push(d);
  return write(d, tree);
}
/** { 'dir/a.xml': 'text', 'dir/': null } -> the bytes of a zip */
async function zip(entries) {
  const z = new (require('yazl').ZipFile)();
  for (const [name, v] of Object.entries(entries)) if (v === null) z.addEmptyDirectory(name.replace(/\/$/, '')); else z.addBuffer(Buffer.from(v), name);
  z.end();
  const parts = [];
  for await (const p of z.outputStream) parts.push(p);
  return Buffer.concat(parts);
}
module.exports = { folder, write, zip };
