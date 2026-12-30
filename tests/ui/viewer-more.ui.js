'use strict';
// The viewer (F3) and the quick view (Ctrl+Q): every kind of file, the keys, the errors.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
/** one second (or more) of a tone that the page can play */
function wav(seconds = 1) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 5) * 9000), 44 + i * 2);
  return b;
}

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const v = (s) => c.win.locator('.viewer ' + s);
const view = async (name) => { await c.to(name); await c.keys('F3'); await c.win.locator('.viewer').waitFor(); };
const close = async () => { await c.keys('Escape'); await until('closed', async () => (await c.win.locator('.viewer').count()) === 0); };
const body = (re) => until('the viewer shows ' + re, async () => re.test(await v('.v-body').textContent()));
const pos = (re) => until('the line at the bottom ' + re, async () => re.test(await v('.v-pos').textContent()));
const named = (re) => until('the name ' + re, async () => re.test(await v('.v-name').textContent()));
const mode = (m) => until('mode ' + m, async () => (await v('.v-mode').inputValue()) === m);

test('text: scrolling, finding, encodings', async () => {
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i} ` + (i === 200 ? 'Needle ' + 'x'.repeat(400) : ''));
  await c.files({ 'a.txt': lines.join('\r\n'), 'b.txt': Buffer.from([0xcf, 0xf0, 0xe8]), 'le.txt': Buffer.from('hello world', 'utf16le'), 'be.txt': Buffer.from('hello world', 'utf16le').swap16(), 'le2.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('bom', 'utf16le')]), 'be2.txt': Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('bom', 'utf16le').swap16()]), 'u8.txt': '\ufeffbom8', 'big.txt': 'я'.repeat(40000), 'e.txt': '' });
  await view('a.txt'); await body(/line 0/); await pos(/line 1 \/ 300/);
  const top = () => v('.v-body').evaluate((x) => [x.scrollTop, x.scrollLeft]);
  await c.keys('ArrowDown', 'ArrowDown', 'ArrowUp'); assert.ok(Math.abs((await top())[0] - 17) <= 1.5);
  await c.keys('PageDown', 'Space', 'PageUp'); assert.ok((await top())[0] > 100); await c.keys('Backspace', 'End'); await pos(/100 %/); await c.keys('Home'); assert.deepStrictEqual(await top(), [0, 0]);
  await c.keys('ArrowRight', 'ArrowRight', 'ArrowLeft'); assert.strictEqual((await top())[1], 60);
  await c.keys('F3'); assert.ok(await v('.v-find').evaluate((x) => x === document.activeElement)); await c.keys('Enter');
  await v('.v-find').fill('needle'); await c.keys('Enter'); await pos(/line 19[78]/); assert.match(await v('.v-line.hit').textContent(), /Needle/);
  await c.keys('Shift+Enter', 'Escape', 'F3', 'Shift+F3'); assert.match(await v('.v-line.hit').textContent(), /Needle/);
  await c.keys('Home'); await pos(/line 1 \//); await c.keys('F7'); await v('.v-find').fill('not there'); await c.keys('Enter'); await pos(/Not found: not there/); await c.keys('Escape');
  await c.keys('/'); await v('.v-find').fill('line 5 '); await c.keys('Escape', '3'); await mode('hex'); await pos(/offset 0/); await c.keys('F3'); await pos(/text mode/); await c.keys('1'); await mode('text'); await c.keys('End', 'Shift+F3'); assert.match(await v('.v-line.hit').textContent(), /line 5 /);
  await c.keys('x', 'z'); // nothing
  for (const e of ['utf-8', 'utf-16le', 'utf-16be', 'windows-1251', 'ibm866', 'windows-1252', 'auto']) { await c.keys('e'); await same(() => v('.v-enc').inputValue(), e, 'the encoding'); }
  await v('.v-enc').selectOption('ibm866'); await until('in the information', async () => /ibm866/.test(await v('.v-info').textContent())); await v('.v-mode').focus(); await c.keys('ArrowDown'); await v('.v-mode').selectOption('hex'); await mode('hex'); await v('.v-mode').selectOption('text'); await v('.v-enc').selectOption('auto');
  await v('.v-x').click(); await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
  for (const [name, text, enc] of [['b.txt', /При/, /1251/], ['le.txt', /hello world/, /16le/], ['be.txt', /hello world/, /16be/], ['le2.txt', /bom/, /16le/], ['be2.txt', /bom/, /16be/], ['u8.txt', /bom8/, /utf-8/], ['big.txt', /яяя/, /utf-8/]]) { await view(name); await body(text); assert.match(await v('.v-info').textContent(), enc); await close(); }
  await view('e.txt'); await pos(/line 1 \/ 1/); await c.keys('3'); await pos(/100 %/); await c.keys('p', 'q'); await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
  await c.keys('Home', 'F3'); assert.strictEqual(await c.win.locator('.viewer').count(), 0);
  await c.win.evaluate(() => { modalCount++; openViewer(); modalCount--; });
});

test('pictures, documents, PDF, other programs', async () => {
  await c.files({ '1.png': PNG, '2.txt': 'text', '3.png': PNG, '4.png': 'no picture', '5.pdf': '%PDF-1.1\n%%EOF', '6.dat': '%PDF-1.1\n%%EOF', '7.rtf': '{\\rtf1 hello rtf}', '8.docx': 'broken', '9.heic': 'broken', 'z.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3000"/>' });
  await view('1.png'); await pos(/1 x 1/); await c.keys('ArrowRight'); await named(/3\.png/); await c.keys('ArrowLeft'); await named(/1\.png/); await c.keys('ArrowLeft', 'p'); await named(/1\.png/);
  await v('img').click(); assert.ok(!(await v('img').evaluate((x) => x.classList.contains('fit')))); await c.keys('z'); assert.ok(await v('img').evaluate((x) => x.classList.contains('fit')));
  await c.keys('F7'); await v('.v-find').fill('a'); await c.keys('Enter'); await pos(/text mode/); await c.keys('Escape', 'e', 'Shift+ArrowRight');
  await c.keys('n'); await named(/2\.txt/); await c.keys('n', 'n'); await body(/Cannot display this image/);
  // a frame makes the profiler of tools/coverage.js begin anew: one PDF is shown with something else in its place, what ran until then is saved
  await c.win.evaluate(() => { const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML'); window.real = d; Object.defineProperty(Element.prototype, 'innerHTML', { ...d, set(x) { d.set.call(this, String(x).replace(/iframe/g, 'video')); } }); });
  await c.keys('n'); await v('video').waitFor(); await c.keys('p'); await named(/4\.png/); await c.win.evaluate(() => Object.defineProperty(Element.prototype, 'innerHTML', real)); await c.saveCoverage();
  await c.keys('n'); await v('iframe').waitFor(); await c.keys('n'); await named(/6\.dat/); await v('iframe').waitFor();
  await c.keys('n'); await body(/hello rtf/); await c.keys('3'); await mode('hex'); await c.keys('n'); await body(/default application/); await c.keys('n'); await named(/9\.heic/); await until('the error of the picture', async () => (await v('.v-body.msg').count()) === 1);
  await c.keys('1', 'n', 'n'); await pos(/3000 x 3000/); await close(); assert.strictEqual(await c.cursor(), 'z.svg');
  await view('1.png'); await c.fake({ open: ['', 'no program'] }, async () => { await v('.v-ext').click(); await c.keys('o'); await pos(/Cannot open: no program/); });
  await c.fake({ viewRead: [{ data: new Uint8Array(8), size: 9 }, { data: new Uint8Array(8), size: 99e6 }, { data: new Uint8Array(8), size: 9 }, { error: 'gone' }] }, async () => { await c.keys('ArrowRight'); await body(/too large/); await c.keys('ArrowLeft'); await body(/gone/); await c.keys('o'); });
  await close();
  const jpg = [...PNG];
  await c.fake({ heicView: { data: PNG.toString('latin1') && new Uint8Array(jpg), size: 5 } }, async () => { await view('9.heic'); await pos(/1 x 1/); await close(); });
  // the next file is asked for before the first answer came
  await c.fake({ docRender: { never: true } }, async () => { await view('7.rtf'); await body(/Rendering/); await c.saveCoverage(); await c.keys('p'); await named(/6\.dat/); });
  await close();
});

test('sound and video: the player of the page, the converter, the keys', async () => {
  await c.files({ 'a.wav': wav(3), 'b.mp4': 'no video', 'c.avi': 'no video', 'd.txt': 'text' });
  const el = (f, x) => v('.v-body').evaluate(new Function('b', 'x', `const el = b.querySelector('video,audio'); return (${f})(el, b, x);`), x);
  await view('a.wav'); await pos(/0:03/); await c.win.evaluate(() => { document.querySelector('.viewer audio').muted = true; });
  await c.keys(' '); await same(() => el('(e) => e.paused'), true, 'paused'); await c.keys('ArrowRight'); await c.keys('Shift+ArrowLeft'); await same(() => el('(e) => e.currentTime'), 0, 'at the start');
  await c.keys('ArrowDown', 'ArrowDown', 'ArrowUp'); assert.ok(Math.abs((await el('(e) => e.volume')) - 0.9) < 0.01); await c.keys('m', 'm', 'x', 'f', ' '); await same(() => el('(e) => e.paused'), false, 'plays');
  // T: the converter
  const url = await v('audio').evaluate((e) => e.src);
  await c.fake({ mediaPrepare: [{ url, hasAudio: true, duration: 3 }, { url, hasVideo: true, hasAudio: true, duration: 0, width: 4, height: 2 }, { error: 'no ffmpeg' }] }, async () => {
    await c.keys('t'); await v('.v-tc.aonly').waitFor(); await until('the information', async () => /converted by ffmpeg/.test(await v('.v-info').textContent()));
    await v('.c-play').click(); await v('.c-play').click(); await v('.c-mute').click(); await v('.c-vol').evaluate((x) => { x.value = 50; x.dispatchEvent(new Event('input')); }); assert.strictEqual(await el('(e) => e.volume'), 0.5);
    await v('.c-seek').evaluate((x) => { x.value = 10; x.dispatchEvent(new Event('input')); }); assert.match(await v('.c-time').textContent(), /0:01 \/ 0:03/); await el('(e) => e.ontimeupdate()'); await v('.c-seek').evaluate((x) => x.dispatchEvent(new Event('change')));
    await c.keys('ArrowRight', 'ArrowLeft'); await v('.c-fs').click(); await until('full screen', () => c.win.evaluate(() => !!document.fullscreenElement)); await c.win.evaluate(() => { document.activeElement.blur(); }); await c.keys('f'); await until('no full screen', () => c.win.evaluate(() => !document.fullscreenElement));
    await c.keys('t'); await until('the player of the page', async () => (await v('.v-tc').count()) === 0); await c.keys('t'); await v('.v-tc video').waitFor(); await pos(/4 x 2/); await el('(e) => e.onerror && e.onerror()'); await body(/converter could not play/); await c.keys(' ', 't'); await body(/no ffmpeg/);
  });
  // a video without a picture, without sound; a file that nothing plays
  await c.fake({ mediaPrepare: [{ error: 'no' }, { url, hasVideo: true, hasAudio: false, duration: 1 }] }, async () => {
    await c.keys('n'); await body(/Cannot play this file here: no/);
  });
  await c.keys('p'); await pos(/0:03/); await el('(e) => { e.muted = false; e.volume = 0; }');
  await c.fake({ mediaPrepare: { url, hasAudio: false } }, async () => {
    await el(`(e) => { Object.defineProperty(e, 'webkitAudioDecodedByteCount', { value: 0 }); Object.defineProperty(e, 'currentTime', { value: 2, writable: true }); const s = window.setTimeout; window.setTimeout = (f) => s(f, 0); e.onplaying(); window.setTimeout = s; e.onplaying(); }`);
    await until('asked', async () => (await v('.v-pos').textContent()) === '');
    await el('(e) => e.onplaying()'); await el('(e) => e.onerror()'); await body(/format or codec|Cannot play/);
  });
  await c.keys('n');
  await c.fake({ mediaPrepare: { url, hasVideo: true, hasAudio: true, duration: 3 } }, async () => { await c.keys('p'); await pos(/0:03/); await el(`(e) => { e.onloadedmetadata(); Object.defineProperty(e, 'videoWidth', { value: 7 }); Object.defineProperty(e, 'videoHeight', { value: 5 }); e.onloadedmetadata(); }`); await pos(/7 x 5/); });
  await c.fake({ mediaFfmpeg: [true, false], mediaPrepare: { error: 'cannot' }, viewRead: [{ size: 1 }, { size: 1 }, { error: 'gone' }] }, async () => { await close(); await view('c.avi'); await body(/cannot/); await c.keys('p'); await body(/cannot|not supported/); await c.keys('p'); await body(/gone/); await c.keys('o', 't'); });
  await close();
});

test('files of archives, servers and lists in the viewer', async () => {
  await c.files({ 'a.txt': 'secret text', 's.wav': wav() });
  const sources = ['a.txt', 's.wav'].map((n) => path.join(c.left, n));
  await c.call('zipPack', { id: 'v', sources, archive: path.join(c.left, 'p.zip') });
  await c.archive('p.zip');
  await view('a.txt'); await body(/secret text/); await c.keys('n'); await pos(/0:01/); await close();
  await c.fake({ zipTemp: [{ error: 'pw', needPassword: true }, { error: 'pw', needPassword: true, wrong: true }, { error: 'still no', needPassword: true }], arcSetPassword: null }, async () => {
    await c.to('a.txt'); let w = await c.opens('F3'); await w.locator('.dlg-input').fill('x'); await c.closes(w, 'Enter'); w = await c.sees(/Wrong password/); await w.locator('.dlg-input').fill('y'); await c.closes(w, 'Enter'); await c.closes(await c.sees(/protected by/), 'Escape'); await body(/still no/);
  });
  await c.fake({ zipTemp: { error: 'e-arc' } }, async () => { await c.keys('n'); await body(/e-arc/); }); await close();
  const file = path.join(c.left, 'a.txt'), sound = path.join(c.left, 's.wav');
  const list = (items) => c.win.evaluate((its) => { openViewer({ view: its, dir: '', list: {}, cur: () => its[0], setCursor() {}, focus() {} }); }, items);
  const srv = (name) => ({ name, srv: { conn: { id: 'x' }, path: '/' + name } }), arc = (name) => ({ name, entry: name, arc: { file: 'z', inner: '' } });
  for (const make of [srv, arc]) {
    await c.fake({ nasTemp: [{ file }, { file: sound }, { error: 'e1' }, { error: 'e2' }], zipTemp: [{ file }, { file: sound }, { error: 'e1' }, { error: 'e2' }] }, async () => {
      await list([make('a.txt'), make('s.wav'), make('b.txt'), make('c.mp3')]); await body(/secret text/); await c.keys('n'); await pos(/0:01/); await c.keys('n'); await body(/e1/); await c.keys('n'); await body(/e2/); await close();
    });
  }
  const url = 'file:///' + sound.replace(/\\/g, '/');
  await c.fake({ nasTemp: [{ file }, { error: 'e1' }, { error: 'no copy' }, { file: sound }], nasStreamUrl: [{ url }, { error: 'e3' }], open: '' }, async () => {
    await c.win.evaluate(() => { const its = [{ name: 'a.txt' }, { name: 'b.txt' }, { name: 's.wav', size: 5 }, { name: 't.wav' }]; openViewer({ view: its, rem: { id: 'r', path: '/' }, cur: () => its[0], setCursor() {}, focus() {} }); });
    await body(/secret text/); await c.keys('n'); await body(/e1/); await c.keys('n'); await pos(/0:01/); await c.keys('o'); await pos(/no copy/); await c.keys('o'); await same(() => v('.v-pos').textContent(), '', 'opened'); await c.keys('n'); await body(/e3/); await close();
  });
  assert.deepStrictEqual(await c.win.evaluate(() => [vFileUrl('/a b#?.x'), vDur(Infinity), vDur(3661), vDur(65)]), ['file:///a%20b%23%3F.x', '', '1:01:01', '1:05']);
});

test('quick view: every kind of file in the other panel', async () => {
  await c.files({ sub: { 'x.txt': '1', y: {} }, 'a.txt': 'quick text', 'b.bin': Buffer.alloc(9000, 0), 'c.png': PNG, 'd.png': 'no picture', 'e.txt': '', 'f.mp4': 'x', 'g.mp3': 'x', 'h.pdf': 'x', 'i.heic': 'x', 'l.txt': 'z'.repeat(300000), 's.bin': Buffer.from([0, 1]) });
  const shows = (re) => until('the quick view shows ' + re, async () => re.test(await c.win.evaluate(() => panels[1].$qv.innerText + ' | ' + panels[1].$status.textContent)));
  await c.keys('Home', 'Control+q'); await until('open', () => c.win.evaluate(() => panels[1].$path.textContent === 'Quick View'));
  for (const [n, re] of [['[sub]', /Folder\s+1 file\(s\), 1 folder/], ['a.txt', /quick text[^]*utf-8/], ['b.bin', /00000000[^]*first 8 KB/], ['c.png', /1 x 1/], ['d.png', /Cannot display/], ['e.txt', /empty file/], ['f.mp4', /Video file/], ['g.mp3', /Audio file/], ['h.pdf', /PDF document/], ['i.heic', /\S/], ['l.txt', /press F3 for the whole/], ['s.bin', /00 01/]]) { await c.to(n); await shows(re); }
  await c.fake({ viewRead: [{ data: new Uint8Array(5), size: 99, whole: false }, { error: 'gone' }], list: { error: 'no folder' }, heicView: { size: 1, data: new Uint8Array([...PNG]) } }, async () => { await c.to('c.png'); await shows(/too large/); await c.to('a.txt'); await shows(/gone/); await c.to('[sub]'); await shows(/no folder/); await c.to('i.heic'); await shows(/1 x 1/); });
  await c.win.evaluate(() => { panels[1].focus(); }); assert.strictEqual(await c.active(), 0, 'the preview never has the focus');
  // answers that come too late are not shown
  await c.win.evaluate(() => { panels[0].setCursor(panels[0].view.findIndex((x) => x.name === 'c.png')); qvUpdate(); qvUpdate(); panels[0].setCursor(1); qvUpdate(); qvUpdate(); });
  await c.keys('Control+q'); await until('the panel is back', () => c.win.evaluate(() => !panels[1].qv && panels[1].$path.textContent !== 'Quick View'));
  await c.win.evaluate(() => { qvOff(); qvUpdate(); });
  const big = path.join(c.left, 'big.dat'); fs.writeFileSync(big, Buffer.alloc(3e6));
  fs.mkdirSync(path.join(c.left, 'fold')); fs.writeFileSync(path.join(c.left, 'fold', 'q'), 'q');
  await c.call('zipPack', { id: 'q', sources: [big, path.join(c.left, 'a.txt'), path.join(c.left, 'fold')], archive: path.join(c.left, 'q.zip') });
  await c.archive('q.zip'); await c.keys('Control+q');
  await c.to('[fold]'); await shows(/Folder in archive/); await c.to('big.dat'); await shows(/Too large to preview/); await c.to('a.txt'); await shows(/quick text/);
  await c.keys('Home'); await c.fake({ zipTemp: { error: 'locked' } }, async () => { await c.to('a.txt'); await shows(/locked/); });
  await c.win.evaluate(() => { const p = panels[0]; p.arc = null; p.rem = { id: 'r', name: 'srv', path: '/', type: 'nas' }; qvUpdate(); }); await shows(/Press F3 to download/);
  await c.win.evaluate(() => { panels[0].cur().isDir = true; qvUpdate(); }); await shows(/\(folder\)/); await c.win.evaluate(() => { panels[0].rem = null; }); await c.keys('Control+q');
});
