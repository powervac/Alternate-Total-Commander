#include "basic.h"
#include "core.h"
#include "gfx.h"
/* MSX2: SCREEN 4 to 8. The points are drawn by the commands of the video processor (V9938) */
#pragma codeseg CODE4
#pragma constseg CODE4

static u16 yp(int y) { return (u16)y | (u16)ACPAGE << 8; }
/* the corners lie on the screen; x0 <= x1, y0 <= y1. Whole bytes go faster than points; a big box has its edges as points and the rest as bytes */
static void strip(int x, int w, u8 c, u8 cmd) { cbx(4) = x; cbx(8) = w; cb[12] = c; vcmd(cmd); }
void box2(int x0, int y0, int x1, int y1, u8 c) {
  u8 k = SCRMOD == 8 ? 0 : SCRMOD == 6 ? 3 : 1, l = (u8)x0 & k, r = (u8)(x1 + 1) & k;
  cbx(6) = yp(y0); cbx(10) = y1 - y0 + 1; cb[13] = 0;
  if (!LOGOPR && (!(l | r) || (y1 - y0 > 3 && x1 - x0 > 15))) {
    if (l) { l = k + 1 - l; strip(x0, l, c, 0x80); x0 += l; }
    if (r) { x1 -= r; strip(x1 + 1, r, c, 0x80); }
    if (k == 1) c |= c << 4; else if (k) { c |= c << 2; c |= c << 4; }
    strip(x0, x1 - x0 + 1, c, 0xC0);
  } else strip(x0, x1 - x0 + 1, c, 0x80 | LOGOPR);
}
/* both ends lie on the screen */
void line2(int x0, int y0, int x1, int y1, u8 c) {
  int dx = x1 - x0, dy = y1 - y0; u8 g = 0;
  if (dx < 0) { dx = -dx; g = 4; }
  if (dy < 0) { dy = -dy; g |= 8; }
  cbx(4) = x0; cbx(6) = yp(y0); cb[12] = c;
  if (dy > dx) { g |= 1; cbx(8) = dy; cbx(10) = dx; } else { cbx(8) = dx; cbx(10) = dy; }
  cb[13] = g; vcmd(0x70 | LOGOPR);
}
/* from x on to the first point with the colour c (how = 0) or with another one (2) -> x or -1; + 4: to the left */
static int srch(int x, int y, u8 c, u8 how) { cb[12] = c; cb[13] = how; return srch2(x, y); }
static u8 pb, pc;
/* Only the border ends a row: points that have the colour of the paint already are gone over. A row with nothing else is not gone on from */
static u8 fresh(int x, int xe, int y) {
  if (point2(x, y) != pc) return 1;
  x = srch(x, y, pc, 2);
  return x >= 0 && x <= xe;
}
/* A part of a row that is to be filled: from x0 to x1, the border on both sides. It was found from the row y - d, that is filled from p0 to p1:
   there only what lies beyond is still to be looked at (d = 0: the first row) */
