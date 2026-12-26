'use strict';
// Starts an installed native plugin (dosbox) on this system: builds its zip, installs it from a local catalog as the program does, runs small DOS
// programs in it and looks at what they wrote. Used by the workflow "Check DOSBox plugin" (Linux under Xvfb, macOS); also runs on Windows.
//   node tools/check-native-plugin.js [folder for screenshots]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const { build, OUT } = require('./plugins');
const { create } = require('../src/main/plugins');
const run = require('../src/main/pluginrun');

const shots = process.argv[2] || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok    ' : 'FAILED'} ${name} ${more}`); };
async function until(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await wait(200); } return false; }

(async () => {
  const system = `${process.platform}-${process.arch}`;
  const p = await build('dosbox');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'native-\u0442\u0435\u0441\u0442 '));
  const srv = http.createServer((q, r) => {
    const name = path.basename(q.url.split('?')[0]);
    if (name === 'catalog.json') r.end(JSON.stringify({ format: 1, plugins: [p] })); else fs.createReadStream(path.join(OUT, name)).pipe(r);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const plugins = create({ dir: path.join(tmp, 'plugins'), url: `http://127.0.0.1:${srv.address().port}/catalog.json`, appVersion: '99' });
  await plugins.install('dosbox');
  const exe = plugins.program('dosbox');
  const st = fs.statSync(exe);
  check('installed', st.isFile() && (process.platform === 'win32' || (st.mode & 0o111)), `${system} ${exe}`);
  const v = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 20000 });
  check('the program runs', v.status === 0, (v.stdout + v.stderr + (v.error || '')).trim().split('\n').slice(0, 3).join(' | '));

  const game = path.join(tmp, '\u0418\u0433\u0440\u044b 100% & x');
  fs.mkdirSync(game);
  fs.writeFileSync(path.join(game, 'RUN.BAT'), ['@ECHO OFF', 'ECHO started > RAN.TXT', 'MOUNT D / > MNT.TXT', 'VER > VER.TXT', 'ECHO HELLO FROM COMMANDER', ''].join('\r\n'));
  const r = await run.open({ id: 'dosbox', file: path.join(game, 'RUN.BAT') }, { plugins });
  check('start', r.ok, JSON.stringify(r));
  const txt = (n) => { try { return fs.readFileSync(path.join(game, n), 'latin1').trim(); } catch { return ''; } };
  check('a program writes into the folder of the game', await until(() => txt('VER.TXT'), 20000), txt('VER.TXT'));
  check('the game cannot mount other folders', /not permitted/i.test(txt('MNT.TXT')), txt('MNT.TXT'));
  await wait(1500);
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    const png = path.join(shots, `${system}.png`);
    const s = process.platform === 'darwin' ? spawnSync('screencapture', ['-x', png], { encoding: 'utf8' }) : spawnSync('import', ['-window', 'root', png], { encoding: 'utf8' });
    console.log('screenshot', s.status, s.stderr || s.error || '');
  }
  const t = Date.now();
  await run.closeWindow('dosbox');
  check('closing ends the program', Date.now() - t < 2900, `${Date.now() - t} ms`);
  await plugins.remove('dosbox');
  check('removed', !fs.existsSync(path.join(tmp, 'plugins', 'dosbox')));
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
