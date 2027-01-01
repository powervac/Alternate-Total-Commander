'use strict';
// The process of the Disk Usage Map: { n, cmd, ... } in, { n, ...answer } out (diskmapwin.js asks).
const fs = require('fs');
const { DiskMap } = require('./diskmap');

const port = process.parentPort || { on: (_e, f) => process.on('message', (data) => f({ data })), postMessage: (m) => process.send(m) };
let map = null;

const COMMANDS = {
  start: ({ roots }) => { const missing = roots.find((r) => !fs.existsSync(r)); if (missing) return { missing }; if (map) map.stop(); map = new DiskMap(roots); map.run(); return { ok: true }; },
  stop: () => { if (map) map.stop(); return { ok: true }; },
  view: (q) => (map ? map.view(q) : { none: true }),
  info: ({ node }) => ({ info: map && map.info(node) }),
  gone: ({ node }) => ({ ok: !!map && map.gone(node) }),
};

port.on('message', ({ data: { n, cmd, ...q } }) => {
  try { port.postMessage({ n, ...COMMANDS[cmd](q) }); } catch (e) { port.postMessage({ n, error: e.message }); }
});