struct span { int x0, x1, p0, p1; u8 y; signed char d; };
#define sp (*(struct span *)0xF820)                    /* the one at work; behind it the top of the others */
#define top (*(struct span **)0xF82A)
static void look2(int x, int xe, signed char d) {
  int y = sp.y + d, from = x;
  if (y < 0 || y >= sh()) return;
  while (x <= xe) {
    if (point2(x, y) == pb) { x = srch(x, y, pb, 2); if (x < 0) return; }
    else {
      int e = srch(x, y, pb, 0);
      e = e < 0 ? sw() - 1 : e - 1;
      if (x == from) x = srch(x, y, pb, 4) + 1;
      if (!d || fresh(x, e, y)) {
        struct span *s = top;
        if ((u8 *)s + 40 > cs) error(7);
        s->x0 = x; s->x1 = e; s->p0 = sp.x0; s->p1 = sp.x1; s->y = y; s->d = d;
        top = s + 1;
      }
      x = e + 2;
    }
  }
}
void paint2(u8 c, u8 b) {
  pc = c; pb = b; LOGOPR = 0;
  if (gx < 0 || gy < 0 || gx >= sw() || gy >= sh()) error(5);
  top = (struct span *)strend; sp.y = gy; sp.x0 = sp.x1 = gx; look2(gx, gx, 0);
  while ((u8 *)top > strend) {
    if (B(0xFC9B)) return;
    __builtin_memcpy(&sp, --top, sizeof sp);
    if (sp.d && !fresh(sp.x0, sp.x1, sp.y)) continue;    /* filled from another side */
    box2(sp.x0, sp.y, sp.x1, sp.y, pc);
    if (sp.d) { look2(sp.x0, sp.p0 - 2, -sp.d); look2(sp.p1 + 2, sp.x1, -sp.d); look2(sp.x0, sp.x1, sp.d); }
    else { look2(sp.x0, sp.x1, -1); look2(sp.x0, sp.x1, 1); }
  }
}
#undef sp
#undef top
/* a character for PRINT #: with its background, in the way of the last PSET */
void char2(int x, int y, u16 f) {
  static u8 i, k, b;
  if (x >= 0 && (u16)y <= (u16)sh() - 8) {             /* it is as a whole on the screen */
    for (i = 0; i < 8; i++) cb[16 + i] = slot0(f + i);
    cb[24] = FORCLR; cb[25] = BAKCLR; cb[13] = 0; cb[14] = 0xB0 | LOGOPR;
    cbx(4) = x; cbx(6) = yp(y); cbx(8) = cbx(10) = 8;
    chr2(); return;
  }
  for (i = 0; i < 8; i++, y++) {
    b = slot0(f + i);
    if ((u16)y < (u16)sh()) for (k = 0; k < 8; k++, b <<= 1) if (x + k < sw()) pset2(x + k, y, b & 0x80 ? FORCLR : BAKCLR);
  }
}

void cls2_(void) { u8 o = LOGOPR; LOGOPR = 0; box2(0, 0, sw() - 1, sh() - 1, BAKCLR); LOGOPR = o; vwait(); }
/* the operation after a colour: XOR, TPSET, ... */
void logop(void) {
  u8 t = 0, c;                                         /* TAND and TOR begin with TAN and TO for the tokens */
  if (ch() == 0xFF && tp[1] == 0x8D && tp[2] == 'D') { tp += 3; LOGOPR = 9; return; }
  if (*tp == 0xD9 && tp[1] == 'R') { tp += 2; LOGOPR = 10; return; }
  c = ch(); if (c == 'T') { tp++; t = 8; c = ch(); }
  tp++;
  if (c == 0xC2) c = 0; else if (c == 0xC3) c = 4; else if (c >= 0xF6 && c <= 0xF8) c -= 0xF5; else syn();
  LOGOPR = c | t;
}

/* ---- COPY of pictures ---- */
u8 *pica; u16 picn;
/* a point beyond the edge is moved to the edge */
static void corner(void) {
  xy_();
  if (gx < 0) gx = 0; if (gx >= sw()) gx = sw() - 1;
  if (gy < 0) gy = 0; if (gy >= sh()) gy = sh() - 1;
}
void arrayof_(void) {                            /* the numbers of an array as plain bytes */
  u8 *p;
  parsename(); p = findary(nt, nm); if (!p) fc();
  pica = p + 6 + (p[5] << 1); picn = W(p + 3) - 6 - (p[5] << 1);
  if (have('(')) need(')');
}
static u8 bits2(void) { return SCRMOD == 8 ? 8 : SCRMOD == 6 ? 2 : 4; }
static u16 bitsof(u16 n, u8 bi) { return bi == 4 ? n << 2 : bi == 8 ? n << 3 : n << 1; }
/* bytes between the memory and the video memory without a command: many times faster than point after point */
__sfr __at 0x98 VD;
static void at2(u16 ad, u8 r14) { __asm__("di"); VC = r14; VC = 0x8E; VC = (u8)ad; VC = ad >> 8; __asm__("ei"); }
/* the points under the mask in one byte */
static void edge(u16 ad, u8 r14, u8 v, u8 m) { u8 o; at2(ad, r14); o = VD; at2(ad | 0x4000, r14); VD = (o & ~m) | (v & m); }
/* The next row of a picture without a command: q_n = its bits, q_d = the bits of the first byte that are done, the place q_ad in 16 KB, q_r14 = which 16 KB,
   q_s = the bits before the first point there */
