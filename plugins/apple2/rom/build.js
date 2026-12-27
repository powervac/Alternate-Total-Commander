'use strict';
// node plugins/apple2/rom/build.js -> ../rom.js: the system ROM (monitor.s), the ROM of the disk controller (disk.s) and the letters (font.js).
// Needs sdas6500 and sdld of SDCC (SDCC=<folder>, else D:\AI\sdcc).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bin = path.join(process.env.SDCC || 'D:\\AI\\sdcc', 'bin');
const exe = process.platform === 'win32' ? '.exe' : '';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apple2-'));

/** -> the 64 KB with the code of a source file; throws when two parts overlap */
function assemble(name, extra = '') {
  fs.writeFileSync(path.join(tmp, name + '.s'), fs.readFileSync(path.join(__dirname, name + '.s'), 'utf8').replace(/\r/g, '') + extra);
  const run = (tool, args) => { const r = spawnSync(path.join(bin, tool + exe), args, { cwd: tmp, encoding: 'utf8' }); if (r.status || /error|\?ASlink/i.test(r.stdout + r.stderr)) throw new Error(`${name}: ${r.stdout}${r.stderr}${r.error || ''}`); };
  run('sdas6500', ['-plosgff', name + '.s']);
  run('sdld', ['-n', '-i', name + '.ihx', name + '.rel']);
  const mem = Buffer.alloc(65536), used = Buffer.alloc(65536);
  for (const l of fs.readFileSync(path.join(tmp, name + '.ihx'), 'utf8').split(/\r?\n/)) {
    if (!l || l.slice(7, 9) !== '00') continue;
    const at = parseInt(l.slice(3, 7), 16), data = Buffer.from(l.slice(9, -2), 'hex');
    for (let i = 0; i < data.length; i++) { if (used[at + i]) throw new Error(`${name}: two parts at ${(at + i).toString(16)}`); used[at + i] = 1; mem[at + i] = data[i]; }
  }
  return mem;
}

/** the 64 bytes that a disk can hold: bit 7, two ones side by side in bits 0-6, at most one pair of zeros */
function diskBytes() {
  const list = [];
  for (let b = 0x96; b < 256; b++) {
    const s = b.toString(2);
    if (/11/.test(s.slice(1)) && (s.match(/0(?=0)/g) || []).length <= 1) list.push(b);
  }
  if (list.length !== 64) throw new Error('disk bytes: ' + list.length);
  return list;
}
const table = new Array(256).fill(0);
diskBytes().forEach((b, i) => { table[b] = i; });

const all = assemble('monitor'), monitor = all.subarray(0xd000);
const disk = assemble('disk', '\n .byte ' + table.join(',') + '\n');
const out = { system: monitor.toString('base64'), more: all.subarray(0xc300, 0xc400).toString('base64'), disk: disk.subarray(0xc600, 0xc700).toString('base64'), diskMore: disk.subarray(0xc800, 0xd000).toString('base64'), font: Buffer.from(require('./font').flat()).toString('base64') };
fs.writeFileSync(path.join(__dirname, '..', 'rom.js'), '// made by rom/build.js\nwindow.APPLE2_ROM = ' + JSON.stringify(out, null, 1) + ';\n');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('rom.js written');
