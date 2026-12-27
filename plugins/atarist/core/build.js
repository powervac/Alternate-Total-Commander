'use strict';
// node plugins/atarist/core/build.js <clone of github.com/bbbradsmith/hatariB with its submodule zlib> [folder for the parts] -> ../hatari.js, ../hatari.wasm
// Needs Emscripten (EMSDK=<folder>, else D:\AI\emsdk); no cmake, no make, no other compiler. The commits that were used are in README.md.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const src = path.resolve(process.argv[2] || '.'), out = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'hatari-build'));
const emcc = path.join(process.env.EMSDK || 'D:\\AI\\emsdk', 'upstream', 'emscripten', process.platform === 'win32' ? 'emcc.exe' : 'emcc');
const H = path.join(src, 'hatari', 'src'), CPU = path.join(H, 'cpu');
fs.mkdirSync(out, { recursive: true });

const run = (exe, args, o = {}) => new Promise((ok, no) => {
  const p = spawn(exe, args, { cwd: out, stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'], ...o.spawn });
  const got = [], err = [];
  p.stdout.on('data', (d) => got.push(d));
  p.stderr.on('data', (d) => err.push(d));
  p.on('error', no);
  p.on('close', (code) => (code ? no(new Error(`${args.slice(-1)}: ${Buffer.concat(err).toString().slice(0, 3000)}`)) : ok(Buffer.concat(got))));
  if (o.stdin) p.stdin.end(o.stdin);
});
/** a file of the build, only when it is another one than before */
const put = (name, text) => { const f = path.join(out, name); if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text) fs.writeFileSync(f, text); };
const newer = (f, than) => fs.existsSync(f) && than.every((t) => fs.statSync(f).mtimeMs > fs.statSync(t).mtimeMs);

const CONFIG = ['LIBZ', 'ZLIB_H', 'STRINGS_H', 'SYS_TIME_H', 'UTIME_H', 'SETENV', 'SELECT', 'GETTIMEOFDAY', 'NANOSLEEP', 'ALPHASORT', 'SCANDIR', 'STATVFS', 'FSEEKO', 'FTELLO', 'DIRENT_D_TYPE', 'GLOB_H', 'SYS_IOCTL_H', 'TERMIOS_H'];
const MAIN = `acia audio avi_record bios blitter cart cfgopts clocks_timings configuration options change control cycInt cycles dialog dmaSnd fdc file floppy
 floppy_ipf floppy_stx gemdos hdc ide ikbd ioMem ioMemTabST ioMemTabSTE ioMemTabTT ioMemTabFalcon joy keymap m68000 main midi memorySnapShot mfp nf_scsidrv
 ncr5380 paths psg printer resolution rs232 reset rtc scandir scc scu_vme stMemory screen screenConvert screenSnapShot shortcut sound spec512 statusbar str utils
 vdi inffile video wavFormat xbios ymFormat lilo unzip createBlankImage dim msa st zip falcon/crossbar falcon/microphone falcon/nvram falcon/videl falcon/dsp
 debug/log debug/debugui debug/breakcond debug/debugcpu debug/debugInfo debug/evaluate debug/history debug/symbols debug/vars debug/profile debug/profilecpu
 debug/profiledsp debug/natfeats debug/console debug/68kDisass gui-sdl/dlgAbout gui-sdl/dlgAlert gui-sdl/dlgCpu gui-sdl/dlgDevice gui-sdl/dlgFileSelect
 gui-sdl/dlgFloppy gui-sdl/dlgHalt gui-sdl/dlgHardDisk gui-sdl/dlgJoystick gui-sdl/dlgKeyboard gui-sdl/dlgMain gui-sdl/dlgMemory gui-sdl/dlgNewDisk gui-sdl/dlgRom
 gui-sdl/dlgScreen gui-sdl/dlgSound gui-sdl/dlgSystem gui-sdl/sdlgui cpu/cpummu cpu/cpummu030 cpu/debug cpu/disasm cpu/newcpu_common cpu/newcpu cpu/readcpu
 cpu/writelog cpu/fpp cpu/fpp_native cpu/fpp_softfloat cpu/softfloat/softfloat cpu/softfloat/softfloat_decimal cpu/softfloat/softfloat_fpsp cpu/machdep/m68k cpu/custom
 cpu/events cpu/memory cpu/hatari-glue`.split(/\s+/);
const MADE = ['tos', 'cpudefs', 'cpustbl', ...[0, 11, 13, 20, 21, 22, 23, 24, 31, 32, 33, 34, 35, 40, 50].map((n) => 'cpuemu_' + n)];
const CORE = ['core', 'core_file', 'core_input', 'core_disk', 'core_config', 'core_osk', 'core_sdl2'];
const ZLIB = ['adler32', 'compress', 'crc32', 'deflate', 'gzclose', 'gzlib', 'gzread', 'gzwrite', 'infback', 'inffast', 'inflate', 'inftrees', 'trees', 'uncompr', 'zutil'];

(async () => {
  fs.writeFileSync(path.join(out, 'config.h'), CONFIG.map((c) => `#define HAVE_${c} 1\n`).join('') + '#define BIN2DATADIR "."\n');
  // the commands of the processor are written by two small programs, which run in node here
  const tool = (name, files) => run(emcc, ['-O1', '-w', '-I' + CPU, '-I' + out, '-sNODERAWFS', '-sEXIT_RUNTIME', '-sALLOW_MEMORY_GROWTH', '-sSTACK_SIZE=1MB', ...files, '-o', name + '.js']);
  if (!fs.existsSync(path.join(out, 'cpustbl.c'))) {
    await tool('build68k', [path.join(CPU, 'build68k.c'), path.join(CPU, 'writelog.c')]);
    fs.writeFileSync(path.join(out, 'cpudefs.c'), await run(process.execPath, ['build68k.js'], { stdin: fs.readFileSync(path.join(CPU, 'table68k')) }));
    await tool('gencpu', ['cpudefs.c', path.join(CPU, 'gencpu.c'), path.join(CPU, 'readcpu.c')]);
    await run(process.execPath, ['gencpu.js']);
    console.log('processor written');
  }
  // EmuTOS with our handler of the keyboard, see emutos.js
  const rom = require('./emutos.js')(fs.readFileSync(path.join(src, 'emutos', 'etos1024k.img')));
  const tos = fs.readFileSync(path.join(H, 'tos.c'), 'utf8').replace('"../../emutos/etos1024k.h"', '"rom.h"').replace(/"\.\.\/\.\.\/emutos\//g, JSON.stringify(path.join(src, 'emutos').replace(/\\/g, '/') + '/').slice(0, -1));
  put('rom.h', `#define etos1024k_len ${rom.length}\nconst uint8_t etos1024k[etos1024k_len] = {${rom.toString('hex').replace(/../g, '0x$&,').replace(/.{160}/g, '$&\n')}};\n`);
  put('tos.c', `// ${require('crypto').createHash('sha256').update(rom).digest('hex')}\n${tos}`);
  const flags = ['-w', '-fwrapv', '-DHAVE_UNISTD_H', ...(process.env.ST_DEBUG ? ['-DST_DEBUG'] : []), '-D__LIBRETRO__', '-DSHORTHASH="altcom"', '-sSUPPORT_LONGJMP=wasm', ...[out, path.join(src, 'SDL2-include'), path.join(src, 'zlib'), path.join(src, 'libretro'),
    path.join(H, 'includes'), path.join(H, 'debug'), path.join(H, 'falcon'), CPU, path.join(CPU, 'softfloat'), H].map((d) => '-I' + d)];
  const jobs = [
    ...MAIN.map((f) => [path.join(H, f + '.c'), f.replace(/\//g, '_')]),
    ...MADE.map((f) => [path.join(out, f + '.c'), f]),
    ...CORE.map((f) => [path.join(src, 'core', f + '.c'), 'x_' + f]),
    ...ZLIB.map((f) => [path.join(src, 'zlib', f + '.c'), 'z_' + f]),
    [path.join(__dirname, 'front.c'), 'front'],
  ].map(([c, o]) => [c, path.join(out, o + '.o')]);
  const todo = jobs.filter(([c, o]) => !newer(o, [c])), bad = [];
  console.log(`${todo.length} files to compile`);
  await Promise.all([...Array(Math.max(2, Math.floor(os.cpus().length / 2)))].map(async () => {
    while (todo.length) {
      const [c, o] = todo.shift();
      await run(emcc, [...flags, /cpuemu_(?!0|11|13)/.test(c) ? '-Os' : '-O3', '-c', '-o', o, c]).catch((e) => bad.push(`${path.basename(c)}: ${e.message}`));
    }
  }));
  if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
  const to = path.join(process.env.ST_DEBUG ? out : path.join(__dirname, '..'), 'hatari.js'); // ST_DEBUG=1: with the debugger, stays in the folder of the parts
  fs.writeFileSync(path.join(out, 'link.rsp'), jobs.map(([, o]) => '"' + o.replace(/\\/g, '/') + '"').join('\n'));
  await run(emcc, ['-O3', '-sSUPPORT_LONGJMP=wasm', '-sMODULARIZE', '-sEXPORT_NAME=Hatari', '-sENVIRONMENT=web,node', '-sALLOW_MEMORY_GROWTH', '-sINITIAL_MEMORY=64MB', '-sSTACK_SIZE=1MB',
    '-sFORCE_FILESYSTEM', '-Wl,--wrap=FDC_DiskController_WriteWord,--wrap=core_disk_save', '-sEXPORTED_RUNTIME_METHODS=ccall,FS,HEAPU8,HEAP16,HEAPU32', '-sEXPORTED_FUNCTIONS=_malloc,_free', '@link.rsp', '-o', to]);
  for (const f of ['hatari.js', 'hatari.wasm']) console.log(f, fs.statSync(path.join(path.dirname(to), f)).size);
})().catch((e) => { console.error(e.message); process.exit(1); });
