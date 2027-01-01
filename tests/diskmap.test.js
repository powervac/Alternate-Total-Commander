'use strict';
// Disk Usage Map: reading of folders, the sums of the kinds, the biggest files and the places of the tiles (src/main/diskmap.js), its process.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const { folder } = require('./helpers/files');
const { DiskMap, KINDS, kindOf, topPlaces, squarify } = require('../src/main/diskmap');

const K = 1024, big = (n) => Buffer.alloc(n * K, 1);
const read = async (...roots) => { const m = new DiskMap(roots); await m.run(); return m; };
const tree = () => folder({ 'film.mkv': big(400), 'note.txt': big(20), pics: { 'a.JPG': big(100), deep: { 'b.png': big(60), 'c.bin': big(30) } }, empty: {} });
const sizes = (m, n) => Object.fromEntries(m.view({ node: n }).kinds.filter((k) => k.size).map((k) => [k.kind, Math.round(k.size / K / 10) * 10]));
const find = (m, name) => m.name.indexOf(name);

describe('the files', () => {
  it('have kinds by their endings', () => {
    assert.deepEqual(['a.MP4', 'b.jpeg', 'c.flac', 'd.iso', 'e.dll', 'f.pdf', 'g.xyz', 'README', '.zip'].map((n) => KINDS[kindOf(n)]), ['video', 'picture', 'music', 'archive', 'program', 'document', 'other', 'other', 'other']);
  });
  it('are summed up for every folder', async () => {
    const d = tree(), m = await read(d), v = m.view({});
    assert.equal(v.busy, false);
    assert.equal(v.files, 5);
    assert.deepEqual(sizes(m), { video: 400, picture: 160, document: 20, other: 30 });
    assert.deepEqual(sizes(m, find(m, 'pics')), { picture: 160, other: 30 });
    assert.equal(v.size, v.kinds.reduce((s, k) => s + k.size, 0));
    assert.equal(v.up, null);
    const p = m.view({ node: find(m, 'deep') });
    assert.deepEqual(p.crumbs.map((c) => c.name), [d, 'pics', 'deep']);
    assert.equal(p.up, find(m, 'pics'));
    assert.equal(m.view({ node: 99999 }).node, v.node, 'an unknown folder: the top');
  });
  it('with two names take their space once', async () => {
    const d = tree();
    fs.linkSync(path.join(d, 'film.mkv'), path.join(d, 'pics', 'again.mkv'));
    assert.equal(sizes(await read(d)).video, 400);
  });
  it('behind a link to a folder are not counted', async () => {
    const d = tree(), o = folder({ 'x.avi': big(50) });
    fs.symlinkSync(o, path.join(d, 'link'), 'junction');
    assert.equal(sizes(await read(d)).video, 400);
  });
  it('tell what they are', async () => {
    const d = tree(), m = await read(d), i = m.info(find(m, 'a.JPG')), p = m.info(find(m, 'pics'));
    assert.deepEqual([i.path, i.dir, i.length, i.isDir, KINDS[i.kind]], [path.join(d, 'pics', 'a.JPG'), path.join(d, 'pics'), 100 * K, false, 'picture']);
    assert.ok(Math.abs(i.mtime - Date.now()) < 60000);
    assert.deepEqual([p.isDir, p.files, KINDS[p.kind]], [true, 3, 'picture']);
    assert.equal(m.info(0), null);
    assert.equal(m.info('x'), null);
  });
  it('the biggest ones come first, also of one kind', async () => {
    const m = await read(tree()), names = (v) => v.top.map((x) => x.name);
    assert.deepEqual(names(m.view({})), ['film.mkv', 'a.JPG', 'b.png', 'c.bin', 'note.txt']);
    assert.deepEqual(names(m.view({ kind: KINDS.indexOf('picture') })), ['a.JPG', 'b.png']);
    assert.deepEqual(m.biggest(0, null, 1).map((x) => x.name), ['film.mkv']);
  });
  it('that are deleted go out of all sums', async () => {
    const d = tree(), m = await read(d), n = find(m, 'a.JPG');
    assert.equal(m.gone(n), false, 'it is still there');
    assert.equal(m.gone(find(m, 'pics')), false);
    fs.rmSync(path.join(d, 'pics', 'a.JPG'));
    assert.equal(m.gone(n), true);
    assert.equal(m.gone(n), false, 'only once');
    assert.deepEqual(sizes(m), { video: 400, picture: 60, document: 20, other: 30 });
    assert.equal(m.view({}).files, 4);
  });
});

