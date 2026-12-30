'use strict';
// The file name index (src/main/fileindex.js and its thread fileindex-worker.js): the thread itself, and the same code called in this process.
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const { folder } = require('./helpers/files');
const index = require('../src/main/fileindex');

const until = async (what, f) => { for (let i = 0; i < 500; i++) { const r = f(); if (r) return r; await new Promise((x) => setTimeout(x, 10)); } throw new Error('never: ' + what); };
const tree = () => folder({ 'a.txt': '123', '.hid': '', s: { 'b.txt': 'x'.repeat(2000), node_modules: { 'c.txt': '' } }, out: { 'd.txt': '' } });

describe('the thread', () => {
  const states = [];
  const send = (ch, m) => { assert.equal(ch, 'index:state'); states.push(m); };
  after(() => index.shutdown());
  it('builds, answers, is remembered on the disk, ends', async () => {
    const d = tree(), user = folder();
    assert.equal(index.canServe({ roots: [d] }), false);
    index.build({ roots: [d] }); index.stop(); index.clear(); index.cancel('x'); index.stopWorker(); await index.shutdown(); // without a thread nothing happens
    await index.init(user, send, { roots: [d], auto: 'manual', exclude: ['OUT'] });
    await until('built', () => index.getStatus().total === 6 && !index.getStatus().building);
    assert.ok(states.some((s) => s.building && s.progress) && states.some((s) => s.built));
    assert.ok(index.canServe({ roots: [d, path.join(d, 's')] }));
    for (const p of [{ text: 'x' }, { depth: 1 }, { attrs: { ro: true } }, { roots: [] }, { roots: [path.dirname(d)] }]) assert.equal(index.canServe({ roots: [d], ...p }), false);
    const found = [];
    const r = await index.search('1', { roots: [d], masks: '*.txt' }, (items) => found.push(...items));
    assert.deepEqual([r.count, found.map((f) => f.name).sort()], [3, ['a.txt', 'b.txt', 'c.txt']]);
    index.cancel('1');
    const lost = Array.from({ length: 2000 }, (_, i) => index.search('s' + i, { roots: [d], masks: '*' }, () => {})); // so many that some are not answered yet
    await index.shutdown();
    assert.equal((await Promise.all(lost)).at(-1).cancelled, true);
    // the next start: the old index is there, it is only made again when it is too old or a folder is new
    states.length = 0;
    await index.init(user, send, { roots: [d], auto: 'daily' });
    assert.deepEqual([index.getStatus().total, index.getStatus().building], [6, false]);
    await index.init(user, send, { roots: [d], auto: 'start', gentle: false });
    await until('built again', () => index.getStatus().total === 8 && !index.getStatus().building);
    index.stop();
    index.clear();
    await until('empty', () => index.getStatus().total === 0);
    index.stopWorker();
    await new Promise((x) => setTimeout(x, 600));
    fs.rmSync(path.join(user, 'file-index'), { recursive: true });
    fs.writeFileSync(path.join(user, 'file-index'), 'a file is in the way');
    index.start(user, send);
    index.build({ roots: [d] });
    await until('the error', () => states.some((s) => s.error));
  });
});

