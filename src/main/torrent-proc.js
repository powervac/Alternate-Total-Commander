'use strict';
// The process that speaks BitTorrent (webtorrent), so that checking the pieces never freezes the window. torrent.js starts it and asks it: { n, op, ... } -> { n, ... } or { n, error }.
// The bytes of a file go over http on 127.0.0.1 (ranges, a random token), a piece that is not here yet is fetched first. A .torrent is only read when it is opened: other computers
// are asked when a file is played or copied, and left again when nothing was read for IDLE_MS.
const http = require('http');
const { Readable } = require('stream');

const port = process.parentPort; // (a utility process of Electron; the tests use a plain child process)
const say = (m) => (port ? port.postMessage(m) : process.send(m));
const IDLE_MS = +process.env.COMMANDER_TORRENT_IDLE || 120000;
const UPLOAD = 256 * 1024; // bytes per second that are given to others at most
const HEAD = 3 * 1024 * 1024, TAIL = 1024 * 1024; // what a player asks for first: the beginning, and the index at the end of many mp4 / mkv / avi files
const LOCAL = !!process.env.COMMANDER_TORRENT_LOCAL; // tests: nobody outside of this computer is asked

const all = new Map(); // id -> entry { id, dir, source, files, torrent, readers, warm, idle, error }
const token = require('crypto').randomBytes(16).toString('hex');
let client = null, web = null, libs = null;

const load = () => (libs = libs || Promise.all([import('webtorrent'), import('parse-torrent'), import('fs-chunk-store')]).then(([w, p, s]) => ({ WebTorrent: w.default, parse: p.default, Store: s.default })));

async function network() {
  const { WebTorrent } = await load();
  if (client) return client;
  client = new WebTorrent({ utp: false, natUpnp: false, natPmp: false, uploadLimit: UPLOAD, ...(LOCAL ? { dht: false, lsd: false, utPex: false } : {}) });
  client.on('error', () => { client = null; for (const e of all.values()) { e.error = e.error || 'The torrent was stopped by an error.'; e.torrent = null; } }); // (webtorrent is unusable after it; the next file starts a new one)
  return client;
}

/** the entry with the network on. Resolves when the pieces on the disk are known */
async function live(e) {
  clearTimeout(e.idle);
  if (!e.torrent) {
    const { Store } = await load(), c = await network();
    if (e.closed) throw new Error('The torrent was closed.');
    if (!e.torrent) {
      e.error = '';
      // the files are kept under their number: a name in a torrent can be anything, also "..\..\x" or one that Windows does not allow
      class Numbered extends Store { constructor(size, o) { super(size, { ...o, addUID: false, files: o.files.map((f, i) => ({ path: String(i), length: f.length, offset: f.offset })) }); } }
      const t = (e.torrent = c.add(e.source, { path: e.dir, store: Numbered, deselect: true }));
      e.ready = new Promise((res, rej) => {
        t.once('ready', res);
        t.once('error', (err) => { e.error = err.message || String(err); if (e.torrent === t) e.torrent = null; rej(new Error(e.error)); });
        t.once('close', () => rej(new Error('The torrent was closed.')));
      });
      e.ready.catch(() => {});
    }
  }
  return e.torrent;
}

const leave = (e) => { const t = e.torrent; e.torrent = null; if (t && !t.destroyed) return new Promise((res) => t.destroy({ destroyStore: false }, () => res())); };
/** nothing is read: after a while the other computers are left (what was fetched stays on the disk until the torrent is closed) */
function rest(e) {
  clearTimeout(e.idle);
  if (!e.readers && !e.warm) e.idle = setTimeout(() => leave(e), IDLE_MS);
}

async function open({ id, source, dir, wait = 90000 }) {
  if (source && source.b64) source = new Uint8Array(Buffer.from(source.b64, 'base64'));
  const { parse } = await load();
  let p;
  try { p = await parse(source); } catch (err) { throw new Error(typeof source === 'string' ? 'This is not a magnet link.' : 'The torrent file is damaged or of an unknown kind (' + err.message + ').'); }
  const e = { id, dir, source: p, files: p.files, name: p.name, readers: 0 };
  const old = all.get(id);
  if (old) await close({ id });
  all.set(id, e);
  try {
    if (!p.files) { // a magnet link has only the number of the torrent: the list of the files comes from the others
      e.source = source;
      const t = await live(e);
      let timer;
      await Promise.race([e.ready, new Promise((_ok, bad) => { timer = setTimeout(() => bad(new Error('Nobody who has this torrent answered. Try again later.')), wait); })]).finally(() => clearTimeout(timer));
      e.source = await parse(Buffer.from(t.torrentFile));
      e.files = e.source.files;
      e.name = e.source.name;
      rest(e);
    }
  } catch (err) { await close({ id }); throw err; }
  return { hash: e.source.infoHash, name: e.name, made: e.source.created ? +new Date(e.source.created) : 0, files: e.files.map((f) => ({ path: f.path, size: f.length })), port: await server(), token };
}

