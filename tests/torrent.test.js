'use strict';
// A torrent as a disk (src/main/torrent.js + torrent-proc.js) with a real tracker and a real other computer, both on 127.0.0.1 (tests/helpers/seeder.js).
process.env.COMMANDER_TORRENT_LOCAL = '1';
process.env.COMMANDER_TORRENT_IDLE = '700';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { folder } = require('./helpers/files');
const { seeder } = require('./helpers/seeder');
const { Torrentfs, tree, shutdown } = require('../src/main/torrent');

const film = crypto.randomBytes(9 * 1024 * 1024 + 123), note = Buffer.from('the note');
let s;
test.before(async () => { s = await seeder({ 'film.mp4': film, 'sub/note.txt': note, 'sub/empty.txt': '' }); });
test.after(async () => { shutdown(); await s.stop(); });
const open = async (o) => { const d = folder({ 'x.torrent': s.file, data: {} }), t = new Torrentfs(); await t.connect({ id: 'torrent:1', dir: path.join(d, 'data'), ...(o || { file: path.join(d, 'x.torrent') }) }); return [t, d]; };
const all = async (res) => { const c = []; for await (const x of res) c.push(x); return Buffer.concat(c); };
const until = async (fn) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('waited in vain'); };

test('a .torrent shows its files without asking anybody; a part, a whole file, the note', async () => {
  const [t, d] = await open();
  assert.equal(t.name, 'The Films');
  assert.deepEqual((await t.list('/')).map((x) => [x.name, x.isDir, x.size]).sort(), [['film.mp4', false, film.length], ['sub', true, -1]]);
  assert.deepEqual((await t.list('/sub')).map((x) => [x.name, x.size]).sort(), [['empty.txt', 0], ['note.txt', 8]]);
  assert.deepEqual(await t.status('/film.mp4'), { n: (await t.status('/film.mp4')).n - 1, peers: 0, down: 0, up: 0, done: 0, error: '' });
  assert.equal(s.uploaded(), 0);
  let r = await t.openDownload('/film.mp4', 'bytes=5000000-5000099');
  assert.deepEqual([r.statusCode, r.headers['content-range'], r.headers['content-length']], [206, `bytes 5000000-5000099/${film.length}`, '100']);
  assert.ok((await all(r)).equals(film.subarray(5000000, 5000100)));
  assert.ok((await t.status('/film.mp4')).peers > 0);
  assert.ok((await t.status('/film.mp4')).done < 0.9, 'not the whole film for a part of it');
  r = await t.openDownload('/film.mp4', 'bytes=0-0'); assert.ok((await all(r)).equals(film.subarray(0, 1)));
  r = await t.openDownload('/film.mp4', 'bytes=-10'); assert.ok((await all(r)).equals(film.subarray(-10)));
  r = await t.openDownload('/film.mp4', 'bytes=99999999-'); assert.equal(r.statusCode, 416); r.resume();
  let n = 0; await t.download('/film.mp4', path.join(d, 'copy'), { onData: (x) => { n += x; } });
  assert.ok(fs.readFileSync(path.join(d, 'copy')).equals(film)); assert.equal(n, film.length);
  await t.download('/sub/note.txt', path.join(d, 'note')); assert.equal(fs.readFileSync(path.join(d, 'note'), 'utf8'), 'the note');
  await t.download('/sub/empty.txt', path.join(d, 'empty')); assert.equal(fs.statSync(path.join(d, 'empty')).size, 0);
  // the others are left when nothing is read; what was fetched is still there, and the next file works again
  await until(async () => (await t.status('/film.mp4')).peers === 0);
  const before = s.uploaded(); assert.ok((await all(await t.openDownload('/film.mp4', 'bytes=0-9'))).equals(film.subarray(0, 10))); assert.equal(s.uploaded(), before);
  for (const f of ['mkdir', 'rename', 'remove', 'upload']) await assert.rejects(t[f]('/x'), /cannot be changed/);
  await assert.rejects(t.list('/none'), /not in the torrent/); assert.throws(() => t.find('/none'), /not in the torrent/);
  await t.logout(); assert.ok(!fs.existsSync(path.join(d, 'data')), 'what was fetched is removed');
  await assert.rejects(t.warm('/film.mp4'), /closed/);
});

test('a magnet link; the beginning and the end for a player', async () => {
  const [t] = await open({ magnet: s.magnet });
  assert.deepEqual([t.name, t.hash], ['The Films', s.hash]);
  assert.deepEqual((await t.list('/')).map((x) => x.name).sort(), ['film.mp4', 'sub']);
  assert.equal((await t.warm('/film.mp4')).stopped, false);
  const { done } = await t.status('/film.mp4'); assert.ok(done > 0.3 && done < 0.95, 'the two ends are here: ' + done);
  await t.logout();
});

test('slow: the waiting is stopped, a copy is stopped, the torrent is closed while it is read', async () => {
  s.limit(40000);
  try {
    const [t, d] = await open();
    const w = t.warm('/film.mp4'); await until(async () => (await t.status('/film.mp4')).peers > 0); await t.cool(); assert.equal((await w).stopped, true);
    let req; const c = t.download('/film.mp4', path.join(d, 'copy'), { onReq: (r) => { req = r; } }); c.catch(() => {}); await until(async () => (await t.status('/film.mp4')).down >= 0 && req); await new Promise((r) => setTimeout(r, 200)); req.destroy(); await assert.rejects(c);
    const r = await t.openDownload('/film.mp4', 'bytes=4000000-'), end = all(r); end.catch(() => {}); await t.logout(); await assert.rejects(end);
  } finally { s.limit(-1); }
});

test('what is no torrent, nobody answers', async () => {
  const d = folder({ 'bad.torrent': 'no torrent', data: {} });
  await assert.rejects(new Torrentfs().connect({ id: 'b', file: path.join(d, 'bad.torrent'), dir: d }), /damaged/);
  for (const magnet of ['http://x/', '', 'magnet:?dn=x']) await assert.rejects(new Torrentfs().connect({ id: 'b', magnet, dir: d }), /not a magnet link/);
  await assert.rejects(new Torrentfs().connect({ id: 'b', magnet: 'magnet:?xt=urn:btih:' + 'ab'.repeat(20), dir: path.join(d, 'data'), wait: 300 }), /Nobody/);
});

test('names: out of the folder, twice, not allowed by the system, filling', () => {
  const show = (files, name) => Object.fromEntries([...tree(files.map((p) => ({ path: p, size: 1 })), name)].map(([k, l]) => [k, l.map((x) => x.name)]));
  assert.deepEqual(show(['T/../../evil.exe', 'T/a/./b.txt', 'T\\c.txt', 'T/.pad/12']), { '/': ['_', 'a', 'c.txt'], '/_': ['_'], '/_/_': ['evil.exe'], '/a': ['_'], '/a/_': ['b.txt'] });
  assert.deepEqual(show(['one.mkv']), { '/': ['one.mkv'] });
  assert.deepEqual(show(['T/A.txt', 'T/a.txt']), { '/': ['A.txt', 'a (2).txt'] });
  if (process.platform === 'win32') assert.deepEqual(show(['T/what: is?.mkv', 'T/end. ']), { '/': ['what_ is_.mkv', 'end'] });
});
