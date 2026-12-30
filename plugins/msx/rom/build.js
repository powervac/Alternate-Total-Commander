'use strict';
// Builds the BASIC for the MSX plugin: node plugins/msx/rom/build.js (needs the assembler and the linker of SDCC: SDCC=<folder>, usual place D:\AI\sdcc) -> ../basic.rom, 48 KB:
// 32 KB for pages 0 and 1 of one slot (_CODE; bank A), then 16 KB for page 1 of another slot (bank B)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const MODS = ['rom', 'fast', 'bcd', 'lib', 'expr', 'num', 'math', 'tok', 'using', 'edit', 'music', 'gfx', 'msx2', 'stmt', 'sys', 'play', 'file', 'more', 'strings', 'dos', 'boot'];
// where the areas begin and end. In bank A there is a call to compat (rom.s) at five fixed places, the parts of the code lie between them; _CODE8 begins with newstt (rom.s).
// The variables of the MSX2 lie between the rooms (FAF5h-FB02h), and those of a disk ROM (FB20h-FB35h: the slots of the drives) and MUSICF, PLYCNT (FB3Fh, FB40h: the BIOS
// plays music in its interrupt when they are not 0). The queues of PLAY (F975h-FAF4h) stay free: many programs put their machine code there. DATA2 = PARM1, PARM2 of the original
const ENTRIES = [0x4666, 0x4C64, 0x521C, 0x542F, 0x67D0];
const FIX = 0x4024, BANK = 0x40B7; // _FIX is in both banks
const AREAS = {
  _CODE: [0x80, 0x4000], _FIX: [FIX, BANK], _CODE1: [BANK, 0x4601], _CODE8: [0x4601, 0x4666], _CODE3: [0x4669, 0x4C64], _CODE4: [0x4C67, 0x521C], _CODE5: [0x521F, 0x542F], _CODE6: [0x5432, 0x67D0], _CODE7: [0x67D3, 0x8000],
  _CODE2: [0x10000 + BANK, 0x18000], _DATA: [0xF43E, 0xF55E], _DATA2: [0xF6E6, 0xF7C5], _DATA3: [0xFB03, 0xFB20], _DATA4: [0xFB36, 0xFB3F], _DATA5: [0xFB41, 0xFBB0],
};
const bank = (area) => (area === '_CODE2' ? 'b' : /^_CODE[13-8]$/.test(area) ? 'a' : '');
const bin = path.join(process.env.SDCC || 'D:\\AI\\sdcc', 'bin');
const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH };
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'msxrom-'));
const exe = (n) => path.join(bin, n + (process.platform === 'win32' ? '.exe' : ''));
const run = (n, a) => new Promise((ok, no) => {
  const p = spawn(exe(n), a, { cwd: __dirname, env });
  let t = '';
  p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; });
  p.on('close', (c) => { if (t.trim()) console.log(t.trim()); if (c) no(new Error(n + ' failed')); else ok(); });
});
const o = (f) => path.join(out, f + '.rel');
const asm = (f, from = f + '.s') => run('sdasz80', ['-I' + out, '-o', o(f), from]);
/** words.inc for tok.s: a list for every letter (its pointer in wtab, the last one for the signs), each word without that letter, bit 7 in its last sign, then its token (a function: without bit 7); 0 = the end of the list */
function index() {
  const bytes = fs.readFileSync(path.join(__dirname, 'words.h'), 'latin1').split('= {')[1].split('};')[0].match(/'.'|0x[0-9a-f]+/g).map((x) => (x[0] === "'" ? x.charCodeAt(1) : parseInt(x, 16)));
  const lists = Array.from({ length: 27 }, () => []);
  let word = [], n = 0;
  for (const b of bytes) {
    word.push(b);
    if (b < 128) continue;
    const c = (word[0] & 127) - 65, t = n > 0xFC - 0x81 ? n - (0xFC - 0x81) : n + 0x81;
    lists[c >= 0 && c < 26 ? c : 26].push(...(c >= 0 && c < 26 ? word.slice(1) : word), t);
    word = []; n++;
  }
  return 'wtab:\n' + lists.map((_, i) => `\t.dw w${i}\n`).join('') + lists.map((l, i) => `w${i}:\t.db ${[...l, 0]}\n`).join('');
}
/** what a module has and wants: { def: name -> area, ref: names, own: its banks } */
function symbols(m) {
  const r = { m, def: {}, ref: [], own: new Set() };
  let area = '';
  for (const l of fs.readFileSync(o(m), 'latin1').split('\n')) {
    const a = l.match(/^A (\S+) size (\w+)/), s = l.match(/^S (\S+) (Def|Ref)/);
    if (a) { area = a[1]; if (parseInt(a[2], 16) && /^_CODE/.test(area)) r.own.add(bank(area)); }
    if (s && s[2] === 'Ref') r.ref.push(s[1]);
    if (s && s[2] === 'Def') r.def[s[1]] = area;
  }
  return r;
}
(async () => {
  fs.writeFileSync(path.join(out, 'words.inc'), index());
  await Promise.all(MODS.filter((m) => m !== 'stmt').map((m) => asm(m)));
  // A name with _ at its end belongs to a function that other banks call, too: they use the name without it. When all callers see the function, that is the same address, else a jump through farb, fara (rom.s)
  const all = MODS.filter((m) => m !== 'stmt').map(symbols), home = Object.assign({}, ...all.map((x) => x.def));
  fs.writeFileSync(path.join(out, 'far.inc'), Object.keys(home).filter((n) => /^_.*_$/.test(n)).map((n) => `\t.globl ${n}\nb${n.slice(0, -1)} = ${bank(home[n]) === 'b' ? '0x8000' : 0}\n`).join(''));
  await asm('stmt');
  all.push(symbols('stmt')); Object.assign(home, all[all.length - 1].def);
  const want = {}, same = {};
  for (const x of all) for (const r of x.ref) {
    if (home[r] === undefined && home[r + '_'] !== undefined) (want[r] = want[r] || []).push(x);
    else if (home[r] !== undefined && bank(home[r]) && x.m !== 'rom' && r !== 'start' && !(x.m === 'stmt' && /^_.*_$/.test(r)) && [...x.own].some((b) => b && b !== bank(home[r]))) { console.log(`${x.m} uses ${r} of bank ${bank(home[r])}`); process.exitCode = 1; }
  }
  let far = '\t.module far\n\t.globl fara, farb\n\t.area _CODE\n', n = 0;
  for (const [r, who] of Object.entries(want)) {
    const b = bank(home[r + '_']);
    if (!b || who.every((x) => [...x.own].every((y) => y === b))) same[r] = 1; else { far += `\t.globl ${r}_\n${r}::\tcall far${b}\n\t.dw ${r}_\n`; n++; }
  }
  if (process.env.V) console.log(`${n} far:`, Object.keys(want).filter((r) => !same[r]).map((r) => r + '<' + want[r].map((x) => x.m)).join(' '));
  fs.writeFileSync(path.join(out, 'far.s'), far);
  await asm('far', path.join(out, 'far.s'));
  for (const x of all) { const t = fs.readFileSync(o(x.m), 'latin1'); fs.writeFileSync(o(x.m), t.replace(/^S (\S+) Ref/gm, (s, r) => (same[r] ? `S ${r}_ Ref` : s)), 'latin1'); }
  fs.writeFileSync(path.join(out, 'b.lk'), ['-m', '-i', path.join(out, 'b.ihx'), ...Object.entries(AREAS).map(([a, [x]]) => `-b ${a} = 0x${x.toString(16)}`), ...[...MODS, 'far'].map(o), '-e'].join('\n') + '\n');
  await run('sdldz80', ['-n', '-f', path.join(out, 'b.lk')]);
  const map = fs.readFileSync(path.join(out, 'b.map'), 'latin1'), at = (s) => { const m = map.match(new RegExp('([0-9A-F]{8})\\s+' + s + '\\b')); if (!m) throw new Error('no ' + s); return parseInt(m[1], 16); };
  if (process.env.MAP) { fs.writeFileSync(process.env.MAP, map); for (const f of ['words.inc', 'far.inc']) fs.copyFileSync(path.join(out, f), path.join(path.dirname(process.env.MAP), f)); }
  const mem = new Uint8Array(0x20000), used = new Uint8Array(0x20000), call = at('compat');
  for (const x of ENTRIES) mem.set([0xCD, call & 255, call >> 8], x);
  let high = 0, twice = 0;
  for (const l of fs.readFileSync(path.join(out, 'b.ihx'), 'latin1').split('\n')) {
    const c = parseInt(l.slice(1, 3), 16), ad = parseInt(l.slice(3, 7), 16), t = l.slice(7, 9);
    if (t === '04') high = parseInt(l.slice(9, 13), 16) << 16;
    if (t === '00') for (let i = 0; i < c; i++) { const x = high + ad + i; if (used[x]) { twice = twice || x; } used[x] = 1; mem[x] = parseInt(l.substr(9 + i * 2, 2), 16); }
  }
  let total = 0;
  for (const [a, [from, end]] of Object.entries(AREAS)) {
    const s = map.match(new RegExp('^' + a + '\\s+[0-9A-F]{8}\\s+([0-9A-F]{8})', 'm')), l = s ? parseInt(s[1], 16) : 0;
    if (!/DATA/.test(a)) total += l;
    console.log(`${a} ${from.toString(16)} +${l} free ${end - from - l}`);
    if (from + l > end) process.exitCode = 1;
  }
  console.log('total', total);
  if (at('newstt') !== 0x4601) throw new Error('newstt is not at 4601h');
  if (twice) throw new Error('two things at ' + twice.toString(16));
  // tests/msxbasic.test.js calls the arithmetic of the finished ROM
  fs.writeFileSync(path.join(__dirname, 'symbols.json'), JSON.stringify(Object.fromEntries(['error', 'dadd', 'dsub', 'dmul', 'ddiv', 'dcmp', 'dsng', 'dfix', 'dmag', 'itod', 'utod', 'vouts', 'line1', 'chan'].map((s) => [s, at('_' + s)]))) + '\n');
  // bank B: "PB", the start looks for it; it shows a loader the entries of a disk ROM: sectors, was the disk changed, (its data), BASIC, (format), motor off, BASIC (boot.s)
  mem.copyWithin(0x10000 + FIX, FIX, BANK); mem.set([0x50, 0x42], 0x14000);
  const go = (s) => { const x = at(s); return [0xC3, x & 255, (x >> 8) & 255]; };
  mem.set([...go('dskio'), ...go('dskchg'), 0xB7, 0xC9, 0, ...go('bootend'), 0x37, 0xC9, 0, 0xC9, 0, 0, 0x18, 0xF5], 0x14010);
  if (!process.exitCode) fs.writeFileSync(path.join(__dirname, '..', 'basic.rom'), Buffer.concat([mem.slice(0, 0x8000), mem.slice(0x14000, 0x18000)]));
  fs.rmSync(out, { recursive: true, force: true });
})().catch((e) => { console.error(e.message); process.exit(1); });
