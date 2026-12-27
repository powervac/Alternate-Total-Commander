'use strict';
// Which zip files are taken for arcade games (src/main/arcade.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yazl = require('yazl');
const { isArcade, isArcadeSet } = require('../src/main/arcade');

const set = (...l) => l.map(([name, size]) => ({ name, size }));
const GAME = set(['a-3e-.bin', 8192], ['a-4d-c.bin', 16384], ['b-1l-.bin', 256], ['b-5f-.bin', 32]);

test('a set of chips is a game', () => {
  assert.strictEqual(isArcadeSet('kungfum.zip', GAME), true);
  assert.strictEqual(isArcadeSet('1942.ZIP', set(['srb-03.m3', 16384], ['sb-5.e8', 256])), true);
  assert.strictEqual(isArcadeSet('game.zip', [...GAME.slice(0, 3), { name: 'pal16l8.1a', size: 260 }]), true); // some chips have another size
  // a newer set (Cadillacs and Dinosaurs): 17 big chips and 11 tiny files of the logic chips
  const dino = [...Array.from({ length: 17 }, (_, i) => ({ name: `cd-${i}m.3a`, size: 524288 })), ...Array.from({ length: 11 }, (_, i) => ({ name: `bprg${i}.11d`, size: 279 }))];
  assert.strictEqual(isArcadeSet('dino.zip', dino), true);
  assert.strictEqual(isArcadeSet('sf2.zip', set(['a.1', 393216], ['b.2', 6144])), true); // several chips in one file
});

test('TorrentZip archives: one chip is enough, tiny files do not count', () => {
  assert.strictEqual(isArcadeSet('puckmod.zip', GAME.slice(0, 1), true), true);
  assert.strictEqual(isArcadeSet('small.zip', set(['a.1', 256], ['pal.2', 279], ['pal.3', 260]), true), true);
  assert.strictEqual(isArcadeSet('small.zip', set(['a.1', 256], ['pal.2', 279], ['pal.3', 260])), false);
  assert.strictEqual(isArcadeSet('small.zip', set(['pal.2', 279]), true), false);
  assert.strictEqual(isArcadeSet('small.zip', set(['a.1', 8192], ['b.2', 100001]), true), false);
  assert.strictEqual(isArcadeSet('a game.zip', GAME, true), false);
});

test('ordinary archives are not', () => {
  assert.strictEqual(isArcadeSet('My photos.zip', GAME), false);
  assert.strictEqual(isArcadeSet('averylongnameofafile.zip', GAME), false);
  assert.strictEqual(isArcadeSet('kungfum.7z', GAME), false);
  assert.strictEqual(isArcadeSet('kungfum.zip', [...GAME, { name: 'readme.txt', size: 1024 }]), false);
  assert.strictEqual(isArcadeSet('kungfum.zip', [...GAME, { name: 'sound/a.bin', size: 1024 }]), false);
  assert.strictEqual(isArcadeSet('kungfum.zip', GAME.slice(0, 1)), false);
  assert.strictEqual(isArcadeSet('kungfum.zip', []), false);
  assert.strictEqual(isArcadeSet('data.zip', set(['a.bin', 1000], ['b.bin', 8192], ['c.bin', 777], ['d.bin', 256])), false);
  assert.strictEqual(isArcadeSet('small.zip', set(['a.bin', 16], ['b.bin', 0])), false);
  assert.strictEqual(isArcadeSet('games.zip', set(['tetris.gb', 32768], ['mario.gb', 65536])), false);
  assert.strictEqual(isArcadeSet('many.zip', Array.from({ length: 401 }, (_, i) => ({ name: 'r' + i, size: 256 }))), false);
});

test('the directory of a real zip is read; a broken file is no game', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = (name, files) => new Promise((ok) => {
    const z = new yazl.ZipFile(), f = path.join(dir, name);
    for (const [n, size] of files) z.addBuffer(Buffer.alloc(size, 7), n);
    z.end();
    z.outputStream.pipe(fs.createWriteStream(f)).on('close', () => ok(f));
  });
  assert.strictEqual(await isArcade(await make('pac.zip', [['pac.5e', 4096], ['82s.7f', 32]])), true);
  assert.strictEqual(await isArcade(await make('docs.zip', [['pac.5e', 4096], ['a.txt', 32]])), false);
  assert.strictEqual(await isArcade(await make('two words.zip', [['pac.5e', 4096], ['82s.7f', 32]])), false);
  const bad = path.join(dir, 'bad.zip');
  fs.writeFileSync(bad, 'no zip');
  assert.strictEqual(await isArcade(bad), false);
  assert.strictEqual(await isArcade(path.join(dir, 'none.zip')), false);
});
