'use strict';
// Windows of the emulator plugins (plugins.js). The page of a plugin runs from emu://<plugin id>/ : every plugin is an origin of its own, so
// it has its own saved games. The page has no access to the program or to the network: it sees the files of its plugin (and of the plugins
// it needs) and the files that were given to it (emu://<id>/files/<n>/<name>). Contract with the page: window.openInEmulator(launch), and
// window.__emuReady = true when it may be called; launch = { name, files: [{ name, url }], bios: url|null, moreBios: [url], options (of the core),
// near: [{ name, url }] = the other archives of the folder (plugin.json: near) }.
// A page with window.emuChanges() has files to save when its window closes (emusave.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const emusave = require('./emusave');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const HEADERS = {
  // SharedArrayBuffer (threads of DOSBox) needs an isolated page
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'cache-control': 'no-store',
  // no "http:" anywhere: a plugin cannot send or load anything
  'content-security-policy': "default-src 'self' data: blob:; script-src 'self' blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' data: blob: 'unsafe-inline'; worker-src 'self' blob:; form-action 'none'; frame-src 'none'; base-uri 'none'",
};
const MAX_SIBLINGS = 300;
const MAX_SIBLING_BYTES = 100e6;
const MAX_PACK = 1.5e9;

const given = new Map(); // plugin id -> Map(number -> path of a file given to it)
const windows = new Map(); // plugin id -> BrowserWindow
const running = new Map(); // plugin id -> Set of the processes of a native plugin
const sources = new Map(); // plugin id -> { file, stamp, dir, dialog }: where the written files of a page that has emuChanges() belong
const asking = new Map(); // plugin id -> the question that is open
const starts = new Map(); // plugin id -> what open() was called with: a system ROM that is dropped onto the window starts the game again
const temps = new Map(); // plugin id -> temporary files that go away with the window

const extOf = (n) => path.extname(n).slice(1).toLowerCase();

/** the file of a request, null when there is none; roots = folders of the plugin and of the plugins it needs */
async function findFile(roots, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  for (const root of roots) {
    const full = path.resolve(root, rel);
    if (!full.startsWith(path.resolve(root) + path.sep)) return null;
    try { if ((await fsp.stat(full)).isFile()) return full; } catch { /* in the next folder */ }
  }
  return null;
}

/** emu:// must be known before the app is ready */
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{ scheme: 'emu', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
}

/** getPlugins() -> plugins.create(...) */
function handleProtocol(protocol, getPlugins) {
  protocol.handle('emu', async (req) => { try { return await respond(req, getPlugins()); } catch { return new Response('not found', { status: 404 }); } });
}

/** answers emu://<plugin id>/...; plugins = plugins.create(...) */
async function respond(req, plugins) {
  const u = new URL(req.url);
  const id = u.hostname;
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { return new Response('bad address', { status: 400 }); }
  if (req.method === 'POST') return new Response(JSON.stringify(p === '/system-rom' ? await takeRom(id, req, plugins) : { bad: 'unknown' }), { headers: { ...HEADERS, 'content-type': 'application/json' } });
  let full = null;
  if (p.startsWith('/files/')) full = (given.get(id) || new Map()).get(p.split('/')[2]) || null;
  else if (plugins.installed(id)) full = await findFile(plugins.folders(id), p);
  if (!full) return new Response('not found', { status: 404, headers: HEADERS });
  const size = (await fsp.stat(full)).size;
  const headers = { ...HEADERS, 'content-type': p.startsWith('/files/') ? 'application/octet-stream' : MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'content-length': String(size) };
  if (req.method === 'HEAD') return new Response(null, { headers });
  return new Response(await fsp.readFile(full), { headers });
}

/** The file of a system ROM (Kickstart) that the user has dropped onto the window of the emulator: it is kept when it is one that a model of this computer needs
 *  (pluginbios.add), and the game starts again when it is the one of its model -> { ok, machine, rom, again } or { bad } */
