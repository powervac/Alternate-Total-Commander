'use strict';
// node plugins/apple2/core/build.js <folder with clones of github.com/whscullin/apple2js and github.com/whscullin/cpu6502 side by side> -> ../apple2.js
// (needs esbuild: ESBUILD=<folder of the package>, else D:\AI\esbuild\node_modules\esbuild). The commits that were used are in README.md.
// Left out on purpose: every ROM of Apple (js/roms/system, js/roms/character, js/roms/cards/disk2) and apple2shader (GPL-2.0).
const fs = require('fs');
const path = require('path');
const src = path.resolve(process.argv[2] || '.');
const esbuild = require(process.env.ESBUILD || 'D:\\AI\\esbuild\\node_modules\\esbuild');
const js = path.join(src, 'apple2js', 'js');

const ROMS = `import ROM from ${JSON.stringify(path.join(js, 'roms', 'rom.ts'))};
export const systemRom = { start: 0xd0, data: new Uint8Array(0) };
export const characterRom = new Uint8Array(2048);
export const bootRom = new Uint8Array(256), moreRom = new Uint8Array(2048);
export class SystemROM extends ROM { constructor() { super(systemRom.start, 0xff, systemRom.data); } }
export const BOOTSTRAP_ROM_16 = bootRom, BOOTSTRAP_ROM_13 = bootRom;`;
function change(text, list, file) {
  for (const [a, b] of list) { if (text.split(a).length !== 2) throw new Error(`${file} has changed: ${a}`); text = text.replace(a, () => b); }
  return text;
}
const parts = {
  name: 'parts',
  setup(b) {
    b.onResolve({ filter: /^appleroms$/ }, () => ({ path: 'appleroms', namespace: 'own' }));
    b.onResolve({ filter: /roms\/cards\/disk2$/ }, () => ({ path: 'appleroms', namespace: 'own' }));
    b.onResolve({ filter: /^apple2shader$/ }, () => ({ path: 'shader', namespace: 'own' }));
    b.onLoad({ filter: /.*/, namespace: 'own' }, (a) => ({ contents: a.path === 'shader' ? 'export const screenEmu = {};' : ROMS, loader: 'js', resolveDir: js }));
    b.onLoad({ filter: /[\\/]js[\\/]apple2\.ts$/ }, (a) => ({
      loader: 'ts',
      contents: "import { SystemROM, characterRom as ownFont } from 'appleroms';\n" + change(fs.readFileSync(a.path, 'utf8').replace(/\r/g, ''), [
        ['import(\n            `./roms/system/${options.rom}`\n        )', 'Promise.resolve({ default: SystemROM })'],
        ['import(\n            `./roms/character/${options.characterRom}`\n        )', 'Promise.resolve({ default: ownFont })'],
        // while a disk is read the computer works as fast as it can: 14 ms of every picture
        ['            if (this.theDebugger) {\n                this.theDebugger.stepCycles(step);', '            for (const end = performance.now() + 14; this.loading() && performance.now() < end;) this.cpu.stepCycles(5000);\n            if (this.theDebugger) {\n                this.theDebugger.stepCycles(step);'],
        ['    run() {\n', '    loading = () => false;\n\n    run() {\n']
      ], 'apple2.ts')
    }));
    // PLY and PLX are commands of the 65C02, the Apple II Plus has a 6502: PLA TAY PLA TAX instead (free bytes follow)
    b.onLoad({ filter: /roms[\\/]cards[\\/]smartport\.ts$/ }, (a) => ({ loader: 'ts', contents: change(fs.readFileSync(a.path, 'utf8').replace(/\r/g, ''), [['0x6a,0x7a,0xfa,0x68,0x60,0x00,0x00,0x00,', '0x6a,0x68,0xa8,0x68,0xaa,0x68,0x60,0x00,']], 'smartport.ts') }));
    // a loaded state goes into the memory that is there: the screen looks at parts of it
    b.onLoad({ filter: /[\\/]js[\\/]ram\.ts$/ }, (a) => ({ loader: 'ts', contents: change(fs.readFileSync(a.path, 'utf8').replace(/\r/g, ''), [['this.mem = new Uint8Array(state.mem);', '(this.mem as Uint8Array).set(state.mem);']], 'ram.ts') }));
    b.onLoad({ filter: /[\\/]cards[\\/]disk2\.ts$/ }, (a) => ({
      loader: 'ts',
      contents: "import { moreRom } from 'appleroms';\n" + change(fs.readFileSync(a.path, 'utf8').replace(/\r/g, ''), [
        ['read(_page: byte, off: byte) {\n', 'read(page: byte, off: byte) {\n        if (page >= 0xc8) return moreRom[((page - 0xc8) << 8) | off];\n'],
        ["this.worker = new Worker('dist/format_worker.bundle.js');", 'return;']
      ], 'disk2.ts')
    }));
  }
};
esbuild.build({
  entryPoints: [path.join(__dirname, 'main.ts')], bundle: true, minify: true, format: 'iife', target: 'chrome120', outfile: path.join(__dirname, '..', 'apple2.js'),
  alias: { js, '@whscullin/cpu6502': path.join(src, 'cpu6502', 'js', 'index.ts') }, plugins: [parts], legalComments: 'none', metafile: true, tsconfigRaw: { compilerOptions: { useDefineForClassFields: false } }
}).then((r) => {
  const used = Object.keys(r.metafile.inputs);
  const bad = used.filter((f) => /roms[\\/](system|character)|roms[\\/]cards[\\/]disk2/.test(f));
  if (bad.length) throw new Error('A ROM of Apple is in the build: ' + bad);
  console.log(`apple2.js ${fs.statSync(path.join(__dirname, '..', 'apple2.js')).size} bytes from ${used.length} files; ROM files: ${used.filter((f) => /roms/.test(f)).map((f) => path.basename(f))}`);
}).catch((e) => { console.error(e.message); process.exit(1); });
