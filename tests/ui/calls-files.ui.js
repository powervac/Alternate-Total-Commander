'use strict';
// The calls of the page to the main process: files, folders and archives, with the cases that the dialogs reach seldom.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const yazl = require('yazl');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const ls = (dir) => fs.readdirSync(dir).sort();
let job = 0;
const op = (kind, sources, destDir, more = {}) => c.call('runOp', { id: 't' + ++job, kind, sources, destDir, overwrite: 'all', ...more });

/** a zip with entries that a packer would not write: [[name, text, options]] */
async function rawZip(file, entries) {
  const zip = new yazl.ZipFile();
  for (const [name, text, o] of entries) if (text === null) zip.addEmptyDirectory(name, o); else zip.addBuffer(Buffer.from(text), name, o);
  zip.end();
  const parts = [];
  for await (const p of zip.outputStream) parts.push(p);
  fs.writeFileSync(file, Buffer.concat(parts));
}
/** the same length of bytes in the whole file: names that yazl refuses */
function patch(file, from, to) {
  let b = fs.readFileSync(file).toString('latin1');
  assert.strictEqual(from.length, to.length);
  assert.ok(b.includes(from));
  b = b.split(from).join(to);
  fs.writeFileSync(file, Buffer.from(b, 'latin1'));
}

test('list, stat, space', async () => {
  const d = c.dir({ 'a.txt': 'abc', '.hidden': '', sub: {} });
  fs.symlinkSync(path.join(d, 'gone'), path.join(d, 'broken'), 'junction');
  fs.chmodSync(path.join(d, 'a.txt'), 0o444);
  const r = await c.call('list', d);
  const by = Object.fromEntries(r.items.map((i) => [i.name, i]));
  assert.strictEqual(r.dir, d);
  assert.deepStrictEqual([by['a.txt'].size, by['a.txt'].ro, by['a.txt'].isDir], [3, true, false]);
  assert.deepStrictEqual([by.sub.isDir, by.sub.size, by['.hidden'].hidden], [true, -1, true]);
  assert.strictEqual(by.broken.link, true);
  fs.chmodSync(path.join(d, 'a.txt'), 0o666);
  assert.match((await c.call('list', path.join(d, 'nothing'))).error, /ENOENT/);
  assert.deepStrictEqual(await c.call('stat', d), { exists: true, isDir: true });
  assert.deepStrictEqual(await c.call('stat', path.join(d, 'x')), { exists: false, isDir: false });
  const s = await c.call('space', d);
  assert.ok(s.total > s.free && s.free > 0);
  assert.strictEqual(await c.call('space', path.join(d, 'x', 'y')), null);
});

test('drives and places', async () => {
  const drives = await c.call('drives');
  assert.ok(drives.some((d) => c.home.toLowerCase().startsWith(d.path.toLowerCase())), JSON.stringify(drives));
  const places = await c.call('places');
  assert.ok(places.some((p) => p.label === 'Home'));
  assert.match(await c.call('icon', process.execPath), /^data:image\/png/);
});

test('copy: a folder into itself, a file onto itself, a missing file, a folder as the target name', async () => {
  const d = c.dir({ f: { 'x.txt': 'x' }, 'a.txt': 'a' });
  assert.match((await op('copy', [path.join(d, 'f')], path.join(d, 'f'))).errors[0], /into itself/);
  assert.match((await op('copy', [path.join(d, 'a.txt')], d)).errors[0], /the same/);
  assert.match((await op('copy', [path.join(d, 'no.txt')], path.join(d, 'f'))).errors[0], /ENOENT/);
  assert.match((await op('copy', [path.join(d, 'a.txt')], path.join(d, 'a.txt', 'deep'))).errors[0], /EEXIST|ENOTDIR|ENOENT/);
  const r = await op('copy', [path.join(d, 'f')], d, { rename: 'g' });
  assert.deepStrictEqual(r, { errors: [], cancelled: false, skipped: 0 });
  assert.strictEqual(read(d, 'g', 'x.txt'), 'x');
  fs.mkdirSync(path.join(d, 'g', 'a.txt'));
  assert.match((await op('copy', [path.join(d, 'a.txt')], path.join(d, 'g'))).errors[0], /a\.txt: E/); // a folder has the name
});