describe('its work', () => {
  /** the code of the thread in this process: say(message), said = its answers */
  function worker() {
    const said = [];
    let on;
    const real = Module._load;
    Module._load = function load(name, ...a) { return name === 'worker_threads' ? { parentPort: { postMessage: (m) => said.push(m), on: (_n, f) => { on = f; } } } : real.call(this, name, ...a); };
    const file = require.resolve('../src/main/fileindex-worker');
    try { delete require.cache[file]; require(file); } finally { Module._load = real; }
    const say = async (m, type) => { const n = said.length; on(m); return type ? until(type, () => said.slice(n).find((x) => x.type === type)) : undefined; };
    let id = 0;
    const find = async (p) => { const i = String(++id); await say({ cmd: 'search', id: i, params: p }, 'result'); return said.filter((m) => m.type === 'batch' && m.id === i).flatMap((m) => m.items.map((x) => x.name)).sort(); };
    return { said, say, find };
  }
  it('conditions of a search', async () => {
    const d = tree();
    const file = path.join(folder(), 'i', 'index.gz');
    const w = worker();
    assert.equal((await w.say({ cmd: 'load', file }, 'status')).total, 0);
    const now = Date.now();
    fs.utimesSync(path.join(d, 'a.txt'), new Date(now - 5 * 864e5), new Date(now - 5 * 864e5));
    await w.say({ cmd: 'build', roots: [d, path.join(d, 'none')], gentle: true }, 'built');
    const f = (p) => w.find({ roots: [d], masks: '*', ...p });
    assert.deepEqual(await f({ masks: '*.txt|node_modules/' }), ['a.txt', 'b.txt', 'd.txt']);
    assert.deepEqual(await f({ masks: '|node_modules/;*.txt;.hid' }), ['out', 's']);
    assert.deepEqual(await f({ attrs: { dir: true } }), ['node_modules', 'out', 's']);
    assert.deepEqual(await f({ attrs: { dir: false, hidden: true } }), ['.hid']);
    for (const [op, names] of [['=', []], ['>', ['b.txt']], ['<', ['a.txt', 'c.txt', 'd.txt']], ['>=', ['b.txt']], ['<=', ['a.txt', 'c.txt', 'd.txt']]]) assert.deepEqual(await f({ masks: '*.txt', size: { op, value: 1, unit: 'kb' } }), names, op);
    assert.deepEqual(await f({ masks: '*.txt', size: { op: '=', value: 3, unit: '' } }), ['a.txt']);
    assert.deepEqual(await f({ masks: '*.txt', older: { n: 2, unit: 'day' }, dateFrom: 1 }), ['a.txt']);
    assert.deepEqual(await f({ masks: '*.txt', notOlder: { n: 2, unit: 'day' }, dateTo: now + 1e6 }), ['b.txt', 'c.txt', 'd.txt']);
    assert.deepEqual(await w.find({ roots: [path.join(d, 's')], masks: '*.txt' }), ['b.txt', 'c.txt']);
    assert.deepEqual(await w.find({ roots: [path.join(d, 'no')] }), []);
    assert.deepEqual(await w.find({ masks: 'x' }), []);
    await w.say({ cmd: 'cancel', id: 'none' });
    assert.equal((await w.say({ cmd: 'search', id: 'bad', params: { masks: '(', regexName: true } }, 'error')).type, 'error');
    // the same from the file on the disk
    const again = worker();
    assert.equal((await again.say({ cmd: 'load', file }, 'status')).total, 8);
    assert.deepEqual(await again.find({ roots: [d], masks: '*.txt' }), ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
    assert.equal((await again.say({ cmd: 'drop', roots: [d] }, 'status')).total, 0);
    await again.say({ cmd: 'clear' }, 'status');
    assert.ok(!fs.existsSync(file));
    fs.writeFileSync(file, 'damaged');
    assert.equal((await again.say({ cmd: 'load', file }, 'status')).total, 0);
    assert.equal((await again.say({ cmd: 'status' }, 'status')).building, false);
  });
  it('is stopped; folders that are no longer chosen go', async () => {
    const d = folder(Object.fromEntries(Array.from({ length: 700 }, (_x, i) => ['f' + i, '']))), e = tree();
    const w = worker();
    await w.say({ cmd: 'build', roots: [e], gentle: false }, 'built');
    const built = w.say({ cmd: 'build', roots: [d], gentle: true }, 'built');
    w.say({ cmd: 'build', roots: [e] }); // one at a time
    await w.say({ cmd: 'stop' });
    assert.equal((await built).stopped, true);
    assert.equal((await w.say({ cmd: 'status' }, 'status')).total, 0);
    const wait = w.say({ cmd: 'build', roots: [e] }, 'built');
    await w.say({ cmd: 'clear' }, 'status');
    assert.equal((await wait).stopped, true);
    await w.say({ cmd: 'stop' });
  });
  it('a very big index: written in portions, a search ends at 100000 results', async () => {
    const n = 100500;
    const line = 'x'.repeat(20);
    const dirs = Array.from({ length: 40000 }, (_x, i) => `C:\\big\\${line}${i}`);
    const file = path.join(folder(), 'index.gz');
    fs.writeFileSync(file, zlib.gzipSync([JSON.stringify({ root: 'C:\\big', built: 1, dirs: dirs.length, entries: n }), ...dirs, ...Array.from({ length: n }, (_x, i) => `${i % 40000}\t1\t1\t0\tname\t${i}`)].join('\n') + '\n'));
    const w = worker();
    assert.equal((await w.say({ cmd: 'load', file }, 'status')).total, n);
    const r = await w.say({ cmd: 'search', id: 'q', params: { roots: ['C:\\big'], masks: '*' } }, 'result');
    assert.equal(r.count, 100000);
    const more = tree();
    await w.say({ cmd: 'drop', roots: ['nothing'] }, 'status');
    const again = worker();
    assert.equal((await again.say({ cmd: 'load', file }, 'status')).total, n);
    assert.ok(more);
  });
  it('the whole disk has an estimate of the work', { skip: process.platform !== 'win32' }, async () => {
    const w = worker();
    w.say({ cmd: 'build', roots: ['C:\\'], exclude: ['Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', 'Users', 'Temp'], gentle: false });
    const p = await until('progress', () => w.said.find((m) => m.type === 'progress'));
    assert.ok(p.pct >= 0 && p.pct <= 99);
    const b = until('built', () => w.said.find((m) => m.type === 'built'));
    await w.say({ cmd: 'stop' });
    await b;
  });
});
