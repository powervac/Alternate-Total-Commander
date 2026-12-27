'use strict';
// Plugins: the manager (install, update, remove, wrong files), the files a plugin page may read, DOS programs, the built-in list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const yazl = require('yazl');
const { create, manifestProblem, isNewer, fileUrl } = require('../src/main/plugins');
const run = require('../src/main/pluginrun');
const tool = require('../tools/plugins');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'plg-test-'));
async function zipOf(files) {
  const z = new yazl.ZipFile();
  for (const [n, d] of Object.entries(files)) z.addBuffer(Buffer.from(d), n);
  z.end();
  const out = [];
  for await (const c of z.outputStream) out.push(c);
  return Buffer.concat(out);
}
const manifest = (id, o = {}) => ({ format: 1, id, version: '1.0.0', name: id, ...o });
const pack = (m, files = {}) => zipOf({ 'plugin.json': JSON.stringify(m), ...files });

/** a site with plugins: put(manifest, files) publishes one */
async function site(t) {
  const files = new Map(), plugins = new Map();
  const srv = http.createServer((q, r) => { const b = files.get(q.url.split('?')[0]); r.writeHead(b ? 200 : 404); r.end(b); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dir = tmp();
  t.after(() => { srv.close(); srv.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
  const put = async (m, content, change = {}) => {
    const zip = await pack(m, content);
    const file = `${m.id}-${m.version}.zip`;
    files.set('/plugins/' + file, zip);
    plugins.set(m.id, { ...m, file, size: zip.length, sha256: crypto.createHash('sha256').update(zip).digest('hex'), ...change });
    files.set('/plugins/catalog.json', Buffer.from(JSON.stringify({ format: 1, plugins: [...plugins.values()] })));
  };
  const make = (o = {}) => create({ dir, url: `http://127.0.0.1:${srv.address().port}/plugins/catalog.json`, appVersion: '0.2.0', ...o });
  return { put, make, dir };
}

test('a plugin is installed with the part it needs, and removed with it', async (t) => {
  const s = await site(t);
  await s.put(manifest('base', { hidden: true }), { 'data/a.js': 'A' });
  await s.put(manifest('game', { requires: ['base'], ext: ['nes'] }), { 'data/core.bin': 'C' });
  const p = s.make();
  assert.deepStrictEqual((await p.install('game')).installed, ['base', 'game']);
  assert.ok(p.ready('game'));
  assert.deepStrictEqual(p.folders('game'), [path.join(s.dir, 'game'), path.join(s.dir, 'base')]);
  await assert.rejects(p.remove('base'), /Other plugins need it/);
  await p.remove('game');
  assert.deepStrictEqual(fs.readdirSync(s.dir), []);
});

test('only a newer version is downloaded again; the old files go away', async (t) => {
  const s = await site(t);
  await s.put(manifest('game'), { 'old.js': '1' });
  const p = s.make();
  await p.install('game');
  assert.deepStrictEqual((await p.install('game')).installed, []);
  await s.put(manifest('game', { version: '1.0.10' }), { 'new.js': '2' });
  const row = (await p.list({ online: true })).plugins.find((x) => x.id === 'game');
  assert.deepStrictEqual([row.installed, row.latest, row.update], ['1.0.0', '1.0.10', true]);
  fs.mkdirSync(path.join(s.dir, 'game', 'user', 'bios'), { recursive: true });
  fs.writeFileSync(path.join(s.dir, 'game', 'user', 'bios', 'a.rom'), 'mine');
  await p.install('game');
  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'game')).sort(), ['new.js', 'plugin.json', 'user']);
  assert.strictEqual(fs.readFileSync(path.join(s.dir, 'game', 'user', 'bios', 'a.rom'), 'utf8'), 'mine');
});

test('a damaged download is refused and the installed version stays', async (t) => {
  const s = await site(t);
  await s.put(manifest('game'), { 'a.js': '1' });
  const p = s.make();
  await p.install('game');
  await s.put(manifest('game', { version: '2.0.0' }), { 'a.js': '2' }, { sha256: '0'.repeat(64) });
  await assert.rejects(p.install('game'), /checksum mismatch/);
  assert.strictEqual(p.installed('game').version, '1.0.0');
  assert.deepStrictEqual(fs.readdirSync(s.dir), ['game']);
});

test('a plugin for a newer program is refused', async (t) => {
  const s = await site(t);
  await s.put(manifest('game', { minApp: '0.3.0' }), {});
  await assert.rejects(s.make().install('game'), /newer version of the program/);
});

test('a zip that is not a plugin is refused', async (t) => {
  const s = await site(t);
  const zip = path.join(s.dir, 'x.zip');
  fs.writeFileSync(zip, await zipOf({ 'readme.txt': 'x' }));
  await assert.rejects(s.make().installFile(zip), /not a plugin/);
  fs.writeFileSync(zip, await pack({ ...manifest('game'), id: '../evil' }));
  await assert.rejects(s.make().installFile(zip), /no valid id/);
  // yazl refuses such names, so the name is changed in the finished zip (both copies of it)
  const bad = await pack(manifest('game'), { 'aa/evil.js': 'x' });
  fs.writeFileSync(zip, Buffer.from(bad.toString('latin1').replaceAll('aa/evil.js', '../evil.js'), 'latin1'));
  await assert.rejects(s.make().installFile(zip));
  assert.deepStrictEqual(fs.readdirSync(s.dir), ['x.zip']);
});

test('without the site the built-in list and the installed plugins are still there', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = create({ dir, url: 'http://127.0.0.1:9/plugins/catalog.json', index: [{ id: 'nes', name: 'NES', version: '1', ext: ['nes'] }] });
  const r = await p.list({ online: true });
  assert.ok(r.error);
  assert.deepStrictEqual(r.plugins.map((x) => [x.id, x.ext, x.menuExt]), [['nes', ['nes'], []]]);
});

