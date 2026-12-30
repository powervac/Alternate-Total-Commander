#include "basic.h"
#include "core.h"
#include "gfx.h"
/* SCREEN, the pages of the MSX2, sprites, VPOKE */
#pragma codeseg CODE2
#pragma constseg CODE2

static u16 sprcol(void) { return SCRMOD == 4 ? 0x1C00 : SCRMOD < 7 ? 0x7400 : 0xF800; }
static u16 sprat(void) { return SCRMOD < 4 ? 0x1B00 : SCRMOD == 4 ? 0x1E00 : SCRMOD < 7 ? 0x7600 : 0xFA00; }
static u16 sprpt(void) { return SCRMOD < 5 ? 0x3800 : SCRMOD < 7 ? 0x7800 : 0xF000; }
static void sprline(u8 n, u8 c) { u8 i; u16 ad = sprcol() + ((u16)n << 4); for (i = 0; i < 16; i++) vput(ad + i, c); }
/* the bit "32 points to the left" is in the colours here */
static void sprshift(u8 n, u8 e) { u8 i; u16 ad = sprcol() + ((u16)n << 4); if (SCRMOD > 3) for (i = 0; i < 16; i++) vput(ad + i, (vget(ad + i) & 0x7F) | e); }
void page_(u8 d, u8 v) {
  u8 k = SCRMOD < 7 ? 3 : 1;
  if (d > k || v > k) fc();
  DPPAGE = d; ACPAGE = v;
  if (SCRMOD < 7) { vreg(6, 0x0F | d << 4); vreg(11, d); } else { vreg(6, 0x1E | d << 5); vreg(11, 1 | d << 1); }
  vreg(2, 0x1F | d << 5);
}
/* after CHGMOD of the BIOS */
static void mode2(void) {
  u8 i, y = SCRMOD == 8 && B(0xFFFA) & 8;              /* SCREEN 10 to 12 keep their picture */
  LOGOPR = 0; if (!y) DPPAGE = ACPAGE = 0;
  if (!slot0(0x2D)) return;
  newpal_();
  if (SCRMOD < 4) return;
  if (SCRMOD > 4 && !y) { cls2(); page_(0, 0); }
  for (i = 0; i < 32; i++) { u16 ad = sprat() + (i << 2); vput(ad, 217); vput(ad + 1, 0); vput(ad + 2, B(0xF3E0) & 2 ? i << 2 : i); vput(ad + 3, FORCLR & 15); sprline(i, FORCLR & 15); }
}
void s_vpoke_(void) { static u16 ad; ad = evu(); vchk(ad); need(','); vput(ad, evb()); }

