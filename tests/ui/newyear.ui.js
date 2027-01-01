'use strict';
// The garland and the firework of the New Year (src/renderer/newyear.js): when they are there, that they take nothing from the panels, the setting.
const test = require('node:test');
const assert = require('node:assert');
const { Commander, until, same } = require('./commander.js');

const on = async (today, fn) => { const c = await Commander.start({ env: { COMMANDER_TODAY: today } }); try { await fn(c, (f, x) => c.win.evaluate(f, x)); assert.deepStrictEqual(c.errors, []); } finally { await c.end(); } };
const garland = () => !!document.getElementById('garland'), firework = () => !!document.getElementById('firework');

test('New Year: garland, firework, the panels work under them, the setting', () => on('2027-01-01T12:00', async (c, get) => {
  assert.strictEqual(await get(garland), true);
  await until('the firework of the start', () => get(firework));
  await c.files({ 'a.txt': 'one', 'b.txt': 'two' });
  await c.win.locator('#garland').click(); // the firework is there, the keyboard stays in the panel
  assert.strictEqual(await get(firework), true);
  await c.win.locator('#p0 .list .row', { hasText: 'b' }).last().click(); // the mouse goes through the firework
  assert.strictEqual(await get(() => window.__commander.panels[0].cur().name), 'b.txt');
  const w = await c.opens('F5'); await c.closes(w, 'Escape');
  const set = async (yes) => { await get(() => openConfig('display')); const d = await until('the configuration', async () => c.app.windows().find((x) => x !== c.win && !x.isClosed())); await d.locator('.cf-newYear').setChecked(yes); await d.locator('.cfg-ok').click().catch(() => {}); await until('the window is closed', () => c.app.windows().length === 1); };
  await set(false); await same(() => get(() => [!!document.getElementById('garland'), !!document.getElementById('firework')]), [false, false], 'all is gone');
  await set(true); await same(() => get(garland), true, 'the garland is back');
  assert.deepStrictEqual(await get(() => [[11, 19], [11, 20], [11, 31], [0, 1], [0, 10], [0, 11], [6, 1]].map(([m, d]) => nySeason(new Date(2027, m, d)))), [false, false, false, true, false, false, false]);
}));

test('New Year: midnight, and the firework ends by itself', () => on('2026-12-31T23:59:50', async (c, get) => {
  assert.deepStrictEqual([await get(garland), await get(firework)], [false, false], 'December 31 is an ordinary day');
  await until('the New Year', () => get(() => nyNow().getFullYear() === 2027 && !!document.getElementById('garland') && !!document.getElementById('firework')), 20000);
  await get(() => { nyShow.end = 0; }); await until('the sky is empty', () => get(() => !nyShow && !document.getElementById('firework')));
}));

test('New Year: nothing moves for a user who wants no motion; the end of January 1', () => on('2027-01-01T23:59:45', async (c, get) => {
  await c.win.emulateMedia({ reducedMotion: 'reduce' });
  await get(() => { nyStop(); nyFirework(1000); });
  assert.deepStrictEqual(await get(() => [!!document.getElementById('firework'), getComputedStyle(document.querySelector('#garland .ny-light')).animationName]), [false, 'none']);
  await until('the garland is taken off', () => get(() => !document.getElementById('garland')), 20000);
}));

test('New Year: only January 1, in every year', () => on('2026-12-25T12:00', async (c, get) => {
  assert.deepStrictEqual([await get(garland), await get(firework)], [false, false]);
  const days = await get(() => { const out = []; for (let d = new Date(2026, 0, 1, 12); d.getFullYear() < 2028; d.setDate(d.getDate() + 1)) if (nySeason(d)) out.push([d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-')); return out; });
  assert.deepStrictEqual(days, ['2026-1-1', '2027-1-1']);
}));

test('New Year: an ordinary day', async () => { const c = await Commander.start(); try { assert.deepStrictEqual(await c.win.evaluate(() => [!!document.getElementById('garland'), !!document.getElementById('firework')]), [false, false]); } finally { await c.end(); } });
