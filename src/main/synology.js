'use strict';
// Minimal Synology DSM "File Station" Web API client (DSM 6 / 7) with QuickConnect address resolving.
// Uses only Node's http/https so it can stream big files, report progress and be cancelled.

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PassThrough } = require('stream');

class SynoError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const AUTH_ERRORS = {
  400: 'Wrong user name or password',
  401: 'Account is disabled',
  402: 'Permission denied',
  403: '2-step verification code is required',
  404: 'The 2-step verification code is wrong',
  406: '2-step verification is enforced for this account',
  407: 'This IP address is blocked',
  408: 'The password has expired',
  409: 'The password has expired',
  410: 'The password must be changed first',
};
const COMMON_ERRORS = {
  100: 'Unknown error',
  101: 'Invalid parameter',
  102: 'The API does not exist',
  103: 'The method does not exist',
  104: 'The API version is not supported',
  105: 'No permission',
  106: 'Session timed out',
  107: 'Session interrupted by a duplicate login',
  119: 'Session not found',
  400: 'Invalid parameter or file operation error',
  401: 'Unknown error of the file operation',
  402: 'System is too busy',
  403: 'Invalid user for the file operation',
  407: 'Operation not permitted',
  408: 'No such file or directory',
  409: 'Non-supported file system',
  410: 'Failed to connect to a network file system',
  411: 'Read-only file system',
  412: 'Filename too long',
  413: 'Disk quota exceeded',
  414: 'File or folder already exists',
  415: 'Disk is full',
  416: 'No such folder or file',
  418: 'Not allowed to access this file or folder',
};

const WRITE_BUFFER = 4 * 1024 * 1024; // how much of a download may wait for the disk

/** low level request: resolves with the IncomingMessage */
function open(urlStr, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || undefined,
        path: u.pathname + u.search,
        method: opts.method || 'GET',
        headers: opts.headers || {},
        rejectUnauthorized: !opts.insecure,
        timeout: opts.timeout || 20000,
        agent: false,
      },
      resolve
    );
    req.on('timeout', () => req.destroy(new Error('Connection timed out')));
    req.on('error', reject);
    if (opts.onReq) opts.onReq(req);
    if (opts.body && typeof opts.body.pipe === 'function') { opts.body.once('error', (e) => req.destroy(e)); opts.body.pipe(req); }
    else req.end(opts.body || undefined);
  });
}

async function readBody(res, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let n = 0;
  for await (const c of res) {
    n += c.length;
    if (n > limit) throw new Error('Response is too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** GET/POST returning parsed JSON, follows redirects (the QuickConnect relay may redirect) */
async function jsonRequest(urlStr, opts = {}, hops = 0) {
  const res = await open(urlStr, opts);
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
    res.resume();
    const next = new URL(res.headers.location, urlStr).toString();
    return jsonRequest(next, res.statusCode === 303 ? { ...opts, method: 'GET', body: null } : opts, hops + 1);
  }
  const buf = await readBody(res);
  let data;
  try {
    data = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error(`Not a Synology API response (HTTP ${res.statusCode})`);
  }
  return { data, url: urlStr };
}

const form = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v)))
    .join('&');

class Syno {
  constructor() {
    this.base = '';
    this.sid = '';
    this.insecure = false;
    this.apis = {};
    this.creds = null; // kept in memory only, for transparent re-login
  }

