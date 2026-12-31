'use strict';
// Builds the macOS files on a Mac of your own over ssh (tools/build-mac.sh runs there); release.js takes GitHub when that does not work.
//   node tools/macbuild.js     tries it with the commit that is on GitHub now: nothing is published, the files go to dist-release/mac-try
// The Mac needs: System Settings > General > Sharing > Remote Login, the ssh key of this computer, git and clang (xcode-select --install), Node.js 20.
// Settings in tools/release.local.json (or RELEASE_MAC_HOST ...): macHost "user@address"; also macPort [22], macKey [the usual key of ssh], macDir.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = 'alternate-commander-build'; // in the home folder of the Mac
const LIMIT = 45 * 60000;

function settings(local = {}, env = process.env) {
  const get = (e, name) => String(env[e] || local[name] || '');
  const s = { host: get('RELEASE_MAC_HOST', 'macHost'), port: get('RELEASE_MAC_PORT', 'macPort') || '22', key: get('RELEASE_MAC_KEY', 'macKey').replace(/^~(?=[\\/])/, () => os.homedir()), dir: get('RELEASE_MAC_DIR', 'macDir') || DIR };
  if (!s.host) return null;
  if (!/^[\w.-]+@[\w.:-]+$/.test(s.host)) throw new Error('macHost must look like user@address.');
  if (!/^\d+$/.test(s.port)) throw new Error('macPort must be a number.');
  if (!/^[\w-][\w.-]*$/.test(s.dir)) throw new Error('macDir must be the name of a folder.');
  return s;
}

/** a program -> { code, out }; input: a file for its input, show: its output goes to the screen and into the file show */
function program(file, args, { input, show, limit = 60000 } = {}) {
  return new Promise((resolve) => {
    const src = input ? fs.openSync(input, 'r') : 'ignore', log = show ? fs.openSync(show, 'w') : 'pipe';
    const p = spawn(file, args, { stdio: [src, log, log], windowsHide: true });
    if (input) fs.closeSync(src);
    if (show) fs.closeSync(log);
    let out = '';
    if (!show) for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
    const timer = setTimeout(() => p.kill(), limit);
    const end = (code, text) => { clearTimeout(timer); resolve({ code, out: (text || (show ? fs.readFileSync(show, 'utf8') : out)).trim() }); };
    p.on('error', (e) => end(-1, e.message));
    p.on('close', (code) => end(code === null ? -1 : code));
  });
}

const options = (s, port) => [...(s.key ? ['-i', s.key] : []), port, s.port, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=8'];

/** -> '' when the Mac answers, else what is wrong */
async function check(s, run = program) {
  const r = await run('ssh', [...options(s, '-p'), s.host, 'uname -s']);
  if (r.code !== 0) return 'the Mac does not answer: ' + (r.out.split('\n').pop() || 'no reason given');
  return /^Darwin$/m.test(r.out) ? '' : 'this is not a Mac';
}

/** builds a commit that is on GitHub -> { files } or { error }; never throws. started() is called when the Mac works: from then on this program may be busy */
async function build(s, { repo, commit, version, out, keys, started = () => {} }, run = program) {
  try {
    if (!/^https:\/\/[\w./-]+$/.test(repo) || !/^[\w./-]+$/.test(commit)) return { error: 'a strange address of the repository or of the commit' };
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    if (keys && fs.existsSync(keys)) {
      const k = await run('scp', ['-p', ...options(s, '-P'), keys, `${s.host}:.${s.dir}-keys.json`]);
      if (k.code !== 0) return { error: 'the app keys could not be sent: ' + k.out.split('\n').pop() };
    }
    const show = path.join(out, 'build.log');
    // caffeinate: the Mac does not fall asleep meanwhile
    const work = run('ssh', [...options(s, '-p'), s.host, `caffeinate -is bash -s -- '${repo}' '${commit}' '${s.dir}'`], { input: path.join(__dirname, 'build-mac.sh'), show, limit: LIMIT });
    started();
    const r = await work;
    if (r.code !== 0) return { error: `the build on the Mac failed (all of it: ${show}):\n` + r.out.split('\n').slice(-8).join('\n') };
    const names = [`Commander-${version}-arm64.dmg`, `Commander-${version}.dmg`];
    for (const n of names) {
      const c = await run('scp', [...options(s, '-P'), `${s.host}:${s.dir}/dist/${n}`, path.join(out, n)], { limit: 10 * 60000 });
      if (c.code !== 0 || !fs.existsSync(path.join(out, n))) return { error: `${n} did not come from the Mac: ` + c.out.split('\n').pop() };
    }
    return { files: names.map((n) => path.join(out, n)) };
  } catch (e) { return { error: e.message }; }
}

/** the address of the repository, as anybody can read it */
const address = () => execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim().replace(/^git@github\.com:/, 'https://github.com/');

module.exports = { settings, check, build, address };

if (require.main === module) (async () => {
  const file = path.join(__dirname, 'release.local.json');
  const s = settings(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
  if (!s) throw new Error('No Mac is set: put "macHost": "user@address" into tools/release.local.json.');
  const wrong = await check(s);
  if (wrong) throw new Error(wrong);
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
  git('fetch', '--quiet', 'origin');
  const commit = git('rev-parse', 'origin/main'), version = JSON.parse(git('show', commit + ':package.json')).version;
  console.log(`Building ${version} (${commit.slice(0, 7)}) on ${s.host} ...`);
  const r = await build(s, { repo: address(), commit, version, out: path.join(ROOT, 'dist-release', 'mac-try'), keys: path.join(ROOT, 'src', 'main', 'oauth-defaults.json') });
  if (r.error) throw new Error(r.error);
  console.log('Done, nothing was published:\n' + r.files.join('\n'));
})().catch((e) => { console.error(e.message); process.exit(1); });