test('copy keeps the time; what is skipped is counted; a move with something skipped keeps the source', async () => {
  const d = c.dir({ from: { 'a.txt': 'new', 'b.txt': 'b' }, to: { from: { 'a.txt': 'old' } } });
  const when = new Date('2001-02-03T04:05:06Z');
  fs.utimesSync(path.join(d, 'from', 'b.txt'), when, when);
  const r = await op('move', [path.join(d, 'from')], path.join(d, 'to'), { overwrite: 'skip' });
  assert.deepStrictEqual(r, { errors: [], cancelled: false, skipped: 1 });
  assert.strictEqual(read(d, 'to', 'from', 'a.txt'), 'old');
  assert.strictEqual(fs.statSync(path.join(d, 'to', 'from', 'b.txt')).mtimeMs, when.getTime());
  assert.deepStrictEqual(ls(path.join(d, 'from')), ['a.txt', 'b.txt']);
  await op('move', [path.join(d, 'from')], path.join(d, 'to'));
  assert.ok(!fs.existsSync(path.join(d, 'from')));
  assert.strictEqual(read(d, 'to', 'from', 'a.txt'), 'new');
});

test('links are copied as links', async () => {
  const d = c.dir({ from: { real: { 'x.txt': 'x' } }, to: {} });
  fs.symlinkSync(path.join(d, 'from', 'real'), path.join(d, 'from', 'link'), 'junction');
  const link = path.join(d, 'from', 'link'), copy = path.join(d, 'to', 'link');
  const r = await op('copy', [link], path.join(d, 'to'));
  if (r.errors.length) { assert.match(r.errors[0], /EPERM/); return; } // Windows without the right to make links
  assert.ok(fs.lstatSync(copy).isSymbolicLink());
  assert.strictEqual((await op('copy', [link], path.join(d, 'to'), { overwrite: 'skip' })).skipped, 1);
  await op('copy', [link], path.join(d, 'to'));
  assert.ok(fs.lstatSync(copy).isSymbolicLink());
});

test('a copy is paused, goes on, and is cancelled without leaving half a file', async () => {
  const d = c.dir({ 'big.bin': Buffer.alloc(60e6, 7), 'big2.bin': Buffer.alloc(60e6, 8) });
  const r = await c.win.evaluate(async ([dir, sources]) => {
    const seen = []; let stopped = false;
    const off = api.onProgress((p) => {
      if (p.id !== 'pause') return;
      seen.push(p.paused);
      if (seen.length === 1) { api.pauseOp({ id: 'pause', paused: true }); setTimeout(() => api.pauseOp({ id: 'pause', paused: false }), 400); }
      if (!stopped && seen.includes(true) && !p.paused && seen.length > 2) { stopped = true; api.cancelOp('pause'); }
    });
    const res = await api.runOp({ id: 'pause', kind: 'copy', sources, destDir: dir, overwrite: 'all' });
    off();
    return { res, seen };
  }, [path.join(d, 'out'), [path.join(d, 'big.bin'), path.join(d, 'big2.bin')]]);
  assert.ok(r.seen.includes(true), 'it was paused');
  assert.strictEqual(r.res.cancelled, true);
  for (const f of ls(path.join(d, 'out'))) assert.strictEqual(fs.statSync(path.join(d, 'out', f)).size, 60e6, f + ' is whole');
  await c.call('cancelOp', 'no such job');
  await c.call('pauseOp', { id: 'no such job', paused: true });
});

test('conflicts are found under the new name too', async () => {
  const d = c.dir({ 'a.txt': '1', to: { 'a.txt': '2', 'b.txt': '3' } });
  const ask = (rename) => c.call('conflicts', { sources: [path.join(d, 'a.txt')], destDir: path.join(d, 'to'), rename });
  assert.deepStrictEqual(await ask(null), ['a.txt']);
  assert.deepStrictEqual(await ask('b.txt'), ['b.txt']);
  assert.deepStrictEqual(await ask('c.txt'), []);
});

test('delete and new folder report what does not work', async () => {
  const d = c.dir({ 'a.txt': '1' });
  assert.match((await c.call('del', { sources: [path.join(d, 'gone.txt')], permanent: false })).errors[0], /gone\.txt/);
  assert.deepStrictEqual((await c.call('del', { sources: [path.join(d, 'a.txt')], permanent: true })).errors, []);
  assert.ok(!(await c.call('mkdir', path.join(d, 'n', 'm'))).error);
  fs.writeFileSync(path.join(d, 'file'), '');
  assert.ok((await c.call('mkdir', path.join(d, 'file', 'm'))).error);
});