void s_screen_(void) {
  if (ch() != ',') {
    u8 m = evb(), v = slot0(0x2D), old = SCRMOD == 8 ? B(0xFFFA) & 0x18 : 0;
    if (m > (!v ? 3 : v > 1 ? 12 : 8) || m == 9) error(5);
    if (m < 10 || !old) { if (SCRMOD > 4) { VC = 0; VC = 0x8E; } if (v) noyjk(); ra = m > 8 ? 8 : m; bios(0x5F); mode2(); old = 0; }
    if (m > 9) {
      vreg(25, (B(0xFFFA) & 7) | (m == 12 ? 8 : 24));
      if (m > 10) B(0xFAFC) |= 0x20; else B(0xFAFC) &= ~0x20;
      if (m < 12 && old == 8) unmark();
    }
    gx = gy = 0; clm();
  }
  if (have(',')) {
    if (ch() != ',') { u8 s = evb(); if (s > 3) error(5); rbc = 0x0100 | (((B(0xF3E0) & 0xFC) | s)); rbc = (rbc << 8) | 1; bios(0x47); if (SCRMOD > 3) mode2(); if (SCRMOD) { u16 ad = sprpt(), e = ad + 2047; for (; ; ad++) { vput(ad, 0); if (ad == e) break; } } }   /* the pictures of the sprites go away */
    { u8 n = 0, v;                                       /* the click of the keys, the speed of the tape, the printer, interlace */
      while (have(',')) {
        if (++n > (slot0(0x2D) ? 4 : 3)) syn();
        if (ch() == ',') continue;
        if (n == 2) { baud(); continue; }
        v = evb();
        if (n == 1) B(0xF3DB) = v;
        else if (n == 3) B(0xF417) = v;
        else { if (v > 3) fc(); vreg(9, (B(0xFFE8) & 0xF3) | (v & 1 ? 8 : 0) | (v & 2) << 1); }
      } }
  }
}
void s_put_(void) {
  static u8 n, c, early; static u16 ad; static u8 big; u8 more, got = 0;
  need(0xC7); n = evb(); if (n > 31 || !SCRMOD) error(5);
  ad = sprat() + (n << 2); need(',');
  if (ch() != ',') { xy(); }
  if ((more = have(',')) && ch() != ',') { got = 1; c = evb(); if (SCRMOD > 3 && c > 127) fc(); }
  { static int x; x = gx; early = 0; if (x < 0) { x += 32; early = 0x80; } vput(ad, gy); vput(ad + 1, x); if (SCRMOD < 4) vput(ad + 3, (vget(ad + 3) & 15) | early); }
  if (more) {
    if (got) {
      if (SCRMOD > 3) sprline(n, c | early); else { if (c > 15) fc(); vput(ad + 3, (vget(ad + 3) & 0x80) | c); }
    } else sprshift(n, early);
    if (have(',')) { big = B(0xF3E0) & 2; c = evb(); vput(ad + 2, big ? c << 2 : c); return; }
  } else sprshift(n, early);
  vput(ad + 2, B(0xF3E0) & 2 ? n << 2 : n);           /* no picture given: the one with the number of the sprite */
}
/* PUT KANJI (x,y),code,colour,operation,rows: 0 = all 16 rows, 1 = the even ones, 2 = the odd ones. The letters are behind the ports D8h-DBh; without them it is a block */
__sfr __at 0xD8 K1L; __sfr __at 0xD9 K1H; __sfr __at 0xDA K2L; __sfr __at 0xDB K2H;
u8 mask(u8 c); void logopf(void);
void s_kanji_(void) {
  u8 c, m, i, k, lo; u16 n; int y;
  if (SCRMOD < 5) fc();
  if (ch() != ',') xy();
  need(','); n = evu(); c = FORCLR; m = 0; LOGOPR = 0;
  if (have(',')) { if (ch() != ',') c = evb(); if (have(',')) { if (ch() != ',') logopf(); if (have(',')) m = evb(); } }
  c = mask(c); if (m > 2) fc();
  lo = n; i = n >> 8;
  if ((u8)(lo - 0x21) > 93 || i < 0x21 || (i > 0x28 && i < 0x30) || i > 0x74) return; /* there is no such letter */
  k = i >= 0x50;
  n = (i - (k ? 0x50 : i < 0x30 ? 0x20 : 0x30)) * 96 + (u8)(lo - 0x20); if (!k && i >= 0x30) n += 1024;
  lo = n & 63; i = n >> 6;
  if (k) { K2L = lo; K2H = i; } else { K1L = lo; K1H = i; }
  lo = 0xFF;
  for (i = 0; i < 32; i++) { lbuf[i] = k ? K2H : K1H; lo &= lbuf[i]; }
  if (k && lo == 0xFF) return;                          /* no ROM with the second level */
  if (gx >= 0 && gy >= 0) for (y = gy, i = m == 2; i < 16; i += m ? 2 : 1, y++) {
    k = (i & 7) | (i & 8) << 1;
    rbc = (u16)lbuf[k] << 8 | lbuf[k + 8]; ra = c; kdots(gx, y);
  }
  gx += 16;
}
/* SPRITE$(n) as a value */
void getsprite_(void) {
  static u16 ad; static u8 i, n;
  need('$'); need('('); n = evb(); need(')');
  if (B(0xF3E0) & 2) { ad = sprpt() + ((u16)(n & 63) << 5); n = 32; } else { ad = sprpt() + ((u16)n << 3); n = 8; }
  newstr(n);
  for (i = 0; i < n; i++) a.u.s.p[i] = vget(ad + i);
}
void s_sprite_(void) {
  static u16 ad; static u8 i, n;
  need('('); n = evb(); need(')'); need(0xEF); evs(); if (!SCRMOD) fc();
  if (B(0xF3E0) & 2) { ad = sprpt() + ((u16)(n & 63) << 5); n = 32; } else { ad = sprpt() + ((u16)n << 3); n = 8; }
  i = a.u.s.n < n ? a.u.s.n : n; if (i) vcopy(ad, a.u.s.p, i);   /* in one piece */
  for (; i < n; i++) vput(ad + i, 0);
}

