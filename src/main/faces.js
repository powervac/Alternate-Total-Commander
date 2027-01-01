'use strict';
// People (Commands menu) and the page AI of the Configuration, the side of the main process. The recognition of faces is off until the user allows it:
// then its files (PACK) are downloaded from altcom.cc, and the photos of the chosen folders are looked at when the user presses Update.
// Photos, faces and names never leave this computer; they are in <userData>/faces and are not part of the settings sync.
//   facemap-proc.js        the process with the map (who is who)
//   ../renderer/faces/     the hidden page that looks at the photos (only while the map is updated)
//   ../renderer/people.js  the window; ../renderer/ai.js the page of the Configuration
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { BrowserWindow, ipcMain, utilityProcess, screen, app } = require('electron');

const PACK = [ // the files on the site (COMMANDER_AI_URL: another address in tests); the licences: docs/README.md
  { id: 'detector', name: 'face_detection_yunet_2023mar.onnx', size: 232589, sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4' },
  { id: 'recognizer', name: 'face_recognition_sface_2021dec.onnx', size: 38696353, sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79' },
  { id: 'wasm', name: 'ort-wasm-simd-threaded-1.31.1.wasm', size: 14848852, sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
];
const URL_BASE = (process.env.COMMANDER_AI_URL || 'https://altcom.cc/ai/').replace(/\/*$/, '/');
const WORKERS = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
const MAX_PHOTO = 200 * 1024 * 1024, SLOW = 120000, KEEP = 10 * 60000;
const ASK = ['counts', 'list', 'one', 'names', 'photos', 'name', 'merge', 'move', 'undo'];

const home = () => path.join(app.getPath('userData'), 'faces');
const at = (f) => path.join(home(), f.name);
const size = PACK.reduce((n, f) => n + f.size, 0);
let conf = null, child = null, count = 0, leave = null, win = null, context = {};
let loading = null; // the download that runs: { abort }
let work = null;    // the update that runs
const waiting = new Map();

function settings() {
  if (!conf) { conf = { on: false, folders: [] }; try { const c = JSON.parse(fs.readFileSync(path.join(home(), 'settings.json'), 'utf8')); conf = { on: c.on === true, folders: (Array.isArray(c.folders) ? c.folders : []).filter((f) => typeof f === 'string') }; } catch { /* never used */ } }
  return conf;
}
function change(c) { conf = { ...settings(), ...c }; fs.mkdirSync(home(), { recursive: true }); fs.writeFileSync(path.join(home(), 'settings.json'), JSON.stringify(conf)); }
const ready = () => PACK.every((f) => { try { return fs.statSync(at(f)).size === f.size; } catch { return false; } });
const tell = (m) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('faces:progress', m); };

// ---------------------------------------------------------------- the process with the map
function ask(q) {
  if (!child) {
    const c = child = utilityProcess.fork(path.join(__dirname, 'facemap-proc.js'), [], { serviceName: 'People' });
    c.on('message', ({ n, ...m }) => { const ok = waiting.get(n); waiting.delete(n); if (ok) ok(m); });
    c.on('exit', () => { if (child !== c) return; child = null; for (const ok of waiting.values()) ok({ error: 'The process of the map ended.' }); waiting.clear(); });
    post({ cmd: 'load', dir: home() });
  }
  return post(q);
}
function post(q) { clearTimeout(leave); if (!win && !work) leave = setTimeout(end, KEEP); return new Promise((ok) => { waiting.set(++count, ok); child.postMessage({ ...q, n: count }); }); }
function end() { clearTimeout(leave); const c = child; if (!c) return Promise.resolve(); return new Promise((ok) => { c.once('exit', ok); c.kill(); }); }

// ---------------------------------------------------------------- the files of the recognition
async function download() {
  if (loading) return { error: 'The download is already running.' };
  const ctl = loading = new AbortController();
  let done = 0;
  try {
    await fsp.mkdir(home(), { recursive: true });
    for (const f of PACK) {
      if (await fsp.stat(at(f)).then((s) => s.size === f.size, () => false)) { done += f.size; continue; }
      const tmp = at(f) + '.part', hash = crypto.createHash('sha256');
      let timer = setTimeout(() => ctl.abort(), 20000), got = 0, fh;
      try {
        const r = await fetch(URL_BASE + f.name, { signal: ctl.signal, headers: { 'User-Agent': 'Commander' } });
        if (!r.ok) throw new Error(`Download failed: HTTP ${r.status}`);
        fh = await fsp.open(tmp, 'w');
        for await (const b of r.body) {
          clearTimeout(timer);
          timer = setTimeout(() => ctl.abort(), 20000); // no data for 20 seconds = the server is gone
          got += b.length;
          if (got > f.size) break;
          hash.update(b);
          await fh.write(b);
          tell({ stage: 'download', done: done + got, total: size });
        }
        await fh.close();
        fh = null;
        if (got !== f.size || hash.digest('hex') !== f.sha256) throw new Error('The downloaded file is damaged (checksum mismatch)');
        await fsp.rename(tmp, at(f));
        done += f.size;
      } finally { clearTimeout(timer); if (fh) await fh.close().catch(() => {}); await fsp.rm(tmp, { force: true }).catch(() => {}); }
    }
    return { ok: true };
  } catch (e) {
    return ctl.byUser ? { cancelled: true } : { error: e.name === 'AbortError' ? 'The server did not answer.' : e.cause && e.cause.code ? `The server cannot be reached (${e.cause.code}).` : e.message };
  } finally { loading = null; tell({ stage: 'end' }); }
}