test('addresses and ids', () => {
  const cat = 'https://altcom.cc/plugins/catalog.json';
  assert.strictEqual(fileUrl(cat, 'nes-1.0.0.zip'), 'https://altcom.cc/plugins/nes-1.0.0.zip');
  for (const f of ['https://evil.example/a.zip', '//evil.example/a.zip', '../a.zip', 'a.exe', '', null]) assert.throws(() => fileUrl(cat, f), String(f));
  assert.throws(() => create({ dir: 'x', url: 'http://altcom.cc/plugins/catalog.json' }), /https/);
  for (const id of ['app', 'A', '..', 'a/b', '']) assert.ok(manifestProblem(manifest(id)), id);
  assert.match(manifestProblem(manifest('ok', { format: 4 })), /newer version/);
  assert.ok(isNewer('1.0.10', '1.0.9') && !isNewer('1.0', '1.0.0'));
});

test('a page reads only the files of its plugin and of the parts it needs', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [f, d] of [['own/a.js', '1'], ['base/a.js', '2'], ['base/index.html', '3'], ['secret.txt', 's']]) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), d); }
  const roots = [path.join(dir, 'own'), path.join(dir, 'base')];
  assert.strictEqual(await run.findFile(roots, '/a.js'), path.join(dir, 'own', 'a.js'));
  assert.strictEqual(await run.findFile(roots, '/'), path.join(dir, 'base', 'index.html'));
  for (const p of ['/../secret.txt', '/..\\secret.txt', '/x.js', '/C:/Windows/win.ini']) assert.strictEqual(await run.findFile(roots, p), null, p);
});

test('DOS programs are told from Windows programs', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exe = (sig) => { const b = Buffer.alloc(256); b.write('MZ'); if (sig) { b.writeUInt32LE(128, 60); b.write(sig, 128); } return b; };
  const is = async (name, data) => { const f = path.join(dir, name); fs.writeFileSync(f, data); return run.isDosProgram(f); };
  assert.strictEqual(await is('game.exe', exe('')), true);
  assert.strictEqual(await is('doom.exe', exe('LE')), true);
  assert.strictEqual(await is('win.exe', exe('PE\0\0')), false);
  assert.strictEqual(await is('win3.exe', exe('NE')), false);
  assert.strictEqual(await is('small.com', Buffer.from([0xcd, 0x20])), true);
  assert.strictEqual(await is('more.com', exe('PE\0\0')), false);
  assert.strictEqual(await is('big.com', Buffer.alloc(70000)), false);
  assert.strictEqual(await is('text.exe', 'hello'), false);
  assert.strictEqual(await is('run.bat', 'echo'), false);
});

