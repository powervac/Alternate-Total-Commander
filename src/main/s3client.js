'use strict';
// Amazon S3 and services that speak the same language (Backblaze B2, Wasabi, Cloudflare R2, MinIO, DigitalOcean, Yandex ...). Same interface as the other
// remote clients (rem.type 's3'). '/' = the buckets, '/bucket/dir/file' = the key "dir/file" in it. S3 has no folders: a folder is the common start of keys,
// an empty one is a key of 0 bytes that ends with "/". Requests are signed with AWS Signature Version 4.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { request, readAll, saveTo, ioError } = require('./cloud');
const { explain } = require('./davclient');

const posix = path.posix;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const tag = (t, name) => { const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(t); return m ? unxml(m[1]) : ''; };
const tags = (t, name) => [...t.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]);

/** the headers of a signed request. query = [[name, value], ...]; headers get x-amz-date and the login. now = for the tests */
function sign({ method, host, uri, query = [], headers = {}, region, key, secret, now = new Date() }) {
  const date = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = date.slice(0, 8);
  const all = { ...headers, host, 'x-amz-date': date };
  if (!all['x-amz-content-sha256']) all['x-amz-content-sha256'] = 'UNSIGNED-PAYLOAD';
  const names = Object.keys(all).map((h) => h.toLowerCase()).sort(), low = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const q = query.map(([k, v]) => [enc(k), enc(String(v))]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((x) => x.join('=')).join('&');
  const canonical = [method, uri, q, ...names.map((n) => `${n}:${low[n]}`), '', names.join(';'), low['x-amz-content-sha256']].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const k = hmac(hmac(hmac(hmac('AWS4' + secret, day), region), 's3'), 'aws4_request');
  const signature = crypto.createHmac('sha256', k).update(['AWS4-HMAC-SHA256', date, scope, hash(canonical)].join('\n')).digest('hex');
  delete all.host;
  return { ...all, Authorization: `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`, query: q };
}

/** the region that stands in the address of a service: s3.eu-west-1.amazonaws.com, s3.us-west-004.backblazeb2.com, fra1.digitaloceanspaces.com */
function regionOfHost(host) {
  const m = /^s3[.-]([a-z0-9-]+)\.(?:amazonaws\.com|backblazeb2\.com|wasabisys\.com|scw\.cloud)/i.exec(host) || /^([a-z0-9-]+)\.digitaloceanspaces\.com$/i.exec(host);
  return m ? m[1].toLowerCase() : /\.r2\.cloudflarestorage\.com$/i.test(host) ? 'auto' : /yandexcloud\.net$/i.test(host) ? 'ru-central1' : '';
}

const PART = 16 * 1024 * 1024;

class S3fs {
  constructor() {
    this.type = 's3';
    this.home = '/';
    this.regions = new Map(); // bucket -> region (Amazon)
    this.partSize = PART;
  }

  /** opts: { url ('' = Amazon), user (access key ID), pass (secret key), region ('' = found), bucket ('name' or 'name/folder', needed when the key may not list the buckets), insecure } */
  async connect({ url, user, pass, region, bucket, insecure, timeout }) {
    let u = null;
    if (String(url || '').trim()) {
      try { u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim()); } catch { throw new Error('The address is not valid. Example: https://s3.eu-central-003.backblazeb2.com (empty = Amazon)'); }
    }
    this.amazon = !u || /(^|\.)amazonaws\.com$/i.test(u.hostname);
    this.u = u;
    this.key = String(user || '').trim();
    this.secret = String(pass || '').trim();
    if (!this.key || !this.secret) throw new Error('Enter the access key ID and the secret key.');
    this.region = String(region || '').trim() || (u && regionOfHost(u.hostname)) || 'us-east-1';
    this.insecure = !!insecure;
    this.timeoutMs = +timeout > 0 ? +timeout : 60000;
    this.base = this.amazon ? 'Amazon S3' : u.host;
    this.home = '/' + String(bucket || '').split(/[\\/]+/).filter(Boolean).join('/');
    this.only = this.home.split('/')[1] || '';
    try {
      if (this.only) await this.keys(this.home, { max: 1 }); else await this.list('/');
    } catch (e) {
      if (e.code === 'AccessDenied' && !this.only) throw new Error('This key may not list the buckets. Enter the name of the bucket.');
      throw explain(e);
    }
    return { home: this.home };
  }

  // ------------------------------------------------------------ requests
  split(p) {
    const parts = String(p || '/').split('/').filter(Boolean);
    return { bucket: parts[0] || '', key: parts.slice(1).join('/') };
  }

  async regionOf(bucket) {
    if (!bucket || !this.amazon) return this.region;
    if (!this.regions.has(bucket)) {
      const r = await this.send('HEAD', bucket, '', { region: this.region }); // Amazon tells the region of a bucket also when it refuses
      r.resume();
      this.regions.set(bucket, r.headers['x-amz-bucket-region'] || this.region);
    }
    return this.regions.get(bucket);
  }

  /** one signed request -> the response stream */
  async send(method, bucket, key, { query = [], headers = {}, body = null, region, onReq } = {}) {
    const reg = region || (await this.regionOf(bucket));
    let origin, uri = '/' + key.split('/').map(enc).join('/');
    if (this.amazon) {
      const cn = /^cn-/.test(reg) ? '.cn' : '', plain = !bucket || bucket.includes('.'); // the certificate of Amazon does not cover names with a dot
      origin = `https://${plain ? '' : bucket + '.'}s3.${reg}.amazonaws.com${cn}`;
      if (plain && bucket) uri = '/' + enc(bucket) + uri;
    } else {
      origin = this.u.origin;
      uri = this.u.pathname.replace(/\/+$/, '') + (bucket ? '/' + enc(bucket) + uri : '/');
    }
    const s = sign({ method, host: new URL(origin).host, uri, query, headers, region: reg, key: this.key, secret: this.secret });
    const q = s.query;
    delete s.query;
    return request(origin + uri + (q ? '?' + q : ''), { method, headers: s, body, timeout: this.timeoutMs, onReq, insecure: this.insecure });
  }

  /** a request whose whole answer is needed -> { status, headers, text } */
  async ask(method, bucket, key, opts = {}, ok = [200, 204]) {
    let res = await this.send(method, bucket, key, opts), text = (await readAll(res)).toString('utf8');
    const other = tag(text, 'Region') || (opts.again ? '' : res.headers['x-amz-bucket-region']);
    if ((res.statusCode === 301 || res.statusCode === 400) && other && !opts.again && !(opts.body && opts.body.pipe)) { // the service tells its region
      if (this.amazon && bucket) this.regions.set(bucket, other); else this.region = other;
      return this.ask(method, bucket, key, { ...opts, again: true }, ok);
    }
    if (!ok.includes(res.statusCode) || /^\s*(<\?xml[^>]*>)?\s*<Error>/.test(text)) throw s3Error(res.statusCode, text);
    return { status: res.statusCode, headers: res.headers, text };
  }

  // ------------------------------------------------------------ files
  /** what lies under a path. deep = every key below it, else one level: { files: [{ key, size, mtime }], dirs: [key] } */
  async keys(p, { deep = false, max = 0 } = {}) {
    const { bucket, key } = this.split(p), prefix = key ? key + '/' : '', files = [], dirs = [];
    for (let next = ''; ;) {
      const query = [['list-type', 2], ['encoding-type', 'url'], ['prefix', prefix], ...(deep ? [] : [['delimiter', '/']]), ...(max ? [['max-keys', max]] : []), ...(next ? [['continuation-token', next]] : [])];
      const { text } = await this.ask('GET', bucket, '', { query });
      const coded = tag(text, 'EncodingType') === 'url', name = (s) => (coded ? decodeURIComponent(s.replace(/\+/g, ' ')) : s);
      for (const c of tags(text, 'Contents')) files.push({ key: name(tag(c, 'Key')), size: +tag(c, 'Size') || 0, mtime: Date.parse(tag(c, 'LastModified')) || 0 });
      for (const c of tags(text, 'CommonPrefixes')) dirs.push(name(tag(c, 'Prefix')));
      const more = tag(text, 'NextContinuationToken');
      if (max || !more || more === next) break;
      next = more;
    }
    return { files, dirs, prefix, bucket };
  }

  async list(folder) {
    if (!this.split(folder).bucket) {
      try {
        const { text } = await this.ask('GET', '', '');
        return tags(text, 'Bucket').map((b) => ({ name: tag(b, 'Name'), isDir: true, size: -1, mtime: Date.parse(tag(b, 'CreationDate')) || 0 }));
      } catch (e) {
        if (this.only && e.code === 'AccessDenied') return [{ name: this.only, isDir: true, size: -1, mtime: 0 }];
        throw e;
      }
    }
    const { files, dirs, prefix } = await this.keys(folder), out = [];
    for (const d of dirs) { const name = d.slice(prefix.length).replace(/\/$/, ''); if (name) out.push({ name, isDir: true, size: -1, mtime: 0 }); }
    for (const f of files) { const name = f.key.slice(prefix.length); if (name) out.push({ name, isDir: false, size: f.size, mtime: f.mtime }); } // '' = the mark of the folder itself
    return out;
  }

  async head(p) {
    const { bucket, key } = this.split(p), r = await this.send('HEAD', bucket, key);
    r.resume();
    if (r.statusCode === 404) return null;
    if (r.statusCode !== 200) throw s3Error(r.statusCode, '');
    return { size: +r.headers['content-length'] || 0 };
  }

  /** is there a file or a folder with this path? */
  async exists(p) {
    if (await this.head(p)) return true;
    const { files, dirs } = await this.keys(p, { max: 1 });
    return files.length + dirs.length > 0;
  }

  async mkdir(parent, name) {
    const { bucket, key } = this.split(posix.join(parent || '/', name));
    if (key) return void (await this.ask('PUT', bucket, key + '/', { headers: { 'Content-Length': 0 } }));
    const place = this.amazon && this.region !== 'us-east-1' ? `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${xml(this.region)}</LocationConstraint></CreateBucketConfiguration>` : '';
    await this.ask('PUT', bucket, '', { region: this.region, body: place, headers: { 'Content-Length': Buffer.byteLength(place) } });
    this.regions.set(bucket, this.region);
  }

  async copy(bucket, from, to) {
    await this.ask('PUT', bucket, to, { headers: { 'x-amz-copy-source': '/' + enc(bucket) + '/' + from.split('/').map(enc).join('/'), 'Content-Length': 0 } });
  }

  /** S3 cannot rename: a copy with the new name, and only when everything is copied are the old keys deleted */
  async rename(p, newName) {
    const { bucket, key } = this.split(p);
    if (!key) throw new Error('A bucket cannot be renamed.');
    const to = posix.join(posix.dirname(key), newName).replace(/^\.\//, '');
    if (to === key) return;
    if (await this.exists('/' + bucket + '/' + to)) throw new Error('already exists');
    const one = await this.head(p), below = (await this.keys(p, { deep: true })).files.map((f) => f.key), all = one ? [key, ...below] : below;
    if (!all.length) throw s3Error(404, '');
    await each(all, (k) => this.copy(bucket, k, to + k.slice(key.length)));
    await each(all, (k) => this.ask('DELETE', bucket, k));
  }

  /** a folder with everything in it; a bucket only when it is empty */
  async remove(paths) {
    for (const p of paths) {
      const { bucket, key } = this.split(p);
      if (!key) { await this.ask('DELETE', bucket, ''); this.regions.delete(bucket); continue; }
      const below = (await this.keys(p, { deep: true })).files.map((f) => f.key);
      await each([...below, key], (k) => this.ask('DELETE', bucket, k)); // deleting a key that is not there is no error
    }
  }

  async get(remotePath, { range, onReq } = {}) {
    const { bucket, key } = this.split(remotePath);
    const res = await this.send('GET', bucket, key, { headers: range ? { Range: range } : {}, onReq });
    if (res.statusCode !== 200 && res.statusCode !== 206) throw s3Error(res.statusCode, (await readAll(res)).toString('utf8'));
    return res;
  }

  async download(remotePath, dest, { onData, onReq } = {}) {
    const res = await this.get(remotePath, { onReq });
    try { await saveTo(res, dest, onData); } catch (e) { try { fs.unlinkSync(dest); } catch { /* not created */ } throw e; }
  }

  async upload(localFile, destFolder, name, overwrite, { onData, onReq } = {}) {
    const target = posix.join(destFolder || '/', name), { bucket, key } = this.split(target);
    if (!key) throw new Error('Open a bucket first: files cannot lie beside the buckets.');
    if (!overwrite && (await this.head(target))) throw new Error('already exists');
    const st = await fs.promises.stat(localFile);
    let stopped = false;
    const watch = onReq && ((req) => onReq({ destroy: () => { stopped = true; req.destroy(); } }));
    if (st.size <= this.partSize * 4) {
      const body = fs.createReadStream(localFile);
      body.on('data', (c) => onData && onData(c.length));
      await this.ask('PUT', bucket, key, { body, headers: { 'Content-Length': st.size }, onReq: watch });
      return;
    }
    // a big file goes in parts; a part that fails is sent again
    const size = Math.max(this.partSize, Math.ceil(st.size / 9000)), id = tag((await this.ask('POST', bucket, key, { query: [['uploads', '']], headers: { 'Content-Length': 0 } })).text, 'UploadId'), done = [];
    if (!id) throw new Error('The service did not start the upload.');
    const fh = await fs.promises.open(localFile, 'r');
    try {
      for (let at = 0, n = 1; at < st.size; at += size, n++) {
        const buf = Buffer.alloc(Math.min(size, st.size - at));
        if ((await fh.read(buf, 0, buf.length, at)).bytesRead !== buf.length) throw new Error('The file changed while it was read.');
        for (let tries = 1; ; tries++) {
          if (stopped) throw new Error('Cancelled'); // also when it was between two parts
          try {
            const r = await this.ask('PUT', bucket, key, { query: [['partNumber', n], ['uploadId', id]], body: buf, headers: { 'Content-Length': buf.length }, onReq: watch });
            done.push(`<Part><PartNumber>${n}</PartNumber><ETag>${xml(r.headers.etag || '')}</ETag></Part>`);
            break;
          } catch (e) {
            if (stopped || tries >= 3 || (e.status >= 400 && e.status < 500)) throw e;
          }
        }
        if (onData) onData(buf.length);
      }
      const body = `<CompleteMultipartUpload xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${done.join('')}</CompleteMultipartUpload>`;
      await this.ask('POST', bucket, key, { query: [['uploadId', id]], body, headers: { 'Content-Length': Buffer.byteLength(body), 'Content-Type': 'application/xml' } });
    } catch (e) {
      await this.ask('DELETE', bucket, key, { query: [['uploadId', id]] }).catch(() => {}); // parts of an unfinished upload cost money
      throw e;
    } finally { await fh.close(); }
  }

  /** for the local streaming proxy (video / audio) */
  openDownload(remotePath, range) { return this.get(remotePath, { range }); }

  async logout() { this.key = this.secret = ''; }
}

/** eight at a time; the first error ends it */
async function each(list, work) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(8, list.length) }, async () => { while (i < list.length) await work(list[i++]); }));
}

function s3Error(status, text) {
  const code = tag(text, 'Code'), say = {
    InvalidAccessKeyId: 'Login failed: the access key ID is unknown.', SignatureDoesNotMatch: 'Login failed: wrong secret key.', NoSuchBucket: 'There is no bucket with this name.', NoSuchKey: 'Not found (404).',
    AccessDenied: 'Access denied: this key has no permission for it.', BucketNotEmpty: 'The bucket is not empty: delete what is in it first.', BucketAlreadyExists: 'This name is taken: the names of buckets are shared by everybody.',
    RequestTimeTooSkewed: 'The clock of this computer is wrong: the service refuses it.', InvalidBucketName: 'A bucket needs a name of 3 to 63 small letters, digits and hyphens.', EntityTooLarge: 'The file is too large for this service.',
  }[code] || (status === 404 ? 'Not found (404).' : status === 403 ? 'Access denied: this key has no permission for it.' : `The server answered ${status}` + (tag(text, 'Message') ? ': ' + tag(text, 'Message') : ''));
  return Object.assign(ioError(say, status), { code: code || (status === 403 ? 'AccessDenied' : '') });
}

module.exports = { S3fs, sign, regionOfHost };
