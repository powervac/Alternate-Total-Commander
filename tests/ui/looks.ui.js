'use strict';
// Every window that a menu opens, in every language: no text sticks out of its button, is cut off or lies on something else (looks.js).
const test = require('node:test');
const assert = require('node:assert');
const { Commander, until } = require('./commander.js');
const looks = require('./looks.js');

const NOTES = 'Files on servers and in archives have the icons of their types; WebDAV: the address of the server is enough, the program finds the folder';
/** windows that no menu opens: [name, what opens it] */
const MORE = [
  ['About with an update', (notes) => { openAbout({ result: { newer: true, current: '0.1.963', latest: '9.9.9', info: { version: '9.9.9', notes }, platform: 'win32' } }); }],
  ['Copy', () => { copyMove('copy'); }], ['Move', () => { copyMove('move'); }], ['New folder', () => { makeDir(); }], ['Delete', () => { deleteSel(false); }], ['Delete for good', () => { deleteSel(true); }],
];
/** the menu items that open a window: the ones with "..." and these */
const WINDOWS = /\.\.\.$|^(Test Archive|Rename|Help)/, NONE = /^Calculate/;

const ZIP = Buffer.from('504b0506' + '00'.repeat(18), 'hex'); // an archive without files
const LEFT = { 'a.txt': 'one', 'b.txt': 'two', 's.001': 'x', 'm.md5': 'd41d8cd98f00b204e9800998ecf8427e *a.txt', 'z.zip': ZIP, 'p.jpg': 'x', 'g.nes': 'x', d: {} }, RIGHT = { 'a.txt': 'other' };
/** the file that a menu item needs under the cursor (a.txt is there otherwise) */
const FILE = { 'Run in Emulator...': 'g.nes', 'Unpack Specific Files...': 'z.zip', 'Test Archive(s)': 'z.zip', 'Convert HEIC / JPG...': 'p.jpg', 'Combine Files...': 's.001', 'Verify Checksums...': 'm.md5' };
/** windows with one button and nothing to fill in: a result, or (the last one) a server would have to be open. Any other one here = the test does not see the real window */
const ONLY_TOLD = ['Test Archive(s)', 'Properties...', 'Verify Checksums...', 'Server File Database...'];

/** the window that stays (some items show "please wait" first) */
async function settled(c) {
  let last = null, since = Date.now();
  await until('a window that stays', async () => {
    const w = c.app.windows().filter((x) => x !== c.win && !x.isClosed()).pop();
    if (w !== last) { last = w; since = Date.now(); }
    return w && Date.now() - since > 200 && await w.evaluate(() => !!document.querySelector('.dlg') && document.fonts.status === 'loaded').catch(() => false);
  });
  return last;
}

