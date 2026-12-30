'use strict';
// A small Dropbox and a small Google Drive in memory, as far as src/main/cloud.js uses them. No real service is ever asked.
//   const s = await cloudServer(); s.env() -> the variables that lead cloud.js here
//   s.dbx: Map path -> { dir, data } ; s.drive: Map id -> { id, name, mimeType, parents, data ... }
//   s.once(regex, { status, body, headers }) answers the next request whose "METHOD /path" fits; s.log = all requests
const http = require('http');

const FOLDER = 'application/vnd.google-apps.folder';
const parent = (p) => p.slice(0, p.lastIndexOf('/'));

async function cloudServer() {
  const s = { dbx: new Map(), drive: new Map(), log: [], tokens: 0, code: 'the-code', refresh: 'refresh-1', expires: 14400, page: 1000 };
  const traps = [];
  const sessions = new Map();
  let ids = 0;
  s.once = (re, answer) => traps.push({ re, answer });
  s.gfile = (name, data, more = {}) => { const id = 'id' + ++ids; s.drive.set(id, { id, name, mimeType: data === null ? FOLDER : 'text/plain', parents: ['root'], data: data === null ? null : Buffer.from(data), modifiedTime: '2020-01-02T03:04:05Z', ...more }); return id; };

  const server = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts);
    const u = new URL(req.url, s.url);
    const p = u.pathname;
    const line = `${req.method} ${p}`;
    s.log.push({ line, query: u.searchParams, headers: req.headers, body });
    const send = (status, data, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data)); };
    const i = traps.findIndex((t) => t.re.test(line));
    if (i >= 0) { const [{ answer }] = traps.splice(i, 1); if (answer.cut) { res.writeHead(200, { 'Content-Length': 100 }); res.write('part'); return setTimeout(() => req.socket.destroy(), 20); } return send(answer.status, answer.body === undefined ? '' : answer.body, answer.headers); }
    const slice = (data) => {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (!m) return send(200, data, { 'Content-Length': data.length });
      const end = m[2] ? +m[2] : data.length - 1;
      return send(206, data.subarray(+m[1], end + 1), { 'Content-Range': `bytes ${m[1]}-${end}/${data.length}` });
    };

    if (/token$/.test(p)) {
      const f = new URLSearchParams(body.toString());
      if (f.get('grant_type') === 'authorization_code' ? f.get('code') !== s.code : f.get('refresh_token') !== s.refresh) return send(400, { error: 'invalid_grant', error_description: 'wrong code' });
      return send(200, { access_token: 'access-' + ++s.tokens, expires_in: s.expires, ...(f.get('grant_type') === 'authorization_code' ? { refresh_token: s.refresh } : {}) });
    }
    if (p.startsWith('/link/')) return slice(s.dbx.get(decodeURIComponent(p.slice(5))).data);
    if (p === '/thumb' && req.headers.authorization) return send(200, Buffer.from('thumb ' + u.search));
    if (req.headers.authorization !== 'Bearer access-' + s.tokens && !p.startsWith('/session/')) return send(401, {});

    // ------------------------------------------------ Dropbox
    if (p.startsWith('/2/')) {
      const a = JSON.parse(req.headers['dropbox-api-arg'] || (body.length ? body.toString() : '{}'));
      const miss = () => send(409, { error_summary: 'path/not_found/..' });
      const put = (path, data) => { for (let q = parent(path); q; q = parent(q)) if (!s.dbx.has(q)) s.dbx.set(q, { dir: true }); s.dbx.set(path, { data }); };
      const entry = ([k, v]) => ({ '.tag': v.gone ? 'deleted' : v.dir ? 'folder' : 'file', name: k.slice(k.lastIndexOf('/') + 1), ...(v.data ? { size: v.data.length, server_modified: '2020-01-02T03:04:05Z' } : {}) });
      const listing = (path, from) => { const all = [...s.dbx].filter(([k]) => parent(k) === path).map(entry); return { entries: all.slice(from, from + s.page), has_more: all.length > from + s.page, cursor: JSON.stringify([path, from + s.page]) }; };
      switch (p.slice(3)) {
        case 'users/get_current_account': return send(200, { email: 'me@example.com' });
        case 'files/list_folder': return a.path && !(s.dbx.get(a.path) || {}).dir ? miss() : send(200, listing(a.path, 0));
        case 'files/list_folder/continue': return send(200, listing(...JSON.parse(a.cursor)));
        case 'files/create_folder_v2': if (s.dbx.has(a.path)) return send(409, { error_summary: 'path/conflict/folder/' }); s.dbx.set(a.path, { dir: true }); return send(200, {});
        case 'files/move_v2': if (!s.dbx.has(a.from_path)) return miss(); for (const [k, v] of [...s.dbx]) if (k === a.from_path || k.startsWith(a.from_path + '/')) { s.dbx.delete(k); s.dbx.set(a.to_path + k.slice(a.from_path.length), v); } return send(200, {});
        case 'files/delete_v2': if (!s.dbx.has(a.path)) return miss(); for (const k of [...s.dbx.keys()]) if (k === a.path || k.startsWith(a.path + '/')) s.dbx.delete(k); return send(200, {});
        case 'files/get_temporary_link': return s.dbx.has(a.path) ? send(200, { link: `${s.url}/link${encodeURI(a.path)}` }) : miss();
        case 'files/download': return s.dbx.has(a.path) ? send(200, s.dbx.get(a.path).data) : miss();
        case 'files/get_thumbnail_v2': return /\.jpg$/.test(a.resource.path) ? send(200, Buffer.from('thumb')) : send(409, {});
        case 'files/upload': if (a.mode === 'add' && s.dbx.has(a.path)) return send(409, { error_summary: 'path/conflict/file/' }); put(a.path, body); return send(200, {});
        case 'files/upload_session/start': sessions.set('s1', [body]); return send(200, { session_id: 's1' });
        case 'files/upload_session/append_v2': case 'files/upload_session/finish': {
          const got = sessions.get(a.cursor.session_id);
          if (a.cursor.offset !== got.reduce((n, b) => n + b.length, 0)) return send(409, { error_summary: 'incorrect_offset' });
          got.push(body);
          if (a.commit) put(a.commit.path, Buffer.concat(got));
          return send(200, {});
        }
        default: return send(404, 'no such call');
      }
    }

    // ------------------------------------------------ Google Drive
    if (p === '/drive/v3/about') return send(200, { user: { emailAddress: 'me@example.com' } });
    if (p === '/drive/v3/files' && req.method === 'GET') {
      const all = [...s.drive.values()].filter((f) => !f.trashed && f.parents.includes(/'([^']+)' in parents/.exec(u.searchParams.get('q'))[1]));
      const from = +(u.searchParams.get('pageToken') || 0);
      return send(200, { files: all.slice(from, from + s.page).map(({ data, ...f }) => ({ ...f, ...(data ? { size: String(data.length) } : {}) })), ...(all.length > from + s.page ? { nextPageToken: String(from + s.page) } : {}) });
    }
    if (p === '/drive/v3/files' && req.method === 'POST') { const j = JSON.parse(body.toString()); return send(200, { id: s.gfile(j.name, null, { mimeType: j.mimeType, parents: j.parents }) }); }
    let m = /^\/drive\/v3\/files\/([^/]+)(\/export)?$/.exec(p);
    if (m) {
      const f = s.drive.get(m[1]);
      if (!f) return send(404, { error: { message: 'File not found' } });
      if (req.method === 'PATCH') { Object.assign(f, JSON.parse(body.toString())); return send(200, { id: f.id }); }
      return m[2] ? send(200, 'exported as ' + u.searchParams.get('mimeType')) : slice(f.data);
    }
    m = /^\/upload\/drive\/v3\/files(?:\/(.+))?$/.exec(p);
    if (m) { const j = JSON.parse(body.toString()); const id = m[1] || s.gfile(j.name, '', { parents: j.parents }); sessions.set(id, []); return send(200, {}, { location: `${s.url}/session/${id}` }); }
    m = /^\/session\/(.+)$/.exec(p);
    if (m) {
      const got = sessions.get(m[1]);
      got.push(body);
      const [, end, total] = /(?:-(\d+)|\*)\/(\d+)$/.exec(req.headers['content-range']);
      if (total !== '0' && +end + 1 < +total) return send(308, '');
      s.drive.get(m[1]).data = Buffer.concat(got);
      return send(200, { id: m[1] });
    }
    return send(404, 'nothing here');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${server.address().port}`;
  s.env = () => ({ COMMANDER_DBX_API: s.url, COMMANDER_DBX_CONTENT: s.url, COMMANDER_DBX_AUTH: s.url + '/dbx-auth', COMMANDER_GDRIVE_API: s.url, COMMANDER_GOOGLE_TOKEN: s.url + '/token', COMMANDER_GOOGLE_AUTH: s.url + '/google-auth' });
  s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}
module.exports = { cloudServer, FOLDER };
