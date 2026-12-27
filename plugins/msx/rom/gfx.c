#include "basic.h"
#include "core.h"
/* Graphics, sprites and sound. Points are drawn straight into the video memory (C-BIOS has no routines for it). */
#pragma codeseg CODE2
#pragma constseg CODE2
#define SW 256
#define SH 192

void psg(u8 r, u8 v) { ra = r; rde = v; bios(0x93); }

/* video.s: the points of mask m in the byte that holds x get the colour c; n whole bytes; bytes that look like pp, pk */
void cell(u16 yx, u16 mc); void fill8(u16 ad, u16 cn); u8 same8(u16 ad, int step, u8 max);
static const u8 bits[] = { 128, 64, 32, 16, 8, 4, 2, 1 };
void pset(int x, int y, u8 c) {
  if ((u16)x >= SW || (u16)y >= SH) return;
  if (SCRMOD == 2) { cell((u16)y << 8 | (u8)x, (u16)bits[x & 7] << 8 | c); return; }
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
  while (x0 <= x1) {
    if (SCRMOD == 2) {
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
static u8 colour(u8 c) { if (have(',') && ch() != ',') c = evb() & 15; else if (ch() == ',') return c; return c; }
void s_pset_(u8 c) { gmode(); xy_(); c = colour(c); pset(gx, gy, c); }
void s_line_(void) {
  static int x, y; static u8 c;
  gmode();
  if (ch() != 0xF2) xy_();
  x = gx; y = gy; need(0xF2); xy_();
  c = colour(FORCLR);
  if (have(',')) {
    need('B');
    if (*tp == 'F') {
      static int i, e, x1;
      tp++; i = y < gy ? y : gy; e = y < gy ? gy : y; x1 = gx;
      if (i < 0) i = 0;
      for (; i <= e && i < SH; i++) hline(x, x1, i, c);
    } else { line(x, y, gx, y, c); line(gx, y, gx, gy, c); line(gx, gy, x, gy, c); line(x, gy, x, y, c); }
  } else line(x, y, gx, gy, c);
}
static const u8 K256[] = { 0x43, 0x25, 0x60, 0, 0, 0, 0, 0 }, KTURN[] = { 0x43, 0x16, 0x29, 0x74, 0x66, 0x17, 0x26, 0x10 }, K1[] = { 0x41, 0x10, 0, 0, 0, 0, 0, 0 };
static const u16 sines[] = { 0, 6, 13, 19, 25, 31, 38, 44, 50, 56, 62, 68, 74, 80, 86, 92, 98, 104, 109, 115, 121, 126, 132, 137, 142, 147, 152, 157, 162, 167, 172, 177, 181, 185, 190, 194, 198, 202, 206, 209, 213, 216, 220, 223, 226, 229, 231, 234, 237, 239, 241, 243, 245, 247, 248, 250, 251, 252, 253, 254, 255, 255, 256, 256, 256 };
/* 256 * sine; 1024 = a whole turn */
static int sine(u16 t) {
  static u8 i, f; static int v;
  i = t; if (t & 256) i = -i;
  if ((t & 256) && !i) v = 256; else { f = i & 3; i >>= 2; v = sines[i]; if (f) v += ((int)(sines[i + 1] - v) * f + 2) >> 2; }
  return t & 512 ? -v : v;
}
static int part(int r, int s) { return (int)(((long)r * s + 128) >> 8); }
/* A circle, an ellipse or an arc in whole numbers; kx, ky = 256 times the width and the height.
   The turn has 8 parts of 8192 places each: a point is drawn when its place is between sk and ek; full = all of them */
static u16 sk, ek; static u8 full, rc;
static void dot(int x, int y, u16 k) {
  if (!full) { if (sk <= ek ? k < sk || k > ek : k < sk && k > ek) return; }
  pset(gx + x, gy + y, rc);
}
static int scale(int v, u16 k) { return k == 256 ? v : v < 256 ? (int)(((u16)v * k + 128) >> 8) : part(v, k); }
static void ring(int r, u16 kx, u16 ky) {
  int x = r, y = 0, d = 1 - r;
  while (x >= y) {
    static int xx, yy, xy, yx;
    xx = scale(x, kx); yy = scale(y, ky); xy = scale(y, kx); yx = scale(x, ky);
    dot(xx, -yy, y); dot(xy, -yx, 0x3FFF - y); dot(-xy, -yx, 0x4000 + y); dot(-xx, -yy, 0x7FFF - y);
    dot(-xx, yy, 0x8000 + y); dot(-xy, yx, 0xBFFF - y); dot(xy, yx, 0xC000 + y); dot(xx, yy, 0xFFFF - y);
    y++;
    if (d < 0) d += (y << 1) + 1; else { x--; d += ((y - x) << 1) + 1; }
  }
}
/* the place of an angle on a circle with the radius r */
static u16 place(int r, u16 t) {
  static u16 k; static u8 f;
  k = (t & 0x380) << 6; f = t & 127;
  return t & 128 ? k + 0x1FFF - part(r, sine(128 - f)) : k + part(r, sine(f));
}
static u8 rad;
static int angle(void) { ex(); toflt(); rad = DAC[0] & 0x80; DAC[0] &= 0x7F; argset(KTURN); dmul(); a.t = DBL; toint(); return a.u.i; }
void s_circle_(void) {
  static int r, s, e, rx, ry; static u8 rs, re; static u16 q; u8 tall = 0;
  gmode(); xy_(); need(','); r = evi(); if (r < 0) r = -r; rc = colour(FORCLR);
  s = 0; e = 1024; q = 256; rs = re = 0;
  if (have(',')) {
    if (ch() != ',') { s = angle(); rs = rad; }
    if (have(',')) {
      if (ch() && *tp != ',') { e = angle(); re = rad; }
      if (have(',')) {
        ex(); toflt(); if (DAC[0] & 0x80) error(5);
        argset(K1);
        if (dcmp() > 0) { static u8 k[8]; tall = 1; dacget(k); dacset(K256); argset(k); ddiv(); } else { argset(K256); dmul(); }
        a.t = DBL; toint(); q = a.u.i;
      }
    }
  }
  if (e < s) e += 1024;
  full = e - s >= 1024; sk = place(r, s); ek = place(r, e);
  rx = ry = 256; if (tall) rx = q; else ry = q;
  if (r < 8192) ring(r, rx, ry);
  if (rs) line(gx, gy, gx + part(part(r, rx), sine(s + 256)), gy - part(part(r, ry), sine(s)), rc);
  if (re) line(gx, gy, gx + part(part(r, rx), sine(e + 256)), gy - part(part(r, ry), sine(e)), rc);
}
/* fills a region: the lines still to look at lie in the free memory */
static u8 pc, pb, whole;
static u16 pad; u8 pp, pk;
/* is the point a border? whole = the answer is the same for all 8 points of its byte */
static u8 edge(u8 x, u8 y) {
  static u8 v, f, b;
  if (SCRMOD != 2) { whole = 0; v = point_(x, y); return v == pb || v == pc; }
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
  gmode(); xy_(); pc = colour(FORCLR); pb = have(',') ? evb() & 15 : pc;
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

/* ---- the little languages of DRAW and PLAY ---- */
static u8 *mp, *me;
static u8 mch(void) { static u8 c; while (mp < me) { c = *mp++; if (c >= 'a' && c <= 'z') c -= 32; if (c != ' ' && c != ';') return c; } return 0; }
static int mnum(int def) {
  static int v; static u8 any, neg;
  v = 0; any = neg = 0;
  while (mp < me && *mp == ' ') mp++;
  if (mp < me && (*mp == '-' || *mp == '+')) neg = *mp++ == '-';
  if (mp < me && *mp == '=') {                         /* =name; */
    static u8 *keep;
    keep = tp; tp = mp + 1; { static u8 *p; p = var(1); load(p, vt); toint(); v = a.u.i; }
    mp = tp; tp = keep; any = 1;
  } else while (mp < me && *mp >= '0' && *mp <= '9') { v = v * 10 + *mp++ - '0'; any = 1; }
  if (!any) return def;
  return neg ? -v : v;
}
void s_draw_(void) {
  static u8 c, col, sc, ang, blank, stay; static int n, dx, dy, x, y;
  static const signed char dirs[] = { 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1 };
  static const char names[] = "UERFDGLH";
  gmode(); evs(); mp = a.u.s.p; me = mp + a.u.s.n;
  col = FORCLR; sc = 4; ang = 0; blank = stay = 0;
  while ((c = mch())) {
    if (c == 'B') { blank = 1; continue; }
    if (c == 'N') { stay = 1; continue; }
    if (c == 'C') { col = mnum(15) & 15; continue; }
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
/* music: the notes go into the queues of music.c, the program waits only when they are full. The settings stay from one PLAY to the next */
struct M { u8 *p, *e; u8 len, tempo, oct, vol, env; u16 per; };
static struct M m[3];
void plinit_(void) {
  static u8 i;
  mreset();
  for (i = 0; i < 3; i++) { m[i].len = 4; m[i].tempo = 120; m[i].oct = 4; m[i].vol = 8; m[i].env = 0; m[i].per = 0; }
  psg(7, 0xB8);
}
static int range(int def, int lo, int hi) { static int v; v = mnum(def); if (v < lo || v > hi) error(5); return v; }
void s_play_(void) {
  static u8 v, on, todo, full; static struct M *q; u16 whole;
  static const u16 per[] = { 3421, 3229, 3048, 2877, 2715, 2563, 2419, 2283, 2155, 2034, 1920, 1812 };
  static const u8 semi[] = { 9, 11, 0, 2, 4, 5, 7 };
  static const u8 voices[] = { 1, 2, 4 };
  if (ch() == '#') error(5);
  whole = slot0(0x2B) & 128 ? 12000 : 14400;           /* the BIOS knows how often the interrupt comes: 50 or 60 times in a second */
  for (v = 0; v < 3; v++) m[v].p = m[v].e = 0;
  on = 0;
  do { if (ch() != ',') { evs(); m[on].p = a.u.s.p; m[on].e = a.u.s.p + a.u.s.n; push(); } on++; } while (on < 3 && have(','));
  sst_n = 0;
  psg(7, 0xB8);
  for (todo = 7, full = on = 0; todo; ) {
    if (full == todo) {                                /* no room: start what is there, then wait */
      if (!on) { on = 1; mon = mon + 1; }
      if (B(0xFC9B)) return;
      __asm__("ei"); __asm__("halt");
    }
    full = 0;
    for (v = 0; v < 3; v++) {
      static u8 c, n, l; static u16 d; static u8 bit; static struct M old;
      bit = voices[v];                                 /* 1 << v makes SDCC 4.6 crash here */
      if (!(todo & bit)) continue;
      q = m + v; __builtin_memcpy(&old, q, sizeof old);
      mp = q->p; me = q->e; pkn = 0;
      while (!pkn) {
        c = mch();
        if (!c) { pkt[0] = 128; pkn = 1; break; }
        if (c == 'O') { q->oct = range(4, 1, 8); continue; }
        if (c == 'L') { q->len = range(4, 1, 64); continue; }
        if (c == 'T') { q->tempo = range(120, 32, 255); continue; }
        if (c == 'V') { q->vol = range(8, 0, 15); q->env = 0; continue; }
        if (c == 'S') { q->env = 16 + range(1, 0, 15); continue; }
        if (c == 'M') { q->per = mnum(255); continue; }
        if (c == '>') { if (q->oct < 8) q->oct++; continue; }
        if (c == '<') { if (q->oct > 1) q->oct--; continue; }
        n = 255; l = q->len;
        if (c == 'N') { n = range(0, 0, 96); n--; }
        else if (c == 'R') l = range(q->len, 1, 64);
        else if (c >= 'A' && c <= 'G') {
          n = semi[c - 'A'] + (q->oct - 1) * 12;
          if (mp < me && (*mp == '#' || *mp == '+')) { n++; mp++; } else if (mp < me && *mp == '-') { n--; mp++; }
          if (mp < me && ((*mp >= '0' && *mp <= '9') || *mp == '=')) l = range(4, 1, 64);
        } else error(5);
        d = whole / q->tempo / l;                      /* a whole note in interrupts */
        { static u16 h; for (h = d; mp < me && *mp == '.'; mp++) { h >>= 1; d += h; } }
        if (!d) d = 1;
        W(pkt + 1) = d;
        if (n != 255) {
          static u16 f; static u8 *o;
          f = per[n % 12] >> (n / 12);
          pkt[0] = 3; W(pkt + 3) = f; o = pkt + 5;
          if (q->env) { if (q->per) { pkt[0] = 15; W(o) = q->per; o += 2; } else pkt[0] = 11; *o++ = q->env & 15; *o++ = 16; } else *o++ = q->vol;
          pkn = o - pkt;
        } else { pkt[0] = 2; pkt[3] = 0; pkn = 4; }
      }
      if (mput(v)) { m[v].p = mp; if (pkt[0] == 128) todo ^= bit; }
      else { __builtin_memcpy(q, &old, sizeof old); full |= bit; }
    }
  }
  if (!on) mon = mon + 1;
  __asm__("ei"); __asm__("halt");
}
void s_sound_(void) { static u8 r; r = evb(); need(','); psg(r, evb()); }
void s_vpoke_(void) { static u16 ad; ad = evu(); need(','); vput(ad, evb()); }

void s_screen_(void) {
  if (ch() != ',') { u8 m = evb(); if (m > 3) error(5); ra = m; bios(0x5F); gx = gy = 0; }
  if (have(',')) {
    if (ch() != ',') { u8 s = evb(); if (s > 3) error(5); rbc = 0x0100 | (((B(0xF3E0) & 0xFC) | s)); rbc = (rbc << 8) | 1; bios(0x47); }
    while (have(',')) if (ch() != ',') evb();
  }
}
void s_color_(void) {
  static u8 c;
  c = ch();
  if (c == '=') error(5);
  if (c != ',') FORCLR = evb() & 15;
  if (have(',')) { if (ch() != ',') BAKCLR = evb() & 15; if (have(',')) B(0xF3EB) = evb() & 15; }
  ra = SCRMOD; bios(0x62);
}
void s_put_(void) {
  static u8 n, c; static u16 ad; static u8 big;
  need(0xC7); n = evb(); if (n > 31) error(5);
  ad = 0x1B00 + (n << 2); need(',');
  if (ch() != ',') { xy_(); }
  { static int x; static u8 e; x = gx; e = 0; if (x < 0) { x += 32; e = 0x80; } vput(ad, gy); vput(ad + 1, x); vput(ad + 3, (vget(ad + 3) & 15) | e); }
  if (have(',')) {
    if (ch() != ',') { c = evb() & 15; vput(ad + 3, (vget(ad + 3) & 0x80) | c); }
    if (have(',')) { big = B(0xF3E0) & 2; c = evb(); vput(ad + 2, big ? c << 2 : c); return; }
  }
  vput(ad + 2, B(0xF3E0) & 2 ? n << 2 : n);           /* no picture given: the one with the number of the sprite */
}
/* SPRITE$(n) as a value */
void getsprite_(void) {
  static u16 ad; static u8 i, n;
  need('$'); need('('); n = evb(); need(')');
  if (B(0xF3E0) & 2) { ad = 0x3800 + ((u16)(n & 63) << 5); n = 32; } else { ad = 0x3800 + ((u16)n << 3); n = 8; }
  newstr(n);
  for (i = 0; i < n; i++) a.u.s.p[i] = vget(ad + i);
}
void s_sprite_(void) {
  static u16 ad; static u8 i, n;
  need('('); n = evb(); need(')'); need(0xEF); evs();
  if (B(0xF3E0) & 2) { ad = 0x3800 + ((u16)(n & 63) << 5); n = 32; } else { ad = 0x3800 + ((u16)n << 3); n = 8; }
  for (i = 0; i < n; i++) vput(ad + i, i < a.u.s.n ? a.u.s.p[i] : 0);
}
/* PRINT #1 on the graphics screen */
void grpout_(u8 c) {
  static u16 f; static u8 i, b, x;
  if (SCRMOD < 2) { ra = c; bios(0xA2); return; }
  if (c == 13) { gx = 0; gy += 8; return; }
  if (c < 32) return;
  if (gx > 248) { gx = 0; gy += 8; }
  f = (slot0(4) | (slot0(5) << 8)) + ((u16)c << 3);
  x = gx;
  for (i = 0; i < 8; i++) {
    b = slot0(f + i);
    if (b && gy + i < SH && gy + i >= 0) {
      if (SCRMOD == 2) { if (b >> (x & 7)) cell((u16)(gy + i) << 8 | (u8)x, (u16)(b >> (x & 7)) << 8 | FORCLR); if ((u8)(b << (8 - (x & 7))) && (x & 7) && x < 248) cell((u16)(gy + i) << 8 | (u8)(x + 8), (u16)(u8)(b << (8 - (x & 7))) << 8 | FORCLR); }
      else { static u8 k; for (k = 0; k < 8; k++) if (b & (0x80 >> k)) pset(x + k, gy + i, FORCLR); }
    }
  }
  gx += 8;
}