async function takeRom(id, req, plugins) {
  const m = plugins.installed(id), last = starts.get(id);
  if (!m || !m.romDrop || !last || +req.headers.get('content-length') > 1e6) return { bad: 'unknown' };
  const data = Buffer.from(await req.arrayBuffer());
  if (data.length > 1e6) return { bad: 'unknown' };
  let name = '';
  try { name = decodeURIComponent(req.headers.get('x-name') || ''); } catch { /* the name of the slot */ }
  const { o, env } = last, r = env.bios.add(m, data, name);
  if (r.bad) return r;
  const again = env.bios.pick(m, o.file).name === r.name;
  if (env.onRom) env.onRom({ id, file: o.file, again });
  if (again) setTimeout(() => { const w = windows.get(id); if (starts.get(id) === last && w && !w.isDestroyed()) open({ ...o, rom: '' }, env).catch(() => {}); }, env.pause || 2500); // the message can be read
  return { ok: true, machine: r.machine, rom: r.rom, again };
}

/** the other files of the folder of a game (a Next game reads its data from them); too much = only the game */
async function siblings(file) {
  const dir = path.dirname(file);
  const out = [];
  let bytes = 0;
  for (const d of await fsp.readdir(dir, { withFileTypes: true })) {
    if (!d.isFile() || d.name === path.basename(file) || extOf(d.name) === extOf(file)) continue;
    const full = path.join(dir, d.name);
    let st;
    try { st = await fsp.stat(full); } catch { continue; }
    bytes += st.size;
    if (out.length >= MAX_SIBLINGS || bytes > MAX_SIBLING_BYTES) return [];
    out.push(full);
  }
  return out;
}

/** the other files of the folder with the same extension: the next cassettes of a game */
async function nearSame(file) {
  const list = await fsp.readdir(path.dirname(file), { withFileTypes: true });
  return list.filter((d) => d.isFile() && d.name !== path.basename(file) && extOf(d.name) === extOf(file)).slice(0, 2000).map((d) => path.join(path.dirname(file), d.name));
}

/** the other archives of the folder: an arcade game may need the one of its first version or of the machine (neogeo.zip) */
async function nearZips(file) {
  const list = await fsp.readdir(path.dirname(file), { withFileTypes: true });
  return list.filter((d) => d.isFile() && d.name !== path.basename(file) && /^[a-z0-9_]{2,16}\.zip$/i.test(d.name)).slice(0, 20000).map((d) => path.join(path.dirname(file), d.name));
}

/**
 * Different computers use the same extension (.cas: MSX and Atari). list = [{ id, magic: { cas: ["46554a49"] } }], magic = how such a file starts (hex).
 * sizes = the lengths of such a file: { dsk: [143360] } (a disk of an Apple II has nothing at its start that tells).
 * -> the ids that fit: those whose start or size is right, else those that say nothing about this extension
 */
async function byContent(list, file) {
  const ext = extOf(file);
  const starts = (m) => [].concat((m.magic && Object.hasOwn(m.magic, ext) && m.magic[ext]) || []).map((x) => Buffer.from(String(x), 'hex')).filter((b) => b.length && b.length <= 64);
  const sizes = (m) => [].concat((m.sizes && Object.hasOwn(m.sizes, ext) && m.sizes[ext]) || []);
  const h = await fsp.open(file, 'r');
  let head, size;
  try { size = (await h.stat()).size; const { buffer, bytesRead } = await h.read(Buffer.alloc(64), 0, 64, 0); head = buffer.subarray(0, bytesRead); } finally { await h.close(); }
  const sure = list.filter((m) => sizes(m).includes(size) || starts(m).some((b) => head.subarray(0, b.length).equals(b)));
  return (sure.length ? sure : list.filter((m) => !starts(m).length && !sizes(m).length)).map((m) => m.id);
}