async function close({ id }) {
  const e = all.get(id);
  if (!e) return {};
  all.delete(id);
  e.closed = true;
  clearTimeout(e.idle);
  if (e.warm) e.warm.stop();
  for (const r of e.open || []) r.destroy();
  await leave(e);
  return {};
}

/** not more than n bytes: webtorrent takes the end 0 for "to the end of the file" */
async function* first(from, n) {
  for await (const c of from) { yield c.length > n ? c.subarray(0, n) : c; if ((n -= c.length) <= 0) return; }
}

/** the bytes start..end (both included) of a file, as they come */
async function read(e, index, start, end) {
  e.readers++;
  let gone = false;
  const done = () => { if (!gone) { gone = true; e.readers--; rest(e); } };
  try {
    const t = await live(e);
    await e.ready;
    const from = t.files[index][Symbol.asyncIterator]({ start, end }), s = Readable.from(first(from, end - start + 1), { objectMode: false });
    const ended = () => { s.destroy(new Error('The torrent was closed.')); };
    t.once('close', ended);
    s.on('error', () => {});
    s.on('close', () => { t.removeListener('close', ended); from.return().catch(() => {}); done(); });
    return s;
  } catch (err) { done(); throw err; }
}

/** waits until the parts that a player needs first are here. A second call for the same torrent ends the first one */
async function warm({ id, index }) {
  const e = all.get(id);
  if (!e) throw new Error('The torrent was closed.');
  if (e.warm) e.warm.stop();
  const size = e.files[index].length, streams = [];
  const me = (e.warm = { stopped: false, stop() { me.stopped = true; for (const s of streams) s.destroy(new Error('stopped')); } });
  const part = async (a, b) => {
    const s = await read(e, index, a, b);
    streams.push(s);
    if (me.stopped) s.destroy(new Error('stopped'));
    for await (const c of s) void c;
  };
  try {
    if (size) await Promise.all([part(0, Math.min(HEAD, size) - 1), ...(size > HEAD ? [part(Math.max(HEAD, size - TAIL), size - 1)] : [])]);
  } catch (err) { if (!me.stopped) throw new Error(e.error || err.message); } finally { if (e.warm === me) e.warm = null; rest(e); }
  return { stopped: me.stopped };
}

function status({ id, index }) {
  const e = all.get(id), t = e && e.torrent;
  if (!t || !t.ready) return { peers: 0, down: 0, up: 0, done: 0, error: (e && e.error) || '' };
  const f = t.files[index];
  return { peers: t.numPeers, down: Math.round(t.downloadSpeed), up: Math.round(t.uploadSpeed), done: f ? f.progress : 0, error: e.error || '' };
}

function server() {
  web = web || new Promise((resolve, reject) => {
    const s = http.createServer(async (req, res) => {
      const [, key, id, n] = req.url.split('/'), e = key === token && all.get(decodeURIComponent(id || '')), f = e && e.files[+n];
      if (!f) { res.writeHead(404); return res.end(); }
      const size = f.length, m = size > 0 && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      let from = 0, to = size - 1;
      if (m && m[1]) { from = +m[1]; if (m[2]) to = Math.min(to, +m[2]); } else if (m && m[2]) from = Math.max(0, size - +m[2]);
      if (m && from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(m ? 206 : 200, { 'Accept-Ranges': 'bytes', 'Content-Length': Math.max(0, to - from + 1), ...(m ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
      if (!size) return res.end();
      res.flushHeaders(); // the player knows at once that the file is there; the first piece can take a while
      e.open = e.open || new Set();
      e.open.add(res);
      let src = null;
      res.on('close', () => { e.open.delete(res); if (src) src.destroy(); });
      try {
        src = await read(e, +n, from, to);
        if (res.destroyed) return src.destroy();
        src.on('error', () => res.destroy());
        src.pipe(res);
      } catch { res.destroy(); }
    });
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => resolve(s.address().port));
  });
  return web;
}

const OPS = { open, close, warm, status, cool: ({ id }) => { const e = all.get(id); if (e && e.warm) e.warm.stop(); return {}; } };
(port || process).on('message', async (ev) => {
  const q = port ? ev.data : ev;
  try { say({ n: q.n, ...(await OPS[q.op](q)) }); } catch (err) { say({ n: q.n, error: (err && err.message) || String(err) }); }
});
if (!port) process.on('disconnect', () => process.exit(0));
process.on('uncaughtException', (err) => console.error('[torrent]', err)); // a strange answer of another computer must not end the film
process.on('unhandledRejection', (err) => console.error('[torrent]', err));
