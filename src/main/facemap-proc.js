'use strict';
// The process of the map of the faces: { n, cmd, ... } in, { n, ...answer } out (faces.js asks).
const { FaceMap } = require('./facemap');
process.noAsar = true; // an .asar is a file like any other here. Only after the line above: this code itself lies in app.asar

const port = process.parentPort || { on: (_e, f) => process.on('message', (data) => f({ data })), postMessage: (m) => process.send(m) };
let map = null, halt = false;

const COMMANDS = {
  load: async ({ dir }) => { map = await new FaceMap(dir).load(); if (map.stale) { await map.tidy(); map.regroup(); await map.save(); } return { damaged: map.damaged, ...map.counts() }; },
  look: async ({ folders }) => { halt = false; const r = await map.look(folders, () => halt); await map.save(); return r; },
  halt: () => { halt = true; return {}; },
  add: ({ photo }) => { map.add(photo); return {}; },
  save: async () => { await map.save(); return {}; },
  group: async ({ limits }) => { await map.tidy(); map.regroup(limits); await map.save(); return map.counts(); },
  counts: () => map.counts(),
  list: () => map.list(),
  one: ({ key, from, count }) => map.one(key, from, count),
  names: () => ({ names: map.names() }),
  photos: ({ key }) => map.photos(key),
  name: ({ key, name }) => map.name(key, name),
  merge: ({ keys }) => map.merge(keys),
  move: ({ key, ids, name }) => map.move(key, ids, name),
  undo: () => ({ ok: map.undo() }),
};
const CHANGES = new Set(['name', 'merge', 'move', 'undo']);

// one command after the other, but "halt" at once
let chain = Promise.resolve();
port.on('message', ({ data: { n, cmd, ...q } }) => {
  const run = async () => {
    let r;
    try { r = COMMANDS[cmd] ? await COMMANDS[cmd](q) : { error: 'unknown' }; if (CHANGES.has(cmd)) await map.save(); } catch (e) { r = { error: e.message }; }
    port.postMessage({ n, ...r });
  };
  if (cmd === 'halt') run(); else chain = chain.then(run);
});
