'use strict';
// Files written in an emulator: what is offered, what is replaced, what is asked again (src/main/emusave.js); the log of the arcade cores (plugins/ejs/index.html).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('node:vm');
const { cleanName, checked, writeSafe, stamp, askAndSave } = require('../src/main/emusave');
const { nearZips } = require('../src/main/pluginrun');

const u8 = (s) => new Uint8Array(Buffer.from(s));
function folder(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'emusave-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; }
/** a dialog that answers from a list; log = what was asked */
function answers(...list) {
  const log = [];
  const next = (kind) => async (_w, o) => { log.push({ kind, ...o }); assert.ok(list.length, 'one question too many: ' + kind + ' ' + (o.message || '')); return list.shift(); };
  return { log, left: () => list.length, showMessageBox: next('box'), showSaveDialog: next('save'), showOpenDialog: next('open') };
}
const SAVE = { response: 0 }, DROP = { response: 1 }, CANCEL = { response: 2 };
const ask = (dialog, files, from, must) => askAndSave({ list: checked(files), from: { file: '', stamp: '', ...from }, dialog, window: null, title: 'MSX', must });

test('names from the page are made safe', () => {
  assert.strictEqual(cleanName('GAME.BAS'), 'GAME.BAS');
  assert.strictEqual(cleanName('..\\..\\a/b:c.bas'), '.._.._a_b_c.bas');
  assert.strictEqual(cleanName('a.bas. .'), 'a.bas');
  for (const n of ['', '..', '...', '. .']) assert.strictEqual(cleanName(n), 'file');
  assert.strictEqual(cleanName('CON'), '_CON');
  assert.strictEqual(cleanName('nul.txt'), '_nul.txt');
  assert.strictEqual(cleanName('CONTRA.BAS'), 'CONTRA.BAS');
  assert.strictEqual(cleanName('a\x00b\x1f.bas'), 'a_b_.bas');
});

test('the answer of the page is checked', () => {
  assert.deepStrictEqual(checked([]), []);
  for (const bad of [null, {}, 'x', [null], [{ name: 'a' }], [{ name: 'a', data: 'text' }], Array(201).fill({ name: 'a', data: u8('') })]) assert.throws(() => checked(bad), /not understood/);
  assert.throws(() => checked([{ name: 'a', data: new Uint8Array(64e6 + 1) }]), /too big/);
  const r = checked([{ name: 'A.BAS', data: u8('1'), replaces: true }, { name: 'a.bas', data: u8('2'), replaces: true }, { name: 'B', data: u8('3'), replaces: 1 }]);
  assert.deepStrictEqual(r.map((f) => [f.name, f.replaces, String(f.data)]), [['A.BAS', true, '1'], ['a (2).bas', false, '2'], ['B', false, '3']]);
  const whole = u8('abcdef');
  assert.strictEqual(String(checked([{ name: 'x', data: whole.subarray(2, 4) }])[0].data), 'cd'); // only its part of the memory
});

test('nothing was written: no question', async () => {
  assert.strictEqual(await ask(answers(), [], { dir: '.' }), true);
});

test('the opened file is replaced only after Save', async (t) => {
  const d = folder(t), file = path.join(d, 'game.dsk');
  fs.writeFileSync(file, 'old');
  const from = { file, stamp: await stamp(file), dir: d }, list = [{ name: 'game.dsk', data: u8('new disk'), replaces: true }];
  const no = answers(DROP);
  assert.strictEqual(await ask(no, list, from), true);
  assert.strictEqual(await ask(answers(CANCEL), list, from), false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'old');
  assert.match(no.log[0].detail, /game\.dsk \(the opened file, it will be replaced\)/);
  assert.strictEqual(await ask(answers(SAVE), list, from), true);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new disk');
  assert.deepStrictEqual(fs.readdirSync(d), ['game.dsk']); // no temporary file is left
});

test('the opened file is not replaced when it changed meanwhile, or when it was a copy', async (t) => {
  const d = folder(t), file = path.join(d, 'a.bas'), other = path.join(d, 'b.bas');
  fs.writeFileSync(file, 'old');
  const from = { file, stamp: await stamp(file), dir: d }, list = [{ name: 'a.bas', data: u8('new'), replaces: true }];
  fs.writeFileSync(file, 'changed by an editor');
  const q = answers(SAVE, { canceled: false, filePath: other });
  assert.strictEqual(await ask(q, list, from), true);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'changed by an editor');
  assert.strictEqual(fs.readFileSync(other, 'utf8'), 'new');
  assert.match(q.log[0].detail, /changed or moved/);
  assert.strictEqual(q.log[1].defaultPath, path.join(d, 'a.bas'));
  const c = answers(SAVE, { canceled: false, filePath: path.join(d, 'c.bas') });
  assert.strictEqual(await ask(c, list, { dir: d }), true); // from an archive
  assert.strictEqual(c.log[1].kind, 'save');
});

