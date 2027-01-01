'use strict';
// The map of the faces (src/main/facemap.js): who belongs together, the names, the photos that change or go, saving. The faces are made up (helpers/facedata.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const { folder } = require('./helpers/files');
const { person, face } = require('./helpers/facedata');
const { FaceMap, inside } = require('../src/main/facemap');

/** a map with photos: { 'a.jpg': [face, ...] }, grouped */
function mapOf(photos, dir = folder({})) {
  const m = new FaceMap(path.join(dir, 'map'));
  for (const [name, faces] of Object.entries(photos)) m.add({ path: path.join(dir, name), size: 1, mtime: 1, faces });
  m.regroup();
  return m;
}
const many = (who, n, name, o) => Object.fromEntries(Array.from({ length: n }, (_x, i) => [`${name}${i}.jpg`, [face(who, o)]]));
const names = (m, k) => m.photos(k).list.map((f) => path.basename(f)).sort();
const keys = (m) => m.groups.map((g) => m.keyOf(g));
const ANNA = person(), BOB = person(), CARL = person();

describe('who belongs together', () => {
  it('faces that are alike are one group, two single ones none', () => {
    const m = mapOf({ ...many(ANNA, 5, 'a'), ...many(BOB, 4, 'b'), ...many(CARL, 2, 'c') });
    assert.deepEqual(m.groups.map((g) => g.ids.length), [5, 4]);
    assert.deepEqual(names(m, keys(m)[1]), ['b0.jpg', 'b1.jpg', 'b2.jpg', 'b3.jpg']);
  });
  it('two faces of one photo are two people, however alike they are', () => {
    const twin = person([ANNA, 0.97]), m = mapOf(Object.fromEntries([0, 1, 2, 3].map((i) => [`p${i}.jpg`, [face(ANNA), face(twin)]])));
    for (const g of m.groups) assert.equal(m.photosOf(g).length, g.ids.length);
  });
  it('a blurred face comes to its group, but does not make one', () => {
    const m = mapOf({ ...many(ANNA, 3, 'a'), 'dim.jpg': [face(ANNA, { sharp: 3 })], ...many(BOB, 4, 'b', { size: 50 }) });
    assert.deepEqual(m.groups.map((g) => g.ids.length), [4]);
  });
  it('very many faces are looked at in blocks', () => {
    const m = mapOf({ ...many(ANNA, 30, 'a'), ...many(BOB, 30, 'b'), ...many(CARL, 30, 'c') });
    m.regroup({ block: 20 });
    assert.deepEqual(m.groups.map((g) => g.ids.length), [30, 30, 30]);
  });
});

describe('what the user decides', () => {
  it('a name stays at the next update and takes new photos', () => {
    const m = mapOf({ ...many(ANNA, 4, 'a'), ...many(BOB, 4, 'b') }), r = m.name(keys(m)[0], ' Anna ');
    m.add({ path: 'new.jpg', size: 1, mtime: 1, faces: [face(ANNA)] });
    m.regroup();
    assert.deepEqual(m.names().map((n) => [n.name, n.photos]), [['Anna', 5]]);
    assert.equal(m.nameOf(m.find(r.key)), 'Anna');
    assert.deepEqual(m.counts(), { photos: 9, faces: 9, people: 2, named: 1, undo: false });
  });
  it('the same name twice is one person; Undo takes it back', () => {
    const m = mapOf({ ...many(ANNA, 4, 'a'), ...many(BOB, 4, 'b') }), [a, b] = keys(m);
    m.name(a, 'Anna');
    const r = m.name(b, 'ANNA');
    assert.ok(r.joined);
    assert.equal(names(m, r.key).length, 8);
    assert.ok(m.undo());
    assert.deepEqual(m.groups.map((g) => [m.nameOf(g), g.ids.length]), [['Anna', 4], ['', 4]]);
    assert.ok(!m.undo());
  });
  it('joined groups stay together, also without a name', () => {
    const m = mapOf({ ...many(ANNA, 4, 'a'), ...many(BOB, 3, 'b'), ...many(CARL, 3, 'c') }), [a, b] = keys(m), r = m.merge([a, b]);
    m.regroup();
    assert.equal(names(m, r.key).length, 7);
    assert.equal(m.groups.length, 2);
    assert.ok(m.merge([a]).none);
  });
  it('a wrong face leaves the person for good, or goes to another one', () => {
    const m = mapOf({ ...many(ANNA, 5, 'a'), ...many(BOB, 4, 'b') }), [a, b] = keys(m), pa = m.name(a, 'Anna').key;
    const [x, y] = m.find(pa).ids;
    m.move(pa, [x]);
    m.regroup();
    assert.ok(!m.find(pa).ids.includes(x), 'it does not come back');
    const pb = m.name(b, 'Bob').key;
    m.move(pa, [y], 'bob');
    assert.ok(m.find(pb).ids.includes(y));
    const z = m.find(pa).ids[0];
    m.move(pa, [z], 'Carl');
    m.regroup();
    assert.deepEqual(m.names().map((n) => [n.name, n.photos]), [['Anna', 2], ['Bob', 5], ['Carl', 2]], 'the face that is not Anna is like the one that is Carl');
  });
  it('a group may be a part of another one: it is offered', async () => {
    const m = mapOf({ ...many(ANNA, 5, 'a'), ...many(person([ANNA, 0.52]), 4, 'b'), ...many(BOB, 4, 'c') }), [a] = keys(m), r = await m.one(a);
    assert.equal(r.like.length, 1);
    assert.deepEqual(names(m, r.like[0].key), ['b0.jpg', 'b1.jpg', 'b2.jpg', 'b3.jpg']);
    assert.equal(r.faces.length, 5);
    assert.ok(r.faces[0].jpg.length > 100);
  });
});

