'use strict';
// The answers come late: another file, another folder or nothing at all is wanted by then. And answers and settings with something missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until, same } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(async () => { assert.strictEqual(await get(() => modalCount), 0, 'no dialog is left open'); assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); });
const get = (f, x) => c.win.evaluate(f, x);
const nothingSaved = (fn) => get(async (code) => { const was = store.get; store.get = (_k, d) => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))); const raw = Storage.prototype.getItem; Storage.prototype.getItem = () => null; try { return await new Function('return (' + code + ')()')(); } finally { store.get = was; Storage.prototype.getItem = raw; } }, fn.toString());

test('the viewer: the next file is wanted before the first one is there', async () => {
  await c.files({ 'z.txt': 'the last', 'a.docx': 'x' }); const last = { name: 'z.txt' }, z = path.join(c.left, 'z.txt'); const srv = (n) => ({ name: n, srv: { conn: { id: 'x' }, path: '/' + n } }), arc = (n) => ({ name: n, entry: n, arc: { file: 'z', inner: '' } });
  const late = async (item, more = {}) => {
    await get(([it, m, l]) => { let at = 0; const its = [it, l]; openViewer({ view: its, cur: () => its[at], setCursor: (i) => { at = i; }, focus() {}, ...m }); }, [item, { dir: c.left, ...more }, last]);
    await c.heldBack(); await c.keys('Escape'); await until('closed', async () => (await c.win.locator('.viewer').count()) === 0); await c.letGo();
  };
  const run = async (name, item, more) => c.fake({ [name]: { held: { file: z, url: 'x', data: null, error: 'late' } } }, () => late(item, more));
  for (const n of ['a.mp4', 'a.txt', 'a.docx', 'a.png']) { await run('nasTemp', srv(n), { list: {} }); await run('zipTemp', arc(n), { list: {} }); await run('zipTemp', { name: n }, { arc: { file: 'z', inner: '' } }); await run('viewRead', { name: n }); }
  await run('nasStreamUrl', { name: 'a.mp4' }, { rem: { id: 'r', path: '/' } }); await run('nasTemp', { name: 'a.txt' }, { rem: { id: 'r', path: '/' } }); await run('docRender', { name: 'a.docx' });
});

test('the quick view: another file is under the cursor by then', async () => {
  await c.files({ 'a.txt': 'aaa', 'b.png': 'x', d: {} }); await c.call('zipPack', { id: 'q', sources: [path.join(c.left, 'a.txt')], archive: path.join(c.left, 'z.zip') }); await c.keys('Control+q'); await until('the quick view', () => get(() => qvIdx !== null));
  for (const [name, call, held] of [['[d]', 'list', { items: [] }], ['a.txt', 'viewRead', { error: 'late' }]]) { await c.to(name); await get(() => new Promise((r) => setTimeout(r, 300))); await c.fake({ [call]: [{ held }, { error: 'x' }] }, async () => { await get(() => { qvUpdate(); }); await c.heldBack(); await get(() => { qvToken++; }); await c.letGo(); }); }
  await get(async () => { const job = qvUpdate(); qvToken++; await job; });
  // a picture that comes when the view is switched off
  await get(async () => { const p = panels[0], back = [p.view, p.cursor]; p.view = [{ name: 'b.png', size: 1, mtime: 1 }]; p.cursor = 0; const make = URL.createObjectURL; URL.createObjectURL = (b) => { const u = make(b); qvToken++; return u; }; try { await qvUpdate(); } finally { URL.createObjectURL = make; } await qvUpdate(); await qvUpdate(); qvOff(); [p.view, p.cursor] = back; });
  await c.archive('z.zip'); await c.keys('Control+q'); await until('the quick view', () => get(() => qvIdx !== null)); await get(() => new Promise((r) => setTimeout(r, 300)));
  await c.fake({ zipTemp: { held: { error: 'late' } } }, async () => { await get(() => { const p = panels[0]; p.setCursor(p.view.findIndex((x) => x.name === 'a.txt')); qvUpdate(); }); await c.heldBack(); await get(() => { qvToken++; }); await c.letGo(); }); await c.keys('Control+q'); await get((d) => panels[0].load(d), c.left);
});

