'use strict';
// Phones on a USB cable on Linux: the same questions as those to the helper program of Windows (phone.js), answered with "gio", the command line
// program of GLib. GVfs, which GNOME, Cinnamon, MATE, Xfce and others use for phones too, does the MTP; nothing has to be installed on most systems.
// The number of a device is its address in GVfs (mtp://...). One thing after the other, as MTP demands.

const fs = require('fs');
const { spawn } = require('child_process');

const GONE = 'The phone does not answer. Unlock it, choose "File transfer" for USB on it and check the cable.';
const err = (code, text) => Object.assign(new Error(text), { code });

/** COMMANDER_GIO: a script that plays gio (tests) */
function gio(args, { onText, onStart } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, LC_ALL: 'C.UTF-8', LANGUAGE: '' };
    delete env.LD_LIBRARY_PATH; // (the AppImage sets it for the program itself; gio needs the libraries of the system)
    const fake = process.env.COMMANDER_GIO;
    if (fake) env.ELECTRON_RUN_AS_NODE = '1';
    const p = spawn(fake ? process.execPath : 'gio', fake ? [fake, ...args] : args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    let out = '', bad = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => { if (onText) onText(d); else out += d; });
    p.stderr.on('data', (d) => { bad += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) return resolve(out);
      const text = bad.trim().split('\n').pop().replace(/^gio: /, '');
      const kind = /not mounted/i.test(text) ? 'EMOUNT'
        : /No such file|not found|doesn.t exist/i.test(text) ? 'ENOENT'
          : /No such device|disconnected|Unable to open|not respond|No such interface|Could not find (device|volume)|Didn.t find|libmtp error|closed/i.test(text) ? 'EGONE' : 'EGIO';
      reject(err(kind, kind === 'EGONE' ? GONE : text || 'gio ended with the code ' + code));
    });
    if (onStart) onStart(p);
  });
}

/** the volumes that "gio mount -li" tells: only phones, not the disks */
function parseVolumes(text) {
  const found = new Map();
  let name = '';
  for (const line of text.split('\n')) {
    const v = /^\s*(?:Volume|Mount)\(\d+\): (.*)$/.exec(line);
    if (v) {
      const m = /^(.*) -> (mtp:\/\/\S+)$/.exec(v[1]);
      name = m ? m[1] : v[1];
      if (m && !found.has(m[2])) found.set(m[2], name);
      continue;
    }
    const a = /^\s*activation_root=(mtp:\/\/\S+)\s*$/.exec(line);
    if (a) found.set(a[1], name);
  }
  return [...found].map(([id, n]) => ({ id, name: n }));
}

/** the lines of "gio list -l -u": address, size, kind, date */
function parseList(text) {
  const items = [];
  for (const line of text.split('\n')) {
    const m = /^(\S+)\t(\d+)\t\((\w+)\)(?:\t(.*))?$/.exec(line);
    if (!m) continue;
    let name = m[1].replace(/\/+$/, '').split('/').pop();
    try { name = decodeURIComponent(name); } catch { continue; } // (a name that is not UTF-8 could not be asked for again)
    const isDir = m[3] === 'directory';
    const t = /time::modified=(\d+)/.exec(m[4] || '');
    items.push({ name, isDir, size: isDir ? -1 : +m[2], mtime: t ? +t[1] * 1000 : 0 });
  }
  return items;
}

