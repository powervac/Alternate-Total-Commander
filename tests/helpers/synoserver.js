'use strict';
// A small Synology NAS in memory: the File Station calls that src/main/synology.js uses.
//   const s = await synoServer(); s.files: Map path -> { dir, data }; s.url; s.log = all calls ("API method")
//   s.wait = 200: every answer comes after so many milliseconds
//   s.slow = true: a download and an upload begin and do not end
//   s.once(/regex/, answer) answers the next call that fits: { error: code } | { status, body, type } | { cut: true }
const http = require('http');

async function synoServer({ apis = {}, otp = '' } = {}) {
  const s = { files: new Map([['/home', { dir: true }]]), log: [], sids: new Set(), logins: 0, page: 1000, deleteRounds: 1 };
  const traps = [];
  let tasks = 0;
  s.once = (re, answer) => traps.push({ re, answer });
  s.put = (p, data) => s.files.set(p, data === undefined ? { dir: true } : { data: Buffer.from(data) });
  s.apis = { 'SYNO.API.Auth': { path: 'auth.cgi', maxVersion: 7 }, ...Object.fromEntries(['List', 'CreateFolder', 'Rename', 'Delete', 'Download', 'Upload', 'Thumb'].map((n) => ['SYNO.FileStation.' + n, { path: 'entry.cgi', maxVersion: 2 }])), ...apis };
  const server = http.createServer(async (req, res) => {
    if (s.slow && /multipart/.test(req.headers['content-type'] || '')) return; // never reads it to the end
    const parts = [];
    try { for await (const c of req) parts.push(c); } catch { return; } // the client went away
    const body = Buffer.concat(parts);
    const u = new URL(req.url, 'http://x');
    const q = Object.fromEntries([...u.searchParams, ...(/form-urlencoded/.test(req.headers['content-type'] || '') ? new URLSearchParams(body.toString()) : [])]);
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const ok = (data = {}) => json({ success: true, data });
    const bad = (code) => json({ success: false, error: { code } });
    const line = `${q.api} ${q.method}`;
    s.log.push(line);
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    const i = traps.findIndex((t) => t.re.test(line));
    if (i >= 0) {
      const [{ answer: a }] = traps.splice(i, 1);
      if (a.error !== undefined) return bad(a.error);
      if (a.cut) { res.writeHead(200, { 'Content-Length': 100 }); res.write('part'); return setTimeout(() => req.socket.destroy(), 20); }
      res.writeHead(a.status || 200, { 'Content-Type': a.type || 'text/html', ...a.headers });
      return res.end(a.body || '');
    }
    if (q.api === 'SYNO.API.Info') return ok(s.apis);
    if (q.api === 'SYNO.API.Auth') {
      if (q.method === 'logout') { s.sids.delete(q._sid); return ok(); }
      if (q.account !== 'user' || q.passwd !== 'secret') return bad(400);
      if (otp && !q.otp_code) return bad(403);
      if (otp && q.otp_code !== otp) return bad(404);
      const sid = 'sid' + ++s.logins;
      s.sids.add(sid);
      return ok({ sid });
    }
    if (!s.sids.has(q._sid)) return bad(119);
    const one = (v) => { try { const x = JSON.parse(v); return Array.isArray(x) ? x[0] : x; } catch { return v; } };
    const kids = (dir) => [...s.files].filter(([p]) => p.startsWith(dir + '/') && !p.slice(dir.length + 1).includes('/'));
    const p = one(q.path);
    switch (line.replace('SYNO.FileStation.', '')) {
      case 'List list_share': return ok({ shares: [...s.files].filter(([k]) => k.lastIndexOf('/') === 0).map(([k], n) => ({ name: k.slice(1), ...(n ? {} : { additional: { time: { mtime: 1000 } } }) })) });
      case 'List list': {
        const f = s.files.get(q.folder_path);
        if (!f || !f.dir) return bad(408);
        const all = kids(q.folder_path).map(([k, v]) => ({ name: k.split('/').pop(), isdir: !!v.dir, ...(v.dir ? {} : { additional: { size: v.data.length, time: { mtime: 2000 } } }) }));
        return ok({ total: all.length, files: all.slice(+q.offset, +q.offset + s.page) });
      }
      case 'CreateFolder create': s.put(one(q.folder_path) + '/' + one(q.name)); return ok();
      case 'Rename rename': {
        const to = p.slice(0, p.lastIndexOf('/') + 1) + one(q.name);
        if (!s.files.has(p)) return bad(408);
        for (const [k, v] of [...s.files]) if (k === p || k.startsWith(p + '/')) { s.files.delete(k); s.files.set(to + k.slice(p.length), v); }
        return ok();
      }
      case 'Delete delete': case 'Delete start': for (const d of JSON.parse(q.path)) for (const k of [...s.files.keys()]) if (k === d || k.startsWith(d + '/')) s.files.delete(k); s.rounds = s.deleteRounds; return ok({ taskid: 't' + ++tasks });
      case 'Delete status': return ok({ finished: s.rounds-- <= 0 });
      case 'Thumb get': case 'Download download': {
        const f = s.files.get(p);
        if (!f || f.dir) return bad(408);
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        const from = m ? +m[1] : 0, to = m && m[2] ? +m[2] + 1 : f.data.length;
        res.writeHead(m ? 206 : 200, { 'Content-Type': 'application/octet-stream', 'Content-Length': to - from, ...(m ? { 'Content-Range': `bytes ${from}-${to - 1}/${f.data.length}` } : {}) });
        if (s.slow) return res.write(f.data.subarray(0, 1 << 20)); // the rest never comes
        return res.end(f.data.subarray(from, to));
      }
      case 'Upload upload': {
        const t = body.toString('latin1');
        const f = (n) => Buffer.from(new RegExp(`name="${n}"\r\n\r\n([^\r]*)\r\n`).exec(t)[1], 'latin1').toString();
        const m = /filename="([^"]*)"[^]*?\r\n\r\n/.exec(t);
        const target = f('path') + '/' + Buffer.from(m[1], 'latin1').toString();
        if (s.files.has(target) && f('overwrite') !== 'true') return bad(414);
        s.files.set(target, { data: body.subarray(m.index + m[0].length, t.lastIndexOf('\r\n--')) });
        return ok();
      }
      default: return bad(103);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${server.address().port}`;
  s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}
module.exports = { synoServer };
