'use strict';
// The tools of the Files menu (src/main/filetools.js), called like the program calls them (ipcMain.handle -> function).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { folder, zip } = require('./helpers/files');
const ft = require('../src/main/filetools');

const calls = {};
const jobs = new Map();
ft.register({ handle: (n, f) => { calls[n] = f; } }, jobs);
const call = (n, a) => calls['ft:' + n](null, a);
/** the same with a job that is cancelled at once */
const cancelled = (n, a) => { const p = call(n, { ...a, id: 'c' }); jobs.get('c').cancel = true; return p; };
const read = (...p) => fs.readFileSync(path.join(...p), 'latin1');
const win = { skip: process.platform !== 'win32' };

describe('attributes', () => {
  it('are read, a mixed selection has no common value', win, async () => {
    const d = folder({ a: '', b: '' });
    const [a, b] = [path.join(d, 'a'), path.join(d, 'b')];
    assert.deepEqual(await call('attrsSet', { files: [a], flags: { ro: true, hidden: true, archive: false, system: null } }), { errors: [], count: 1 });
    const one = await call('attrsGet', { files: [a] });
    assert.deepEqual([one.ro, one.hidden, one.archive, one.system, one.count], [true, true, false, false, 1]);
    const two = await call('attrsGet', { files: [a, b] });
    assert.deepEqual([two.ro, two.hidden, two.system, two.count], [null, null, false, 2]);
    await call('attrsSet', { files: [a], flags: { ro: false, hidden: false } });
    assert.equal((await call('attrsGet', { files: [a] })).hidden, false);
  });
  it('with everything inside, the date too; what fails is named', async () => {
    const d = folder({ f: { s: { x: '' }, y: '' } });
    const when = Date.UTC(2005, 1, 3);
    const r = await call('attrsSet', { files: [path.join(d, 'f'), path.join(d, 'none')], flags: { mtime: when }, recursive: true });
    assert.equal(r.count, 5);
    assert.deepEqual(r.errors.map((e) => e.split(':')[0]), ['none']);
    for (const f of ['f', 'f/s', 'f/s/x', 'f/y']) assert.equal(fs.statSync(path.join(d, f)).mtimeMs, when, f);
    assert.equal((await call('attrsSet', { files: [path.join(d, 'none')], flags: { ro: true } })).errors.length, 1);
    assert.match((await call('attrsGet', { files: [path.join(d, 'none')] })).error, /ENOENT/);
  });
});

describe('properties and space', () => {
  it('of a file and of a folder', async () => {
    const d = folder({ f: { s: { x: '123' }, y: '4'.repeat(5000) } });
    const f = await call('props', { file: path.join(d, 'f'), id: 1 });
    assert.deepEqual([f.name, f.isDir, f.files, f.dirs, f.bytes, f.cancelled], ['f', true, 2, 1, 5003, false]);
    assert.deepEqual([(await call('props', { file: path.join(d, 'f', 'y') })).bytes], [5000]);
    assert.deepEqual(await call('space', { paths: [path.join(d, 'f'), path.join(d, 'none')] }), { files: 2, dirs: 2, bytes: 5003, onDisk: 4096 * 3, cancelled: false });
    assert.equal((await cancelled('space', { paths: [d] })).cancelled, true);
    assert.equal(jobs.size, 0);
    assert.match((await call('props', { file: path.join(d, 'none') })).error, /ENOENT/);
  });
});

describe('checksums', () => {
  it('one file for each, one for all, and the check', async () => {
    const d = folder({ f: { 'a.txt': 'abc', 'b c.txt': '' } });
    const f = path.join(d, 'f');
    await call('checksumCreate', { files: [path.join(f, 'a.txt')], algo: 'md5' });
    assert.equal(read(f, 'a.txt.md5'), '900150983cd24fb0d6963f7d28e17f72 *a.txt\r\n');
    fs.rmSync(path.join(f, 'a.txt.md5'));
    assert.deepEqual((await call('checksumCreate', { files: [f], algo: 'crc32', single: true })).created, [path.join(f, 'f.sfv')]);
    assert.deepEqual(read(f, 'f.sfv').split('\r\n').sort(), ['', 'a.txt 352441c2', 'b c.txt 00000000']);
    assert.ok((await call('checksumVerify', { file: path.join(f, 'f.sfv') })).results.every((r) => r.ok));
    fs.writeFileSync(path.join(f, 'a.txt'), 'abd'); fs.rmSync(path.join(f, 'b c.txt'));
    assert.deepEqual((await call('checksumVerify', { file: path.join(f, 'f.sfv') })).results.map((r) => r.status).sort(), ['MISMATCH', 'missing']);
    const two = folder({ a: '1', b: '2' });
    assert.deepEqual((await call('checksumCreate', { files: [path.join(two, 'a'), path.join(two, 'b')], algo: 'sha1', single: true })).created, [path.join(two, path.basename(two) + '.sha1')]);
  });
  it('what cannot be done', async () => {
    const d = folder({ e: {}, 'x.txt': '', 'n.md5': '; comment\n# too\n\nnothing', a: '1' });
    assert.equal((await call('checksumCreate', { files: [path.join(d, 'e')], algo: 'md5' })).error, 'No files to process');
    assert.match((await call('checksumVerify', { file: path.join(d, 'x.txt') })).error, /Unknown/);
    assert.match((await call('checksumVerify', { file: path.join(d, 'n.md5') })).error, /no entries/);
    const make = call('checksumCreate', { files: [path.join(d, 'a')], algo: 'md5', id: 'late' });
    const job = jobs.get('late');
    let n = 0;
    Object.defineProperty(job, 'cancel', { get: () => ++n > 2 }); // stopped while the file is read
    assert.deepEqual(await make, { cancelled: true });
    fs.writeFileSync(path.join(d, 'l.md5'), '900150983cd24fb0d6963f7d28e17f72 *a');
    assert.deepEqual(await cancelled('checksumVerify', { file: path.join(d, 'l.md5') }), { results: [], algo: 'md5', cancelled: true });
  });
});

