#include "basic.h"
#include "core.h"
/* A line of text into the short form (tokens) and back: the same rules as in ../basic.js. */
#pragma codeseg CODE8
#pragma constseg CODE8
#include "words.h"
#include "wordidx.h"                     /* made by build.js: where every word starts; for every letter a chain of its words */
#define to tokto
static void put(u8 c) { if (to >= climit) error(25); *to++ = c; }
static void put2(u16 u) { put(u); put(u >> 8); }
static u8 up(u8 c) { return c >= 'a' && c <= 'z' ? c - 32 : c; }
static u8 digit(u8 c) { return (u8)(c - '0') <= 9; }

/* a constant; spaces inside of it do not count. E and D need no digits behind them, but 5ELSE and 5EQV stay apart. Behind an exponent % ! # are left alone */
static u8 *number(u8 *p) {
  static u8 *e, *x; static u8 dot, ex, dbl, n, c, i;
  dot = ex = dbl = n = 0;
  for (e = x = p; ; x++) {
    c = *x;
    if (c == ' ') continue;
    if (c == '.' && !dot) dot = 1; else if (!digit(c)) break; else if (n || c != '0') n++;
    e = x + 1;
  }
  c = up(c); i = up(x[1]);
  if (c == 'D' || (c == 'E' && i != 'L' && i != 'Q')) {
    ex = 1; dbl = c == 'D'; e = ++x;
    while (*x == ' ') x++;
    if (*x == '+' || *x == '-') e = ++x;
    for (; digit(*x) || *x == ' '; x++) if (*x != ' ') e = x + 1;
    c = 0;
  }
  val(p, e);
  if (c == '%' || c == '!' || c == '#') e = x + 1; else c = 0;
  if (c == '%') toint();
  if (a.t == INT && (c == '%' || (!dot && !ex && !c))) {
    if (a.u.i < 10) put(0x11 + a.u.i); else if (a.u.i < 256) { put(0x0F); put(a.u.i); } else { put(0x1C); put2(a.u.i); }
    return e;
  }
  toflt(); if (!DAC[0]) __builtin_memset(DAC, 0, 8);
  if (c != '!' && (c == '#' || dbl || n > 6)) { put(0x1F); n = 8; } else { put(0x1D); dsng(); n = 4; }
  for (i = 0; i < n; i++) put(DAC[i]);
  return e;
}
/* the text at p up to its 0 -> tokens at t, with a 0; returns what follows */
u8 *crunch_(u8 *p, u8 *t) {
  static u8 c, i, l, len, best, lines, name, q; static const u8 *w;
  to = t; lines = name = 0;
  while ((c = *p)) {
    if (c == '"') { do put(*p++); while (*p && *p != '"'); if (*p) put(*p++); name = lines = 0; continue; }
    if (c == ' ' || (c < 32 && c != 1)) { put(' '); p++; continue; } /* a TAB in a file with text: raw it would be a token */
    if (c == 1 || c > 127) { p++; if (c == 1 && *p) p++; continue; } /* graphic signs and foreign letters get lost outside of texts, as in the original */
    if (c == '\'') { put(':'); put(0x8F); put(0xE6); p++; goto rest; }
    if (c == '?') { put(0x91); p++; name = lines = 0; continue; }
    if (c == '_') { put(c); p++; goto call; }
    if ((digit(c) || c == '.') && name) { put(c); p++; continue; }
    if (digit(c) && lines) {
      static u16 u; u8 *x;
      for (u = 0, x = p; ; x++) { if (*x == ' ') continue; if (!digit(*x) || u > 6552) break; u = u * 10 + (*x - '0'); p = x + 1; }
      put(0x0E); put2(u);
      continue;
    }
    if (digit(c) || (c == '.' && !lines)) { p = number(p); continue; }
    if (c == '&') {
      i = up(p[1]);
      if (i == 'H' || i == 'O') {
        static u16 u; static u8 sh;
        sh = i == 'H' ? 4 : 3;
        for (u = 0, p += 2; ; p++) { c = up(*p) - '0'; if (c > 9) { if (c < 17) break; c -= 7; } if (c >> sh) break; if (u >> (16 - sh)) error(6); u = u << sh | c; }
        put(sh == 4 ? 0x0C : 0x0B); put2(u); name = 0;
        continue;
      }
    }
    len = 0; c = up(c);
    if (c == 'G' && up(p[1]) == 'O' && p[2] == ' ') {    /* GO TO */
      u8 *x;
      for (x = p + 2; *x == ' '; x++);
      if (up(*x) == 'T' && up(x[1]) == 'O') { put(0x89); p = x + 2; name = 0; lines = 1; continue; }
    }
    for (i = wfirst[c >= 'A' && c <= 'Z' ? c - 'A' : 26]; i != 255; i = wnext[i]) { /* the longest word that fits */
      w = words + wat[i];
      for (l = 0; (*w & 0x7F) == up(p[l]); ) { l++; if (*w & 0x80) { if (l > len) { len = l; best = i; } break; } w++; }
    }
    if (len) {
      p += len; name = 0;
      if (best == 0xA1 - 0x81) put(':');
      if (best > 0xFC - 0x81) { put(0xFF); put(best - (0xFC - 0x81 + 1) + 0x81); lines = 0; continue; }
      best += 0x81;
      put(best);
      if (best >= 0xEE && (best < 0xF6 || best == 0xFC)) continue; /* signs change nothing: LIST 10-20, ERL=10 */
      lines = best == 0x89 || best == 0x8D || best == 0xDA || best == 0xA1 || best == 0x8C || best == 0xA7 || best == 0x8A || best == 0x8E || best == 0x93 || best == 0x9E || best == 0xE1 || (best >= 0xA8 && best <= 0xAA);
      if (best == 0x8F) goto rest;
      if (best == 0xCA) goto call;
      if (best == 0x84) for (q = 0; *p && (q || *p != ':'); p++) { if (*p == '"') q = !q; put(*p); }
      continue;
    }
    name = c >= 'A' && c <= 'Z';
    if (name || c == ':') lines = 0;
    put(c); p++;
    continue;
call:                                                  /* what follows CALL is no text of the program, up to ( or the end of the statement: _TURBO ON */
    lines = name = 0;
    while ((c = up(*p)) && c != '(' && c != ':') { p++; if (c < 0x21 || c > 0x2F) put(c); } /* the signs from ! to / get lost there */
  }
  put(0);
  return to;
rest:
  while (*p) put(*p++);
  put(0);
  return to;
}

