'use strict';
// Plugins: parts of the program that are not in the package and are downloaded from the site when they are needed (the emulators).
// A plugin is a zip with plugin.json in its root; it is unpacked to <userData>/plugins/<id>/. The catalog of the site is
// https://altcom.cc/plugins/catalog.json (made by tools/plugins.js, COMMANDER_PLUGINS_URL overrides the address in tests); every zip is
// checked against the SHA-256 of the catalog. plugin-index.json (same tool) is the short list that is built into the program, so that it
// knows which plugin opens which file before anything is downloaded. Plugins never run in the main process or in the main window:
// emulator.js shows their page in a sandboxed window without access to the network. The exception are native plugins ("native" in plugin.json:
// a program of its own per system, started by pluginrun.js): they are installed only from the catalog. Format: plugins/README.md.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const yauzl = require('yauzl');

const FORMAT = 3; // of plugin.json; a plugin with a higher number needs a newer program and is not shown. 2 = native plugins, 3 = files told apart by their length (sizes)
const DEFAULT_URL = 'https://altcom.cc/plugins/catalog.json';
const ID_RE = /^[a-z][a-z0-9-]{1,30}$/;
const RESERVED = new Set(['app']); // emu://app/ was the built-in ZX Spectrum emulator until 0.1.952
const MAX_ZIP = 300e6;
const MAX_UNPACKED = 1e9;

const verNum = (v) => String(v || '0').split('.').map((x) => parseInt(x, 10) || 0);
function isNewer(a, b) {
  const x = verNum(a), y = verNum(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
const validId = (id) => typeof id === 'string' && ID_RE.test(id) && !RESERVED.has(id);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** native: { "win32-x64": { exe: "app/dosbox.exe" } }: the program of every system, a path inside the plugin */
function nativeOk(m) {
  if (!m.native || typeof m.native !== 'object' || (m.format || 1) < 2) return false; // format 1 would show it to programs that cannot start it
  const all = Object.entries(m.native);
  return all.length > 0 && all.every(([k, v]) => /^(win32|darwin|linux)-(x64|arm64)$/.test(k) && v && typeof v.exe === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(v.exe));
}

/** what is wrong with a plugin.json, '' when it is fine */
function manifestProblem(m) {
  if (!m || typeof m !== 'object') return 'plugin.json is damaged';
  if (!validId(m.id)) return 'plugin.json has no valid id';
  if (!/^\d+(\.\d+){0,3}$/.test(String(m.version || ''))) return 'plugin.json has no valid version';
  if ((m.format || 1) > FORMAT) return 'This plugin needs a newer version of the program';
  if (strings(m.requires).some((x) => !validId(x))) return 'plugin.json has a wrong "requires" list';
  if (m.native !== undefined && !nativeOk(m)) return 'plugin.json has a wrong "native" list';
  return '';
}

/** the address of a plugin file: always in the folder of the catalog, whatever the catalog says */
function fileUrl(catalogUrl, file) {
  if (typeof file !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/.test(file)) throw new Error('The catalog has a wrong file name');
  return new URL(file, catalogUrl).href;
}

/** unpacks a zip into an empty folder; yauzl refuses names with ".." and absolute paths */
function unzip(file, dest) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      let total = 0;
      const fail = (e) => { zip.close(); reject(e); };
      zip.on('error', fail);
      zip.on('end', resolve);
      zip.on('entry', (en) => {
        const full = path.resolve(dest, en.fileName);
        if (!full.startsWith(path.resolve(dest) + path.sep) || /[:]/.test(en.fileName)) return fail(new Error('The plugin has a wrong file name: ' + en.fileName));
        if (en.fileName.endsWith('/')) return fsp.mkdir(full, { recursive: true }).then(() => zip.readEntry(), fail);
        total += en.uncompressedSize;
        if (total > MAX_UNPACKED) return fail(new Error('The plugin is too big'));
        fsp.mkdir(path.dirname(full), { recursive: true }).then(() => zip.openReadStream(en, (e, rs) => {
          if (e) return fail(e);
          const ws = fs.createWriteStream(full);
          rs.on('error', fail);
          ws.on('error', fail);
          ws.on('close', () => zip.readEntry());
          rs.pipe(ws);
        })).catch(fail);
      });
      zip.readEntry();
    });
  });
}

/**
 * opts: dir (where plugins live), index (built-in list), url (catalog), appVersion, log, onChange(id) before the files of a plugin change,
 * system (which program of a native plugin fits)
 */
