#include "basic.h"
#include "core.h"
/* PLAY and SOUND */
#pragma codeseg CODE2
#pragma constseg CODE2
/* the next letter; 1 = the border of a text that X has put in */
u8 mch(void) { static u8 c; while (mp < me) { c = *mp++; if (c >= 'a' && c <= 'z') c -= 32; if (c != ' ' && c != 1) return c; } return 0; }
/* the next command: one ; may stand behind the last one */
u8 mcmd(void) { u8 c = mch(); if (c == ';') { c = mch(); if (c == ';') fc(); } return c; }
u8 mblank(void) { while (mp < me && *mp == ' ') mp++; return mp < me ? *mp : 0; }
int mnum(int def) {
  u16 v = 0; u8 neg = 0, c;
  mgot = 0;
  while ((c = mblank()) == '-' || c == '+') { mp++; if (c == '-') neg = !neg; }
  if (c == '=') {                                      /* =name; */
    u8 *keep = tp;
    tp = mp + 1; if ((u8)((ch() & 0xDF) - 'A') > 25) fc();
    { u8 *p = var(1); load(p, vt); toint(); v = a.u.i; }
    mp = tp; tp = keep; mgot = 2;
    if (mblank() != ';') fc();
  } else for (;;) { c = mblank(); c -= '0'; if (c > 9) break; if (v > 6553 || (v == 6553 && c > 5)) fc(); v = v * 10 + c; mp++; mgot = 1; }
  if (!mgot) return def;
  return neg ? -v : v;
}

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
static int range(int def, int lo, int hi) { int v = mnum(def); if (v < lo || v > hi) error(5); return v; }
void s_play_(void) {
  static u8 v, on, todo, full; static struct M *q; u16 whole; u8 *x = strend + 256;
  static const u16 per[] = { 3421, 3229, 3048, 2877, 2715, 2563, 2419, 2283, 2155, 2034, 1920, 1812 };
  static const u8 semi[] = { 9, 11, 0, 2, 4, 5, 7 };
  static const u8 voices[] = { 1, 2, 4 };
  if (ch() == '#') syn();
  whole = slot0(0x2B) & 128 ? 12000 : 14400;           /* the BIOS knows how often the interrupt comes: 50 or 60 times in a second */
  for (v = 0; v < 3; v++) m[v].p = m[v].e = 0;
  on = 0;
  do { if (ch() != ',') { evs(); full = a.u.s.n && x + 1024 < cs; if (full) { __builtin_memcpy(x, a.u.s.p, a.u.s.n); a.u.s.p = x; x += a.u.s.n; } /* they need no room among the strings */
    x = macro(x); if (mblank() == ';') error(5); m[on].p = mp; m[on].e = me; if (!full) push(); } on++; } while (on < 3 && have(','));
  sst_n = 0;
  psg(7, 0xB8);
  for (todo = 7, full = on = 0; todo; ) {
    if (full == todo) {                                /* no room: start what is there, then wait */
      if (!on) { on = 1; if (!mon) mact = 7; mon = mon + 1; }
      if (B(0xFC9B) == 3) return;
      __asm__("ei"); __asm__("halt");
    }
    full = 0;
    for (v = 0; v < 3; v++) {
      static u8 c, n, l; static u16 d; static u8 bit; struct M old;
      bit = voices[v];                                 /* 1 << v makes SDCC 4.6 crash here */
      if (!(todo & bit)) continue;
      q = m + v; __builtin_memcpy(&old, q, sizeof old);
      mp = q->p; me = q->e; pkn = 0;
      while (!pkn) {
        c = mcmd();
        if (!c) { pkt[0] = 128; pkn = 1; break; }
        if (c == 'O') { q->oct = range(4, 1, 8); continue; }
        if (c == 'L') { q->len = range(4, 1, 64); continue; }
        if (c == 'T') { q->tempo = range(120, 32, 255); continue; }
        if (c == 'V') { q->vol = range(8, 0, 15); q->env = 0; continue; }
        if (c == 'S') { q->env = 16 + range(1, 0, 15); continue; }
        if (c == 'M') { if (!(q->per = mnum(255))) error(5); continue; }
        n = 255; l = q->len;
        if (c == 'N') { n = range(-1, 0, 96); n--; }
        else if (c == 'R') { l = range(l, 1, 64); if (!mgot && mblank() == '.') error(5); }
        else if (c >= 'A' && c <= 'G') {
          n = semi[c - 'A'] + (q->oct - 1) * 12;
          c = mblank();
          if (c == '#' || c == '+') { n++; mp++; } else if (c == '-') { n--; mp++; }
          c = mblank(); if ((u8)(c - '0') < 10) { c = range(4, 0, 64); if (c) l = c; }
        } else error(5);
        d = whole / q->tempo / l;                      /* a whole note in interrupts */
        { static u16 h; for (h = d; mblank() == '.'; mp++) { h >>= 1; d += h; } }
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
  if (!on) { if (!mon) mact = 7; mon = mon + 1; }
  __asm__("ei"); __asm__("halt");
}
void s_sound_(void) { static u8 r; r = evb(); if (r > 13) fc(); need(','); psg(r, evb()); }
