'use strict';
// A module of the program loaded once more, as it would be on another system or with other programs beside it.
//   fresh('filetools.js', { platform: 'darwin', cp: { execFile } })  -> the exports; the modules that are loaded already stay as they are
//   child((c) => ...)  -> a process of the test for spawn: c.out('text'), c.err('text'), c.end(code), c.fail(message)
const path = require('path');
const cp = require('child_process');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

function fresh(name, { platform, cp: fake = {}, before } = {}) {
  const file = require.resolve(path.join(__dirname, '..', '..', 'src', 'main', name));
  const old = require.cache[file], real = {}, sys = process.platform;
  for (const [k, f] of Object.entries(fake)) { real[k] = cp[k]; cp[k] = f; }
  if (platform) Object.defineProperty(process, 'platform', { value: platform });
  delete require.cache[file];
  try { if (before) before(); return require(file); } finally {
    Object.assign(cp, real);
    Object.defineProperty(process, 'platform', { value: sys });
    if (old) require.cache[file] = old; else delete require.cache[file];
  }
}
/** the system seems to be another one while fn runs */
async function on(platform, fn) {
  const sys = process.platform;
  Object.defineProperty(process, 'platform', { value: platform });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', { value: sys }); }
}
function child(play) {
  const c = new EventEmitter();
  c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.stdin = new PassThrough(); c.stdin.resume();
  c.out = (t) => c.stdout.write(t); c.err = (t) => c.stderr.write(t);
  c.end = (code) => { c.stdout.end(); c.stderr.end(); c.stdout.resume(); c.stderr.resume(); setTimeout(() => c.emit('close', code), 5); };
  c.fail = (m) => c.emit('error', new Error(m)); c.kill = () => { c.killed = true; };
  setImmediate(() => play(c));
  return c;
}
module.exports = { fresh, on, child };