#define q_n (*(u16 *)0xF830)
#define q_ad (*(u16 *)0xF832)
#define q_c (*(u16 *)0xF834)
#define q_s B(0xF836)
#define q_d B(0xF837)
#define q_r14 B(0xF838)
#define q_m B(0xF839)
#define q_r B(0xF83A)
#define q_y B(0xF83B)
#define q_bi B(0xF83C)
#define q_all (*(u16 *)0xF83E)
/* -> 0 = the points lie in another way in the memory than on the screen (SCREEN 6) */
static u8 aim(struct pic *q) {
  q_bi = bits2(); q_s = (u8)q->x; q_d = q->n; q_y = q->y;
  if (q_bi == 8) q_s = 0; else if (q_bi == 4) q_s = (q_s & 1) << 2; else q_s = (q_s & 3) << 1;
  if (q_bi == 2 && q_s != q_d) return 0;
  q_ad = q_bi == 8 ? q->x : q_bi == 4 ? q->x >> 1 : q->x >> 2;
  if (SCRMOD < 7) { q_r14 = q->page << 1 | q_y >> 7; q_ad += (u16)(q_y & 127) << 7; } else { q_r14 = q->page << 2 | q_y >> 6; q_ad += (u16)(q_y & 63) << 8; }
  vwait();
  return 1;
}
static void quick(u8 *p, u8 get) {
  u16 ad = q_ad;
  if (get) {
    q_n += q_d; q_r = q_n & 7; at2(q_ad, q_r14);
    if (q_s == q_d) {
      u8 o = *p; q_c = (q_n + 7) >> 3; q_m = 0xFF >> q_s;
      vrd(p, q_c); *p = (*p & q_m) | (o & ~q_m);
      if (q_r) p[q_c - 1] &= ~(0xFF >> q_r);
    } else {
      cb[15] = q_s ? VD << 4 : *p & 0xF0;
      q_c = q_n >> 3; if (q_c) vrd4(p, q_c);
      if (q_r) p[q_c] = cb[15];
    }
    return;
  }
  q_n += q_s; q_r = q_n & 7; q_c = q_n >> 3;                       /* q_c = whole bytes from here on, q_r = the bits behind them */
  q_m = ~(0xFF >> q_r);
  if (q_s == q_d) {
    if (q_s) {
      if (!q_c) { edge(q_ad, q_r14, *p, q_m & (0xFF >> q_s)); return; }
      edge(q_ad, q_r14, *p++, 0xFF >> q_s); ad++; q_c--;
    }
    if (q_c) { at2(ad | 0x4000, q_r14); vwr(p, q_c); }
    if (q_r) edge(ad + q_c, q_r14, p[q_c], q_m);
  } else {
    if (q_s) { at2(q_ad, q_r14); cb[15] = VD & 0xF0; } else cb[15] = *p++ << 4;
    if (q_c) { at2(ad | 0x4000, q_r14); vwr4(p, q_c); }
    if (q_r) edge(ad + q_c, q_r14, cb[15], q_m);
  }
}
/* the next row of a picture between the screen and the memory; its points lie one after the other, a row may begin within a byte
   -> how many bytes at p are done */
