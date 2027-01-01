'use strict';
// A film out of a torrent in the real window: the tracker and the computer that gives it away are on this computer (tests/helpers/seeder.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const { Commander, until, same } = require('./commander.js');
const { seeder } = require('../helpers/seeder.js');
const { zip } = require('../helpers/files.js');

let c, s, film;
const noise = (size) => require('crypto').randomBytes(size);
test.before(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-film-'));
  const make = (name, ...a) => { execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=25:d=60', '-f', 'lavfi', '-i', 'sine=d=60', ...a, path.join(d, name)], { stdio: 'ignore' }); return fs.readFileSync(path.join(d, name)); };
  film = make('a.mp4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-b:v', '1500k', '-minrate', '1500k', '-maxrate', '1500k', '-bufsize', '1500k', '-c:a', 'aac'); // (the index of an mp4 is at its end)
  const mkv = make('a.mkv', '-c:v', 'mpeg4', '-b:v', '400k', '-c:a', 'ac3');
  fs.rmSync(d, { recursive: true, force: true });
  s = await seeder({ 'film.mp4': film, 'old.mkv': mkv, 'readme.txt': 'about the film', 'more/big.bin': noise(3e6) });
  c = await Commander.start({ env: { COMMANDER_TORRENT_LOCAL: '1' } });
});
test.after(async () => { if (c) await c.end(); if (s) await s.stop(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), []));

const rem = () => c.win.evaluate(() => { const p = window.__commander.A(); return p.rem ? p.rem.type + ' ' + p.rem.path : p.dir; });
const video = () => c.win.evaluate(() => { const v = document.querySelector('.viewer video'); return v && { t: v.currentTime, w: v.videoWidth, d: v.duration }; });
const plays = (from = 0) => until('the picture moves', async () => { const v = await video(); return v && v.w === 320 && v.t > from && v; }, 30000);
const openIt = async () => { await c.to('my film.torrent'); await c.keys('Enter'); await until('the torrent', async () => (await rem()) === 'torrent /'); };

test('Enter on a .torrent: its files, the cursor on the film; it plays long before all of it is here, jumps, and goes back to the folder', async () => {
  await c.files({ 'a.txt': 'a', 'my film.torrent': s.file, 'z.txt': 'z' });
  s.limit(Math.round(film.length / 12));
  try {
    await openIt();
    assert.deepStrictEqual((await c.names(0)).sort(), ['[more]', '[..]', 'film.mp4', 'old.mkv', 'readme.txt'].sort());
    await same(() => c.cursor(), 'film.mp4');
    assert.strictEqual(s.uploaded(), 0, 'nobody is asked before something is read');
    await c.keys('Enter');
    const v = await plays(0.5);
    assert.ok(s.uploaded() < film.length, 'it plays before all of it was sent: ' + s.uploaded() + ' of ' + film.length); assert.ok(Math.abs(v.d - 60) < 1);
    await until('the state of the torrent', () => c.win.evaluate(() => /\d+ %, [\d.]+ MB\/s, 1 ⇄/.test(document.querySelector('.viewer').textContent)));
    await c.win.evaluate(() => { document.querySelector('.viewer video').currentTime = 50; }); await plays(50.3);
  } finally { s.limit(-1); }
  await c.keys('Escape'); await until('no viewer', async () => !(await c.win.locator('.viewer').count()));
  await c.keys('Backspace'); await same(rem, c.left); await same(() => c.cursor(), 'my film.torrent');
});

test('a film of a kind that has to be converted; a text; F5 copies out of it; nothing can be changed', async () => {
  await c.files({ 'my film.torrent': s.file });
  await openIt();
  await c.to('old.mkv'); await c.keys('F3'); await plays(0.3); await c.keys('Escape');
  await c.to('readme.txt'); await c.keys('F3'); await until('the text', () => c.win.evaluate(() => /about the film/.test((document.querySelector('.viewer') || {}).textContent))); await c.keys('Escape');
  await c.to('film.mp4'); const w = await c.opens('F5'); await c.closes(w, 'Enter');
  await until('the copy', () => { const f = path.join(c.right, 'film.mp4'); return fs.existsSync(f) && fs.readFileSync(f).equals(film); }, 20000);
  const m = await c.opens('F7'); await m.keyboard.type('new'); await c.closes(m, 'Enter'); await c.told(/torrent cannot be changed/);
});

test('a magnet link, a .torrent inside an archive, what is no torrent, Cancel while nobody answers', async () => {
  const silent = 'magnet:?xt=urn:btih:' + 'ab'.repeat(20);
  const magnet = async (text) => { const w = await c.opens(() => c.win.evaluate(() => { openMagnet(); })); await w.keyboard.type(text); await c.closes(w, 'Enter'); };
  await c.files({ 'bad.torrent': 'nothing', 'x.zip': await zip({ 'in.torrent': s.file }) });
  await c.to('bad.torrent'); await c.keys('Enter'); await c.told(/damaged/);
  await magnet('http://example.com/'); await c.told(/not a magnet link/);
  await magnet(silent); const p = await c.sees(/Opening the torrent/); await c.closes(p, 'Escape'); assert.strictEqual(await rem(), c.left);
  await c.archive('x.zip'); await c.to('in.torrent'); await c.keys('Enter'); await until('the torrent', async () => (await rem()) === 'torrent /');
  await c.win.evaluate(() => nasDisconnect(window.__commander.A())); await until('a folder', async () => !/^torrent/.test(await rem()));
  await magnet(s.magnet); await until('the torrent', async () => (await rem()) === 'torrent /'); await same(() => c.cursor(), 'film.mp4');
});

test('nobody has the film: the viewer says so, Escape leaves at once; the program starts again with the torrent in a tab', async () => {
  const alone = await seeder({ 'lonely.mp4': noise(100000) }, { name: 'Lonely' }); await alone.stop();
  await c.files({ 'my film.torrent': alone.file });
  await openIt(); await c.to('lonely.mp4'); await c.keys('Enter');
  await until('the message', () => c.win.evaluate(() => /Looking for computers that have this torrent/.test((document.querySelector('.viewer') || {}).textContent)));
  await c.keys('Escape'); await until('no viewer', async () => !(await c.win.locator('.viewer').count()));
  await c.quit(); await c.launch(); assert.ok(!/^torrent/.test(await rem()));
});
