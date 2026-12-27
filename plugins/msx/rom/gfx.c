#include "basic.h"
#include "core.h"
#include "gfx.h"
/* Graphics and sprites. Points are drawn straight into the video memory (C-BIOS has no routines for it). */
#pragma codeseg CODE4
#pragma constseg CODE4
#define SW sw()
#define SH sh()
#define TILES (SCRMOD == 2 || SCRMOD == 4)



/* video.s: the points of mask m in the byte that holds x get the colour c; n whole bytes; bytes that look like pp, pk */
void cell(u16 yx, u16 mc); void fill8(u16 ad, u16 cn); u8 same8(u16 ad, int step, u8 max);
static const u8 bits[] = { 128, 64, 32, 16, 8, 4, 2, 1 };
void pset(int x, int y, u8 c) {
  if ((u16)y >= 212 || (u16)x >= SW || (u16)y >= SH) return;
  if (SCRMOD > 4) { pset2(x, y, c); return; }
  if (TILES) { cell((u16)y << 8 | (u8)x, (u16)bits[x & 7] << 8 | c); return; }
  if (SCRMOD == 3) {
    static u16 ad; static u8 v;
    ad = ((u16)(y & 0xE0) << 3) | (x & 0xF8) | ((y >> 2) & 7);
    v = vget(ad); v = x & 4 ? (v & 0xF0) | c : (v & 15) | c << 4;
    vput(ad, v);
  }
}
int point_(int x, int y) {
  static u16 ad; static u8 v;
  if (SCRMOD < 2) return 0;
  if (x < 0 || y < 0 || x >= SW || y >= SH) return -1;
  if (SCRMOD > 4) return point2(x, y);
  if (SCRMOD == 3) { v = vget(((u16)(y & 0xE0) << 3) | (x & 0xF8) | ((y >> 2) & 7)); return x & 4 ? v & 15 : v >> 4; }
  ad = ((u16)(y & 0xF8) << 5) | (x & 0xF8) | (y & 7);
  v = vget(ad | 0x2000);
  return vget(ad) & (0x80 >> (x & 7)) ? v >> 4 : v & 15;
}
static void hline(int x0, int x1, int y, u8 c) {
  static int t;
  if (x0 > x1) { t = x0; x0 = x1; x1 = t; }
  if (y < 0 || y >= SH || x1 < 0 || x0 >= SW) return;
  if (x0 < 0) x0 = 0;
  if (x1 >= SW) x1 = SW - 1;
  if (SCRMOD > 4) { box2(x0, y, x1, y, c); return; }
  while (x0 <= x1) {
    if (TILES) {
      static u8 m;
      m = 0xFF >> (x0 & 7);
      t = x0 | 7;
      if (t > x1) { m &= 0xFF << (7 - (x1 & 7)); }
      if (m == 0xFF) { t = (x1 - x0 + 1) >> 3; fill8(((u16)(y & 0xF8) << 5) | x0 | (y & 7), (u16)c << 12 | t); x0 += t << 3; }
      else { cell((u16)y << 8 | x0, (u16)m << 8 | c); x0 = t + 1; }
    } else { pset(x0, y, c); x0++; }
  }
}
static void line(int x0, int y0, int x1, int y1, u8 c) {
  static int dx, dy, e, sx, sy;
  if (y0 == y1) { hline(x0, x1, y0, c); return; }
  if (SCRMOD > 4 && (u16)x0 < SW && (u16)x1 < SW && (u16)y0 < SH && (u16)y1 < SH) { line2(x0, y0, x1, y1, c); return; }
  dx = x1 - x0; sx = 1; if (dx < 0) { dx = -dx; sx = -1; }
  dy = y1 - y0; sy = 1; if (dy < 0) { dy = -dy; sy = -1; }
  e = (dx > dy ? dx : -dy) / 2;
  for (;;) {
    static int o;
    pset(x0, y0, c);
    if (x0 == x1 && y0 == y1) return;
    o = e;
    if (o > -dx) { e -= dy; x0 += sx; }
    if (o < dy) { e += dx; y0 += sy; }
  }
}
static void gmode(void) { if (SCRMOD < 2) error(5); }
void xy_(void) {
  int x; u8 step = have(0xDC);
  need('('); x = evi(); need(','); evi(); need(')');
  if (step) { gx += x; gy += a.u.i; } else { gx = x; gy = a.u.i; }
}
static u8 mask(u8 c) {                                 /* SCREEN 6 takes 0 to 31 and draws with the lowest two bits */
  if (SCRMOD == 8) return c;
  if (c > (SCRMOD == 6 ? 31 : 15)) fc();
  return SCRMOD == 6 ? c & 3 : c;
}
static u8 colour(u8 c) { if (have(',') && ch() != ',') c = evb(); return mask(c); }
void s_pset_(u8 c) { gmode(); xy_(); c = colour(c); LOGOPR = 0; if (SCRMOD > 4 && have(',')) logop(); pset(gx, gy, c); }
void s_line_(void) {
  static int x, y; static u8 c, filled;
  gmode();
  if (ch() != 0xF2) xy_();
  x = gx; y = gy; need(0xF2); xy_();
  c = colour(FORCLR);
  LOGOPR = 0; filled = 0;
  if (have(',')) {
    if (ch() != ',') { need('B'); filled = 1; if (*tp == 'F') { tp++; filled = 2; } }
    if (SCRMOD > 4 && have(',')) logop();
  }
  if (filled) {
    if (filled == 2) {
      static int i, e, x1;
      i = y < gy ? y : gy; e = y < gy ? gy : y; x1 = gx;
      if (i < 0) i = 0;
      if (SCRMOD > 4) {
        if (x > x1) { static int t; t = x; x = x1; x1 = t; }
        if (e >= SH) e = SH - 1; if (x < 0) x = 0; if (x1 >= SW) x1 = SW - 1;
        if (x <= x1 && i <= e) box2(x, i, x1, e, c);
        return;
      }
      for (; i <= e && i < SH; i++) hline(x, x1, i, c);
    } else {                                            /* every corner only once: XOR */
      static int i, e;
      line(x, y, gx, y, c); if (y == gy) return;
      line(x, gy, gx, gy, c);
      if (y < gy) { i = y + 1; e = gy - 1; } else { i = gy + 1; e = y - 1; }
      if (i <= e) { line(x, i, x, e, c); if (x != gx) line(gx, i, gx, e, c); }
    }
  } else line(x, y, gx, gy, c);
}
static const u8 K256[] = { 0x43, 0x25, 0x60, 0, 0, 0, 0, 0 }, KTURN[] = { 0x41, 0x12, 0x73, 0x23, 0x95, 0x44, 0x73, 0x52 }, K1[] = { 0x41, 0x10, 0, 0, 0, 0, 0, 0 };
static int part(int r, int s) { return (int)(((long)r * s + 128) >> 8); }
/* A circle, an ellipse or an arc in whole numbers; kx, ky = 256 times the width and the height.
   The places on the circle are counted as the MSX does it: n steps for every eighth of the turn, n = r / sqrt(2). An arc has the places from sk to ek;
   full = all of them. The line from an end of an arc to the middle begins at the point with the place sk or ek (sx, sy; ex, ey) */
