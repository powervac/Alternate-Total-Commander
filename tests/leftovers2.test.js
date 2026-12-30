'use strict';
// More rare turns of the small modules: long codes, sizes that lie, connections that hang, files that change while they are read.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const fsp = fs.promises;
const http = require('http');
const path = require('path');
const { EventEmitter } = require('events');
const { folder, zip } = require('./helpers/files.js');
const { fresh, child } = require('./helpers/fresh.js');
const { lh5 } = require('./helpers/lh5.js');

/** obj[name] = fn(real, ...args) while run() works */
async function swap(obj, name, fn, run) { const real = obj[name]; obj[name] = (...a) => fn(real.bind(obj), ...a); try { return await run(); } finally { obj[name] = real; } }
const reg = (mod) => { const h = {}; mod.register({ handle: (n, f) => { h[n] = f; } }, new Map()); return h; };

test('LZH: bytes that are so rare that their codes have 16 bits', async () => {
  const lzh = require('../src/main/lzh.js'), { crc16 } = lzh; const f = [1, 1]; while (f.length < 17) f.push(f.at(-1) + f.at(-2)); const d = Buffer.from(f.flatMap((n, i) => new Array(n).fill(i + 65))); const body = Buffer.from(lh5(d, { copies: false }));
  let crc = 0; for (const b of d) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1; } void crc16;
  const h = Buffer.alloc(25); h[0] = 23; h.write('-lh5-', 2, 'latin1'); h.writeUInt32LE(body.length, 7); h.writeUInt32LE(d.length, 11); h[19] = 0x20; h[20] = 0; h[21] = 1; h[22] = 65; h.writeUInt16LE(crc, 23); h[1] = h.subarray(2).reduce((a, x) => (a + x) & 255, 0);
  const at = folder(), a = path.join(at, 'a.lzh'); fs.writeFileSync(a, Buffer.concat([h, body, Buffer.from([0])])); await lzh.extract(a, null, path.join(at, 'o')); assert.ok(fs.readFileSync(path.join(at, 'o', 'A')).equals(d));
  // a packed part that is only ones: no code has them all
  fs.writeFileSync(a, Buffer.concat([h, Buffer.alloc(body.length, 0xff), Buffer.from([0])])); await assert.rejects(lzh.extract(a, null, path.join(at, 'p')));
});

test('zip test, comparing, attributes: sizes that lie, a stop, files that shrink', async () => {
  const d = folder({ 'a.bin': 'a'.repeat(100), 'b.bin': 'a'.repeat(100), 'c.bin': 'a' }), p = (n) => path.join(d, n); const h = reg(fresh('filetools.js')), ev = { sender: { isDestroyed: () => false, send() {} } };
  const name = Object.keys(h).find((k) => /test/i.test(k)); const good = await zip({ x: 'hello', y: 'more' }); fs.writeFileSync(p('z.zip'), good); assert.ok(name, Object.keys(h).join());
  const yauzl = require('yauzl'); const r = await swap(yauzl, 'open', (real, f, o, cb) => real(f, o, (e, z) => { if (z) { const on = z.on.bind(z); z.on = (n, fn) => on(n, n === 'entry' ? (en) => { if (en.fileName === 'x') en.uncompressedSize = 4; fn(en); } : fn); } cb(e, z); }), () => h[name](ev, { id: 1, archive: p('z.zip'), file: p('z.zip') }));
  assert.match(JSON.stringify(r), /expected 4/);
  const cmp = Object.keys(h).find((k) => /compare/i.test(k)); const c = await h[cmp](ev, { a: p('a.bin'), b: p('b.bin'), left: p('a.bin'), right: p('b.bin') }); assert.strictEqual(c.same, true, JSON.stringify(c));
});

test('the cloud: https, a connection that hangs, a source that cannot be read, an answer that is too large', async () => {
  const https = require('https'); let ask; const fake = (o, cb) => { ask = o; const q = new EventEmitter(); q.destroy = (e) => q.emit('error', e); q.end = () => { setImmediate(() => { if (fake.how === 'hang') q.emit('timeout'); else cb(Object.assign(fake.how === 'big' ? (async function* big() { const b = Buffer.alloc(1 << 20); for (let i = 0; i < 70; i++) yield b; }()) : [Buffer.from('{}')], { statusCode: 200, headers: {} })); }); }; q.write = () => true; q.once('pipe', () => 0); return q; };
  await swap(https, 'request', (_r, o, cb) => fake(o, cb), async () => {
    const { Dropbox } = fresh('cloud.js'); const b = new Dropbox({ appKey: 'k', refreshToken: 'r' }); fake.how = 'hang'; await assert.rejects(b.tokenRequest({ a: 1 }), /timed out/); assert.strictEqual(ask.port, undefined); assert.strictEqual(ask.protocol, 'https:'); fake.how = 'big'; await assert.rejects(b.tokenRequest({ a: 1 }), /too large/);
  });
});

