'use strict';
// The line typed into the Terminal window of an update on a Mac: the closing script runs only after a good install.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { folder } = require('./helpers/files');
const { windowLine, openArgs } = require('../src/main/macupdate');

describe('the Terminal window of an update', { skip: process.platform === 'win32' && 'no sh' }, () => {
  it('is closed after a good install only, also from a folder with odd signs', () => {
    const dir = path.join(folder(), "it's a dir");
    fs.mkdirSync(dir);
    const good = windowLine('true', dir), bad = windowLine('false', dir), file = path.join(dir, 'close-update-window.sh');
    assert.strictEqual(spawnSync('sh', ['-n', file]).status, 0, 'the script has no syntax error');
    fs.writeFileSync(file, 'echo closing');
    assert.strictEqual(String(spawnSync('sh', ['-c', good]).stdout), 'closing\n');
    assert.strictEqual(String(spawnSync('sh', ['-c', bad + '; echo stays']).stdout), 'stays\n');
  });
  it('without the script the update runs all the same', () => {
    assert.strictEqual(windowLine('curl x | bash', path.join(folder(), 'none')), 'curl x | bash');
  });
  it('quotes and backslashes survive AppleScript', () => {
    assert.strictEqual(openArgs('a "b" \\c')[3], 'tell application "Terminal" to do script "a \\"b\\" \\\\c"');
  });
});