test('several new files go into one folder, files there are replaced only after a question', async (t) => {
  const d = folder(t), into = path.join(d, 'into'), file = path.join(d, 'p.bas');
  fs.mkdirSync(into);
  fs.writeFileSync(file, 'old');
  fs.writeFileSync(path.join(into, 'B.DAT'), 'mine');
  const from = { file, stamp: await stamp(file), dir: d };
  const list = [{ name: 'p.bas', data: u8('P'), replaces: true }, { name: 'A.DAT', data: u8('A') }, { name: 'B.DAT', data: u8('B') }];
  const q = answers(SAVE, { canceled: false, filePaths: [into] }, { response: 1 }, SAVE, { canceled: false, filePaths: [into] }, { response: 0 });
  assert.strictEqual(await ask(q, list, from), true);
  assert.strictEqual(q.left(), 0);
  assert.strictEqual(q.log[2].detail, 'B.DAT');
  assert.deepStrictEqual(['A.DAT', 'B.DAT'].map((n) => fs.readFileSync(path.join(into, n), 'utf8')), ['A', 'B']);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'P');
});

test('many files, a place for the second one, no folder chosen', async (t) => {
  const d = folder(t), file = path.join(d, 'p.bas');
  fs.writeFileSync(file, 'old');
  const many = Array.from({ length: 14 }, (_x, i) => ({ name: 'F' + i, data: u8('f') }));
  const q = answers(SAVE, { canceled: false, filePaths: [d] }, SAVE, { canceled: true, filePaths: [] }, SAVE, { canceled: false, filePaths: [d] }, { response: 0 });
  for (const f of many) fs.writeFileSync(path.join(d, f.name), 'old');
  q.showMessageBox = ((f) => async (w, o) => (o.type === 'warning' && !q.asked ? ((q.asked = o), { response: 1 }) : f(w, o)))(q.showMessageBox);
  assert.strictEqual(await ask(q, many, { dir: d }), true);
  assert.match(q.asked.detail, /2 more$/); assert.match(q.log[0].detail, /\.\.\. 2 more/);
  const one = answers(SAVE, { canceled: false, filePath: path.join(d, 'new.bas') });
  assert.strictEqual(await ask(one, [{ name: 'p.bas', data: u8('P'), replaces: true }, { name: 'new.bas', data: u8('N') }], { file, stamp: await stamp(file), dir: d }), true);
  assert.match(one.log[0].detail, /place of new\.bas/); assert.strictEqual(fs.readFileSync(file, 'utf8'), 'P');
});

test('a closed file window and an error lead back to the question; nothing is lost', async (t) => {
  const d = folder(t), good = path.join(d, 'x.bas');
  const q = answers(SAVE, { canceled: true, filePath: '' }, SAVE, { canceled: false, filePath: path.join(d, 'no', 'such', 'x.bas') }, { response: 0 }, SAVE, { canceled: false, filePath: good });
  assert.strictEqual(await ask(q, [{ name: 'x.bas', data: u8('X') }], { dir: d }), true);
  assert.strictEqual(fs.readFileSync(good, 'utf8'), 'X');
  assert.strictEqual(q.log[4].message, 'The file was not saved');
});

test('before a plugin is replaced there is no Cancel', async (t) => {
  const q = answers(DROP);
  assert.strictEqual(await ask(q, [{ name: 'x', data: u8('X') }], { dir: folder(t) }, true), true);
  assert.deepStrictEqual(q.log[0].buttons, ['Save', "Don't Save"]);
});

test('a file that is read-only stays as it is', async (t) => {
  const d = folder(t), file = path.join(d, 'a.dsk');
  fs.writeFileSync(file, 'old');
  fs.chmodSync(file, 0o444);
  if (process.getuid && process.getuid() === 0) return; // root may write everything
  await assert.rejects(writeSafe(file, Buffer.from('new')));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'old');
  assert.deepStrictEqual(fs.readdirSync(d), ['a.dsk']);
});

// ---------------------------------------------------------------- arcade games
const page = fs.readFileSync(path.join(__dirname, '../plugins/ejs/index.html'), 'utf8').replace(/\r\n/g, '\n');
const ctx = vm.createContext({});
vm.runInContext(page.slice(page.indexOf('/** the log of a core'), page.indexOf('function sorry(')) + ';this.readLog = readLog; this.nextTry = nextTry;', ctx);
const plain = (x) => JSON.parse(JSON.stringify(x));
const FB = '[libretro INFO] [FBNeo] ';