  /**
   * candidate base URLs for what the user typed, each with the way it goes: 'lan' (the NAS in the same network: full speed),
   * 'direct' (over the internet straight to the NAS) or 'relay' (through the QuickConnect servers: slow, the last choice).
   * The list is in the order of preference.
   */
  static async candidates(input) {
    let s = String(input || '').trim();
    if (!s) throw new Error('Enter the address of the NAS');
    const lists = { lan: [], direct: [], relay: [] };
    const seen = new Set();
    let ezid = ''; // md5 of the NAS's server id: the NAS answers it on /webman/pingpong.cgi
    const add = (route, url, extra) => { if (url && !seen.has(url)) { seen.add(url); lists[route].push({ url, route, ...extra }); } };
    const hasScheme = /^https?:\/\//i.test(s);
    let u;
    try {
      u = new URL(hasScheme ? s : 'https://' + s);
    } catch {
      throw new Error('The address is not valid');
    }
    const host = u.hostname.toLowerCase();
    const qcId = /^[a-z0-9_-]+$/i.test(s.replace(/\/.*$/, '')) && !s.includes('.') ? s.replace(/\/.*$/, '') : host.endsWith('.quickconnect.to') && !host.endsWith('.direct.quickconnect.to') ? host.split('.')[0] : '';
    if (qcId) {
      // ask the QuickConnect servers where the NAS really is
      try {
        const region = host.endsWith('.quickconnect.to') && host.split('.').length >= 4 ? host.split('.')[1] : '';
        const servers = ['https://global.quickconnect.to/Serv.php', region ? `https://${region}.quickconnect.to/Serv.php` : ''].filter(Boolean);
        for (const srv of servers) {
          const body = JSON.stringify({ version: 1, command: 'get_server_info', stop_when_error: false, stop_when_success: false, id: 'dsm_portal_https', serverID: qcId, is_gofile: false });
          let r;
          try {
            r = await Syno.fetchJson(srv, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, body, timeout: 8000 });
          } catch { continue; }
          const d = r.data || {};
          const server = d.server || {};
          const service = d.service || {};
          const smart = d.smartdns || {};
          const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter((x) => typeof x === 'string' && x && x !== 'NULL');
          if (server.serverID) ezid = require('crypto').createHash('md5').update(String(server.serverID)).digest('hex');
          const ips = (server.interface || []).map((x) => x && x.ip).filter(Boolean);
          const inner = [service.port, 5001].filter((p, k, a) => p && a.indexOf(p) === k); // the ports inside the home network
          const outer = [service.ext_port, service.port, 5001].filter((p, k, a) => p && a.indexOf(p) === k);
          // local network: first the *.direct.quickconnect.to names (their certificate is valid), then the bare addresses
          for (const h of [...list(smart.lan), ...list(smart.lanv4)]) for (const p of inner) add('lan', `https://${h}:${p}`);
          for (const ip of ips) for (const p of inner) add(Syno.isLocal(ip) ? 'lan' : 'direct', `https://${Syno.urlHost(ip)}:${p}`, Syno.isLocal(ip) ? { ip: true } : {});
          // over the internet, straight to the NAS
          const outside = [...list(smart.external), ...list(smart.host), ...list(server.ddns), ...list(server.fqdn), ...list(server.external && server.external.ip)];
          for (const h of outside) for (const p of outer) add('direct', `https://${Syno.urlHost(h)}:${p}`);
          if (ips.length || outside.length) break;
        }
      } catch { /* the relay may still work */ }
      // the QuickConnect address itself (relay / redirect)
      add('relay', host.endsWith('.quickconnect.to') ? `https://${host}` : `https://${qcId}.quickconnect.to`);
    } else if (hasScheme || u.port) {
      add(Syno.isLocal(host) ? 'lan' : 'direct', u.origin);
    } else {
      const route = Syno.isLocal(host) ? 'lan' : 'direct';
      add(route, `https://${host}:5001`);
      add(route, `http://${host}:5000`);
      add(route, `https://${host}`);
    }
    const out = [...lists.lan, ...lists.direct, ...lists.relay];
    out.ezid = ezid;
    return out;
  }

  /** an address of a home or office network */
  static isLocal(h) {
    const x = String(h || '').replace(/^\[|\]$/g, '').toLowerCase();
    if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x) && /^[\d.]+$/.test(x)) return true;
    if (/^(f[cd][0-9a-f]{2}:|fe80:|::1$)/.test(x)) return true;
    return /\.(local|lan|home\.arpa)$/.test(x) || /^(\d+-){3}\d+\.[a-z0-9-]+\.direct\.quickconnect\.to$/.test(x) && Syno.isLocal(x.split('.')[0].replace(/-/g, '.'));
  }

  /** "no route to host" at once for an address in the own network: what macOS answers when the program may not use the local network */
  static isBlocked(text) { return /EHOSTUNREACH|ENETUNREACH/.test(String(text)); }

  static urlHost(h) { return String(h).includes(':') && !String(h).startsWith('[') ? `[${h}]` : String(h); }

  async probe(base, timeout = 9000) {
    const q = 'api=SYNO.API.Info&version=1&method=query&query=all';
    const { data, url } = await Syno.fetchJson(`${base}/webapi/query.cgi?${q}`, { insecure: this.insecure, timeout });
    if (!data.success) throw new Error('DSM did not answer the API info request');
    // after a redirect the real address of the NAS is the final one
    return { apis: data.data, base: new URL(url).origin };
  }

  /**
   * the first candidate that answers, in the order of preference. The candidates of one route are asked at the same time (addresses that do not
   * exist here must not add up their waiting times). Only this harmless question is asked: the password goes to the chosen address alone.
   */
  async findBase(cands) {
    const wait = { lan: 3000, direct: 6000, relay: 12000 };
    let lastErr = null;
    const lanErrors = []; // why the addresses of the local network did not work: told to the user when another way is taken
    this.lanFailed = null;
    for (const route of ['lan', 'direct', 'relay']) {
      const group = cands.filter((c) => c.route === route);
      const tries = group.map(async (c) => {
        // a bare local address with an unchecked certificate: only when the box there says that it is this NAS (the same address may be another device elsewhere)
        if (c.ip && this.insecure && cands.ezid) {
          const p = await Syno.fetchJson(`${c.url}/webman/pingpong.cgi?action=cors&quickconnect=true`, { insecure: true, timeout: wait[route] });
          if (!p.data || p.data.ezid !== cands.ezid) throw new Error('Another device answers at ' + c.url);
        }
        return { ...(await this.probe(c.url, wait[route])), route };
      });
      tries.forEach((p) => p.catch(() => {}));
      for (let i = 0; i < tries.length; i++) {
        try {
          const found = await tries[i];
          if (route !== 'lan' && lanErrors.length) this.lanFailed = { errors: lanErrors, blocked: lanErrors.some((x) => Syno.isBlocked(x)) };
          return found;
        } catch (e) {
          lastErr = e;
          const line = `${group[i].url}: ${e.code ? e.code + ' ' : ''}${e.message}`;
          if (route === 'lan') lanErrors.push(line);
          if (global.devlog) global.devlog('synology', `${route} failed - ${line}`);
        }
      }
    }
    throw new Error('Cannot reach the NAS' + (lastErr ? ': ' + lastErr.message : '') + (cands.length ? `\nTried: ${cands.slice(0, 5).map((c) => c.url).join(', ')}` : ''));
  }

  async connect({ url, user, pass, otp, insecure }) {
    this.insecure = !!insecure;
    const cands = await Syno.candidates(url);
    if (global.devlog) global.devlog('synology', 'addresses to try: ' + cands.map((c) => `${c.route} ${c.url}`).join(' , '));
    const info = await this.findBase(cands);
    this.apis = info.apis;
    this.base = info.base;
    this.route = info.route;
    if (global.devlog) global.devlog('synology', `connected through ${info.route}: ${info.base}`);
    this.creds = { user, pass };
    await this.login(otp);
    return { base: this.base, route: this.route, lanFailed: this.lanFailed };
  }

  async login(otp) {
    const { user, pass } = this.creds;
    const v = Math.min(6, (this.apis['SYNO.API.Auth'] || {}).maxVersion || 3);
    const p = { api: 'SYNO.API.Auth', version: v, method: 'login', account: user, passwd: pass, session: 'FileStation', format: 'sid' };
    if (otp) p.otp_code = String(otp).trim();
    const r = await this.rawCall('SYNO.API.Auth', p, false);
    if (!r.success) {
      const c = r.error && r.error.code;
      throw new SynoError(AUTH_ERRORS[c] || COMMON_ERRORS[c] || `Login failed (code ${c})`, c);
    }
    this.sid = r.data.sid;
  }

  async rawCall(apiName, params, withSid = true) {
    const info = this.apis[apiName] || {};
    const p = info.path || 'entry.cgi';
    const body = form(params);
    const url = `${this.base}/webapi/${p}` + (withSid && this.sid ? `?_sid=${encodeURIComponent(this.sid)}` : '');
    const { data } = await jsonRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
      body,
      insecure: this.insecure,
    });
    return data;
  }

  /** call an API; one transparent re-login when the session is gone */
  async call(apiName, method, params = {}, version = 2, retry = true) {
    const max = (this.apis[apiName] || {}).maxVersion || version;
    let r;
    // the NAS or the QuickConnect relay now and then answers 502 / 503 / 504 for a single request: try again a couple of times
    for (let attempt = 0; ; attempt++) {
      try {
        r = await this.rawCall(apiName, { api: apiName, version: Math.min(version, max), method, ...params });
        break;
      } catch (e) {
        if (attempt >= 2 || !/HTTP 50[234]/.test(String(e && e.message))) throw e;
        await new Promise((res) => setTimeout(res, 1000 * (attempt + 1)));
      }
    }
    if (r.success) return r.data;
    const c = r.error && r.error.code;
    if (retry && [106, 107, 119].includes(c) && this.creds) {
      await this.login();
      return this.call(apiName, method, params, version, false);
    }
    throw new SynoError(COMMON_ERRORS[c] || `DSM error ${c}`, c);
  }

  // ------------------------------------------------------------ File Station
  async list(folder) {
    if (!folder || folder === '/') {
      const d = await this.call('SYNO.FileStation.List', 'list_share', { offset: 0, limit: 1000, additional: ['time'] }, 2);
      return (d.shares || []).map((s) => ({ name: s.name, isDir: true, size: -1, mtime: ((s.additional && s.additional.time && s.additional.time.mtime) || 0) * 1000 }));
    }
    const out = [];
    for (let offset = 0; ; ) {
      const d = await this.call('SYNO.FileStation.List', 'list', { folder_path: folder, offset, limit: 1000, sort_by: 'name', sort_direction: 'asc', additional: ['size', 'time'] }, 2);
      const files = d.files || [];
      for (const f of files) {
        const a = f.additional || {};
        out.push({ name: f.name, isDir: !!f.isdir, size: f.isdir ? -1 : a.size || 0, mtime: ((a.time && a.time.mtime) || 0) * 1000 });
      }
      offset += files.length;
      if (!files.length || offset >= (d.total || 0)) break;
    }
    return out;
  }

  async mkdir(parent, name) {
    await this.call('SYNO.FileStation.CreateFolder', 'create', { folder_path: [parent], name: [name], force_parent: true }, 2);
  }

  async rename(p, newName) {
    await this.call('SYNO.FileStation.Rename', 'rename', { path: [p], name: [newName] }, 2);
  }

  async remove(paths) {
    const api = 'SYNO.FileStation.Delete';
    if (((this.apis[api] || {}).maxVersion || 1) < 2) {
      await this.call(api, 'delete', { path: paths, recursive: true }, 1);
      return;
    }
    // version 2 works as a background task (start, then ask for the status): no long blocking request that a relay may cut with a 502
    const t = await this.call(api, 'start', { path: paths, recursive: true }, 2);
    if (!t || !t.taskid) return;
    const until = Date.now() + 15 * 60 * 1000;
    for (;;) {
      const d = await this.call(api, 'status', { taskid: t.taskid }, 2);
      if (d && d.finished) {
        if (d.errors && d.errors.length) throw new Error('Cannot delete: ' + (d.errors[0].path || '') + (d.errors[0].code ? ` (DSM error ${d.errors[0].code})` : ''));
        return;
      }
      if (Date.now() > until) throw new Error('Deleting takes too long, it continues on the NAS');
      await new Promise((res) => setTimeout(res, 400));
    }
  }

  /** stream a remote file to a local path; onData(n) per chunk; onReq(req) to be able to cancel */
  async download(remotePath, dest, { onData, onReq } = {}) {
    const run = async (retry) => {
      const body = form({ api: 'SYNO.FileStation.Download', version: Math.min(2, (this.apis['SYNO.FileStation.Download'] || {}).maxVersion || 2), method: 'download', path: [remotePath], mode: 'download' });
      const p = (this.apis['SYNO.FileStation.Download'] || {}).path || 'entry.cgi';
      const res = await open(`${this.base}/webapi/${p}?_sid=${encodeURIComponent(this.sid)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
        body,
        insecure: this.insecure,
        timeout: 30000,
        onReq,
      });
      if (res.statusCode !== 200) { res.resume(); throw new SynoError(`HTTP ${res.statusCode}`, res.statusCode); }
      if (/json/i.test(res.headers['content-type'] || '')) {
        const j = JSON.parse((await readBody(res)).toString('utf8'));
        const c = j.error && j.error.code;
        if (retry && [106, 107, 119].includes(c) && this.creds) { await this.login(); return run(false); }
        throw new SynoError(COMMON_ERRORS[c] || `DSM error ${c}`, c);
      }
      // what the connection is like, for the developer log: a slow download can be told apart (the way, the cipher, the pieces, the disk)
      const sock = res.socket || {};
      const cipher = sock.getCipher ? `${sock.getProtocol() || ''} ${(sock.getCipher() || {}).name || ''}`.trim() : 'not encrypted';
      const via = `${sock.localAddress || '?'} -> ${sock.remoteAddress || '?'}:${sock.remotePort || '?'} (${this.route || 'route unknown'}, ${cipher})`;
      if (global.devlog) global.devlog('synology', `download starts: ${remotePath}  ${via}`);
      const began = Date.now();
      let bytes = 0, pieces = 0, waits = 0, waited = 0, since = 0;
      await new Promise((resolve, reject) => {
        // A big buffer in front of the disk. With the default one (16 KB) the reading from the network stopped after almost every piece
        // until that piece was written - over HTTPS a piece is 16 KB. Measured on this code: 2 to 3 times faster over HTTPS.
        const ws = fs.createWriteStream(dest, { highWaterMark: WRITE_BUFFER });
        res.on('data', (c) => { bytes += c.length; pieces++; if (onData) onData(c.length); });
        res.on('pause', () => { if (!since) { since = Date.now(); waits++; } });
        res.on('resume', () => { if (since) { waited += Date.now() - since; since = 0; } });
        res.on('error', (e) => { ws.destroy(); reject(e); });
        res.on('aborted', () => { ws.destroy(); reject(new Error('Download was interrupted')); });
        ws.on('error', reject);
        ws.on('close', resolve);
        res.pipe(ws);
      });
      if (global.devlog) {
        const sec = Math.max(0.001, (Date.now() - began) / 1000);
        global.devlog('synology', `download done: ${Math.round(bytes / 1024)} KB in ${sec.toFixed(1)} s = ${Math.round(bytes / 1024 / sec)} KB/s, ${pieces} pieces of ${Math.round(bytes / 1024 / Math.max(1, pieces))} KB, waited for the disk ${waits} times, ${(waited / 1000).toFixed(1)} s`);
      }
    };
    return run(true);
  }

  /** the thumbnail that File Station makes (images, videos, documents) -> Buffer, or null */
  async thumbnail(remotePath, retry = true) {
    const info = this.apis['SYNO.FileStation.Thumb'];
    if (!info) return null;
    const body = form({ api: 'SYNO.FileStation.Thumb', version: Math.min(2, info.maxVersion || 1), method: 'get', path: remotePath, size: 'medium' });
    const res = await open(`${this.base}/webapi/${info.path || 'entry.cgi'}?_sid=${encodeURIComponent(this.sid)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
      body,
      insecure: this.insecure,
      timeout: 30000,
    });
    if (res.statusCode !== 200) { res.resume(); return null; }
    if (/json/i.test(res.headers['content-type'] || '')) {
      const j = JSON.parse((await readBody(res)).toString('utf8'));
      const c = j.error && j.error.code;
      if (retry && [106, 107, 119].includes(c) && this.creds) { await this.login(); return this.thumbnail(remotePath, false); }
      return null; // no thumbnail for this file
    }
    return readBody(res, 8 * 1024 * 1024);
  }

  /** open a remote file for streaming (video player): returns the response, honours an HTTP Range header */
  async openDownload(remotePath, range, retry = true) {
    const info = this.apis['SYNO.FileStation.Download'] || {};
    const qs = form({ api: 'SYNO.FileStation.Download', version: Math.min(2, info.maxVersion || 2), method: 'download', path: [remotePath], mode: 'open', _sid: this.sid });
    const headers = range ? { Range: range } : {};
    const res = await open(`${this.base}/webapi/${info.path || 'entry.cgi'}?${qs}`, { headers, insecure: this.insecure, timeout: 30000 });
    if (/json/i.test(res.headers['content-type'] || '')) {
      const j = JSON.parse((await readBody(res)).toString('utf8'));
      const c = j.error && j.error.code;
      if (retry && [106, 107, 119].includes(c) && this.creds) { await this.login(); return this.openDownload(remotePath, range, false); }
      throw new SynoError(COMMON_ERRORS[c] || `DSM error ${c}`, c);
    }
    if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); throw new SynoError(`HTTP ${res.statusCode}`, res.statusCode); }
    return res;
  }

  /** upload one local file into the remote folder `destFolder` */
  async upload(localFile, destFolder, name, overwrite, { onData, onReq } = {}) {
    const st = await fs.promises.stat(localFile);
    const boundary = '----CommanderBoundary' + crypto.randomBytes(8).toString('hex');
    const field = (n, v) => `--${boundary}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`;
    const safeName = name.replace(/["\r\n]/g, '_');
    const head = Buffer.from(
      field('path', destFolder) + field('create_parents', 'true') + field('overwrite', overwrite ? 'true' : 'false') +
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      'utf8'
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const body = new PassThrough();
    body.write(head);
    const rs = fs.createReadStream(localFile);
    rs.on('data', (c) => onData && onData(c.length));
    rs.on('error', (e) => body.destroy(e));
    rs.on('end', () => body.end(tail));
    rs.pipe(body, { end: false });
    const v = Math.min(2, (this.apis['SYNO.FileStation.Upload'] || {}).maxVersion || 2);
    const p = (this.apis['SYNO.FileStation.Upload'] || {}).path || 'entry.cgi';
    const res = await open(`${this.base}/webapi/${p}?api=SYNO.FileStation.Upload&version=${v}&method=upload&_sid=${encodeURIComponent(this.sid)}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': head.length + st.size + tail.length },
      body,
      insecure: this.insecure,
      timeout: 120000,
      onReq,
    });
    const text = (await readBody(res)).toString('utf8');
    let j;
    try { j = JSON.parse(text); } catch { throw new SynoError(`HTTP ${res.statusCode}`, res.statusCode); } // the error page of a relay or a proxy
    if (!j.success) {
      const c = j.error && j.error.code;
      throw new SynoError(COMMON_ERRORS[c] || `DSM error ${c}`, c);
    }
  }

  async logout() {
    try {
      if (this.sid) await this.rawCall('SYNO.API.Auth', { api: 'SYNO.API.Auth', version: 1, method: 'logout', session: 'FileStation' });
    } catch { /* ignore */ }
    this.sid = '';
    this.creds = null;
  }
}

Syno.fetchJson = jsonRequest; // (the tests put their own here)

module.exports = { Syno, SynoError };