/* ---- DRAW and COLOR ---- */
extern u8 rc; u8 mask(u8 c); void drawto(int x, int y);
void s_draw_(void) {
  u8 c, col, sc, ang, blank, stay; int n, dx, dy, x, y;
  static const signed char dirs[] = { 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1 };
  static const char names[] = "UERFDGLH";
  if (SCRMOD < 2) error(5); evs(); macro(strend + 256); if (mblank() == ';') error(5);
  col = mask(ATRBYT); LOGOPR = 0; sc = B(0xFCBC); if (!sc) sc = 4; ang = B(0xFCBD) & 3; blank = stay = 0; /* A and S stay for the next DRAW */
  while ((c = mcmd())) {
    if (c == 'B') { blank = 1; continue; }
    if (c == 'N') { stay = 1; continue; }
    if (c == 'C') { ATRBYT = col = mask(mnum(16)); continue; }
    if (c == 'S') { n = mnum(256); if (n & 0xFF00) error(5); B(0xFCBC) = sc = n; if (!sc) sc = 4; continue; }
    if (c == 'A') { ang = mnum(4); if (ang > 3) error(5); B(0xFCBD) = ang; continue; }
    if (c == 'M') {
      static u8 rel;
      x = mblank(); rel = x == '+' || x == '-'; dx = mnum(0); c = mch(); if (c == ';' && mgot == 2) c = mch(); if (c != ',') error(5); dy = mnum(0); if (!mgot) error(5);
      if (rel) {
        for (n = ang; n; n--) { x = dx; dx = dy; dy = -x; }       /* A turns this too */
        x = gx + dx * sc / 4; y = gy + dy * sc / 4;
      } else { x = dx; y = dy; }
    } else {
      static u8 i;
      for (i = 0; i < 8 && names[i] != c; i++);
      if (i == 8) error(5);
      i = (i - (ang << 1)) & 7;
      n = mnum(1) * sc / 4;
      x = gx + dirs[i << 1] * n; y = gy + dirs[(i << 1) + 1] * n;
    }
    if (!blank) { rc = col; drawto(x, y); }
    if (!stay) { gx = x; gy = y; }
    blank = stay = 0;
  }
}
void s_color_(void) {
  static u8 c;
  if (color2()) return;
  c = ch();
  if (c == '=') error(5);
  if (c != ',') FORCLR = mask(evb());
  if (have(',')) { if (ch() != ',') BAKCLR = mask(evb()); if (have(',')) B(0xF3EB) = mask(evb()); }
  ATRBYT = FORCLR;
  if (SCRMOD > 4) { vreg(7, SCRMOD == 8 ? B(0xF3EB) : (FORCLR << 4) | (B(0xF3EB) & 15)); return; }
  ra = SCRMOD; bios(0x62);
}

/* the entries for hook(), at = the address + 3. HL = the text, DE = a number */
void entry_(u16 at) {
  ra = 0;
  if (at == 0x67D3) { rhl = W(0xF7F8); return; }         /* FRESTR: where length and address of the text are */
  if (at == 0x4669) { tp++; }                            /* CHRGTR */
  else if (at == 0x5432) rde = evu();                    /* a number up to 65535 */
  else if (at == 0x521F) { rde = evb(); ra = 1; }        /* a byte */
  else {                                                 /* FRMEVL; a variable alone gives its own place, so the program can write into it */
    u8 *t, *p; u8 c = ch();
    t = tp; p = 0;
    if (c >= 'A' && c <= 'Z') { p = var(1); c = ch(); if (vt != STR || (c && c != ':' && c != ',' && c != ')' && c != 0xA1)) { p = 0; tp = t; } }
    if (p) B(0xF663) = STR;
    else { ex(); B(0xF663) = a.t; if (a.t == STR) { B(0xF7F0) = a.u.s.n; W(0xF7F1) = (u16)a.u.s.p; p = (u8 *)0xF7F0; } }
    if (p) W(0xF7F8) = (u16)p;
  }
  ch(); rhl = (u16)tp;
}

