'use strict';
// In the finished program the sources lie in app.asar. A process that treats .asar files as plain files (noAsar) must have loaded its own code before.
const { it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { fork } = require('child_process');
const { folder } = require('./helpers/files');

const MAIN = path.join(__dirname, '..', 'src', 'main');
for (const [file, question, good] of [
  ['facemap-proc.js', (d) => ({ n: 1, cmd: 'load', dir: path.join(d, 'map') }), (m) => m.photos === 0 && !m.error],
  ['diskmap-proc.js', () => ({ n: 1, cmd: 'nothing' }), (m) => m.n === 1],
]) {
  it(`${file} starts from inside of app.asar`, async () => {
    const d = folder({}), asar = path.join(d, 'app.asar');
    await require('@electron/asar').createPackage(MAIN, asar);
    const c = fork(path.join(asar, file), [], { execPath: require('electron'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    let err = '';
    c.stderr.on('data', (x) => { err += x; });
    try {
      const m = await new Promise((ok, no) => { c.on('message', ok); c.on('exit', () => no(new Error('the process ended: ' + err.slice(0, 600)))); c.send(question(d)); });
      assert.ok(good(m), JSON.stringify(m));
    } finally { c.removeAllListeners('exit'); c.kill(); }
  });
}
