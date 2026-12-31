'use strict';
// The boot block of an Amiga disk for the free ROM (plugins/ejs/amigaboot.js): what is changed, and what is left alone.
const test = require('node:test');
const assert = require('node:assert');
const { amigaBoot } = require('../plugins/ejs/amigaboot.js');

function disk(code, more = {}) {
  const d = Buffer.alloc(901120);
  d.write('DOS'); Buffer.from(code, 'hex').copy(d, 12);
  for (const [at, v] of Object.entries(more)) d[at] = v;
  return seal(d);
}
const total = (d) => { let s = 0; for (let i = 0; i < 1024; i += 4) { s += d.readUInt32BE(i); if (s > 0xffffffff) s = (s & 0xffffffff) + 1 >>> 0; } return s >>> 0; };
function seal(d) { d.writeUInt32BE(0, 4); d.writeUInt32BE(~total(d) >>> 0, 4); return d; }

test('the boot program is called from the end of its block, with its registers kept', () => {
  const was = disk('2449223c000000024e75'), before = Buffer.from(was), now = Buffer.from(amigaBoot(new Uint8Array(was)));
  assert.deepStrictEqual(was, before);
  assert.strictEqual(total(now), 0xffffffff); // the sum that the ROM checks
  assert.strictEqual(now.readUInt16BE(12), 0x6000);
  const at = 14 + now.readInt16BE(14);
  assert.strictEqual(now.toString('hex', at, at + 4), '48e7fffe');
  assert.strictEqual(at + 6 + now.readInt16BE(at + 6), 12);       // lea start(pc),a0
  assert.strictEqual(now.toString('hex', at + 10, at + 14), '2449223c'); // the first instruction, put back before it runs
  assert.strictEqual(now.readUInt16BE(at + 40), 0x6100);
  assert.strictEqual(at + 42 + now.readInt16BE(at + 42), 12);     // bsr.w start
  assert.strictEqual(now.toString('hex', 1022, 1024), '4e75');
  assert.deepStrictEqual(now.subarray(16, at), was.subarray(16, at));
  assert.deepStrictEqual(now.subarray(1024), was.subarray(1024));
});

test('KickSlopStart: the period of the sound channels is set, the caches are left alone', () => {
  const was = disk('2449223c000000024e75'), now = Buffer.from(amigaBoot(new Uint8Array(was), true)), at = 14 + now.readInt16BE(14), code = now.toString('hex', at);
  assert.strictEqual(total(now), 0xffffffff);
  assert.ok(code.includes('43f900dff0a6700332bc000443e9001051c8fff6') && !code.includes('4eaefd84'));
  const call = 1024 - 8; assert.strictEqual(now.readUInt16BE(call - 2), 0x6100); assert.strictEqual(call + now.readInt16BE(call), 12);
});

test('other disks stay as they are', () => {
  const same = (d) => assert.strictEqual(amigaBoot(d), d);
  same(new Uint8Array(100));
  same(new Uint8Array(901120));
  same(disk(''));                              // nothing to start
  same(disk('4e75', { 1000: 1 }));             // no room
  const bad = disk('4e75'); bad[5] ^= 1; same(bad); // the ROM does not start it
});