describe('the places', () => {
  it('one inside another one is not read twice', async () => {
    const d = tree();
    assert.deepEqual(topPlaces([path.join(d, 'pics'), d, d]), [path.resolve(d)]);
    assert.deepEqual(topPlaces([d, d + 'x']).length, 2);
  });
  it('several together have a top of their own', async () => {
    const a = tree(), b = folder({ 'x.zip': big(40) }), m = await read(a, b), v = m.view({ w: 1600, h: 1000 });
    assert.deepEqual([v.node, v.files, v.up, v.crumbs.length], [0, 6, null, 1]);
    assert.deepEqual(v.tiles.filter((t) => t.t === 'head').map((t) => t.name).filter((n) => path.isAbsolute(n || '')), [a, b]);
    assert.equal(m.view({ node: m.roots[1].node }).up, 0);
  });
  it('a folder that is not there is empty, a stopped scan ends', async () => {
    const m = await read(path.join(tree(), 'nowhere'));
    assert.deepEqual([m.view({ w: 100, h: 100 }).tiles, m.unread], [[], 1]);
    const s = new DiskMap([tree()]), end = s.run();
    s.stop();
    await end;
    assert.deepEqual([s.busy, s.view({}).stopped], [false, true]);
  });
  it('of a whole disk: what cannot be read is shown as the system', async () => {
    const root = path.parse(__dirname).root, m = new DiskMap([root]);
    m.walk = async (r) => { m.add(r.node, 'x.mp4', 0, 5000); m.grow(r.node, [5000, 0, 0, 0, 0, 0, 0, 0], 1); };
    await m.run();
    const v = m.view({ w: 500, h: 400 }), r = m.roots[0];
    assert.equal(v.size, r.used);
    assert.equal(v.kinds.at(-1).size, r.used - 5000);
    assert.equal(v.disks[0].free, r.free);
    assert.deepEqual(v.top.map((x) => x.name), ['x.mp4'], 'it is no file of the list');
  });
});

describe('the tiles', () => {
  it('fill the rectangle without lying on each other, each as big as its share', () => {
    for (const [w, h] of [[300, 200], [50, 700], [1000, 31]]) {
      const areas = [50, 30, 9, 5, 3, 1, 1, 1].map((x) => ({ a: (x / 100) * w * h })), got = [];
      squarify(areas, 10, 20, w, h, (it, x, y, tw, th) => got.push({ it, x, y, w: tw, h: th }));
      assert.equal(got.length, areas.length);
      for (const t of got) {
        assert.ok(Math.abs(t.w * t.h - t.it.a) < 0.01, 'the area');
        assert.ok(t.x >= 10 - 1e-6 && t.y >= 20 - 1e-6 && t.x + t.w <= 10 + w + 1e-6 && t.y + t.h <= 20 + h + 1e-6, 'inside');
        for (const o of got) if (o !== t) assert.ok(Math.min(t.x + t.w, o.x + o.w) - Math.max(t.x, o.x) < 1e-6 || Math.min(t.y + t.h, o.y + o.h) - Math.max(t.y, o.y) < 1e-6, 'apart');
      }
    }
  });
  it('of folders have a head; many small files are one tile', async () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['s' + i + '.txt', big(4)]));
    const m = await read(folder({ 'film.mkv': big(9000), pics: { 'a.jpg': big(6000), 'b.jpg': big(5000) }, many })), v = m.view({ w: 300, h: 200 });
    assert.ok(v.tiles.some((t) => t.t === 'head' && t.name === 'pics' && t.head));
    assert.ok(v.tiles.some((t) => t.t === 'file' && t.name === 'film.mkv'));
    const rest = v.tiles.find((t) => t.t === 'rest');
    assert.deepEqual([rest.count, KINDS[rest.k], rest.n], [300, 'document', find(m, 'many')]);
    assert.ok(m.view({ w: 30, h: 20 }).tiles.some((t) => t.t === 'dir'), 'a folder too small to look into');
  });
});

it('the process answers', async () => {
  const c = fork(path.join(__dirname, '..', 'src', 'main', 'diskmap-proc.js')), d = tree();
  let n = 0;
  const ask = (q) => new Promise((ok) => { const my = ++n, f = (m) => { if (m.n === my) { c.off('message', f); ok(m); } }; c.on('message', f); c.send({ n: my, ...q }); });
  try {
    assert.equal((await ask({ cmd: 'view' })).none, true);
    assert.equal((await ask({ cmd: 'start', roots: [d, d + 'no'] })).missing, d + 'no');
    assert.equal((await ask({ cmd: 'start', roots: [d] })).ok, true);
    let v;
    do v = await ask({ cmd: 'view', w: 200, h: 100 }); while (v.busy);
    assert.equal(v.files, 5);
    assert.equal((await ask({ cmd: 'info', node: v.top[0].node })).info.name, 'film.mkv');
    assert.equal((await ask({ cmd: 'gone', node: v.top[0].node })).ok, false);
    assert.equal((await ask({ cmd: 'stop' })).ok, true);
    assert.ok((await ask({ cmd: 'nothing' })).error);
  } finally { c.kill(); }
});

it('an .asar file is not kept open by the process of the map: another program can delete it', async (t) => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { fork } = require('node:child_process');
  let exe = ''; try { exe = require('electron'); } catch { /* not installed */ }
  const sample = exe && path.join(path.dirname(exe), 'resources', 'default_app.asar');
  if (!sample || !fs.existsSync(sample)) return t.skip('no Electron here');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diskmap-asar-')); const file = path.join(dir, 'app.asar'); fs.copyFileSync(sample, file);
  const p = fork(path.join(__dirname, '..', 'src', 'main', 'diskmap-proc.js'), [], { execPath: exe, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  let n = 0; const ask = (m) => new Promise((ok) => { const id = ++n; const on = (a) => { if (a.n === id) { p.off('message', on); ok(a); } }; p.on('message', on); p.send({ n: id, ...m }); });
  try {
    await ask({ cmd: 'start', roots: [dir] });
    let info = null; for (let i = 0; i < 100 && !info; i++) { await new Promise((ok) => setTimeout(ok, 50)); info = (await ask({ cmd: 'info', node: 2 })).info; }
    assert.ok(info, 'the file was read');
    fs.unlinkSync(file);
    assert.equal(fs.existsSync(file), false);
  } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});
