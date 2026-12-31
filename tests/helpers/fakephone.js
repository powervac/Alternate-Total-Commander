'use strict';
// Plays the phone helper (src/main/phone/PhoneHelper.cs) for the tests: the same lines, but the "phone" is the folder COMMANDER_FAKE_PHONE of this
// computer. Every folder in it is a storage. A file "unplugged" beside them: the phone does not answer. Nothing there: a locked phone.
// A file called slow.* is sent in small pieces, so that a copy can be cancelled.
const fs = require('fs');
const path = require('path');

const ROOT = process.env.COMMANDER_FAKE_PHONE;
const at = (p) => path.join(ROOT, ...p.split('/').filter(Boolean));
const cancelled = new Set();
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const fail = (code, text) => { throw Object.assign(new Error(text), { code }); };

async function copy(n, from, to) {
  const part = /slow\./.test(from) ? 1000 : 1 << 20;
  const data = fs.readFileSync(from);
  const f = fs.openSync(to, 'w');
  try {
    for (let i = 0; i < data.length; i += part) {
      if (cancelled.has(n)) fail('ECANCEL', 'Cancelled');
      fs.writeSync(f, data.subarray(i, i + part));
      say({ n, got: Math.min(part, data.length - i) });
      if (part === 1000) await new Promise((r) => setTimeout(r, 20));
    }
  } finally { fs.closeSync(f); }
}

const ops = {
  devices: () => ({ devices: fs.existsSync(ROOT) ? [{ id: 'fake', name: 'Test Phone' }] : [] }),
  list: ({ path: p }) => ({
    items: fs.readdirSync(at(p), { withFileTypes: true }).filter((e) => p !== '/' || e.isDirectory()).map((e) => {
      const st = fs.statSync(path.join(at(p), e.name));
      return { name: e.name, isDir: e.isDirectory(), size: e.isDirectory() ? -1 : st.size, mtime: Math.round(st.mtimeMs) };
    }),
  }),
  mkdir: ({ path: p, name }) => { if (p === '/') fail('EROOT', 'Open a storage of the phone first (Internal storage, SD card).'); fs.mkdirSync(path.join(at(p), name)); },
  rename: ({ path: p, name }) => { fs.renameSync(at(p), path.join(path.dirname(at(p)), name)); },
  delete: ({ path: p }) => { fs.rmSync(at(p), { recursive: true }); },
  download: ({ n, path: p, file }) => { if (!fs.existsSync(at(p))) fail('ENOENT', 'Not found on the phone: ' + p); return copy(n, at(p), file); },
  upload: ({ n, path: p, file, name, overwrite }) => {
    if (p === '/') fail('EROOT', 'Open a storage of the phone first (Internal storage, SD card).');
    if (!overwrite && fs.existsSync(path.join(at(p), name))) fail('EEXIST', 'already exists');
    return copy(n, file, path.join(at(p), name));
  },
  close: () => {},
  die: () => process.exit(3),
};

let queue = Promise.resolve();
say({ ready: true });
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const q = JSON.parse(line);
  if (q.op === 'cancel') { cancelled.add(q.target); return; }
  queue = queue.then(async () => {
    try {
      if (q.op !== 'devices' && fs.existsSync(path.join(ROOT, 'unplugged'))) fail('EGONE', 'The phone does not answer. Unlock it, choose "File transfer" for USB on it and check the cable.');
      say({ n: q.n, ok: true, ...((await ops[q.op](q)) || {}) });
    } catch (e) { say({ n: q.n, error: e.message, code: e.code }); }
  });
});
process.stdin.on('end', () => process.exit(0));
