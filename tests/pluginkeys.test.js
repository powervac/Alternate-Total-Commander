'use strict';
// The window with the keys (src/renderer/pluginkeys.js) says the same as the emulators do
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/pluginkeys.js'), 'utf8') + ';this.K = PLUGIN_KEYS;', ctx);
const rows = (id, ext) => JSON.parse(JSON.stringify(ctx.K[id](ext)));
const tip = (id, ext) => (rows(id, ext).find((r) => r.tip) || {}).tip || '';
const has = (id, ext, key) => rows(id, ext).some((r) => r[0] === key);

test('every emulator has a list of its keys', () => {
  const dir = path.join(__dirname, '../plugins');
  for (const id of fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'plugin.json')))) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, id, 'plugin.json'), 'utf8'));
    if (!m.hidden) for (const ext of ['', ...m.ext, ...m.menuExt]) assert.ok(rows(id, ext).length > 0, id + ' .' + ext);
  }
});

test('a computer with a drive says how to change the disk: F9, or drag and drop', () => {
  for (const [id, ext] of [['c64', 'd64'], ['amiga', 'adf'], ['atari8', 'atr'], ['msx', 'dsk'], ['apple2', 'dsk'], ['atarist', 'st'], ['bbc', 'ssd'], ['next', 'trd']]) {
    assert.match(tip(id, ext), /another disk.*drag and drop/, id);
    assert.ok(has(id, ext, 'F9'), id);
  }
  for (const [id, ext] of [['msx', 'cas'], ['bbc', 'uef'], ['next', 'tap']]) assert.match(tip(id, ext), /another cassette.*drag and drop/, id);
});

test('without a drive it does not promise one', () => {
  for (const [id, ext] of [['nes', 'nes'], ['mame', 'zip'], ['dos', 'exe'], ['dosbox', 'exe'], ['c64', 'prg'], ['msx', 'rom'], ['atari8', 'xex'], ['next', 'nex']]) {
    assert.strictEqual(tip(id, ext), '', id + ' .' + ext);
    assert.ok(!has(id, ext, 'F9'), id);
  }
});

test('the Amiga offers its free system ROMs and a file of the user', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../plugins/amiga/plugin.json'), 'utf8')), all = (more, file) => JSON.parse(JSON.stringify(vm.runInContext('romChoices', ctx)({ ...m, machine: 'auto', biosFiles: [], ...more }, file)));
  assert.deepStrictEqual(all({}, 'C:\\g\\After the War.adf').map((x) => [x.id, x.model]), [['', 'A500'], ['A500', 'A500'], ['aros', 'A500'], ['file', 'A500']]);
  assert.match(all({}, 'x.adf')[0].text, /Automatic: KickSlopStart, and AROS when/);
  assert.deepStrictEqual([all({}, 'Banshee (AGA).adf')[0].model, all({}, 'Banshee (AGA).adf')[0].text], ['A1200', 'Automatic: AROS']);
  assert.strictEqual(all({ machine: 'A600' }, 'x.adf')[0].model, 'A600');
  assert.match(all({ biosFiles: [{ id: 'A500', file: 'k', original: 'kick13.rom' }] }, 'x.adf')[0].text, /kick13\.rom \(your own file\)/);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('romChoices', ctx)({ id: 'nes' }, 'x.nes'))), []);
});

test('the Amiga says which system ROM is used and how to give it an original one, in every language', () => {
  const { trMsg, I18N_MSG_COLS } = require('../src/renderer/i18n-msg');
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../plugins/amiga/plugin.json'), 'utf8'));
  const slots = m.machines.list.map((x) => ({ id: x.id, name: x.bios, machine: x.name, rom: x.rom, file: '' }));
  const notes = (file, more) => JSON.parse(JSON.stringify(vm.runInContext('romNotes', ctx)({ ...m, machine: 'auto', biosFiles: slots.map((s) => ({ ...s, ...(more && more[s.id]) })) }, file)));
  const none = notes('x.adf');
  assert.match(none[0], /KickSlopStart, AROS\. As of January 2027 about 60%/);
  assert.match(none[2], /Drag the file.*Kickstart 1\.3 \(Amiga 500\)/);
  assert.match(notes('x (AGA).adf')[2], /Kickstart 3\.1 \(Amiga 1200\)/);
  assert.deepStrictEqual(notes('x.adf', { A500: { file: '/a' } }), []);
  const wrong = notes('x (AGA).adf', { A1200: { file: '/a', wrong: 'Kickstart 1.3' } });
  assert.match(wrong[0], /chosen for the Amiga 1200 is Kickstart 1\.3/);
  const words = Object.values(JSON.parse(JSON.stringify(vm.runInContext('ROM_WORDS', ctx))));
  for (const lang of I18N_MSG_COLS) for (const s of [...none, ...wrong, ...words]) assert.ok(trMsg(s, lang), lang + ': ' + s);
  assert.strictEqual(trMsg(words[0], 'ru'), 'Сохранено: {0} ({1}). Игра запускается с ним заново.');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(vm.runInContext('romNotes', ctx)({ id: 'nes' }, 'a.nes'))), []);
});
