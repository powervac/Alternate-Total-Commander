#include "basic.h"
#include "core.h"
/* PLAY and SOUND */
#pragma codeseg CODE2
#pragma constseg CODE2
void psg(u8 r, u8 v) { ra = r; rde = v; bios(0x93); }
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
void s_sound_(void) { static u8 r; r = evb(); if (r > 13) fc(); need(','); psg(r, evb()); }
