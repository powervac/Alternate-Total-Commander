'use strict';
// The build on an own Mac (tools/macbuild.js, tools/build-mac.sh): the "Mac" is a folder on this computer, git is real, npm / node / clang are small stand-ins.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const mac = require('../tools/macbuild');

const BASH = process.platform === 'win32' ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'D:\\Program Files\\Git\\bin\\bash.exe'].find((f) => fs.existsSync(f)) : 'bash';
const posix = (p) => (process.platform === 'win32' ? p.replace(/^([A-Z]):/i, (_m, d) => '/' + d.toLowerCase()).replace(/\\/g, '/') : p);
const SETTINGS = { host: 'me@mac.test', port: '22', key: '', dir: 'atc-build' };
const REPO = 'https://example.test/repo.git';

/** a "Mac": the home folder, stand-ins for the programs, a repository with one commit */
function machine(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'macbuild-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const home = path.join(dir, 'home'), bin = path.join(dir, 'bin'), repo = path.join(dir, 'repo'), out = path.join(dir, 'out');
  for (const d of [home, bin, path.join(repo, 'src', 'main')]) fs.mkdirSync(d, { recursive: true });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/\ndist/\nsrc/main/oauth-defaults.json\n');
  fs.writeFileSync(path.join(repo, 'src', 'main', 'main.js'), '');
  fs.writeFileSync(path.join(repo, 'version'), '1.2.3');
  git('add', '-A'); git('commit', '-q', '-m', 'one');
  const tool = (name, text) => fs.writeFileSync(path.join(bin, name), '#!/bin/bash\n' + text + '\n', { mode: 0o755 });
  tool('node', 'case "$1" in -p) echo ${FAKE_NODE:-22};; -v) echo v${FAKE_NODE:-22};; install.js) echo "$npm_config_arch" > ffmpeg;; esac');
  tool('npm', 'cat; mkdir -p node_modules/ffmpeg-static; echo host > node_modules/ffmpeg-static/ffmpeg');
  tool('npx', 'a=$(cat node_modules/ffmpeg-static/ffmpeg); k=$(cat src/main/oauth-defaults.json 2>/dev/null || true); mkdir -p dist; v=$(cat version); case "$*" in *--arm64*) echo "$a $k" > dist/Commander-$v-arm64.dmg;; *--x64*) echo "$a $k" > dist/Commander-$v.dmg;; esac');
  tool('lipo', 'case "$(cat "$2")" in arm64) echo ${FAKE_LIPO:-arm64};; x64) echo x86_64;; esac');
  tool('clang', ':');
  tool('caffeinate', 'shift; exec "$@"');
  const asked = [];
  const env = { ...process.env, HOME: posix(home), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${posix(repo).replace(/^\/([a-z])\//, '$1:/')}.insteadOf`, GIT_CONFIG_VALUE_0: REPO };
  const place = (p) => (p.startsWith('me@mac.test:') ? path.join(home, p.slice('me@mac.test:'.length)) : p);
  const run = async (file, args, o = {}) => {
    asked.push([file, ...args]);
    if (file === 'scp') { try { fs.copyFileSync(place(args[args.length - 2]), place(args[args.length - 1])); return { code: 0, out: '' }; } catch (e) { return { code: 1, out: e.message }; } }
    // the script puts the folders of Homebrew first: the stand-ins are functions of the shell, so that they win everywhere
    const names = ['node', 'npm', 'npx', 'lipo', 'clang'].map((n) => `${n}() { "${posix(bin)}/${n}" "$@"; }; export -f ${n}`).join('; ');
    const r = spawnSync(BASH, ['-c', `${names}; export PATH="${posix(bin)}:$PATH"; ${args[args.length - 1]}`], { env: { ...env, ...m.env }, encoding: 'utf8', input: o.input ? fs.readFileSync(o.input, 'utf8').replace(/\r/g, '') : '' });
    return { code: r.status, out: (r.stdout + r.stderr).trim() };
  };
  const m = { dir, home, repo, out, git, run, asked, env: {}, job: (x = {}) => ({ repo: REPO, commit: git('rev-parse', 'HEAD'), version: '1.2.3', out, ...x }) };
  return m;
}
const skip = !BASH && 'no bash here';

test('settings: nothing set, the defaults, strange values', () => {
  assert.strictEqual(mac.settings({}, {}), null);
  assert.deepStrictEqual(mac.settings({ macHost: 'a@1.2.3.4' }, {}), { host: 'a@1.2.3.4', port: '22', key: '', dir: 'alternate-commander-build' });
  assert.strictEqual(mac.settings({ macHost: 'a@b', macKey: '~/.ssh/k' }, {}).key, os.homedir() + '/.ssh/k');
  assert.strictEqual(mac.settings({ macHost: 'a@b' }, { RELEASE_MAC_HOST: 'c@d' }).host, 'c@d');
  for (const x of [{ macHost: '-oProxyCommand=x' }, { macHost: 'a@b; rm' }, { macHost: 'a@b', macPort: 'x' }, { macHost: 'a@b', macDir: '../x' }, { macHost: 'a@b', macDir: "a'b" }, { macHost: 'a@b', macDir: '.ssh' }]) assert.throws(() => mac.settings(x, {}), JSON.stringify(x));
});

test('a Mac that does not answer, or is none', async () => {
  assert.match(await mac.check(SETTINGS, async () => ({ code: 255, out: 'ssh: timed out' })), /does not answer.*timed out/);
  assert.match(await mac.check(SETTINGS, async () => ({ code: 0, out: 'Linux' })), /not a Mac/);
  assert.strictEqual(await mac.check(SETTINGS, async () => ({ code: 0, out: 'welcome\nDarwin' })), '');
});

test('both files are built from the commit, each with its own ffmpeg and with the app keys; the second time in the same folder', { skip }, async (t) => {
  const m = machine(t), keys = path.join(m.dir, 'keys.json');
  fs.writeFileSync(keys, 'KEYS');
  const r = await mac.build(SETTINGS, m.job({ keys }), m.run);
  assert.strictEqual(r.error, undefined, r.error);
  assert.deepStrictEqual(r.files.map((f) => [path.basename(f), fs.readFileSync(f, 'utf8').trim()]), [['Commander-1.2.3-arm64.dmg', 'arm64 KEYS'], ['Commander-1.2.3.dmg', 'x64 KEYS']]);
  assert.ok(!fs.existsSync(path.join(m.home, '.atc-build-keys.json')), 'the keys do not stay in the home folder');
  assert.ok(!fs.existsSync(path.join(m.home, 'atc-build', 'src', 'main', 'oauth-defaults.json')), 'nor in the folder of the build');
  fs.writeFileSync(path.join(m.home, 'atc-build', 'version'), 'changed by hand');
  fs.writeFileSync(path.join(m.repo, 'version'), '1.2.4'); m.git('commit', '-q', '-am', 'two');
  const two = await mac.build(SETTINGS, m.job({ version: '1.2.4' }), m.run);
  assert.strictEqual(two.error, undefined, two.error);
  assert.strictEqual(fs.readFileSync(two.files[1], 'utf8').trim(), 'x64', 'no keys were sent this time: the old ones are gone');
  assert.ok(!fs.existsSync(path.join(m.home, 'atc-build', 'dist', 'Commander-1.2.3.dmg')));
});

test('what can go wrong: a foreign folder, an old Node.js, a wrong ffmpeg, another version, a commit that is not there', { skip }, async (t) => {
  const m = machine(t), mine = path.join(m.home, 'atc-build');
  const fails = async (re, x) => assert.match((await mac.build(SETTINGS, m.job(x), m.run)).error || 'no error', re);
  fs.mkdirSync(mine); fs.writeFileSync(path.join(mine, 'photo'), 'x');
  await fails(/exists and was not made by this script/);
  assert.ok(fs.existsSync(path.join(mine, 'photo')), 'nothing of the user is deleted');
  fs.rmSync(mine, { recursive: true });
  const keys = path.join(m.dir, 'keys.json'); fs.writeFileSync(keys, 'KEYS');
  m.env = { FAKE_NODE: '16' }; await fails(/Node\.js 20 or newer/, { keys });
  assert.ok(!fs.existsSync(path.join(m.home, '.atc-build-keys.json')), 'the keys are gone also after an error');
  m.env = { FAKE_LIPO: 'x86_64' }; await fails(/ffmpeg is not for arm64/);
  m.env = {};
  await fails(/Commander-9\.9\.9-arm64\.dmg did not come/, { version: '9.9.9' });
  await fails(/failed/, { commit: 'f'.repeat(40) });
  const before = m.asked.length;
  await fails(/strange address/, { commit: "x'; rm -rf ~" });
  await fails(/strange address/, { repo: 'ssh://x' });
  assert.strictEqual(m.asked.length, before, 'nothing was started');
});

test('the Mac works before the release goes on with the Windows build, also when the app keys are sent first', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macbuild-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keys = path.join(dir, 'keys.json'); fs.writeFileSync(keys, 'KEYS');
  const seen = [];
  let end;
  const run = (file) => { seen.push(file); return file === 'ssh' ? new Promise((r) => { end = r; }) : Promise.resolve({ code: 0, out: '' }); };
  let done;
  await new Promise((started) => { done = mac.build(SETTINGS, { repo: REPO, commit: 'main', version: '1', out: path.join(dir, 'out'), keys, started }, run); });
  assert.deepStrictEqual(seen, ['scp', 'ssh'], 'the build runs and is not finished yet');
  end({ code: 1, out: 'broken' });
  assert.match((await done).error, /broken/);
});
