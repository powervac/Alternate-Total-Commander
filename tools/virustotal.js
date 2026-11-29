'use strict';
// Virus scan of the published files with VirusTotal, and the links to the reports on the download site (checks.json).
//   node tools/virustotal.js [folder with the files ...]        (default: dist-release)
// The personal API key is read from tools/virustotal.key (ignored by git) or VT_API_KEY; it is only sent to VirusTotal, never printed.
// For every file of checks.json that has no result yet: the report is asked for by the checksum; a file that VirusTotal does not know is
// uploaded (this shares it with VirusTotal and the antivirus vendors) and the program waits for the analysis. A result is written to the
// site only when no engine flagged the file; a flagged file gets no link and is reported here, to be looked at by a person first.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const API = process.env.VT_API || 'https://www.virustotal.com/api/v3';
// the free key allows 4 requests a minute
const PAUSE = process.env.VT_API ? 10 : 16000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(key, { log = () => {}, pause = PAUSE, tries = 90 } = {}) {
  let last = 0;
  async function call(url, opts = {}, withKey = true) {
    for (let attempt = 0; ; attempt++) {
      const wait = last + pause - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const r = await fetch(url, { ...opts, headers: { ...(withKey ? { 'x-apikey': key } : {}), ...(opts.headers || {}) } });
      if (r.status === 429 && attempt < 5) { log('VirusTotal asks to wait (the limit of the free key) ...'); await sleep(pause * 4); continue; }
      return r;
    }
  }
  const json = async (r, what) => {
    if (r.status === 401) throw new Error('VirusTotal does not accept the API key (HTTP 401). Check tools/virustotal.key.');
    if (!r.ok) throw new Error(`${what}: HTTP ${r.status}`);
    return r.json();
  };
  /** the finished result for a checksum, or null when VirusTotal has none */
  async function report(sha) {
    const r = await call(`${API}/files/${sha}`);
    if (r.status === 404) return null;
    const a = (await json(r, 'report')).data.attributes;
    return summary(a.last_analysis_stats, a.last_analysis_date);
  }
  async function upload(file) {
    const url = (await json(await call(`${API}/files/upload_url`), 'upload address')).data; // needed for files over 32 MB
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(file)]), path.basename(file));
    const id = (await json(await call(url, { method: 'POST', body: form }), 'upload')).data.id;
    for (let i = 0; i < tries; i++) {
      const a = (await json(await call(`${API}/analyses/${id}`), 'analysis')).data.attributes;
      if (a.status === 'completed') return summary(a.stats, a.date);
      if (i % 4 === 0) log(`  waiting for the analysis (${a.status}) ...`);
      await sleep(pause);
    }
    throw new Error('the analysis did not finish in time: run again later');
  }
  return { report, upload };
}

/** engines that gave a verdict, and how many of them flagged the file; null while there is no verdict at all */
function summary(stats, date) {
  const s = stats || {};
  const detections = (s.malicious || 0) + (s.suspicious || 0);
  const engines = detections + (s.undetected || 0) + (s.harmless || 0);
  if (!engines) return null;
  return { detections, engines, date: new Date((date || Date.now() / 1000) * 1000).toISOString().slice(0, 10) };
}

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** { sha256: path } of the files under the folders (only files of the wanted sizes are read) */
function findFiles(folders, sizes) {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (sizes.has(fs.statSync(f).size)) out.set(sha256(f), f);
    }
  };
  folders.forEach(walk);
  return out;
}

/** fills in the missing results of checks (in place); save() is called after every file; -> the flagged files */
async function scan(checks, local, vt, { log = () => {}, save = () => {} } = {}) {
  const flagged = [];
  for (const f of checks.files) {
    if (f.vt) { log(`${f.name}: already has a result`); continue; }
    let result = await vt.report(f.sha256);
    if (!result) {
      const file = local.get(f.sha256);
      if (!file) { log(`${f.name}: not known to VirusTotal and no local copy with this checksum, skipped`); continue; }
      log(`${f.name}: uploading to VirusTotal ...`);
      result = await vt.upload(file);
    }
    if (!result) { log(`${f.name}: no verdict yet, run again later`); continue; }
    log(`${f.name}: ${result.detections} of ${result.engines} flagged it`);
    if (result.detections) { flagged.push({ name: f.name, sha256: f.sha256, ...result }); continue; }
    f.vt = result;
    await save(checks);
  }
  return flagged;
}

async function main() {
  const ROOT = path.resolve(__dirname, '..');
  const keyFile = path.join(__dirname, 'virustotal.key');
  const key = (process.env.VT_API_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8') : '')).replace(/^﻿/, '').trim();
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('No API key: put the 64 characters of your VirusTotal key into tools/virustotal.key (nothing else).');
  const local = JSON.parse(fs.readFileSync(path.join(__dirname, 'release.local.json'), 'utf8'));
  const setting = (env, name) => String(process.env[env] || local[name] || '');
  const HOST = setting('RELEASE_HOST', 'host'), PORT = setting('RELEASE_PORT', 'port'), SITE = setting('RELEASE_DIR', 'dir');
  const KEY = setting('RELEASE_KEY', 'key').replace(/^~(?=[\\/])/, () => os.homedir());
  const URL_BASE = (setting('RELEASE_URL', 'url') || 'https://altcom.cc').replace(/\/+$/, '');
  const opts = ['-i', KEY, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new'];
  const run = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr || r.stdout}`); };

  const log = (m) => console.log('[virustotal] ' + m);
  const checks = await fetch(`${URL_BASE}/checks.json?t=${Date.now()}`).then((r) => r.json());
  const folders = process.argv.slice(2).length ? process.argv.slice(2) : [path.join(ROOT, 'dist-release')];
  const files = findFiles(folders, new Set(checks.files.map((f) => f.size)));
  const save = async (c) => {
    const tmp = path.join(os.tmpdir(), 'commander-checks.json');
    fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n');
    run('scp', [...opts, '-P', PORT, tmp, `${HOST}:${SITE}/checks.json.part`]);
    run('ssh', [...opts, '-p', PORT, HOST, `cd ${SITE} && chmod 644 checks.json.part && mv -f checks.json.part checks.json`]);
    fs.rmSync(tmp, { force: true });
    log('  the site shows this result now');
  };
  const flagged = await scan(checks, files, client(key, { log }), { log, save });
  for (const f of flagged) log(`ATTENTION: ${f.name} was flagged by ${f.detections} of ${f.engines} engines. No link was added. Look: https://www.virustotal.com/gui/file/${f.sha256}`);
}

if (require.main === module) main().catch((e) => { console.error('[virustotal] ' + e.message); process.exit(1); });

module.exports = { client, summary, scan, findFiles };
