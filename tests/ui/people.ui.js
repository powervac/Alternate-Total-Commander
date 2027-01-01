'use strict';
// People: the recognition is off until it is allowed on the page AI, the download of its files, the window with the persons, names, the panel, Find Files.
// The faces are made up (helpers/facedata.js). The real recognition runs only where its files are: COMMANDER_AI_PACK=<folder with the files of the site>.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Commander, until, same } = require('./commander.js');
const { person, face } = require('../helpers/facedata');
const { FaceMap } = require('../../src/main/facemap');

const PACK = [['face_detection_yunet_2023mar.onnx', 232589], ['face_recognition_sface_2021dec.onnx', 38696353], ['ort-wasm-simd-threaded-1.31.1.wasm', 14848852]];
const ANNA = person(), NEAR = person([ANNA, 0.52]), BOB = person();

/** a server with the files: answer(name) -> Buffer, a file name or null */
async function site(answer) {
  const s = http.createServer((q, r) => { const a = answer(path.basename(q.url)); if (!a) { r.statusCode = 404; r.end(); } else if (Buffer.isBuffer(a)) r.end(a); else fs.createReadStream(a).pipe(r); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${s.address().port}/`, end: () => { s.closeAllConnections(); s.close(); } };
}

test('the page AI: off at first, a download that fails, switched off again', async () => {
  const s = await site((n) => (/yunet/.test(n) ? Buffer.alloc(PACK[0][1]) : null));
  const c = await Commander.start({ env: { COMMANDER_AI_URL: s.url } });
  try {
    await c.files({ 'a.txt': 'x' });
    assert.strictEqual(await c.call('facesOpen', {}), false);
    assert.match((await c.call('facesUpdate')).error, /not allowed/);
    const w = await c.opens(() => c.menu('Commands', 'People...'));
    await same(() => w.locator('.cfg-title').textContent(), 'AI');
    assert.ok(!(await w.locator('.ai-on').isChecked()));
    assert.ok(!(await w.locator('.ai-more').isVisible()));
    await w.locator('.ai-on').click();
    await same(() => w.locator('.ai-state').textContent(), 'The recognition needs 53.8 MB from altcom.cc, once.');
    assert.ok(!(await w.locator('.ai-open').isVisible()));
    await w.locator('.ai-get').click();
    await same(() => w.locator('.ai-state').textContent(), 'The downloaded file is damaged (checksum mismatch)');
    assert.deepStrictEqual(fs.readdirSync(path.join(c.home, 'profile', 'faces')), ['settings.json']);
    await w.locator('.ai-on').click();
    await until('off', async () => !(await c.call('facesState')).on);
    await c.closes(w, 'Escape');
    assert.deepStrictEqual(c.errors, []);
  } finally { await c.end(); s.end(); }
});

test('the window: names, one person, wrong faces, the panel and Find Files', async () => {
  let photos;
  const c = await Commander.start({ prepare: (home) => {
    // a map as an update leaves it behind; files of the right size in place of the real ones
    const dir = path.join(home, 'profile', 'faces'), m = new FaceMap(dir);
    photos = path.join(home, 'photos');
    fs.mkdirSync(photos);
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, size] of PACK) { const fd = fs.openSync(path.join(dir, n), 'w'); fs.ftruncateSync(fd, size); fs.closeSync(fd); }
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ on: true, folders: [photos] }));
    for (const [n, who, k] of [['anna', ANNA, 6], ['near', NEAR, 4], ['bob', BOB, 5]]) {
      for (let i = 0; i < k; i++) { const p = path.join(photos, `${n}${i}.jpg`); fs.writeFileSync(p, 'x'); m.add({ path: p, size: 1, mtime: Math.round(fs.statSync(p).mtimeMs), faces: [face(who)] }); }
    }
    m.regroup();
    m.dirty = true;
    return m.save();
  } });
  try {
    await c.files({ 'a.txt': 'x' });
    await until('the map', async () => (await c.call('facesState')).photos === 15);
    const w = await c.opens(() => c.menu('Commands', 'People...'));
    await w.locator('.pp[data-ready]').waitFor();
    const text = (s) => w.locator(s).textContent(), cards = () => w.locator('.pp-card').evaluateAll((l) => l.map((x) => x.children[1].textContent + ' ' + x.children[2].textContent));
    assert.deepStrictEqual(await cards(), ['No name yet 6', 'No name yet 5', 'No name yet 4']);
    assert.strictEqual(await text('.pp-state'), '3 people (0 with a name), 15 faces on 15 photos');
    assert.strictEqual(await w.locator('.pp-faces img').count(), 6);

    // a name with the keyboard, then the group that may be the same person
    await w.keyboard.press('F2');
    await w.keyboard.type('Anna');
    await w.keyboard.press('Enter');
    await same(cards, ['Anna 6', 'No name yet 5', 'No name yet 4']);
    await w.locator('.pp-like button').click();
    await same(cards, ['Anna 10', 'No name yet 5']);
    await w.keyboard.press('Control+z');
    await same(cards, ['Anna 6', 'No name yet 5', 'No name yet 4']);

    // a wrong face goes to somebody else
    await w.locator('.pp-faces img').first().click();
    await w.locator('.pp-move').click();
    await w.keyboard.type('Bob');
    await w.keyboard.press('Enter');
    await same(cards, ['Anna 5', 'Bob 1', 'No name yet 5', 'No name yet 4']);
    // two groups are marked and joined
    await w.locator('.pp-card').nth(1).click();
    await same(() => w.locator('.pp-name').inputValue(), 'Bob');
    await w.locator('.pp-card').nth(2).click({ modifiers: ['Control'] });
    await w.locator('.pp-merge').click();
    await same(cards, ['Anna 5', 'Bob 6', 'No name yet 4']);

    // the photos in the panel
    await w.locator('.pp-list').focus();
    await same(() => w.locator('.pp-name').inputValue(), 'Bob');
    await w.keyboard.press('Enter');
    await until('the list in the panel', async () => (await c.names(0)).filter((n) => /bob\d\.jpg$/.test(n)).length === 5);
    await c.closes(w, 'Escape');

    // Find Files: the photos of Anna with a name that fits, in the folders of the map
    await c.win.evaluate((d) => panels[0].load(d), c.left);
    const f = await c.opens('Alt+F7');
    await f.locator('.s-person').waitFor();
    assert.deepStrictEqual(await f.locator('.s-person option').allTextContents(), ['anybody', 'Anna (5)', 'Bob (6)']);
    await f.locator('.s-person').selectOption({ label: 'Bob (6)' });
    assert.strictEqual(await f.locator('.s-dir').inputValue(), photos);
    await f.locator('.s-mask').fill('bob*.jpg');
    await f.locator('.s-start').click();
    await same(async () => (await f.locator('.s-row .s-n').allTextContents()).sort(), ['bob0.jpg', 'bob1.jpg', 'bob2.jpg', 'bob3.jpg', 'bob4.jpg']);
    await f.locator('.s-person').selectOption('0');
    assert.strictEqual(await f.locator('.s-dir').inputValue(), c.left);
    await c.closes(f, 'Escape');

    // everything is deleted, the photos stay
    const a = await c.opens(() => c.menu('Configuration', 'AI...'));
    await same(() => a.locator('.ai-state').textContent(), 'In the map: 15 photos, 3 people, 2 with a name');
    await a.locator('.ai-del').click();
    await same(() => a.locator('.ai-del').textContent(), 'Really delete?');
    await a.locator('.ai-del').click();
    await until('the page is as at the beginning', async () => !(await a.locator('.ai-on').isChecked()) && !(await a.locator('.ai-more').isVisible()));
    assert.ok(!fs.existsSync(path.join(c.home, 'profile', 'faces')));
    assert.strictEqual(fs.readdirSync(photos).length, 15);
    await c.closes(a, 'Escape');
    assert.deepStrictEqual(c.errors, []);
  } finally { await c.end(); }
});

test('the recognition itself runs and remembers what it has seen', { skip: !process.env.COMMANDER_AI_PACK && 'COMMANDER_AI_PACK is not set' }, async () => {
  const s = await site((n) => path.join(process.env.COMMANDER_AI_PACK, n)), c = await Commander.start({ env: { COMMANDER_AI_URL: s.url } });
  try {
    const dir = c.dir({ 'broken.jpg': 'no picture' });
    fs.copyFileSync(path.join(__dirname, '..', '..', 'build', 'icon.png'), path.join(dir, 'icon.png'));
    await c.call('facesAllow', true);
    assert.deepStrictEqual(await c.call('facesDownload'), { ok: true });
    await c.call('facesFolders', [dir]);
    const r = await c.call('facesUpdate');
    assert.deepStrictEqual([r.error, r.looked, r.bad, r.photos, r.faces], [undefined, 2, 1, 2, 0]);
    assert.strictEqual((await c.call('facesUpdate')).looked, 0);
  } finally { await c.end(); s.end(); }
});

test('the program ends with its main window, whatever else is open', async () => {
  const c = await Commander.start({ prepare: (home) => {
    const dir = path.join(home, 'profile', 'faces');
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, size] of PACK) { const fd = fs.openSync(path.join(dir, n), 'w'); fs.ftruncateSync(fd, size); fs.closeSync(fd); }
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ on: true, folders: [] }));
  } });
  try {
    await c.files({ 'a.txt': 'x' });
    await (await c.opens(() => c.menu('Commands', 'People...'))).locator('.pp[data-ready]').waitFor();
    await c.opens(() => c.menu('Commands', 'Disk Usage Map...'));
    const p = c.app.process();
    await c.app.evaluate(({ BrowserWindow }) => {
      new BrowserWindow({ show: false }).loadURL('about:blank'); // (like the hidden page of the recognition)
      BrowserWindow.getAllWindows().find((w) => /index\.html$/.test(w.webContents.getURL())).close();
    }).catch(() => {});
    await until('the program has ended', () => p.exitCode !== null || p.signalCode !== null, 15000);
  } finally { await c.end(); }
});
