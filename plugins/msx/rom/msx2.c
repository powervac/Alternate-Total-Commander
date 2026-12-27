#include "basic.h"
#include "core.h"
#include "gfx.h"
/* MSX2: the registers of the video processor, SET, the clock */
#pragma codeseg CODE2
#pragma constseg CODE2

/* ---- VDP(n), BASE(n) ---- */
void vdpset_(void) {
  int n; u8 v;
  need('('); n = evi(); need(')'); need(0xEF); v = evb();
  if (n >= 0 && n < 8) vreg(n, v);
  else if (slot0(0x2D) && ((n > 8 && n < 25) || (n > 32 && n < 48))) vreg(n - 1, v);
  else fc();
}
void vdpget_(void) {
  int n;
  need('('); n = evi(); need(')');
  if (n >= 0 && n < 8) seti(B(0xF3DF + n));
  else if (n == 8) seti(B(0xF3E7));
  else if (!slot0(0x2D)) fc();
  else if (n > 8 && n < 25) seti(B(0xFFE7 - 9 + n));
  else if (n < 0 && n > -10) seti(vstat(-n));
  else fc();
}
/* the tables of a mode: names, colours, patterns, sprite attributes, sprite patterns */
void base_(void) {
  static const u16 bs[] = { 0x1800, 0x2000, 0, 0x1E00, 0x3800, 0, 0, 0, 0x7600, 0x7800, 0, 0, 0, 0x7600, 0x7800, 0, 0, 0, 0xFA00, 0xF000, 0, 0, 0, 0xFA00, 0xF000 };
  u8 n;
  need('('); n = evb(); need(')'); if (n > (slot0(0x2D) ? 44 : 19)) fc();
  setu(n < 20 ? W(0xF3B3 + (n << 1)) : bs[n - 20]);
}
void baseset_(void) {                                  /* the next SCREEN uses it */
  u8 n; u16 v;
  need('('); n = evb(); need(')'); need(0xEF); v = evu(); if (n > 19 || v > 0x3FFF || v & (n == 11 || n == 12 ? 0x1FFF : n % 5 == 0 ? 0x3FF : n % 5 == 1 ? 0x3F : n % 5 == 3 ? 0x7F : 0x7FF)) fc();
  W(0xF3B3 + (n << 1)) = v;
}

/* ---- the clock (RP5C01), SET and GET ---- */
__sfr __at 0xB4 RA;
__sfr __at 0xB5 RD;
static u8 rtc(u8 r) { RA = r; return RD & 15; }
static void rtw(u8 r, u8 v) { RA = r; RD = v; }
static u8 word2(const char *s) {                       /* the letters of a word that has no token */
  u8 *p = tp; ch(); p = tp;
  for (; *s; s++, p++) if (*p != (u8)*s) return 0;
  tp = p; return 1;
}
/* time and date: the registers of the tens for the three places; the BIOS tells the order of a date (002Bh). A year is counted from 1980 */
static const u8 places[] = { 5, 3, 1, 12, 10, 8, 10, 8, 12, 8, 10, 12 };
static const u8 *order2(u8 date) { return places + (date ? 3 + ((slot0(0x2B) >> 4) & 7) % 3 * 3 : 0); }
static void settime(u8 date) {
  u8 i, x, y, r, m[3], *p; const u8 *o = order2(date);
  evs(); p = a.u.s.p; if (a.u.s.n != 8) syn();
  for (i = 0; i < 3; i++, p += 3) {
    x = p[0] - '0'; y = p[1] - '0'; r = o[i];
    if (x > 9 || y > 9) fc();
    x = x * 10 + y;
    if (x > (r == 5 ? 23 : r < 5 ? 59 : r == 10 ? 12 : r == 8 ? 31 : 99) || (!x && (r == 8 || r == 10))) fc();
    if (r == 12) x = x < 80 ? x + 20 : x - 80;
    m[i] = x;
  }
  rtw(13, 0); if (!date) rtw(15, 0);                   /* it stands still, the first block */
  for (i = 0; i < 3; i++) { rtw(o[i], m[i] / 10); rtw(o[i] - 1, m[i] % 10); if (o[i] == 12) r = m[i] & 3; }
  if (date) { rtw(13, 1); rtw(11, r); }
  rtw(13, 8);
}
/* the settings in the memory of the clock (its blocks 2 and 3), as an MSX2 keeps them there: when there are none yet, those of a new MSX2 */
static void cmos(void) {
  static const u8 fresh[] = { 10, 0, 0, 0, 5, 2, 15, 4, 4, 3, 1, 0 };
  u8 i;
  rtw(13, 10); if (rtc(0) == 10) return;
  for (i = 0; i < 12; i++) rtw(i, fresh[i]);
  rtw(13, 11); rtw(0, 0);
}
void set2_(void) {
  u8 c, d = 1;
  if (!slot0(0x2D)) fc();
  if (word2("PAGE")) {
    u8 v = ACPAGE;
    d = DPPAGE;
    if (!ch() || *tp == ':') error(24);
    if (SCRMOD < 5) fc();
    if (ch() != ',') d = evb();
    if (have(',')) v = evb();
    page(d, v); return;
  }
  if (word2("ADJUST")) {
    int x, y;
    need('('); x = evi(); need(','); y = evi(); need(')');
    if (x < -7 || x > 8 || y < -7 || y > 8) fc();
    vreg(18, (-x & 15) | (-y & 15) << 4); return;
  }
  if (have(0xCB)) { settime(0); goto alarm; }
  if (word2("DATE")) { settime(1); goto alarm; }
  if (have(0xC0)) {                                    /* BEEP tone, volume */
    u8 i;
    cmos(); rtw(13, 10); i = rtc(10); c = (i >> 2) + 1; d = (i & 3) + 1;
    if (!ch() || *tp == ':') error(24);
    if (*tp != ',') c = evb();
    if (have(',')) d = evb();
    if ((u8)(c - 1) > 3 || (u8)(d - 1) > 3) fc();
    rtw(13, 10); rtw(10, (c - 1) << 2 | (d - 1)); rtw(13, 8); return;
  }
  if (have(0xC5)) return;                              /* SCREEN: there is nothing that keeps it */
  if (word2("PROMPT")) {                               /* 6 letters, two half bytes for each */
    evs(); cmos(); rtw(13, 11); rtw(0, 2);
    for (d = 0; d < 6; d++) { c = d < a.u.s.n ? a.u.s.p[d] : 0; rtw(d * 2 + 1, c); rtw(d * 2 + 2, c >> 4); }
    rtw(13, 8); return;
  }
  if (word2("TITLE") || word2("PASSWORD")) { evs(); if (have(',')) { c = evb(); if ((u8)(c - 1) > 3) fc(); } return; }
  if (word2("VIDEO")) { while ((c = ch()) && c != ':') { if (have(',')) continue; evb(); } return; }
  syn();
alarm:
  if (have(',')) need('A');
}
/* GET DATE a$, GET TIME a$ -> 0 = another GET */
u8 get2_(void) {
  u8 r, i, k, t, *p; u8 b[8]; const u8 *o;
  if (!slot0(0x2D)) return 0;
  if (have(0xCB)) r = 0; else if (word2("DATE")) r = 1; else return 0;
  p = var(1); t = vt; if (t != STR) error(13);
  rtw(13, 8); o = order2(r);
  for (i = 0; i < 3; i++) {
    k = o[i]; t = rtc(k); if (k == 5 || k == 8) t &= 3; else if (k == 10) t &= 1;
    if (k == 12) t = (t + 8) % 10;
    b[i * 3] = '0' + t; b[i * 3 + 1] = '0' + rtc(k - 1);
    if (i < 2) b[i * 3 + 2] = r ? '/' : ':';
  }
  newstr(8); __builtin_memcpy(a.u.s.p, b, 8);
  store(p, STR);
  if (have(',')) need('A');
  return 1;
}

