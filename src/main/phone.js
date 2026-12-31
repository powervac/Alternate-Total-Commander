'use strict';
// Phones, tablets and cameras on a USB cable (MTP). Same interface as the other remote clients (rem.type 'phone'), so the remote panel works unchanged.
// Windows: a small helper program of our own (phone/PhoneHelper.cs) talks to the phone through Windows Portable Devices. It does one
// thing after the other, as MTP demands, reads and writes the files of this computer itself, and ends when nobody has used it for a minute.
// Mac: the same kind of helper in C (phone/PhoneHelper.c), which speaks MTP itself: macOS has nothing for it.
// Linux: phonelinux.js answers the same questions through GVfs.
// A phone cannot give a part of a file in a useful way: for the player a file is copied to a temporary folder first.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Readable } = require('stream');

const IDLE = 60000;
const onLinux = () => !process.env.COMMANDER_PHONE_HELPER && (process.platform === 'linux' || !!process.env.COMMANDER_GIO);

/** the helper: part of the installed program; a run from the source folder compiles it. COMMANDER_PHONE_HELPER: a script that plays a phone (tests) */
function command() {
  const fake = process.env.COMMANDER_PHONE_HELPER;
  if (fake) return { file: process.execPath, args: [fake], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  const mac = process.platform === 'darwin';
  if (!mac && process.platform !== 'win32') return null;
  return { file: __dirname.includes('app.asar') ? path.join(process.resourcesPath, mac ? 'PhoneHelper' : 'PhoneHelper.exe') : require('../../tools/make-shellmenu').build(mac ? 'phonemac' : 'phone'), args: [] };
}

let proc = null;
let buf = '';
let count = 0;
let idle = null;
const waiting = new Map(); // number of the question -> { resolve, reject, onData }

function stop() {
  clearTimeout(idle);
  const p = proc;
  proc = null;
  if (p) { p.stdin.end(); p.unref(); }
}

function start() {
  const c = command();
  if (!c) throw new Error('Phones on a USB cable work only on Windows, macOS and Linux.');
  buf = '';
  const mine = spawn(c.file, c.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: c.env });
  proc = mine;
  mine.stdout.setEncoding('utf8');
  mine.stdout.on('data', (d) => {
    if (proc !== mine) return;
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      const w = waiting.get(j.n);
      if (!w) continue;
      if (j.got !== undefined) { if (w.onData) w.onData(j.got); continue; }
      waiting.delete(j.n);
      if (j.error) w.reject(Object.assign(new Error(j.error), { code: j.code })); else w.resolve(j);
    }
  });
  const ended = (e) => {
    if (proc !== mine) return;
    proc = null;
    for (const w of waiting.values()) w.reject(new Error('The phone helper stopped' + (e && e.message ? ': ' + e.message : '.')));
    waiting.clear();
  };
  mine.on('exit', () => ended());
  mine.on('error', ended);
  mine.stdin.on('error', () => {}); // (it ended while something was written: 'exit' tells the rest)
}

/** one question to the helper; onReq gets an object whose destroy() cancels a copy */
function ask(q, { onData, onReq } = {}) {
  if (onLinux()) return require('./phonelinux').ask(q, { onData, onReq });
  clearTimeout(idle);
  return new Promise((resolve, reject) => {
    if (!proc) start();
    const n = ++count;
    waiting.set(n, { resolve, reject, onData });
    const mine = proc;
    mine.stdin.write(JSON.stringify({ n, ...q }) + '\n');
    if (onReq) onReq({ destroy: () => { if (waiting.has(n) && proc === mine) mine.stdin.write(JSON.stringify({ n: ++count, op: 'cancel', target: n }) + '\n'); } });
  }).finally(() => {
    clearTimeout(idle);
    if (!waiting.size) { idle = setTimeout(stop, IDLE); idle.unref(); }
  });
}

/** -> [{ id, name }] the phones that are plugged in */
async function devices() {
  if (!process.env.COMMANDER_PHONE_HELPER && !onLinux() && !['win32', 'darwin'].includes(process.platform)) return [];
  return (await ask({ op: 'devices' })).devices;
}

class Phonefs {
  constructor() { this.type = 'phone'; }

  async connect({ device }) {
    this.device = device;
    const roots = await this.list('/');
    if (!roots.length) throw new Error('The phone shows no files. Unlock it and choose "File transfer" (MTP) for USB on it, then try again.');
    this.base = device;
    this.home = roots.length === 1 ? '/' + roots[0].name : '/'; // only the memory of the phone, no card: go straight into it
  }

  ask(op, q, opts) { return ask({ op, device: this.device, ...q }, opts); }
  async list(folder) { return (await this.ask('list', { path: folder || '/' })).items; }
  async mkdir(parent, name) { await this.ask('mkdir', { path: parent, name }); }
  async rename(p, name) { await this.ask('rename', { path: p, name }); }
  async remove(paths) { for (const p of paths) await this.ask('delete', { path: p }); }
  async download(remotePath, dest, opts) { await this.ask('download', { path: remotePath, file: path.resolve(dest) }, opts); }
  async upload(localFile, destFolder, name, overwrite, opts) { await this.ask('upload', { path: destFolder, file: path.resolve(localFile), name, overwrite: !!overwrite }, opts); }

  /** for the local streaming proxy: the file is copied once and then read from this computer, with ranges */
  async openDownload(remotePath, range) {
    if (!this.copy || this.copy.path !== remotePath) {
      this.dropCopy();
      const copy = { path: remotePath, dir: await fs.promises.mkdtemp(path.join(os.tmpdir(), 'commander-phone-')) };
      copy.file = path.join(copy.dir, 'file');
      copy.ready = this.download(remotePath, copy.file, { onReq: (r) => { copy.req = r; } });
      this.copy = copy;
      copy.ready.catch(() => { if (this.copy === copy) this.dropCopy(); });
    }
    const { file, ready } = this.copy;
    await ready;
    const total = (await fs.promises.stat(file)).size;
    const m = total > 0 && /^bytes=(\d*)-(\d*)$/.exec(range || '');
    let from = 0, to = total - 1;
    if (m && m[1]) { from = +m[1]; if (m[2]) to = Math.min(to, +m[2]); } else if (m && m[2]) from = Math.max(0, total - +m[2]);
    const bad = m && from > to;
    const s = total === 0 || bad ? Readable.from([]) : fs.createReadStream(file, { start: from, end: to });
    s.statusCode = bad ? 416 : m && (m[1] || m[2]) ? 206 : 200;
    s.headers = { 'content-length': String(bad ? 0 : to - from + 1) };
    if (bad) s.headers['content-range'] = `bytes */${total}`; else if (s.statusCode === 206) s.headers['content-range'] = `bytes ${from}-${to}/${total}`;
    return s;
  }

  dropCopy() {
    const c = this.copy;
    this.copy = null;
    if (!c) return;
    if (c.req) c.req.destroy();
    c.ready.catch(() => {}).then(() => fs.promises.rm(c.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })).catch(() => {});
  }

  async logout() {
    this.dropCopy();
    if (proc || onLinux()) await this.ask('close').catch(() => {});
  }
}

module.exports = { Phonefs, devices, stop };
