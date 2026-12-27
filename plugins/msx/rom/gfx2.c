#include "basic.h"
#include "core.h"
#include "gfx.h"
/* MSX2: SCREEN 4 to 8. The points are drawn by the commands of the video processor (V9938) */
#pragma codeseg CODE4
#pragma constseg CODE4

static u16 yp(int y) { return (u16)y | (u16)ACPAGE << 8; }
/* the corners lie on the screen; x0 <= x1, y0 <= y1 */
void box2(int x0, int y0, int x1, int y1, u8 c) {
  u8 k = SCRMOD == 8 ? 0 : SCRMOD == 6 ? 3 : 1;
  cbx(4) = x0; cbx(6) = yp(y0); cbx(8) = x1 - x0 + 1; cbx(10) = y1 - y0 + 1; cb[13] = 0;
  if (!LOGOPR && !((u8)x0 & k) && !((u8)(x1 + 1) & k)) {   /* whole bytes: faster */
    if (k == 1) c |= c << 4; else if (k) { c |= c << 2; c |= c << 4; }
    cb[12] = c; vcmd(0xC0);
  } else { cb[12] = c; vcmd(0x80 | LOGOPR); }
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
static int border(int x, int y, u8 left) {             /* the nearest border */
  int a1 = srch(x, y, pb, left), a2;
  if (pb == pc) return a1;
  a2 = srch(x, y, pc, left);
  if (a1 < 0) return a2;
  if (a2 < 0) return a1;
  return left ? (a1 > a2 ? a1 : a2) : (a1 < a2 ? a1 : a2);
}
static int *q2;
static void look2(int x, int x1, int y) {
  while (x <= x1) {
    u8 v = point2(x, y);
    if (v == pb || v == pc) { x = srch(x, y, v, 2); if (x < 0) return; }
    else {
      if ((u8 *)q2 + 40 > cs) error(7);
      *q2++ = x; *q2++ = y;
      x = border(x, y, 0); if (x < 0) return;
    }
  }
}
void paint2(u8 c, u8 b) {
  pc = c; pb = b; LOGOPR = 0;
  if (gx < 0 || gy < 0 || gx >= sw() || gy >= sh()) error(5);
  q2 = (int *)strend; *q2++ = gx; *q2++ = gy;
  while ((u8 *)q2 > strend) {
    int y = *--q2, x = *--q2, x0, x1; u8 v;
    if (B(0xFC9B)) return;
    v = point2(x, y);
    if (v == pb || v == pc) continue;
    x0 = border(x, y, 4) + 1; x1 = border(x, y, 0); x1 = x1 < 0 ? sw() - 1 : x1 - 1;
    box2(x0, y, x1, y, pc);
    vwait();
    if (y > 0) look2(x0, x1, y - 1);
    if (y < sh() - 1) look2(x0, x1, y + 1);
  }
}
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

/* ---- colours, pages, sprites ---- */
static const u8 pal[] = { 0x00, 0, 0x00, 0, 0x11, 6, 0x33, 7, 0x17, 1, 0x27, 3, 0x51, 1, 0x27, 6, 0x71, 1, 0x73, 3, 0x61, 6, 0x64, 6, 0x11, 4, 0x65, 2, 0x55, 5, 0x77, 7 };
/* where the picture of the palette lies in the video memory */
static u16 paltab(void) { static const u16 t[] = { 0x0400, 0x2020, 0x1B80, 0x2020, 0x1B80, 0x7680, 0x7680, 0xFA80, 0xFA80 }; return SCRMOD || LINLEN <= 40 ? t[SCRMOD] : 0x0F00; }
static void setpal(u8 n, u8 rb, u8 g) { vreg(16, n); __asm__("di"); VP = rb; VP = g; __asm__("ei"); vput(paltab() + (n << 1), rb); vput(paltab() + (n << 1) + 1, g); }
void newpal(void) { u8 i; for (i = 0; i < 16; i++) setpal(i, pal[i << 1], pal[(i << 1) + 1]); }
static u16 sprcol(void) { return SCRMOD == 4 ? 0x1C00 : SCRMOD < 7 ? 0x7400 : 0xF800; }
u16 sprat(void) { return SCRMOD < 4 ? 0x1B00 : SCRMOD == 4 ? 0x1E00 : SCRMOD < 7 ? 0x7600 : 0xFA00; }
u16 sprpt(void) { return SCRMOD < 5 ? 0x3800 : SCRMOD < 7 ? 0x7800 : 0xF000; }
void sprline(u8 n, u8 c) { u8 i; u16 ad = sprcol() + ((u16)n << 4); for (i = 0; i < 16; i++) vput(ad + i, c); }
/* the bit "32 points to the left" is in the colours here */
void sprshift(u8 n, u8 e) { u8 i; u16 ad = sprcol() + ((u16)n << 4); if (SCRMOD > 3) for (i = 0; i < 16; i++) vput(ad + i, (vget(ad + i) & 0x7F) | e); }
void page_(u8 d, u8 v) {
  u8 k = SCRMOD < 7 ? 3 : 1;
  if (d > k || v > k) fc();
  DPPAGE = d; ACPAGE = v;
  if (SCRMOD < 7) { vreg(6, 0x0F | d << 4); vreg(11, d); } else { vreg(6, 0x1E | d << 5); vreg(11, 1 | d << 1); }
  vreg(2, 0x1F | d << 5);
}
/* after CHGMOD of the BIOS */
void mode2(void) {
  u8 i;
  DPPAGE = ACPAGE = LOGOPR = 0;
  if (!slot0(0x2D)) return;
  newpal();
  if (SCRMOD < 4) return;
  if (SCRMOD > 4) { cls2_(); page_(0, 0); }
  for (i = 0; i < 32; i++) { u16 ad = sprat() + (i << 2); vput(ad, 217); vput(ad + 1, 0); vput(ad + 2, B(0xF3E0) & 2 ? i << 2 : i); vput(ad + 3, FORCLR & 15); sprline(i, FORCLR & 15); }
}
void cls2_(void) { u8 o = LOGOPR; LOGOPR = 0; box2(0, 0, sw() - 1, sh() - 1, BAKCLR); LOGOPR = o; vwait(); }
/* COLOR=... and COLOR SPRITE...; 0 = it is the usual COLOR */
u8 color2(void) {
  u8 n, r, g, b;
  if (!slot0(0x2D)) return 0;
  if (!ch() || *tp == ':' || *tp == 0xA1) { newpal(); return 1; }
  if (have(0xEF)) {
    if (have(0x94)) { newpal(); return 1; }
    if (have(0x8C)) { u16 t = paltab(); for (n = 0; n < 16; n++) { r = vget(t + (n << 1)); setpal(n, r, vget(t + (n << 1) + 1)); } return 1; }
    need('('); n = evb(); need(','); r = evb(); need(','); g = evb(); need(','); b = evb(); need(')');
    if (n > 15 || r > 7 || g > 7 || b > 7) fc();
    setpal(n, r << 4 | b, g);
    return 1;
  }
  if (have(0xC7)) {
    r = 0; if (*tp == '$') { tp++; r = 1; }
    if (SCRMOD < 4) fc();
    need('('); n = evb(); need(')'); need(0xEF); if (n > 31) fc();
    if (r) { u16 ad = sprcol() + ((u16)n << 4); evs(); for (g = 0; g < a.u.s.n && g < 16; g++) vput(ad + g, a.u.s.p[g]); }
    else sprline(n, evb());
    return 1;
  }
  return 0;
}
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
/* the next row of a picture between the screen and the memory; its points lie one after the other, a row may begin within a byte
   -> how many bytes at p are done */
static u16 row(struct pic *q, u8 *p, u8 get) {
  u8 bi = bits2(); u16 n = q->w, k; int x = q->x, y = q->y;
  cbx(10) = 1; cb[13] = q->back; cb[15] = q->n;
  if (get) { cbx(0) = x; cbx(2) = (u16)y | (u16)q->page << 8; cbx(8) = n; cb[12] = 0; cb[14] = 0xA0; rowget(p, bi); }
  else if (y >= 0 && y < 256) {
    k = q->back ? x + 1 : sw() - x; if (k > n) k = n;
    cbx(4) = x; cbx(6) = (u16)y | (u16)q->page << 8; cbx(8) = k; cb[14] = 0xB0 | LOGOPR; rowput(p, bi);
  }
  q->y = y + q->dy;
  n = n * bi + q->n; q->n = n & 7;
  return n >> 3;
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
      while (h--) pica += row(q, pica, 1);
      return;
    }
    corner();
    bi = keep;
    if (have(',')) { if (ch() != ',') bi = evb(); if (have(',')) logop(); }
    if (bi > (SCRMOD < 7 ? 3 : 1)) fc();
    cbx(0) = kx0; cbx(2) = ky0 | (u16)sp << 8; cbx(4) = gx; cbx(6) = gy | (u16)bi << 8; cbx(8) = w; cbx(10) = h; cb[13] = n;
    vcmd(0x90 | LOGOPR);
    return;
  }
  arrayof_(); n = have(',') ? evb() : 0;                /* the direction: 1 = from the right, 2 = from the bottom */
  need(0xD9);
  target((struct pic *)0xF820, n);
  #define q ((struct pic *)0xF820)
  q->w = W(pica); h = W(pica + 2); pica += 4;
  if ((((unsigned long)q->w * h * bits2() + 7) >> 3) + 4 > picn) fc();
  while (h--) pica += row(q, pica, 0);
  #undef q
}
