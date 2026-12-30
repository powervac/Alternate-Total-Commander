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
  if (SCRMOD > 4) { dot2(x, y, c); return; }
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
  if (x < 0 || y < 0 || x >= SW || y >= SH) return -1;
  if (SCRMOD > 4) return seen2(x, y);
  if (SCRMOD == 3) { v = vget(((u16)(y & 0xE0) << 3) | (x & 0xF8) | ((y >> 2) & 7)); return x & 4 ? v & 15 : v >> 4; }
  ad = ((u16)(y & 0xF8) << 5) | (x & 0xF8) | (y & 7);
  v = vget(ad);
  if (SCRMOD < 2) return x & 7 ? v & 15 : v >> 4;      /* so does the original in the text modes */
  x = v & (0x80 >> (x & 7)); v = vget(ad | 0x2000);
  return x ? v >> 4 : v & 15;
}
/* how: 0 = a surface, 1 = a line; that begins at x0, which decides about the colours of a byte */
static void hline(int x0, int x1, int y, u8 c, u8 how) {
  static int t;
  if (x0 > x1) { t = x0; x0 = x1; x1 = t; if (how) how = 2; }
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
      if (how) cell((u16)y << 8 | x0, (u16)(how == 1 ? bits[x0 & 7] : t > x1 ? bits[x1 & 7] : 1) << 8 | c);
      if (m == 0xFF && !how) { t = (x1 - x0 + 1) >> 3; fill8(((u16)(y & 0xF8) << 5) | x0 | (y & 7), (u16)c << 8 | t); x0 += t << 3; }
      else { cell((u16)y << 8 | x0, (u16)m << 8 | c); x0 = t + 1; }
    } else { pset(x0, y, c); x0 = (x0 | 3) + 1; }        /* SCREEN 3: blocks of 4 x 4 */
  }
}
int ldx, ldy, le; signed char lsx, lsy; u8 lex, ley;
void line8(u16 yx, u16 mc);                             /* video.s: the loop of line() for SCREEN 2 and 4 */
#define dx ldx
#define dy ldy
#define e le
#define sx lsx
#define sy lsy
static void line(int x0, int y0, int x1, int y1, u8 c) { /* always downwards, as in the original: it decides where a step falls */
  if (y0 == y1) { hline(x1, x0, y0, c, 1); return; }
  if (y0 > y1) { dx = x0; x0 = x1; x1 = dx; dy = y0; y0 = y1; y1 = dy; }
  if (SCRMOD > 4 && (u16)x0 < SW && (u16)x1 < SW && (u16)y0 < SH && (u16)y1 < SH) { line2(x0, y0, x1, y1, c); return; }
  if (SCRMOD == 3) { x0 >>= 2; y0 >>= 2; x1 >>= 2; y1 >>= 2; }        /* steps from block to block */
  dx = x1 - x0; sx = 1; if (dx < 0) { dx = -dx; sx = -1; }
  dy = y1 - y0; sy = 1; if (dy < 0) { dy = -dy; sy = -1; }
  e = dx > dy ? (dx - 1) >> 1 : -((dy - 1) >> 1);
  if (TILES && !((x0 | x1) & 0xFF00) && (u16)y0 < 192 && (u16)y1 < 192) { lex = x1; ley = y1; line8((u16)y0 << 8 | (u8)x0, (u16)bits[x0 & 7] << 8 | c); return; }
  for (;;) {
    static int o;
    if (SCRMOD == 3) pset(x0 << 2, y0 << 2, c); else pset(x0, y0, c);
    if (x0 == x1 && y0 == y1) return;
    o = e;
    if (o > -dx) { e -= dy; x0 += sx; }
    if (o < dy) { e += dx; y0 += sy; }
  }
}
#undef dx
#undef dy
#undef e
#undef sx
#undef sy
static int clip(int v, int n) { return v < 0 ? 0 : v >= n ? n - 1 : v; }
static void gmode(void) { if (SCRMOD < 2) error(5); }
void xy_(void) {
  int x; u8 step = have(0xDC);
  need('('); x = evi(); need(','); evi(); need(')');
  if (step) { gx += x; gy += a.u.i; } else { gx = x; gy = a.u.i; }
}
#define mask mask_
u8 mask_(u8 c) {                                 /* SCREEN 6 takes 0 to 31 and draws with the lowest two bits */
  if (SCRMOD == 8 && !ten()) return c;
  if (c > (SCRMOD == 6 ? 31 : 15)) fc();
  return SCRMOD == 6 ? c & 3 : c;
}
static u8 colour(u8 c) { if (have(',') && ch() != ',') c = evb(); return ATRBYT = mask(c); }
void s_pset_(u8 c) { gmode(); xy_(); c = colour(c); LOGOPR = 0; if (SCRMOD > 4 && have(',')) logop(); pset(gx, gy, c); }
void s_line_(void) {                                    /* what lies outside goes to the edge of the screen: LINE (-9,-9)-(300,300),,B is a frame */
  static int x, y; static u8 c, filled;
  gmode();
  if (ch() != 0xF2) xy_();
  x = clip(gx, SW); y = clip(gy, SH); need(0xF2); xy_();
  c = colour(FORCLR);
  LOGOPR = 0; { int gx_ = clip(gx, SW), gy_ = clip(gy, SH); filled = 0;
  if (have(',')) {
    if (ch() != ',') { need('B'); filled = 1; if (*tp == 'F') { tp++; filled = 2; } }
    if (SCRMOD > 4 && have(',')) logop();
  }
  if (filled) {
    if (filled == 2) {
      static int i, e, x1;
      i = y < gy_ ? y : gy_; e = y < gy_ ? gy_ : y; x1 = gx_;
      if (i < 0) i = 0;
      if (SCRMOD > 4) {
        if (x > x1) { static int t; t = x; x = x1; x1 = t; }
        if (e >= SH) e = SH - 1; if (x < 0) x = 0; if (x1 >= SW) x1 = SW - 1;
        if (x <= x1 && i <= e) box2(x, i, x1, e, c);
        return;
      }
      for (; i <= e && i < SH; i++) { hline(x, x1, i, c, 0); if (SCRMOD == 3) i |= 3; }
    } else {                                            /* every corner only once: XOR */
      static int i, e;
      line(x, y, gx_, y, c); if (y == gy_) return;
      line(x, gy_, gx_, gy_, c);
      if (y < gy_) { i = y + 1; e = gy_ - 1; } else { i = gy_ + 1; e = y - 1; }
      if (i <= e) { line(x, i, x, e, c); if (x != gx_) line(gx_, i, gx_, e, c); }
    }
  } else line(x, y, gx_, gy_, c); }
}
static const u8 K256[] = { 0x43, 0x25, 0x60, 0, 0, 0, 0, 0 }, KTURN[] = { 0x41, 0x12, 0x73, 0x23, 0x95, 0x44, 0x73, 0x52 }, K1[] = { 0x41, 0x10, 0, 0, 0, 0, 0, 0 };
static int part(int r, int s) { return (int)(((long)r * s + 128) >> 8); }
/* A circle, an ellipse or an arc in whole numbers; kx, ky = 256 times the width and the height.
   The places on the circle are counted as the MSX does it: n steps for every eighth of the turn, n = r / sqrt(2). An arc has the places from sk to ek;
   full = all of them. A line goes from the middle to every point with the place sk or ek: next to 45 degrees there may be two */
