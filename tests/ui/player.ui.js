'use strict';
// The music player: the queue of a folder, an archive and a server, repeat, shuffle, seeking, the converter, chip music, errors.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

function wav(seconds = 1) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { await c.win.evaluate(() => { playerStop(); pl.repeat = 'off'; pl.shuffle = false; }); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const b = (s) => c.win.locator('#player ' + s);
const title = (re) => until('the title ' + re, async () => re.test(await b('.pl-title').textContent()));
const get = (f) => c.win.evaluate(f);
const quiet = () => get(() => { pl.el.volume = 0; });

test('a folder is played: buttons, repeat, shuffle, the end', async () => {
  await get(() => { playerStop(); playerPause(); plUi(); plProgress(); });
  await c.files({ 'a.wav': wav(30), 'b.wav': wav(30), 'c.wav': wav(30), 'x.txt': '', sub: {} }, {});
  await get(() => { panels[1].focus(); playerStep(1); plSeekTo(1); plError(); playerToggle(); }); await c.told(/no audio files/);
  await get(() => { panels[0].focus(); playerToggle(); });
  await title(/a\.wav.*1\/3/); await until('plays', () => get(() => !pl.el.paused)); await quiet();
  await b('.pl-play').click(); await until('pause', () => get(() => pl.el.paused)); await get(() => playerButton()); await until('plays', () => get(() => !pl.el.paused));
  await b('.pl-next').click(); await title(/b\.wav/); await b('.pl-prev').click(); await b('.pl-prev').click(); await title(/c\.wav/);
  const ended = () => get(() => { pl.el.dispatchEvent(new Event('ended')); });
  await ended(); await until('the end', () => get(() => pl.el.paused && pl.el.currentTime === 0)); await title(/c\.wav/);
  await b('.pl-rep').click(); assert.strictEqual(await b('.pl-rep').getAttribute('title'), 'Repeat: all'); await ended(); await title(/a\.wav/);
  await b('.pl-rep').click(); await ended(); await title(/a\.wav/); await b('.pl-rep').click();
  await b('.pl-shuf').click(); await b('.pl-next').click(); await title(/[bc]\.wav/);
  await until('its length', () => get(() => pl.el.duration > 29));
  await b('.pl-seek').evaluate((x) => { x.value = 500; x.dispatchEvent(new Event('input')); plProgress(); }); assert.strictEqual(await b('.pl-cur').textContent(), '0:15'); await b('.pl-seek').evaluate((x) => x.dispatchEvent(new Event('change'))); await until('in the middle', () => get(() => pl.el.currentTime >= 15));
  await b('.pl-vol').evaluate((x) => { x.value = 0; x.dispatchEvent(new Event('input')); }); assert.strictEqual(await get(() => pl.el.volume), 0);
  await get(() => { pl.el.pause(); playerToggle(true); playerToggle(false); playTrack(9); }); await b('.pl-x').click(); assert.strictEqual(await get(() => document.body.classList.contains('player-on')), false);
});

test('the keys of the keyboard for music', async () => {
  await c.files({ 'a.wav': wav(30), 'b.wav': wav(30) });
  await get(() => { window.media = {}; const ms = navigator.mediaSession; ms.setActionHandler = (n, f) => { media[n] = f; if (n === 'seekto') throw new Error('not supported'); }; document.getElementById('player').innerHTML = ''; pl.bar = null; plInit(); });
  await c.to('a.wav'); await c.keys('Enter'); await title(/a\.wav/); await quiet();
  await get(() => media.nexttrack()); await title(/b\.wav/); await get(() => media.previoustrack()); await title(/a\.wav/);
  await get(() => media.pause()); await until('pause', () => get(() => pl.el.paused)); await get(() => media.play()); await until('plays', () => get(() => !pl.el.paused)); await get(() => media.seekto({ seekTime: 5 })); await until('there', () => get(() => pl.el.currentTime >= 5));
});

test('archives, servers, the converter, tags, chip music, what cannot be played', async () => {
  await c.files({ 'a.wav': wav(5), 'b.wma': 'x', 'c.ay': 'x' });
  const url = 'file:///' + path.join(c.left, 'a.wav').replace(/\\/g, '/'), prep = { url, duration: 5, tags: { title: 'Song', artist: 'Band', album: 'Disc' } };
  await c.call('zipPack', { id: 'p', sources: ['a.wav', 'b.wma', 'c.ay'].map((n) => path.join(c.left, n)), archive: path.join(c.left, 'm.zip') });
  await c.archive('m.zip');
  await c.fake({ mediaFfmpeg: true, mediaPrepare: prep }, async () => {
    await c.to('a.wav'); await c.keys('Enter'); await title(/Band – Song/); await quiet();
    await get(() => playTrack(1)); await until('converted', () => get(() => !!pl.tc && !!pl.tags)); await get(() => plSeekTo(3)); assert.ok(await get(() => plCurrent() >= 3)); await same(() => b('.pl-dur').textContent(), '0:05', 'the length');
  });
  await c.fake({ mediaFfmpeg: true, mediaPrepare: { ...prep, tags: { title: 'Only' }, duration: 0 } }, async () => { await get(() => playTrack(1)); await title(/^Only/); await until('no length', async () => (await b('.pl-dur').textContent()) === '?'); await get(() => plSeekTo(1)); });
  const w = [...wav(1)];
  await c.fake({ ayRender: [{ wav: new Uint8Array(w), title: 'Chip' }, { wav: new Uint8Array(w) }, { never: true }, { error: 'no player' }] }, async () => {
    await get(() => playTrack(2)); await title(/Chip/); await get(() => playTrack(2)); await title(/c\.ay/); await get(() => { pl.repeat = 'all'; plError(); }); await title(/cannot be played/);
    await until('the next one is tried', () => get(() => pl.i !== 2)); await get(() => { playTrack(2); }); await title(/rendering/);
    await get(() => { pl.queue = ['c.ay']; playTrack(0); }); await title(/no player/);
  });
  await c.fake({ mediaPrepare: [{ error: 'broken' }], mediaFfmpeg: [true, false], zipTemp: [{ file: 'x' }, { error: 'locked' }] }, async () => { await get(() => { pl.queue = ['b.wma']; playTrack(0); }); await title(/broken/); await get(() => { pl.tc = null; }); await get(() => plError()); await title(/cannot be played/); await get(() => playTrack(0)); await title(/locked/); });
  await c.fake({ nasStreamUrl: [{ url }, { error: 'gone' }], mediaFfmpeg: true, mediaPrepare: [{ error: 'no tags' }, prep], ayRender: { error: 'e' } }, async () => {
    await get(() => playerStart({ rem: { id: 'r', path: '/' }, view: [{ name: 'q.wav' }] }, { name: 'q.wav' })); await title(/q\.wav/);
    await get(() => { pl.tc = null; return plError(); }); await until('the converter', () => get(() => !!pl.tc));
    await get(() => playTrack(0)); await title(/gone/);
  });
  // an answer for a track that is no longer wanted
  await c.fake({ nasStreamUrl: { url }, mediaFfmpeg: true, mediaPrepare: prep, ayRender: { error: 'late' } }, async () => { await get(async () => { pl.queue = ['a.wma', 'b.ay', 'c.wav']; const t = []; for (const i of [0, 1, 2]) { t.push(playTrack(i)); await new Promise((r) => setTimeout(r, 2)); } pl.token++; await Promise.all(t); await plTags(-1); await plConverted(-1, 0); }); });
});