/** a DOS program? A Windows program starts with the same "MZ", but has a second header (PE, or NE for Windows 3) */
/** .bas: BASIC with line numbers, as text or in the short form of the MSX (the programs of QBasic, Visual Basic ... are not taken) */
async function isMsxBasic(file) {
  const h = await fsp.open(file, 'r');
  try {
    const { buffer: b, bytesRead: n } = await h.read(Buffer.alloc(4096), 0, 4096, 0);
    if (b[0] === 0xff) return n > 5 && b[2] >= 0x80; // the address of the second line, programs start at 8001h
    const lines = b.subarray(0, n).toString('latin1').split(/\r?\n|\r/).slice(0, 10).filter((x) => x.trim() && x !== '\x1a');
    return lines.length > 0 && lines.every((x) => /^\s*\d+/.test(x));
  } finally { await h.close(); }
}
/** .md, .bin: a cartridge of the Mega Drive? (.md is also a text, Markdown.) "SEGA" stands at 100h; the disc of a Mega CD has it there too, but begins with SEGADISC */
async function isSegaRom(file) {
  const h = await fsp.open(file, 'r');
  try {
    if ((await h.stat()).size > 0x1000000) return false;
    const { buffer: b, bytesRead: n } = await h.read(Buffer.alloc(0x110), 0, 0x110, 0);
    return n === 0x110 && /^ ?SEGA/.test(b.toString('latin1', 0x100, 0x105)) && b.toString('latin1', 0, 8) !== 'SEGADISC';
  } finally { await h.close(); }
}

/**
 * .rom: a cartridge of the MSX? "AB" and the addresses of its parts are at its start, or at 4000h when it fills the memory from 0 on.
 * (Such files are also the ROMs of other computers and the BIOS files of the emulators.)
 */
async function isMsxRom(file) {
  const h = await fsp.open(file, 'r');
  try {
    const size = (await h.stat()).size;
    if (size < 0x2000 || size > 0x1000000) return false;
    for (const at of [0, 0x4000]) {
      const { buffer: b, bytesRead: n } = await h.read(Buffer.alloc(16), 0, 16, at);
      if (n < 16 || b[0] !== 0x41 || b[1] !== 0x42) continue;
      // INIT, STATEMENT, DEVICE, TEXT: at least one, and none in the RAM at the top
      const parts = [2, 4, 6, 8].map((i) => b.readUInt16LE(i));
      if (parts.some((x) => x) && parts.every((x) => x < 0xc000)) return true;
    }
    return false;
  } finally { await h.close(); }
}
async function isDosProgram(file) {
  const ext = extOf(file);
  if (ext !== 'exe' && ext !== 'com') return false;
  const fh = await fsp.open(file, 'r');
  try {
    const size = (await fh.stat()).size;
    const b = Buffer.alloc(64);
    const { bytesRead } = await fh.read(b, 0, 64, 0);
    const mz = bytesRead > 1 && /^(MZ|ZM)$/.test(b.toString('latin1', 0, 2));
    if (!mz) return ext === 'com' && size > 0 && size <= 65280 && !(b[0] === 0xff && b[1] === 0xff); // plain code of a .com file; FF FF = a program of the Atari 800
    if (bytesRead < 64) return true;
    const at = b.readUInt32LE(60);
    if (at < 64 || at + 2 > size) return true;
    const sig = Buffer.alloc(2);
    await fh.read(sig, 0, 2, at);
    return !/^(PE|NE|LX)$/.test(sig.toString('latin1')); // LE is DOS too: games with DOS/4GW
  } finally { await fh.close(); }
}

/** a program of DJGPP (Quake): it needs protected mode of its own (CWSDPMI), the web version of DOSBox crashes on it */
async function isGo32(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const b = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(b, 0, b.length, 0);
    return b.subarray(0, bytesRead).includes('go32stub');
  } finally { await fh.close(); }
}

