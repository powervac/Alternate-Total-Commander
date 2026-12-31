'use strict';
// The Amstrad CPC (plugins/cpc): disks made of single files, a program that starts from such a disk, states, written disks; which archives are games of it
// (src/main/cpcarchive.js). All files are made here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yazl = require('yazl');
const { cpcUnzip, cpcHeader, cpcDisks, cpcChoose } = require('../plugins/cpc/disk.js');
const { isCpcArchive, isCpcFile } = require('../src/main/cpcarchive');
const Cap32 = require('../plugins/cpc/cap32.js');

/** a file with the header of AMSDOS. type 22 = BASIC as text, 2 = machine code */
function file(name, data, type = 0x16, at = 0x170) {
  const h = Buffer.alloc(128), [n, x = ''] = name.split('.');
  h.write(n.toUpperCase().padEnd(8) + x.toUpperCase().padEnd(3), 1, 'latin1');
  h[18] = type; h.writeUInt16LE(at, 21); h.writeUInt16LE(data.length, 24); h.writeUInt16LE(at, 26); h.writeUIntLE(data.length, 64, 3);
  let sum = 0;
  for (let i = 0; i < 67; i++) sum += h[i];
  h.writeUInt16LE(sum, 67);
  return { name, data: new Uint8Array(Buffer.concat([h, data])) };
}
/** a BASIC program as text, that writes a number into the memory */
const basic = (n) => Buffer.from(`10 POKE &4000,${n}\r\n20 GOTO 20\r\n\x1a`);
const zip = (list) => new Promise((ok, no) => {
  const z = new yazl.ZipFile(), out = [];
  for (const f of list) z.addBuffer(Buffer.from(f.data), f.name, { compress: f.data.length > 200 });
  z.outputStream.on('data', (d) => out.push(d)).on('end', () => ok(Buffer.concat(out))).on('error', no);
  z.end();
});
async function computer(name, data) {
  const m = await Cap32({ print() {}, printErr() {} }), call = (f, ...a) => m.ccall('cpc_' + f, 'number', a.map((x) => (typeof x === 'string' ? 'string' : 'number')), a);
  for (const d of ['/system', '/save', '/game']) m.FS.mkdir(d);
  for (const [k, v] of Object.entries({ model: '6128', ram: 128, autorun: 'enabled', floppy_sound: 'disabled', statusbar: 'disabled', gfx_colors: '24bit' })) m.ccall('cpc_option', null, ['string', 'string'], ['cap32_' + k, String(v)]);
  if (name) m.FS.writeFile('/game/' + name, data);
  assert.ok(call('start', name ? '/game/' + name : '', 0));
  const run = (n) => { for (let i = 0; i < n; i++) m._cpc_run(); };
  const picture = () => { const at = m._cpc_video() >> 2; return Buffer.from(m.HEAPU32.slice(at, at + m._cpc_width() * m._cpc_height()).buffer); };
  return { m, call, run, picture };
}

test('files become a disk: names, long files, and several disks when they need them', () => {
  assert.ok(cpcHeader(file('A', Buffer.alloc(300)).data));
  assert.ok(!cpcHeader(new Uint8Array(300)));
  const long = file('LONG.BIN', Buffer.alloc(40000, 7), 2), [d] = cpcDisks([file('GAME', basic(5)), long]);
  assert.strictEqual(d.length, 256 + 40 * (256 + 9 * 512));
  assert.strictEqual(Buffer.from(d.subarray(0, 8)).toString(), 'MV - CPC');
  // the sectors in their order again
  const all = Buffer.alloc(180 * 1024);
  for (let t = 0; t < 40; t++) for (let i = 0; i < 9; i++) { const at = 256 + t * 4864; all.set(d.subarray(at + 256 + i * 512, at + 768 + i * 512), (t * 9 + d[at + 24 + i * 8 + 2] - 0xc1) * 512); }
  const dir = [0, 1, 2, 3].map((i) => all.subarray(i * 32, i * 32 + 32));
  assert.deepStrictEqual(dir.map((e) => [e.toString('latin1', 1, 12), e[12], e[15]]), [['GAME       ', 0, 2], ['LONG    BIN', 0, 128], ['LONG    BIN', 1, 128], ['LONG    BIN', 2, 58]]);
  assert.ok(all.subarray(128).length && dir[0][0] === 0 && all[4 * 32] === 0xe5);
  const back = Buffer.concat(dir.slice(1).map((e) => Buffer.concat([...e.subarray(16)].filter(Boolean).map((b) => all.subarray(b * 1024, b * 1024 + 1024)))));
  assert.deepStrictEqual(back.subarray(0, long.data.length), Buffer.from(long.data));
  assert.strictEqual(cpcDisks([long, { ...long, name: 'B' }, { ...long, name: 'C' }, { ...long, name: 'D' }, { ...long, name: 'E' }]).length, 2);
  assert.throws(() => cpcDisks([{ name: 'HUGE', data: new Uint8Array(190000) }]), /does not fit/);
});