u8 rc;
/* only here while a circle is drawn, where the original has the numbers of CIRCLE (ASPECT to CXOFF, 40 bytes) */
static __at(0xF931) u16 sk; static __at(0xF933) u16 ek; static __at(0xF935) u16 n2; static __at(0xF937) u16 n4; static __at(0xF939) u16 n6; static __at(0xF93B) u16 n8;
static __at(0xF93D) u8 full; static __at(0xF93E) u8 rs; static __at(0xF93F) u8 re; static __at(0xF940) u8 rad;
static __at(0xF941) int cl; static __at(0xF943) int ct; static __at(0xF945) int cw; static __at(0xF947) int cu;
static __at(0xF949) int r_; static __at(0xF94B) int rx; static __at(0xF94D) int ry; static __at(0xF94F) u16 cq;
static __at(0xF951) u8 ck[8];                            /* a number of s_circle_ and angle(), then the four of ring() */
static __at(0xF951) int xx; static __at(0xF953) int yy; static __at(0xF955) int xy1; static __at(0xF957) int yx;
static void dot(int x, int y, u16 k) {
  if (sk <= ek ? k < sk || k > ek : k < sk && k > ek) return;
  x += gx; y += gy;
  if ((k == sk && rs) || (k == ek && re)) { line(clip(gx, SW), clip(gy, SH), clip(x, SW), clip(y, SH), rc); return; }
  pset(x, y, rc);
}
static int scale(int v, u16 k) { return k == 256 ? v : v < 256 ? (int)(((u16)v * k + 128) >> 8) : part(v, k); }
static void ring(int r, u16 kx, u16 ky) {
  int x = r, y = 0, d = 1 - r;
  for (;;) {                                           /* an arc also has the first places behind 45 degrees */
    if (full && x < y) return;
    xx = scale(x, kx); yy = scale(y, ky); xy1 = scale(y, kx); yx = scale(x, ky);
    if (full) {
      #define l cl                                     /* free, a whole circle has no ends */
      #define t ct
      #define w cw
      #define U cu
      l = gx - xx; w = gx - xy1; t = gy - yy; U = gy - yx; xx += gx; xy1 += gx; yy += gy; yx += gy;
      pset(xx, t, rc); pset(xy1, U, rc); pset(w, U, rc); pset(l, t, rc);
      pset(l, yy, rc); pset(w, yx, rc); pset(xy1, yx, rc); pset(xx, yy, rc);
      #undef l
      #undef t
      #undef w
      #undef U
    } else {
      dot(xx, -yy, y); dot(xy1, -yx, n2 - y); dot(-xy1, -yx, n2 + y); dot(-xx, -yy, n4 - y);
      dot(-xx, yy, n4 + y); dot(-xy1, yx, n6 - y); dot(xy1, yx, n6 + y); dot(xx, yy, n8 - y);
    }
    if (x <= y) return;
    y++;
    if (d < 0) d += (y << 1) + 1; else { x--; d += ((y - x) << 1) + 1; }
  }
}
/* the next angle as a place */
static u16 angle(void) {
  #define k ck
  ex(); toflt(); rad = DAC[0] & 0x80; DAC[0] &= 0x7F; argset(KTURN); dmul();
  dacget(k); itod(n2 >> 1); argset(k); dmul();
  a.t = DBL; toint(); return a.u.i;
}
void s_circle_(void) {
  #define r r_
  #define q cq
  u8 tall = 0;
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
        if (dcmp() > 0) { tall = 1; dacget(k); dacset(K256); argset(k); ddiv(); } else { argset(K256); dmul(); }
        a.t = DBL; toint(); q = a.u.i;
      }
    }
  }
  full = !sk && ek >= n8 && !rs && !re;
  rx = ry = 256; if (tall) rx = q; else ry = q;
  if (!n8) rs = re = 0;
  if (r < 8192) ring(r, rx, ry);
}
#undef r
#undef q
#undef k
/* fills a region: the lines still to look at lie in the free memory */
static u8 pc, pb, whole;
static u16 pad; u8 pp, pk;
/* is the point a border? whole = the answer is the same for all 8 points of its byte */
static u8 edge(u8 x, u8 y) {
  static u8 v, f, b;
  if (!TILES) { whole = 0; v = point_((int)x << 2, y << 2); return v == pb || v == pc; } /* SCREEN 3: x and y are blocks here */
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
  static int x, x0, x1; static u8 y; u8 xm = 255, ym = 191;
  gmode(); xy_(); pc = colour(FORCLR); pb = pc;
  if (have(',')) { pb = evb(); if (TILES) pb = pc; else pb = mask(pb); }
  if (SCRMOD > 4) { paint2(pc, pb); return; }
  if (gx < 0 || gy < 0 || gx >= SW || gy >= SH) error(5);
  pq = strend; x = gx; y = gy;
  if (SCRMOD == 3) { x >>= 2; y >>= 2; xm = 63; ym = 47; }
  *pq++ = x; *pq++ = y;
  while (pq > strend) {
    y = *--pq; x = *--pq; pad = 0xFFFF;
    if (edge(x, y)) continue;
    for (x0 = x; ; ) { if (whole) { x0 &= ~7; if (x0) x0 -= (u16)same8(pad, -8, x0 >> 3) << 3; } if (x0 <= 0 || edge(x0 - 1, y)) break; x0--; }
    edge(x, y);
    for (x1 = x; ; ) { if (whole) { x1 |= 7; x1 += (u16)same8(pad, 8, 31 - (x1 >> 3)) << 3; } if (x1 >= xm || edge(x1 + 1, y)) break; x1++; }
    if (xm == 255) hline(x0, x1, y, pc, 0); else hline(x0 << 2, x1 << 2, (int)y << 2, pc, 0);
    if (y > 0) look(x0, x1, y - 1);
    if (y < ym) look(x0, x1, y + 1);
  }
}

