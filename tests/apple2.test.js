'use strict';
// The Apple II plugin: the page with its own ROM runs in a vm without a window; the disks are made here
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = path.join(__dirname, '..', 'plugins', 'apple2');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

function page(files) {
  const context = () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData() {}, drawImage() {}, clearRect() {}, fillRect() {} });
  const element = () => ({ style: {}, classList: { add() {}, remove() {} }, getContext: context, addEventListener() {}, focus() {}, width: 592, height: 416 });
  const elements = {};
  const w = { console: { log() {}, info() {}, debug() {}, error() {}, warn() {} }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, addEventListener() {}, innerWidth: 800, innerHeight: 600,
    atob, btoa, TextDecoder, TextEncoder, URL, navigator: { getGamepads: () => [] }, location: { href: 'emu://apple2/', search: '', hash: '' }, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { getElementById: (id) => (elements[id] = elements[id] || element()), createElement: element, querySelector: () => null, addEventListener() {} },
    fetch: async (u) => ({ ok: !!files[u], arrayBuffer: async () => files[u].buffer.slice(files[u].byteOffset, files[u].byteOffset + files[u].byteLength) }) };
  w.window = w.self = w.globalThis = w;
  vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(DIR, '..', 'state.js'), 'utf8'), w);
  vm.runInContext(read('rom.js'), w);
  vm.runInContext(read('apple2.js'), w);
  vm.runInContext(/<script>([\s\S]*)<\/script>/.exec(read('index.html'))[1], w);
  return { w, text: () => elements.msg.textContent };
}
async function start(name, data, bios) {
  const { w, text } = page({ disk: data, bios });
  await w.openInEmulator({ files: [{ name, url: 'disk' }], bios: bios ? 'bios' : null });
  return { w, text, apple: w.__apple, run: (cycles) => { for (let i = 0; i < cycles; i += 20000) w.__apple.cpu.stepCycles(20000); },
    line: (row) => { const at = 0x400 + ((row & 7) << 7) + (row >> 3) * 40; let s = ''; for (let i = 0; i < 40; i++) s += String.fromCharCode(w.__apple.cpu.read((at + i) >> 8, (at + i) & 255) & 0x7f); return s.trimEnd(); } };
}
const high = (s) => [...s].map((c) => c.charCodeAt(0) | 0x80);

/** starts itself, asks the controller for one more sector (5 of track 0) and prints what is in it */
function dosDisk(message) {
  const d = Buffer.alloc(143360);
  Buffer.from('01a527c909d009a905853d4c5cc6eaea2058fca000b90009f00620edfdc8d0f54c2008', 'hex').copy(d);
  Buffer.from([...high(message), 0]).copy(d, 0x500);
  return d;
}

test('a disk that starts itself runs with our own ROM, also when it reads more through the controller', async () => {
  const a = await start('game.dsk', dosDisk('HELLO, DISK'));
  a.run(6e6);
  assert.equal(a.line(0), 'HELLO, DISK');
  assert.equal((await a.w.emuChanges()).length, 0);
});

test('new lines, the lower edge of the window and scrolling', async () => {
  const a = await start('game.do', dosDisk(Array.from({ length: 30 }, (_, i) => 'L' + i).join('\r')));
  a.run(8e6);
  assert.equal(a.line(0), 'L6');
  assert.equal(a.line(8), 'L14');
  assert.equal(a.line(23), 'L29');
});

test('a program that needs BASIC says which ROM is missing', async () => {
  const d = dosDisk('');
  Buffer.from('014c00e0', 'hex').copy(d);
  const a = await start('basic.dsk', d);
  a.run(6e6);
  assert.match(a.line(2), /NEEDS THE ROM OF AN$/);
  assert.match(a.line(3), /BASIC/);
});

test('a ProDOS disk in the order of DOS 3.3 is a hard disk; what is written comes back in the same order', async () => {
  const PAIRS = [[0, 14], [13, 12], [11, 10], [9, 8], [7, 6], [5, 4], [3, 2], [1, 15]];
  const d = Buffer.alloc(143360);
  // writes the page 0800 and the next one to block 5
  const code = [0x01, 0xa9, 2, 0x85, 0x42, 0xa9, 0x70, 0x85, 0x43, 0xa9, 0, 0x85, 0x44, 0xa9, 8, 0x85, 0x45, 0xa9, 5, 0x85, 0x46, 0xa9, 0, 0x85, 0x47, 0xad, 0xff, 0xc7, 0x8d, 0x20, 0x08, 0x20, 0x00, 0xc7, 0x4c, 0x22, 0x08];
  Buffer.from(code).copy(d);
  const at = 11 * 256; // block 2, first half
  d[at + 4] = 0xf4; d[at + 0x23] = 0x27; d[at + 0x24] = 0x0d;
  const a = await start('volume.dsk', d);
  for (let i = 0; i < 100; i++) { a.run(40000); await new Promise((r) => setImmediate(r)); } // the card for hard disks is asynchronous
  const [f] = await a.w.emuChanges();
  assert.ok(f, 'nothing was written');
  assert.equal(f.name, 'volume.dsk');
  assert.equal(f.data.length, d.length);
  const now = Buffer.from(f.data), sector = PAIRS[5][0] * 256;
  assert.deepEqual([...now.subarray(sector + 0, sector + 28)], code.slice(0, 28));
  now.fill(0, sector, sector + 256); now.fill(0, PAIRS[5][1] * 256, PAIRS[5][1] * 256 + 256);
  assert.ok(now.equals(d), 'another part of the disk has changed');
});

test('files that are not what they should be', async () => {
  assert.match((await start('a.dsk', dosDisk(''), Buffer.alloc(12288))).text(), /not the one of an Apple II/);
  assert.match((await start('a.dsk', dosDisk(''), Buffer.alloc(100))).text(), /not the one of an Apple II/);
  assert.match((await start('a.2mg', Buffer.alloc(200))).text(), /damaged/);
});

test('a .2mg keeps its header', async () => {
  const head = Buffer.alloc(64);
  head.write('2IMG'); head.writeUInt16LE(64, 8); head.writeUInt32LE(64, 24); head.writeUInt32LE(143360, 28);
  const a = await start('game.2mg', Buffer.concat([head, dosDisk('FROM 2MG')]));
  a.run(6e6);
  assert.equal(a.line(0), 'FROM 2MG');
});