test('zip: pack, look, unpack, skip and overwrite', async () => {
  const d = c.dir({ in: { 'a.txt': 'AAA', empty: {}, sub: { 'b.txt': 'BB' } } });
  const zip = path.join(d, 'new', 'x.zip'), out = path.join(d, 'out');
  assert.deepStrictEqual(await c.call('zipPack', { id: 'z1', sources: [path.join(d, 'in')], archive: zip }), { errors: [] });
  assert.deepStrictEqual(await c.call('zipInspect', { archive: zip, destDir: out }), { files: 2, total: 5, conflicts: [], conflictCount: 0, encrypted: false });
  const un = (overwrite) => c.call('zipUnpack', { id: 'z2', archive: zip, destDir: out, overwrite });
  assert.deepStrictEqual(await un('all'), { errors: [], cancelled: false, skipped: 0 });
  assert.ok(fs.statSync(path.join(out, 'in', 'empty')).isDirectory());
  fs.writeFileSync(path.join(out, 'in', 'a.txt'), 'mine');
  assert.strictEqual((await c.call('zipInspect', { archive: zip, destDir: out })).conflictCount, 2);
  assert.strictEqual((await un('skip')).skipped, 2);
  assert.strictEqual(read(out, 'in', 'a.txt'), 'mine');
  await un('all');
  assert.strictEqual(read(out, 'in', 'a.txt'), 'AAA');
  assert.match((await c.call('zipPack', { id: 'z3', sources: [path.join(d, 'no')], archive: zip })).errors[0], /ENOENT/);
  assert.deepStrictEqual(ls(path.dirname(zip)), ['x.zip'], 'no .part file is left');
});

test('zip: a broken file and a folder instead of an archive', async () => {
  const d = c.dir({ 'bad.zip': 'this is no zip at all, only some text that is long enough' });
  const bad = path.join(d, 'bad.zip');
  assert.ok((await c.call('zipInspect', { archive: bad, destDir: d })).error);
  assert.match((await c.call('zipUnpack', { id: 'b1', archive: bad, destDir: d, overwrite: 'all' })).errors[0], /^bad\.zip: /);
  assert.ok((await c.call('zipList', { archive: bad, inner: '' })).error);
  assert.ok((await c.call('zipExtract', { id: 'b2', archive: bad, inner: '', names: ['x'], destDir: d, overwrite: 'all' })).errors.length);
  assert.ok((await c.call('zipModify', { id: 'b3', archive: bad, mkdirs: ['x'] })).errors.length);
  assert.ok((await c.call('zipTemp', { archive: bad, inner: '', name: 'x' })).error);
  assert.ok(await c.call('zipOpen', { archive: bad, inner: '', name: 'x' }));
});

test('zip: names that would leave the target folder, and links, are not unpacked', async () => {
  const d = c.dir({ out: {} });
  const zip = path.join(d, 'evil.zip');
  for (const [name, bad] of [['AA/evil.txt', '../evil.txt'], ['BB/evil.txt', '///evil.txt'], ['CC/evil.txt', 'C:/evil.txt']]) {
    await rawZip(zip, [[name, 'e']]);
    patch(zip, name, bad);
    assert.match((await c.call('zipUnpack', { id: 'e0', archive: zip, destDir: path.join(d, 'out'), overwrite: 'all' })).errors[0], /relative path|absolute path/);
    assert.deepStrictEqual(ls(path.join(d, 'out')), []);
  }
  await rawZip(zip, [['good.txt', 'g'], ['link', 'good.txt', { mode: 0o120777 }], ['tool.sh', 's', { mode: 0o100755 }]]);
  for (const [how, run] of [['unpack', () => c.call('zipUnpack', { id: 'e1', archive: zip, destDir: path.join(d, 'out'), overwrite: 'all' })],
    ['extract', () => c.call('zipExtract', { id: 'e2', archive: zip, inner: '', names: ['good.txt', 'link'], destDir: path.join(d, 'out'), overwrite: 'all' })]]) {
    const r = await run();
    assert.ok(fs.existsSync(path.join(d, 'out', 'good.txt')), how + JSON.stringify(r));
    assert.ok(!fs.existsSync(path.join(d, 'out', 'link')), how);
  }
});

test('zip as a folder: folders without an entry of their own, one file out under another name', async () => {
  const d = c.dir({ out: {} });
  const zip = path.join(d, 'f.zip');
  await rawZip(zip, [['deep/one/a.txt', 'a'], ['deep/', null], ['deep/b.txt', 'bb'], ['top.txt', 't']]);
  const list = async (inner) => (await c.call('zipList', { archive: zip, inner })).items.map((i) => (i.isDir ? '[' + i.name + ']' : i.name)).sort();
  assert.deepStrictEqual(await list(''), ['[deep]', 'top.txt']);
  assert.deepStrictEqual(await list('deep'), ['[one]', 'b.txt']);
  assert.deepStrictEqual(await list('deep'), ['[one]', 'b.txt'], 'from the cache');
  const r = await c.call('zipExtract', { id: 'x', archive: zip, inner: 'deep', names: ['b.txt'], destDir: path.join(d, 'out'), rename: 'c.txt', overwrite: 'all' });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(read(d, 'out', 'c.txt'), 'bb');
  const t = await c.call('zipTemp', { archive: zip, inner: 'deep/one', name: 'a.txt' });
  assert.strictEqual(read(t.file), 'a');
  assert.match((await c.call('zipTemp', { archive: zip, inner: '', name: 'no.txt' })).error, /not found/);
});