test('the log of the arcade cores tells what is missing', () => {
  assert.strictEqual(ctx.readLog([FB + 'Driver sf2ce was successfully started : game'], 'fbneo', 'sf2ce').ok, true);
  assert.deepStrictEqual(plain(ctx.readLog([FB + 'Searching all possible locations for romset mslug3', FB + 'Searching all possible locations for romset neogeo',
    '[libretro ERROR] [FBNeo] ROM at index 34 with name sp-s3.sp1 and CRC 0x91b64be3 is required'], 'fbneo', 'MSLUG3')), { ok: false, missing: ['sp-s3.sp1'], sets: ['neogeo'] });
  assert.deepStrictEqual(plain(ctx.readLog(['[libretro ERROR] [MAME 2003+] mvsc.key     NOT FOUND', '[ERROR] [Content]: Failed to load content'], 'mame2003_plus', 'mvsc')), { ok: false, missing: ['mvsc.key'], sets: [] });
  assert.strictEqual(ctx.readLog(['[libretro INFO] [MAME 2003+] hiscore.dat not found: generating new hiscore.dat'], 'mame2003_plus', 'kungfum').ok, true);
});

test('first the archive from the same folder, then the next core, then the reason of the first core', () => {
  const cores = ['fbneo', 'mame2003_plus'], r = { ok: false, missing: ['a.bin'], sets: ['neogeo', 'other'] };
  const t = { launch: { near: [{ name: 'NEOGEO.zip', url: 'u' }] }, core: 0, extra: [], why: null };
  const one = ctx.nextTry(t, r, cores);
  assert.deepStrictEqual(plain([one.core, one.extra, !!one.end]), [0, ['neogeo.zip'], false]);
  const two = ctx.nextTry(one, r, cores);
  assert.deepStrictEqual(plain([two.core, two.extra, two.why, two.end]), [1, ['neogeo.zip'], { missing: ['a.bin'], sets: ['other'] }, false]);
  const end = ctx.nextTry(two, { ok: false, missing: ['z'], sets: [] }, cores);
  assert.deepStrictEqual(plain([end.end, end.why.missing]), [true, ['a.bin']]);
});

test('only archives with the name of a set are offered to an arcade game', async (t) => {
  const d = folder(t);
  for (const n of ['game.zip', 'neogeo.zip', 'my holiday.zip', 'a.txt', 'verylongnameofanarchive.zip']) fs.writeFileSync(path.join(d, n), '');
  fs.mkdirSync(path.join(d, 'dir.zip'));
  assert.deepStrictEqual((await nearZips(path.join(d, 'game.zip'))).map((f) => path.basename(f)), ['neogeo.zip']);
});

// what the core gets as its settings on the start of a game
async function coreSettings(id, launchOptions, saved) {
  const plugin = JSON.parse(fs.readFileSync(path.join(__dirname, '../plugins', id, 'plugin.json'), 'utf8'));
  const w = { console, sessionStorage: { getItem: () => null, removeItem() {} }, localStorage: {}, fetch: async () => ({ json: async () => plugin }),
    document: { createElement: () => ({}), body: { appendChild() {} } }, AudioNode: class {}, EJS_GameManager: class {}, setInterval, addEventListener() {} };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(/<script>([\s\S]*)<\/script>/.exec(page)[1], w);
  await w.openInEmulator({ files: [{ name: 'Demo.adf', url: '/f' }], bios: '/b', options: launchOptions });
  w.EJS_emulator = { getCoreSettings: () => saved };
  return w.EJS_emulator.getCoreSettings();
}
test('the first start of a game gets the settings too, an Amiga 500 with the exact timing of its processor', async () => {
  const first = await coreSettings('amiga', { puae_model: 'A500', puae_kickstart: 'kick34005.A500' }, '');
  for (const line of ['puae_model = "A500"', 'puae_kickstart = "kick34005.A500"', 'puae_cpu_compatibility = "exact"']) assert.ok(first.split('\n').includes(line), line);
  assert.doesNotMatch(await coreSettings('amiga', { puae_model: 'A1200' }, ''), /cpu_compatibility/);
  assert.strictEqual(await coreSettings('amiga', { puae_model: 'A500' }, 'saved = "1"\n'), 'saved = "1"\n');
  assert.match(await coreSettings('c64', undefined, ''), /keyboardInput = "enabled"/);
});
