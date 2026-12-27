'use strict';
// Builds the emulator of the plugin: node plugins/atari8/core/build.js <folder with a clone of github.com/libretro/libretro-atari800>
// (needs Emscripten: EMSDK=<folder>, else D:\AI\emsdk) -> ../atari800.js, ../atari800.wasm. The commit that was used is in README.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const src = path.resolve(process.argv[2] || 'libretro-atari800');
const sdk = process.env.EMSDK || 'D:\\AI\\emsdk';
const emcc = path.join(sdk, 'upstream/emscripten/emcc.py');
const pyDir = path.join(sdk, 'python');
const python = fs.existsSync(pyDir) ? path.join(pyDir, fs.readdirSync(pyDir)[0], process.platform === 'win32' ? 'python.exe' : 'bin/python3') : 'python3';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'atari8-'));
const run = (args) => new Promise((ok, no) => {
  const p = spawn(python, [emcc, ...args], { cwd: src, env: { ...process.env, EM_CONFIG: path.join(sdk, '.emscripten') } });
  let t = '';
  p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; });
  p.on('close', (c) => (c ? no(new Error(args[args.length - 1] + '\n' + t.slice(0, 4000))) : ok()));
});
(async () => {
  const zlib = 'deps/zlib/', rc = 'libretro/libretro-common/';
  const mk = fs.readFileSync(path.join(src, 'Makefile.common'), 'utf8').replace(/\$\(LIBRETRO_COMM_DIR\)/g, 'libretro/libretro-common').replace(/\$\(DEPS_DIR\)/g, 'deps').replace(/\$\(CORE_DIR\)/g, '.');
  const files = [...new Set(mk.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').match(/[\w./-]+\.c\b/g))].concat(path.join(__dirname, 'host.c'));
  const flags = ['-O3', '-DNDEBUG', '-D__LIBRETRO__', '-DHAVE_CONFIG_H', '-DINLINE=inline', '-w', '-Wno-error=implicit-function-declaration', '-I.', '-Iatari800/src', '-Ilibretro', '-I' + rc + 'include', '-I' + zlib];
  const jobs = files.map((f, i) => [f, path.join(out, i + '.o')]);
  const errors = [];
  let n = 0;
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 4) }, async () => { while (n < jobs.length) { const [f, o] = jobs[n++]; try { await run([...flags, '-o', o, '-c', f]); } catch (e) { errors.push(e.message); } } }));
  if (errors.length) throw new Error(errors.join('\n----\n').slice(0, 12000));
  await run(['-O3', ...jobs.map((x) => x[1]), '-o', path.join(__dirname, '..', 'atari800.js'), '-sALLOW_MEMORY_GROWTH=1', '-sFORCE_FILESYSTEM=1', '-sEXPORTED_RUNTIME_METHODS=FS,ccall,HEAPU8,HEAP16', '-sENVIRONMENT=web,node', '-sINVOKE_RUN=0', '--no-entry', '-sSTACK_SIZE=1048576']);
  fs.rmSync(out, { recursive: true, force: true });
  for (const f of ['atari800.js', 'atari800.wasm']) console.log(f, fs.statSync(path.join(__dirname, '..', f)).size);
})().catch((e) => { console.error(e.message); process.exit(1); });