/* ---- colours ---- */
static const u8 pal[] = { 0x00, 0, 0x00, 0, 0x11, 6, 0x33, 7, 0x17, 1, 0x27, 3, 0x51, 1, 0x27, 6, 0x71, 1, 0x73, 3, 0x61, 6, 0x64, 6, 0x11, 4, 0x65, 2, 0x55, 5, 0x77, 7 };
/* where the picture of the palette lies in the video memory */
static u16 paltab(void) { static const u16 t[] = { 0x0400, 0x2020, 0x1B80, 0x2020, 0x1B80, 0x7680, 0x7680, 0xFA80, 0xFA80 }; return SCRMOD || LINLEN <= 40 ? t[SCRMOD] : 0x0F00; }
static void setpal(u8 n, u8 rb, u8 g) { vreg(16, n); __asm__("di"); VP = rb; VP = g; __asm__("ei"); vput(paltab() + (n << 1), rb); vput(paltab() + (n << 1) + 1, g); }
void newpal_(void) { u8 i; for (i = 0; i < 16; i++) setpal(i, pal[i << 1], pal[(i << 1) + 1]); }
/* COLOR=... and COLOR SPRITE...; 0 = it is the usual COLOR */
u8 color2_(void) {
  u8 n, r, g, b;
  if (!slot0(0x2D)) return 0;
  if (!ch() || *tp == ':' || *tp == 0xA1) { newpal_(); return 1; }
  if (have(0xEF)) {
    if (have(0x94)) { newpal_(); return 1; }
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
    {
      u16 ad = (SCRMOD == 4 ? 0x1C00 : SCRMOD < 7 ? 0x7400 : 0xF800) + ((u16)n << 4);
      if (r) { evs(); for (g = 0; g < a.u.s.n && g < 16; g++) vput(ad + g, a.u.s.p[g]); }
      else { r = evb(); for (g = 0; g < 16; g++) vput(ad + g, r); }
    }
    return 1;
  }
  return 0;
}
/* the time and the date of now for an entry; an MSX without a clock: 1 January 1984 */
static u8 clock(u8 r, u8 m) { return (rtc(r) & m) * 10 + rtc(r - 1); }
void stamp_(u8 *p) {
  u16 t = 0, k = 0x0821;
  if (slot0(0x2D)) {
    rtw(13, 8);
    t = (u16)clock(5, 3) << 11 | (u16)clock(3, 7) << 5 | clock(1, 7) >> 1;
    k = (u16)clock(12, 15) << 9 | (u16)clock(10, 1) << 5 | clock(8, 3);
  }
  W(p) = t; W(p + 2) = k;
}
