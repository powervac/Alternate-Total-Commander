'use strict';
// Sound and video for the player (src/main/transcode.js) with the real ffmpeg of the program; the samples are made here by ffmpeg.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { folder } = require('./helpers/files');
const tc = require('../src/main/transcode');

const ffmpeg = require('ffmpeg-static');
const have = fs.existsSync(ffmpeg || '');

describe('conversion for the player', { skip: !have && 'no ffmpeg' }, () => {
  const d = folder();
  const f = (n) => path.join(d, n);
  const make = (...a) => { const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...a]); assert.equal(r.status, 0, String(r.stderr)); };
  before(() => {
    const v = ['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=5:duration=1'], a = ['-f', 'lavfi', '-i', 'sine=duration=1'];
    make(...v, ...a, '-c:v', 'mpeg4', '-c:a', 'ac3', f('old.avi'));
    make(...v, ...a, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-metadata', 'title=T', f('new.mp4'));
    make(...a, '-metadata', 'title=Song', '-metadata', 'artist=Me', f('s.flac'));
    make(...v, '-c:v', 'mpeg4', f('mute.avi'));
  });
  const collect = (p) => new Promise((done) => { const c = []; p.stdout.on('data', (x) => c.push(x)); p.on('close', () => done(Buffer.concat(c))); });
  it('what is in a file', async () => {
    assert.equal(tc.available(), true);
    const i = await tc.probe(f('old.avi'));
    assert.deepEqual([i.hasVideo, i.vcodec, i.width, i.height, i.acodec, Math.round(i.duration)], [true, 'mpeg4', 64, 48, 'ac3', 1]);
    const s = await tc.probe(f('s.flac'));
    assert.deepEqual([s.hasVideo, s.tags.title, s.tags.artist], [false, 'Song', 'Me']);
    fs.writeFileSync(f('text.avi'), 'nothing');
    await assert.rejects(tc.probe(f('text.avi')), /cannot read this file: /);
  });
  it('only what the player cannot play is converted', async () => {
    const args = async (n, ...a) => tc.buildArgs(f(n), await tc.probe(f(n)), ...a).join(' ');
    assert.match(await args('old.avi', 2), /-ss 2 .*libx264.*-c:a aac/);
    assert.match(await args('new.mp4', 0), /^(?!.*-ss).*-c:v copy.*-c:a copy/);
    assert.match(await args('mute.avi', 0), /^(?!.*0:a:0)/);
    assert.match(tc.buildArgs('x.avi', { hasVideo: true, vcodec: 'mpeg4', hasAudio: true, acodec: 'mp3' }, 0).join(' '), /-c:a aac/); // (broken MP3 data stops the player)
    assert.match(await args('s.flac', 0), /^(?!.*0:v:0).*-c:a aac/);
    assert.match(await args('s.flac', 0, true), /-c:a flac -f flac/);
  });
  it('the converted stream is playable', async () => {
    const mp4 = await collect(tc.start(f('old.avi'), await tc.probe(f('old.avi')), 0));
    assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
    assert.equal((await collect(tc.start(f('s.flac'), {}, 0, true))).subarray(0, 4).toString(), 'fLaC');
    const p = tc.start(f('old.avi'), await tc.probe(f('old.avi')), 0);
    const end = new Promise((r) => p.on('close', r));
    tc.killAll();
    await end;
  });
  it('ffmpeg ends also when nobody reads its output any more', async () => {
    make('-f', 'lavfi', '-i', 'testsrc=duration=20:size=640x480:rate=25', '-c:v', 'mpeg4', '-q:v', '2', f('long.avi'));
    const p = tc.start(f('long.avi'), await tc.probe(f('long.avi')), 0);
    await new Promise((r) => p.stdout.once('readable', r)); // (read no further: the pipe fills up)
    await new Promise((r) => setTimeout(r, 1500));
    const end = new Promise((r) => p.on('exit', (_c, sig) => r(sig)));
    tc.stop(p);
    assert.equal(await Promise.race([end, new Promise((r) => setTimeout(r, 3000, 'still running'))]), 'SIGKILL');
  });
});

describe('without ffmpeg', () => {
  it('it is said', async () => {
    const at = require.resolve('ffmpeg-static'), me = require.resolve('../src/main/transcode');
    const old = require.cache[at];
    const load = (exports) => { delete require.cache[me]; if (exports === undefined) require.cache[at] = { id: at, filename: at, loaded: true, get exports() { throw new Error('gone'); } }; else require.cache[at] = { id: at, filename: at, loaded: true, exports }; return require(me); };
    try {
      assert.equal(load(undefined).available(), false);
      assert.equal(load('').available(), false);
      await assert.rejects(load(path.join(__dirname, 'none')).probe('x'), /ffmpeg is not installed/);
      const t = load(__dirname); // there, but no program
      await assert.rejects(t.probe('x'), /EACCES|ENOENT|EPERM/);
      const p = t.start('x', {}, 0);
      await new Promise((r) => p.on('error', r));
    } finally { if (old) require.cache[at] = old; else delete require.cache[at]; delete require.cache[me]; }
  });
});
