'use strict';
// Small modules: the Explorer menu when its helper fails, the list of autostart programs, disks of a Mac, BIOS files, the database of a server, texts of errors.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const cp = require('child_process');

const real = { spawn: cp.spawn, execFile: cp.execFile };
let helper, plutil, shell;
cp.spawn = (...a) => (helper ? helper(...a) : real.spawn(...a));
cp.execFile = (cmd, args, o, cb) => (cmd === 'plutil' ? plutil(args, cb) : shell && cmd === 'powershell.exe' ? shell(args, o, cb) : real.execFile(cmd, args, o, cb));
const menu = require('../src/main/shellmenu');
const autoruns = require('../src/main/autoruns');
const cat = require('../src/main/remotecatalog');
const bios = require('../src/main/pluginbios');
const { errorText } = require('../src/main/errortext');
const { macVolumes, within, existsSoon } = require('../src/main/volumes');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smallparts-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const on = async (platform, f) => { const p = Object.getOwnPropertyDescriptor(process, 'platform'); Object.defineProperty(process, 'platform', { ...p, value: platform }); try { return await f(); } finally { Object.defineProperty(process, 'platform', p); } };

test('the Explorer menu: what the helper answers, and a helper that ends or cannot start', async () => {
  let p; const sent = [];
  const start = (act) => { helper = () => { p = Object.assign(new EventEmitter(), { stdin: { write: (s) => { sent.push(s); act(s); } }, stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: new EventEmitter(), kill() { this.dead = true; } }); setImmediate(() => p.stdout.emit('data', 'rea')); setImmediate(() => p.stdout.emit('data', 'dy\r\n')); return p; }; };
  await on('win32', async () => {
    start(() => p.stdout.emit('data', 'something else\ndone id=5 verb=rename\r\n'));
    assert.deepStrictEqual(await menu.show(['a'], 1, 2), { ok: true, info: 'id=5 verb=rename', rename: true });
    start(null); // the same helper goes on
    p.stdin.write = () => p.stdout.emit('data', 'error no such file\n'); assert.deepStrictEqual(await menu.show(['a'], 1, 2), { error: 'no such file' });
    p.stdin.write = () => { p.stderr.emit('data', 'crashed\n'); p.emit('exit'); }; assert.deepStrictEqual(await menu.show(['a'], 1, 2), { error: 'crashed' });
    helper = () => { p = Object.assign(new EventEmitter(), { stdin: {}, stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: new EventEmitter(), kill() {} }); setImmediate(() => p.emit('error', new Error('not found'))); return p; };
    assert.match((await menu.show(['a'], 1, 2)).error, /could not be started/);
    assert.deepStrictEqual(menu.answer('error 5'), { error: 'error 5' });
    menu.stop();
    const old = p; helper = () => Object.assign(new EventEmitter(), { stdin: {}, stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: new EventEmitter(), kill() {} }); menu.start(); old.emit('exit'); menu.stop();
  });
  helper = null;
  assert.strictEqual(await on('linux', () => menu.start()), false);
  const tool = require('../tools/make-shellmenu'), { build } = tool; tool.build = () => { throw new Error('no compiler'); };
  assert.strictEqual(await on('win32', () => menu.start()), false); tool.build = build;
});

const handlers = {}; autoruns.register({ handle: (n, f) => { handlers[n] = f; } });
const list = () => handlers['autoruns:list'](), act = (a) => handlers['autoruns:act'](null, a);
test('autostart programs of this Windows are only read', { skip: process.platform !== 'win32' }, async () => {
  const { items, error } = await list();
  assert.strictEqual(error, undefined);
  assert.ok(items.some((x) => x.kind === 'winlogon' && x.name === 'Shell' && /explorer/i.test(x.cmd)));
  assert.ok(items.some((x) => x.group === 'Services') && items.every((x) => typeof x.enabled === 'boolean'));
  assert.match((await act({ op: 'delete', toggle: { type: 'nothing' } })).error, /can be deleted here/);
  assert.match((await act({ op: 'disable', toggle: { type: 'nothing' } })).error, /cannot be switched/);
});
test('autostart programs: PowerShell that fails or answers nonsense, other systems', async () => {
  await on('win32', async () => {
    shell = (_a, _o, cb) => cb(new Error('x'), '', 'blocked by a rule'); assert.match((await list()).error, /blocked by a rule/); assert.match((await act({ op: 'enable', toggle: {} })).error, /blocked/);
    shell = (_a, _o, cb) => cb(null, 'hm', ''); assert.match((await list()).error, /Cannot read the list: hm/);
    shell = (_a, _o, cb) => cb(null, '', ''); assert.deepStrictEqual(await list(), { items: [] });
    for (const a of [null, { op: 'format' }, { op: 'enable' }]) assert.match((await act(a)).error, /cannot be changed here/);
  });
  shell = null;
  assert.match((await on('linux', list)).error, /Windows and macOS/); assert.match((await on('linux', () => act({}))).error, /Windows only/);
});
test('autostart programs of a Mac', async () => {
  const agents = path.join(dir, 'Library', 'LaunchAgents'); fs.mkdirSync(agents, { recursive: true });
  for (const n of ['a.plist', 'b.plist', 'bad.plist', 'note.txt']) fs.writeFileSync(path.join(agents, n), '');
  plutil = (args, cb) => cb(null, { 'a.plist': JSON.stringify({ Label: 'com.a', ProgramArguments: [process.execPath, '-x'] }), 'b.plist': JSON.stringify({ Program: '/no/such', Disabled: true }) }[path.basename(args.at(-1))] || 'broken');
  const { homedir } = os; os.homedir = () => dir;
  try { assert.deepStrictEqual((await on('darwin', list)).items.filter((x) => x.loc === agents).map((x) => [x.name, x.cmd, x.exists, x.enabled]), [['com.a', process.execPath + ' -x', true, true], ['b.plist', '/no/such', false, false], ['bad.plist', '', false, true]]); } finally { os.homedir = homedir; }
});

