'use strict';
// Disks of the MSX without AUTOEXEC.BAS: which program starts the game, and the disk of the user stays as it was (plugins/msx/diskstart.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = vm.createContext({});
vm.runInContext(['tape', 'basic', 'diskstart'].map((f) => fs.readFileSync(path.join(__dirname, '../plugins/msx', f + '.js'), 'utf8').replace("'use strict';", '')).join('\n') +
  '\n;globalThis.api = { newDisk, diskFiles, diskForOurs, diskBack, diskStart, withStart, withoutStart };', box);
const { newDisk, diskFiles, diskForOurs, diskBack, diskStart, withStart, withoutStart } = box.api;
const b = (s) => Uint8Array.from(Buffer.from(s, 'latin1'));
const disk = (files) => newDisk(Object.fromEntries(Object.entries(files).map(([n, s]) => [n, b(s)])));
const same = (x, y) => assert.strictEqual(Buffer.compare(Buffer.from(x), Buffer.from(y)), 0);

test('the program that starts the others is found', () => {
  const start = (files) => diskStart(disk(files)).start;
  assert.strictEqual(start({ 'GAME.BAS': '10 PRINT 1' }), 'GAME.BAS');
  assert.strictEqual(start({ 'PART2.BAS': '10 RUN"MAIN', 'MAIN.BAS': '10 RUN"PART2.BAS"', 'GO.BAS': '10 RUN "a:main.bas"\r\n' }), 'GO.BAS');
  assert.strictEqual(start({ 'X.BAS': '10 PRINT 1', 'Y.BAS': "1 'save\"AUTOEXEC.BAS\r\n10 PRINT 2" }), 'Y.BAS');
  assert.strictEqual(start({ 'X.BAS': '10 RUN"Y.BAS"', 'Y.BAS': '10 RUN"X.BAS"' }), '');
});
test('a disk that starts by itself is left alone, unrelated programs are a question', () => {
  assert.deepEqual({ ...diskStart(disk({ 'AUTOEXEC.BAS': '10 RUN"A"', 'A.BAS': '10 END' })), programs: 0 }, { ready: true, start: '', programs: 0 });
  assert.strictEqual(diskStart(disk({ 'MSXDOS.SYS': 'x', 'A.BAS': '10 END' })).ready, true);
  assert.strictEqual(diskStart(disk({ 'A.TXT': 'x' })).ready, false);
  const many = diskStart(disk({ 'ONE.BAS': '10 END', 'TWO.BAS': '10 RUN"SUB"', 'SUB.BAS': '10 END' }));
  assert.strictEqual(many.start, '');
  assert.deepEqual([...many.programs], ['TWO.BAS', 'ONE.BAS', 'SUB.BAS']);
});
test('the second name is only in the emulator', () => {
  const d = disk({ 'GAME.BAS': '10 PRINT 1:RUN"B"', 'B.BAS': '10 END', 'SCORE.DAT': '100' });
  const w = withStart(d, 'GAME.BAS'), f = diskFiles(w);
  same(f['AUTOEXEC.BAS'], f['GAME.BAS']);
  same(withoutStart(w), d);
  same(diskBack(d, withoutStart(withStart(diskForOurs(d), 'GAME.BAS'))), d);
  assert.strictEqual(withStart(d, 'NOT.BAS'), null);
  // a score that the game saved is kept
  const p = w.findIndex((x, i) => x === 0x31 && w[i + 1] === 0x30 && w[i + 2] === 0x30 && !w[i + 3]);
  w[p] = 0x39;
  assert.strictEqual(Buffer.from(diskFiles(withoutStart(w))['SCORE.DAT']).toString(), '900');
  assert.strictEqual(diskFiles(withoutStart(w))['AUTOEXEC.BAS'], undefined);
  // an AUTOEXEC.BAS of its own is no second name
  const own = disk({ 'AUTOEXEC.BAS': '10 END', 'A.BAS': '10 END' });
  same(withoutStart(own), own);
});
test('a full folder: the disk stays as it is', () => {
  const files = {};
  for (let i = 0; i < 112; i++) files[`F${i}.BAS`] = '10 END';
  assert.strictEqual(withStart(disk(files), 'F1.BAS'), null);
});
