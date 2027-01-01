'use strict';
// BIOS files and models of the emulator plugins: any file can be chosen, it is copied to the emulator; every model has its own.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { create } = require('../src/main/pluginbios');
const run = require('../src/main/pluginrun');
const read = (id) => require('../plugins/' + id + '/plugin.json');

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bios-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'old');
  fs.mkdirSync(legacy);
  const rom = path.join(root, 'any name.rom');
  fs.writeFileSync(rom, 'x');
  return { root, legacy, rom, make: () => create({ folder: (id) => path.join(root, 'emu', id), legacy }) };
}

test('one BIOS: chosen, copied to the emulator, taken away', async (t) => {
  const { root, legacy, rom, make } = setup(t);
  const nes = read('nes'), b = make();
  assert.deepStrictEqual(b.slots(nes), [{ name: 'disksys.rom', machine: 'Famicom Disk System', rom: 'BIOS', needed: true, file: '', original: '' }]);
  const game = path.join(root, 'game.fds');
  fs.writeFileSync(game, 'g');
  // a game that needs it: the error names the BIOS, so that the program can ask for the file
  assert.strictEqual((await run.open({ id: 'nes', file: game }, { plugins: { installed: () => nes, ready: () => true }, bios: b })).bios, 'disksys.rom');
  assert.throws(() => b.set(nes, 'disksys.rom', path.join(root, 'no.rom')), /not found/);
  assert.throws(() => b.set(nes, '../x', rom), /Unknown BIOS/);
  b.set(nes, 'disksys.rom', rom);
  fs.rmSync(rom); // the emulator has its own copy
  const own = path.join(root, 'emu', 'nes', 'user', 'bios', 'disksys.rom');
  assert.deepStrictEqual([make().slots(nes)[0].file, make().slots(nes)[0].original, b.pick(nes, 'a.FDS').file], [own, 'any name.rom', own]);
  assert.deepStrictEqual(b.pick(nes, 'a.nes'), { name: '', file: null, options: {} });
  b.set(nes, 'disksys.rom', '');
  fs.writeFileSync(path.join(legacy, 'disksys.rom'), 'y');
  assert.strictEqual(b.find('nes', 'disksys.rom'), null); // taken away stays away
  assert.ok(fs.existsSync(path.join(legacy, 'disksys.rom'))); // and the user's own file is not deleted
  assert.ok(create({ folder: (id) => path.join(root, 'other', id), legacy }).find('nes', 'disksys.rom')); // the folder of 0.1.952
});

test('Amiga: every model has its Kickstart; the model is set or comes from the name of the game', (t) => {
  const { rom, make } = setup(t);
  const m = read('amiga'), b = make();
  assert.deepStrictEqual(b.slots(m).map((x) => x.machine), ['Amiga 500', 'Amiga 500+', 'Amiga 600', 'Amiga 1200', 'Amiga 4000']);
  b.set(m, 'kick40068.A1200', rom);
  const model = (g) => { const p = b.pick(m, g); return [p.options.puae_model, !!p.file, p.options.puae_kickstart]; };
  assert.deepStrictEqual(model('Cabal (1989).adf'), ['A500', false, undefined]);
  assert.deepStrictEqual(model('Banshee (AGA).adf'), ['A1200', true, 'kick40068.A1200']);
  assert.deepStrictEqual(model('Magazine.adf'), ['A500', false, undefined]); // "aga" only as a word
  assert.deepStrictEqual(model('disk.hdf'), ['A1200', true, 'kick40068.A1200']);
  b.setMachine(m, 'A600');
  assert.deepStrictEqual([make().machine(m), model('Banshee (AGA).adf')], ['A600', ['A600', false, undefined]]);
  b.setMachine(m, 'auto');
  assert.strictEqual(model('x.adf')[0], 'A500');
  assert.throws(() => b.setMachine(m, 'C64'), /Unknown model/);
});

