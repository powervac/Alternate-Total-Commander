'use strict';
// Where the program keeps its data: in the folder Commander-data next to itself, for the portable exe (electron-builder "portable" target) and for the
// program that runs from its sources. Nothing is written to %APPDATA% then, and an update, which replaces only the exe, leaves the data where they are.
const fs = require('fs');
const path = require('path');

const NAME = 'Commander-data';
// caches stay behind when the settings are taken over
const SKIP = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'Crashpad', 'blob_storage', 'Service Worker', 'Network', 'lockfile']);

/** is this one of the caches? They lie at the top; a folder with such a name deeper inside belongs to somebody */
const cache = (dir, src) => path.dirname(src) === dir && SKIP.has(path.basename(src));

/** the folder, or null = the usual one of the system. given: another folder was asked for with --user-data-dir (not for the portable exe) */
function dataFolder({ env = process.env, packaged, given, source }) {
  if (env.COMMANDER_USER_DATA) return null;
  if (env.PORTABLE_EXECUTABLE_DIR) return path.join(env.PORTABLE_EXECUTABLE_DIR, NAME);
  return packaged || given ? null : path.join(source, NAME);
}

/** the first start with this folder: the settings, passwords and keys of the usual folder are copied, if there are any. Only a complete copy gets the name */
function takeOver(data, from) {
  if (fs.existsSync(data) || !fs.existsSync(path.join(from, 'Local Storage'))) return false;
  const part = data + '.part';
  fs.rmSync(part, { recursive: true, force: true });
  fs.cpSync(from, part, { recursive: true, filter: (src) => !cache(from, src) });
  note(part, from);
  fs.renameSync(part, data);
  return true;
}

// ---------------------------------------------------------------- saved paths
// (the connections keep the whole path of their key files: after a move the page corrects it, preload.js)
const noteFile = (data) => path.join(data, 'moved.json');
function note(data, from) { fs.writeFileSync(noteFile(data), JSON.stringify({ from })); }
/** the folder where these data were before, until forget(), or '' */
function movedFrom(data) { try { return String(JSON.parse(fs.readFileSync(noteFile(data), 'utf8')).from || ''); } catch { return ''; } }
function forget(data) { fs.rmSync(noteFile(data), { force: true }); }

// ---------------------------------------------------------------- data that lie somewhere else
// A program that cannot carry its data along (macOS, Linux, run from the sources) leaves a note with the chosen folder at the usual place.
const POINT = 'folder.json';
/** where the data of this usual place are now -> { data, missing }: missing = that folder is not there (a disk that is not connected) */
function follow(base) {
  let to = '';
  try { to = String(JSON.parse(fs.readFileSync(path.join(base, POINT), 'utf8')).data || ''); } catch { /* no note */ }
  return !to ? { data: base } : fs.existsSync(to) ? { data: to } : { data: base, missing: to };
}
function point(base, data) { if (low(base) !== low(data)) fs.writeFileSync(path.join(base, POINT), JSON.stringify({ data })); }
/** nothing but the note is there: the data may come back */
const free = (dir) => !fs.existsSync(dir) || fs.readdirSync(dir).every((f) => f === POINT);

// ---------------------------------------------------------------- Configuration > Program folder: the program goes to another folder with its data
// (exe: the portable exe or the AppImage; null = the program itself stays and only its data go. Then step 2 goes on with the new data by itself.)
// 1. the running program starts itself again with COMMANDER_MOVE and ends; 2. that copy waits for the end, copies everything and compares it, starts the exe in
// the new folder (COMMANDER_MOVED) and ends without having opened any data; 3. the new one deletes the old files. When 2 goes wrong the old program simply goes on.
const exeName = (exe) => (/\.exe$/i.test(exe) ? 'Alternate Commander.exe' : path.basename(exe));
const low = (p) => path.resolve(p).toLowerCase();
const isIn = (p, dir) => { const r = path.relative(low(dir), low(p)); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** every file with its size, without the caches */
function filesOf(dir, rel = '', out = new Map()) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (!rel && SKIP.has(e.name)) continue;
    const f = path.join(rel, e.name);
    if (e.isDirectory()) filesOf(dir, f, out); else if (e.isFile()) out.set(f, fs.statSync(path.join(dir, f)).size);
  }
  return out;
}

