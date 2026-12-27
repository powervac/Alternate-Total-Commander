'use strict';
// The state of the Atari 800XL (plugins/atari8): saved, brought back, also in a computer that was just switched on.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '../plugins/atari8');
const code = fs.readFileSync(path.join(dir, 'atari800.js'), 'utf8');
/** a computer without a disk: BASIC */
function computer() {
  return new Promise((ok, no) => {
    const Module = { wasmBinary: fs.readFileSync(path.join(dir, 'atari800.wasm')), print() {}, printErr() {}, onAbort: no };
    Module.onRuntimeInitialized = () => {
      Module.FS.mkdir('/system');
      Module.ccall('a8_option', null, ['string', 'string'], ['atari800_internalbasic', 'enabled']);
      if (!Module.ccall('a8_start', 'number', ['string'], [''])) no(new Error('no start')); else ok(Module);
    };
    new Function('Module', 'require', '__dirname', '__filename', code)(Module, require, dir, path.join(dir, 'atari800.js'));
  });
}
const run = (m, n) => { for (let i = 0; i < n; i++) m._a8_frame(); };
const type = (m, text) => { for (const c of text) { const k = c === '\n' ? 13 : c.charCodeAt(0); m._a8_key(k, 1); run(m, 4); m._a8_key(k, 0); run(m, 4); } };
const picture = (m) => { const at = m._a8_picture(); return Buffer.from(m.HEAPU8.slice(at, at + m._a8_width() * m._a8_height() * 4)); };
const save = (m) => { const n = m._a8_save(); assert.ok(n > 65536); return m.HEAPU8.slice(m._a8_state(), m._a8_state() + n); };
const load = (m, s) => { m._a8_room(s.length); m.HEAPU8.set(s, m._a8_state()); return m._a8_load(); };

test('Atari 800XL: the state comes back, also in another computer', async () => {
  const a = await computer();
  run(a, 200);
  const empty = picture(a);
  type(a, 'a=7\n'); run(a, 60);
  const s = save(a);
  type(a, 'print a+1\n'); run(a, 60);
  const answer = picture(a);
  assert.ok(!answer.equals(empty));
  type(a, 'a=1\nprint 5\n'); run(a, 60);
  assert.ok(!picture(a).equals(answer));
  assert.ok(load(a, s));
  type(a, 'print a+1\n'); run(a, 60);
  assert.ok(picture(a).equals(answer), 'the same computer');
  const b = await computer();
  run(b, 100);
  assert.ok(load(b, s));
  type(b, 'print a+1\n'); run(b, 60);
  assert.ok(picture(b).equals(answer), 'a new computer');
});
test('Atari 800XL: something else is not taken for a state', async () => {
  const a = await computer();
  run(a, 50);
  assert.ok(!load(a, new Uint8Array(70000)));
  assert.ok(!a._a8_room(0) || !a._a8_load());
});
