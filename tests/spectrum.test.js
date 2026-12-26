'use strict';
// The page script of the ZX Spectrum plugin: .fdi and .hob files become .trd and .scl, which the emulator knows.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = { window: {}, document: { getElementById: () => null }, setInterval: () => 0, clearInterval() {}, setTimeout, console };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'plugins', 'next', 'commander.js'), 'utf8') + '\n;globalThis.api = { fdiToTrd, hobToScl };', box);
const { fdiToTrd, hobToScl } = box.api;

test('fdi -> trd: sectors go to their places in any order, wrong ones are left out', () => {
  const heads = 2, extra = 3, table = [];
  const track = (off, secs) => { table.push([off, 0, 0, 0, 0, 0, secs.length], ...secs); };
  track(0, [[0, 0, 2, 1, 0, 0, 0], [0, 0, 1, 1, 0, 0, 1]]); // sector 2, then 1
  track(0, []);
  const t2 = [0, 2, 0, 0, 0, 0, 2]; // offset 512
  table.push(t2, [1, 0, 16, 1, 0, 0, 0], [1, 0, 17, 1, 0, 0, 1]);
  track(0, []);
  const head = Buffer.alloc(14);
  head.write('FDI');
  head.writeUInt16LE(2, 4);
  head.writeUInt16LE(heads, 6);
  head.writeUInt16LE(extra, 12);
  const t = Buffer.from(table.flat());
  head.writeUInt16LE(14 + extra + t.length, 10);
  const data = Buffer.concat([1, 2, 3, 4].map((x) => Buffer.alloc(256, x)));
  const trd = fdiToTrd(new Uint8Array(Buffer.concat([head, Buffer.alloc(extra), t, data])));
  assert.strictEqual(trd.length, 655360);
  assert.deepStrictEqual([trd[0], trd[255], trd[256], trd[511], trd[512]], [2, 2, 1, 1, 0]);
  assert.deepStrictEqual([trd[(2 * 16 + 15) * 256], trd[(2 * 16 + 16) * 256]], [3, 0]);
  assert.throws(() => fdiToTrd(new Uint8Array(20)), /not an FDI/);
});

test('hob -> scl: header, data and checksum', () => {
  const hob = Buffer.concat([Buffer.from('name    C'), Buffer.from([0, 0x80, 0x10, 0, 0, 1, 9, 9]), Buffer.alloc(256, 7)]);
  const scl = Buffer.from(hobToScl(new Uint8Array(hob)));
  assert.strictEqual(scl.subarray(0, 8).toString(), 'SINCLAIR');
  assert.strictEqual(scl.length, 9 + 14 + 256 + 4);
  assert.deepStrictEqual([scl[8], scl.subarray(9, 18).toString(), scl[22], scl[23]], [1, 'name    C', 1, 7]);
  let sum = 0;
  for (const x of scl.subarray(0, -4)) sum += x;
  assert.strictEqual(scl.readUInt32LE(scl.length - 4), sum);
});