static void word(u8 n) {
  static const u8 *w;
  w = words + wat[n];
  do out(*w & 0x7F); while (!(*w++ & 0x80));
}
/* a constant with a point: written so that it becomes the same again */
static void real(void) {
  static u8 i, n, dot, ex;
  numstr();
  n = dot = ex = 0;
  for (i = 1; nb[i] && !ex; i++) { if (nb[i] == '.') dot = 1; else if (nb[i] == 'E') { ex = 1; if (a.t == DBL) nb[i] = 'D'; } else if (n || nb[i] != '0') n++; }
  outs(nb + 1);
  if (ex) return;
  if (a.t == DBL) { if (n < 7) out('#'); } else if (n > 6 || (!dot && (n < 5 || (n == 5 && (DAC[1] < 0x32 || (DAC[1] == 0x32 && (DAC[2] < 0x76 || (DAC[2] == 0x76 && DAC[3] < 0x80)))))))) out('!');
}
static void hexout(u16 u, u8 sh) {
  static u8 n, d;
  n = 0;
  do { d = u & (sh == 4 ? 15 : 7); nb[n++] = d + (d > 9 ? 55 : '0'); u >>= sh; } while (u);
  while (n) out(nb[--n]);
}
/* one line of the program as text */
void listline_(u8 *p) {
  static u8 c, q, i;
  setu(W(p + 2)); numstr(); outs(nb + 1); out(' ');
  p += 4;
  while ((c = *p++)) {
    if (c == ':') { if (*p == 0xA1) continue; if (*p == 0x8F && p[1] == 0xE6) { out('\''); p += 2; goto rest; } }
    if (c == '"') { out(c); while (*p && *p != '"') out(*p++); if (*p) out(*p++); continue; }
    switch (c) {
      case 0x0B: case 0x0C: out('&'); out(c == 0x0C ? 'H' : 'O'); hexout(W(p), c == 0x0C ? 4 : 3); p += 2; continue;
      case 0x0D: setu(W(W(p) + 3)); goto two;
      case 0x0E: case 0x1C: setu(W(p));
two:    numstr(); outs(nb + 1); p += 2; continue;
      case 0x0F: seti(*p++); numstr(); outs(nb + 1); continue;
      case 0x1D: case 0x1F:
        for (i = 0; i < 8; i++) DAC[i] = 0;
        a.t = c == 0x1D ? SNG : DBL;
        for (i = 0; i < a.t; i++) DAC[i] = *p++;
        real(); continue;
    }
    if (c >= 0x11 && c <= 0x1A) { out('0' + c - 0x11); continue; }
    if (c < 0x80) { out(c); continue; }
    if (c == 0xFF) { word(*p++ - 0x81 + 0xFC - 0x81 + 1); continue; }
    word(c - 0x81);
    if (c == 0x8F) goto rest;
    if (c == 0x84) for (q = 0; *p && (q || *p != ':'); p++) { if (*p == '"') q = !q; out(*p); }
  }
  return;
rest:
  while (*p) out(*p++);
}
