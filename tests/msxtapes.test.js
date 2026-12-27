'use strict';
// Games on several cassettes or sides (plugins/msx/tapes.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = vm.createContext({});
vm.runInContext(['tape', 'basic', 'tapes'].map((f) => fs.readFileSync(path.join(__dirname, '../plugins/msx', f + '.js'), 'utf8').replace("'use strict';", '')).join('\n') +
  '\n;globalThis.api = { tapeSet, tapeParts, joinTapes, splitTape, tapeOf, tapeBlocks, tapeForOurs, tapeBack };', box);
const { tapeSet, tapeParts, joinTapes, splitTape, tapeOf, tapeBlocks, tapeForOurs, tapeBack } = box.api;
const b = (...x) => Uint8Array.from(x.flat());
const name = (kind, n) => b(Array(10).fill(kind), [...n.padEnd(6)].map((c) => c.charCodeAt(0)));
const A = tapeOf([name(0xd0, 'GAME'), b(1, 2, 3, 4, 5, 6, 7, 8, 9)]), B = tapeOf([b(9, 9, 9), b(7, 7, 7, 7)]);
const names = (l) => [...l].map((x) => x.name);

test('the sides of a game are found by their names', () => {
  const all = ['Game (Side B).cas', 'Other (Side B).cas', 'Game (Side A).cas', 'Game.cas', 'Game (Side C).cas'];
  assert.deepStrictEqual([...tapeSet('Game (Side A).cas', all)], ['Game (Side A).cas', 'Game (Side B).cas', 'Game (Side C).cas']);
  assert.deepStrictEqual([...tapeSet('X (Tape 2 of 2)(Side A).cas', ['X (Tape 1 of 2)(Side B).cas', 'X (Tape 1 of 2)(Side A).cas'])], ['X (Tape 1 of 2)(Side A).cas', 'X (Tape 1 of 2)(Side B).cas', 'X (Tape 2 of 2)(Side A).cas']);
  assert.deepStrictEqual([...tapeSet('Game.cas', all)], ['Game.cas']);
  assert.deepStrictEqual([...tapeSet('Outside Air.cas', ['Outside Bar.cas'])], ['Outside Air.cas']);
});
test('a side with only data starts with the side before it, unless the game waits for it', () => {
  const list = [{ name: 'a', data: A }, { name: 'b', data: B }];
  assert.deepStrictEqual(names(tapeParts(list, 'a')), ['a', 'b']);
  assert.deepStrictEqual(names(tapeParts(list, 'b')), ['a', 'b']);
  assert.deepStrictEqual(names(tapeParts(list, 'b', false)), ['b']);
  assert.deepStrictEqual(names(tapeParts([{ name: 'a', data: A }, { name: 'b', data: A }], 'b')), ['b']); // the same on both sides
  assert.deepStrictEqual(names(tapeParts([{ name: 'a', data: A }, { name: 'b', data: b(1, 2, 3) }], 'a')), ['a']); // a cassette of another computer
});
test('what is written goes to its side', () => {
  const parts = [{ name: 'a', data: A.slice(0, -1) }, { name: 'b', data: B }], all = joinTapes(parts);
  assert.strictEqual(tapeBlocks(all).length, 4);
  assert.deepStrictEqual(names(splitTape(parts, all)), []);
  const blocks = tapeBlocks(all).map((x) => x.slice());
  blocks[2][0] = 42;
  const one = splitTape(parts, tapeOf(blocks));
  assert.deepStrictEqual(names(one), ['b']);
  assert.strictEqual(tapeBlocks(one[0].data)[0][0], 42);
  blocks[1][0] = 43;
  assert.deepStrictEqual(names(splitTape(parts, tapeOf(blocks))), ['a', 'b']);
  assert.deepStrictEqual(names(splitTape(parts, tapeOf([...tapeBlocks(all), b(5, 5)]))), ['b']); // behind the end
});
test('data behind a program that is text stays on the tape', () => {
  const text = new Uint8Array(256).fill(0x1a);
  text.set([...'10 PRINT 1\r\n'].map((c) => c.charCodeAt(0)));
  const tape = joinTapes([{ name: 'a', data: tapeOf([name(0xea, 'PROG'), text]) }, { name: 'b', data: B }]);
  const ours = tapeBlocks(tapeForOurs(tape));
  assert.strictEqual(ours[0][0], 0xd3); // in the short form
  assert.strictEqual(ours.length, 4);
  assert.deepStrictEqual([...ours[2].subarray(0, 3)], [9, 9, 9]);
  assert.strictEqual(Buffer.compare(Buffer.from(tapeBack(tape, tapeForOurs(tape))), Buffer.from(tape)), 0);
});
