'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isSegaRom } = require('../src/main/pluginrun');

test('.md: a game of the Mega Drive is told from a text', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sega-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, 'x.md');
  const is = (size, ...parts) => { const b = Buffer.alloc(size); for (const [at, s] of parts) b.write(s, at, 'latin1'); fs.writeFileSync(f, b); return isSegaRom(f); };
  assert.strictEqual(await is(0x20000, [0x100, 'SEGA MEGA DRIVE ']), true);
  assert.strictEqual(await is(0x20000, [0x100, ' SEGA GENESIS   ']), true);
  assert.strictEqual(await is(0x20000, [0, 'SEGADISCSYSTEM  '], [0x100, 'SEGA MEGA DRIVE ']), false, 'the disc of a Mega CD');
  assert.strictEqual(await is(0x20000, [0x102, 'SEGA']), false);
  assert.strictEqual(await is(0x1000001, [0x100, 'SEGA MEGA DRIVE ']), false, 'larger than any cartridge');
  assert.strictEqual(await is(0x105, [0x100, 'SEGA']), false, 'cut off');
  assert.strictEqual(await is(0), false);
  fs.writeFileSync(f, '# SEGA\n' + 'A text about SEGA MEGA DRIVE. '.repeat(40));
  assert.strictEqual(await isSegaRom(f), false);
});
