#include "basic.h"
#include "core.h"
/* BASIC programs and machine code from a tape or a disk (FAT12). The plugin has turned the text of programs into the short form before. */
#pragma codeseg CODE1
#pragma constseg CODE1
#define PROG 0x8001
static u8 name[11], len83, dev;
u8 fpeek, fend, loadr;
#define fhead ((u8 *)0xF7DD)            /* the end of FBUFFR */
static u16 clus, pos, datasec;
static u16 fatsec;
static unsigned long left;

/* "CAS:NAME", "A:NAME.EXT" or "NAME" */
static void getname(void) {
  static u8 i, n, j; static u8 *p;
  evs();
  p = a.u.s.p; n = a.u.s.n;
  dev = CFG;
  if (n >= 4 && p[3] == ':' && (p[0] & 0xDF) == 'C') { dev = 0; p += 4; n -= 4; }
  else if (n >= 2 && p[1] == ':') { dev = 1; p += 2; n -= 2; }
  len83 = n;
  for (i = 0; i < 11; i++) name[i] = ' ';
  for (i = j = 0; i < n; i++) {
    u8 c = p[i];
    if (dev && c == '.') { j = 8; continue; }
    if (dev && c >= 'a' && c <= 'z') c -= 32;
    if (j < 11) name[j++] = c;
  }
}

static u8 taperead(u8 *to, u16 n) { return tapeblk(to, n) == 0; }
/* the next file of the tape with this name (any, when no name was given) -> its type */
static u8 tapefind(void) {
  static u8 i;
  for (;;) {
    bios(0x00E1);
    if (raf & 1) error(19);
    if (!taperead(fhead, 16)) error(19);
    if (fhead[0] != 0xD0 && fhead[0] != 0xD3 && fhead[0] != 0xEA) continue;
    for (i = 1; i < 10 && fhead[i] == fhead[0]; i++);
    if (i < 10) continue;
    if (len83) { for (i = 0; i < 6 && fhead[10 + i] == name[i]; i++); if (i < 6) continue; }
    return fhead[0];
  }
}

static void rd(u16 s, u8 *to) { if (phydio(s, to)) error(69); }
static u8 lst;                           /* FILES: show the names */
static u8 dirfind(void) {
  static u8 show;
  show = lst; lst = 0;
  static u16 s, n; static u8 i, k; static u8 *e;
  rd(0, secbuf);
  fatsec = 0;
  s = W(secbuf + 14) + secbuf[16] * W(secbuf + 22);
  n = W(secbuf + 17) >> 4;
  if (n == 0 || n > 64) { s = 7; n = 7; }
  datasec = s + n;
  k = secbuf[13];
  B(0xEBFF) = k ? k : 2;
  B(0xEBFE) = secbuf[14] ? secbuf[14] : 1;
  for (; n; n--, s++) {
    rd(s, secbuf);
    for (e = secbuf, i = 0; i < 16; i++, e += 32) {
      if (!*e) return 0;
      if (*e == 0xE5 || (e[11] & 0x18)) continue;
      if (show) {
        if (CSRX + 12 > LINLEN) nl();
        for (k = 0; k < 11; k++) { if (k == 8) out(e[8] == ' ' ? ' ' : '.'); out(e[k]); }
        out(' ');
        continue;
      }
      for (k = 0; k < 11 && (e[k] == name[k]); k++);
      if (k == 11) { clus = W(e + 26); left = *(unsigned long *)(e + 28); pos = 0; return 1; }
    }
  }
  return 0;
}
void s_files(void) { if (!CFG) fc(); lst = 1; dirfind(); nl(); }
static void nextsec(void) {
  static u16 o, s; static u8 lo;
  if (pos == B(0xEBFF)) {
    o = clus + (clus >> 1);
    s = B(0xEBFE) + (o >> 9);
    if (fatsec != s) { rd(s, fatbuf); fatsec = s; }
    lo = fatbuf[o & 511];
    if ((o & 511) == 511) { rd(++s, fatbuf); fatsec = s; }
    o = lo | (fatbuf[(o + 1) & 511] << 8);
    clus = clus & 1 ? o >> 4 : o & 0xFFF;
    pos = 0;
  }
  if (clus < 2 || clus > 0xFF0) error(55);
  rd(datasec + (clus - 2) * B(0xEBFF) + pos, secbuf);
  pos++;
}
static u16 so;
static u8 diskread(u8 *to, u16 n) {
  static u16 k;
  while (n) {
    if (!left) return 0;
    if (!(so & 511)) { nextsec(); so = 0; }
    k = 512 - so;
    if (k > n) k = n;
    if (k > left) k = left;
    __builtin_memcpy(to, secbuf + so, k);
    to += k; so += k; n -= k; left -= k;
  }
  return 1;
}
static u8 rdn(u8 *to, u16 n) { return dev ? diskread(to, n) : taperead(to, n); }

