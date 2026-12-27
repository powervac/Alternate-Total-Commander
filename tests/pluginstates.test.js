'use strict';
// F7 / F8 in the emulators (plugins/state.js), the snapshots of the Spectrum (plugins/next/commander.js)
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.join(__dirname, '../plugins');
const text = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

test('every emulator with a page can save its state and says so', () => {
  const ctx = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/pluginkeys.js'), 'utf8') + ';this.K = PLUGIN_KEYS;', ctx);
  for (const id of fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'plugin.json')))) {
    const m = JSON.parse(text(id + '/plugin.json'));
    if (m.native) { assert.ok(!plain(ctx.K[id]('')).some((r) => r[0] === 'F7'), id); continue; }
    if ((m.requires || []).includes('ejs')) assert.ok(JSON.parse(text('ejs/plugin.json')).share.includes('state.js'));
    else {
      assert.ok(m.share.includes('state.js'), id);
      const page = m.append ? m.append['index.html'] + text(id + '/commander.js') : text(id + '/index.html');
      assert.match(page, /<script src="state\.js"><\/script>/, id);
      assert.match(page, /emuStates\(\{/, id);
    }
    if (!m.hidden) assert.deepStrictEqual(plain(ctx.K[id]('')).filter((r) => /^F[78]$/.test(r[0])), [['F7', 'Save the state'], ['F8', 'Load the state']], id);
  }
});

/** ms, and then enough turns of the event loop for the timers that start each other: on a busy computer the time alone is over before they ran */
async function settle(ms) { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, i ? 1 : ms)); }
/** a page with the parts that state.js needs */
function page() {
  const listeners = {}, stored = new Map();
  const el = () => ({ style: {}, classList: { add() {}, remove() {} }, append() {}, addEventListener() {}, isConnected: false, textContent: '' });
  const made = [];
  const later = (r, f) => { setTimeout(f, 0); return r; };
  const ctx = {
    console: { error() {} }, TextDecoder, Response, Blob, DecompressionStream, Uint8Array, DataView, setTimeout, clearTimeout, Date, Math, Error, Promise,
    document: { createElement: () => { const e = el(); made.push(e); return e; }, head: el(), body: el() },
    addEventListener: (t, f) => { listeners[t] = f; },
    KeyboardEvent: class { constructor(type, o) { Object.assign(this, o, { type }); } },
    indexedDB: { open() {
      const o = {}; return later(o, () => {
        o.result = { close() {}, transaction() {
          const t = { objectStore: () => ({ put: (v, k) => { stored.set(k, v); return {}; }, get: (k) => ({ result: stored.get(k) }) }) };
          return later(t, () => t.oncomplete());
        } };
        o.onsuccess();
      });
    } }
  };
  ctx.window = ctx;
  vm.runInContext(text('state.js'), vm.createContext(ctx));
  const sent = [];
  const key = async (code, more) => {
    const e = { code, key: code, preventDefault() { this.stopped = true; }, stopImmediatePropagation() {}, target: { dispatchEvent: (k) => sent.push(k) }, ...more };
    listeners.keydown(e);
    await settle(20);
    return e;
  };
  return { ctx, listeners, stored, key, sent, note: () => made[1].textContent };
}

test('F7 saves, F8 brings the state back, Alt gives the keys to the computer', async () => {
  const p = page(), back = [];
  let now = 1, busy = '';
  assert.ok(!(await p.key('F7')).stopped); // no game yet
  p.ctx.emuStates({ id: 'g', save: () => (now ? { now } : null), load: (s) => { back.push(s.now); }, busy: () => busy });
  await p.key('F8');
  assert.match(p.note(), /no saved state/);
  assert.ok((await p.key('F7')).stopped);
  assert.strictEqual(p.stored.get('g').now, 1);
  now = 2;
  await p.key('F8');
  assert.deepStrictEqual(back, [1]);
  await p.key('F7', { repeat: true });
  await p.key('F7', { ctrlKey: true });
  assert.strictEqual(p.stored.get('g').now, 1);
  busy = 'wait';
  await p.key('F7');
  assert.strictEqual(p.note(), 'wait');
  assert.strictEqual(p.stored.get('g').now, 1);
  busy = '';
  await settle(40);
  assert.strictEqual(p.stored.get('g').now, 2);
  now = 0;
  await p.key('F7');
  assert.match(p.note(), /was not saved/);
  assert.strictEqual(p.stored.get('g').now, 2);
  await p.key('F7', { altKey: true });
  assert.deepStrictEqual(p.sent.map((k) => [k.code, k.emuKey]), [['F7', true]]);
});