test('the folder of a DOS game is packed with the program to start', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'g', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'g', 'game.exe'), 'x');
  fs.writeFileSync(path.join(dir, 'g', 'sub', 'data.dat'), 'y');
  const text = async (start) => fs.readFileSync((await run.packFolder(path.join(dir, 'g'), dir, start)).file, 'latin1');
  const z = await text('game.exe');
  assert.ok(z.includes('sub/data.dat') && z.includes('AUTOBOOT.DBP') );
  assert.ok(!(await text('a long name.exe')).includes('AUTOBOOT.DBP'));
  assert.ok(!(await text('')).includes('AUTOBOOT.DBP'));
});

test('a native plugin: the file of this system, never from a zip of the user', async (t) => {
  const s = await site(t);
  const native = { 'win32-x64': { exe: 'app/a.exe' }, 'linux-x64': { exe: 'app/a' } };
  const m = manifest('dosbox', { format: 2, native });
  await s.put(m, { 'app/a.exe': 'W' });
  const zip = path.join(s.dir, 'x.zip');
  fs.writeFileSync(zip, await pack(m, { 'app/a.exe': 'W' }));
  // the catalog as tools/plugins.js writes it: a file per system
  await s.put(m, { 'app/a.exe': 'W' }, { files: { 'win32-x64': { file: 'dosbox-1.0.0.zip', size: 5, sha256: crypto.createHash('sha256').update(await pack(m, { 'app/a.exe': 'W' })).digest('hex') } }, sha256: undefined, file: undefined, size: undefined });
  const p = s.make({ system: 'win32-x64' });
  await assert.rejects(p.installFile(zip), /only be downloaded from the list/);
  assert.strictEqual((await p.list({ online: true })).plugins[0].size, 5);
  await p.install('dosbox');
  assert.strictEqual(p.program('dosbox'), path.join(s.dir, 'dosbox', 'app', 'a.exe'));
  // no program for this system: not in the list, not usable
  const mac = s.make({ system: 'darwin-arm64', index: [m] });
  assert.deepStrictEqual((await mac.list({ online: true })).plugins, []);
  await assert.rejects(mac.install('dosbox'), /not on the site/);
  // a system without a file in the catalog
  await assert.rejects(s.make({ system: 'linux-x64', dir: path.join(s.dir, 'other') }).install('dosbox'), /not on the site/);
  for (const exe of ['../a.exe', '/a.exe', 'C:/a.exe', 'app/../../a.exe', '']) assert.ok(manifestProblem({ ...m, native: { 'win32-x64': { exe } } }), exe);
  assert.ok(manifestProblem({ ...m, format: 1 }), 'format 1 would show it to old programs');
});

test('DOSBox: names, arguments, go32 programs', async (t) => {
  const { dosName, dosboxArgs, isGo32 } = run;
  assert.strictEqual(dosName('quake.exe', []), 'QUAKE.EXE');
  assert.strictEqual(dosName('A long name.exe', ['A long name.exe', 'b.txt']), 'ALONGN~1.EXE');
  assert.strictEqual(dosName('A long name.exe', ['A long name.exe', 'a longn.txt']), '');
  for (const n of ['игра.exe', '100%.exe', 'a&b.exe', 'a"b.exe']) assert.strictEqual(dosName(n, [n]), '', n);
  const cmds = (a) => a.filter((x, i) => a[i - 1] === '-c');
  assert.deepStrictEqual(cmds(dosboxArgs('RUN.BAT')).slice(-3), ['call RUN.BAT', 'pause', 'exit']);
  for (const s of ['', 'A.EXE']) { const c = cmds(dosboxArgs(s)); assert.ok(c.indexOf('config -securemode') > c.indexOf('mount c .') && c.indexOf('config -securemode') < 4); }
  assert.ok(!cmds(dosboxArgs('')).includes('exit'));
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'q.exe'), 'MZ....go32stub, v 2.02');
  fs.writeFileSync(path.join(dir, 'e.exe'), 'MZ');
  assert.deepStrictEqual([await isGo32(path.join(dir, 'q.exe')), await isGo32(path.join(dir, 'e.exe'))], [true, false]);
});

