'use strict';
// The process that renders chip music (src/main/aymusic-proc.js) with a port that is only an object here.
const test = require('node:test');
const assert = require('node:assert');
const { build, rng } = require('./helpers/aymodules.js');

test('a track comes back as a WAV with its title; errors come back as text', () => {
  let ask; const got = [];
  process.parentPort = { on: (_n, f) => { ask = f; }, postMessage: (m) => got.push(m) };
  require('../src/main/aymusic-proc.js');
  const send = (bytes, ext, maxSeconds = 2) => { ask({ data: { bytes, ext, maxSeconds } }); return got.pop(); };
  const r = send(build.pt3(rng(1)), 'pt3');
  assert.deepStrictEqual([r.title, r.seconds, r.wav.toString('latin1', 0, 4), r.wav.length], ['Title - Author', 2, 'RIFF', 44 + 2 * 44100 * 4]);
  assert.match(r.format, /PT3/);
  assert.match(send(new Uint8Array(3), 'pt3').error, /PT3/);
  assert.match(send(new Uint8Array(3), 'mp3').error, /Unknown format/);
  assert.match(send(build.pt3(rng(1), { tune: [[], [], []] }), 'pt3').error, /no music/);
});
