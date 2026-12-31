'use strict';
// node plugins/cpc/core/build.js <clone of github.com/libretro/libretro-cap32> [folder for the parts] -> ../cap32.js, ../cap32.wasm
// Needs Emscripten (EMSDK=<folder>, else D:\AI\emsdk); no make, no other compiler. The commit that was used is in README.md.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const src = path.resolve(process.argv[2] || '.'), out = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'cap32-build'));
const emcc = path.join(process.env.EMSDK || 'D:\\AI\\emsdk', 'upstream', 'emscripten', process.platform === 'win32' ? 'emcc.exe' : 'emcc');
fs.mkdirSync(out, { recursive: true });
const run = (args) => new Promise((ok, no) => {
  const p = spawn(emcc, args, { cwd: out, stdio: ['ignore', 'inherit', 'pipe'] }), err = [];
  p.stderr.on('data', (d) => err.push(d));
  p.on('error', no);
  p.on('close', (code) => (code ? no(new Error(`${args.slice(-1)}: ${Buffer.concat(err).toString().slice(0, 3000)}`)) : ok()));
});

(async () => {
  // the list of the sources is the one of the project itself
  const list = [...fs.readFileSync(path.join(src, 'Makefile.common'), 'utf8').matchAll(/\$\((CORE_DIR|LIBRETRO_COMM_DIR)\)\/(\S+\.c)\b/g)].map((m) => (m[1] === 'CORE_DIR' ? '' : 'libretro-common/') + m[2]);
  const flags = ['-w', '-O3', '-fwrapv', '-D__LIBRETRO__', '-DINLINE=inline', ...['', 'cap32', 'libretro', 'libretro/microui', 'libretro-common/include'].map((d) => '-I' + path.join(src, d))];
  const jobs = [...list.map((f) => [path.join(src, f), path.join(out, f.replace(/[\\/]/g, '_') + '.o')]), [path.join(__dirname, 'front.c'), path.join(out, 'front.o')]];
  const todo = jobs.filter(([c, o]) => !fs.existsSync(o) || fs.statSync(o).mtimeMs < fs.statSync(c).mtimeMs), bad = [];
  console.log(`${todo.length} files to compile`);
  await Promise.all([...Array(Math.max(2, Math.floor(os.cpus().length / 2)))].map(async () => {
    while (todo.length) {
      const [c, o] = todo.shift();
      await run([...flags, '-c', '-o', o, c]).catch((e) => bad.push(`${path.basename(c)}: ${e.message}`));
    }
  }));
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  fs.writeFileSync(path.join(out, 'link.rsp'), jobs.map(([, o]) => '"' + o.replace(/\\/g, '/') + '"').join('\n'));
  await run(['-O3', '-sMODULARIZE', '-sEXPORT_NAME=Cap32', '-sENVIRONMENT=web,node', '-sALLOW_MEMORY_GROWTH', '-sINITIAL_MEMORY=32MB', '-sSTACK_SIZE=1MB', '-sFORCE_FILESYSTEM',
    '-sEXPORTED_RUNTIME_METHODS=ccall,FS,HEAPU8,HEAP16,HEAPU32', '-sEXPORTED_FUNCTIONS=_malloc,_free', '@link.rsp', '-o', path.join(__dirname, '..', 'cap32.js')]);
  for (const f of ['cap32.js', 'cap32.wasm']) console.log(f, fs.statSync(path.join(__dirname, '..', f)).size);
})().catch((e) => { console.error(e.message); process.exit(1); });
