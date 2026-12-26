'use strict';
// Builds the plugins of plugins/<id>/ into dist-plugins/ (zip files + catalog.json) and writes src/main/plugin-index.json.
//   node tools/plugins.js              build everything
//   node tools/plugins.js nes ejs      only these (the catalog needs all of them, so it is written only by a full build)
//   node tools/plugins.js --pin        write the SHA-256 of the downloaded parts into plugin.json (after a "fetch" list was changed)
//   node tools/plugins.js --index      only src/main/plugin-index.json
//   node tools/plugins.js --upload     build and put everything on the site (server settings: see tools/release.js)
// The emulators are not in the repository: "fetch" in plugin.json lists where every part comes from, with its checksum. The downloads are kept in
// dist-plugins/cache. Files beside plugin.json go into the zip as they are. The version in plugin.json must be raised by hand for every change.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const yazl = require('yazl');
const { manifestProblem, FORMAT } = require('../src/main/plugins');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'plugins');
const OUT = path.join(ROOT, 'dist-plugins');
const CACHE = path.join(OUT, 'cache');
const INDEX = path.join(ROOT, 'src', 'main', 'plugin-index.json');
const BUILD_ONLY = ['fetch', 'append']; // fields the program does not need
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const log = (...a) => console.log('[plugins]', ...a);

const ids = () => fs.readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const read = (id) => JSON.parse(fs.readFileSync(path.join(SRC, id, 'plugin.json'), 'utf8'));
const publicPart = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !BUILD_ONLY.includes(k)));

/** the short list inside the program */
function makeIndex(list) {
  const keep = ['id', 'name', 'version', 'ext', 'menuExt', 'folders', 'dosPrograms', 'hidden', 'license', 'source'];
  return list.map((m) => Object.fromEntries(keep.filter((k) => m[k] !== undefined).map((k) => [k, m[k]])));
}
const indexText = () => JSON.stringify(makeIndex(ids().map(read)), null, 1) + '\n';

async function part(f, pin) {
  const file = path.join(CACHE, sha(f.url).slice(0, 24));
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
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ownFiles(dir, rel + e.name + '/') : [rel + e.name])).filter((f) => f !== 'plugin.json');
}

async function build(id, pin) {
  const m = read(id);
  if (m.id !== id) throw new Error(`plugins/${id}: the id in plugin.json is ${m.id}`);
  const bad = manifestProblem(m);
  if (bad) throw new Error(`plugins/${id}: ${bad}`);
  const files = new Map([['plugin.json', Buffer.from(JSON.stringify(publicPart(m), null, 1))]]);
  const got = await Promise.all((m.fetch || []).map(async (f) => [f.to, await part(f, pin)]));
  if (pin) {
    const text = fs.readFileSync(path.join(SRC, id, 'plugin.json'), 'utf8').replace(/\{ "url": "([^"]+)", "to": "([^"]+)"(?:, "sha256": "[^"]*")? \}/g, (x, url, to) => `{ "url": "${url}", "to": "${to}", "sha256": "${m.fetch.find((f) => f.url === url).sha256}" }`);
    fs.writeFileSync(path.join(SRC, id, 'plugin.json'), text);
  }
  for (const [to, data] of got) files.set(to, data);
  for (const f of ownFiles(path.join(SRC, id))) files.set(f, fs.readFileSync(path.join(SRC, id, f)));
  for (const [f, text] of Object.entries(m.append || {})) files.set(f, Buffer.concat([files.get(f), Buffer.from('\n' + text + '\n')]));
  const zip = new yazl.ZipFile();
  const when = new Date(2026, 0, 1); // the same files always give the same zip
  for (const [name, data] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) zip.addBuffer(data, name, { mtime: when, mode: 0o100644 });
  zip.end();
  const chunks = [];
  for await (const c of zip.outputStream) chunks.push(c);
  const buf = Buffer.concat(chunks);
  const file = `${id}-${m.version}.zip`;
  fs.writeFileSync(path.join(OUT, file), buf);
  log(`${file}  ${(buf.length / 1e6).toFixed(2)} MB, ${files.size} files`);
  return { ...publicPart(m), file, size: buf.length, sha256: sha(buf) };
}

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
  for (const p of catalog.plugins) {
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
  fs.mkdirSync(CACHE, { recursive: true });
  const plugins = [];
  for (const id of only.length ? only : ids()) plugins.push(await build(id, flags.has('--pin')));
  if (only.length) return;
  const catalog = { format: FORMAT, plugins };
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1));
  log(`catalog.json: ${plugins.length} plugins, ${(plugins.reduce((n, p) => n + p.size, 0) / 1e6).toFixed(1)} MB`);
  if (flags.has('--upload')) upload(catalog);
}

module.exports = { indexText, INDEX, ids, read };
if (require.main === module) main().catch((e) => { console.error('[plugins] ' + e.message); process.exit(1); });