static u16 sk, ek, n2, n4, n6, n8; static u8 full, rc; static int sx, sy, ex_, ey;
static void dot(int x, int y, u16 k) {
  if (sk <= ek ? k < sk || k > ek : k < sk && k > ek) return;
  x += gx; y += gy;
  if (k == sk) { sx = x; sy = y; }
  if (k == ek) { ex_ = x; ey = y; }
  pset(x, y, rc);
}
static int scale(int v, u16 k) { return k == 256 ? v : v < 256 ? (int)(((u16)v * k + 128) >> 8) : part(v, k); }
static void ring(int r, u16 kx, u16 ky) {
  int x = r, y = 0, d = 1 - r;
  while (x >= y) {
    static int xx, yy, xy, yx;
    xx = scale(x, kx); yy = scale(y, ky); xy = scale(y, kx); yx = scale(x, ky);
    if (full) {
      #define l sx                                     /* free, a whole circle has no ends */
      #define t sy
      #define w ex_
      #define u ey
      l = gx - xx; w = gx - xy; t = gy - yy; u = gy - yx; xx += gx; xy += gx; yy += gy; yx += gy;
      pset(xx, t, rc); pset(xy, u, rc); pset(w, u, rc); pset(l, t, rc);
      pset(l, yy, rc); pset(w, yx, rc); pset(xy, yx, rc); pset(xx, yy, rc);
      #undef l
      #undef t
      #undef w
      #undef u
    } else {
      dot(xx, -yy, y); dot(xy, -yx, n2 - y); dot(-xy, -yx, n2 + y); dot(-xx, -yy, n4 - y);
      dot(-xx, yy, n4 + y); dot(-xy, yx, n6 - y); dot(xy, yx, n6 + y); dot(xx, yy, n8 - y);
    }
    y++;
    if (d < 0) d += (y << 1) + 1; else { x--; d += ((y - x) << 1) + 1; }
  }
}
static u8 rad;
/* the next angle as a place */
static u16 angle(void) {
  static u8 k[8];
  ex(); toflt(); rad = DAC[0] & 0x80; DAC[0] &= 0x7F; argset(KTURN); dmul();
  dacget(k); itod(n2 >> 1); argset(k); dmul();
  a.t = DBL; toint(); return a.u.i;
}
void s_circle_(void) {
  static int r, rx, ry; static u8 rs, re; static u16 q; u8 tall = 0;
  gmode(); xy_(); need(','); r = evi(); if (r < 0) r = -r; rc = colour(FORCLR); LOGOPR = 0;
  if (r >= 8192) n2 = 0; else n2 = (u16)(((unsigned long)(u16)r * 46341u) >> 16) << 1;
  n4 = n2 << 1; n6 = n4 + n2; n8 = n4 << 1;
  sk = 0; ek = n8; q = SW == 512 ? 128 : 256; rs = re = 0; /* the points of SCREEN 6 and 7 are half as wide */
  if (have(',')) {
    if (ch() != ',') { sk = angle(); rs = rad; }
    if (have(',')) {
      if (ch() && *tp != ',') { ek = angle(); re = rad; }
      if (have(',')) {
        ex(); toflt(); if (DAC[0] & 0x80) error(5);
        argset(K1);
        if (dcmp() > 0) { static u8 k[8]; tall = 1; dacget(k); dacset(K256); argset(k); ddiv(); } else { argset(K256); dmul(); }
        a.t = DBL; toint(); q = a.u.i;
      }
    }
  }
  full = !sk && ek >= n8 && !rs && !re;
  rx = ry = 256; if (tall) rx = q; else ry = q;
  if (r < 8192) {
    ring(r, rx, ry);
    if (rs) line(sx, sy, gx, gy, rc);
    if (re) line(ex_, ey, gx, gy, rc);
  }
}
/* fills a region: the lines still to look at lie in the free memory */
static u8 pc, pb, whole;
static u16 pad; u8 pp, pk;
/* is the point a border? whole = the answer is the same for all 8 points of its byte */
static u8 edge(u8 x, u8 y) {
  static u8 v, f, b;
  if (!TILES) { whole = 0; v = point_(x, y); return v == pb || v == pc; }
  { static u16 ad; ad = ((u16)(y & 0xF8) << 5) | (x & 0xF8) | (y & 7); if (ad != pad) { pad = ad; pp = vget(ad); pk = vget(ad | 0x2000); } }
  f = pk >> 4; b = pk & 15;
  f = f == pb || f == pc; b = b == pb || b == pc;
  whole = f == b || !pp || pp == 0xFF;
  return pp & bits[x & 7] ? f : b;
}
static u8 *pq;
static void look(int x0, int x1, u8 y) {
  static u8 in; static int x;
  in = 0; pad = 0xFFFF;
  if (pq + 40 > cs) error(7);
  for (x = x0; x <= x1; ) {
    if (edge(x, y)) in = 0; else if (!in) { in = 1; *pq++ = x; *pq++ = y; if (pq + 40 > cs) error(7); }
    if (whole) { x = (x | 7) + 1; if (x < x1) x += (u16)same8(pad, 8, (x1 - x + 1) >> 3) << 3; } else x++;
  }
}
void s_paint_(void) {
  static int x, x0, x1; static u8 y;
  gmode(); xy_(); pc = colour(FORCLR); pb = pc;
  if (have(',')) { pb = evb(); if (pb > 15 && SCRMOD != 8) { if (!TILES) fc(); pb &= 15; } if (SCRMOD == 6) pb &= 3; }
  if (SCRMOD > 4) { paint2(pc, pb); return; }
  if (gx < 0 || gy < 0 || gx >= SW || gy >= SH) error(5);
  pq = strend;
  *pq++ = gx; *pq++ = gy;
  while (pq > strend) {
    y = *--pq; x = *--pq; pad = 0xFFFF;
    if (edge(x, y)) continue;
    for (x0 = x; ; ) { if (whole) { x0 &= ~7; if (x0) x0 -= (u16)same8(pad, -8, x0 >> 3) << 3; } if (x0 <= 0 || edge(x0 - 1, y)) break; x0--; }
    edge(x, y);
    for (x1 = x; ; ) { if (whole) { x1 |= 7; x1 += (u16)same8(pad, 8, 31 - (x1 >> 3)) << 3; } if (x1 >= SW - 1 || edge(x1 + 1, y)) break; x1++; }
    hline(x0, x1, y, pc);
    if (y > 0) look(x0, x1, y - 1);
    if (y < SH - 1) look(x0, x1, y + 1);
  }
}

