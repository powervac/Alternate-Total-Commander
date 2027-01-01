'use strict';
// Where the data of the program are (src/main/datafolder.js): next to the program, never in %APPDATA% of a portable copy.
const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { folder } = require('./helpers/files');
const { follow, point, dataFolder, takeOver, movedFrom, forget, whyNot, ended, copyTo, removeOld } = require('../src/main/datafolder');

it('next to the exe, next to the sources, or where it was asked for', () => {
  const at = (env, o) => dataFolder({ env, packaged: true, given: false, source: 'src', ...o });
  assert.equal(at({ PORTABLE_EXECUTABLE_DIR: 'here' }), path.join('here', 'Commander-data'));
  assert.equal(at({}, { packaged: false }), path.join('src', 'Commander-data'));
  assert.equal(at({ PORTABLE_EXECUTABLE_DIR: 'here' }, { given: true }), path.join('here', 'Commander-data'));
  assert.equal(at({}), null);
  assert.equal(at({}, { packaged: false, given: true }), null);
  assert.equal(at({ PORTABLE_EXECUTABLE_DIR: 'here', COMMANDER_USER_DATA: 'x' }), null);
});
it('the settings are taken over once, without the caches', () => {
  const d = folder({ old: { 'Local Storage': { a: 'settings' }, Cache: { b: 'x' }, faces: { 'map.bin': 'names' }, lockfile: '' } }), old = path.join(d, 'old'), data = path.join(d, 'data');
  fs.mkdirSync(data + '.part');
  fs.writeFileSync(path.join(data + '.part', 'half'), 'a copy that was cut off');
  assert.ok(takeOver(data, old));
  assert.deepEqual(fs.readdirSync(data).sort(), ['Local Storage', 'faces', 'moved.json']);
  assert.equal(fs.readFileSync(path.join(data, 'faces', 'map.bin'), 'utf8'), 'names');
  fs.writeFileSync(path.join(old, 'faces', 'map.bin'), 'other');
  assert.ok(!takeOver(data, old));
  assert.equal(fs.readFileSync(path.join(data, 'faces', 'map.bin'), 'utf8'), 'names');
  assert.deepEqual(fs.readdirSync(d).sort(), ['data', 'old']);
  assert.ok(!takeOver(path.join(d, 'new'), path.join(d, 'nothing')));
});

/** a portable copy in the folder old: an exe and its data */
function copy() {
  const d = folder({ old: { 'my.exe': 'program', 'other.txt': 'of the user', 'Commander-data': { 'Local Storage': { a: 'settings' }, GPUCache: { x: 'x' }, plugins: { Cache: { rom: 'of the user' } }, faces: { 'map.bin': 'names' } } }, new: {} });
  return { d, exe: path.join(d, 'old', 'my.exe'), data: path.join(d, 'old', 'Commander-data'), to: path.join(d, 'new') };
}
it('the program and its data go to another folder; the old ones are deleted afterwards, other files stay', async () => {
  const at = copy(), now = copyTo(at);
  assert.equal(fs.readFileSync(now.exe, 'utf8'), 'program');
  assert.deepEqual(fs.readdirSync(now.data).sort(), ['Local Storage', 'faces', 'moved.json', 'plugins']);
  assert.equal(fs.readFileSync(path.join(now.data, 'plugins', 'Cache', 'rom'), 'utf8'), 'of the user');
  assert.equal(movedFrom(now.data), at.data);
  assert.ok(fs.existsSync(path.join(at.data, 'faces', 'map.bin')), 'nothing is deleted before the new one runs');
  assert.equal(await removeOld(at, now.data, ''), false, 'not without the note of the move');
  assert.equal(await removeOld(at, now.data, movedFrom(now.data)), true);
  assert.deepEqual(fs.readdirSync(path.join(at.d, 'old')), ['other.txt']);
  forget(now.data);
  assert.equal(movedFrom(now.data), '');
});
it('folders that are refused, and a copy that fails leaves nothing behind', () => {
  const at = copy(), no = (to) => whyNot({ ...at, to });
  assert.equal(no(at.to), '');
  assert.equal(no(path.join(at.d, 'not', 'there yet')), '');
  assert.match(no(path.dirname(at.exe)), /already/);
  assert.match(no(path.join(at.data, 'x')), /belongs to the data/);
  assert.match(no('relative'), /Choose a folder/);
  assert.match(no(path.join(at.exe, 'x')), /may not write/);
  const real = fs.cpSync;
  fs.cpSync = (a, b, o) => { real(a, b, o); fs.rmSync(path.join(b, 'faces', 'map.bin')); };
  try { assert.throws(() => copyTo(at), /not complete/); } finally { fs.cpSync = real; }
  assert.deepEqual(fs.readdirSync(at.to), []);
  copyTo(at);
  assert.match(no(at.to), /copy of the program/);
});
it('waits for the end of a process', () => {
  const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300)']);
  assert.ok(!ended(process.pid, 150));
  assert.ok(ended(c.pid, 10000));
});

it('only the data go, a note shows the way; they can come back', async () => {
  const { d, data } = copy(), base = data, now = copyTo({ exe: null, data, to: path.join(d, 'new') });
  assert.equal(now.exe, null);
  assert.deepEqual(follow(base), { data: base });
  point(base, now.data);
  assert.equal(await removeOld({ exe: null, data }, now.data, movedFrom(now.data)), true);
  assert.deepEqual(fs.readdirSync(base), ['folder.json']);
  assert.deepEqual(follow(base), { data: now.data });
  assert.match(whyNot({ exe: null, data: now.data, to: path.join(d, 'new') }), /already/);
  const back = copyTo({ exe: null, data: now.data, to: path.dirname(base) });
  point(base, back.data);
  assert.deepEqual(follow(base), { data: base });
  assert.equal(fs.readFileSync(path.join(base, 'faces', 'map.bin'), 'utf8'), 'names');
  assert.equal(await removeOld({ exe: null, data: now.data }, base, movedFrom(base)), true);
  assert.ok(!fs.existsSync(now.data));
  fs.writeFileSync(path.join(base, 'folder.json'), JSON.stringify({ data: path.join(d, 'no disk') }));
  assert.deepEqual(follow(base), { data: base, missing: path.join(d, 'no disk') });
});