/** the name DOS shows for a file, '' when it cannot be told (names = all names of the folder) */
function dosName(name, names) {
  const plain = /^[A-Za-z0-9_!#$()@{}~-]{1,8}\.(exe|com|bat)$/i;
  if (plain.test(name)) return name.toUpperCase();
  // DOSBox makes ALONGN~1.EXE of "A long name.exe"; the number is sure only when no other name begins like this one
  const stem = (n) => n.slice(0, n.lastIndexOf('.') < 0 ? undefined : n.lastIndexOf('.')).replace(/[ .]/g, '').slice(0, 6).toUpperCase();
  const s = stem(name);
  if (!/^[A-Za-z0-9_ -]+\.(exe|com|bat)$/i.test(name) || s.length < 6 || names.some((n) => n !== name && stem(n) === s)) return '';
  return s + '~1' + path.extname(name).toUpperCase();
}

/**
 * the arguments of DOSBox Staging; it is started in the folder of the game, which becomes drive C: ("mount" does not take every path, "." always
 * works). After that secure mode: the game cannot mount other folders. Configuration files are not read: one beside the game could mount C:\.
 */
function dosboxArgs(start) {
  const cmd = ['@echo off', 'mount c .', 'c:', 'config -securemode', 'cls'];
  if (start) cmd.push((/\.BAT$/.test(start) ? 'call ' : '') + start, 'pause', 'exit'); // pause: what a program printed can be read
  else cmd.push('dir /w');
  return ['--noprimaryconf', '--nolocalconf', '--set', 'startup_verbosity=quiet', '--set', 'cpu_cycles_protected=max', ...cmd.flatMap((c) => ['-c', c])];
}

/** starts the program of a native plugin (DOSBox) with a DOS program or a folder */
async function openNative(id, file, exe) {
  const isDir = (await fsp.stat(file)).isDirectory();
  const cwd = isDir ? file : path.dirname(file);
  const start = isDir ? '' : dosName(path.basename(file), await fsp.readdir(cwd));
  // detached: no console window on Windows, and the game goes on when Commander is closed
  const env = { ...process.env };
  if (env.APPIMAGE) delete env.LD_LIBRARY_PATH; // the libraries inside the AppImage of Commander are not for other programs
  const p = spawn(exe, dosboxArgs(start), { cwd, detached: true, stdio: 'ignore', env });
  const set = running.get(id) || new Set();
  running.set(id, set.add(p));
  const result = await new Promise((resolve) => {
    p.on('error', (e) => { set.delete(p); resolve({ error: 'The emulator did not start: ' + e.message }); });
    p.on('exit', (code) => { set.delete(p); resolve(code ? { error: `The emulator did not start (code ${code})` } : { ok: true }); });
    setTimeout(() => resolve({ ok: true }), 1500);
  });
  p.unref();
  return result;
}

/** a folder as a temporary zip (DOSBox gets a DOS program with everything beside it); start = the program DOSBox Pure starts by itself */
async function packFolder(dir, tmpDir, start) {
  const yazl = require('yazl');
  const zip = new yazl.ZipFile();
  let total = 0;
  const walk = async (d, rel) => {
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      const full = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) await walk(full, r);
      else if (e.isFile() && !(start && r.toUpperCase() === 'AUTOBOOT.DBP')) {
        total += (await fsp.stat(full)).size;
        if (total > MAX_PACK) throw new Error('The folder is too big for the emulator');
        zip.addFile(full, r, { compress: false });
      }
    }
  };
  await walk(dir, '');
  if (!total) throw new Error('The folder is empty');
  // a long name has another name in DOS: then the emulator shows its list of programs
  if (start && /^[^\s."*+,/:;<=>?[\\\]|]{1,8}\.(exe|com|bat)$/i.test(start)) zip.addBuffer(Buffer.from('C:\\' + start.toUpperCase() + '\r\n'), 'AUTOBOOT.DBP');
  const name = (path.basename(dir) || 'disk').replace(/[^\w.-]+/g, '_') + '.zip';
  const sub = await fsp.mkdtemp(path.join(tmpDir, 'commander-emu-'));
  const out = path.join(sub, name);
  await new Promise((res, rej) => {
    zip.outputStream.on('error', rej).pipe(fs.createWriteStream(out)).on('error', rej).on('close', res);
    zip.on('error', rej);
    zip.end();
  });
  return { file: out, temp: sub };
}

const dropTemps = (id) => { for (const t of temps.get(id) || []) fs.rm(t, { recursive: true, force: true }, () => {}); temps.delete(id); };

async function waitReady(w) {
  for (let i = 0; i < 120 && !w.isDestroyed(); i++) {
    try { if (await w.webContents.executeJavaScript('window.__emuReady === true')) return true; } catch { /* the page is being loaded */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/** asks what to do with the files that were written in the emulator -> false = the user wants to go on with it. must = there is no Cancel */
function saveWritten(id, must) {
  const w = windows.get(id), from = sources.get(id);
  if (!w || w.isDestroyed() || !from) return Promise.resolve(true);
  if (!asking.has(id)) asking.set(id, askWritten(w, from, must).finally(() => asking.delete(id)));
  return asking.get(id);
}
async function askWritten(w, from, must) {
  if (w.webContents.isCrashed()) return true;
  const title = w.getTitle();
  let list, timer;
  try {
    list = emusave.checked(await Promise.race([w.webContents.executeJavaScript('window.emuChanges()'), new Promise((_r, no) => { timer = setTimeout(() => no(new Error('The emulator does not answer.')), 10000); })]));
  } catch (e) {
    if (w.isDestroyed() || must) return true;
    const a = await from.dialog.showMessageBox(w, { type: 'warning', title, message: 'Files that were written in the emulator cannot be saved. Close it?', detail: e.message, buttons: ['Close', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
    return a.response === 0;
  } finally { clearTimeout(timer); }
  return emusave.askAndSave({ list, from, dialog: from.dialog, window: w, title, must });
}

/**
 * o: { id, file, copy, dir }, file '' = the computer without a program (only a plugin with startLabel), copy = the file is a temporary copy (from an archive or
 * a server), dir = the folder of the panel, rom = the free system ROM the user wants for this game (pluginbios.pick), '' = by itself; env: { plugins, BrowserWindow, dialog, bios (pluginbios.create), tmpDir }
 */
async function open(o, env) {
  const { id, file, copy, dir, rom: wish = '', words } = o, { plugins, BrowserWindow, dialog, bios: biosFiles, tmpDir } = env;
  const m = plugins.installed(id);
  if (!m) return { error: 'The plugin is not installed' };
  if (!plugins.ready(id)) return { error: 'A part of the plugin is missing. Install it again in Configuration > Plugins.' };
  if (m.native) return openNative(id, file, plugins.program(id));
  if (!file && !m.startLabel) return { error: 'Not a file' };
  const st = file ? await fsp.stat(file) : null;
  let main = file, extra = [];
  if (!(await saveWritten(id))) return { ok: true }; // the program that is still open
  const newTemps = [];
  const ext = extOf(file);
  // a DOS program needs its folder: the folder is packed; the emulator starts the program, or shows a list when a folder was given
  if (!st) main = '';
  else if (st.isDirectory() || (Array.isArray(m.packFolderFor) && m.packFolderFor.includes(ext))) {
    if (!m.packFolderFor) return { error: 'Not a file' };
    const p = await packFolder(st.isDirectory() ? file : path.dirname(file), tmpDir, st.isDirectory() ? '' : path.basename(file));
    main = p.file;
    newTemps.push(p.temp);
  } else if (m.siblings === true || (Array.isArray(m.siblings) && m.siblings.includes(ext))) extra = await siblings(file);

  const { name: biosName, file: bios, more = [], options, rom = '' } = biosFiles.pick(m, file, wish);
  if (!bios && Array.isArray(m.biosNeeded) && m.biosNeeded.includes(ext)) return { error: 'This game needs a BIOS file, which is not part of the emulator.', bios: biosName };

  const map = new Map();
  const give = (f, name = path.basename(f)) => { const n = crypto.randomBytes(6).toString('hex'); map.set(n, f); return { name, url: `emu://${id}/files/${n}/${encodeURIComponent(name)}` }; };
  const launch = { name: path.basename(st && st.isDirectory() ? file : main), files: [main, ...extra].filter(Boolean).map((f) => give(f)), bios: bios ? give(bios, biosName).url : null, moreBios: more.map((b) => give(b.file, b.name).url), options, rom, near: st && st.isFile() && (!copy || copy === 'folder') ? (Array.isArray(m.near) ? (m.near.includes(ext) ? await nearSame(file) : []) : m.near ? await nearZips(file) : []).map((f) => give(f)) : [] };

  let w = windows.get(id);
  if (!w || w.isDestroyed()) {
    w = new BrowserWindow({ width: 1040, height: 800, backgroundColor: '#000000', autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
    w.setMenuBarVisibility(false);
    w.on('page-title-updated', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e, to) => { if (!String(to).startsWith(`emu://${id}/`)) e.preventDefault(); });
    w.webContents.on('will-prevent-unload', (e) => e.preventDefault()); // a page must not keep its window open
    if (process.env.COMMANDER_EMU_SHOT) w.webContents.on('console-message', (_e, _l, t) => console.log('[emu page]', String(t).slice(0, 300)));
    const mine = w;
    w.on('close', (e) => {
      if (!sources.has(id) || windows.get(id) !== mine) return;
      e.preventDefault();
      if (asking.has(id)) return;
      saveWritten(id).then((yes) => { if (yes && !mine.isDestroyed()) mine.destroy(); }, () => {});
    });
    w.on('closed', () => { if (windows.get(id) === mine) { windows.delete(id); given.delete(id); sources.delete(id); starts.delete(id); dropTemps(id); } });
    windows.set(id, w);
  } else w.focus();
  w.setTitle((m.title || m.name) + (file ? ' - ' + path.basename(file) : ''));
  sources.delete(id);
  dropTemps(id);
  temps.set(id, newTemps);
  given.set(id, map);
  starts.set(id, { o, env });
  if (m.romDrop && words && typeof words === 'object') launch.words = words; // the messages in the language of the program
  await w.loadURL(`emu://${id}/`); // a new game always starts in a fresh page
  if (!(await waitReady(w))) return w.isDestroyed() ? { ok: true } : { error: 'The emulator did not start' };
  if (dialog && (await w.webContents.executeJavaScript("typeof window.emuChanges === 'function'"))) {
    const own = main && main === file && !copy ? file : '';
    sources.set(id, { file: own, stamp: own && (await emusave.stamp(own)), dir: own ? path.dirname(own) : String(dir || require('os').homedir()), dialog });
  }
  await w.webContents.executeJavaScript(`void window.openInEmulator(${JSON.stringify(launch)})`, true);
  if (process.env.COMMANDER_EMU_SHOT) {
    await new Promise((r) => setTimeout(r, +process.env.COMMANDER_EMU_WAIT || 8000));
    if (!w.isDestroyed()) { fs.writeFileSync(process.env.COMMANDER_EMU_SHOT, (await w.webContents.capturePage()).toPNG()); console.log('[emu] shot saved'); }
  }
  return { ok: true };
}

/** before the files of a plugin are replaced or deleted */
async function closeWindow(id) {
  await saveWritten(id, true);
  const w = windows.get(id);
  if (w && !w.isDestroyed()) { w.destroy(); await new Promise((r) => setTimeout(r, 200)); }
  const list = [...(running.get(id) || [])];
  // DOSBox on macOS does not end when it is asked to: then it is ended by force
  await Promise.all(list.map((p) => new Promise((r) => { p.once('exit', r); p.kill(); setTimeout(() => p.kill('SIGKILL'), 2000); setTimeout(r, 4000); })));
}

module.exports = { registerScheme, handleProtocol, respond, open, closeWindow, findFile, siblings, nearZips, nearSame, packFolder, isDosProgram, isMsxBasic, isMsxRom, isSegaRom, byContent, isGo32, dosName, dosboxArgs };