void s_draw_(void) {
  u8 c, col, sc, ang, blank, stay; int n, dx, dy, x, y;
  static const signed char dirs[] = { 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1 };
  static const char names[] = "UERFDGLH";
  gmode(); evs(); mp = a.u.s.p; me = mp + a.u.s.n;
  col = mask(FORCLR); LOGOPR = 0; sc = 4; ang = 0; blank = stay = 0;
  while ((c = mch())) {
    if (c == 'B') { blank = 1; continue; }
    if (c == 'N') { stay = 1; continue; }
    if (c == 'C') { col = mask(mnum(15)); continue; }
    if (c == 'S') { sc = mnum(4); if (!sc) sc = 4; continue; }
    if (c == 'A') { ang = mnum(0) & 3; continue; }
    if (c == 'M') {
      static u8 rel;
      while (mp < me && *mp == ' ') mp++;
      rel = *mp == '+' || *mp == '-'; dx = mnum(0); if (mch() != ',') error(5); dy = mnum(0);
      if (rel) { x = gx + dx * sc / 4; y = gy + dy * sc / 4; } else { x = dx; y = dy; }
    } else {
      static u8 i;
      for (i = 0; i < 8 && names[i] != c; i++);
      if (i == 8) error(5);
      i = (i - (ang << 1)) & 7;
      n = mnum(1) * sc / 4;
      x = gx + dirs[i << 1] * n; y = gy + dirs[(i << 1) + 1] * n;
    }
    if (!blank) line(gx, gy, x, y, col);
    if (!stay) { gx = x; gy = y; }
    blank = stay = 0;
  }
}
void s_vpoke_(void) { static u16 ad; ad = evu(); need(','); vput(ad, evb()); }