static u16 row(struct pic *q, u8 *p, u8 get) {
  u8 bi = bits2(); u16 n = q->w, k; int x = q->x, y = q->y;
  if (y >= 0 && y < 256) {
    k = q->back ? x + 1 : sw() - x; if (k > n) k = n;
    if (q->back || (!get && LOGOPR) || !aim(q)) {
      cbx(10) = 1; cb[13] = q->back; cb[15] = q->n;
      if (get) { cbx(0) = x; cbx(2) = (u16)y | (u16)q->page << 8; cbx(8) = n; cb[12] = 0; cb[14] = 0xA0; rowget(p, bi); }
      else { cbx(4) = x; cbx(6) = (u16)y | (u16)q->page << 8; cbx(8) = k; cb[14] = 0xB0 | LOGOPR; rowput(p, bi); }
    } else { q_n = bitsof(k, bi); quick(p, get); }
  }
  q->y = y + q->dy;
  n = bitsof(n, bi) + q->n; q->n = n & 7;
  return n >> 3;
}
/* all rows of a picture in an array */
static void rows(struct pic *q, u8 *p, u8 get, int h) {
  if (!q->back && (get || !LOGOPR) && aim(q) && (q_bi != 2 || !(q->w & 3))) {
    u16 n = sw() - q->x, up = SCRMOD < 7 ? 128 : 256; int k;
    if (n > q->w) n = q->w;
    n = bitsof(n, q_bi); q_all = bitsof(q->w, q_bi);
    k = q->dy < 0 ? q->y + 1 : 256 - q->y; if (h > k) h = k;
    if (q->dy < 0) up = -up;
    for (; h > 0; h--) {
      q_n = n; quick(p, get);
      q_ad += up; if (q_ad & 0xC000) { q_ad &= 0x3FFF; if (q->dy < 0) q_r14--; else q_r14++; }
      k = q_all + q_d; p += (u16)k >> 3; q_d = k & 7;
    }
  } else while (h--) p += row(q, p, get);
}
/* for a picture in a file: file.c */
u16 picrow_(u8 get) { return row(PIC, PICBUF, get); }
/* the place where a picture goes to: (x, y), page, operation */
static void target(struct pic *q, u8 dir) {
  u8 p = ACPAGE;
  if (dir > 3) fc();
  corner(); if (have(',')) { if (ch() != ',') p = evb(); if (have(',')) logop(); }
  if (p > (SCRMOD < 7 ? 3 : 1)) fc();
  q->x = gx; q->y = gy; q->back = dir & 1 ? 4 : 0; q->dy = dir & 2 ? -1 : 1; q->page = p; q->n = 0;
}
u8 pictarget_(u8 dir) { if (SCRMOD < 5) fc(); LOGOPR = 0; target(PIC, dir); return bits2(); }
void copy2_(void) {
  u8 sp, n, bi, keep; int w, h, dy, kx0, ky0;
  if (ch() != '(') {                                   /* an array into a file: all its bytes */
    u8 *p = tp;
    arrayof_();
    if (have(0xD9) && ch() != '(') { picarr(); return; }
    tp = p;
  }
  if (SCRMOD < 5) fc();
  LOGOPR = 0; sp = keep = ACPAGE;
  if (ch() == '(') {
    corner(); kx0 = gx; ky0 = gy; need(0xF2); corner();   /* from the first corner towards the second one */
    dy = 1; n = 0;
    w = gx - kx0; if (w < 0) { w = -w; n = 4; } w++;
    h = gy - ky0; if (h < 0) { h = -h; dy = -1; n |= 8; } h++;
    if (have(',')) sp = evb();
    if (sp > (SCRMOD < 7 ? 3 : 1)) fc();
    need(0xD9);
    if (ch() != '(') {                                 /* into an array or a file: width, height, the points one after the other */
      u8 file = !arrname();
      struct pic *q = file ? PIC : (struct pic *)0xF820;
      if (file) room(600); else { arrayof_(); if ((((unsigned long)w * h * bits2() + 7) >> 3) + 4 > picn) fc(); }
      q->x = kx0; q->y = ky0; q->w = w; q->h = h; q->back = n & 4; q->dy = dy; q->page = sp; q->n = 0;
      if (file) { picsave(); return; }
      W(pica) = w; W(pica + 2) = h; pica += 4;
      rows(q, pica, 1, h);
      return;
    }
    corner();
    bi = keep;
    if (have(',')) { if (ch() != ',') bi = evb(); if (have(',')) logop(); }
    if (bi > (SCRMOD < 7 ? 3 : 1)) fc();
    cbx(0) = kx0; cbx(2) = ky0 | (u16)sp << 8; cbx(4) = gx; cbx(6) = gy | (u16)bi << 8; cbx(8) = w; cbx(10) = h; cb[13] = n;
    { u8 k = SCRMOD == 8 ? 0 : SCRMOD == 6 ? 3 : 1, l = (u8)gx & k, r = (u8)(gx + w) & k;
      int ya = cbx(6) - cbx(2), xa = gx - kx0;
      if (ya < 0) ya = -ya; if (xa < 0) xa = -xa;
      /* whole bytes when both places do not touch each other and lie alike in their bytes */
      if (!LOGOPR && !(n & 4) && !(xa & k) && (xa >= w || ya >= h) && gx + w <= sw() && w > 15 && (n ? gy - h >= -1 : gy + h <= 256)) {
        if (l) { l = k + 1 - l; cbx(8) = l; vcmd(0x90); cbx(0) = kx0 + l; cbx(4) = gx + l; w -= l; }
        w -= r; cbx(8) = w; vcmd(0xD0);
        if (r) { cbx(0) += w; cbx(4) += w; cbx(8) = r; vcmd(0x90); }
        return;
      }
    }
    vcmd(0x90 | LOGOPR);
    return;
  }
  arrayof_(); n = have(',') ? evb() : 0;                /* the direction: 1 = from the right, 2 = from the bottom */
  need(0xD9);
  target((struct pic *)0xF820, n);
  #define q ((struct pic *)0xF820)
  q->w = W(pica); h = W(pica + 2); pica += 4;
  if ((((unsigned long)q->w * h * bits2() + 7) >> 3) + 4 > picn) fc();
  rows(q, pica, 0, h);
  #undef q
}