static void loadbin(u8 run) {
  static u16 h[3]; static u16 off; static u8 vram;
  if (!dev) bios(0x00E1);
  if (!rdn((u8 *)h, 6)) error(19);
  off = 0; vram = 0;
  while (have(',')) {
    if (ch() == 'R') { tp++; run = 1; }
    else if (ch() == 'S') { tp++; vram = 1; }
    else off = evu();
  }
  if (vram) {
    static u16 i, n; static u8 b;
    n = h[1] - h[0] + 1;
    for (i = 0; i < n && rdn(&b, 1); i++) vput(h[0] + off + i, b);
  } else if (!rdn((u8 *)(h[0] + off), h[1] - h[0] + 1)) error(19);
  if (!dev) bios(0x00E7);
  W(0xFCBF) = h[2] + off;
  if (run) ucall(h[2] + off);
}

void s_bload(void) {
  getname();
  if (dev) {
    static u8 id;
    if (!dirfind()) error(53);
    so = 0;
    if (!diskread(&id, 1) || id != 0xFE) error(61);
  } else while (tapefind() != 0xD0) if (len83) error(61);
  loadbin(0);
}

/* the program whose name is the next expression; without one: the first of the tape, AUTOEXEC.BAS of the disk. 0 = that was machine code */
u8 loadprog(void) {
  static u8 *p; static u16 w[2], n, base;
  static const u8 autoexec[] = "AUTOEXECBAS";
  static u8 i;
  if (ch() && ch() != ':') getname();
  else { dev = CFG; len83 = 0; for (i = 0; i < 11; i++) name[i] = autoexec[i]; }
  if (dev) {
    if (!dirfind()) error(53);
    so = 0;
    if (!diskread(&i, 1)) error(55);
    if (i == 0xFE) { loadbin(1); return 0; }
    if (i != 0xFF) error(60);
  } else {
    i = tapefind();
    if (i == 0xD0) { loadbin(1); return 0; }
    if (i == 0xEA) error(60);
    bios(0x00E1);
  }
  loadr = 0;
  if (have(',')) { if (ch() == 'R') { tp++; loadr = 1; } }
  p = (u8 *)PROG; base = 0; W(p) = 0;
  for (;;) {
    if (!rdn((u8 *)w, 2)) w[0] = 0;
    if (!w[0]) break;
    if (!base) base = w[0] > 0x8001 && w[0] < 0x8120 ? 0x8001 : w[0] & 0xFF00 | 1;
    n = w[0] - base; base = w[0];
    if (n < 5 || n > 300) error(19);
    if (!rdn(p + 2, n - 2)) error(19);
    W(p) = (u16)(p + n);
    p += n; W(p) = 0; vartab = arytab = strend = p + 2;
  }
  W(p) = 0;
  if (!dev) bios(0x00E7);
  strend = p + 2;
  return 1;
}

/* a file of a disk for INPUT #: one byte is read ahead; at the end or after 1Ah: fend */
static void ahead(void) { if (!left || !diskread(&fpeek, 1) || fpeek == 0x1A) fend = 1; }
void openfile(void) {
  getname();
  if (!dev || !CFG) error(5);
  if (!dirfind()) error(53);
  so = 0; fend = 0;
  ahead();
}
u8 fget(void) { u8 c = fpeek; ahead(); return c; }