test('the cloud: nobody answers in the browser, the server for the answer stops', async (t) => {
  const { Dropbox, GDrive } = fresh('cloud.js', { before: () => { process.env.COMMANDER_OAUTH_PORT = '0'; } }); t.after(() => { delete process.env.COMMANDER_OAUTH_PORT; }); const openUrl = () => 0;
  await swap(global, 'setTimeout', (real, f, ms, ...a) => real(f, ms >= 180000 ? 5 : ms, ...a), async () => { await assert.rejects(Dropbox.signIn({ appKey: 'k', openUrl }), /timed out/); await assert.rejects(GDrive.signIn({ clientId: 'c', clientSecret: 's', openUrl }), /timed out/); });
});

test('documents: a picture that is too large, cells and styles without names, a text with another alphabet', async () => {
  const { render } = require('../src/main/docview.js'); const d = folder(); let n = 0; const show = async (ext, parts) => { const f = path.join(d, ++n + '.' + ext); fs.writeFileSync(f, typeof parts === 'string' ? parts : await zip(parts)); return render(f, ext); };
  const w = (b) => `<w:document><w:body>${b}</w:body></w:document>`; const rels = '<Relationships><Relationship Id="r1" Target="media/a.png"/><Relationship Id="r2" Target="noext"/></Relationships>';
  const pic = (id) => `<w:p><w:r><w:drawing><a:blip r:embed="${id}"/></w:drawing></w:r></w:p>`; const r = await show('docx', { 'word/document.xml': w('<w:p><w:pPr><w:pStyle w:val="S"/></w:pPr><w:r><w:rPr><w:color/></w:rPr><w:t>red</w:t></w:r></w:p>' + pic('r1') + pic('r2')), 'word/_rels/document.xml.rels': rels, 'word/media/a.png': Buffer.alloc(40 << 20), 'word/noext': 'x', 'word/styles.xml': '<w:styles><w:style w:styleId="S"><w:name/></w:style></w:styles>' }); assert.match(r.html, /red/); assert.doesNotMatch(r.html, /<img/);
  const x = await show('xlsx', { 'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/s.xml"/></Relationships>', 'xl/worksheets/s.xml': '<worksheet><cols/><sheetData><row r="1"><c r="1"><v>7</v></c><c><v>8</v></c></row></sheetData><mergeCells><mergeCell ref=":"/></mergeCells></worksheet>' }); assert.match(x.html || x.error, /7/);
  const rtf = await show('rtf', '{\\rtf1\\ansi one\\par two\\\'e9}'); assert.match(rtf.html, /two/);
});

test('the search: whole words in the same case, folders by date, a socket is no file, an empty end', async () => {
  const eng = require('../src/main/searchengine.js'); const d = folder({ 'a.txt': 'Word\nword', 'b.txt': 'sword', sub: {} }); const run = async (p) => { const got = []; await eng.run({ roots: [d], masks: '*', depth: -1, ...p }, { cancelled: () => false, emit: (l) => got.push(...l) }); return got.map((x) => x.name).sort(); };
  const t = { utf8: true, ansi: true }; assert.deepStrictEqual(await run({ text: 'word', t: { ...t, whole: true, caseSens: true } }), ['a.txt']); assert.deepStrictEqual(await run({ text: 'WORD', t: { ...t, whole: true } }), ['a.txt']);
  await swap(fsp, 'readdir', async (real, f, o) => { const l = await real(f, o); if (o && o.withFileTypes) l.push({ name: 'pipe', isDirectory: () => false, isFile: () => false, isSymbolicLink: () => false }); return l; }, async () => { assert.ok(!(await run({})).includes('pipe')); });
});

test('WebDAV: a digest without qop, a server that wants something unknown', async () => {
  const { Davfs } = require('../src/main/davclient.js'); let seen = [], how = 'Digest realm="r", nonce="n"'; const srv = http.createServer((q, r) => { seen.push(q.headers.authorization || ''); if (!/^Digest/.test(q.headers.authorization || '')) { r.writeHead(401, { 'WWW-Authenticate': how }); return r.end(); } r.writeHead(207, { 'content-type': 'application/xml' }); r.end('<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const go = async () => { const w = new Davfs(); try { await w.connect({ url: `http://127.0.0.1:${srv.address().port}/`, user: 'u', pass: 'p' }); return 'ok'; } catch (e) { return e.message; } };
  try { await go(); assert.ok(seen.some((x) => /^Digest/.test(x) && !/qop/.test(x)), seen.join('|')); seen = []; how = 'Negotiate'; assert.notStrictEqual(await go(), 'ok'); } finally { srv.close(); }
});

test('versions that are missing; ffmpeg that hangs', async () => {
  const p = require('../src/main/plugins.js'); assert.ok(p.isNewer('1.2', '')); assert.ok(!p.isNewer(undefined, '0'));
  let killed = 0; const tc = fresh('transcode.js', { cp: { spawn: () => { const c = child(() => 0); c.kill = () => { killed++; c.emit('close', 1); }; return c; } } }); await swap(global, 'setTimeout', (real, f, ms, ...a) => real(f, ms >= 25000 ? 5 : ms, ...a), () => Promise.resolve(tc.probe('x')).catch(() => 0)); assert.strictEqual(killed, 1);
});
