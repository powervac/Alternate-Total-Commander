'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { uuidFor, uuidOffset, setUuid } = require('../tools/mac-uuid.js');

/** a small Mach-O header: one other command, then the UUID */
function macho() {
  const b = Buffer.alloc(100);
  b.writeUInt32LE(0xfeedfacf, 0); b.writeUInt32LE(2, 16);
  b.writeUInt32LE(0x19, 32); b.writeUInt32LE(16, 36);
  b.writeUInt32LE(0x1b, 48); b.writeUInt32LE(24, 52);
  return b;
}

test('the UUID is fixed for a name and differs between names', () => {
  assert.deepStrictEqual(uuidFor('a/Commander'), uuidFor('a/Commander'));
  assert.notDeepStrictEqual(uuidFor('a/Commander'), uuidFor('a/Commander Helper'));
});

test('only the 16 bytes of the UUID change', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uuid-')), file = path.join(dir, 'x');
  try {
    fs.writeFileSync(file, macho());
    setUuid(file, uuidFor('a'));
    const want = macho(); uuidFor('a').copy(want, 56);
    assert.deepStrictEqual(fs.readFileSync(file), want);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('a file that is not Mach-O or has no UUID stops the build', () => {
  assert.throws(() => uuidOffset(Buffer.alloc(64)), /Mach-O/);
  const b = macho(); b.writeUInt32LE(0x2, 48);
  assert.throws(() => uuidOffset(b), /no UUID/);
});
