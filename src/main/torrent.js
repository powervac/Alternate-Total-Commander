'use strict';
// A torrent as a disk that can only be read: the same interface as the other remote clients (rem.type 'torrent'), so a film in it is played by the viewer while it
// is fetched, and copying a file out of the panel downloads it. The network part is a process of its own (torrent-proc.js).
const fs = require('fs');
const http = require('http');
const path = require('path');
const { saveTo } = require('./cloud');

const FILE = path.join(__dirname, 'torrent-proc.js');
let child = null, count = 0;
const waiting = new Map(); // number of the question -> { res, rej }

function start() {
  const electron = process.versions.electron && require('electron').utilityProcess;
  const c = electron ? electron.fork(FILE, [], { serviceName: 'Torrents' }) : require('child_process').fork(FILE);
  c.on('message', (m) => { const w = waiting.get(m.n); waiting.delete(m.n); if (w) { if (m.error && !w.soft) w.rej(new Error(m.error)); else w.res(m); } });
  c.on('exit', () => {
    if (child !== c) return;
    child = null;
    for (const w of waiting.values()) w.rej(new Error('The torrent was closed.'));
    waiting.clear();
  });
  return c;
}

const ask = (q, soft) => new Promise((res, rej) => {
  child = child || start();
  const n = ++count;
  waiting.set(n, { res, rej, soft });
  if (child.postMessage) child.postMessage({ n, ...q }); else child.send({ n, ...q }, () => {});
});

function shutdown() { const c = child; child = null; if (c) try { c.kill(); } catch { /* gone */ } }

const BAD = process.platform === 'win32' ? /[<>:"|?*\u0000-\u001f]/g : /\u0000/g;
/** a name out of a torrent as a part of a path: nothing that leads out of a folder or that the system does not allow */
const part = (s) => { const x = s.replace(BAD, '_').replace(process.platform === 'win32' ? /[. ]+$/ : /^$/, ''); return x === '' || x === '.' || x === '..' ? '_' : x; };

/** [{ path, size }] -> folders: Map('/' | '/sub' ...) -> [{ name, isDir, size, index }] */
function tree(files, name) {
  const split = files.map((f) => String(f.path).split(/[\\/]+/).filter(Boolean));
  const top = split.length && split.every((x) => x.length > 1 && x[0] === split[0][0]) ? 1 : 0; // everything is in one folder, named like the torrent: it is not shown
  const dirs = new Map([['/', []]]);
  split.forEach((x, index) => {
    const names = x.slice(top).map(part);
    if (!names.length) names.push(part(name || 'file'));
    if (/^(\.pad|_+padding_file_.*)$/i.test(names[0])) return; // filling between the files, without content
    let at = '/';
    names.forEach((n, i) => {
      const list = dirs.get(at), last = i === names.length - 1;
      if (!last) {
        if (!list.some((y) => y.isDir && y.name === n)) list.push({ name: n, isDir: true, size: -1 });
        at = (at === '/' ? '' : at) + '/' + n;
        if (!dirs.has(at)) dirs.set(at, []);
        return;
      }
      const ext = path.posix.extname(n);
      let free = n;
      for (let k = 2; list.some((y) => y.name.toLowerCase() === free.toLowerCase()); k++) free = `${n.slice(0, n.length - ext.length)} (${k})${ext}`;
      list.push({ name: free, isDir: false, size: files[index].size, index });
    });
  });
  return dirs;
}

const MAX_TORRENT = 32 * 1024 * 1024;
const readOnly = async () => { throw new Error('A torrent cannot be changed: files can only be played and copied out of it.'); };

class Torrentfs {
  constructor() { this.type = 'torrent'; this.base = 'torrent'; this.home = '/'; }

  /** file = a .torrent on this computer, or magnet = a magnet link; dir = an empty folder for what is fetched */
  async connect({ id, file, magnet, dir, wait }) {
    let source = String(magnet || '').trim();
    if (file) {
      if ((await fs.promises.stat(file)).size > MAX_TORRENT) throw new Error('This is not a torrent file.');
      source = new Uint8Array(await fs.promises.readFile(file));
      if (!process.versions.electron) source = { b64: Buffer.from(source).toString('base64') }; // (a plain child process gets JSON)
    } else if (!/^magnet:\?/i.test(source)) throw new Error('This is not a magnet link.');
    this.id = id;
    this.dir = dir;
    const r = await ask({ op: 'open', id, source, dir, wait });
    Object.assign(this, { name: r.name, hash: r.hash, made: r.made, url: `http://127.0.0.1:${r.port}/${r.token}/${encodeURIComponent(id)}/`, dirs: tree(r.files, r.name) });
  }

  find(p) {
    const i = p.lastIndexOf('/'), it = (this.dirs.get(p.slice(0, i) || '/') || []).find((x) => !x.isDir && x.name === p.slice(i + 1));
    if (!it) throw new Error('This file is not in the torrent.');
    return it;
  }

  async list(folder) {
    const l = this.dirs.get(folder || '/');
    if (!l) throw new Error('This folder is not in the torrent.');
    return l.map(({ name, isDir, size }) => ({ name, isDir, size, mtime: this.made }));
  }

  openDownload(p, range, { onReq } = {}) {
    return new Promise((resolve, reject) => {
      const r = http.get(this.url + this.find(p).index, { agent: false, headers: range ? { Range: range } : {} }, resolve);
      r.on('error', reject);
      if (onReq) onReq(r);
    });
  }

  async download(p, dest, { onData, onReq } = {}) {
    const res = await this.openDownload(p, '', { onReq });
    if (res.statusCode !== 200) { res.resume(); throw new Error('The torrent was closed.'); }
    await saveTo(res, dest, onData);
  }

  /** the beginning and the end of a file are fetched, so that a player can start. cool() ends the waiting */
  async warm(p) { return ask({ op: 'warm', id: this.id, index: this.find(p).index }); }
  cool() { return ask({ op: 'cool', id: this.id }); }
  status(p) { return ask({ op: 'status', id: this.id, index: this.find(p).index }, true); }

  async close() { if (child && this.id) await ask({ op: 'close', id: this.id }); }
  async logout() {
    await this.close().catch(() => {});
    if (this.dir) await fs.promises.rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
for (const k of ['mkdir', 'rename', 'remove', 'upload']) Torrentfs.prototype[k] = readOnly;

module.exports = { Torrentfs, tree, shutdown };
