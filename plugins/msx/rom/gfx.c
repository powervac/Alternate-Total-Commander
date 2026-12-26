#include "basic.h"
#include "core.h"
#include <math.h>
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
void xy(void) {
  int x; u8 step = have(0xDC);
  need('('); x = evi(); need(','); evi(); need(')');
  if (step) { gx += x; gy += a.u.i; } else { gx = x; gy = a.u.i; }
}
static u8 colour(u8 c) { if (have(',') && ch() != ',') c = evb() & 15; else if (ch() == ',') return c; return c; }
void s_pset_(u8 c) { gmode(); xy(); c = colour(c); pset(gx, gy, c); }
void s_line_(void) {
  static int x, y; static u8 c;
  gmode();
  if (ch() != 0xF2) xy();
  x = gx; y = gy; need(0xF2); xy();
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
/* a whole circle or ellipse in whole numbers; kx, ky = 256 times the width and the height */
static void ring(int r, u16 kx, u16 ky, u8 c) {
  int x = r, y = 0, d = 1 - r;
  while (x >= y) {
    int xx = kx == 256 ? x : (int)(((u16)x * kx + 128) >> 8), yy = ky == 256 ? y : (int)(((u16)y * ky + 128) >> 8);
    int xy = kx == 256 ? y : (int)(((u16)y * kx + 128) >> 8), yx = ky == 256 ? x : (int)(((u16)x * ky + 128) >> 8);
    pset(gx + xx, gy + yy, c); pset(gx - xx, gy + yy, c); pset(gx + xx, gy - yy, c); pset(gx - xx, gy - yy, c);
    pset(gx + xy, gy + yx, c); pset(gx - xy, gy + yx, c); pset(gx + xy, gy - yx, c); pset(gx - xy, gy - yx, c);
    y++;
    if (d < 0) d += (y << 1) + 1; else { x--; d += ((y - x) << 1) + 1; }
  }
}
void s_circle_(void) {
  static int r, x, y, ox, oy; static u8 c, n, i; static float s, e, rx, ry, k, t; static u8 rs, re; u8 arc = 0; float co, si;
  gmode(); xy(); need(','); r = evi(); c = colour(FORCLR);
  s = 0; e = 6.283185f; k = 1.0f; rs = re = 0;
  if (have(',')) {
    if (ch() != ',') { arc = 1; s = evf(); if (s < 0) { s = -s; rs = 1; } }
    if (have(',')) { if (ch() != ',') { arc = 1; e = evf(); if (e < 0) { e = -e; re = 1; } } if (have(',')) k = evf(); }
  }
  if (e < s) e += 6.283185f;
  if (!arc && r >= 0 && r < 256) { u16 q = (u16)((k > 1.0f ? 1.0f / k : k) * 256.0f + 0.5f); if (k > 1.0f) ring(r, q, 256, c); else ring(r, 256, q, c); return; }
  rx = ry = r; if (k > 1.0f) rx = ry / k; else ry = rx * k;
  n = r > 100 ? 72 : 12 + (r >> 1);
  t = (e - s) / n;
  co = cosf(s); si = sinf(s); s = cosf(t); t = sinf(t);   /* the next point comes by turning */
  for (i = 0; i <= n; i++) {
    x = gx + (int)floorf(rx * co + 0.5f); y = gy - (int)floorf(ry * si + 0.5f);
    if (!i) { if (rs) line(gx, gy, x, y, c); } else line(ox, oy, x, y, c);
    ox = x; oy = y; k = co; co = co * s - si * t; si = si * s + k * t;
  }
  if (re) line(gx, gy, x, y, c);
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
  gmode(); xy(); pc = colour(FORCLR); pb = have(',') ? evb() & 15 : pc;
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
/* music: the program waits until it has ended */
struct M { u8 *p, *e; u8 len, tempo, oct, vol, env; u16 left; };
void s_play_(void) {
  static struct M m[3]; static u8 v, on, busy; static u16 frac[3]; static u16 t0; static struct M *q;
  static const u16 per[] = { 3421, 3229, 3048, 2877, 2715, 2563, 2419, 2283, 2155, 2034, 1920, 1812 };
  static const u8 semi[] = { 9, 11, 0, 2, 4, 5, 7 };
  if (ch() == '#') error(5);
  on = 0;
  do {
    q = m + on;
    if (ch() == ',') { q->p = q->e = 0; } else { evs(); q->p = a.u.s.p; q->e = a.u.s.p + a.u.s.n; }
    q->len = 4; q->tempo = 120; q->oct = 4; q->vol = 8; q->left = 0; q->env = 0; frac[on] = 0;
    on++;
  } while (on < 3 && have(','));
  psg(7, 0xB8);
  t0 = JIFFY;
  for (;;) {
    busy = 0;
    for (v = 0; v < on; v++) {
      q = m + v;
      if (q->left) { q->left--; busy = 1; continue; }
      mp = q->p; me = q->e;
      for (;;) {
        static u8 c, n; static u16 d; static u8 l;
        c = mch();
        if (!c) { psg(8 + v, 0); break; }
        if (c == 'O') { q->oct = mnum(4); continue; }
        if (c == 'L') { q->len = mnum(4); continue; }
        if (c == 'T') { q->tempo = mnum(120); continue; }
        if (c == 'V') { q->vol = mnum(8) & 15; q->env = 0; continue; }
        if (c == 'S') { psg(13, mnum(1)); q->env = 16; continue; }
        if (c == 'M') { static u16 e; e = mnum(255); psg(11, e); psg(12, e >> 8); continue; }
        if (c == '>') { q->oct++; continue; }
        if (c == '<') { q->oct--; continue; }
        n = 255;
        if (c == 'N') { n = mnum(0); if (n) n--; else n = 255; l = q->len; }
        else if (c == 'R') l = mnum(q->len);
        else if (c >= 'A' && c <= 'G') {
          n = semi[c - 'A'] + (q->oct - 1) * 12;
          if (mp < me && (*mp == '#' || *mp == '+')) { n++; mp++; } else if (mp < me && *mp == '-') { n--; mp++; }
          l = mnum(q->len);
        } else error(5);
        if (!l) l = 4;
        d = 12000 / q->tempo; d = d + d / 5;           /* a whole note in 1/60 s: 14400 / tempo */
        d /= l;
        while (mp < me && *mp == '.') { d += d >> 1; mp++; }
        if (n != 255) { static u16 f; f = per[n % 12] >> (n / 12); psg(v << 1, f); psg((v << 1) + 1, f >> 8); psg(8 + v, q->env ? 16 : q->vol); } else psg(8 + v, 0);
        q->left = d ? d - 1 : 0; busy = 1;
        break;
      }
      q->p = mp;
    }
    if (!busy) return;
    while (JIFFY == t0);
    t0++;
    if (B(0xFC9B)) return;
  }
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
  if (ch() != ',') { xy(); }
  { static int x; static u8 e; x = gx; e = 0; if (x < 0) { x += 32; e = 0x80; } vput(ad, gy - 1); vput(ad + 1, x); vput(ad + 3, (vget(ad + 3) & 15) | e); }
  if (have(',')) {
    if (ch() != ',') { c = evb() & 15; vput(ad + 3, (vget(ad + 3) & 0x80) | c); }
    if (have(',')) { big = B(0xF3E0) & 2; c = evb(); vput(ad + 2, big ? c << 2 : c); }
  }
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
