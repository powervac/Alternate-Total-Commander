'use strict';
// HEIC, the parts that the pictures of ffmpeg never have: other byte orders, other tables, damaged files, the decoder that stops, the "sips" of a Mac.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const threads = require('worker_threads');

let last; // the thread of the decoder
const { Worker } = threads;
threads.Worker = class extends Worker { constructor(...a) { super(...a); last = this; } };
let sips = ''; // what "sips" does, as a script of node
const { spawn } = cp;
cp.spawn = (cmd, args, o) => (cmd === '/usr/bin/sips' ? (sips ? spawn(process.execPath, ['-e', sips, '--', ...args], o) : spawn('no such program', [], o)) : spawn(cmd, args, o));
const heic = require('../src/main/heic');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heicparts-'));
test.after(async () => { await heic.stopWorker(); fs.rmSync(dir, { recursive: true, force: true }); });
const w16 = (v) => [v >> 8 & 255, v & 255], w32 = (v) => [...w16(v >>> 16), ...w16(v & 0xffff)], txt = (s) => [...Buffer.from(s, 'latin1')];
const box = (type, ...p) => { const b = p.flat(); return [...w32(b.length + 8), ...txt(type), ...b]; };

test('the orientation in the byte order of a Mac; tables that are cut off', () => {
  const t = (entry, n = 1) => Buffer.from([...txt('MM'), 0, 42, ...w32(8), ...w16(n), ...entry]);
  const turned = t([...w16(0x0112), ...w16(3), ...w32(1), ...w16(6), 0, 0]);
  assert.strictEqual(heic.exifOrientation(turned), 6);
  assert.strictEqual(heic.exifOrientation(heic.uprightExif(turned)), 1);
  assert.strictEqual(heic.exifOrientation(t([...w16(0x0112), ...w16(3), ...w32(1), ...w16(9), 0, 0])), 1);
  assert.strictEqual(heic.exifOrientation(t([...w16(1), ...w16(3), ...w32(1), 0, 0, 0, 0], 5)), 1);
  assert.strictEqual(heic.exifOrientation(Buffer.from([...txt('MM'), 0, 42, ...w32(9999), 0, 0, 0, 0, 0, 0])), 1);
  assert.strictEqual(heic.uprightExif(null), null);
  assert.strictEqual(heic.jpegExif(Buffer.from('no')), null);
  assert.strictEqual(heic.jpegIcc(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1])), null);
});
test('the EXIF data of a HEIC: tables with long numbers, data inside the table, what is not there', () => {
  const exif = txt('II*\0 the exif block'), item = [...w32(0), ...exif];
  const infe = (v, id, type) => box('infe', v, 0, 0, 0, v === 2 ? w16(id) : w32(id), w16(0), txt(type), 0);
  const file = ({ v = 2, id = 7, method = 1, iloc, idat = box('idat', item), inf = [infe(1, 1, 'mime'), infe(v, id, 'Exif')], infV = 1, more = [] }) => Buffer.from([...box('ftyp', txt('heic'), w32(0)),
    ...box('meta', w32(0), box('iinf', infV, 0, 0, 0, infV ? w32(inf.length) : w16(inf.length), ...inf), iloc || box('iloc', 2, 0, 0, 0, 0x44, 0x04, w32(2), w32(9), w16(0), w16(0), w16(0), w32(id), w16(method), w16(0), w16(1), w32(0), w32(0), w32(item.length)), idat, ...more), ...[0, 0, 0, 0, ...txt('mdat'), 1, 2, 3]]);
  const get = (o) => { const m = heic.heicMeta(file(o)); return m.exif && m.exif.toString('latin1'); };
  const text = Buffer.from(exif).toString("latin1");
  assert.strictEqual(get({}), text); assert.strictEqual(get({ v: 3 }), text);
  for (const o of [{ method: 2 }, { idat: [] }, { inf: [infe(2, 1, 'mime')] }, { iloc: box('free') }]) assert.strictEqual(get(o), null, JSON.stringify(o));
  assert.deepStrictEqual(heic.heicMeta(Buffer.from(box('ftyp', txt('heic')))), { exif: null, icc: null });
  assert.deepStrictEqual(heic.heicMeta(Buffer.from(box('meta', w32(0)))), { exif: null, icc: null });
  assert.match(heic.describe(file({ infV: 0 })), /parts Exif/); assert.match(heic.describe(file({ v: 3 })), /parts Exif/);
  // a box whose length has 64 bits, and one that is cut off there
  const long = [...w32(1), ...txt('free'), ...w32(0), ...w32(20), 1, 2, 3, 4];
  assert.match(heic.describe(Buffer.from([...box('ftyp', txt('heic')), ...long, ...box('meta', w32(0))])), /^kind heic$/);
  assert.match(heic.describe(Buffer.from([...box('ftyp', txt('heic')), ...long.slice(0, 12)])), /incomplete/);
  assert.match(heic.describe(Buffer.alloc(0)), /nothing/);
  assert.deepStrictEqual(['BM123456', 'II*\0....', 'MM\0*....', 'GIF89a', 'RIFF1234WEBP', '\x89PNG'].map((s) => heic.sniff(Buffer.from(s, 'latin1'))), ['bmp', 'tiff', 'tiff', 'gif', 'webp', 'png']);
});
test('what ffmpeg made is not a picture', () => {
  assert.throws(() => heic.mp4Picture(Buffer.from(box('ftyp', txt('isom')))), /did not make/);
  const stbl = (entry) => Buffer.from(box('moov', box('trak', box('mdia', box('minf', box('stbl', box('stsd', w32(0), w32(1), entry), box('stsz', w32(0), w32(0), w32(1), w32(4)), box('stco', w32(0), w32(1), w32(0))))))));
  assert.throws(() => heic.mp4Picture(stbl([])), /did not make/);
  const good = heic.mp4Picture(stbl(box('hvc1', new Array(24).fill(0), w16(64), w16(32), new Array(50).fill(0), box('hvcC', [1, 2, 3]))));
  assert.deepStrictEqual([good.width, good.height, good.sample.length, [...good.hvcC]], [64, 32, 4, [1, 2, 3]]);
});
test('the thread of the decoder ends, fails or answers something that nobody asked', async () => {
  const wait = () => heic.decode(Buffer.from('no picture')).then(() => 'fine', (e) => e.message);
  assert.match(await wait(), /not a HEIC picture/);
  last.emit('message', { id: 999 });
  let r = wait(); const first = last; last.emit('error', new Error('out of memory')); assert.strictEqual(await r, 'out of memory'); await first.terminate();
  r = wait(); assert.notStrictEqual(last, first); await last.terminate(); assert.match(await r, /decoder stopped/);
  assert.match(await wait(), /not a HEIC picture/, 'the next picture has a new thread');
  await heic.stopWorker(); await heic.stopWorker();
  const { stat } = fs.promises; fs.promises.stat = async () => ({ size: 3e8 });
  try { await assert.rejects(heic.readHeic('x'), /too big/); } finally { fs.promises.stat = stat; }
});
test('a Mac writes HEIC with its own program', async () => {
  const src = path.join(dir, 'a.jpg'), to = path.join(dir, 'a.heic'); fs.writeFileSync(src, 'jpg');
  const make = (o) => heic.toHeicFile(src, to, { platform: 'darwin', quality: 70, ...o });
  await assert.rejects(make(), /ENOENT/);
  sips = 'console.error("line 1\\nthe picture is broken"); process.exit(3)'; await assert.rejects(make(), /the picture is broken/);
  sips = 'process.exit(3)'; await assert.rejects(make(), /ended with code 3/);
  sips = 'const a = process.argv.slice(1); console.log("done"); require("fs").writeFileSync(a[a.indexOf("--out") + 1], a.join(" "))';
  await make({ hold: {} }); assert.match(fs.readFileSync(to, 'utf8'), /formatOptions 70/);
  await assert.rejects(make(), /EEXIST/);
  sips = 'setTimeout(() => {}, 20000)'; const hold = {}; const p = make({ hold }); hold.kill(); await assert.rejects(p, /ended with code/);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['a.heic', 'a.jpg']);
  await assert.rejects(heic.toHeicFile(src, to, { platform: 'win32' }), /ffmpeg is not installed/);
});
test('the decoder itself: no main picture, sizes that cannot be, errors', async () => {
  let images, ask; const got = [];
  const id = require.resolve('libheif-js/wasm-bundle'), before = require.cache[id];
  require.cache[id] = { id, filename: id, loaded: true, exports: { HeifDecoder: class { decode() { if (typeof images === 'string') throw images; return images; } } } };
  threads.parentPort = { on: (_n, f) => { ask = f; }, postMessage: (m) => got.push(m) };
  require('../src/main/heic-worker.js');
  const send = async (list) => { images = list; ask({ id: 1, data: new Uint8Array(1) }); for (let i = 0; i < 50 && !got.length; i++) await new Promise((r) => setImmediate(r)); return got.pop(); };
  const img = (w, h, ok = true) => ({ get_width: () => w, get_height: () => h, display: (d, f) => { d.data.set([1, 2, 3, 4]); f(ok ? d : null); } });
  assert.deepStrictEqual([...(await send([img(1, 1)])).data], [3, 2, 1, 4]);
  assert.match((await send([img(0, 1)])).error, /too big or damaged/); assert.match((await send([img(20000, 20000)])).error, /too big/);
  assert.match((await send([img(1, 1, false)])).error, /could not be decoded/); assert.strictEqual((await send('text')).error, 'text'); assert.match((await send([])).error, /not a HEIC/);
  if (before) require.cache[id] = before; else delete require.cache[id];
});