test('what is taken out of an archive', async () => {
  const dsk = cpcDisks([file('A', basic(1))])[0], text = { name: 'file_id.diz', data: Buffer.from('a text of somebody') };
  const names = async (list, name = 'Game.zip') => { const r = cpcChoose(await cpcUnzip(new Uint8Array(await zip(list))), name); return r && [r.game.name, ...r.near.map((f) => f.name)]; };
  assert.deepStrictEqual(await names([text, { name: 'x/Side B.dsk', data: dsk }, { name: 'x/Side A.dsk', data: dsk }]), ['Side A.dsk', 'Side B.dsk']);
  assert.deepStrictEqual(await names([text, file('AFTER', basic(1)), { name: 'AFTER.001', data: Buffer.from('without a header') }]), ['Game.dsk']);
  assert.strictEqual(await names([text]), null);
  assert.strictEqual(await names([{ name: 'fake.dsk', data: Buffer.alloc(300) }]), null);
  await assert.rejects(cpcUnzip(new Uint8Array(50)), /damaged/);
});

test('a program on such a disk starts by itself; the state brings it back', async () => {
  const c = await computer('inside.dsk', cpcDisks([file('GAME', basic(77))])[0]);
  assert.ok(c.m._cpc_has_disk());
  const has = () => { const n = c.m._cpc_state_size(), p = c.m._malloc(n); assert.ok(c.m._cpc_save(p, n)); const s = c.m.HEAPU8.slice(p, p + n); c.m._free(p); return s; };
  c.run(400);
  const s = has();
  assert.strictEqual(s[256 + 0x4000], 77); // a snapshot: 256 bytes, then the memory
  assert.strictEqual(c.m._cpc_altered(), 0);
  c.m._cpc_reset(); c.run(20);
  assert.strictEqual(has()[256 + 0x4000], 0); // the memory is empty again
  const p = c.m._malloc(s.length); c.m.HEAPU8.set(s, p);
  assert.ok(c.m._cpc_restore(p, s.length)); c.run(3);
  assert.strictEqual(has()[256 + 0x4000], 77);
  // another disk, and the disk as a file
  assert.ok(c.call('put', 0, '/game/inside.dsk'));
  assert.ok(c.call('write', '/save/out.dsk'));
  assert.match(Buffer.from(c.m.FS.readFile('/save/out.dsk')).toString('latin1', 0, 20), /^(EXTENDED|MV - CPC)/);
  c.m.FS.writeFile('/game/bad.dsk', new Uint8Array(1000));
  assert.ok(!c.call('put', 0, '/game/bad.dsk'));
});

test('without a file the computer shows BASIC and takes keys', async () => {
  const c = await computer();
  c.run(150);
  const before = c.picture();
  assert.ok(new Set(before).size > 2);
  c.m._cpc_key(1, 97); c.run(5); c.m._cpc_key(0, 97); c.run(5);
  assert.notDeepStrictEqual(c.picture(), before);
  assert.strictEqual(c.m._cpc_tape(), -1);
});

test('which archives are games of the Amstrad', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cpc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const is = async (list, only) => { const f = path.join(dir, 'a.zip'); fs.writeFileSync(f, list.length ? await zip(list) : 'no zip'); return isCpcArchive(f, only); };
  const text = { name: 'AFTER.TXT', data: Buffer.alloc(500, 'text ') }, game = file('AFTER', basic(1));
  assert.ok(await is([text, game]));
  assert.ok(await is([text, { ...game, name: 'sub/AFTER' }], 'sub/AFTER'));
  assert.ok(!(await is([text, game], 'AFTER.TXT')));
  assert.ok(await is([{ name: 'a.dsk', data: cpcDisks([game])[0] }]));
  assert.ok(!(await is([{ name: 'a.dsk', data: Buffer.alloc(737280, 1) }, text, { name: 'zero', data: Buffer.alloc(4096) }])));
  assert.ok(!(await is([])));
  assert.ok(isCpcFile('a.sna', Buffer.from('MV - SNA' + ' '.repeat(120))));
  assert.ok(!isCpcFile('a.sna', Buffer.alloc(128)));
});