test('the name of a game comes from its contents', () => {
  const { emuStates } = page().ctx, a = new Uint8Array(1000).fill(7), b = a.slice();
  b[500] = 8;
  assert.strictEqual(emuStates.sum(a), emuStates.sum(a.slice()));
  assert.notStrictEqual(emuStates.sum(a), emuStates.sum(b));
  assert.notStrictEqual(emuStates.sum(a), emuStates.sum(a.subarray(1)));
});

const src = text('next/commander.js');
const z80ToSna = vm.runInNewContext(src.slice(src.indexOf('function z80ToSna'), src.indexOf('let sound = null')) + ';z80ToSna', { Uint8Array, Array, Error });
const pack = (b) => { const o = []; for (let i = 0; i < b.length;) { let n = 1; while (n < 255 && b[i + n] === b[i]) n++; if (n > 4 || (b[i] === 0xed && n > 1)) { o.push(0xed, 0xed, n, b[i]); i += n; } else { o.push(b[i++]); if (o.at(-1) === 0xed && i < b.length) o.push(b[i++]); } } return o; };
const head = () => { const h = new Uint8Array(30); for (let i = 0; i < 30; i++) h[i] = i + 1; h[12] = 5; h[29] = 2; return h; };
// I, HL' DE' BC' AF', HL DE BC IY IX, IFF2, R, AF, SP, IM, border: where .sna has them
const REGS = [11, 20, 21, 18, 19, 16, 17, 23, 22, 5, 6, 14, 15, 3, 4, 24, 25, 26, 27, 4, 140, 2, 1, 9, 10, 2, 2];

test('.z80 of the first version, packed and not', () => {
  const mem = new Uint8Array(49152).map((x, i) => (i % 700 < 300 ? 0xed : i & 255));
  for (const packed of [false, true]) {
    const h = head();
    if (packed) h[12] |= 32;
    const { data, ay } = z80ToSna(new Uint8Array([...h, ...(packed ? [...pack(mem), 0, 0xed, 0xed, 0] : mem)]));
    assert.strictEqual(data.length, 131103);
    assert.deepStrictEqual([...data.subarray(0, 27)], REGS);
    assert.deepStrictEqual([...data.subarray(49179, 49183)], [7, 8, 0x30, 0]);
    assert.ok(Buffer.from(data.subarray(27, 49179)).equals(Buffer.from(mem)));
    assert.strictEqual(ay, null);
  }
});

function later(extra, hw, port, pages) {
  const h = head(), x = new Uint8Array(extra + 2);
  h[6] = h[7] = 0;
  x.set([extra, 0, 0x34, 0x12, hw, port, 0, 0, 9]);
  for (let i = 0; i < 16; i++) x[9 + i] = i + 100;
  const parts = [...h, ...x];
  for (const [page, value, raw] of pages) { const c = raw ? new Uint8Array(16384).fill(value) : pack(new Uint8Array(16384).fill(value)); parts.push(...(raw ? [255, 255] : [c.length & 255, c.length >> 8]), page); for (const b of c) parts.push(b); }
  return new Uint8Array(parts);
}

test('.z80 of 128K: every bank in its place, the sound chip is told', () => {
  for (const [extra, hw] of [[23, 3], [54, 4], [55, 12], [54, 9]]) {
    const { data, ay } = z80ToSna(later(extra, hw, 0x14, [0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b + 3, b + 50, b === 6])));
    assert.deepStrictEqual([...data.subarray(49179, 49183)], [0x34, 0x12, 0x14, 0]);
    const at = [27, 27 + 16384, 27 + 32768, 49183, 49183 + 16384, 49183 + 32768, 49183 + 49152, 49183 + 65536];
    assert.deepStrictEqual(at.map((o) => data[o + 16383] - 50), [5, 2, 4, 0, 1, 3, 6, 7]);
    assert.deepStrictEqual([ay.sel, ay.regs.length, ay.regs[0], ay.regs[15]], [9, 16, 100, 115]);
  }
  assert.strictEqual(z80ToSna(later(23, 3, 5, [])).data.length, 147487); // bank 5 is at the top: it is in the file twice
});

test('.z80 of 48K in the later versions', () => {
  for (const [extra, hw] of [[23, 0], [54, 3]]) {
    const { data, ay } = z80ToSna(later(extra, hw, 0xff, [[8, 1], [4, 2], [5, 3]]));
    assert.deepStrictEqual([data[27], data[27 + 16384], data[27 + 32768], data[49181]], [1, 2, 3, 0x30]);
    assert.strictEqual(ay, null);
  }
});

