'use strict';
// Loads the plain-script AY engine of src/main/ay (the same way src/main/aymusic-proc.js and the pt2player test do): the files are joined
// and run in one vm context; the names the tests need are handed out through `exports`.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', '..', 'src', 'main', 'ay');

function loadEngine(files, names) {
  const ctx = vm.createContext({ atob, Buffer, console });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: path.join(dir, f) }); // the real path: tools/coverage.js counts it
  vm.runInContext(`this.exports = { ${names.join(', ')} };`, ctx);
  return ctx.exports;
}

module.exports = { loadEngine };