test('Amiga 500 without a Kickstart: the free one of the plugin is there and is the file that its licence text names', () => {
  const m = read('amiga'), dir = path.join(__dirname, '..', 'plugins', 'amiga'), rom = fs.readFileSync(path.join(dir, m.noBios.roms.A500));
  assert.strictEqual(path.basename(m.noBios.roms.A500), m.machines.list.find((x) => x.id === 'A500').bios); // the core looks for this name
  assert.deepStrictEqual([rom.length, rom.toString('latin1', 0x18, 0x1c)], [262144, 'KSS!']);
  const text = fs.readFileSync(path.join(dir, 'free', 'LICENSE.txt'), 'utf8');
  assert.ok(text.includes(require('crypto').createHash('sha256').update(rom).digest('hex')) && /MIT License/.test(text));
});

test('MSX disks need two files: they are asked for one after the other', (t) => {
  const { rom, make } = setup(t);
  const m = read('msx'), b = make();
  assert.deepStrictEqual(b.slots(m).map((x) => [x.name, x.needed]), [['msx.rom', false], ['msxdisk.rom', false]]);
  assert.deepStrictEqual([b.pick(m, 'a.dsk').name, b.pick(m, 'a.dsk').file], ['msx.rom', null]);
  b.set(m, 'msx.rom', rom);
  assert.deepStrictEqual([b.pick(m, 'a.dsk').name, b.pick(m, 'a.dsk').file, !!b.pick(m, 'a.cas').file], ['msxdisk.rom', null, true]);
  b.set(m, 'msxdisk.rom', rom);
  const p = b.pick(m, 'a.dsk');
  assert.deepStrictEqual([p.name, !!p.file, p.more.map((x) => x.name)], ['msx.rom', true, ['msxdisk.rom']]);
  assert.strictEqual(b.pick(m, 'a.mx1').name, '');
});

test('Amiga: a free system ROM that the user wants for a game goes before the file of the user', (t) => {
  const { rom, make } = setup(t), m = read('amiga'), b = make();
  b.set(m, 'kick34005.A500', rom); b.set(m, 'kick40068.A1200', rom);
  const get = (g, want) => { const p = b.pick(m, g, want); return [p.options.puae_model, !!p.file, p.rom || '']; };
  assert.deepStrictEqual([get('a.adf', ''), get('a.adf', 'A500'), get('a.adf', 'aros')], [['A500', true, ''], ['A500', false, 'A500'], ['A500', false, 'aros']]);
  assert.deepStrictEqual([get('b (AGA).adf', 'A500'), get('b (AGA).adf', 'aros'), get('b (AGA).adf', 'nonsense')], [['A500', false, 'A500'], ['A1200', false, 'aros'], ['A1200', true, '']]);
});

test('the free Kickstart: AllocMem ends with the zero flag set by its result, and the checksum is right', () => {
  const { repair, sum } = require('../tools/kickslop.js');
  const now = fs.readFileSync(path.join(__dirname, '..', 'plugins', 'amiga', 'free', 'kick34005.A500')), at = now.indexOf('204c22404eaeff764ef900fffe00', 0, 'hex');
  assert.ok(at > 0);
  assert.deepStrictEqual([now.toString('hex', 0x3fe00, 0x3fe08), sum(now)], ['4a804cdf1c3e4e75', 0xffffffff]);
  assert.throws(() => repair(now), /looks different/);
  const was = Buffer.from(now); // as it comes from its makers
  was.write('4cdf1c3e4e75', at + 8, 'hex'); was.fill(0, 0x3fe00, 0x3fe08); was.writeUInt32BE(0, 0x3ffe8); was.writeUInt32BE(~sum(was) >>> 0, 0x3ffe8);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'plugins', 'amiga', 'free', 'LICENSE.txt'), 'utf8').includes(require('crypto').createHash('sha256').update(was).digest('hex')));
  assert.deepStrictEqual(repair(was), now);
  was[100] ^= 1; assert.throws(() => repair(was), /not a good ROM/);
});
