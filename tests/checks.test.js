'use strict';
// checks.json of the download site: the checksums shown to the visitors must always belong to the files that are there.
const test = require('node:test');
const assert = require('node:assert');
const { makeChecks, FILES } = require('../tools/checks');

const WIN = FILES[0][0];
const LINUX = FILES[3][0];
const built = (name, sha, size = 10) => ({ [name]: { sha, size } });

test('a first file: one entry with its checksum and version', () => {
  const c = makeChecks(null, built(WIN, 'a'), '1.0.1');
  assert.strictEqual(c.version, '1.0.1');
  assert.deepStrictEqual(c.files.map((f) => [f.name, f.sha256, f.size, f.version]), [[WIN, 'a', 10, '1.0.1']]);
});

test('a system that was not built keeps its file and its own version', () => {
  const old = makeChecks(null, { ...built(WIN, 'a'), ...built(LINUX, 'l') }, '1.0.1');
  const c = makeChecks(old, built(WIN, 'b'), '1.0.2');
  assert.deepStrictEqual(c.files.map((f) => [f.name, f.sha256, f.version]), [[WIN, 'b', '1.0.2'], [LINUX, 'l', '1.0.1']]);
});

test('a scan result is kept only for exactly the same file', () => {
  const old = makeChecks(null, built(WIN, 'a'), '1.0.1');
  old.files[0].vt = { detections: 0, engines: 70, date: '2026-01-01' };
  assert.ok(makeChecks(old, built(WIN, 'a'), '1.0.2').files[0].vt);
  assert.strictEqual(makeChecks(old, built(WIN, 'b'), '1.0.2').files[0].vt, undefined);
});
