'use strict';
// A small S3 in memory, as far as src/main/s3client.js uses it (path style: /bucket/key). It checks every signature with the code of the client, whose
// result is compared with the published example of Amazon in tests/s3.test.js.
//   const s = await s3server(); s.buckets: Map name -> Map key -> { data, time }; s.once(regex, { status, code, headers }) answers the next fitting "METHOD /path?query"
const http = require('http');
const { sign } = require('../../src/main/s3client');

async function s3server({ key = 'KEY', secret = 'se/cret+1', region = 'us-east-1' } = {}) {
  const s = { buckets: new Map(), log: [], page: 1000, uploads: new Map(), key, secret, region, noList: false };
  const traps = [];
  s.once = (re, answer) => traps.push({ re, answer });
  s.put = (bucket, name, data = '') => { if (!s.buckets.has(bucket)) s.buckets.set(bucket, new Map()); s.buckets.get(bucket).set(name, { data: Buffer.from(data), time: Date.UTC(2026, 0, 2, 3, 4, 5) }); };
  const x = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const server = http.createServer(async (req, res) => {
    const parts = [];
    try { for await (const c of req) parts.push(c); } catch { return; }
    const body = Buffer.concat(parts), u = new URL(req.url, s.url), q = u.searchParams, line = `${req.method} ${req.url}`;
    s.log.push(line);
    const send = (status, text = '', headers = {}) => { res.writeHead(status, { 'Content-Length': Buffer.byteLength(text), ...headers }); res.end(req.method === 'HEAD' ? undefined : text); };
    const fail = (status, code, more = '', headers) => send(status, `<?xml version="1.0"?><Error><Code>${code}</Code><Message>about ${code}</Message>${more}</Error>`, headers);
    const i = traps.findIndex((t) => t.re.test(line));
    if (i >= 0) { const [{ answer }] = traps.splice(i, 1); if (answer.cut) return req.socket.destroy(); return answer.text !== undefined ? send(answer.status, answer.text, answer.headers) : fail(answer.status, answer.code, answer.more, answer.headers); }
    // the signature
    const auth = /Credential=([^/]+)\/\d+\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=(\w+)/.exec(req.headers.authorization || '');
    if (!auth || auth[1] !== s.key) return fail(403, 'InvalidAccessKeyId');
    if (auth[2] !== s.region) return fail(400, 'AuthorizationHeaderMalformed', `<Region>${s.region}</Region>`);
    const t = req.headers['x-amz-date'], now = new Date(t.replace(/^(....)(..)(..)T(..)(..)(..)Z$/, '$1-$2-$3T$4:$5:$6Z')), signed = Object.fromEntries(auth[3].split(';').filter((h) => h !== 'host' && h !== 'x-amz-date').map((h) => [h, req.headers[h]]));
    if (sign({ method: req.method, host: req.headers.host, uri: u.pathname, query: [...q], headers: signed, region: s.region, key: s.key, secret: s.secret, now }).Authorization !== req.headers.authorization) return fail(403, 'SignatureDoesNotMatch');

    const [, name, ...rest] = u.pathname.split('/').map(decodeURIComponent), k = rest.join('/'), b = s.buckets.get(name);
    if (!name) return s.noList ? fail(403, 'AccessDenied') : send(200, `<R>${[...s.buckets.keys()].map((n) => `<Bucket><Name>${n}</Name><CreationDate>2026-01-02T03:04:05.000Z</CreationDate></Bucket>`).join('')}</R>`);
    if (!k) {
      if (req.method === 'PUT') { if (b) return fail(409, 'BucketAlreadyExists'); s.buckets.set(name, new Map()); return send(200); }
      if (!b) return fail(404, 'NoSuchBucket');
      if (req.method === 'DELETE') { if (b.size) return fail(409, 'BucketNotEmpty'); s.buckets.delete(name); return send(204); }
      if (req.method === 'HEAD') return send(200);
      const prefix = q.get('prefix') || '', d = q.get('delimiter'), seen = new Set(), all = [];
      for (const key of [...b.keys()].sort()) {
        if (!key.startsWith(prefix)) continue;
        const cut = d ? key.indexOf(d, prefix.length) : -1;
        if (cut < 0) all.push(`<Contents><Key>${encodeURIComponent(key)}</Key><Size>${b.get(key).data.length}</Size><LastModified>${new Date(b.get(key).time).toISOString()}</LastModified></Contents>`);
        else if (!seen.has(key.slice(0, cut + 1))) { seen.add(key.slice(0, cut + 1)); all.push(`<CommonPrefixes><Prefix>${encodeURIComponent(key.slice(0, cut + 1))}</Prefix></CommonPrefixes>`); }
      }
      const from = +q.get('continuation-token') || 0, n = Math.min(s.page, +q.get('max-keys') || 1000);
      return send(200, `<L><EncodingType>url</EncodingType>${all.slice(from, from + n).join('')}${all.length > from + n ? `<NextContinuationToken>${from + n}</NextContinuationToken>` : ''}</L>`);
    }
    if (!b) return fail(404, 'NoSuchBucket');
    if (q.has('uploads')) { const id = 'up' + (s.uploads.size + 1); s.uploads.set(id, []); return send(200, `<I><UploadId>${id}</UploadId></I>`); }
    if (q.has('uploadId')) {
      const up = s.uploads.get(q.get('uploadId'));
      if (req.method === 'PUT') { up[q.get('partNumber') - 1] = body; return send(200, '', { ETag: `"p${q.get('partNumber')}"` }); }
      s.uploads.delete(q.get('uploadId'));
      if (req.method === 'DELETE') return send(204);
      if ([...body.toString().matchAll(/<ETag>&quot;p(\d+)&quot;<\/ETag>/g)].length !== up.length) return fail(400, 'InvalidPart');
      b.set(k, { data: Buffer.concat(up), time: Date.now() });
      return send(200, '<R/>');
    }
    if (req.method === 'PUT') {
      const from = req.headers['x-amz-copy-source'];
      if (from) { const [, fb, ...f] = from.split('/').map(decodeURIComponent), o = s.buckets.get(fb).get(f.join('/')); if (!o) return fail(404, 'NoSuchKey'); b.set(k, { ...o }); return send(200, '<R/>'); }
      b.set(k, { data: body, time: Date.now() });
      return send(200);
    }
    if (req.method === 'DELETE') { b.delete(k); return send(204); }
    const o = b.get(k), r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (!o) return fail(404, 'NoSuchKey');
    if (!r) return send(200, o.data);
    const end = r[2] ? +r[2] : o.data.length - 1;
    return send(206, o.data.subarray(+r[1], end + 1), { 'Content-Range': `bytes ${r[1]}-${end}/${o.data.length}` });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${server.address().port}`;
  s.close = () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); };
  return s;
}
module.exports = { s3server };