test('a damaged .z80 and the one of another computer are refused', () => {
  assert.throws(() => z80ToSna(new Uint8Array(10)), /damaged/);
  assert.throws(() => z80ToSna(later(23, 3, 0, []).subarray(0, 40)), /damaged/);
  assert.throws(() => z80ToSna(later(23, 2, 0, [])), /another computer/);
  assert.throws(() => z80ToSna(later(54, 14, 0, [])), /another computer/);
});

test('the disks of a game: the names differ only in the number or the letter of the side', () => {
  const { diskSet } = page().ctx.emuStates;
  assert.deepStrictEqual(plain(diskSet('TESTDR1A.D64', ['TESTDR1C.D64', 'TESTDR1B.D64', 'BUDOKAN1.D64', 'TESTDR1A.D64'])), ['TESTDR1A.D64', 'TESTDR1B.D64', 'TESTDR1C.D64']);
  assert.deepStrictEqual(plain(diskSet('G (Disk 2 of 3)[cr X].dsk', ['G (Disk 1 of 3)[cr X].dsk', 'G (Disk 1 of 3)[cr Y].dsk', 'G (Disk 3 of 3)[cr X][DOS].dsk'])),
    ['G (Disk 2 of 3)[cr X].dsk', 'G (Disk 3 of 3)[cr X][DOS].dsk', 'G (Disk 1 of 3)[cr X].dsk']);
  assert.deepStrictEqual(plain(diskSet('elite.ssd', ['eliza.ssd', 'elite2.ssd'])), ['elite.ssd']);
});

/** a computer with a drive, a disk in it and another one beside it */
function drive(p, more) {
  const d = { now: new Uint8Array([1, 1]) };
  p.ctx.emuStates({ id: 'g', save: () => ({}), load: () => {}, disks: { ext: ['d64'], name: 'G1.d64', data: d.now, near: [{ name: 'G2.d64', data: new Uint8Array([2, 2]) }],
    put: (x) => { d.now = (x.now || x.data).slice(); }, read: () => d.now.slice(), ...more } });
  return d;
}
const file = (name, bytes) => ({ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer });
async function drop(p, files, trusted = true) {
  const e = { isTrusted: trusted, dataTransfer: { files }, preventDefault() { this.stopped = true; }, stopImmediatePropagation() {} };
  p.listeners.drop(e);
  await settle(40);
  return e;
}

test('F9 and a dropped file change the disk; what was written stays and is offered at the end', async () => {
  const p = page(), d = drive(p);
  await new Promise((r) => setTimeout(r, 20));
  d.now[0] = 9;                                   // the game writes on its first disk
  await p.key('F9');
  assert.deepStrictEqual([...d.now], [2, 2]);
  assert.match(p.note(), /G2\.d64 \(2 of 2\)/);
  await drop(p, [file('other.D64', [3, 3])]);
  assert.deepStrictEqual([...d.now], [3, 3]);
  await drop(p, [file('readme.txt', [0])]);
  assert.match(p.note(), /does not fit/);
  await p.key('F9');                              // round to the first one
  assert.deepStrictEqual([...d.now], [9, 1]);
  const c = await p.ctx.emuStates.changes();
  assert.deepStrictEqual(plain(c.map((x) => [x.name, [...x.data], x.replaces])), [['G1.d64', [9, 1], true]]);
  assert.ok(!(await drop(p, [file('x.d64', [4])], false)).stopped); // only the user drops
});

test('a state brings back the disk that was in the drive', async () => {
  const p = page(), d = drive(p);
  await p.key('F9');
  await p.key('F7');
  await p.key('F9');
  assert.deepStrictEqual([...d.now], [1, 1]);
  await p.key('F8');
  assert.deepStrictEqual([...d.now], [2, 2]);
});

test('without a drive F9 belongs to the computer and a drop is explained', async () => {
  const p = page();
  p.ctx.emuStates({ id: 'g', save: () => ({}), load: () => {} });
  assert.ok(!(await p.key('F9')).stopped);
  p.listeners.dragover({ isTrusted: true, dataTransfer: {}, preventDefault() {}, stopImmediatePropagation() {} });
  assert.match(p.note(), /runs without disks/);
});

test('a disk in a .zip', async () => {
  const p = page(), d = drive(p), zip = new (require('yazl').ZipFile)();
  zip.addBuffer(Buffer.from([7, 7, 7]), 'games/new.d64');
  zip.addBuffer(Buffer.from('text'), 'read.me');
  zip.end();
  const parts = [];
  for await (const x of zip.outputStream) parts.push(x);
  await drop(p, [file('g.zip', Buffer.concat(parts))]);
  assert.deepStrictEqual([...d.now], [7, 7, 7], p.note());
});