/** may the program go to this folder? -> '' or the reason why not */
function whyNot({ exe, data, to }) {
  if (!to || !path.isAbsolute(to)) return 'Choose a folder.';
  if (low(path.join(to, NAME)) === low(data) || (exe && low(to) === low(path.dirname(exe)))) return 'The program is in this folder already.';
  if (isIn(to, data)) return 'This folder belongs to the data of the program: choose another one.';
  if (!free(path.join(to, NAME)) || (exe && fs.existsSync(path.join(to, exeName(exe))))) return 'There is a copy of the program in this folder already: choose another one.';
  try {
    fs.mkdirSync(to, { recursive: true });
    const probe = path.join(to, `.commander-${process.pid}.tmp`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
  } catch { return 'The program may not write to this folder: choose another one.'; }
  const need = [...filesOf(data).values()].reduce((a, b) => a + b, exe ? fs.statSync(exe).size : 0), st = fs.statfsSync(to);
  return st.bavail * st.bsize < need + 100e6 ? 'There is not enough space on this disk.' : '';
}

const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const runs = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** waits until a process has ended -> false when it goes on */
function ended(pid, ms = 60000) { for (const end = Date.now() + ms; runs(pid);) { if (Date.now() > end) return false; wait(100); } return true; }
/** files of a program that has just ended can be locked for a moment */
function again(fn, times = 20) { for (let i = 1; ; i++) { try { return fn(); } catch (e) { if (i >= times || !/EBUSY|EPERM|EACCES/.test(e.code)) throw e; wait(250); } } }

/** copies the exe and the data -> { exe, data } of the new place, or an error; nothing is left behind then */
function copyTo({ exe, data, to }) {
  const no = whyNot({ exe, data, to });
  if (no) throw new Error(no);
  const now = { exe: exe && path.join(to, exeName(exe)), data: path.join(to, NAME) }, parts = [now.data + '.part', ...(exe ? [now.exe + '.part'] : [])], drop = () => parts.forEach((p) => fs.rmSync(p, { recursive: true, force: true }));
  try {
    drop();
    if (exe) again(() => fs.copyFileSync(exe, parts[1]));
    if (exe && fs.statSync(parts[1]).size !== fs.statSync(exe).size) throw new Error('The copy is not complete.');
    again(() => fs.cpSync(data, parts[0], { recursive: true, filter: (src) => !cache(data, src) && src !== path.join(data, POINT) }));
    const have = filesOf(parts[0]);
    for (const [f, size] of filesOf(data)) if (f !== POINT && have.get(f) !== size) throw new Error('The copy is not complete.');
    note(parts[0], data);
    fs.rmSync(now.data, { recursive: true, force: true }); // (free: at most the note)
    again(() => fs.renameSync(parts[0], now.data));
    if (exe) again(() => fs.renameSync(parts[1], now.exe));
    return now;
  } catch (e) {
    try { drop(); if (!exe || !fs.existsSync(now.exe)) fs.rmSync(now.data, { recursive: true, force: true }); } catch { /* the error itself counts */ }
    throw e;
  }
}

/** the new program deletes the old place, and only what the program itself had put there. own: its data now, from: where they came from */
async function removeOld({ exe, data }, own, from) {
  if (!from || low(from) !== low(data) || low(own) === low(data) || isIn(own, data)) return false;
  const opt = { recursive: true, force: true, maxRetries: 10, retryDelay: 500 };
  if (fs.existsSync(path.join(data, POINT))) { for (const f of fs.readdirSync(data)) if (f !== POINT) await fs.promises.rm(path.join(data, f), opt); } // the note shows the way
  else await fs.promises.rm(data, opt);
  if (!exe) return true;
  for (let i = 0; ; i++) { // (the starter of the portable exe ends some seconds after the program)
    try { await fs.promises.rm(exe, { force: true }); return true; } catch (e) { if (i >= 60) throw e; await new Promise((ok) => setTimeout(ok, 1000)); }
  }
}

module.exports = { follow, point, dataFolder, takeOver, movedFrom, forget, whyNot, ended, copyTo, removeOld };