test('computers with the same extension: the start of the file tells which one it is', async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (n, b) => { const f = path.join(dir, n); fs.writeFileSync(f, b); return f; };
  const list = [{ id: 'msx' }, { id: 'atari8', magic: { cas: ['46554a49'] } }];
  assert.deepStrictEqual(await run.byContent(list, file('a.cas', 'FUJI\0\0\0\0baud')), ['atari8']);
  assert.deepStrictEqual(await run.byContent(list, file('b.CAS', Buffer.from('1fa6debacc137d74', 'hex'))), ['msx']);
  assert.deepStrictEqual(await run.byContent(list, file('c.cas', '')), ['msx']);
  assert.deepStrictEqual(await run.byContent(list.slice(1), file('d.cas', 'FUJ')), []);
  assert.deepStrictEqual(await run.byContent(list, file('e.atr', 'FUJI')), ['msx', 'atari8']); // nothing is known about this extension
  const com = [{ id: 'dos' }, { id: 'atari8', magic: { com: ['ffff'] } }];
  const atari = file('g.com', Buffer.from('ffffd00578', 'hex')), dos = file('h.com', Buffer.from('b409cd21c3', 'hex'));
  assert.deepStrictEqual([await run.byContent(com, atari), await run.byContent(com, dos)], [['atari8'], ['dos']]);
  assert.deepStrictEqual([await run.isDosProgram(atari), await run.isDosProgram(dos)], [false, true]);
  assert.deepStrictEqual(await run.byContent([{ id: 'x', magic: { cas: ['', 'zz'] } }], file('f.cas', 'abc')), ['x']);
  const disks = [{ id: 'msx' }, { id: 'apple2', sizes: { dsk: [143360], po: [143360] } }]; // the disk of an Apple II is known by its length
  assert.deepStrictEqual(await run.byContent(disks, file('g.dsk', Buffer.alloc(143360))), ['apple2']);
  assert.deepStrictEqual(await run.byContent(disks, file('h.dsk', Buffer.alloc(737280))), ['msx']);
  assert.deepStrictEqual(await run.byContent(disks.slice(1), file('i.po', 'msgid ""')), []); // a translation
});

test('every emulator has a list of its keys', () => {
  const ctx = require('node:vm').createContext({});
  require('node:vm').runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/pluginkeys.js'), 'utf8') + ';this.K = PLUGIN_KEYS;', ctx);
  for (const m of require('../src/main/plugin-index.json').filter((x) => !x.hidden)) {
    assert.ok(ctx.K[m.id], m.id);
    for (const ext of [...(m.ext || []), ...(m.menuExt || []), '']) for (const r of ctx.K[m.id](ext)) assert.ok(typeof r === 'string' ? r : r.tip || (r.length === 2 && r[0] && r[1]), m.id);
  }
});

test('plugins/ and the list inside the program agree (node tools/plugins.js --index)', () => {
  assert.strictEqual(fs.readFileSync(tool.INDEX, 'utf8').replace(/\r\n/g, '\n'), tool.indexText());
  const seen = new Map();
  for (const id of tool.ids()) {
    const m = tool.read(id);
    assert.strictEqual(manifestProblem(m), '', id);
    assert.ok(m.license && m.source, id + ': license and source');
    for (const f of m.fetch || []) assert.match(f.sha256 || '', /^[0-9a-f]{64}$/, f.url);
    for (const x of m.ext || []) { const k = x + ((m.magic && m.magic[x]) || (m.sizes && m.sizes[x]) || ''); assert.ok(!seen.has(k), `.${x}: ${id} and ${seen.get(k)}`); seen.set(k, id); }
    for (const v of Object.values(m.magic || {})) for (const h of v) assert.match(h, /^([0-9a-f]{2})+$/, id);
  }
});
