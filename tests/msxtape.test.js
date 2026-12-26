'use strict';
// Cassettes of the MSX plugin: the command for the first program and the BIOS that has it on F1.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'plugins', 'msx', 'tape.js'), 'utf8') + '\n;globalThis.api = { tapeCommands, biosWithCommands, isMsxDisk, isDiskRom, machineIni, basicTape };', box);
const { tapeCommands, biosWithCommands, isMsxDisk, isDiskRom, machineIni, basicTape } = box.api;
const HEAD = [0x1f, 0xa6, 0xde, 0xba, 0xcc, 0x13, 0x7d, 0x74];
const tape = (t) => { const r = tapeCommands(new Uint8Array([...HEAD, ...Array(10).fill(t), ...Buffer.from('NAME  ')])); return r && [...r]; };

test('the command of a tape', () => {
  assert.deepStrictEqual(tape(0xea), ['RUN"CAS:"\r']);
  assert.deepStrictEqual(tape(0xd0), ['BLOAD"CAS:",R\r']);
  assert.deepStrictEqual(tape(0xd3), ['CLOAD\r', 'RUN\r']);
  assert.strictEqual(tapeCommands(new Uint8Array(100)), null);
});

test('the BIOS gets the commands on its keys, everything else stays', () => {
  const rom = new Uint8Array(32768).fill(0xaa);
  rom.set(Buffer.from('color '.padEnd(16, '\0') + 'auto '.padEnd(16, '\0') + 'goto '.padEnd(16, '\0')), 0x13a9);
  const out = Buffer.from(biosWithCommands(rom, ['CLOAD\r', 'RUN\r']));
  assert.strictEqual(out.subarray(0x13a9, 0x13a9 + 48).toString(), 'CLOAD\r'.padEnd(16, '\0') + 'RUN\r'.padEnd(16, '\0') + 'goto '.padEnd(16, '\0'));
  assert.ok(out.subarray(0, 0x13a9).every((x) => x === 0xaa) && rom[0x13a9] === 0x63);
  assert.strictEqual(biosWithCommands(new Uint8Array(32768), ['x']), null);
  assert.strictEqual(biosWithCommands(rom.slice(0, 16384), ['x']), null);
});

test('disks: only those of the MSX, the machine gets the disk ROM', () => {
  const disk = new Uint8Array(737280);
  assert.ok(isMsxDisk(disk));
  disk.set(Buffer.from('MV - CPCEMU'));
  assert.ok(!isMsxDisk(disk) && !isMsxDisk(new Uint8Array(1000)));
  assert.ok(isDiskRom(Uint8Array.from({ length: 16384 }, (_, i) => [0x41, 0x42][i] || 0)) && !isDiskRom(new Uint8Array(16384)));
  assert.match(machineIni(true), /slot 3=1[^]*3 1 2 2 21 "Machines\/MSX\/disk.rom"/);
  assert.doesNotMatch(machineIni(false), /disk|slot 3=1/);
});

test('a BASIC program becomes a tape', () => {
  const text = Buffer.from(basicTape(Buffer.from('10 PRINT 1\n20 END' + ' '.repeat(300))));
  assert.deepStrictEqual([...tapeCommands(text)], ['RUN"CAS:"\r']);
  assert.strictEqual(text.length, 24 + 2 * 264);
  assert.strictEqual(text.subarray(32, 44).toString(), '10 PRINT 1\r\n');
  assert.strictEqual(text[text.length - 1], 0x1a);
  assert.strictEqual(basicTape(Buffer.from('1'.repeat(254))).length, 24 + 2 * 264); // the end mark needs a place
  const short = Buffer.from(basicTape(Buffer.from([0xff, 7, 0x80, 10, 0, 0x81, 0, 0, 0])));
  assert.deepStrictEqual([...tapeCommands(short)], ['CLOAD\r', 'RUN\r']);
  assert.deepStrictEqual([...short.subarray(32)], [7, 0x80, 10, 0, 0x81, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('.bas: only BASIC with line numbers belongs to the MSX', async (t) => {
  const { isMsxBasic } = require('../src/main/pluginrun');
  const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'bas-')), 'a.bas');
  t.after(() => fs.rmSync(path.dirname(f), { recursive: true, force: true }));
  const is = (x) => { fs.writeFileSync(f, x); return isMsxBasic(f); };
  assert.strictEqual(await is('10 CLS\r\n\r\n20 GOTO 10\r\n'), true);
  assert.strictEqual(await is(Buffer.from([0xff, 7, 0x80, 10, 0, 0x81, 0])), true);
  assert.strictEqual(await is('DECLARE SUB a ()\r\nCLS\r\n'), false);
  assert.strictEqual(await is('Attribute VB_Name = "Module1"\n'), false);
  assert.strictEqual(await is(''), false);
});