const UNITS = { byte: 1, bytes: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
/** "Transferred 1.5 MB out of 3.0 MB (1.5 MB/s)" -> 1500000 */
function parseProgress(text) {
  const all = [...text.matchAll(/Transferred ([\d.]+)\s(bytes?|[kMGT]B) out of/g)];
  const m = all[all.length - 1];
  return m ? Math.round(+m[1] * UNITS[m[2]]) : null;
}

const parts = (p) => String(p).split('/').filter(Boolean);
const parent = (p) => '/' + parts(p).slice(0, -1).join('/');
const join = (p, name) => '/' + [...parts(p), name].join('/');
const uri = (device, p) => device.replace(/\/*$/, '/') + parts(p).map(encodeURIComponent).join('/');

/** asks gio about the phone; a phone that is not mounted yet is mounted first */
async function on(device, args, opts) {
  try { return await gio(args, opts); } catch (e) {
    if (e.code !== 'EMOUNT') throw e;
    await gio(['mount', device]).catch((x) => { if (!/already mounted/i.test(x.message)) throw err('EGONE', GONE); });
    return gio(args, opts);
  }
}

const list = async (device, p) => parseList(await on(device, ['list', '-h', '-l', '-u', '-a', 'time::modified', uri(device, p)]));

/** what is at this place: { isDir, size } or null */
async function look(device, p) {
  let text;
  try { text = await on(device, ['info', '-a', 'standard::type,standard::size', uri(device, p)]); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const size = /^\s*(?:standard::)?size: (\d+)/m.exec(text);
  return { isDir: /^type: directory/m.test(text), size: size ? +size[1] : 0 };
}

const inStorage = (p) => { if (!parts(p).length) throw err('EROOT', 'Open a storage of the phone first (Internal storage, SD card).'); };
const notStorage = (p, what) => { if (parts(p).length < 2) throw err('EROOT', `A storage of the phone cannot be ${what}.`); };

/** a copy with progress; stopping it ends gio */
async function copy(device, from, to, size, job) {
  let sent = 0;
  if (job.cancelled) throw err('ECANCEL', 'Cancelled');
  try {
    await on(device, ['copy', '-p', from, to], {
      onStart: (p) => { job.kill = () => p.kill(); },
      onText: (t) => {
        const n = Math.min(size, parseProgress(t) || 0);
        if (n > sent) { job.onData(n - sent); sent = n; }
      },
    });
  } catch (e) { throw job.cancelled ? err('ECANCEL', 'Cancelled') : e; } finally { job.kill = null; }
  if (job.cancelled) throw err('ECANCEL', 'Cancelled');
  if (size > sent) job.onData(size - sent);
}

/** "gio rename" takes a name that begins with "-" for an option, also after "--" */
const rename = (device, from, to, name) => on(device, name.startsWith('-') ? ['move', from, to] : ['rename', from, name]);

async function remove(device, p, isDir) {
  if (isDir) {
    const files = [];
    for (const it of await list(device, p)) {
      if (it.isDir) await remove(device, join(p, it.name), true); else files.push(uri(device, join(p, it.name)));
    }
    while (files.length) await on(device, ['remove', ...files.splice(0, 50)]);
  }
  await on(device, ['remove', uri(device, p)]);
}

const ops = {
  async devices() {
    try { return { devices: parseVolumes(await gio(['mount', '-l', '-i'])) }; } catch { return { devices: [] }; } // no gio on this system
  },
  async list({ device, path }) {
    const items = await list(device, path);
    return { items: parts(path).length ? items : items.filter((x) => x.isDir) };
  },
  async mkdir({ device, path, name }) {
    inStorage(path);
    const there = await look(device, join(path, name));
    if (there) throw err('EEXIST', there.isDir ? 'The folder already exists.' : 'A file with this name already exists.');
    await on(device, ['mkdir', uri(device, join(path, name))]);
  },
  async rename({ device, path, name }) {
    notStorage(path, 'renamed');
    const to = join(parent(path), name);
    if (path.toLowerCase() !== to.toLowerCase() && await look(device, to)) throw err('EEXIST', 'The name is already used: ' + name);
    await rename(device, uri(device, path), uri(device, to), name);
  },
  async delete({ device, path }) {
    notStorage(path, 'deleted');
    const it = await look(device, path);
    if (!it) throw err('ENOENT', 'Not found on the phone: ' + path);
    await remove(device, path, it.isDir);
  },
  async download({ device, path, file }, job) {
    const it = await look(device, path);
    if (!it) throw err('ENOENT', 'Not found on the phone: ' + path);
    if (it.isDir) throw err('EISDIR', 'This is a folder: ' + path);
    try {
      await copy(device, uri(device, path), file, it.size, job);
      if (it.size > 0 && it.size < 0xFFFFFFFF && fs.statSync(file).size < it.size) throw err('ESHORT', 'The phone sent only a part of the file.');
    } catch (e) { fs.rmSync(file, { force: true }); throw e; }
  },
  async upload({ device, path, file, name, overwrite }, job) {
    inStorage(path);
    const old = await look(device, join(path, name));
    if (old && old.isDir) throw err('EISDIR', 'A folder with this name already exists: ' + name);
    if (old && !overwrite) throw err('EEXIST', 'already exists');
    // the old file stays until the new one has arrived
    const dot = name.lastIndexOf('.');
    const send = old ? `${dot > 0 ? name.slice(0, dot) : name}.new${Date.now().toString(36)}${dot > 0 ? name.slice(dot) : ''}` : name;
    const to = uri(device, join(path, send));
    try { await copy(device, file, to, fs.statSync(file).size, job); } catch (e) { await gio(['remove', '-f', to]).catch(() => {}); throw e; }
    if (!old) return;
    await on(device, ['remove', uri(device, join(path, name))]);
    try { await rename(device, to, uri(device, join(path, name)), name); } catch (x) { throw err('ERENAME', `The file was copied, but the phone did not give it its name. It is called ${send} now. ${x.message}`); }
  },
  async close() {}, // the phone stays mounted: the file manager of the system may use it too
};

let queue = Promise.resolve();
/** one question, the same as those to the helper of Windows; onReq gets an object whose destroy() cancels a copy */
function ask(q, { onData, onReq } = {}) {
  const job = { onData: onData || (() => {}), kill: null, cancelled: false };
  const answer = queue.then(() => ops[q.op](q, job)).then((r) => r || {});
  queue = answer.catch(() => {});
  if (onReq) onReq({ destroy: () => { job.cancelled = true; if (job.kill) job.kill(); } });
  return answer;
}

module.exports = { ask, parseVolumes, parseList, parseProgress };