/* a line of DRAW in the colour rc */
void drawto_(int x, int y) { line(clip(x, SW), clip(y, SH), clip(gx, SW), clip(gy, SH), rc); }
/* PRINT #1 on the graphics screen. CHR$(1) makes a graphic sign of the next letter (GRPHED); SCREEN 3 has a block of 4 x 4 for every point of a letter.
   Behind the right edge comes the next line, behind the last line the first one */
#define GRPHED B(0xFCA6)
void grpout_(u8 c) {
  static u16 f; static u8 i, b, x, w; /* SCREEN 3: x counts the points */
  if (SCRMOD < 2) error(5);
  w = SCRMOD == 3 ? 32 : 8;
  if (GRPHED) { GRPHED = 0; if ((c & 0xE0) == 0x40) { c -= 0x40; goto put; } }
  if (c == 1) { GRPHED = 1; return; }
  if (c == 13) goto line;
  if (c < 32) return;
put:
  if ((u16)gx >= SW || (u16)gy >= SH) return; /* a letter that begins outside is not there */
  ATRBYT = FORCLR;
  f = (slot0(4) | (slot0(5) << 8)) + ((u16)c << 3);
  if (SCRMOD > 4) char2(gx, gy, f);
  else for (i = 0; i < 8; i++) {
    b = slot0(f + i);
    if (w == 32) { for (x = 0; x < 32; x += 4, b <<= 1) if (b & 0x80) pset(gx + x, gy + (i << 2), FORCLR); }
    else if (b && gy + i < SH && gy + i >= 0) {
      x = gx;
      if (b >> (x & 7)) cell((u16)(gy + i) << 8 | (u8)x, (u16)(b >> (x & 7)) << 8 | FORCLR); if ((u8)(b << (8 - (x & 7))) && (x & 7) && x < 248) cell((u16)(gy + i) << 8 | (u8)(x + 8), (u16)(u8)(b << (8 - (x & 7))) << 8 | FORCLR);
    }
  }
  gx += w; if (gx < SW) return;
line:
  gx = 0; gy += w; if (gy >= SH) gy = 0;
}