describe('the photos', () => {
  it('new, changed and gone ones; a folder that cannot be read changes nothing', async () => {
    const d = folder({ in: { 'a.jpg': 'x', 'b.HEIC': 'x', '._a.jpg': 'x', 'c.txt': 'x', deep: { 'd.png': 'x' } } }), root = path.join(d, 'in'), m = new FaceMap(path.join(d, 'map'));
    const first = await m.look([root, path.join(root, 'deep')]);
    assert.deepEqual(first.todo.map((t) => path.basename(t.path)).sort(), ['a.jpg', 'b.HEIC', 'd.png']);
    for (const t of first.todo) m.add({ ...t, faces: [face(ANNA)] });
    m.regroup();
    m.name(keys(m)[0], 'Anna');
    assert.equal((await m.look([root])).todo.length, 0);
    fs.writeFileSync(path.join(root, 'a.jpg'), 'changed');
    const t = (await m.look([root])).todo;
    assert.deepEqual(t.map((x) => path.basename(x.path)), ['a.jpg']);
    const same = { ...face(ANNA), print: m.prints.slice(0, 128) }; // the same face as before
    m.faces.forEach((f, i) => { if (f.photo.endsWith('a.jpg')) same.print = m.prints.slice(i * 128, i * 128 + 128); });
    m.add({ ...t[0], faces: [same] });
    assert.equal(m.faces.at(-1).who, m.people[0].id, 'the face of a changed photo keeps its person');
    fs.renameSync(root, root + '2');
    assert.deepEqual((await m.look([root])).unread, [root]);
    assert.equal(m.files.size, 3);
    fs.renameSync(root + '2', root);
    fs.unlinkSync(path.join(root, 'b.HEIC'));
    await m.look([root]);
    await m.tidy();
    m.regroup();
    assert.deepEqual(m.counts(), { photos: 2, faces: 2, people: 1, named: 1, undo: false });
    assert.equal((await m.one(keys(m)[0])).faces[0].jpg.length, same.jpg.length);
    assert.equal((await m.look([])).all, 0);
    assert.equal(m.files.size, 0, 'a folder that is not chosen any more');
  });
  it('is saved and read again; a damaged file is put aside', async () => {
    const d = folder({}), m = mapOf(many(ANNA, 4, 'a'), d);
    m.name(keys(m)[0], 'Анна');
    await Promise.all([m.save(), m.save()]);
    const n = await new FaceMap(m.dir).load();
    assert.deepEqual(n.names(), m.names());
    assert.deepEqual([...n.prints], [...m.prints.slice(0, 4 * 128)]);
    fs.writeFileSync(path.join(m.dir, 'map.bin'), fs.readFileSync(path.join(m.dir, 'map.bin')).subarray(0, 900));
    const bad = await new FaceMap(m.dir).load();
    assert.ok(bad.damaged);
    assert.equal(bad.files.size, 0);
    assert.ok(fs.readdirSync(m.dir).some((f) => /^map-damaged-\d+\.bin$/.test(f)));
  });
  it('inside(): a folder whose name only begins the same is another one', () => {
    const j = path.join;
    assert.ok(inside(j('a', 'b', 'c.jpg'), j('a', 'b')));
    assert.ok(!inside(j('a', 'bc', 'c.jpg'), j('a', 'b')));
  });
});

it('an update that was cut off: the faces that were saved are grouped at the next start', async () => {
  const d = path.join(folder({}), 'map'), m = new FaceMap(d);
  for (let i = 0; i < 4; i++) m.add({ path: `a${i}.jpg`, size: 1, mtime: 1, faces: [face(ANNA)] });
  await m.save();
  const start = async () => {
    const c = fork(path.join(__dirname, '..', 'src', 'main', 'facemap-proc.js'));
    try { return await new Promise((ok) => { c.on('message', ok); c.send({ n: 1, cmd: 'load', dir: d }); }); } finally { c.kill(); }
  };
  assert.equal((await start()).people, 1);
  assert.equal((await new FaceMap(d).load()).stale, false);
});

it('the process answers, and does not fall over a bad question', async () => {
  const c = fork(path.join(__dirname, '..', 'src', 'main', 'facemap-proc.js')), d = folder({});
  let n = 0;
  const ask = (q) => new Promise((ok) => { const id = ++n, on = (m) => { if (m.n === id) { c.off('message', on); ok(m); } }; c.on('message', on); c.send({ n: id, ...q }); });
  try {
    assert.equal((await ask({ cmd: 'load', dir: path.join(d, 'map') })).photos, 0);
    for (let i = 0; i < 3; i++) { const f = face(ANNA); await ask({ cmd: 'add', photo: { path: `p${i}.jpg`, size: 1, mtime: 1, faces: [{ ...f, print: [...f.print], jpg: [...f.jpg] }] } }); }
    assert.equal((await ask({ cmd: 'group' })).people, 1);
    const { list } = await ask({ cmd: 'list' });
    await ask({ cmd: 'name', key: list[0].key, name: 'Anna' });
    assert.deepEqual((await ask({ cmd: 'names' })).names.map((x) => x.name), ['Anna']);
    assert.equal((await ask({ cmd: 'nothing' })).error, 'unknown');
    assert.ok((await ask({ cmd: 'merge' })).error);
    assert.ok((await ask({ cmd: 'halt' })).n);
  } finally { c.kill(); }
});