/* ---- the memory of the clock: SET PROMPT, SET BEEP (msx2.c) ---- */
__sfr __at 0xB4 RA;
__sfr __at 0xB5 RD;
static u8 kept(u8 block, u8 r) { RA = 13; RD = 8 | block; RA = r; r = RD & 15; RA = 13; RD = 8; return r; }
static u8 settings(void) { return slot0(0x2D) && kept(2, 0) == 10; }
void prompt_(void) {
  u8 i, c;
  if (settings() && kept(3, 0) == 2) { for (i = 1; i < 13; i += 2) { c = kept(3, i) | kept(3, i + 1) << 4; if (!c) break; out(c); } }
  else outs("Ok");
  nl();
}
/* 30 cycles n times; the numbers below allow for the interrupts of the BIOS */
static void delay(u16 n) __naked { (void)n; __asm__("00001$: dec hl\n ld a,h\n or a,l\n jr nz,00001$\n ret"); }
static void sn(u8 r, u8 v) { __asm__("di"); PR = r; PW = v; __asm__("ei"); }
/* C-BIOS has no BEEP. The four sounds of an MSX2: one note; a chord, two notes and three notes that fade away. The louder, the smaller the steps */
void beep_(void) {
  static const u8 vols[] = { 4, 7, 10, 15 }, notes[] = { 166, 0, 42, 53, 0, 107, 71, 85, 0 }, from[] = { 0, 0, 2, 5 };
  u8 t, v, k; const u8 *p;
  plinit();
  t = settings() ? kept(2, 10) : 1;                    /* an MSX has the first one */
  v = vols[t & 3]; t >>= 2;
  for (k = 1; k < 6; k += 2) sn(k, 0);
  if (t != 1) sn(7, 0xBE);
  if (!t) { sn(0, 85); sn(8, v); delay(4880); }
  else for (p = notes + from[t]; *p; p++) {
    sn(0, *p); sn(2, 167); sn(4, 168);
    for (k = v; k; k--) { sn(8, k); sn(9, k); sn(10, k); delay((t == 3 ? 13950 : 42600u) / v); }
  }
  for (k = 8; k < 11; k++) sn(k, 0);
  plinit();
}
