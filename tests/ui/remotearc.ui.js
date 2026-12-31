'use strict';
// A big archive on a server opens at once: only the list of its files is fetched, then what is viewed or copied.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');
const { MockFtp } = require('../helpers/ftpserver.js');
const seven = require('../../src/main/sevenzip.js');

const MB = 1024 * 1024;
let c, ftp, sent = 0;
test.before(async () => {
  ftp = await new MockFtp().start();
  c = await Commander.start();
  const d = c.dir({ 'big.bin': '', 'film.bin': '', 'note.txt': 'the note' });
  for (const n of ['big.bin', 'film.bin']) fs.writeFileSync(path.join(d, n), crypto.randomBytes(12 * MB));
  for (const n of ['a.zip', 'a.7z', 'a.tar']) { await seven.run(['a', '-mx=1', '-ms=off', path.join(d, n), 'big.bin', 'film.bin', 'note.txt'].filter((x) => !(n === 'a.tar' && /^-m/.test(x)) && !(n === 'a.zip' && x === '-ms=off')), d); ftp.put(n, fs.readFileSync(path.join(d, n))); }
  c.src = d;
});
test.after(async () => { if (c) await c.end(); await ftp.stop(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const idle = () => until('no job', () => c.win.evaluate(() => !jobq.jobs.length && !modalCount));
/** how much of the archive is on this computer */
const here = () => c.app.evaluate(() => global.arcFetched());

test('zip, 7z and tar on a server: the list, one file viewed, one copied; never the whole archive', async () => {
  await c.files({}, {});
  await c.win.evaluate(async (port) => { const r = await api.ftpConnect({ id: 'f', host: '127.0.0.1:' + port, user: 'test', pass: 'secret', security: 'auto' }); if (r.error) throw new Error(r.error); }, ftp.port);
  for (const n of ['a.zip', 'a.7z', 'a.tar']) {
    await c.win.evaluate(async (x) => { const p = panels[0]; await p.loadRem({ id: 'f', name: 'f', type: 'ftp' }, '/'); p.focus(); p.setCursor(p.view.findIndex((i) => i.name === x)); p.enter(); }, n);
    await until('the inside of ' + n, () => c.win.evaluate(() => !!panels[0].arc)); await idle();
    assert.deepStrictEqual((await c.names(0)).filter((x) => !/^\[?\.\./.test(x)).sort(), ['big.bin', 'film.bin', 'note.txt']);
    assert.ok((await here()) < MB, `${n}: ${await here()} for the list`);
    const t = await c.win.evaluate(() => api.zipTemp({ archive: panels[0].arc.file, inner: '', name: 'note.txt' }));
    assert.strictEqual(fs.readFileSync(t.file, 'utf8'), 'the note');
    assert.ok((await here()) < 2 * MB, `${n}: ${await here()} for the note`);
    const big = await c.win.evaluate(() => api.zipTemp({ archive: panels[0].arc.file, inner: '', name: 'film.bin' })); // with the progress window
    assert.ok(fs.readFileSync(big.file).equals(fs.readFileSync(path.join(c.src, 'film.bin')))); await idle();
    assert.ok((await here()) < 14 * MB, `${n}: ${await here()} for the film`);
    const r = await c.win.evaluate((d) => api.zipExtract({ id: 77, archive: panels[0].arc.file, inner: '', names: ['note.txt'], destDir: d, rename: null, overwrite: 'all' }), c.right);
    assert.deepStrictEqual([r.errors, r.cancelled], [[], false]);
    assert.strictEqual(fs.readFileSync(path.join(c.right, 'note.txt'), 'utf8'), 'the note');
  }
});