describe('split and combine', () => {
  const data = '0123456789';
  const parts = async (more = {}) => { const d = folder({ 'x.bin': data, ...more }); assert.equal((await call('split', { file: path.join(d, 'x.bin'), partSize: 4, destDir: path.join(d, 'p') })).parts.length, 3); return d; };
  it('there and back, from any part or the .crc', async () => {
    const d = await parts();
    const p = path.join(d, 'p');
    assert.deepEqual(fs.readdirSync(p), ['x.bin.001', 'x.bin.002', 'x.bin.003', 'x.bin.crc']);
    assert.equal(read(p, 'x.bin.crc'), 'filename=x.bin\r\nsize=10\r\ncrc32=A684C7C6\r\n');
    for (const [i, first] of ['x.bin.002', 'x.bin.crc'].entries()) {
      const r = await call('combine', { first: path.join(p, first), destDir: path.join(d, 'o' + i) });
      assert.deepEqual([r.parts, r.check], [3, 'The size and the checksum agree with the .crc file.']);
      assert.equal(read(r.out), data);
    }
    assert.match((await call('combine', { first: path.join(p, 'x.bin.001'), destDir: d })).error, /already exists/);
  });
  it('damaged, missing, without .crc, a name with a path in the .crc', async () => {
    const d = await parts();
    const p = path.join(d, 'p');
    const go = async (first = 'x.bin.001') => { fs.rmSync(path.join(d, 'o'), { recursive: true, force: true }); return call('combine', { first: path.join(p, first), destDir: path.join(d, 'o') }); };
    fs.writeFileSync(path.join(p, 'x.bin.003'), 'zz');
    assert.match((await go()).check, /checksum .* does not match/);
    fs.rmSync(path.join(p, 'x.bin.003'));
    assert.match((await go()).check, /size \(8\) does not match/);
    fs.writeFileSync(path.join(p, 'x.bin.crc'), 'filename=..\\..\\evil\r\nnonsense');
    assert.equal(path.basename((await go()).out), 'x.bin');
    fs.rmSync(path.join(p, 'x.bin.crc'));
    assert.equal((await go()).check, '');
    assert.match((await go('x.bin')).error, /Choose a part/);
    assert.match((await go('y.0001')).error, /y\.0001 was not found/);
    assert.deepEqual(fs.readdirSync(path.join(d, 'o')), []);
    const c = cancelled('combine', { first: path.join(p, 'x.bin.001'), destDir: path.join(d, 'c') });
    assert.deepEqual(await c, { cancelled: true });
    assert.deepEqual(fs.readdirSync(path.join(d, 'c')), []);
  });
  it('sizes that make no sense', async () => {
    const d = folder({ big: Buffer.alloc(10000) });
    const s = (partSize) => ({ file: path.join(d, 'big'), partSize, destDir: d });
    assert.match((await call('split', s(0))).error, /bytes per file/);
    assert.match((await call('split', s(1))).error, /9999/);
    assert.deepEqual(await cancelled('split', s(100)), { cancelled: true, parts: [] });
  });
});

describe('compare', () => {
  const cmp = async (a, b) => { const d = folder({ a, b }); return call('compare', { a: path.join(d, 'a'), b: path.join(d, 'b') }); };
  it('the same; lines; bytes', async () => {
    assert.deepEqual(await cmp('x', 'x'), { same: true, size: 1 });
    assert.deepEqual((await cmp('1\n2\n3\nend', '1\nx\n3\n4\nend')).diff.map((l) => l.t + (l.a || l.b)), ['=1', '-2', '+x', '=3', '+4', '=end']);
    assert.deepEqual((await cmp('1\n2', '1')).diff.map((l) => l.t), ['=', '-']);
    assert.deepEqual((await cmp('1', '1\n2')).diff.map((l) => l.t), ['=', '+']);
    assert.deepEqual(await cmp('ab\0', 'ab\0d'), { same: false, binary: true, offset: 3, sizeA: 3, sizeB: 4 });
    assert.equal((await cmp('ab', 'a\0')).offset, 1);
  });
  it('very many lines are compared one by one; very big files by bytes only', async () => {
    const r = await cmp('a\n'.repeat(5000) + 'q', 'a\n'.repeat(4999) + 'b\nc\nd');
    assert.deepEqual(r.diff.slice(4998).map((l) => l.t + (l.a ?? l.b)), ['=a', '-a', '+b', '-q', '+c', '+d']);
    const big = Buffer.alloc(17 << 20, 1), other = Buffer.from(big);
    other[5 << 20] = 2;
    assert.equal((await cmp(big, other)).offset, 5 << 20);
    assert.equal((await cmp(big, Buffer.concat([big, Buffer.from('x')]))).offset, 17 << 20);
    assert.match((await call('compare', { a: 'none', b: 'none' })).error, /ENOENT/);
  });
});

