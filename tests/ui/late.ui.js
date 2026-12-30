'use strict';
// Answers that come too late: the user went on to the next file, closed the window or stopped the music while the program was still waiting.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { assert.strictEqual(await get(() => modalCount), 0, 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const get = (f, x) => c.win.evaluate(f, x);
const body = () => c.win.locator('.viewer .v-body').textContent();
const place = (p) => get((x) => { const q = panels[0]; q.arc = x.arc || null; q.rem = x.rem || null; q.list = x.list || null; const it = q.view.find((i) => /^a\./.test(i.name)); if (it) { it.srv = x.srv; it.arc = x.in; it.entry = 'a'; } }, p);

test('the viewer: the next file is shown, whatever the answer about the first one says', async () => {
  const late = { held: { error: 'too late', file: 'x', url: 'x' } };
  const cases = [
    ['a.mp3', { rem: { id: 'i', name: 's', type: 'ftp', path: '/' } }, 'nasStreamUrl', 'nasTemp'],
    ['a.mp3', { list: { label: 'l' }, srv: { conn: { id: 'i' }, path: '/a.mp3' } }, 'nasTemp'],
    ['a.mp3', { list: { label: 'l' }, in: { file: 'q.zip', inner: '' } }, 'zipTemp'],
    ['a.mp3', { arc: { file: 'q.zip', inner: '' } }, 'zipTemp', 'zipTemp'],
    ['a.mp3', {}, 'viewRead'],
    ['a.wma', {}, 'mediaFfmpeg'],
    ['a.docx', {}, 'docRender'],
  ];
  for (const [name, where, call, next] of cases) {
    await c.files({ [name]: 'x', 'b.txt': 'the second file' });
    const b = { file: path.join(c.left, 'b.txt') };
    const answers = { [call]: next === call ? [late, b] : late };
    if (next && next !== call) answers[next] = b;
    if (call === 'viewRead') answers[call] = [late, { error: 'about the second' }];
    await c.to(name);
    await place(where);
    await c.fake(answers, async () => {
      await get(() => { openViewer(panels[0]); });
      await c.heldBack();
      await c.win.keyboard.press('n');
      await until(name + ': the second file', async () => /b\.txt/.test(await c.win.locator('.viewer .v-name').textContent()) && !/loading/.test(await c.win.locator('.viewer .v-info').textContent()));
      const before = await body();
      await c.letGo();
      assert.strictEqual(await body(), before, call);
      assert.doesNotMatch(before, /too late/);
    });
    await c.win.keyboard.press('Escape');
    await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
    await place({});
  }
});

test('the viewer: a film without a picture is converted, and what it says when that does not work', async () => {
  await c.files({ 'a.mp4': 'x', 'a.mp3': 'x' });
  for (const [name, code, text] of [['a.mp4', 4, 'This video format or codec is not supported.'], ['a.mp3', 4, 'This audio format or codec is not supported.'], ['a.mp3', 3, 'Cannot play this file (broken).']]) {
    await c.to(name);
    await c.fake({ mediaPrepare: { held: { error: 'no' } } }, async () => {
      // (the player is taken as soon as it is there: the test says what happened to it, not the file, which is no film)
      await get(() => new Promise((ok) => { const mo = new MutationObserver(() => { const el = document.querySelector('.viewer video, .viewer audio'); if (!el) return; mo.disconnect(); window.failed = el.onerror; el.onerror = null; window.film = el; ok(); }); mo.observe(document.body, { childList: true, subtree: true }); openViewer(panels[0]); }));
      await get(() => { if (film.tagName === 'VIDEO') film.onloadedmetadata(); else failed(); });
      await c.heldBack();
      await get((k) => { Object.defineProperty(film, 'error', { value: { code: k, message: 'broken' } }); failed(); }, code);
      assert.ok((await body()).startsWith(text), await body());
      await c.letGo();
    });
    await c.win.keyboard.press('Escape');
    await until('closed', async () => (await c.win.locator('.viewer').count()) === 0);
  }
});

test('the player: stopped before the file is there and before the tune is made', async () => {
  await c.files({ 'a.mp3': 'x', 'b.ay': 'x' });
  for (const [name, call] of [['a.mp3', 'nasStreamUrl'], ['b.ay', 'ayRender']]) {
    await c.fake({ nasStreamUrl: call === 'nasStreamUrl' ? { held: { url: 'late' } } : { url: 'x' }, ayRender: { held: { error: 'late' } } }, async () => {
      await c.to(name);
      await get(([n, rem]) => { playerToggle(); pl.loc = rem ? { kind: 'rem', id: 'i', path: '/' } : { kind: 'dir', dir: panels[0].dir }; pl.queue = [n]; playTrack(0); }, [name, call === 'nasStreamUrl']);
      await c.heldBack();
      await get(() => playerStop());
      await c.letGo();
      assert.strictEqual(await get(() => pl.i), -1, 'it stays stopped');
    });
  }
});

test('About: closed while it looks for an update', async () => {
  await c.files({});
  await c.fake({ updateCheck: { held: { current: '1', latest: '2', newer: true, platform: 'win32', info: {} } } }, async () => {
    const d = await c.opens(() => get(() => { checkForUpdates(false); }));
    await c.heldBack();
    await d.close();
    await c.letGo();
    await get(() => new Promise((r) => setTimeout(r, 800)));
  });
});