test('disks of a Mac', async () => {
  const e = (name, link) => ({ name, isSymbolicLink: () => link });
  const fake = { readdir: async () => [e('Macintosh HD', true), e('USB', false), e('alias', true)], readlink: async (f) => { if (/alias/.test(f)) throw new Error('gone'); return '/'; } };
  assert.deepStrictEqual((await macVolumes(fake)).map((x) => x.path), ['/Volumes/USB', '/Volumes/alias']);
  assert.strictEqual(await within(new Promise(() => {}), 10, 'late'), 'late');
  assert.strictEqual(await existsSoon({ access: async () => { throw new Error(); } }, 'x'), false);
});
test('the text of an error is never empty', () => {
  for (const [e, t] of [[null, 'unknown error'], ['plain', 'plain'], [{}, 'unknown error'], [{ code: 5 }, '5'], [{ errors: [{ message: 'first' }] }, 'first'], [new Error(''), 'unknown error']]) assert.strictEqual(errorText(e), t);
});

test('BIOS files: settings that are damaged, files that are none, machines without words', () => {
  const user = path.join(dir, 'emu', 'user'); fs.mkdirSync(user, { recursive: true });
  const b = bios.create({ folder: () => path.join(dir, 'emu') }), m = { id: 'emu', name: 'Emu', bios: { a: 'x.rom' } }, big = path.join(dir, 'empty.rom');
  for (const s of ['5', '[]', '{']) { fs.writeFileSync(path.join(user, 'settings.json'), s); assert.strictEqual(b.machine(m), 'auto'); }
  fs.writeFileSync(big, ''); assert.throws(() => b.set(m, 'x.rom', big), /not a BIOS file/);
  assert.throws(() => b.set(m, 'other', big), /Unknown BIOS/); assert.throws(() => b.setMachine(m, 'x'), /Unknown model/);
  fs.mkdirSync(path.join(user, 'bios')); fs.writeFileSync(path.join(user, 'bios', 'x.rom'), 'rom'); // put there by hand
  assert.deepStrictEqual(b.slots(m).map((x) => [x.machine, x.rom, x.original]), [['Emu', 'x.rom', 'x.rom']]);
  assert.deepStrictEqual(b.slots({ id: 'emu', name: 'E' }), []);
  assert.deepStrictEqual(b.pick({ id: 'emu', machines: { option: 'o', first: 'none', list: [{ id: 'one', bios: 'y.rom' }] } }, 'g.adf'), { name: 'y.rom', file: null, options: { o: 'one' } });
});

test('the database of a server: odd entries, damaged files, twins of one size', async () => {
  const client = { list: async () => [null, { name: '.' }, { name: 'a', size: 5 }, { name: 'b', size: 5 }, { name: 'c' }] };
  const w = await cat.crawl(client, '/x/'); assert.deepStrictEqual(w.entries.map((x) => [x[1], x[2]]), [['a', 5], ['b', 5], ['c', 0]]);
  await assert.rejects(cat.crawl(client, '/', { onProgress: () => { throw new Error('window gone'); } }), /window gone/);
  await cat.save(dir, 'k', w); const d = await cat.load(dir, 'k'); assert.strictEqual(await cat.load(dir, 'k'), d, 'from memory');
  assert.strictEqual(cat.search(d, { dups: { size: true } }).total, 2); assert.strictEqual(cat.search(d, { dups: { name: true } }).total, 0);
  assert.strictEqual(cat.summary(null), null);
  fs.writeFileSync(cat.fileOf(dir, 'k'), 'junk'); assert.strictEqual(await cat.load(dir, 'k'), null);
  fs.writeFileSync(cat.fileOf(dir, 'k'), require('zlib').gzipSync('{"version":2}')); assert.strictEqual(await cat.load(dir, 'k'), null);
  assert.strictEqual(await cat.load(dir, 'none'), null);
});
test('arcade: a zip with too many files, a zip that is damaged inside', async () => {
  const { isArcade } = require('../src/main/arcade'), yazl = require('yazl');
  const zip = async (n) => { const z = new yazl.ZipFile(); for (let i = 0; i < n; i++) z.addBuffer(Buffer.alloc(32), 'rom.' + i); z.end(); const out = []; for await (const c of z.outputStream) out.push(c); return Buffer.concat(out); };
  const f = path.join(dir, 'game.zip');
  fs.writeFileSync(f, await zip(401)); assert.strictEqual(await isArcade(f), false);
  const b = await zip(3); b.write('XX', b.indexOf('PK\x01\x02', 0, 'latin1') + 0, 'latin1'); fs.writeFileSync(f, b); assert.strictEqual(await isArcade(f), false);
});
