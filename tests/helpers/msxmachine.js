'use strict';
// A small MSX for tests: our BASIC (plugins/msx/basic.rom) on the Z80 of the chip player, with its slots; the calls to the BIOS that BASIC needs are done here
// in JavaScript (screen, keyboard). type() enters a line as from the keyboard, screen() gives the 24 rows.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/main/ay/z80.js'), 'utf8') + ';globalThis.Z80 = Z80;', box);

class Machine {
  /** kind: 4020h of the ROM: 0 = tape, 1 = disk, 2 = nothing */
  constructor({ kind = 2, disk = null, tape = null, rom = path.join(ROOT, 'plugins/msx/basic.rom') } = {}) {
    const r = fs.readFileSync(rom);
    this.disk = disk; this.tape = tape; this.at = 0;
    this.mem = new Uint8Array(65536);
    this.vram = new Uint8Array(16384);
    this.keys = [];
    this.log = '';
    const page = (from) => Uint8Array.from(from || new Uint8Array(16384));
    this.slots = [[page(), page(), page(), page()], [page(), page(r.subarray(0x8000, 0xc000)), page(), page()], [page(r.subarray(0, 0x4000)), page(r.subarray(0x4000, 0x8000)), page(), page()], [page(), page(), page(), page()]];
    this.slots[2][1][0x20] = kind;
    for (const p of [2, 3]) for (let i = 0; i < 16384; i++) this.slots[3][p][i] = 255; // memory is not empty after the start
    this.a8 = 0;
    this.vad = 0; this.latch = -1;
    this.mem.set(this.slots[2][1], 0x4000);
    this.z = new box.Z80(this.mem, { in: (p) => this.input(p & 255), out: (p, v) => this.output(p & 255, v) });
    this.map(0xf8 & 0xf0 | 0x08); // RAM, RAM, ROM, BIOS
    this.w8(0xf3b1, 24); this.mode(0);
    this.z.sp = 0xf380; this.z.pc = this.w(0x4002);
  }
  map(v) {
    for (let p = 0; p < 4; p++) {
      const old = (this.a8 >> (p * 2)) & 3, now = (v >> (p * 2)) & 3;
      if (old === now) continue;
      if (old === 3 || (old === 2 && p === 2)) this.slots[old][p].set(this.mem.subarray(p << 14, (p + 1) << 14));
      this.mem.set(this.slots[now][p], p << 14);
    }
    this.a8 = v;
  }
  w(a) { return this.mem[a] | (this.mem[a + 1] << 8); }
  w8(a, v) { this.mem[a] = v; }
  w16(a, v) { this.mem[a] = v; this.mem[a + 1] = v >> 8; }
  input(p) {
    if (p === 0xa8) return this.a8;
    if (p === 0x98) { const v = this.vram[this.vad]; this.vad = (this.vad + 1) & 0x3fff; return v; }
    if (p === 0x99) return 0x80;
    return 255;
  }
  output(p, v) {
    if (p === 0xa8) this.map(v);
    if (p === 0x98) { this.vram[this.vad] = v; this.vad = (this.vad + 1) & 0x3fff; }
    if (p === 0x99) { if (this.latch < 0) this.latch = v; else { if (!(v & 0x80)) this.vad = (this.latch | (v << 8)) & 0x3fff; this.latch = -1; } }
  }
  mode(m) {
    this.w8(0xfcaf, m); this.w8(0xf3b0, m ? this.mem[0xf3af] || 32 : this.mem[0xf3ae] || 37);
    this.w16(0xf922, m ? 0x1800 : 0);
    if (m < 2) this.cls();
  }
  cls() { const n = this.w(0xf922); this.vram.fill(32, n, n + 960); this.w8(0xf3dc, 1); this.w8(0xf3dd, 1); for (let i = 0; i < 24; i++) this.w8(0xfbb2 + i, 1); }
  cell(x, y) { const w = this.mem[0xfcaf] ? 32 : 40; return this.w(0xf922) + (y - 1) * w + ((w - this.mem[0xf3b0] + 1) >> 1) + x - 1; }
  // CHPUT with the same table of continued rows as C-BIOS, its mistake when the screen moves up included
  chput(c) {
    const m = this.mem, lf = () => {
      if (m[0xf3dc] < 24) { m[0xf3dc]++; return; }
      for (let y = 1; y < 24; y++) for (let x = 1; x <= m[0xf3b0]; x++) this.vram[this.cell(x, y)] = this.vram[this.cell(x, y + 1)];
      for (let x = 1; x <= m[0xf3b0]; x++) this.vram[this.cell(x, 24)] = 32;
      m[0xfbb1 + 24] = 24;
      for (let y = 1; y < 23; y++) m[0xfbb1 + y] = m[0xfbb1 + y + 1];
    };
    if (m[0xfcaf] > 1) return;
    if (this.esc) { this.esc--; m[0xfca7] = this.esc; return; } // only ESC x 5 and ESC y 5: the cursor
    if (c === 27) { this.esc = 2; m[0xfca7] = 255; return; }
    if (c >= 32 && c !== 127) {
      this.log += String.fromCharCode(c);
      this.vram[this.cell(m[0xf3dd], m[0xf3dc])] = c;
      if (m[0xf3dd] < m[0xf3b0]) m[0xf3dd]++; else { m[0xfbb1 + m[0xf3dc]] = 0; m[0xf3dd] = 1; lf(); }
    } else if (c === 13) { this.log += '\n'; m[0xf3dd] = 1; } else if (c === 10) lf();
    else if (c === 11) { m[0xf3dd] = 1; m[0xf3dc] = 1; } else if (c === 12) this.cls();
    else if (c === 28) { if (m[0xf3dd] < m[0xf3b0]) m[0xf3dd]++; else if (m[0xf3dc] < 24) { m[0xf3dd] = 1; m[0xf3dc]++; } } else if (c === 29 || c === 8) { if (m[0xf3dd] > 1) m[0xf3dd]--; else if (m[0xf3dc] > 1) { m[0xf3dc]--; m[0xf3dd] = m[0xf3b0]; } } else if (c === 30) { if (m[0xf3dc] > 1) m[0xf3dc]--; } else if (c === 31) { if (m[0xf3dc] < 24) m[0xf3dc]++; }
  }
  bios(ad) {
    const z = this.z, carry = (on) => { z.f = on ? z.f | 1 : z.f & 0xfe; };
    switch (ad) {
      case 0x47: break;
      case 0x4a: z.a = this.vram[z.hl & 0x3fff]; break;
      case 0x4d: this.vram[z.hl & 0x3fff] = z.a; break;
      case 0x56: this.vram.fill(z.a, z.hl, z.hl + z.bc); break;
      case 0x59: for (let i = 0; i < z.bc; i++) this.mem[z.de + i] = this.vram[(z.hl + i) & 0x3fff]; break;
      case 0x5c: for (let i = 0; i < z.bc; i++) this.vram[(z.de + i) & 0x3fff] = this.mem[z.hl + i]; break;
      case 0x5f: this.mode(z.a); break;
      case 0x9c: this.w16(0xfc9e, this.w(0xfc9e) + 1); if (!this.keys.length) this.idle = true; z.a = this.keys.length ? 255 : 0; break;
      case 0x9f: if (!this.keys.length) { this.idle = true; return false; } z.a = this.keys.shift(); break;
      case 0xa2: this.chput(z.a); break;
      case 0xc3: if (this.mem[0xfcaf] < 2) this.cls(); break;
      case 0xc6: this.w8(0xf3dc, z.hl & 255); this.w8(0xf3dd, z.hl >> 8); break;
      case 0xe1: { // the next block of a .cas file
        const h = [0x1f, 0xa6, 0xde, 0xba, 0xcc, 0x13, 0x7d, 0x74];
        let p = (this.at + 7) & ~7;
        while (this.tape && p < this.tape.length && !h.every((x, i) => this.tape[p + i] === x)) p += 8;
        carry(!this.tape || p >= this.tape.length);
        this.at = p + 8;
        break;
      }
      case 0xe4: carry(!this.tape || this.at >= this.tape.length); z.a = this.tape ? this.tape[this.at++] : 0; break;
      case 0xed: carry(true); break;
      default: z.a = 0; carry(false);
    }
    return true;
  }
  /** until BASIC waits for a key; max = instructions */
  run(max = 3e7) {
    const z = this.z;
    this.idle = false;
    for (let n = 0; n < max; n++) {
      if (z.pc < 0x200 && !(this.a8 & 3)) {
        const ad = z.pc;
        if (ad === 0x38) { z.pc = z.pop(); continue; }
        if (!this.bios(ad)) return this;
        z.pc = z.pop();
        if (this.idle) { return this; }
        continue;
      }
      if (z.pc === 0x4010) { // PHYDIO: DE = sector, HL = to
        const at = z.de * 512, wr = z.f & 1;
        if (this.disk && at + 512 <= this.disk.length) {
          if (wr) this.disk.set(this.mem.subarray(z.hl, z.hl + 512), at); else this.mem.set(this.disk.subarray(at, at + 512), z.hl);
          z.f &= 0xfe;
        } else z.f |= 1;
        z.pc = z.pop();
        continue;
      }
      z.halted = false;
      z.step();
    }
    throw new Error('BASIC does not come back, PC=' + z.pc.toString(16) + '\n' + this.screen().join('\n'));
  }
  press(...codes) { this.keys.push(...codes); while (this.keys.length) this.run(); this.run(); return this; }
  /** lines from the keyboard -> what was printed after the last of them */
  type(...lines) {
    for (const l of lines) { this.press(...[...l].map((c) => c.charCodeAt(0))); this.log = ''; this.press(13); }
    return this.log.replace(/^\n/, '').replace(/ +$/gm, '');
  }
  screen() { const out = []; for (let y = 1; y <= 24; y++) { let s = ''; for (let x = 1; x <= this.mem[0xf3b0]; x++) s += String.fromCharCode(this.vram[this.cell(x, y)]); out.push(s.trimEnd()); } return out; }
}
module.exports = { Machine };
