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
  u8 i;
  DPPAGE = ACPAGE = LOGOPR = 0;
  if (!slot0(0x2D)) return;
  newpal_();
  if (SCRMOD < 4) return;
  if (SCRMOD > 4) { cls2(); page_(0, 0); }
  for (i = 0; i < 32; i++) { u16 ad = sprat() + (i << 2); vput(ad, 217); vput(ad + 1, 0); vput(ad + 2, B(0xF3E0) & 2 ? i << 2 : i); vput(ad + 3, FORCLR & 15); sprline(i, FORCLR & 15); }
}
void s_vpoke_(void) { static u16 ad; ad = evu(); need(','); vput(ad, evb()); }

void s_screen_(void) {
  if (ch() != ',') { u8 m = evb(); if (m > (slot0(0x2D) ? 8 : 3)) error(5); if (SCRMOD > 4) { VC = 0; VC = 0x8E; } ra = m; bios(0x5F); mode2(); gx = gy = 0; }
  if (have(',')) {
    if (ch() != ',') { u8 s = evb(); if (s > 3) error(5); rbc = 0x0100 | (((B(0xF3E0) & 0xFC) | s)); rbc = (rbc << 8) | 1; bios(0x47); if (SCRMOD > 3) mode2(); if (SCRMOD) { u16 ad = sprpt(), e = ad + 2047; for (; ; ad++) { vput(ad, 0); if (ad == e) break; } } }   /* the pictures of the sprites go away */
    while (have(',')) if (ch() != ',') evb();
  }
}
void s_put_(void) {
  static u8 n, c, early; static u16 ad; static u8 big;
  need(0xC7); n = evb(); if (n > 31 || !SCRMOD) error(5);
  ad = sprat() + (n << 2); need(',');
  if (ch() != ',') { xy(); }
  { static int x; x = gx; early = 0; if (x < 0) { x += 32; early = 0x80; } vput(ad, gy); vput(ad + 1, x); if (SCRMOD < 4) vput(ad + 3, (vget(ad + 3) & 15) | early); }
  if (have(',')) {
    if (ch() != ',') {
      c = evb();
      if (SCRMOD > 3) sprline(n, c | early); else { if (c > 15) fc(); vput(ad + 3, (vget(ad + 3) & 0x80) | c); }
    } else sprshift(n, early);
    if (have(',')) { big = B(0xF3E0) & 2; c = evb(); vput(ad + 2, big ? c << 2 : c); return; }
  } else sprshift(n, early);
  vput(ad + 2, B(0xF3E0) & 2 ? n << 2 : n);           /* no picture given: the one with the number of the sprite */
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

/* two functions for texts that found no room in expr.c */
void instr_(void) {
  static u8 i, j; u8 s = 1; static struct S *x;
  need('('); ex();
  if (a.t != STR) { toint(); if (a.u.i < 1 || a.u.i > 255) fc(); s = a.u.i; need(','); evs(); }
  push(); need(','); evs(); need(')');
  x = sst + --sst_n;
  for (i = s - 1; ; i++) {
    if (i >= x->n || (u16)i + a.u.s.n > x->n) { seti(0); return; }
    for (j = 0; j < a.u.s.n && x->p[i + j] == a.u.s.p[j]; j++);
    if (j == a.u.s.n) { seti(i + 1); return; }
  }
}
void inputs_(void) {
  u8 n, i, f;
  need('$'); need('('); n = evb(); f = 0; if (have(',')) { have('#'); f = evb() + 1; finsel((f - 1) | 128); } need(')');
  if (!n) fc();
  for (i = 0; i < n; i++) { if (f) { if (fend) error(55); lbuf[i] = fgetc_(); } else { bios(0x9F); lbuf[i] = raf >> 8; if (B(0xFC9B) == 3) break; } }
  newstr(n); __builtin_memcpy(a.u.s.p, lbuf, n);
}

/* ---- DRAW and COLOR ---- */
extern u8 rc; u8 mask(u8 c); void drawto(int x, int y);
void s_draw_(void) {
  u8 c, col, sc, ang, blank, stay; int n, dx, dy, x, y;
  static const signed char dirs[] = { 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1 };
  static const char names[] = "UERFDGLH";
  if (SCRMOD < 2) error(5); evs(); mp = a.u.s.p; me = mp + a.u.s.n;
  col = mask(ATRBYT); LOGOPR = 0; sc = B(0xFCBD); if (!sc) sc = 4; ang = B(0xFCBC) & 3; blank = stay = 0; /* A and S stay for the next DRAW */
  while ((c = mch())) {
    if (c == 'B') { blank = 1; continue; }
    if (c == 'N') { stay = 1; continue; }
    if (c == 'C') { ATRBYT = col = mask(mnum(15)); continue; }
    if (c == 'S') { sc = mnum(4); if (!sc) sc = 4; B(0xFCBD) = sc; continue; }
    if (c == 'A') { B(0xFCBC) = ang = mnum(0) & 3; continue; }
    if (c == 'M') {
      static u8 rel;
      while (mp < me && *mp == ' ') mp++;
      rel = *mp == '+' || *mp == '-'; dx = mnum(0); if (mch() != ',') error(5); dy = mnum(0);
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

/* CALL name: the cartridges get the name in PROCNM. Only extensions that work with the BIOS alone can do something with it */
#define PROCNM ((u8 *)0xFD89)
u8 callext(u8 slot, u16 addr);           /* below: 0 = not known there */
static u8 rds(u8 slot, u16 ad) { ra = slot; rhl = ad; bios(0x0C); return raf >> 8; }
/* CALL FORMAT: an empty file system. The disk is not magnetized anew: it is an image, or was formatted before */
static u8 choice(u8 from) {                            /* one of two keys; 0xFF = CTRL+STOP */
  u8 c;
  for (;;) {
    bios(0x9F); c = raf >> 8;
    if (B(0xFC9B) == 3) return 0xFF;
    if (!from) return 0;
    if (c >= 'a') c -= 32;
    if ((u8)(c - from) < 2) { out(c); return c - from; }
  }
}
static void s_format(void) {
  static const u8 head[] = { 0xEB, 0xFE, 0x90, 'A', 'L', 'T', 'C', 'O', 'M', ' ', ' ', 0, 2, 2, 1, 0, 2, 112, 0 };
  u8 n, two, k; u16 s;
  if (opend) error(64);
  outs("Drive name? (A,B) "); if ((n = choice('A')) == 0xFF) return;
  outs("\r\n1 - One side, 360 KB\r\n2 - Two sides, 720 KB\r\n? "); if ((two = choice('1')) == 0xFF) return;
  outs("\r\nAll files will be lost.\r\nStrike a key when ready "); if (choice(0)) return;
  rawsec(n, two ? 1439 : 719);                         /* is the disk large enough? */
  k = 2 + two;
  for (s = 8 + 2 * k; s--;) {
    __builtin_memset(secbuf, 0, 512);
    if (s == 1 || s == 1 + k) { secbuf[0] = 0xF8 + two; secbuf[1] = secbuf[2] = 0xFF; }
    if (!s) {
      __builtin_memcpy(secbuf, head, sizeof head);
      W(secbuf + 19) = two ? 1440 : 720; secbuf[21] = 0xF8 + two; secbuf[22] = k; secbuf[24] = 9; secbuf[26] = 1 + two; secbuf[30] = 0xC9;
    }
    rawsec(n | 128, s);
  }
  outs("\r\nFormat complete\r\n");
}
void s_call_(void) {
  u8 i, p, s, c, id; u16 ad;
  ch();
  for (i = 0; (c = *tp) && c != '(' && c != ':' && c != ' '; tp++) { if (c >= 0x80) syn(); if (c >= 'a' && c <= 'z') c -= 32; if (i < 15) PROCNM[i++] = c; }
  PROCNM[i] = 0;
  if (!i) syn();
  if (disk) for (i = 0; PROCNM[i] == (u8)"FORMAT"[i]; i++) if (i == 6) { if (ch() && *tp != ':') syn(); s_format(); return; }
  for (p = 0; p < 4; p++) for (s = 0; s < 4; s++) {
    id = p;
    if (B(0xFCC1 + p) & 0x80) id |= 0x80 | s << 2; else if (s) break;
    if (rds(id, 0x4000) != 0x41 || rds(id, 0x4001) != 0x42) continue;
    ad = rds(id, 0x4004) | rds(id, 0x4005) << 8;
    if (ad && callext(id, ad)) return;
  }
  syn();
}