test('zip is changed: add, replace, rename, remove, new folder', async () => {
  const d = c.dir({ 'a.txt': 'new a', more: { 'm.txt': 'm' } });
  const zip = path.join(d, 'm.zip');
  await rawZip(zip, [['a.txt', 'old a'], ['dir/', null], ['dir/x.txt', 'x'], ['dir/y.txt', 'y'], ['gone/z.txt', 'z']]);
  const change = (o) => c.call('zipModify', { id: 'm', archive: zip, ...o });
  const names = async () => { const out = c.dir(); const r = await c.call('zipUnpack', { id: 'q', archive: zip, destDir: out, overwrite: 'all' }); assert.deepStrictEqual(r.errors, []); return fs.readdirSync(out, { recursive: true }).map((f) => f.replace(/\\/g, '/') + (fs.statSync(path.join(out, f)).isFile() ? '=' + read(out, f) : '/')).sort(); };
  assert.deepStrictEqual(await change({ add: [{ abs: path.join(d, 'a.txt'), rel: 'a.txt' }, { abs: path.join(d, 'more'), rel: 'more' }], remove: ['gone'], rename: { from: 'dir', to: 'folder' }, mkdirs: ['fresh', 'more'] }), { errors: [] });
  assert.deepStrictEqual(await names(), ['a.txt=new a', 'folder/', 'folder/x.txt=x', 'folder/y.txt=y', 'fresh/', 'more/', 'more/m.txt=m']);
  assert.ok((await change({ add: [{ abs: path.join(d, 'none'), rel: 'none' }] })).errors.length);
  assert.ok(!fs.existsSync(zip + '.part'));
});

test('archives with a password: asked for, wrong, right', async () => {
  const d = c.dir({ 's.txt': 'secret', 't.txt': 'second' });
  for (const kind of ['zip', '7z']) {
    const archive = path.join(d, 'p.' + kind);
    assert.deepStrictEqual((await c.call('arcPack', { id: 'p', kind, cwd: d, names: ['s.txt', 't.txt'], archive, password: 'pw1', level: 5 })).errors, []);
    let r = await c.call('zipList', { archive, inner: '' });
    assert.deepStrictEqual([r.needPassword, r.wrong], [true, false], kind);
    assert.strictEqual((await c.call('zipTemp', { archive, inner: '', name: 's.txt' })).needPassword, true);
    await c.call('arcSetPassword', { archive, password: 'bad' });
    r = await c.call('zipList', { archive, inner: '' });
    assert.deepStrictEqual([r.needPassword, r.wrong], [true, true], kind);
    const x = await c.call('zipExtract', { id: 'px', archive, inner: '', names: ['s.txt'], destDir: path.join(d, 'no'), overwrite: 'all' });
    assert.match(x.errors[0], /wrong password/);
    await c.call('arcSetPassword', { archive, password: 'pw1' });
    assert.deepStrictEqual((await c.call('zipList', { archive, inner: '' })).items.map((i) => i.name).sort(), ['s.txt', 't.txt']);
    assert.strictEqual(read((await c.call('zipTemp', { archive, inner: '', name: 's.txt' })).file), 'secret');
    const out = path.join(d, 'out-' + kind);
    assert.deepStrictEqual((await c.call('zipExtract', { id: 'py', archive, inner: '', names: ['s.txt', 'none'], destDir: out, overwrite: 'all' })).errors, ['none: not found in archive']);
    assert.strictEqual((await c.call('zipExtract', { id: 'pz', archive, inner: '', names: ['s.txt'], destDir: out, overwrite: 'skip' })).skipped, 1);
    const un = (password) => c.call('arcUnpack', { id: 'pu', archive, destDir: path.join(out, 'all'), overwrite: 'all', password });
    await c.call('arcSetPassword', { archive, password: '' });
    assert.strictEqual((await un('')).needPassword, true);
    assert.match((await un('bad')).errors[0], /wrong password/);
    assert.deepStrictEqual((await un('pw1')).errors, []);
    assert.strictEqual(read(out, 'all', 't.txt'), 'second');
  }
  assert.match((await c.call('zipModify', { id: 'pm', archive: path.join(d, 'p.zip'), mkdirs: ['x'] })).errors[0], /encrypted/);
  assert.ok((await c.call('zipUnpack', { id: 'pq', archive: path.join(d, 'p.zip'), destDir: path.join(d, 'q'), overwrite: 'all' })).errors.every((e) => /encrypted/.test(e)));
});