test('connections: the window is closed, the session is gone, nothing is known about it', async () => {
  await c.files({});
  await c.fake({ nasList: { error: 'gone' }, nasConnect: { held: { ok: true, home: '' } }, nasDisconnect: null }, async () => {
    await get(() => { liveConns.set('l', { id: 'l' }); openLive(panels[0], { id: 'l', name: 'l', type: 'nas' }); }); await c.told(/gone/);
    assert.strictEqual(await get(() => liveConns.has('l')), false);
  });
  await c.fake({ nasList: { items: [] }, sshShell: { ok: true }, sshWrite: null, nasDisconnect: null }, async () => {
    await get(async () => { await openLive(panels[0], { id: 'l', name: 'l', type: 'sftp', openAs: 'console' }); }); assert.ok(await get(() => panels[0].consoleOn));
    assert.strictEqual(await get(async () => { const t = termMap.get('l'); t.cwd = ''; t.startPath = ''; await sshRefreshFiles(t); return sshCwd(panels[0]); }), '/');
    // files are dropped onto the console, without a server nothing is dragged
    fs.writeFileSync(path.join(c.left, 'x'), 'x'); await get(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'pick'; document.body.appendChild(i); }); await c.win.locator('#pick').setInputFiles(path.join(c.left, 'x'));
    const asked = await get(() => { const was = doUpload, got = [], i = document.querySelector('#pick'); window.doUpload = (_p, l) => got.push(l); const d = new Event('drop'); d.dataTransfer = { files: [...i.files] }; try { panels[0].$term.dispatchEvent(d); } finally { window.doUpload = was; i.remove(); } return got; }); assert.deepStrictEqual(asked, [[{ name: 'x', abs: path.join(c.left, 'x') }]]);
    await get(() => { const p = panels[0], r = p.rem; p.rem = null; sshDragStart(p, { button: 0 }); p.rem = r; const t = termMap.get('l'); t.files = new Map([['a', {}]]); const b = t.term.buffer; Object.defineProperty(t.term, 'buffer', { configurable: true, value: { active: { viewportY: 0, getLine: () => null } } }); const s = t.host.querySelector('.xterm-screen').getBoundingClientRect(); sshNameAt(t, { clientX: s.left + 2, clientY: s.top + 2 }); Object.defineProperty(t.term, 'buffer', { configurable: true, value: b }); });
    await get(async () => { const p = panels[0]; const job = sshShowConsole(p); const r = p.rem; p.rem = null; await job; p.rem = r; }); const said = () => get(() => [0, 1, 2, 3, 4, 5].map((i) => termMap.get('l').term.buffer.active.getLine(i).translateToString()).join('')); await until('the hint of a silent server', async () => /has not sent anything/.test(await said()));
    await get(async () => { panels[0].lastLocal = null; await nasDisconnect(panels[0]); await nasDisconnect(panels[0]); }); assert.strictEqual(await get(() => panels[0].dir), await get(() => api.home));
  });
  // the window is closed while it connects
  for (const held of [{ ok: true }, { error: 'x' }]) { const asked = await c.fake({ nasConnect: { held }, nasDisconnect: null }, async () => { const d = await c.opens(() => c.menu('Net', 'Synology NAS...')); await d.locator('.n-url').fill('h'); await d.locator('.n-user').fill('u'); await d.locator('.n-pass').fill('p'); await d.keyboard.press('Enter'); await c.heldBack(); await c.closes(d, 'Escape'); await c.letGo(); }); assert.strictEqual(asked.filter((x) => x[0] === 'nasDisconnect').length, held.ok ? 1 : 0); }
  await c.fake({ sshConnect: { ok: true }, nasList: { items: [] }, nasDisconnect: null, sshShell: { ok: true } }, async () => {
    for (const as of ['files', 'console']) { const d = await c.opens(() => c.menu('Net', 'SSH server...')); await d.locator('.n-url').fill('h'); await d.locator('.n-user').fill('u'); await d.locator('.n-pass').fill('p'); await d.locator('.n-openas').selectOption(as); await c.closes(d, 'Enter'); await until('the server', () => get(() => panels[0].rem && panels[0].rem.path === '/')); await get(() => nasDisconnect(panels[0])); }
  });
});

test('nothing is saved yet, the main process knows nothing: the windows open all the same', async () => {
  await c.files({ 'a.txt': 'a' }); await c.fake({ nasCrypt: {}, cloudDefaults: null, cloudConnect: { ok: true }, sshConnect: { ok: true }, stat: { exists: false }, keysWrite: { error: 'x' } }, async () => {
    const r = await nothingSaved(async () => { const out = {}; out.sync = syncExport('x', 1); out.snap = (await syncSnapshot()).format; out.pass = await syncPassGet(); syncWrite = undefined; return out; }).catch((e) => e.message); void r;
  });
  assert.deepStrictEqual(await nothingSaved(() => [indexCfg().on, editorCfg().mode, hotlistKey(), favKey()]), [false, 'builtin', 'hotlist', 'favbar']);
});