// ---------------------------------------------------------------- the update: the photos that are new or changed, one after the other through the hidden page
async function update() {
  const s = settings();
  if (work) return { error: 'The update is already running.' };
  if (!s.on || !ready()) return { error: 'The recognition of faces is not allowed.' };
  if (!s.folders.length) return { error: 'Add a folder with photos first.' };
  const w = work = { stop: false, next: 0, done: 0, faces: 0, bad: 0, began: 0, todo: [], busy: new Map(), crashes: 0, page: null };
  const show = () => tell({ stage: 'photos', done: w.done, total: w.todo.length, faces: w.faces, left: w.done > 20 ? Math.round(((Date.now() - w.began) / w.done) * (w.todo.length - w.done) / 1000) : null });
  try {
    tell({ stage: 'look' });
    const l = await ask({ cmd: 'look', folders: s.folders });
    if (l.error) return { error: l.error };
    if (w.stop) return { stopped: true };
    w.todo = l.todo;
    w.show = show;
    if (w.todo.length) {
      w.pack = {};
      for (const f of PACK) {
        const b = await fsp.readFile(at(f));
        if (crypto.createHash('sha256').update(b).digest('hex') !== f.sha256) { await fsp.rm(at(f), { force: true }); return { error: 'A file of the recognition is damaged: download it again (Configuration > AI).' }; }
        w.pack[f.id] = b;
      }
      w.began = Date.now();
      show();
      await new Promise((ok, no) => { w.ok = ok; w.no = no; openPage(w); w.timer = setInterval(() => slow(w), 5000); });
    }
    tell({ stage: 'group' });
    const r = await ask({ cmd: 'group' });
    if (r.error) return { error: r.error };
    return { ...r, looked: w.done, bad: w.bad, stopped: w.stop, unread: (l.unread || []).filter((d) => s.folders.includes(d)) };
  } catch (e) {
    await ask({ cmd: 'group' }).catch(() => {}); // what was found until now stays
    return { error: e.message };
  } finally {
    clearInterval(w.timer);
    closePage(w);
    work = null;
    tell({ stage: 'end' });
  }
}
function openPage(w) {
  const p = w.page = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, title: 'Faces', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false } });
  p.webContents.on('console-message', (_e, l, m, line, src) => { if (l > 1) console.log('[faces]', m, src + ':' + line); });
  p.webContents.on('render-process-gone', () => { if (w.page === p) again(w); });
  p.loadFile(path.join(__dirname, '..', 'renderer', 'faces', 'engine.html'));
}
function closePage(w) { const p = w.page; w.page = null; if (p && !p.isDestroyed()) p.destroy(); }
/** the page fell over or hangs: the photos it worked on are left out, the others go on in a new page */
function again(w) {
  for (const j of w.busy.values()) finish(w, j, null);
  w.busy.clear();
  closePage(w);
  if (++w.crashes > 20) { w.no(new Error('The recognition stopped again and again.')); return; }
  if (!over(w)) openPage(w);
}
const slow = (w) => { if ([...w.busy.values()].some((j) => j.given && Date.now() - j.given > SLOW)) again(w); };
function over(w) { if (w.busy.size || (!w.stop && w.next < w.todo.length)) return false; w.ok(); return true; }
function finish(w, j, faces) {
  w.done++;
  if (faces) w.faces += faces.length; else w.bad++;
  ask({ cmd: 'add', photo: { ...j.photo, faces: faces || [] } });
  if (w.done % 500 === 0) ask({ cmd: 'save' });
  if (Date.now() - (w.shown || 0) > 300) { w.shown = Date.now(); w.show(); }
}
/** the workers of the hidden page: what they found -> the next photo */
ipcMain.handle('faces:job', async (e, m) => {
  const w = work;
  if (!w || !w.page || e.sender !== w.page.webContents) return null;
  if (m.start) return { pack: w.pack, workers: Math.min(WORKERS, w.todo.length) };
  if (m.failed) { w.no(new Error(m.failed)); return null; }
  if (m.done) { const j = w.busy.get(m.done.id); w.busy.delete(m.done.id); if (j) finish(w, j, m.done.error ? null : m.done.faces); }
  while (!w.stop && w.next < w.todo.length) {
    const j = { id: w.next, photo: w.todo[w.next++] }, page = w.page;
    w.busy.set(j.id, j);
    try {
      if (j.photo.size > MAX_PHOTO) throw new Error('too big');
      const b = await fsp.readFile(j.photo.path), heic = require('./heic');
      const job = heic.isHeic(j.photo.path) ? await heic.decode(b).then((r) => ({ raw: r.data, width: r.width, height: r.height })) : { bytes: b };
      if (w.page !== page) return null; // (a new page has taken over meanwhile)
      j.given = Date.now();
      return { id: j.id, ...job };
    } catch { if (w.busy.delete(j.id)) finish(w, j, null); }
  }
  over(w);
  return null;
});