test('packing with 7za is cancelled; a type it does not know', async () => {
  const d = c.dir({ 'r.bin': require('crypto').randomBytes(30e6) });
  for (const kind of ['7z', 'tgz']) {
    const archive = path.join(d, 'r.' + kind);
    fs.writeFileSync(archive, 'the old one');
    const r = await c.win.evaluate(([o]) => { const p = api.arcPack(o); setTimeout(() => api.cancelOp(o.id), 300); return p; }, [{ id: 'k', kind, cwd: d, names: ['r.bin'], archive, level: 9 }]);
    assert.deepStrictEqual(r, { errors: [], cancelled: true }, kind);
    assert.strictEqual(read(archive), 'the old one', kind + ': the archive that was there is kept');
    assert.ok(!fs.existsSync(archive + '.part'), kind);
  }
  assert.ok((await c.call('arcPack', { id: 'k2', kind: 'nothing', cwd: d, names: ['r.bin'], archive: path.join(d, 'r.x') })).errors.length);
  const z = await c.win.evaluate(([o]) => { const p = api.zipPack(o); setTimeout(() => api.cancelOp(o.id), 60); return p; }, [{ id: 'k3', sources: [path.join(d, 'r.bin')], archive: path.join(d, 'c.zip') }]);
  assert.ok(z.cancelled, JSON.stringify(z));
  assert.ok(!fs.existsSync(path.join(d, 'c.zip')) && !fs.existsSync(path.join(d, 'c.zip.part')));
});

test('a file that another program holds is not packed: that is an error, so "move to archive" keeps the files', { skip: process.platform !== 'win32' }, async () => {
  const d = c.dir({ 'a.txt': 'a', 'locked.txt': 'l' });
  const lock = require('child_process').spawn('powershell.exe', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${path.join(d, 'locked.txt')}','Open','ReadWrite','None'); 'ready'; Start-Sleep 60`], { windowsHide: true });
  try {
    await new Promise((r) => lock.stdout.once('data', r));
    for (const kind of ['7z', 'tgz']) {
      const r = await c.call('arcPack', { id: 'lk', kind, cwd: d, names: ['a.txt', 'locked.txt'], archive: path.join(d, 'l.' + kind) });
      assert.match(r.errors[0], /Not everything was packed.*locked\.txt/s, kind);
    }
  } finally { lock.kill(); }
});

test('the editor writes: a new file, a read-only file, a folder that is not there', async () => {
  const d = c.dir({ 'ro.txt': 'old' });
  const f = path.join(d, 'ro.txt');
  const w = (file, more) => c.win.evaluate(([o]) => api.writeFile({ ...o, data: new TextEncoder().encode('text') }), [{ file, ...more }]);
  assert.deepStrictEqual(await w(path.join(d, 'new.txt')), { ok: true });
  fs.chmodSync(f, 0o444);
  assert.strictEqual((await w(f)).readOnly, true);
  assert.deepStrictEqual(await w(f, { overwriteReadOnly: true }), { ok: true });
  assert.strictEqual(read(f), 'text');
  assert.ok(!(fs.statSync(f).mode & 0o200), 'read-only again');
  fs.chmodSync(f, 0o666);
  assert.match((await w(path.join(d, 'no', 'x.txt'))).error, /ENOENT/);
  assert.match((await w(d)).error, /E/);
});

test('the viewer reads the first bytes only', async () => {
  const d = c.dir({ 'v.txt': '0123456789' });
  const r = await c.win.evaluate(async (f) => { const x = await api.viewRead({ file: f, max: 4 }); return [x.size, new TextDecoder().decode(x.data)]; }, path.join(d, 'v.txt'));
  assert.deepStrictEqual(r, [10, '0123']);
  assert.match((await c.call('viewRead', { file: d, max: 4 })).error, /not a regular file/);
  assert.match((await c.call('viewRead', { file: path.join(d, 'no'), max: 4 })).error, /ENOENT/);
});

test('temporary folders are removed when the program ends', async () => {
  const t = await c.call('mkTemp');
  assert.ok(fs.statSync(t).isDirectory());
  await c.quit();
  await until('the folder is gone', () => !fs.existsSync(t));
  await c.launch();
});