function create({ dir, index = [], url = DEFAULT_URL, appVersion = '0', system = `${process.platform}-${process.arch}`, log = () => {}, onChange = () => {} }) {
  let catalog = null; // the last one read from the site
  const busy = new Map(); // id -> promise of the installation that is running

  const localTest = /^http:\/\/127\.0\.0\.1[:/]/.test(url);
  if (!/^https:\/\//.test(url) && !localTest) throw new Error('The plugin catalog needs an https address');

  function readManifest(folder) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(folder, 'plugin.json'), 'utf8'));
      return manifestProblem(m) ? null : m;
    } catch { return null; }
  }
  const fits = (m) => !m.native || !!m.native[system]; // is there a program for this system?
  const folderOf = (id) => path.join(dir, id);
  const installed = (id) => { if (!validId(id)) return null; const m = readManifest(folderOf(id)); return m && m.id === id && fits(m) ? m : null; };
  function allInstalled() {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* nothing installed yet */ }
    return names.filter(validId).map(installed).filter(Boolean);
  }

  /** the plugin and everything it needs, the needed ones first */
  function withRequired(id, get) {
    const out = [], seen = new Set();
    const walk = (x, depth) => {
      if (seen.has(x) || depth > 5) return;
      seen.add(x);
      const m = get(x);
      if (m) for (const r of strings(m.requires)) walk(r, depth + 1);
      out.push(x);
    };
    walk(id, 0);
    return out;
  }

  /** the folders a page of the plugin is served from: its own first, then those of the plugins it needs */
  const folders = (id) => withRequired(id, installed).filter(installed).reverse().map(folderOf);
  const ready = (id) => withRequired(id, installed).every((x) => installed(x));

  async function fetchCatalog() {
    const r = await fetch(url + '?t=' + Date.now(), { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Commander-plugins' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'There are no plugins on the site yet' : `The plugin server answered HTTP ${r.status}`);
    const c = await r.json();
    if (!c || !Array.isArray(c.plugins)) throw new Error('The plugin catalog is damaged');
    // a native plugin has a file per system: files: { "win32-x64": { file, size, sha256 } }
    catalog = c.plugins.filter((p) => !manifestProblem(p) && fits(p)).map((p) => (p.native ? { ...p, ...(p.files || {})[system], files: undefined } : p)).filter((p) => /^[0-9a-f]{64}$/i.test(p.sha256 || ''));
    return catalog;
  }

  /** everything the window of plugins shows */
  async function list({ online = false } = {}) {
    let error = '';
    if (online) try { await fetchCatalog(); } catch (e) { error = e.name === 'TimeoutError' ? 'The plugin server did not answer' : e.message === 'fetch failed' ? 'No connection to the plugin server' : e.message; }
    const map = new Map();
    for (const p of index) if (fits(p)) map.set(p.id, { ...p, size: 0 });
    for (const p of catalog || []) map.set(p.id, { ...map.get(p.id), ...p, latest: p.version, onSite: true });
    for (const m of allInstalled()) {
      const site = map.get(m.id) || {};
      map.set(m.id, { ...site, ...m, latest: site.latest, installed: m.version, update: !!site.latest && isNewer(site.latest, m.version), newExt: strings(site.ext), newMenuExt: strings(site.menuExt), ready: ready(m.id) });
    }
    return { plugins: [...map.values()].map((p) => ({ ...p, ext: strings(p.ext), menuExt: strings(p.menuExt), requires: strings(p.requires) })), error };
  }

  async function download(p, onProgress) {
    const from = fileUrl(url, p.file);
    const tmp = path.join(dir, `.${p.id}-${crypto.randomBytes(4).toString('hex')}.zip`);
    log(`downloading ${from}`);
    const ctl = new AbortController();
    let timer = setTimeout(() => ctl.abort(), 20000); // no data for 20 seconds = the server is gone
    const fh = await fsp.open(tmp, 'w');
    try {
      const r = await fetch(from, { signal: ctl.signal, headers: { 'User-Agent': 'Commander-plugins' } });
      if (!r.ok) throw new Error(`Download failed: HTTP ${r.status}`);
      const hash = crypto.createHash('sha256');
      let done = 0;
      for await (const chunk of r.body) {
        clearTimeout(timer);
        timer = setTimeout(() => ctl.abort(), 20000);
        done += chunk.length;
        if (done > MAX_ZIP) throw new Error('The plugin is too big');
        hash.update(chunk);
        await fh.write(chunk);
        onProgress({ id: p.id, done, total: p.size || 0 });
      }
      if (hash.digest('hex') !== p.sha256.toLowerCase()) throw new Error('The downloaded file is damaged (checksum mismatch)');
      await fh.close();
      return tmp;
    } catch (e) {
      await fh.close().catch(() => {});
      await fsp.rm(tmp, { force: true });
      throw e.name === 'AbortError' ? new Error('The plugin server did not answer') : e;
    } finally { clearTimeout(timer); }
  }

  /** unpacks beside the old version and swaps the folders, so a broken zip never damages an installed plugin */
  async function putZip(zip, wantedId, trusted) {
    const tag = crypto.randomBytes(4).toString('hex');
    const fresh = path.join(dir, `.new-${tag}`), old = path.join(dir, `.old-${tag}`);
    await fsp.mkdir(fresh, { recursive: true });
    try {
      await unzip(zip, fresh);
      let m = null;
      try { m = JSON.parse(await fsp.readFile(path.join(fresh, 'plugin.json'), 'utf8')); } catch { /* reported below */ }
      const bad = m ? manifestProblem(m) : 'This is not a plugin: plugin.json is missing or damaged';
      if (bad) throw new Error(bad);
      if (wantedId && m.id !== wantedId) throw new Error('The file holds another plugin: ' + m.id);
      if (m.minApp && isNewer(m.minApp, appVersion)) throw new Error('This plugin needs a newer version of the program');
      if (m.native) {
        // its program runs without a sandbox: only the file that the catalog names, never a zip from somewhere else
        if (!trusted) throw new Error('This plugin can only be downloaded from the list');
        if (!fits(m)) throw new Error('This plugin is not made for this system');
        await fsp.chmod(path.join(fresh, m.native[system].exe), 0o755);
      }
      await onChange(m.id);
      const to = folderOf(m.id);
      const had = fs.existsSync(to);
      if (had) await fsp.rename(to, old);
      try { await fsp.rename(fresh, to); } catch (e) { if (had) await fsp.rename(old, to); throw e; }
      // what belongs to the user (BIOS files, the chosen model: pluginbios.js) stays
      const mine = path.join(old, 'user');
      if (had && fs.existsSync(mine)) { await fsp.rm(path.join(to, 'user'), { recursive: true, force: true }); await fsp.rename(mine, path.join(to, 'user')); }
      log(`installed ${m.id} ${m.version}`);
      return m;
    } finally {
      await fsp.rm(fresh, { recursive: true, force: true }).catch(() => {});
      await fsp.rm(old, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function installNow(id, onProgress) {
    await fsp.mkdir(dir, { recursive: true });
    await fetchCatalog(); // always the fresh one: the checksum belongs to the file that is on the site now
    const get = (x) => catalog.find((p) => p.id === x);
    const all = withRequired(id, get);
    for (const x of all) if (!get(x)) throw new Error('The plugin is not on the site: ' + x);
    const need = all.filter((x) => { const have = installed(x); return !have || isNewer(get(x).version, have.version); });
    for (const x of need) {
      const p = get(x);
      if (p.minApp && isNewer(p.minApp, appVersion)) throw new Error('This plugin needs a newer version of the program');
      const zip = await download(p, onProgress);
      try { await putZip(zip, x, true); } finally { await fsp.rm(zip, { force: true }); }
    }
    return { ok: true, installed: need };
  }
  function install(id, onProgress = () => {}) {
    if (!validId(id)) return Promise.reject(new Error('Unknown plugin'));
    // one after another: two plugins may need the same third one
    if (busy.has(id)) return busy.get(id);
    const run = Promise.allSettled([...busy.values()]).then(() => installNow(id, onProgress));
    busy.set(id, run);
    const free = () => { busy.delete(id); };
    run.then(free, free);
    return run;
  }

  async function installFile(zip) {
    await fsp.mkdir(dir, { recursive: true });
    const m = await putZip(zip);
    return { ok: true, id: m.id, missing: strings(m.requires).filter((x) => !installed(x)) };
  }

  async function remove(id) {
    if (!validId(id)) throw new Error('Unknown plugin');
    const users = allInstalled().filter((m) => m.id !== id && strings(m.requires).includes(id));
    if (users.length) throw new Error('Other plugins need it: ' + users.map((m) => m.name || m.id).join(', '));
    await onChange(id);
    await fsp.rm(folderOf(id), { recursive: true, force: true });
    log('removed ' + id);
    // a part that only this plugin needed goes away with it
    for (const m of allInstalled()) if (m.hidden && !allInstalled().some((x) => strings(x.requires).includes(m.id))) await fsp.rm(folderOf(m.id), { recursive: true, force: true });
    return { ok: true };
  }

  /** the program of an installed native plugin, '' for the others */
  const program = (id) => { const m = installed(id); return m && m.native ? path.join(folderOf(id), m.native[system].exe) : ''; };

  return { list, install, installFile, remove, installed, ready, folders, folderOf, program, dir };
}

module.exports = { create, manifestProblem, isNewer, fileUrl, validId, DEFAULT_URL, FORMAT };