// ---------------------------------------------------------------- the window
const boundsFile = () => path.join(app.getPath('userData'), 'people-window.json');
function open(ctx) {
  context = ctx || {};
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  clearTimeout(leave);
  let b = { width: 1180, height: 780 };
  try { b = { ...b, ...JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) }; } catch { /* the first time */ }
  const { max, ...place } = b;
  if (place.x !== undefined && !screen.getAllDisplays().some(({ workArea: a }) => place.x < a.x + a.width - 60 && place.x + place.width > a.x + 60 && place.y >= a.y - 10 && place.y < a.y + a.height - 60)) { delete place.x; delete place.y; }
  const w = win = new BrowserWindow({
    ...place, minWidth: 860, minHeight: 500, backgroundColor: '#f0f0f0', title: 'People', icon: path.join(__dirname, '..', '..', 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  w.setMenu(null);
  if (max) w.maximize();
  w.loadFile(path.join(__dirname, '..', 'renderer', 'people.html'));
  w.webContents.on('console-message', (_e, _l, m, l, src) => console.log('[people]', m, src + ':' + l));
  w.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...w.getNormalBounds(), max: w.isMaximized() })); } catch { /* not important */ } });
  w.on('closed', () => { win = null; if (child && !work) leave = setTimeout(end, KEEP); }); // (an update goes on without the window)
}

const state = async () => {
  const s = settings(), has = fs.existsSync(path.join(home(), 'map.bin'));
  return { on: s.on, ready: ready(), size, folders: s.folders, busy: !!work, loading: !!loading, has, ...(s.on && has ? await ask({ cmd: 'counts' }) : {}) };
};
function stop() { if (work) { work.stop = true; ask({ cmd: 'halt' }); } }
/** waits until the update has ended */
async function stopped() { stop(); while (work) await new Promise((ok) => setTimeout(ok, 50)); }

ipcMain.handle('faces:state', state);
ipcMain.handle('faces:allow', async (_e, on) => { change({ on: on === true }); if (!on) { if (loading) { loading.byUser = true; loading.abort(); } await stopped(); await end(); if (win && !win.isDestroyed()) win.close(); } return state(); });
ipcMain.handle('faces:download', download);
ipcMain.handle('faces:cancel', () => { if (loading) { loading.byUser = true; loading.abort(); } return true; });
ipcMain.handle('faces:folders', (_e, l) => { change({ folders: [...new Set((Array.isArray(l) ? l : []).filter((f) => typeof f === 'string' && path.isAbsolute(f)).map((f) => path.resolve(f)))] }); return state(); });
ipcMain.handle('faces:update', update);
ipcMain.handle('faces:stop', () => { stop(); return true; });
/** the map, the names and the downloaded files */
ipcMain.handle('faces:forget', async () => {
  if (loading) { loading.byUser = true; loading.abort(); }
  await stopped();
  await end();
  if (win && !win.isDestroyed()) win.close();
  try { await fsp.rm(home(), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { return { error: e.message }; }
  conf = null;
  return state();
});
ipcMain.handle('faces:open', (_e, ctx) => { if (!settings().on) return false; open(ctx); return true; });
ipcMain.handle('faces:context', () => context);
ipcMain.handle('faces:ask', (_e, q) => (settings().on && q && ASK.includes(q.cmd) ? ask(q) : { none: true }));
/** the program ends: the update stops, what it has found until now is saved (main.js waits for it, 10 s at most) */
async function shutdown() {
  if (win && !win.isDestroyed()) win.close();
  if (work) { work.stop = true; closePage(work); }
  if (child) await Promise.race([ask({ cmd: 'save' }), new Promise((ok) => setTimeout(ok, 10000))]);
  await end();
}

/** Find Files with a person: the photos of this person that lie in the folders of the search */
async function photosFor({ person, roots, depth }) {
  if (!settings().on) return [];
  const { inside } = require('./facemap'), r = await ask({ cmd: 'photos', key: 'p' + person });
  const deep = (f, root) => path.relative(root, path.dirname(f)).split(path.sep).filter(Boolean).length;
  return (r.list || []).filter((f) => roots.some((d) => { const root = path.resolve(d); return inside(f, root) && (depth < 0 || deep(f, root) <= depth); }));
}
module.exports = { photosFor, shutdown, PACK };
