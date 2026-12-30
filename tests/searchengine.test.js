'use strict';
// Find Files (src/main/searchengine.js): names, contents in several encodings, filters, archives, duplicates.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { folder, zip } = require('./helpers/files');
const { run, parseMasks, makeFilters } = require('../src/main/searchengine');

const ALL = { utf8: true, ansi: true, dos: true, utf16: true };
/** runs a search; hooks: cancelAfter = the number of questions "cancelled?" that are answered with no */
async function find(p, { cancelAfter = Infinity, entries = [], zipEach } = {}) {
  const items = [];
  let asked = 0;
  const r = await run({ depth: -1, masks: '*', ...p }, { emit: (b) => items.push(...b), cancelled: () => ++asked > cancelAfter, zipEntries: async () => entries,
    zipEach: zipEach || (async (_f, cb) => { for (const e of entries) await cb(e, async () => e.data); }) });
  return { ...r, items, names: items.map((i) => i.name).sort() };
}
const names = async (p, h) => (await find(p, h)).names;

describe('names', () => {
  const ok = (masks, name, rx) => makeFilters({ masks, regexName: rx }).nameOk(name);
  it('masks, words, whole names, exclusion', () => {
    for (const [m, yes, no] of [['*.js;*.ts', 'a.TS', 'a.jsx'], ['a?c', 'abc', 'abbc'], ['*.*', 'noext', null], ['report', 'my Report 1', 'rep'], ['103.jpg', '103.JPG', '2103.jpg'], ['', 'x', null], ['*|*.min.js;', 'a.js', 'a.min.js'], ['a+(b)', 'xa+(b)', 'aab']]) {
      assert.ok(ok(m, yes), m + ' ' + yes);
      if (no) assert.ok(!ok(m, no), m + ' ' + no);
    }
    const f = makeFilters({ masks: '|node_modules/;.git\\' });
    assert.ok(f.dirExcluded('Node_Modules') && f.dirExcluded('.git') && !f.dirExcluded('src'));
  });
  it('regular expressions', () => {
    assert.ok(ok('^a\\d$|x', 'A1', true) && !ok('^a\\d$', 'a11', true) && !ok('a|ab', 'ab', true));
    assert.throws(() => parseMasks('(', true), /Bad regular expression in the name: \(/);
    assert.deepEqual(parseMasks(undefined, true), { inc: [], exFile: [], exDir: [] });
  });
  it('size and date', () => {
    const now = Date.now();
    const f = (o) => makeFilters({ masks: '', ...o }, now);
    for (const [op, yes, no] of [['=', 1024, 1], ['>', 1025, 1024], ['<', 1023, 1024], ['>=', 1024, 1023], ['<=', 1024, 1025]]) { const s = f({ size: { op, value: '1', unit: 'kb' } }); assert.ok(s.sizeOk(yes) && !s.sizeOk(no), op); }
    assert.ok(f({ size: { op: '=', value: 5, unit: '?' } }).sizeOk(5) && !f({ size: { op: '=', value: 'x' } }).hasSize);
    const a = f({ notOlder: { n: 2, unit: 'day' }, dateFrom: 5 }), b = f({ older: { n: 2, unit: 'day' }, dateTo: now });
    assert.ok(a.dateOk(now) && !a.dateOk(now - 3 * 864e5) && b.dateOk(now - 3 * 864e5) && !b.dateOk(now));
  });
});

describe('the folders', () => {
  it('depth, links without loops, only the selected, attributes', async () => {
    const d = folder({ 'a.txt': '', '.h': '', s: { 'b.txt': '', t: { 'c.txt': '' } }, skip: { 'd.txt': '' } });
    fs.symlinkSync(d, path.join(d, 's', 'loop'), 'junction');
    fs.symlinkSync(path.join(d, 'gone'), path.join(d, 's', 'broken'), 'junction');
    fs.chmodSync(path.join(d, 'a.txt'), 0o444);
    const p = { roots: [d, '', path.join(d, 'none')] };
    assert.deepEqual(await names({ ...p, masks: '*.txt|skip/' }), ['a.txt', 'b.txt', 'c.txt']);
    assert.deepEqual(await names({ ...p, masks: '*.txt', depth: 0 }), ['a.txt']);
    assert.deepEqual(await names({ ...p, masks: '*.txt', depth: 1 }), ['a.txt', 'b.txt', 'd.txt']);
    assert.deepEqual(await names({ ...p, attrs: { ro: true, dir: false } }), ['a.txt']);
    assert.deepEqual(await names({ ...p, attrs: { hidden: true } }), ['.h']);
    assert.deepEqual(await names({ ...p, attrs: { dir: true } }), ['loop', 's', 'skip', 't']);
    assert.deepEqual(await names({ masks: '*.txt', selected: [path.join(d, 's', 't'), path.join(d, 'a.txt'), path.join(d, 'none')] }), ['a.txt', 'c.txt']);
    fs.chmodSync(path.join(d, 'a.txt'), 0o666);
    const r = await find({ ...p, masks: 't' });
    assert.deepEqual([r.items.find((i) => i.name === 't').size, r.stats.dirs, r.cancelled], [-1, 5, false]);
  });
  it('is stopped at any place', async () => {
    const d = folder({ a: 'text', b: 'text', s: { c: 'text', 'z.zip': '' } });
    for (const p of [{ roots: [d, d] }, { selected: [d, d] }, { roots: [d], text: 'text', t: ALL }, { roots: [d], text: 'text', t: { ...ALL, regex: true } }, { roots: [d], text: '74', t: { hex: true } }, { roots: [d], dups: { content: true } }, { roots: [d], archives: true, text: 'q', t: ALL }]) {
      const total = (await find(p)).items.length;
      for (let n = 0; n < 40; n++) assert.ok((await find(p, { cancelAfter: n, entries: [{ name: 'i', inner: '', size: 1, mtime: 0, data: Buffer.from('q') }] })).items.length <= total + 1);
    }
    assert.equal((await find({ roots: [d] }, { cancelAfter: 0 })).cancelled, true);
  });
  it('many results come in portions', async () => {
    const d = folder(Object.fromEntries(Array.from({ length: 120 }, (_x, i) => ['f' + i, ''])));
    const sizes = [];
    await run({ depth: -1, masks: '*', roots: [d] }, { emit: (b) => sizes.push(b.length), cancelled: () => false });
    assert.equal(sizes.reduce((a, b) => a + b), 120);
    assert.ok(sizes.includes(50));
  });
});

describe('the text', () => {
  const u16be = (s) => { const b = Buffer.from('\ufeff' + s, 'utf16le'); return b.swap16(); };
  const d = folder({ 'utf8.txt': 'one\r\nпривет мир\nx', 'ansi.txt': Buffer.from([0xef, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), 'dos.txt': Buffer.from([0xaf, 0xe0, 0xa8, 0xa2, 0xa5, 0xe2]), 'le.txt': Buffer.from('\ufeffпривет', 'utf16le'), 'be.txt': u16be('привет'),
    'word.txt': 'foobar\nfoo bar', 'last.txt': 'line\rend', 'bin.dat': Buffer.concat([Buffer.from('foo'), Buffer.alloc(50), Buffer.from([1])]), 'le-nobom.txt': Buffer.from('foo in latin', 'utf16le') });
  const f = (text, t = ALL, more = {}) => names({ roots: [d], text, t, ...more });
  it('in every encoding, or only in the chosen ones', async () => {
    assert.deepEqual(await f('Привет'), ['ansi.txt', 'be.txt', 'dos.txt', 'le.txt', 'utf8.txt']);
    assert.deepEqual(await f('привет', { utf8: true }), ['utf8.txt']);
    assert.deepEqual(await f('привет', {}), []);
    assert.deepEqual(await f('Привет', { ...ALL, caseSens: true }), []);
  });
  it('the line and a piece of it', async () => {
    const r = await find({ roots: [d], text: 'мир', t: ALL });
    assert.deepEqual([r.items[0].line, r.items[0].snippet], [2, 'привет мир']);
    const long = folder({ 'l.txt': 'q'.repeat(300) + '\nend' });
    assert.equal((await find({ roots: [long], text: 'qqq', t: ALL })).items[0].snippet, 'q'.repeat(160) + '...');
    assert.equal((await find({ roots: [d], text: 'end', t: ALL, masks: 'last.txt' })).items[0].line, 2);
  });
  it('whole words, regular expressions, not containing, binary files', async () => {
    assert.deepEqual(await f('foo'), ['bin.dat', 'le-nobom.txt', 'word.txt']);
    assert.deepEqual(await f('foo', { ...ALL, skipBinary: true }), ['le-nobom.txt', 'word.txt']);
    assert.deepEqual(await f('FOO', { ...ALL, caseSens: true }), []);
    assert.equal((await find({ roots: [d], masks: 'word.txt', text: 'foo', t: { ...ALL, whole: true } })).items[0].line, 2);
    assert.equal((await find({ roots: [d], masks: 'word.txt', text: 'fo+', t: { ...ALL, whole: true, regex: true } })).items[0].line, 2);
    assert.deepEqual(await f('^foo.r$', { ...ALL, regex: true, caseSens: true }), []);
    assert.deepEqual(await f('a\\-b|^x$', { ...ALL, regex: true }), ['utf8.txt']); // not allowed in the Unicode mode
    assert.deepEqual(await f('foo', { ...ALL, not: true }, { masks: '*.txt' }), ['ansi.txt', 'be.txt', 'dos.txt', 'last.txt', 'le.txt', 'utf8.txt']);
    await assert.rejects(f('(', { regex: true }), /Bad regular expression: \(/);
  });
  it('hex, over the border of a block too', async () => {
    const b = Buffer.alloc((1 << 20) + 10); b.write('needle', (1 << 20) - 3, 'latin1');
    const h = folder({ 'b.bin': b, 'c.bin': 'none' });
    const r = await find({ roots: [h], text: '6e 65,65 0x64 6C 65', t: { hex: true } });
    assert.deepEqual(r.items.map((i) => [i.name, i.line, i.snippet]), [['b.bin', 0, 'offset 000ffffd']]);
    await assert.rejects(find({ roots: [h], text: '6', t: { hex: true } }), /pairs of hex digits/);
    assert.deepEqual(await names({ roots: [h], text: 'needle', t: ALL }), ['b.bin']);
    const lines = folder({ 'one.txt': 'я'.repeat(1 << 19) + 'конец', 'two.txt': 'a\n'.repeat(6e5) + 'я' });
    assert.deepEqual(await names({ roots: [lines], text: 'конец', t: ALL }), ['one.txt']);
    assert.equal((await find({ roots: [lines], text: 'я', t: ALL, masks: 'two.txt' })).items[0].line, 6e5 + 1);
  });
  it('inside documents', async () => {
    const o = folder({ 'a.docx': await zip({ 'word/document.xml': '<w:body><w:p><w:r><w:t>first</w:t></w:r></w:p><w:p><w:r><w:t>a &amp; b &lt;c&gt;</w:t></w:r></w:p></w:body>' }), 'bad.docx': 'x' });
    const r = await find({ roots: [o], text: 'a & b <c>', t: { ...ALL, office: true } });
    assert.deepEqual(r.items.map((i) => [i.name, i.line]), [['a.docx', 2]]);
    assert.deepEqual(await names({ roots: [o], text: 'a & b', t: ALL }), []);
  });
});

describe('inside zip files', () => {
  const e = (name, data, more = {}) => ({ name, inner: 'in/ner', size: 5, mtime: 1000, data: data && Buffer.from(data), ...more });
  const d = folder({ 'z.zip': 'x', 'a.txt': '' });
  it('names', async () => {
    const r = await find({ roots: [d], masks: '*.txt', archives: true, size: { op: '<', value: 9, unit: 'b' } }, { entries: [e('i.txt'), e('i.dat'), e('big.txt', '', { size: 99 }), e('top.txt', '', { inner: '' })] });
    assert.deepEqual(r.names, ['a.txt', 'i.txt', 'top.txt']);
    const i = r.items.find((x) => x.name === 'i.txt');
    assert.deepEqual([i.dir, i.arc], [path.join(d, 'z.zip', 'in', 'ner'), { file: path.join(d, 'z.zip'), inner: 'in/ner' }]);
  });
  it('contents', async () => {
    const entries = [e('t.txt', 'a\ntext'), e('n.txt', 'no'), e('w.txt', 'xtextx'), e('bin', 'text\0\0\0\u0001\u0002'), e('le.txt', Buffer.from('text and', 'utf16le')), e('bom.txt', Buffer.from('\ufefftext', 'utf16le')), e('bom2.txt', u16('text')), e('huge.txt', 'text', { size: 1e9 }), e('unread.txt', null), e('other.dat', 'text')];
    const f = (text, t) => find({ roots: [d], masks: '*.txt;bin', archives: true, text, t }, { entries });
    assert.deepEqual((await f('text', { ...ALL, skipBinary: true })).names, ['bom.txt', 'bom2.txt', 'le.txt', 't.txt', 'w.txt']);
    assert.deepEqual((await f('text', { ...ALL, whole: true })).names, ['bin', 'bom.txt', 'bom2.txt', 'le.txt', 't.txt']);
    assert.deepEqual((await f('0074', { hex: true, not: true })).names.includes('t.txt'), true);
    assert.deepEqual((await f('0a74', { hex: true })).items.map((i) => [i.name, i.snippet]), [['t.txt', 'offset 00000001']]);
    assert.deepEqual((await f('text', {})).names, []);
  });
  function u16(s) { return Buffer.from('\ufeff' + s, 'utf16le').swap16(); }
});

describe('duplicates', () => {
  it('by name, size, contents', async () => {
    const d = folder({ a: { x: 'same', y: 'same', z: 'diff' }, b: { X: 'other text', q: 'longer than all' } });
    const g = async (dups) => { const r = await find({ roots: [d], dups }); return [r.groups, r.items.map((i) => i.name + i.group).sort()]; };
    assert.deepEqual(await g({ name: true }), [1, ['X1', 'x1']]);
    assert.deepEqual(await g({ size: true }), [1, ['x1', 'y1', 'z1']]);
    assert.deepEqual(await g({ content: true }), [1, ['x1', 'y1']]);
    assert.deepEqual(await g({ name: true, content: true }), [0, []]);
    assert.equal((await find({ roots: [d], dups: {} })).groups, 0);
  });
});
