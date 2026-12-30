'use strict';
// A small MSX for tests: our BASIC (plugins/msx/basic.rom) on the Z80 of the chip player, with its slots; the calls to the BIOS that BASIC needs are done here
// in JavaScript (screen, keyboard, tape). type() enters a line as from the keyboard, screen() gives the 24 rows.
// Where the parts lie can be chosen: slots = { bios, rom, banks, ram, own }, "2" = slot 2, "3-1" = slot 3 with subslot 1 (then slot 3 is expanded).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/main/ay/z80.js'), 'utf8') + ';globalThis.Z80 = Z80;', box);
const CAS = [0x1f, 0xa6, 0xde, 0xba, 0xcc, 0x13, 0x7d, 0x74];
const SYM = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins/msx/rom/symbols.json'), 'utf8'));
const USUAL = { bios: '0', rom: '2', banks: '1', ram: '3', own: '2' };

class Machine {
  /**
   * kind: 4020h of the ROM: 0 = tape, 1 = disk, 2 = nothing, 3 = nothing starts, but there is a disk. diskRom: the sectors come from the ROM of a drive
   * through the BIOS (H.PHYD); its workspace in the RAM is guarded. first: the BIOS has put the other memory into page 2, as C-BIOS does it.
   * msx2: with the video processor V9938 (its commands are done at once) and a clock; version: 2 = MSX2+, 3 = turbo R (this.pcm: what its BIOS was asked to play or record)
   */
  constructor({ kind = 2, disk = null, diskB = null, tape = null, slots = {}, diskRom = false, readOnly = false, first = false, msx2 = false, version = 1, rom = path.join(ROOT, 'plugins/msx/basic.rom') } = {}) {
    const r = fs.readFileSync(rom);
    this.disk = disk; this.diskB = diskB; this.tape = tape; this.at = 0; this.readOnly = readOnly;
    this.printed = '';
    this.msx2 = msx2; this.vram = new Uint8Array(msx2 ? 131072 : 16384); this.reg = new Uint8Array(64); this.stat = new Uint8Array(16); this.pal = new Uint16Array(16); this.clock = [new Uint8Array(16), new Uint8Array(16), new Uint8Array(16), new Uint8Array(16)];
    this.keys = [];
    this.log = ''; this.fast = 0;
    this.expanded = [false, false, false, false];
    this.pages = new Map(); // "slot-subslot-page" -> { data, write }
    const where = { ...USUAL, ...slots }, no = (n) => { const [p, s] = String(n).split('-').map(Number); if (s !== undefined) this.expanded[p] = true; return [p, s || 0]; };
    const put = (n, page, data, write) => { const [p, s] = no(n), k = `${p}-${s}-${page}`; if (this.pages.has(k)) throw new Error('two things in ' + k); this.pages.set(k, { data, write }); };
    const cut = (from) => Uint8Array.from(r.subarray(from, from + 16384));
    const main = cut(0x4000);
    main[0x20] = kind;
    const low = new Uint8Array(16384);
    if (msx2) { low[0x2b] = 0xa1; low[0x2d] = version; }
    this.pcm = []; this.ticks = 0;
    put(where.bios, 0, low, false); put(where.bios, 1, new Uint8Array(16384), false);
    put(where.rom, 0, cut(0), false); put(where.rom, 1, main, false);
    for (let p = 0; p < 4; p++) put(where.ram, p, new Uint8Array(16384).fill(255), true); // memory is not empty after the start
    put(where.own, 2, new Uint8Array(16384), true);
    put(where.banks, 1, cut(0x8000), false);
    this.nothing = { data: new Uint8Array(16384).fill(255), write: false };
    this.sub = [0, 0, 0, 0];
    this.a8 = 0; this.now = [];
    const [bp, bs] = no(where.bios), [rp, rs] = no(where.rom), [mp, ms] = no(where.ram);
    this.where = where; this.no = no;
    this.sub[bp] = (this.sub[bp] & 0xfc) | bs;
    this.sub[rp] = (this.sub[rp] & 0xf3) | (rs << 2);
    this.sub[mp] = (this.sub[mp] & 0x0f) | (ms << 4) | (ms << 6);
    this.a8 = bp | (rp << 2) | (mp << 4) | (mp << 6);
    if (first) { const [op, os] = no(where.own); this.a8 = (this.a8 & 0xcf) | (op << 4); this.sub[op] = (this.sub[op] & 0xcf) | (os << 4); }
    this.vad = 0; this.latch = -1;
    this.show();
    this.mem = this.view();
    this.z = new box.Z80(this.mem, { in: (p) => this.input(p & 255), out: (p, v) => this.output(p & 255, v) });
    for (let p = 0; p < 4; p++) this.w8(0xfcc1 + p, this.expanded[p] ? 128 : 0);
    for (let i = 0xfd9a; i < 0xffca; i++) this.w8(i, 0xc9);
    for (const a of [0xfca6, 0xfca7, 0xfca9]) this.w8(a, 0); // GRPHED, ESCCNT, CSRSW: the BIOS clears them
    this.w8(0xf3b1, 24); this.w8(0xf3de, 0); this.mode(0);
    this.w16(0xfc4a, 0xf380);
    // the BIOS starts the cartridge; it only takes the hook H.STKE and comes back
    this.z.sp = 0xf000; this.z.push(0xeeee); this.z.pc = this.w(0x4002);
    for (let n = 0; this.z.pc !== 0xeeee; n++) { if (n > 5000) throw new Error('INIT does not come back'); this.step(); }
    if (this.r8(0xfeda) !== 0xf7) throw new Error('no hook');
    if (this.r8(0xfedb) !== (this.expanded[rp] ? 0x80 | rp | (rs << 2) : rp)) throw new Error('a wrong slot in the hook: ' + this.r8(0xfedb).toString(16));
    this.diskRom = diskRom;
    this.w16(0xf417, 0); // NTMSXP, RAWPRT
    for (const [i, x] of [0x53, 0x5c, 0x26, 0x2d, 0x0f, 0x25, 0x2d, 0x0e, 0x16, 0x1f, 0x53, 0x5c, 0x26, 0x2d, 0x0f].entries()) this.w8(0xf3fc + i, x); // the speeds of the tape
    if (diskRom) { this.w8(0xffa7, 0xf7); this.w16(0xfc4a, 0xe600); for (let i = 0; i < 128; i++) this.w8(0xfd09 + i, i + 1); for (let i = 0xe600; i < 0xf380; i++) this.w8(i, 0xa5); }
    this.z.sp = this.w(0xfc4a) - 256; this.z.pc = this.w(0xfedc);
  }
  /** a disk ROM keeps things in SLTWRK and above HIMEM: are they still there? */
  guarded() { for (let i = 0; i < 128; i++) if (this.r8(0xfd09 + i) !== i + 1) return false; for (let i = 0xe600; i < 0xf380; i++) if (this.r8(i) !== 0xa5) return false; return true; }
  show() { for (let p = 0; p < 4; p++) { const s = (this.a8 >> (p * 2)) & 3, x = this.expanded[s] ? (this.sub[s] >> (p * 2)) & 3 : 0; this.now[p] = this.pages.get(`${s}-${x}-${p}`) || this.nothing; } if (this.flat) this.load(); }
  /** a plain array for the Z80 (fast); a change of a page copies it */
  view() {
    const m = new Uint8Array(65536);
    this.flat = m; this.shown = [];
    this.load();
    return m;
  }
  load() {
    const m = this.flat;
    for (let p = 0; p < 4; p++) {
      if (this.shown[p] === this.now[p] && this.shown[p].data === this.data[p]) continue;
      this.keep(p);
      m.set(this.now[p].data, p << 14);
    }
    this.shown = this.now.slice(); this.data = this.now.map((x) => x.data);
  }
  keep(p) { const o = this.shown[p]; if (o && o.write === true) o.data.set(this.flat.subarray(p << 14, (p + 1) << 14)); }
  r8(a) { return a === 0xffff && this.expanded[this.a8 >> 6] ? this.sub[this.a8 >> 6] ^ 255 : this.flat[a]; }
  w8(a, v) { this.flat[a] = v; }
  w(a) { return this.flat[a] | (this.flat[a + 1] << 8); }
  w16(a, v) { this.flat[a] = v; this.flat[a + 1] = v >> 8; }
  /** one instruction; writes into ROM have no effect, FFFFh is the register of the subslots */
  step() {
    if (this.z.pc === SYM.vouts || this.z.pc === SYM.line1) this.direct();
    const z = this.z, op = this.flat[z.pc], wide = op === 0x32 ? this.w(z.pc + 1) : -1, read = op === 0x3a ? this.w(z.pc + 1) : -1;
    if (read === 0xffff) { z.a = this.r8(0xffff); z.pc = (z.pc + 3) & 65535; return; }
    if (wide === 0xffff && this.expanded[this.a8 >> 6]) { this.sub[this.a8 >> 6] = z.a; z.pc = (z.pc + 3) & 65535; this.show(); return; }
    if (wide >= 0 && this.now[wide >> 14].write !== true) {
      z.pc = (z.pc + 3) & 65535;
      return;
    }
    if ((op === 0x77 || op === 0x70) && !this.now[z.hl >> 14].write) { z.pc++; return; } // the search for memory
    z.halted = false;
    z.step();
  }
  /** PRINT writes into the video memory without the BIOS: that belongs into the log, too */
  direct() {
    const m = this.flat, z = this.z;
    if (this.now[0] !== this.pages.get(this.no(this.where.rom).join('-') + '-0') || m[0xfcaf] > 1) return;
    if (z.pc === SYM.line1) { if (this.now[1] === this.pages.get(this.no(this.where.rom).join('-') + '-1') && !m[SYM.chan] && m[0xfda4] === 0xc9 && !(m[0xfca6] | m[0xfca7] | m[0xfca9]) && m[0xf3dc] < 24) { this.log += '\n'; this.fast++; } return; }
    if (this.vad !== this.cell(m[0xf3dd], m[0xf3dc])) return;
    if (m[0xf3dd] - 1 + z.de >= m[0xf3b0]) throw new Error('PRINT over the end of the line');
    for (let i = 0; i < z.de; i++) this.log += String.fromCharCode(m[z.hl + i]);
    this.fast++;
  }
  input(p) {
    if (p === 0xa8) return this.a8;
    if (p === 0x98) { const v = this.vram[this.high() | this.vad]; this.vad = (this.vad + 1) & 0x3fff; return v; }
    if (p === 0x99) {
      if (!this.reg[15]) return 0x80;
      const v = this.stat[this.reg[15]];
      if (this.reg[15] === 7 && this.sending && this.sending.get) this.sending.next();
      return v;
    }
    if (p === 0xe6) return (this.ticks += 40) & 255;
    if (p === 0xe7) return this.ticks >> 8 & 255;
    if (p === 0xb5) return 0xf0 | (this.ra === 13 ? this.clock.mode : this.clock[this.clock.mode & 3][this.ra]);
    return 255;
  }
  output(p, v) {
    if (p === 0xa0) this.psgr = v & 15;
    if (p === 0xa1 && this.sound) this.sound.push([this.psgr, v]);
    if (p === 0xa8) { this.a8 = v; this.show(); }
    if (p === 0x98) { this.vram[this.high() | this.vad] = v; this.vad = (this.vad + 1) & 0x3fff; }
    if (p === 0x99) { if (this.latch < 0) this.latch = v; else { if (!(v & 0x80)) this.vad = (this.latch | (v << 8)) & 0x3fff; else this.setreg(v & 63, this.latch); this.latch = -1; } }
    if (p === 0x9a) { if (this.half === undefined) this.half = v; else { this.pal[this.reg[16]++ & 15] = this.half << 8 | v; this.half = undefined; } }
    if (p === 0x9b) { this.setreg(this.reg[17] & 63, v); if (!(this.reg[17] & 128)) this.reg[17]++; }
    if (p === 0xb4) this.ra = v & 15;
    if (p === 0xb5) { if (this.ra === 13) this.clock.mode = v & 15; else if (this.ra < 13) this.clock[(this.clock.mode || 0) & 3][this.ra] = v & 15; }
  }
  high() { return this.msx2 ? (this.reg[14] & 7) << 14 : 0; }
  setreg(n, v) { this.reg[n] = v; if (n === 44 && this.sending && !this.sending.get) this.sending.next(); if (n === 46 && this.msx2) this.command(); }
  /** a point of SCREEN 5 to 8 in the whole video memory; bits = the size of a point */
  dot(x, y, v) {
    const m = this.r8(0xfcaf), bits = m === 8 ? 8 : m === 6 ? 2 : 4, wide = m > 6 ? 256 : 128, k = 8 / bits;
    const at = ((y & (m > 6 ? 511 : 1023)) * wide + ((x & (wide * k - 1)) / k | 0)), sh = 8 - bits - (x % k) * bits, mask = (1 << bits) - 1;
    if (v !== undefined) this.vram[at] = (this.vram[at] & ~(mask << sh)) | ((v & mask) << sh);
    return (this.vram[at] >> sh) & mask;
  }
  /** the commands of the V9938 that BASIC uses, each of them at once */
  command() {
    const r = this.reg, two = (n) => r[n] | (r[n + 1] << 8), m = this.r8(0xfcaf), W = m === 6 || m === 7 ? 512 : 256;
    let sx = two(32) & 511, sy = two(34) & 1023, dx = two(36) & 511, dy = two(38) & 1023;
    const nx = (two(40) & 511) || 512, ny = (two(42) & 1023) || 1024, ax = r[45] & 4 ? -1 : 1, ay = r[45] & 8 ? -1 : 1;
    const put = (x, y, c) => { const o = r[46] & 15, d = this.dot(x, y); if (o & 8 && !c) return; this.dot(x, y, [c, c & d, c | d, c ^ d, ~c][o & 7]); };
    this.sending = null; this.stat[2] &= ~0x81;
    if (r[46] >> 4 === 10 || r[46] >> 4 === 11) { // point after point with the processor
      const get = r[46] >> 4 === 10, x0 = get ? sx : dx; let x = x0, y = get ? sy : dy, i = 0, j = 0;
      const step = () => { i++; x += ax; if (i < nx && x >= 0 && x < W) return true; i = 0; x = x0; y += ay; if (++j < ny) return true; this.sending = null; this.stat[2] &= ~0x81; return false; };
      this.stat[2] |= 0x81;
      this.sending = { get, next: () => { if (get) { if (step()) this.stat[7] = this.dot(x, y); } else { put(x, y, r[44]); step(); } } };
      if (get) this.stat[7] = this.dot(x, y); else this.sending.next();
      return;
    }
    switch (r[46] >> 4) {
      case 4: this.stat[7] = this.dot(sx, sy); break;
      case 5: put(dx, dy, r[44]); break;
      case 6: {
        const other = r[45] & 2;
        this.stat[2] &= ~16;
        for (; sx >= 0 && sx < W; sx += ax) if ((this.dot(sx, sy) === r[44]) !== !!other) { this.stat[2] |= 16; this.stat[8] = sx; this.stat[9] = sx >> 8; break; }
        break;
      }
      case 7: {
        let e = (two(40) - 1) >> 1;
        for (let i = 0; i <= two(40); i++) {
          put(dx, dy, r[44]);
          if (r[45] & 1) dy += ay; else dx += ax;
          if (e < two(42)) { e += two(40); if (r[45] & 1) dx += ax; else dy += ay; }
          e = (e - two(42)) & 1023;
          if (dx < 0 || dx >= W) break;
        }
        break;
      }
      case 8: for (let y = 0; y < ny; y++) for (let x = 0; x < nx && dx + x * ax < W; x++) put(dx + x * ax, dy + y * ay, r[44]); break;
      case 9: for (let y = 0; y < ny; y++) for (let x = 0, p = dx, q = sx; x < nx && p >= 0 && p < W && q >= 0 && q < W; x++, p += ax, q += ax) put(p, dy + y * ay, this.dot(q, sy + y * ay)); break;
      case 12: {
        const k = m === 8 ? 1 : m === 6 ? 4 : 2, bits = 8 / k;
        if (dx % k || nx % k) throw new Error('HMMV needs whole bytes');
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) this.dot(dx + x, dy + y, r[44] >> (8 - bits - (x % k) * bits));
        break;
      }
      case 13: {
        const k = m === 8 ? 1 : m === 6 ? 4 : 2;
        if (sx % k || dx % k || nx % k || ax < 0) throw new Error('HMMM needs whole bytes');
        for (let y = 0; y < ny; y++) for (let x = 0; x < nx && dx + x < W && sx + x < W; x++) this.dot(dx + x, dy + y * ay, this.dot(sx + x, sy + y * ay));
        break;
      }
      default: throw new Error('command ' + r[46].toString(16));
    }
  }
  mode(m) {
    [0, 0, 0x800, 0, 0, 0x1800, 0x2000, 0, 0x1b00, 0x3800, 0x1800, 0x2000, 0, 0x1b00, 0x3800, 0x800, 0, 0, 0x1b00, 0x3800].forEach((v, i) => this.w16(0xf3b3 + i * 2, v));
    this.w8(0xfcaf, m); this.w8(0xf3b0, m ? this.r8(0xf3af) || 32 : this.r8(0xf3ae) || 37);
    this.w16(0xf922, m ? 0x1800 : 0);
    if (m < 2) this.cls();
    if (m === 4) { this.vram.fill(0, 0, 0x1800); this.vram.fill(this.r8(0xf3ea), 0x2000, 0x3800); for (let i = 0; i < 768; i++) this.vram[0x1800 + i] = i; }
    this.reg[14] = 0;
  }
  cls() { const n = this.w(0xf922); this.vram.fill(32, n, n + (this.wide() === 80 ? 1920 : 960)); this.w8(0xf3dc, 1); this.w8(0xf3dd, 1); for (let i = 0; i < 24; i++) this.w8(0xfbb2 + i, 1); }
  wide() { return this.r8(0xfcaf) ? 32 : this.r8(0xf3b0) > 40 ? 80 : 40; }
  cell(x, y) { const w = this.wide(); return this.w(0xf922) + (y - 1) * w + ((w - this.r8(0xf3b0) + 1) >> 1) + x - 1; }
  // CHPUT with the same table of continued rows as C-BIOS, its mistake when the screen moves up included
  chput(c) {
    const m = this.flat, lf = () => {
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
  /** sectors as PHYDIO: DE = the first, B = how many, HL = the memory, carry = write -> carry = an error, its number in A */
  sectors() {
    const z = this.z, wr = z.f & 1, at = z.de * 512, len = z.b * 512;
    const fail = (n) => { z.a = n; z.f |= 1; };
    if (z.hl < 0x8000) throw new Error('sectors into a ROM');
    const disk = [this.disk, this.diskB][z.a];
    if (!disk) return fail(2);
    if (at + len > disk.length) return fail(8);
    if (wr && this.readOnly) return fail(0);
    if (wr) disk.set(this.flat.subarray(z.hl, z.hl + len), at); else this.flat.set(disk.subarray(at, at + len), z.hl);
    z.f &= 0xfe;
  }
  bios(ad) {
    const z = this.z, carry = (on) => { z.f = on ? z.f | 1 : z.f & 0xfe; };
    switch (ad) {
      case 0x0c: case 0x14: { // RDSLT, WRSLT
        const g = this.pages.get(`${z.a & 3}-${z.a & 128 ? (z.a >> 2) & 3 : 0}-${z.h >> 6}`), i = z.hl & 0x3fff;
        if (ad === 0x0c) z.a = this.now[z.h >> 6] === g ? this.flat[z.hl] : g ? g.data[i] : 255; else if (g && g.write === true) { g.data[i] = z.e; if (this.now[z.h >> 6] === g) this.flat[z.hl] = z.e; }
        break;
      }
      case 0x30: { // CALLF: the slot and the address are behind the call; page 1 only
        const r = z.pop(), s = this.flat[r], k = s & 3;
        this.calls = this.calls || []; this.calls.push([this.a8, k, this.sub[k]]);
        if (s & 128) this.sub[k] = (this.sub[k] & 0xf3) | (s & 0x0c);
        this.a8 = (this.a8 & 0xf3) | (k << 2);
        z.push((r + 3) & 65535); z.push(0x1f0); z.push(this.w(r + 1)); this.show();
        break;
      }
      case 0x1c: { // CALSLT: the slot in IYH, the address in IX
        const s = z.iy >> 8, k = s & 3, p = z.ix >> 14, keep = ~(3 << (p * 2));
        this.jumps = this.jumps || []; this.jumps.push([this.a8, k, this.sub[k], p]);
        if (s & 128) this.sub[k] = (this.sub[k] & keep) | (((s >> 2) & 3) << (p * 2));
        this.a8 = (this.a8 & keep) | (k << (p * 2));
        z.push(0x1f8); z.push(z.ix); this.show();
        break;
      }
      case 0x1f8: { const [a8, k, sub, p] = this.jumps.pop(), m = 3 << (p * 2); this.a8 = (this.a8 & ~m) | (a8 & m); this.sub[k] = (this.sub[k] & ~m) | (sub & m); this.show(); break; }
      case 0x1f0: { const [a8, k, sub] = this.calls.pop(); this.a8 = (this.a8 & 0xf3) | (a8 & 0x0c); this.sub[k] = (this.sub[k] & 0xf3) | (sub & 0x0c); this.show(); break; }
      case 0x24: { // ENASLT
        const p = z.h >> 6, s = z.a & 3, keep = ~(3 << (p * 2));
        if (z.a & 128) this.sub[s] = (this.sub[s] & keep) | (((z.a >> 2) & 3) << (p * 2));
        this.a8 = (this.a8 & keep) | (s << (p * 2)); this.show();
        break;
      }
      case 0x47: this.w8(0xf3df + (z.bc & 255), z.bc >> 8); break;
      case 0x4a: z.a = this.vram[z.hl & 0x3fff]; break;
      case 0x4d: this.vram[z.hl & 0x3fff] = z.a; break;
      case 0x56: this.vram.fill(z.a, z.hl, z.hl + z.bc); break;
      case 0x59: for (let i = 0; i < z.bc; i++) this.w8(z.de + i, this.vram[(z.hl + i) & 0x3fff]); break;
      case 0x5c: for (let i = 0; i < z.bc; i++) this.vram[(z.de + i) & 0x3fff] = this.flat[z.hl + i]; break;
      case 0x186: case 0x189: this.pcm.push([z.pc === 0x186 ? 'play' : 'record', z.a, (z.de & 255) << 16 | z.hl, (z.de >> 8) << 16 | z.bc]); z.f &= 0xfe; break;
      case 0x5f: this.mode(z.a); break;
      case 0x9c: this.w16(0xfc9e, this.w(0xfc9e) + 1); if (!this.keys.length) this.idle = true; z.a = this.keys.length ? 255 : 0; break;
      case 0x9f: if (!this.keys.length) { this.idle = true; return false; } z.a = this.keys.shift(); break;
      case 0xa2: this.chput(z.a); break;
      case 0xa5: this.printed += String.fromCharCode(z.a); carry(false); break;
      case 0x14d: { // OUTDLP
        const c = z.a, n = this.r8(0xf415);
        if (c === 9) { this.printed += ' '.repeat(8 - n % 8); this.w8(0xf415, n + 8 - n % 8); } else { this.printed += String.fromCharCode(c); this.w8(0xf415, c === 13 ? 0 : c < 32 ? n : n + 1); }
        carry(false); break;
      }
      case 0xa8: z.a = 255; break;
      case 0xc3: if (this.r8(0xfcaf) < 2) this.cls(); break;
      case 0xc6: this.w8(0xf3dc, z.hl & 255); this.w8(0xf3dd, z.hl >> 8); break;
      case 0xe1: { // the next block of a .cas file
        let p = this.step8 === 1 ? this.at : (this.at + 7) & ~7;
        while (this.tape && p < this.tape.length && !CAS.every((x, i) => this.tape[p + i] === x)) p += this.step8 || 8;
        carry(!this.tape || p >= this.tape.length);
        this.at = p + 8;
        break;
      }
      case 0xe4: carry(!this.tape || this.at >= this.tape.length); z.a = this.tape ? this.tape[this.at++] : 0; break;
      // writing: this.tape must be an Array; blocks start at a multiple of 8
      case 0xea: if (!this.tape) { carry(true); break; } while (this.at % 8) this.tape[this.at++] = 0; for (const x of CAS) this.tape[this.at++] = x; carry(false); break;
      case 0xed: this.tape[this.at++] = z.a; carry(false); break;
      case 0xf0: carry(true); break; // as the emulator does it
      case 0x144: if (this.flat[0xffa7] !== 0xc9 && !this.diskRom) z.push(0xffa7); else if (!this.diskRom) throw new Error('PHYDIO without a disk ROM'); else this.sectors(); break; // the hook
      default: z.a = 0; carry(false);
    }
    return true;
  }
  /** a real BIOS leaves something else in the registers that it may change (as the technical books list them) */
  spoil(ad) {
    const z = this.z, r = { 0x0c: 'cbed', 0x14: 'acbd', 0x24: 'acbedlh', 0x47: 'acb', 0x4d: 'a', 0x56: 'acb', 0x59: 'acbedlh', 0x5c: 'acbedlh', 0x5f: 'acbedlh', 0x62: 'acbedlh', 0x93: 'a', 0x99: 'acbedlh',
      0xc3: 'acbed', 0xc6: 'a', 0xcc: 'acbedlh', 0xcf: 'acbedlh', 0xd5: 'cbedlh', 0xd8: 'cb', 0xdb: 'cbedlh', 0xde: 'cbedlh', 0xe1: 'acbedlh', 0xe4: 'cbedlh', 0xe7: 'acbedlh', 0xea: 'acbedlh', 0xed: 'acbedlh',
      0xf0: 'acbedlh', 0x141: 'c', 0x144: 'cbedlh' }[ad];
    if (ad !== 0x144 || this.diskRom) for (const x of r || '') z[x] = 0xa5 ^ x.charCodeAt(0);
  }
  /** until BASIC waits for a key; max = instructions; every = an interrupt after so many of them */
  run(max = 3e7, every = 0) {
    const z = this.z, [bp, bs] = this.no(this.where.bios);
    let due = false;
    this.idle = false;
    for (let n = 0; n < max; n++) {
      if (every && n % every === every - 1) due = true; // it waits until interrupts are allowed
      if (due && z.iff1) { due = false; z.iff1 = z.iff2 = 0; z.halted = false; z.push(z.pc); z.pc = 0x38; }
      if (z.pc < 0x200 && (this.a8 & 3) === bp && (!this.expanded[bp] || (this.sub[bp] & 3) === bs)) {
        const ad = z.pc;
        if (ad === 0x38) { this.w16(0xfc9e, this.w(0xfc9e) + 1); z.pc = z.pop(); if (every) { z.iff1 = z.iff2 = 1; } continue; }
        if (!this.bios(ad)) return this;
        this.spoil(ad);
        z.pc = z.pop();
        if (this.idle) return this;
        continue;
      }
      if (z.pc === 0x4010 && this.flat[0x4010] === 0xed) { if (this.diskRom) throw new Error('4010h in spite of a disk ROM'); this.sectors(); z.pc = z.pop(); continue; }
      this.step();
    }
    throw new Error('BASIC does not come back, PC=' + z.pc.toString(16) + '\n' + this.screen().join('\n'));
  }
  press(...codes) { this.keys.push(...codes); while (this.keys.length) this.run(); this.run(); return this; }
  /** lines from the keyboard -> what was printed after the last of them */
  type(...lines) {
    for (const l of lines) { this.press(...[...l].map((c) => c.charCodeAt(0))); this.log = ''; this.press(13); }
    return this.log.replace(/^\n/, '').replace(/ +$/gm, '');
  }
  screen() { const out = []; for (let y = 1; y <= 24; y++) { let s = ''; for (let x = 1; x <= this.r8(0xf3b0); x++) s += String.fromCharCode(this.vram[this.cell(x, y)]); out.push(s.trimEnd()); } return out; }
}

/** an empty disk of 720 KB */
function emptyDisk() {
  const d = new Uint8Array(737280);
  d.set([0xeb, 0xfe, 0x90, ...Buffer.from('TESTDISK'), 0, 2, 2, 1, 0, 2, 112, 0, 0xa0, 5, 0xf9, 3, 0, 9, 0, 2, 0]);
  for (const s of [1, 4]) d.set([0xf9, 255, 255], s * 512);
  return d;
}
/** checks a FAT12 disk of 720 KB: chains, sizes, both FATs, lost and shared clusters -> { "NAME.EXT": Buffer } */
function checkDisk(d) {
  const w = (p) => d[p] | (d[p + 1] << 8), bad = (t) => { throw new Error('the disk is not right: ' + t); };
  if (!Buffer.from(d.subarray(512, 2048)).equals(Buffer.from(d.subarray(2048, 3584)))) bad('the FATs differ');
  if (d[512] !== 0xf9 || d[513] !== 255 || d[514] !== 255) bad('the start of the FAT');
  const fat = (c) => { const v = w(512 + c + (c >> 1)); return c & 1 ? v >> 4 : v & 0xfff; };
  const used = new Set(), files = {};
  let end = false;
  for (let e = 7 * 512; e < 14 * 512; e += 32) {
    if (!d[e]) { end = true; continue; }
    if (end) bad('an entry behind the end of the directory');
    if (d[e] === 0xe5) continue;
    const name = Buffer.from(d.subarray(e, e + 8)).toString('latin1').trim(), ext = Buffer.from(d.subarray(e + 8, e + 11)).toString('latin1').trim();
    const full = name + (ext ? '.' + ext : ''), size = w(e + 28) + w(e + 30) * 65536, parts = [];
    if (files[full]) bad('two files ' + full);
    let c = w(e + 26);
    if (!c && size) bad(full + ' has no cluster');
    while (c && c < 0xff8) {
      if (c < 2 || c > 714) bad(full + ': cluster ' + c);
      if (used.has(c)) bad(full + ': cluster ' + c + ' belongs to two files');
      used.add(c);
      parts.push(d.subarray((14 + (c - 2) * 2) * 512, (16 + (c - 2) * 2) * 512));
      c = fat(c);
    }
    if (parts.length !== Math.ceil(size / 1024)) bad(`${full}: ${size} bytes in ${parts.length} clusters`);
    files[full] = Buffer.concat(parts).subarray(0, size);
  }
  for (let c = 2; c <= 714; c++) if (fat(c) && !used.has(c)) bad('lost cluster ' + c);
  return files;
}
module.exports = { Machine, emptyDisk, checkDisk };
