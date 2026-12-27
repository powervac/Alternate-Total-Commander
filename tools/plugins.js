'use strict';
// Builds the plugins of plugins/<id>/ into dist-plugins/ (zip files + catalog.json) and writes src/main/plugin-index.json.
//   node tools/plugins.js              build everything
//   node tools/plugins.js nes ejs      only these (the catalog needs all of them, so it is written only by a full build)
//   node tools/plugins.js --pin        write the SHA-256 of the downloaded parts into plugin.json (after a "fetch" list was changed)
//   node tools/plugins.js --index      only src/main/plugin-index.json
//   node tools/plugins.js --upload     build and put everything on the site (server settings: see tools/release.js)
// The emulators are not in the repository: "fetch" in plugin.json lists where every part comes from, with its checksum. The downloads are kept in
// dist-plugins/cache. An entry with "unzip" is a zip or a .tar.xz / .tar.gz: the files under that folder of it go to "to", without those in "skip"; "system" says for
// which system of a native plugin it is (one zip per system: <id>-<version>-<system>.zip). Files beside plugin.json go into the zip as they are. The version in plugin.json must be raised by hand for every change.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const yazl = require('yazl');
const yauzl = require('yauzl');
const { manifestProblem } = require('../src/main/plugins');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'plugins');
const OUT = path.join(ROOT, 'dist-plugins');
const CACHE = path.join(OUT, 'cache');
const INDEX = path.join(ROOT, 'src', 'main', 'plugin-index.json');
const BUILD_ONLY = ['fetch', 'append', 'share']; // fields the program does not need
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const log = (...a) => console.log('[plugins]', ...a);

const ids = () => fs.readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const read = (id) => JSON.parse(fs.readFileSync(path.join(SRC, id, 'plugin.json'), 'utf8'));
const publicPart = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !BUILD_ONLY.includes(k)));

/** the short list inside the program */
function makeIndex(list) {
  const keep = ['id', 'name', 'version', 'ext', 'menuExt', 'magic', 'sizes', 'folders', 'dosPrograms', 'native', 'format', 'hidden', 'license', 'source'];
  return list.map((m) => Object.fromEntries(keep.filter((k) => m[k] !== undefined).map((k) => [k, m[k]])));
}
const indexText = () => JSON.stringify(makeIndex(ids().map(read)), null, 1) + '\n';