async function lookAt(langs) {
  const c = await Commander.start(), bad = [], told = new Set();
  let seen = 0;
  try {
    for (const lang of langs) {
      if (lang !== 'en') { await c.win.evaluate((l) => { store.set('lang', l); location.reload(); }, lang); await until('the language ' + lang, () => c.win.evaluate((l) => window.__commander && LANG === l && document.querySelectorAll('.panel .row').length > 1, lang)); }
      await c.files(LEFT, RIGHT);
      const items = await c.win.evaluate(() => MENUS.flatMap(([, l], m) => l.map((x, i) => [m, i, typeof x.l === 'function' ? x.l() : x.l, !!x.f && !x.dis]).filter((x) => x[2] && x[3])));
      const jobs = [...items.filter((x) => WINDOWS.test(x[2]) && !NONE.test(x[2])).map(([m, i, l]) => [l, () => c.win.evaluate(([a, b]) => { MENUS[a][1][b].f(); }, [m, i])]), ...MORE.map(([l, f]) => [l, () => c.win.evaluate(f, NOTES)])];
      for (const [label, open] of jobs) {
        await c.win.evaluate(([name, two]) => { const p = panels[0]; p.focus(); p.sel.clear(); p.setCursor(p.view.findIndex((x) => x.name === name)); if (two) { p.sel.add('a.txt'); p.sel.add('b.txt'); } }, [FILE[label] || 'a.txt', /^Compare/.test(label)]);
        const next = c.app.waitForEvent('window', { timeout: 1500 }).catch(() => null);
        await open();
        if (await next) {
          const w = await settled(c);
          assert.ok(w, `${lang}, ${label}: the window is gone`);
          const look = async (page) => { seen++; for (const x of await w.evaluate(looks)) bad.push(`${lang}, ${label}${page}: ${x}`); };
          await look('');
          if (await w.evaluate(() => !document.querySelector('.dlg input, .dlg select, .dlg textarea') && document.querySelectorAll('.dlg button').length === 1)) told.add(label);
          if (/^(Configuration|Search)/.test(label)) {
            const pages = w.locator('.cfg-it, .s-tabs button');
            for (let i = 0; i < await pages.count(); i++) { await pages.nth(i).click(); await w.waitForTimeout(60); await look(', page ' + (i + 1)); }
          }
        }
        for (const x of c.app.windows()) if (x !== c.win) await x.close().catch(() => {});
        await until('no window', () => c.win.evaluate(() => modalCount === 0), 600).catch(() => c.files(LEFT, RIGHT));
      }
    }
  } finally { await c.end(); }
  return { bad, seen, told: [...told] };
}

test('every window in every language: the texts fit', async () => {
  const got = await Promise.all([['en', 'ru', 'uk'], ['be', 'pl', 'pt'], ['es', 'de', 'it']].map(lookAt));
  assert.deepStrictEqual(got.flatMap((x) => x.bad), []);
  for (const x of got) { assert.ok(x.seen > 180, `only ${x.seen} windows and pages were seen`); assert.deepStrictEqual(x.told, ONLY_TOLD); }
});

test('the look itself: it finds what it is there for', async () => {
  const c = await Commander.start();
  try {
    const w = await c.opens(() => c.win.evaluate(MORE[0][1], NOTES));
    const found = (css) => w.evaluate((x) => { const e = document.createElement('style'); e.className = 'bad'; e.textContent = x; document.querySelectorAll('style.bad').forEach((o) => o.remove()); document.head.append(e); }, css).then(() => w.evaluate(looks));
    assert.deepStrictEqual(await found(''), []);
    assert.match((await found('.dlg.about { width: 520px } .dlg-btns { flex-wrap: nowrap } .dlg-btns button { white-space: normal; padding: 1px 6px }')).join(), /sticks out of button.ab-(update|check|skip)/, 'as in 0.1.964');
    assert.match((await found('.dlg-btns { flex-wrap: nowrap } .dlg-btns button { flex: none; width: 200px }')).join(), /outside of the window/);
    assert.match((await found('.ab-name { width: 60px; overflow: hidden; white-space: nowrap }')).join(), /cut off: div.ab-name/);
    assert.match((await found('.dlg-btns button { margin-right: -40px }')).join(), /lies on/);
  } finally { await c.end(); }
});

test('About in every language: nothing stays English', async () => {
  const c = await Commander.start();
  try {
    for (const lang of ['ru', 'uk', 'be', 'pl', 'pt', 'es', 'de', 'it']) {
      await c.win.evaluate((l) => { store.set('lang', l); location.reload(); }, lang); await until(lang, () => c.win.evaluate((l) => window.__commander && LANG === l && document.querySelectorAll('.panel .row').length > 1, lang));
      const w = await c.opens(() => c.win.evaluate(MORE[0][1], 'xyz'));
      await until('the texts in ' + lang, async () => { const t = await w.locator('.dlg').innerText(); return !/version is|What is new|Your version|two-panel|Source code|interface font|for updates|Download|Skip|Help|Close|Developer/.test(t); });
      await w.close(); await until('closed', () => c.win.evaluate(() => modalCount === 0));
    }
  } finally { await c.end(); }
});
