#!/usr/bin/env node
'use strict';
// One-command release: version bump, commit + push, Windows build (the portable exe), macOS build on GitHub Actions,
// upload to the download site and latest.json (the program offers the update by itself afterwards).
//
//   npm run release                              (the next version by itself, the notes from the commits, asks what to build)
//   npm run release -- "What is new in this version"   (the next version by itself)
//   npm run release -- 0.2.0 "notes"            (this version; a version that is not newer becomes the next one)
//   npm run release -- minor "notes"            (0.1.7 -> 0.2.0)
//   npm run release -- 0.1.7 "notes"            (asks what to build: Windows, macOS or both)
//   npm run release -- --linux                  (adds the Linux AppImage to what is built; --linux-only = only Linux; --all = Windows + macOS + Linux)
//   npm run release -- 0.1.7 "notes" --no-mac   (Windows only: the Mac files on the site stay as they are; same: --win-only)
//   npm run release -- 0.1.7 "notes" --no-win   (macOS only: the Windows file stays as it is; same: --mac-only; --both = both)
//   npm run release -- 0.1.7 "notes" --dry-run  (show the steps, change nothing)
//   npm run release -- --all --mac-github       (the Mac files are built on GitHub, also when an own Mac is set: see tools/macbuild.js)
//   other flags: --no-github-release (no release page on GitHub), --no-push (do not commit / push), --no-build (use the files of the last build in dist-release), 
//
// Everything is uploaded straight to the web root of https://altcom.cc (the only download site, a small VPS) over ssh: .part files first, a checksum
// check on the server, then the rename; latest.json goes last.
//
// The same latest.json can also be put on an old site (legacyHost / legacyKey; RELEASE_NO_LEGACY=1 skips it): the oldest versions of the program
// ask only that address; its links already point to altcom.cc, so they download the update from the new domain.
//
// Needs: git with push rights, the GitHub CLI `gh` (signed in), OpenSSH (ssh / scp) and the deploy key of the server.
// The server settings are not kept in the repository. Put them in tools/release.local.json (ignored by git, see tools/release.local.example.json)
// or give them as environment variables, which win over the file: RELEASE_HOST, RELEASE_PORT, RELEASE_KEY, RELEASE_DIR (the web root on the
// server), RELEASE_URL [https://altcom.cc], RELEASE_LEGACY_HOST, RELEASE_LEGACY_KEY.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const macbuild = require('./macbuild');

