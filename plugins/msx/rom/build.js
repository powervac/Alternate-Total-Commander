'use strict';
// Builds the BASIC for the MSX plugin: node plugins/msx/rom/build.js (needs SDCC: SDCC=<folder>, usual place D:\AI\sdcc) -> ../basic.rom (96 KB:
// 32 KB for pages 0 and 1 of one slot, then four banks of 16 KB for page 1 of another slot, an ASCII16 cartridge)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const bin = path.join(process.env.SDCC || 'D:\\AI\\sdcc', 'bin');
const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH };
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'msxrom-'));
const exe = (n) => path.join(bin, n + (process.platform === 'win32' ? '.exe' : ''));
const run = (n, a) => new Promise((ok, no) => {
  const p = spawn(exe(n), a, { cwd: __dirname, env });
  let t = '';
  p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; });
  p.on('close', (c) => { const l = t.split('\n').filter((x) => x.trim() && !/warning (85|110|126|283)|^bit8_cost/.test(x)); if (l.length) console.log(l.join('\n')); if (c) no(new Error(n + ' failed')); else ok(); });
});
/** the index of words.h: where every word starts, the first word of every letter (26 = the signs), the next one with the same letter */
function index() {
  const bytes = fs.readFileSync(path.join(__dirname, 'words.h'), 'latin1').split('= {')[1].split('};')[0].match(/'.'|0x[0-9a-f]+/g).map((x) => (x[0] === "'" ? x.charCodeAt(1) : parseInt(x, 16)));
  const at = [], first = Array(27).fill(255), next = [], tail = [];
  let start = true;
  bytes.forEach((b, i) => {
    if (start) {
      const n = at.push(i) - 1, c = (b & 127) - 65, k = c >= 0 && c < 26 ? c : 26;
      if (tail[k] === undefined) first[k] = n; else next[tail[k]] = n;
      tail[k] = n; next[n] = 255;
    }
    start = b > 127;
  });
  return `static const u16 wat[] = { ${at} };\nstatic const u8 wfirst[] = { ${first} };\nstatic const u8 wnext[] = { ${next} };\n`;
}
(async () => {
  fs.writeFileSync(path.join(out, 'wordidx.h'), index());
  const o = (f) => path.join(out, f + '.rel');
  await Promise.all([run('sdasz80', ['-o', o('rom'), 'rom.s']), run('sdasz80', ['-o', o('boot'), 'boot.s']), run('sdasz80', ['-o', o('bcd'), 'bcd.s']), run('sdasz80', ['-o', o('video'), 'video.s']), run('sdasz80', ['-o', o('video2'), 'video2.s']), run('sdasz80', ['-o', o('fast'), 'fast.s']), ...['expr', 'stmt', 'gfx', 'gfx2', 'msx2', 'sprite', 'play', 'rows', 'file', 'num', 'math', 'music', 'edit', 'tok', 'using', 'dos', 'shell', 'misc', 'more'].map((f) => run('sdcc', ['-mz80', '-I' + out, f.startsWith('gfx') ? '--opt-code-speed' : '--opt-code-size', '--max-allocs-per-node', process.env.FAST ? '1000' : '10000', '-c', f + '.c', '-o', o(f)]))]);
  // the variables of the MSX2 lie between the rooms (FAF5h-FB02h), and those of a disk ROM (FB20h-FB35h: the slots of the drives) and MUSICF, PLYCNT (FB3Fh, FB40h: the BIOS plays music in its interrupt when they are not 0)
  // the queues of PLAY (F975h-FAF4h) stay free: many programs put their machine code there. DATA2 = PARM1, PARM2 of the original; DATA6 = LINWRK, PATWRK
  for (const m of ['stmt', 'gfx', 'gfx2', 'msx2', 'sprite', 'play', 'rows', 'num', 'math', 'edit', 'tok', 'using']) fs.writeFileSync(o(m), fs.readFileSync(o(m), 'latin1').replace(/^A _DATA /m, m === 'using' ? 'A _DATA3 ' : m === 'gfx2' ? 'A _DATA4 ' : ['num', 'edit', 'tok', 'msx2'].includes(m) ? 'A _DATA5 ' : ['math', 'sprite'].includes(m) ? 'A _DATA6 ' : 'A _DATA2 '), 'latin1');
  const size = (n) => { const m = fs.readFileSync(path.join(out, 'b.map'), 'latin1').match(new RegExp('^' + n + '\\s+([0-9A-F]{8})\\s+([0-9A-F]{8})', 'm')); return m ? [parseInt(m[1], 16), parseInt(m[2], 16)] : [0, 0]; };
  const link = (home) => run('sdcc', ['-mz80', '--no-std-crt0', '--code-loc', '0x0080', '--data-loc', '0xF43E', '-Wl-b_DATA2=0xF6E6', '-Wl-b_DATA6=0xFC18', '-Wl-b_FIX=0x4024', '-Wl-b_CODE1=0x41A0', '-Wl-b_CODE2=0x141A0', '-Wl-b_CODE3=0x241A0', '-Wl-b_CODE4=0x341A0', '-Wl-b_CODE5=0x441A0', '-Wl-b_CODE6=0x467E0', '-Wl-b_CODE7=0x4466A', '-Wl-b_CODE8=0x45432', '-Wl-b_CODE9=0x44C67', '-Wl-b_DATA3=0xFB03', '-Wl-b_DATA4=0xFB36', '-Wl-b_DATA5=0xFB41', '-Wl-b_HOME=0x' + home.toString(16), ...['rom', 'boot', 'bcd', 'video', 'video2', 'fast', 'expr', 'stmt', 'gfx', 'gfx2', 'msx2', 'sprite', 'play', 'rows', 'file', 'num', 'math', 'music', 'edit', 'tok', 'using', 'dos', 'shell', 'misc', 'more'].map(o), '-o', path.join(out, 'b.ihx')]);
  // a call from one bank of page 1 straight into another would end in the wrong code
  const mods = ['rom', 'boot', 'bcd', 'video', 'video2', 'fast', 'expr', 'stmt', 'gfx', 'gfx2', 'msx2', 'sprite', 'play', 'rows', 'file', 'num', 'math', 'music', 'edit', 'tok', 'using', 'dos', 'shell', 'misc', 'more'], home = {}, uses = [];
  for (const m of mods) {
    let area = '';
    const own = new Set(), refs = [];
    for (const l of fs.readFileSync(o(m), 'latin1').split('\n')) {
      const a = l.match(/^A (\S+) size (\w+)/), s = l.match(/^S (\S+) (Def|Ref)/);
      if (a) { area = a[1]; if (/^_CODE\d$/.test(area) && parseInt(a[2], 16)) own.add(area.replace(/[6-9]/, '5')); }
      if (s && s[2] === 'Ref') refs.push(s[1]);
      if (s && s[2] === 'Def' && /^_CODE\d$/.test(area)) home[s[1]] = area.replace(/[6-9]/, '5'); // one bank
    }
    if (m !== 'rom' && m !== 'boot') uses.push([m, own, refs]);
  }
  for (const [m, own, refs] of uses) for (const r of refs) if (home[r] && own.size && !own.has(home[r])) { console.log(`${m} (${[...own]}) uses ${r} of ${home[r]}`); process.exitCode = 1; }
  await link(0x3000);
  await link(0x80 + size('_CODE')[1]); // the routines of the library follow the code
  if (process.env.MAP) fs.copyFileSync(path.join(out, 'b.map'), process.env.MAP);
  const mem = new Uint8Array(0x50000), used = new Uint8Array(0x50000);
  mem.fill(0xC9, 0x44000, 0x48000); // an entry that we do not have does nothing
  for (const x of [0x4666, 0x4C64, 0x521C, 0x542F, 0x67D0]) mem.set([0xCD, 0xA0, 0x41], 0x40000 + x); // call compat (rom.s)
  let high = 0;
  for (const l of fs.readFileSync(path.join(out, 'b.ihx'), 'latin1').split('\n')) {
    const n = parseInt(l.slice(1, 3), 16), ad = parseInt(l.slice(3, 7), 16), t = l.slice(7, 9);
    if (t === '04') high = parseInt(l.slice(9, 13), 16) << 16;
    if (t === '00') for (let i = 0; i < n; i++) { const x = high + ad + i; if (used[x]) throw new Error('two things at ' + x.toString(16)); used[x] = 1; mem[x] = parseInt(l.substr(9 + i * 2, 2), 16); }
  }
  const last = (a, b) => { let x = b; while (x > a && !used[x - 1]) x--; return x; };
  for (const [n, end] of [['_CODE', 0x4000], ['_CODE1', 0x8000], ['_CODE2', 0x18000], ['_CODE3', 0x28000], ['_CODE4', 0x38000], ['_CODE5', 0x44666], ['_CODE7', 0x44C64], ['_CODE6', 0x48000], ['_CODE8', 0x467D0], ['_CODE9', 0x4521C], ['_FIX', 0x41a0], ['_DATA', 0xF55E], ['_DATA2', 0xF7C5], ['_DATA6', 0xFC48], ['_DATA3', 0xFB20], ['_DATA4', 0xFB3F], ['_DATA5', 0xFBB0], ['_HOME', 0x4000]]) { const [a, l] = size(n); console.log(`${n} ${a.toString(16)} +${l} free ${end - a - l}`); if (a + l > end) process.exitCode = 1; }
  // tests/msxbasic.test.js calls the arithmetic of the finished ROM
  const map = fs.readFileSync(path.join(out, 'b.map'), 'latin1'), at = (n, u = '_') => parseInt(map.match(new RegExp('([0-9A-F]{8})\\s+' + u + n + '\\b'))[1], 16);
  fs.writeFileSync(path.join(__dirname, 'symbols.json'), JSON.stringify(Object.fromEntries(['error', 'dadd', 'dsub', 'dmul', 'ddiv', 'dcmp', 'dsng', 'dfix', 'dmag', 'itod', 'utod', 'vouts', 'line1', 'chan'].map((n) => [n, at(n)]))) + '\n');
  for (const b of [0x10000, 0x20000, 0x30000, 0x40000]) { mem.copyWithin(b + 0x4002, 0x4002, 0x41a0); mem[b + 0x4000] = 0x50; mem[b + 0x4001] = 0x42; } // "PB": the start looks for it
  // the last bank shows a loader the entries of a disk ROM: sectors, was the disk changed, (its data), BASIC, (format), motor off, BASIC (boot.s)
  const go = (n) => { const x = at(n, ''); return [0xC3, x & 255, (x >> 8) & 255]; };
  mem.set([...go('dskio'), ...go('dskchg'), 0xB7, 0xC9, 0, ...go('bootend'), 0x37, 0xC9, 0, 0xC9, 0, 0, 0x18, 0xF5], 0x44010);
  fs.writeFileSync(path.join(__dirname, '..', 'basic.rom'), Buffer.concat([mem.slice(0, 0x8000), mem.slice(0x14000, 0x18000), mem.slice(0x24000, 0x28000), mem.slice(0x34000, 0x38000), mem.slice(0x44000, 0x48000)]));
  fs.rmSync(out, { recursive: true, force: true });
})().catch((e) => { console.error(e.message); process.exit(1); });
