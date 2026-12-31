'use strict';
// The icons of the files: the same for a kind of file in a folder, inside an archive and on a server.
const test = require('node:test');
const assert = require('node:assert');
const { Commander, until } = require('./commander.js');
const { MockFtp } = require('../helpers/ftpserver.js');

let c, ftp;
const KINDS = ['film.mkv', 'film.avi', 'song.mp3', 'pic.jpg', 'pack.zip', 'pack.rar', 'text.txt', 'prog.exe', 'README'];
test.before(async () => { ftp = await new MockFtp().start(); for (const n of KINDS) ftp.put(n, 'x'); c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); await ftp.stop(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));

const PAGE = 'data:image/svg+xml';
/** { name: address of the picture } of what a panel shows, when every file has its icon */
async function icons(i, css) {
  let got;
  await until('the icons', async () => {
    got = await c.win.evaluate(([k, sel]) => Object.fromEntries(panels[k].view.map((it, n) => [it, panels[k].$list.children[n]]).filter(([it]) => !it.isDir && !it.up).map(([it, row]) => [it.name, row.querySelector(sel).src])), [i, css]);
    return Object.keys(got).length >= KINDS.length && Object.values(got).every((x) => !x.startsWith(PAGE));
  });
  return got;
}
const connect = () => c.win.evaluate(async (port) => {
  const r = await api.ftpConnect({ id: 'f', host: '127.0.0.1:' + port, user: 'test', pass: 'secret', security: 'auto' });
  if (r.error) throw new Error(r.error);
  await panels[1].loadRem({ id: 'f', name: 'f', type: 'ftp' }, '/');
}, ftp.port);

test('a server shows the same icons as a folder, also when nothing of the kind was seen before', async () => {
  await connect();
  const there = await icons(1, 'img.ic');
  await c.files(Object.fromEntries(KINDS.map((n) => [n, 'x'])), {});
  const here = await icons(0, 'img.ic');
  for (const n of KINDS.filter((x) => x !== 'prog.exe')) assert.strictEqual(there[n], here[n], n);
  if (process.platform === 'win32') {
    assert.notStrictEqual(there['film.mkv'], there['text.txt']);
    assert.strictEqual(there.README, await c.win.evaluate(() => api.icon('x.no-such-kind')), 'a page, not a disk');
    assert.notStrictEqual(there['pack.rar'], await c.win.evaluate(() => api.icon('x.no-such-kind')), 'an archive never looks like an unknown file');
  }
});

test('the grid too, with big icons where there is no picture', async () => {
  await connect();
  await c.win.evaluate(() => { panels[1].thumbs = true; panels[1].render(); });
  const got = await icons(1, 'img.th');
  assert.strictEqual(got['film.mkv'], await c.win.evaluate(() => api.icon('x.mkv', { big: true })));
  await c.win.evaluate(() => { panels[1].thumbs = false; panels[1].render(); });
});

test('names from a server that are no kind of file: the plain page of the system, nothing is opened', async () => {
  const asked = await c.win.evaluate(() => ['a.x\\y', 'b.' + 'z'.repeat(40), 'c.a b', 'd'].map((name) => iconOf({ rem: {}, dir: '' }, { name }, splitExt(name)[1])[0]));
  assert.deepStrictEqual(asked, ['e:', 'e:', 'e:', 'e:']);
});