const ROOT = path.resolve(__dirname, '..');
const LOCAL_FILE = path.join(__dirname, 'release.local.json');
let local = {};
if (fs.existsSync(LOCAL_FILE)) {
  try { local = JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8')); } catch (e) { console.error(`[release] Cannot read ${LOCAL_FILE}: ${e.message}`); process.exit(1); }
}
const setting = (env, name) => String(process.env[env] || local[name] || '');
const home = (p) => p.replace(/^~(?=[\/])/, () => os.homedir());
const HOST = setting('RELEASE_HOST', 'host');
const PORT = setting('RELEASE_PORT', 'port');
const KEY = home(setting('RELEASE_KEY', 'key'));
const SITE = setting('RELEASE_DIR', 'dir');
const URL_BASE = (setting('RELEASE_URL', 'url') || 'https://altcom.cc').replace(/\/+$/, '');
const OUT = path.join(ROOT, 'dist-release');
const MAC_TMP = path.join(ROOT, 'dist-release-mac'); // (OUT is emptied while the Mac works)
const WIN = process.platform === 'win32';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const pos = args.filter((a) => !a.startsWith('--'));
const DRY = flags.has('--dry-run');
const log = (...a) => console.log('\x1b[36m[release]\x1b[0m', ...a);
const die = (m) => { console.error('\x1b[31m[release] ' + m + '\x1b[0m'); process.exit(1); };

/** run a command; returns { code, out }; with capture the output is returned instead of shown */
function run(cmd, a, opts = {}) {
  const shown = cmd + ' ' + a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ');
  if (DRY && !opts.always) { log('(dry run) ' + shown); return { code: 0, out: '' }; }
  const r = spawnSync(cmd, a, { cwd: opts.cwd || ROOT, encoding: 'utf8', shell: WIN && (cmd === 'npm' || cmd === 'npx'), stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit' });
  if (r.error) die(`${cmd}: ${r.error.message}`);
  if (r.status !== 0 && !opts.soft) die(`Failed: ${shown}${opts.capture ? '\n' + (r.stderr || r.stdout || '') : ''}`);
  return { code: r.status, out: (r.stdout || '').trim() };
}
const ssh = (cmd, o) => run('ssh', ['-i', KEY, '-p', PORT, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', HOST, cmd], { capture: true, ...o });
/** a file to the server; a connection that breaks is tried again */
function scp(local, remote) {
  for (let i = 1; ; i++) {
    const r = run('scp', ['-i', KEY, '-P', PORT, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', local, `${HOST}:${remote}`], { soft: true });
    if (r.code === 0) return;
    if (i === 5) die(`${path.basename(local)} could not be sent to the server.`);
    log(`The connection to the server broke, try ${i + 1} of 5 in 20 seconds ...`);
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 20000)']);
  }
}
const sha256 = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const ask = (q) => new Promise((res) => { if (flags.has('--yes')) return res(true); const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q + ' [y/N] ', (a) => { rl.close(); res(/^y/i.test(a)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** waits for a build on GitHub; a connection that breaks meanwhile is no reason to stop */
async function built(id) {
  if (DRY) return;
  for (let lost = 0; ;) {
    const r = run('gh', ['run', 'view', String(id), '--json', 'status,conclusion'], { capture: true, soft: true });
    let j = null;
    try { j = JSON.parse(r.out); } catch { /* no answer */ }
    if (!j && ++lost > 40) die('GitHub does not answer about the build ' + id + '.');
    if (j) lost = 0;
    if (j && j.status === 'completed') { if (j.conclusion !== 'success') die(`The build ${id} on GitHub ended with: ${j.conclusion}.`); return; }
    await sleep(15000);
  }
}

(async () => {
  const missing = Object.entries({ host: HOST, port: PORT, key: KEY, dir: SITE }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) die(`Server settings are missing: ${missing.join(', ')}. Copy tools/release.local.example.json to tools/release.local.json and fill it in, or set RELEASE_HOST / RELEASE_PORT / RELEASE_KEY / RELEASE_DIR.`);
  // ------------------------------------------------------------ arguments
  const pkgFile = path.join(ROOT, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  // The version is chosen by itself: every build gets the next one (0.1.912 -> 0.1.913). A version can still be given (0.2.0), or "minor"; a version that is
  // not newer than the current one (the same build started again) also becomes the next one, so that the programs always see an update.
  const cur = pkg.version.split('.').map(Number);
  const SEMVER = /^\d+\.\d+\.\d+$/;
  let version = null;
  let notes = null;
  if (pos.length && (SEMVER.test(pos[0]) || pos[0] === 'patch' || pos[0] === 'minor')) { version = pos[0]; notes = pos[1] || null; }
  else if (pos.length) notes = pos.join(' ');
  const bumpPatch = () => [cur[0], cur[1], cur[2] + 1].join('.');
  if (version === 'minor') version = [cur[0], cur[1] + 1, 0].join('.');
  else if (!version || version === 'patch') version = bumpPatch();
  else {
    const diffAsked = version.split('.').map(Number).reduce((r, n, i) => r || n - cur[i], 0);
    if (diffAsked === 0 && flags.has('--no-build') && flags.has('--no-push')) { /* the same release goes on with the files that are built already */ } else if (diffAsked <= 0) { log(`${version} is not newer than ${pkg.version}: the next version is used.`); version = bumpPatch(); }
  }
  if (!notes) {
    // no text given: the notes come from the commits since the last release
    const lines = run('git', ['log', '--pretty=%s', '-60'], { capture: true, always: true, soft: true }).out.split('\n').filter(Boolean);
    const stop = lines.findIndex((l) => /^Version \d/.test(l));
    const fresh = (stop < 0 ? lines : lines.slice(0, stop)).filter((l) => !/^Version \d/.test(l));
    notes = fresh.length ? [...new Set(fresh)].slice(0, 8).join('; ') : 'Bug fixes and improvements';
  }
  // what to build: flags, else a question (without a terminal or with --yes: both, like before)
  let withWin = !(flags.has('--no-win') || flags.has('--mac-only'));
  let withMac = !(flags.has('--no-mac') || flags.has('--win-only'));
  let withLinux = flags.has('--linux') || flags.has('--all') || flags.has('--linux-only');
  if (flags.has('--linux-only')) { withWin = false; withMac = false; }
  if (flags.has('--all')) { withWin = true; withMac = true; }
  const explicit = ['--no-mac', '--no-win', '--win-only', '--mac-only', '--both', '--linux', '--linux-only', '--all'].some((f) => flags.has(f));
  if (!explicit && !flags.has('--yes') && process.stdin.isTTY) {
    console.log('\nWhat do you want to build and publish?\n  1) Windows (portable exe)\n  2) macOS (dmg files, built on GitHub)\n  3) Windows + macOS\n  4) Linux (AppImage, built on GitHub)\n  5) All three');
    const a = await new Promise((res) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question('Choose 1-5 [1]: ', (x) => { rl.close(); res(x.trim()); }); });
    withWin = a === '' || a === '1' || a === '3' || a === '5';
    withMac = a === '2' || a === '3' || a === '5';
    withLinux = a === '4' || a === '5';
    if (!withWin && !withMac && !withLinux) die('Nothing chosen.');
  }
  const what = [withWin && 'Windows', withMac && 'macOS', withLinux && 'Linux'].filter(Boolean).join(' + ');

  // ------------------------------------------------------------ checks
  if (!DRY) {
    if (!fs.existsSync(KEY)) die(`The deploy key was not found: ${KEY} (set RELEASE_KEY).`);
    if (run('gh', ['auth', 'status'], { capture: true, soft: true, always: true }).code !== 0 && (withMac || withLinux)) die('The GitHub CLI is not signed in: run `gh auth login`.');
    const t = ssh('echo ok', { always: true, soft: true });
    if (t.out !== 'ok') die('Cannot reach the server over ssh (check RELEASE_HOST / RELEASE_PORT / RELEASE_KEY).');
  }
  log(`Release ${version} (${what})\n  notes: ${notes}\n  server: ${HOST}:${SITE}`);

  // ------------------------------------------------------------ 1. version, commit, push
  let macRun = null;
  if (!flags.has('--no-push')) {
    if (version !== pkg.version) run('npm', ['version', version, '--no-git-tag-version']);
    // the entry of this version in the changelog (shown on https://altcom.cc/changelog.html and kept in the repository)
    if (!DRY) {
      try {
        const cf = path.join(ROOT, 'tools', 'changelog.json');
        const list = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : [];
        if (!list.length || list[0].version !== version) {
          const items = notes.split(/;\s+/).map((x) => x.trim()).filter(Boolean);
          list.unshift({ version, date: new Date().toISOString().slice(0, 10), items: items.length ? items : [notes] });
          fs.writeFileSync(cf, JSON.stringify(list, null, 2) + '\n');
        }
      } catch (e) { log('Warning: the changelog was not updated: ' + e.message); }
    }
    run('git', ['add', '-A']);
    const dirty = run('git', ['status', '--porcelain'], { capture: true, always: true }).out;
    if (dirty || DRY) run('git', ['commit', '-m', `Version ${version}: ${notes}`.slice(0, 200)]);
    run('git', ['push']);
  }
  // ------------------------------------------------------------ 2. macOS build in the background: on the own Mac (tools/macbuild.js) when it is set and answers, else on GitHub
  const macOnGithub = async () => {
    const before = Date.now() - 15000;
    run('gh', ['workflow', 'run', 'build-mac.yml']);
    if (!DRY) {
      for (let i = 0; i < 20 && !macRun; i++) {
        await sleep(3000);
        const l = JSON.parse(run('gh', ['run', 'list', '--workflow', 'build-mac.yml', '-L', '3', '--json', 'databaseId,createdAt'], { capture: true }).out || '[]');
        const r = l.find((x) => new Date(x.createdAt).getTime() >= before);
        if (r) macRun = r.databaseId;
      }
      if (!macRun) die('The macOS build did not start on GitHub.');
      log('macOS build started on GitHub: run ' + macRun);
    }
  };
  let ownMac = null;
  if (withMac && !flags.has('--no-build')) {
    const s = flags.has('--mac-github') ? null : macbuild.settings(local);
    const wrong = s && !DRY ? await macbuild.check(s) : '';
    if (wrong) log('Not on the own Mac: ' + wrong);
    if (s && !wrong) {
      log(`macOS build on the own Mac (${s.host}) ...`);
      // the Windows build stops everything else in this program: it begins when the app keys are sent and the Mac works (or has failed)
      if (!DRY) await new Promise((started) => {
        ownMac = macbuild.build(s, { repo: macbuild.address(), commit: run('git', ['rev-parse', 'HEAD'], { capture: true }).out, version, out: MAC_TMP, keys: path.join(ROOT, 'src', 'main', 'oauth-defaults.json'), started });
        ownMac.then(started);
      });
    } else await macOnGithub();
  }
  // Linux build on GitHub (in the background, like the Mac one)
  let linuxRun = null;
  if (withLinux && !flags.has('--no-build')) {
    const before = Date.now() - 15000;
    run('gh', ['workflow', 'run', 'build-linux.yml']);
    if (!DRY) {
      for (let i = 0; i < 20 && !linuxRun; i++) {
        await sleep(3000);
        const l = JSON.parse(run('gh', ['run', 'list', '--workflow', 'build-linux.yml', '-L', '3', '--json', 'databaseId,createdAt'], { capture: true }).out || '[]');
        const r = l.find((x) => new Date(x.createdAt).getTime() >= before);
        if (r) linuxRun = r.databaseId;
      }
      if (!linuxRun) die('The Linux build did not start on GitHub.');
      log('Linux build started on GitHub: run ' + linuxRun);
    }
  }
  // ------------------------------------------------------------ 3. Windows build
  const portable = path.join(OUT, `Commander-Portable-${version}.exe`);
  if (withWin && !flags.has('--no-build')) {
    if (!DRY) fs.rmSync(OUT, { recursive: true, force: true }); // the Mac files are downloaded after this
    log('Building the Windows portable exe ...');
    run('npx', ['electron-builder', '--win', `-c.directories.output=${OUT}`]);
  }
  if (withWin && !DRY && !fs.existsSync(portable)) die(`The Windows files were not found in ${OUT} (expected version ${version}).`);

  // ------------------------------------------------------------ 4. macOS files
  const dmgs = {};
  if (withMac) {
    const dir = path.join(OUT, 'mac');
    if (!flags.has('--no-build')) {
      log('Waiting for the macOS build ...');
      const own = ownMac && await ownMac;
      if (own && own.error) { log('Now on GitHub, because ' + own.error); await macOnGithub(); }
      if (own && own.files) {
        fs.mkdirSync(dir, { recursive: true });
        for (const f of own.files) fs.copyFileSync(f, path.join(dir, path.basename(f)));
        fs.rmSync(MAC_TMP, { recursive: true, force: true });
      } else if (!DRY && macRun) {
        await built(macRun);
        fs.mkdirSync(dir, { recursive: true });
        run('gh', ['run', 'download', String(macRun), '-D', dir]);
      }
    }
    if (!DRY) {
      const found = [];
      (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.dmg$/.test(e.name)) found.push(p); } })(dir);
      dmgs.arm = found.find((f) => f.endsWith(`${version}-arm64.dmg`));
      dmgs.intel = found.find((f) => f.endsWith(`${version}.dmg`) && !/arm64/.test(f));
      if (!dmgs.arm || !dmgs.intel) die(`The macOS .dmg files for ${version} were not found in ${dir}.`);
    }
  }

  // Linux file
  let appImage = null;
  if (withLinux) {
    const dir = path.join(OUT, 'linux');
    if (!flags.has('--no-build')) {
      log('Waiting for the Linux build ...');
      await built(linuxRun);
      fs.mkdirSync(dir, { recursive: true });
      run('gh', ['run', 'download', String(linuxRun), '-D', dir]);
    }
    if (!DRY) {
      (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.AppImage$/.test(e.name)) appImage = p; } })(dir);
      if (!appImage) die(`The Linux .AppImage was not found in ${dir}.`);
    }
  }

  // ------------------------------------------------------------ 5. upload (as .part first, renamed when everything arrived)
  const files = withWin ? [{ local: portable, name: 'Alternate-Total-Commander-Portable.exe' }] : [];
  if (withMac) files.push({ local: dmgs.arm, name: 'Alternate-Total-Commander-macOS-AppleSilicon.dmg' }, { local: dmgs.intel, name: 'Alternate-Total-Commander-macOS-Intel.dmg' });
  if (withLinux) files.push({ local: appImage, name: 'Alternate-Total-Commander-Linux.AppImage' });
  const info = {};
  for (const f of files) {
    log(`Uploading ${f.name} ...`);
    if (!DRY) { info[f.name] = { sha: await sha256(f.local), size: fs.statSync(f.local).size }; }
    scp(f.local, `${SITE}/downloads/${f.name}.part`);
  }
  if (!DRY) {
    for (const f of files) {
      const r = ssh(`cd ${SITE}/downloads && sha256sum ${f.name}.part | cut -c1-64`).out;
      if (r !== info[f.name].sha) die(`Checksum mismatch on the server for ${f.name}: the upload was damaged. Nothing was published; run again.`);
    }
    const mv = files.map((f) => `mv -f ${f.name}.part ${f.name}`).join(' && ');
    ssh(`cd ${SITE}/downloads && ${mv} && chmod 644 *`);
    // latest.json goes last: only now the program starts to offer the new version. It keeps the entry of the platform that was not built,
    // each platform has its own version (a Windows-only release must not make the Mac programs look for an update that does not exist)
    let old = null;
    for (let i = 0; i < 4 && !old; i++) old = await fetch(`${URL_BASE}/latest.json?t=${Date.now()}`).then((r) => r.json()).catch(() => null);
    if (!old) {
      if (!(withWin && withMac && withLinux)) die('Cannot read the current latest.json from the site, so the entry of the other platform would be lost. The files are uploaded as .part and not published; run again.');
      old = {};
    }
    const lj = { ...old, version, notes };
    delete lj.win; // the installer is not published any more
    if (withWin) lj.winPortable = { url: `${URL_BASE}/downloads/Alternate-Total-Commander-Portable.exe`, urls: [`${URL_BASE}/downloads/Alternate-Total-Commander-Portable.exe`], sha256: info['Alternate-Total-Commander-Portable.exe'].sha, size: info['Alternate-Total-Commander-Portable.exe'].size, version };
    else if (old.winPortable) lj.winPortable = { ...old.winPortable, version: old.winPortable.version || old.version };
    if (lj.winPortable && !lj.winPortable.urls) lj.winPortable.urls = [`${URL_BASE}/downloads/Alternate-Total-Commander-Portable.exe`];
    if (withLinux) { const n = 'Alternate-Total-Commander-Linux.AppImage'; lj.linux = { url: `${URL_BASE}/downloads/${n}`, urls: [`${URL_BASE}/downloads/${n}`], sha256: info[n].sha, size: info[n].size, version }; }
    else if (old.linux) lj.linux = old.linux;
    lj.mac = { ...(old.mac || {}), version: withMac ? version : (old.mac && old.mac.version) || old.version || version };
    const tmp = path.join(os.tmpdir(), 'commander-latest.json');
    fs.writeFileSync(tmp, JSON.stringify(lj, null, 2) + '\n');
    scp(tmp, `${SITE}/latest.json.part`);
    ssh(`cd ${SITE} && mv -f latest.json.part latest.json`);
    // checks.json: the checksums of the block "Verify your download" of the front page; they must belong to the files just uploaded
    {
      const { makeChecks } = require('./checks');
      let was = null;
      for (let i = 0; i < 4 && !was; i++) was = await fetch(`${URL_BASE}/checks.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const ck = path.join(os.tmpdir(), 'commander-checks.json');
      fs.writeFileSync(ck, JSON.stringify(makeChecks(was, info, version), null, 2) + '\n');
      scp(ck, `${SITE}/checks.json.part`);
      ssh(`cd ${SITE} && chmod 644 checks.json.part && mv -f checks.json.part checks.json`);
      fs.rmSync(ck, { force: true });
    }
    // the front page shows the version and the size of what was just uploaded, and the browser saves the files under a name with the version
    try {
      const { stamp } = require('./sitepage');
      const size = (n) => info[n].size;
      const built = {};
      if (withWin) built.win = { version, size: size('Alternate-Total-Commander-Portable.exe') };
      if (withLinux) built.linux = { version, size: size('Alternate-Total-Commander-Linux.AppImage') };
      if (withMac) built.mac = { version };
      const page = path.join(os.tmpdir(), 'commander-index.html');
      run('scp', ['-i', KEY, '-P', PORT, '-o', 'BatchMode=yes', `${HOST}:${SITE}/index.html`, page]);
      const was = fs.readFileSync(page, 'utf8');
      const now = stamp(was, built, version);
      if (!/<\/html>\s*$/.test(now)) throw new Error('index.html of the site is not complete');
      if (now !== was) {
        fs.writeFileSync(page, now);
        scp(page, `${SITE}/index.html.part`);
        ssh(`cd ${SITE} && chmod 644 index.html.part && mv -f index.html.part index.html`);
      }
      fs.rmSync(page, { force: true });
    } catch (e) { log('Warning: the version on the front page was not updated: ' + e.message); }
    // the changelog page of the site reads changelog.json
    const clf = path.join(ROOT, 'tools', 'changelog.json');
    if (fs.existsSync(clf)) { scp(clf, `${SITE}/changelog.json.part`); ssh(`cd ${SITE} && chmod 644 changelog.json.part && mv -f changelog.json.part changelog.json`); }
    // the old address: programs of older versions ask only the old site for latest.json; it gets the same file (its links point to altcom.cc),
    // so that they update from the new address. Best effort: a failure here is only a warning.
    if (!process.env.RELEASE_NO_LEGACY) {
      const LH = setting('RELEASE_LEGACY_HOST', 'legacyHost');
      const LK = home(setting('RELEASE_LEGACY_KEY', 'legacyKey'));
      if (LH && LK && fs.existsSync(LK)) {
        const o = ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15'];
        const c1 = run('scp', ['-i', LK, '-P', PORT, ...o, tmp, `${LH}:total-site/latest.json.part`], { soft: true, capture: true, always: false });
        const c2 = c1.code === 0 ? run('ssh', ['-i', LK, '-p', PORT, ...o, LH, 'cd total-site && mv -f latest.json.part latest.json'], { soft: true, capture: true, always: false }) : c1;
        if (!DRY) log(c2.code === 0 ? 'The old address also has the new latest.json.' : 'Warning: the old address could not be updated: programs of the oldest versions will not see this release.');
      }
    }
    fs.rmSync(tmp, { force: true });
    // check from outside
    // (the router / proxy in front of the server may serve the old file for a few seconds: try again, with a changing address)
    let j = null;
    for (let i = 0; i < 8; i++) {
      j = await fetch(`${URL_BASE}/latest.json?t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } }).then((r) => r.json()).catch(() => null);
      if (j && j.version === version) break;
      log('latest.json on the site still shows ' + (j ? j.version : 'nothing') + ', waiting ...');
      await sleep(4000);
    }
    if (!j || j.version !== version) die('latest.json on the site does not show the new version after 30 seconds: check the server (the files are already uploaded).');
    for (const n of files.filter((f) => /Portable\.exe$|\.AppImage$/.test(f.name)).map((f) => f.name)) {
      // GET and stop reading (the server resets a HEAD request from Node's fetch); the size must be the size that was uploaded
      let h = null;
      for (let i = 0; i < 3 && !h; i++) h = await fetch(`${URL_BASE}/downloads/${n}`).catch(() => null);
      if (!h || !h.ok) die(`${n} is not reachable on the site (${h ? 'HTTP ' + h.status : 'no answer'}); the upload itself finished, check the server.`);
      const len = +h.headers.get('content-length');
      if (h.body) await h.body.cancel().catch(() => {});
      if (len && info[n] && len !== info[n].size) die(`${n} on the site has the size ${len}, but ${info[n].size} bytes were uploaded.`);
    }
  }
  // ------------------------------------------------------------ GitHub release: the public page of the version with the Windows, Linux and Mac files
  // (the Mac images are attached for the Homebrew cask, which downloads them from the release; a browser download of them says "damaged",
  // the site and install-mac.sh stay the recommended way). A failure here is only a warning.
  if (!flags.has('--no-github-release') && (withWin || (withLinux && appImage) || withMac)) {
    const tag = `v${version}`;
    const dir = path.join(OUT, 'github');
    const assets = [];
    if (!DRY) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); }
    const add = (src, name) => { const f = path.join(dir, name); if (!DRY) fs.copyFileSync(src, f); assets.push(f); };
    if (withWin) add(portable, `Alternate-Commander-${version}-Windows-portable.exe`);
    if (withLinux && appImage) add(appImage, `Alternate-Commander-${version}-Linux-x86_64.AppImage`);
    if (withMac && (dmgs.arm || DRY)) add(dmgs.arm, `Alternate-Commander-${version}-macOS-arm64.dmg`);
    if (withMac && (dmgs.intel || DRY)) add(dmgs.intel, `Alternate-Commander-${version}-macOS-Intel.dmg`);
    const exists = run('gh', ['release', 'view', tag], { capture: true, soft: true, always: true });
    if (exists.code === 0) {
      // the release exists already (e.g. a Mac-only run after a Windows one): only add / replace the files of this run
      const r = run('gh', ['release', 'upload', tag, ...assets, '--clobber'], { soft: true });
      if (!DRY) log(r.code === 0 ? `GitHub release ${tag} already existed: the files of this run were added.` : `Warning: the files could not be added to the GitHub release ${tag}.`);
    } else {
      const body = [
        `## Alternate Commander ${version}`, '', notes, '',
        '### Downloads',
        withWin ? `- **Windows 10/11:** \`Alternate-Commander-${version}-Windows-portable.exe\` (portable, no installation)` : '',
        withLinux && appImage ? `- **Linux x86_64:** \`Alternate-Commander-${version}-Linux-x86_64.AppImage\` (\`chmod +x\`, then run) or \`curl -fsSL ${URL_BASE}/install-linux.sh | bash\`` : '',
        `- **macOS (Apple Silicon and Intel):** in Terminal: \`curl -fsSL ${URL_BASE}/install-mac.sh | bash\``, '',
        `The program updates itself (Configuration > Check for Updates). The newest files are always at ${URL_BASE}`, '',
      ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
      const nf = path.join(os.tmpdir(), 'commander-release-notes.md');
      if (!DRY) fs.writeFileSync(nf, body);
      const r = run('gh', ['release', 'create', tag, ...assets, '--title', `Alternate Commander ${version}`, '--notes-file', nf, '--target', run('git', ['branch', '--show-current'], { capture: true, always: true, soft: true }).out || 'main', '--latest'], { soft: true });
      if (!DRY) log(r.code === 0 ? `GitHub release ${tag} created.` : `Warning: the GitHub release ${tag} could not be created (the files are on the site anyway).`);
      if (!DRY) fs.rmSync(nf, { force: true });
    }
  }
  // the virus scan of the new files and the links to the reports on the site (some minutes); only with a personal key, see tools/virustotal.js.
  // The release is already published: a failure here is only a warning.
  if (!DRY && !flags.has('--no-virustotal') && (process.env.VT_API_KEY || fs.existsSync(path.join(__dirname, 'virustotal.key')))) {
    log('Checking the new files with VirusTotal ...');
    if (run('node', [path.join('tools', 'virustotal.js'), OUT], { soft: true }).code !== 0) log('Warning: the VirusTotal check did not finish; run: node tools/virustotal.js');
  }
  // manifests of winget / Scoop / Chocolatey / Homebrew for this version (written to packaging/, they are submitted by hand: see packaging/README.md)
  if (!flags.has('--no-github-release') && !DRY) { run('node', [path.join('tools', 'packaging.js'), version], { soft: true }); }
  log(`Done: ${version} is on the site. Programs offer the update at their next start (Configuration > Check for Updates...).`);
})().catch((e) => die(e.stack || e.message));