const cacheOf = (f) => path.join(CACHE, sha(f.url).slice(0, 24));
async function part(f, pin) {
  const file = cacheOf(f);
  if (!fs.existsSync(file)) {
    const r = await fetch(f.url, { headers: { 'User-Agent': 'Commander-plugins-build' }, signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error(`${f.url}: HTTP ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(file + '.part', b);
    fs.renameSync(file + '.part', file);
  }
  const data = fs.readFileSync(file);
  if (pin) f.sha256 = sha(data);
  else if (f.sha256 !== sha(data)) throw new Error(`${f.url}: the checksum is not the one in plugin.json (${f.sha256 ? 'the file has changed' : 'none yet, run with --pin'})`);
  return data;
}

function ownFiles(dir, rel = '') {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ownFiles(dir, rel + e.name + '/') : [rel + e.name])).filter((f) => f !== 'plugin.json' && !f.startsWith('rom/')); // rom/ = sources of basic.rom
}

/** the files of a zip under the folder "unzip" -> [[name, data]] */
function unzipped(buf, f) {
  return new Promise((resolve, reject) => yauzl.fromBuffer(buf, { lazyEntries: true }, (err, zip) => {
    if (err) return reject(err);
    const out = [];
    zip.on('error', reject);
    zip.on('end', () => (out.length ? resolve(out) : reject(new Error(`${f.url}: nothing under ${f.unzip}`))));
    zip.on('entry', (en) => {
      const rel = en.fileName.startsWith(f.unzip) ? en.fileName.slice(f.unzip.length) : '';
      if (!rel || rel.endsWith('/') || (f.skip || []).some((s) => rel === s || (s.endsWith('/') && rel.startsWith(s)))) return zip.readEntry();
      zip.openReadStream(en, async (e, rs) => {
        if (e) return reject(e);
        const parts = [];
        try { for await (const c of rs) parts.push(c); } catch (x) { return reject(x); }
        out.push([f.to + rel, Buffer.concat(parts)]);
        zip.readEntry();
      });
    });
    zip.readEntry();
  }));
}

/** the same for a .tar.xz / .tar.gz */
function untarred(f) {
  const { path7za } = require('7zip-bin');
  if (process.platform !== 'win32') fs.chmodSync(path7za, 0o755);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-tar-'));
  const x = (file, to) => { const r = spawnSync(path7za, ['x', '-y', '-o' + to, file], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${f.url}: ${r.stderr || r.error}`); };
  try {
    x(cacheOf(f), path.join(tmp, 'a'));
    x(path.join(tmp, 'a', fs.readdirSync(path.join(tmp, 'a'))[0]), path.join(tmp, 'b'));
    const root = path.join(tmp, 'b', f.unzip);
    // "._name" (attributes, from the tar of macOS) and "PaxHeader/" (tar headers, unpacked by 7za as files) would break the signature of a bundle
    const list = ownFiles(root).filter((rel) => !path.posix.basename(rel).startsWith('._') && !rel.split('/').includes('PaxHeader') && !(f.skip || []).some((s) => rel === s || (s.endsWith('/') && rel.startsWith(s))));
    return list.map((rel) => {
      if (fs.lstatSync(path.join(root, rel)).isSymbolicLink()) throw new Error(`${f.url}: ${rel} is a link, a plugin cannot hold links`);
      return [f.to + rel, fs.readFileSync(path.join(root, rel))];
    });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function build(id, pin) {
  fs.mkdirSync(CACHE, { recursive: true });
  const m = read(id);
  if (m.id !== id) throw new Error(`plugins/${id}: the id in plugin.json is ${m.id}`);
  const bad = manifestProblem(m);
  if (bad) throw new Error(`plugins/${id}: ${bad}`);
  const got = await Promise.all((m.fetch || []).map(async (f) => { const d = await part(f, pin); return { system: f.system, files: f.unzip ? (/\.tar\.[gx]z$/.test(f.url) ? untarred(f) : await unzipped(d, f)) : [[f.to, d]] }; }));
  if (pin) {
    const text = fs.readFileSync(path.join(SRC, id, 'plugin.json'), 'utf8').replace(/\{ "url": "([^"]+)", "to": "([^"]+)"(?:, "sha256": "[^"]*")?((?:, [^}]*)?) \}/g, (x, url, to, rest) => `{ "url": "${url}", "to": "${to}", "sha256": "${m.fetch.find((f) => f.url === url).sha256}"${rest} }`);
    fs.writeFileSync(path.join(SRC, id, 'plugin.json'), text);
  }
  if (!m.native) return { ...publicPart(m), ...(await pack(id, m, got.flatMap((g) => g.files), `${id}-${m.version}.zip`)) };
  const out = {};
  for (const [system, { exe }] of Object.entries(m.native)) {
    const list = got.filter((g) => !g.system || g.system === system).flatMap((g) => g.files);
    if (!list.some(([n]) => n === exe)) throw new Error(`plugins/${id}: ${exe} for ${system} is missing`);
    const p = await pack(id, m, list, `${id}-${m.version}-${system}.zip`);
    const same = Object.values(out).find((x) => x.sha256 === p.sha256); // one program for both kinds of Mac: one file on the site
    if (same) fs.rmSync(path.join(OUT, p.file));
    out[system] = same || p;
  }
  return { ...publicPart(m), files: out };
}

async function pack(id, m, list, file) {
  const files = new Map([['plugin.json', Buffer.from(JSON.stringify(publicPart(m), null, 1))], ...list]);
  for (const f of m.share || []) files.set(f, fs.readFileSync(path.join(SRC, f))); // the parts that several plugins have in common
  for (const f of ownFiles(path.join(SRC, id))) files.set(f, fs.readFileSync(path.join(SRC, id, f)));
  for (const [f, text] of Object.entries(m.append || {})) files.set(f, Buffer.concat([files.get(f), Buffer.from('\n' + text + '\n')]));
  const zip = new yazl.ZipFile();
  const when = new Date(2026, 0, 1); // the same files always give the same zip
  for (const [name, data] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) zip.addBuffer(data, name, { mtime: when, mode: 0o100644 });
  zip.end();
  const chunks = [];
  for await (const c of zip.outputStream) chunks.push(c);
  const buf = Buffer.concat(chunks);
  fs.writeFileSync(path.join(OUT, file), buf);
  log(`${file}  ${(buf.length / 1e6).toFixed(2)} MB, ${files.size} files`);
  return { file, size: buf.length, sha256: sha(buf) };
}
const zipsOf = (p) => (p.files ? Object.values(p.files) : [p]);

function upload(catalog) {
  let local = {};
  try { local = JSON.parse(fs.readFileSync(path.join(__dirname, 'release.local.json'), 'utf8')); } catch { /* the environment only */ }
  const set = (env, name) => String(process.env[env] || local[name] || '');
  const host = set('RELEASE_HOST', 'host'), port = set('RELEASE_PORT', 'port'), dir = set('RELEASE_DIR', 'dir');
  const key = set('RELEASE_KEY', 'key').replace(/^~(?=[\\/])/, () => os.homedir());
  if (!host || !port || !dir || !key) throw new Error('Server settings are missing: tools/release.local.json or RELEASE_HOST / RELEASE_PORT / RELEASE_KEY / RELEASE_DIR');
  const opt = ['-i', key, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes'];
  const run = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }); if (r.status !== 0) throw new Error(`${cmd} failed (${r.status})`); return r.stdout.trim(); };
  const ssh = (c) => run('ssh', [...opt, '-p', port, host, c]);
  const scp = (f, to) => run('scp', [...opt, '-P', port, f, `${host}:${to}`]);
  const at = `${dir}/plugins`;
  ssh(`mkdir -p ${at} && chmod 755 ${at}`);
  for (const p of catalog.plugins.flatMap(zipsOf)) {
    if (ssh(`cd ${at} && (sha256sum ${p.file} 2>/dev/null | cut -c1-64)`) === p.sha256) { log(p.file + ' is on the site already'); continue; }
    scp(path.join(OUT, p.file), `${at}/${p.file}.part`);
    if (ssh(`cd ${at} && sha256sum ${p.file}.part | cut -c1-64`) !== p.sha256) throw new Error(p.file + ' arrived damaged');
    ssh(`cd ${at} && chmod 644 ${p.file}.part && mv -f ${p.file}.part ${p.file}`);
    log(p.file + ' uploaded');
  }
  // the catalog is last: it never names a file that is not there
  scp(path.join(OUT, 'catalog.json'), `${at}/catalog.json.part`);
  ssh(`cd ${at} && chmod 644 catalog.json.part && mv -f catalog.json.part catalog.json`);
  log('the catalog is published');
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const only = args.filter((a) => !a.startsWith('--'));
  fs.writeFileSync(INDEX, indexText());
  if (flags.has('--index')) return;
  const plugins = [];
  for (const id of only.length ? only : ids()) plugins.push(await build(id, flags.has('--pin')));
  if (only.length) return;
  const catalog = { format: 1, plugins };
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1));
  log(`catalog.json: ${plugins.length} plugins, ${(plugins.flatMap(zipsOf).reduce((n, p) => n + p.size, 0) / 1e6).toFixed(1)} MB`);
  if (flags.has('--upload')) upload(catalog);
}

module.exports = { indexText, INDEX, ids, read, build, upload, OUT };
if (require.main === module) main().catch((e) => { console.error('[plugins] ' + e.message); process.exit(1); });