void s_screen_(void) {
  if (ch() != ',') { u8 m = evb(); if (m > (slot0(0x2D) ? 8 : 3)) error(5); if (SCRMOD > 4) { VC = 0; VC = 0x8E; } ra = m; bios(0x5F); mode2(); gx = gy = 0; }
  if (have(',')) {
    if (ch() != ',') { u8 s = evb(); if (s > 3) error(5); rbc = 0x0100 | (((B(0xF3E0) & 0xFC) | s)); rbc = (rbc << 8) | 1; bios(0x47); if (SCRMOD > 3) mode2(); }
    while (have(',')) if (ch() != ',') evb();
  }
}
void s_color_(void) {
  static u8 c;
  if (color2()) return;
  c = ch();
  if (c == '=') error(5);
  if (c != ',') FORCLR = mask(evb());
  if (have(',')) { if (ch() != ',') BAKCLR = mask(evb()); if (have(',')) B(0xF3EB) = mask(evb()); }
  if (SCRMOD > 4) { vreg(7, SCRMOD == 8 ? B(0xF3EB) : (FORCLR << 4) | (B(0xF3EB) & 15)); return; }
  ra = SCRMOD; bios(0x62);
}
void s_put_(void) {
  static u8 n, c, early; static u16 ad; static u8 big;
  need(0xC7); n = evb(); if (n > 31) error(5);
  ad = sprat() + (n << 2); need(',');
  if (ch() != ',') { xy_(); }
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
  need('('); n = evb(); need(')'); need(0xEF); evs();
  if (B(0xF3E0) & 2) { ad = sprpt() + ((u16)(n & 63) << 5); n = 32; } else { ad = sprpt() + ((u16)n << 3); n = 8; }
  for (i = 0; i < n; i++) vput(ad + i, i < a.u.s.n ? a.u.s.p[i] : 0);
}
/* PRINT #1 on the graphics screen */
void grpout_(u8 c) {
  static u16 f; static u8 i, b, x;
  if (SCRMOD < 2) { ra = c; bios(0xA2); return; }
  if (c == 13) { gx = 0; gy += 8; return; }
  if (c < 32) return;
  if (gx > SW - 8) { gx = 0; gy += 8; }
  f = (slot0(4) | (slot0(5) << 8)) + ((u16)c << 3);
  if (SCRMOD > 4) { char2(gx, gy, f); gx += 8; return; }
  x = gx;
  for (i = 0; i < 8; i++) {
    b = slot0(f + i);
    if (b && gy + i < SH && gy + i >= 0) {
      if (TILES) { if (b >> (x & 7)) cell((u16)(gy + i) << 8 | (u8)x, (u16)(b >> (x & 7)) << 8 | FORCLR); if ((u8)(b << (8 - (x & 7))) && (x & 7) && x < 248) cell((u16)(gy + i) << 8 | (u8)(x + 8), (u16)(u8)(b << (8 - (x & 7))) << 8 | FORCLR); }
      else { static u8 k; for (k = 0; k < 8; k++) if (b & (0x80 >> k)) pset(x + k, gy + i, FORCLR); }
    }
  }
  gx += 8;
}