describe('test of a zip', () => {
  const t = async (data, name = 'x.zip', how = call) => { const d = folder({ [name]: data }); return how('testArchive', { file: path.join(d, name) }); };
  it('good, damaged, no zip, another archive, stopped', async () => {
    const z = await zip({ 'd/': null, 'a.txt': 'hello hello hello hello', 'b.txt': 'b' });
    assert.deepEqual(await t(z), { files: 2, bad: [], total: 2 });
    const crc = Buffer.from(z); // the checksum in the list of the files
    crc[crc.indexOf(Buffer.from('504b0102', 'hex'), crc.indexOf(Buffer.from('504b0102', 'hex')) + 4) + 16] ^= 1;
    assert.deepEqual((await t(crc)).bad, ['a.txt: CRC error']);
    const inner = Buffer.from(z); // the packed bytes
    inner.fill(0xff, z.indexOf('a.txt') + 5, z.indexOf('a.txt') + 10);
    assert.match((await t(inner)).bad[0], /^a\.txt: /);
    const head = Buffer.from(z); // the place of a file in the archive
    head.writeUInt32LE(3, head.lastIndexOf('b.txt') - 4);
    assert.match((await t(head)).bad[0], /^b\.txt: /);
    assert.ok((await t('nothing of a zip here, but some text')).error);
    const list = Buffer.from(z);
    list.write('XX', list.lastIndexOf('b.txt') - 46, 'latin1');
    assert.ok((await t(list)).error);
    assert.match((await t('', 'x.7z')).error, /Only zip/);
    assert.equal((await t(z, 'x.zip', cancelled)).cancelled, true);
  });
});

describe('encode and decode', () => {
  it('UUE and MIME there and back', async () => {
    for (const len of [0, 1, 2, 3, 45, 46, 200]) {
      const data = Buffer.from(Array.from({ length: len }, (_x, i) => (i * 37) & 255));
      const d = folder({ 'f.bin': data, o: {} });
      for (const [kind, ext] of [['uue', '.uue'], ['mime', '.b64']]) {
        const { out } = await call('encode', { file: path.join(d, 'f.bin'), kind, destDir: d });
        assert.equal(out, path.join(d, 'f.bin' + ext));
        const back = await call('decode', { file: out, destDir: path.join(d, 'o') });
        if (!len && kind === 'mime') { assert.equal(back.error, 'Nothing to decode'); continue; }
        assert.equal(back.out, path.join(d, 'o', 'f.bin'));
        assert.deepEqual(fs.readFileSync(back.out), data, kind + len);
      }
    }
  });
  it('a certificate, a name that leaves the folder, no UUE, a short line', async () => {
    const d = folder({ 'c.pem': '-----BEGIN X-----\nYWJj\n-----END X-----', 'e.txt': 'begin 644 ../../evil\n#86)C\n\n`\nend', '.txt': 'YQ==' });
    assert.equal(read((await call('decode', { file: path.join(d, 'c.pem'), destDir: d })).out), 'abc');
    assert.ok(fs.existsSync(path.join(d, 'c.pem.bin')));
    assert.equal((await call('decode', { file: path.join(d, 'e.txt'), destDir: d })).out, path.join(d, 'evil'));
    assert.equal(read(d, 'evil'), 'abc');
    assert.equal((await call('decode', { file: path.join(d, '.txt'), destDir: d })).out, path.join(d, 'decoded'));
    assert.throws(() => ft.uuDecode('x'), /not a UUE/);
    assert.equal([...ft.uuDecode('begin 1 a\n%8').data].join(), '96,0,0,0,0');
    assert.equal(ft.uuDecode('begin 1 a\n!80').data.toString(), 'a');
  });
});

describe('comments', () => {
  it('are kept in descript.ion, which goes with the last one', async () => {
    const dir = folder();
    const set = (name, comment) => call('commentSet', { dir, name, comment });
    await set('a.txt', 'one\ntwo'); await set('b c.txt', 'three');
    assert.equal(read(dir, 'descript.ion'), 'a.txt one two\r\n"b c.txt" three\r\n');
    assert.deepEqual(await call('commentGet', { dir, name: 'b c.txt' }), { comment: 'three' });
    assert.deepEqual(await call('commentGet', { dir, name: 'none' }), { comment: '' });
    await set('a.txt', ''); await set('b c.txt', '');
    assert.ok(!fs.existsSync(path.join(dir, 'descript.ion')));
    assert.ok((await calls['ft:commentSet'](null)).error);
  });
});
