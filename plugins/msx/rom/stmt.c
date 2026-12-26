#include "basic.h"
#include "core.h"
#include <math.h>
/* The statements. */
#pragma codeseg CODE1
#pragma constseg CODE1
static u8 *evl[7]; static u16 ivl, inext;
void restart(void); void run(void);
static const char msgs[] = "\1NEXT without FOR\2Syntax error\3RETURN without GOSUB\4Out of DATA\5Illegal function call\6Overflow\7Out of memory\x8Undefined line number\x9Subscript out of range\xbDivision by zero\xdType mismatch\xeOut of string space\x13Device I/O error\x14Verify error\x35File not found\x37Input past end\x3c" "Direct statement in file\x3d" "Bad file type\x45" "Disk I/O error\0";

/* ---- lines ---- */
static u8 *line(u16 n) {
  static u8 *p;
  for (p = (u8 *)0x8001; W(p); p = (u8 *)W(p)) if (W(p + 2) == n) return p;
  return 0;
}
static u8 *target(void) {
  static u8 c; static u8 *p;
  c = ch();
  if (c == 0x0D) { p = *(u8 **)(tp + 1); tp += 3; return p; }
  if (c != 0x0E) syn();
  p = line(W(tp + 1));
  if (!p) { tp += 3; return 0; }
  *tp = 0x0D; W(tp + 1) = (u16)p; tp += 3;             /* the next time without a search */
  return p;
}
static u8 jump;                          /* tp is at the start of a statement */
static void go(u8 *p) { if (!p) error(8); ln = p; tp = p + 4; jump = 1; }
static u8 skiptok(void) {
  u8 c = *tp++;
  switch (c) {
    case '"': while (*tp && *tp != '"') tp++; if (*tp) tp++; break;
    case 0x0B: case 0x0C: case 0x0D: case 0x0E: case 0x1C: tp += 2; break;
    case 0x0F: case 0xFF: tp++; break;
    case 0x1D: tp += 4; break;
    case 0x1F: tp += 8; break;
    case 0x8F: while (*tp) tp++; break;
    case 0x84: while (*tp && *tp != ':') { if (*tp == '"') { tp++; while (*tp && *tp != '"') tp++; if (!*tp) break; } tp++; } break;
  }
  return c;
}
static void skipline(void) { while (*tp) skiptok(); }

/* ---- the stack of FOR and GOSUB ---- */
static void clearvars(void) {
  static u8 i;
  arytab = strend = vartab;
  strp = strtop; sst_n = 0;
  cs = (u8 *)(basesp - CSTACK);
  errtp = 0; inerr = 0; dp = (u8 *)0x8000; ev_on = ev_str = 0; ivl = 0;
  for (i = 0; i < 26; i++) deft[i] = FLT;
}
static void layout(void) {
  strtop = himem; strbot = himem - strsize;
  if (strsize > 0x6000 || strbot < vartab + CSTACK + 60) error(7);
  basesp = (u16)strbot;
  clearvars();
}
static void gosub(u8 *to, u8 kind) {
  if (!to) error(8);
  room(6); cs -= 6;
  cs[0] = 'G'; cs[1] = kind; W(cs + 2) = (u16)tp; W(cs + 4) = (u16)ln;
  go(to);
}
static void s_return(void) {
  static u8 *to; static u8 k;
  to = 0;
  if (ch() == 0x0E || *tp == 0x0D) to = target();
  while (cs < (u8 *)(basesp - CSTACK)) {
    if (*cs == 'F') { cs += 16; continue; }
    k = cs[1]; tp = (u8 *)W(cs + 2); ln = (u8 *)W(cs + 4); cs += 6;
    if (k) ev_str &= ~(1 << (k - 1));
    if (to) go(to);
    return;
  }
  error(3);
}
static void s_for(void) {
  static u8 *p, *q; static u8 t; static float lim, step; u8 whole; int il = 0, is;
  p = var(1); t = vt;
  if (t == STR) error(13);
  need(0xEF); ex(); store(p, t);
  whole = t == FLT && a.t == INT;
  need(0xD9); ex(); if (a.t != INT) whole = 0; else il = a.u.i; toflt(); lim = a.u.f;
  is = 1;
  if (have(0xDC)) { ex(); if (a.t != INT) whole = 0; else is = a.u.i; toflt(); step = a.u.f; } else step = 1.0f;
  for (q = cs; q < (u8 *)(basesp - CSTACK) && *q == 'F'; q += 16) if (W(q + 1) == (u16)p) { cs = q + 16; break; }
  room(16); cs -= 16;
  cs[0] = 'F'; W(cs + 1) = (u16)p; cs[3] = t;
  if (whole) { cs[3] = 5; *(int *)(cs + 4) = il; *(int *)(cs + 8) = is; }   /* counts in whole numbers */
  else if (t == INT) { *(int *)(cs + 4) = (int)lim; *(int *)(cs + 8) = (int)step; } else { *(float *)(cs + 4) = lim; *(float *)(cs + 8) = step; }
  W(cs + 12) = (u16)tp; W(cs + 14) = (u16)ln;
}
static void s_next(void) {
  static u8 *p; static u8 more;
  for (;;) {
    p = 0; more = 0;
    if (ch() >= 'A' && *tp <= 'Z') { p = var(0); more = 1; }
    for (;;) {
      if (cs >= (u8 *)(basesp - CSTACK) || *cs != 'F') error(1);
      if (!p || W(cs + 1) == (u16)p) break;
      cs += 16;
    }
    p = (u8 *)W(cs + 1);
    if (cs[3] == INT || (cs[3] == 5 && W(p + 2) == 0xFFFF)) {
      static int v, s, o;
      s = *(int *)(cs + 8); o = *(int *)p; v = o + s;
      if (((o ^ v) & (s ^ v)) >= 0) {
        *(int *)p = v;
        if (s < 0 ? v >= *(int *)(cs + 4) : v <= *(int *)(cs + 4)) goto again;
        goto done;
      }
      if (cs[3] == INT) error(6);
    }
    if (cs[3] == 5) {                                  /* the variable got a fraction or is out of the range of an int */
      *(float *)(cs + 4) = *(int *)(cs + 4); *(float *)(cs + 8) = *(int *)(cs + 8); cs[3] = FLT;
    }
    {
      static float v, s, l;
      s = *(float *)(cs + 8); load(p, FLT); toflt(); v = a.u.f + s; *(float *)p = v; l = *(float *)(cs + 4);
      if (s < 0 ? v >= l : v <= l) goto again;
    }
done:
    cs += 16;
    if (more && have(',')) continue;
    return;
  }
again:
  tp = (u8 *)W(cs + 12); ln = (u8 *)W(cs + 14);
}

/* ---- statements ---- */
static void s_if(void) {
  static u8 c, nest, yes;
  ex();
  if (a.t == STR) error(13);
  yes = a.t == INT ? a.u.i != 0 : a.u.f != 0;
  have(',');
  if (!have(0xDA) && ch() != 0x89) syn();
  if (!yes) {
    nest = 0;
    for (;;) {
      if (!*tp) return;
      c = skiptok();
      if (c == 0x8B) nest++;
      if (c == 0xA1) { if (!nest) break; nest--; }
    }
  }
  c = ch();
  if (c == 0x0E || c == 0x0D) go(target());
  jump = 1;
}
/* a string or a number of a DATA line or an answer to INPUT: from *p up to a comma, a colon (only DATA) or the end */
static u8 *item(u8 *p, u8 *to, u8 t, u8 colon) {
  static u8 *e; static u8 c, q;
  while (*p == ' ') p++;
  q = *p == '"';
  e = p;
  if (q) { p++; for (e = p; *e && *e != '"'; e++); }
  else while ((c = *e) && c != ',' && !(colon && c == ':')) e++;
  if (t == STR) {
    static u8 *o; static u8 n, i;
    o = e; if (!q) while (o > p && o[-1] == ' ') o--;
    n = o - p;
    if (colon) { a.t = STR; a.u.s.n = n; a.u.s.p = p; } else { newstr(n); for (i = 0; i < n; i++) a.u.s.p[i] = p[i]; }
    store(to, STR);
  } else { val(p, e); store(to, t); }
  if (q && *e) { e++; while (*e == ' ') e++; }
  return e;
}
static void s_read(void) {
  u8 *p; u8 t;
  do {
    p = var(1); t = vt;
    if (*dp == ',') dp++;
    else {
      u8 *keep = tp;
      tp = dp;
      for (;;) {
        while (*tp) { if (*tp == 0x84) { tp++; goto got; } skiptok(); }
        if (!W(tp + 1)) { tp = keep; error(4); }
        tp += 5;
      }
got:  dp = tp; tp = keep;
    }
    dp = item(dp, p, t, 1);
  } while (have(','));
}
static u8 getline(void) {
  static u8 n, c;
  n = 0;
  for (;;) {
    bios(0x9F); c = raf >> 8;
    if (c == 13) { lbuf[n] = 0; nl(); return n; }
    if (c == 3) { lbuf[0] = 0; brk = 1; return 0; }
    if (c == 8) { if (n) { n--; out(8); out(' '); out(8); } }
    else if (c >= 32 && c != 127 && n < 250) { lbuf[n++] = c; out(c); }
  }
}
static void s_input(u8 whole) {
  u8 *start, *p, *q; u8 t, mark = !whole;
  if (have('#')) syn();
  if (SCRMOD > 1) text();
  if (ch() == '"') { prim(); { static u8 i; for (i = 0; i < a.u.s.n; i++) out(a.u.s.p[i]); } if (have(',')) mark = 0; else need(';'); }
  start = tp;
again:
  tp = start;
  if (mark) outs("? ");
  getline();
  if (brk) return;
  q = lbuf;
  if (whole) { p = var(1); if (vt != STR) error(13); { static u8 i; for (i = 0; lbuf[i]; i++); newstr(i); while (i--) a.u.s.p[i] = lbuf[i]; } store(p, STR); return; }
  for (;;) {
    p = var(1); t = vt;
    if (t != STR) { static u8 *z; for (z = q; *z == ' '; z++); if ((*z >= 'A' && *z != 0) || *z == '"') { outs("?Redo from start\r\n"); goto again; } }
    q = item(q, p, t, 0);
    if (!have(',')) break;
    if (*q == ',') q++; else { outs("?? "); getline(); if (brk) return; q = lbuf; }
  }
  if (*q) outs("?Extra ignored\r\n");
}
static void outstr(void) { u8 i, n = a.u.s.n; u8 *p = a.u.s.p; for (i = 0; i < n; i++) out(p[i]); }
static u8 column(void) { return chan ? (gx >> 3) : CSRX - 1; }
static void fmtnum(u8 *f, u8 *e, u8 len) {            /* one number by PRINT USING: ##.## with + - ** $$ , */
  static u8 *p; static u8 w, d, dot, neg, i, comma, star, plus, n, dollar; static float v; static unsigned long x; static char o[20];
  w = d = dot = comma = star = plus = dollar = 0;
  for (p = f; p < e; p++) { if (*p == '.') dot = 1; else if (*p == ',') { comma = 1; w++; } else { if (*p == '+') plus = 1; if (*p == '*') star = 1; if (*p == '$' || *p == '\\') dollar = 1; if (dot) d++; else w++; } }
  toflt(); v = a.u.f; neg = v < 0; if (neg) v = -v;
  for (i = 0; i < d; i++) v *= 10.0f;
  x = v + 0.5f; n = 0;
  for (i = 0; n < 19 && (x || i <= d); i++) { if (d && i == d) o[n++] = '.'; if (comma && i > d && (i - d) % 3 == 0) o[n++] = ','; o[n++] = '0' + x % 10; x /= 10; }
  if (dollar) o[n++] = '$';
  if (neg) o[n++] = '-'; else if (plus) o[n++] = '+';
  i = len; if (n > i) out('%');
  while (i > n) { out(star ? '*' : ' '); i--; }
  while (n) out(o[--n]);
}
static void using(void) {
  u8 *f, *e, *p; u8 any; u8 more = 1;
  evs(); f = a.u.s.p; e = f + a.u.s.n; need(';');
  if (f == e) fc();
  push();
  while (more) {
    p = f; any = 0;
    while (p < e) {
      u8 c = *p; u8 *q = p;
      if (c == '#' || (c == '.' && p + 1 < e && p[1] == '#') || ((c == '+' || c == '*' || c == '$') && p + 1 < e && (p[1] == '#' || p[1] == c))) {
        while (q < e && (*q == '#' || *q == '.' || *q == ',' || *q == '+' || *q == '*' || *q == '$')) q++;
      } else if (c == '!' || c == '&') { q++; if (c == '&') { while (q < e && *q == ' ') q++; if (q < e && *q == '&') q++; else q = p + 1; } }
      if (q == p) { out(c); p++; continue; }
      if (!more) break;
      ex(); any = 1;
      if (c == '!' || c == '&') {
        u8 n = q - p, i;
        if (a.t != STR) error(13);
        if (c == '&' && n == 1) outstr(); else for (i = 0; i < n; i++) out(i < a.u.s.n ? a.u.s.p[i] : ' ');
      } else fmtnum(p, q, q - p);
      p = q;
      more = 0;
      if (have(',') || have(';')) { u8 x = ch(); if (x && x != ':') more = 1; else { sst_n--; return; } }
    }
    if (!any) fc();
  }
  sst_n--;
  nl();
}
static void s_print(void) {
  u8 c, end = 1;
  chan = 0;
  if (have('#')) { evb(); need(','); chan = 1; }
  for (;;) {
    c = ch();
    if (!c || c == ':' || c == 0xA1) break;
    end = 1;
    if (c == ';') { tp++; end = 0; continue; }
    if (c == ',') { tp++; end = 0; c = column(); if (!chan && c + 14 >= LINLEN) nl(); else do out(' '); while (++c % 14); continue; }
    if (c == 0xE4) { tp++; using(); chan = 0; return; }
    if (c == 0xDB || c == 0xDF) {
      u8 n; tp++; n = evb(); need(')'); end = 0;
      if (c == 0xDB) { c = column(); n = n > c ? n - c : 0; }
      while (n--) out(' ');
      continue;
    }
    ex();
    if (a.t == STR) outstr();
    else {
      static u8 n; numstr(); for (n = 0; nb[n]; n++);
      if (!chan && CSRX > 1 && CSRX - 1 + n > LINLEN) nl();
      outs(nb); out(' ');
    }
  }
  if (end) nl();
  chan = 0;
}
static u8 state(void) { u8 c = ch(); tp++; return c == 0x95 ? 1 : c == 0xEB ? 0 : c == 0x90 ? 2 : (syn(), 0); }
static void evset(u8 bit) {
  u8 s = state();
  if (s == 1) { ev_on |= 1 << bit; ev_str &= ~(1 << bit); } else if (s == 0) ev_on &= ~(1 << bit); else ev_str |= 1 << bit;
}
static void s_on(void) {
  u8 c = ch(), n, i; u8 *p;
  if (c == 0xA6) { tp++; need(0x89); if (ch() == 0x0E && !W(tp + 1)) { tp += 3; errtp = 0; if (inerr) throw_(); return; } p = target(); if (!p) error(8); errtp = p; return; }
  if (c == 0xFF && tp[1] == 0x85) {                    /* INTERVAL, crunched as INT E R VAL */
    tp += 2; need('E'); need('R'); need(0xFF); need(0x94); need(0xEF); ivl = evu(); need(0x8D); evl[5] = target(); inext = JIFFY + ivl; return;
  }
  if (c == 0xFF && tp[1] == 0xA3) { tp += 2; need(0x8D); for (i = 0; i < 5; i++) { if ((c = ch()) == 0x0E || c == 0x0D) evl[i] = target(); if (!have(',')) break; } return; }
  if (c == 0xC7) { tp++; need(0x8D); evl[6] = target(); return; }
  if (c == 0x90) { tp++; need(0x8D); target(); return; }
  if (c == 0xCC) { tp++; need(0x8D); do { if ((c = ch()) == 0x0E || c == 0x0D) target(); } while (have(',')); return; }
  n = evb();
  c = ch(); tp++;
  if (c != 0x89 && c != 0x8D) syn();
  p = 0; i = 0;
  do { u8 *t = 0; u8 k = ch(); if (k == 0x0E || k == 0x0D) { t = target(); if (!t) error(8); } if (++i == n) p = t; } while (have(','));
  if (!p) return;
  if (c == 0x89) go(p); else gosub(p, 0);
}
static void s_def(void) {
  u8 c = ch();
  tp++;
  if (c == 0xDD) { static u8 n; n = optdigit(); need(0xEF); USRTAB[n] = evu(); return; }
  if (c == 0xDE) {
    static u8 *d;
    parsename();
    d = find(0x82, nm | (nt << 13), 1);
    *(u8 **)d = tp;
    while (*tp && *tp != ':') skiptok();
    return;
  }
  syn();
}
static void s_deft(u8 t) {
  static u8 x, y;
  do { x = ch(); tp++; y = x; if (have(0xF2)) { y = ch(); tp++; } if (x < 'A' || y > 'Z') syn(); for (; x <= y; x++) deft[x - 'A'] = t; } while (have(','));
}
static void s_dim(void) {
  do {
    int x[4]; u8 t, n; u16 name;
    parsename(); t = nt; name = nm;
    if (ch() != '(' && *tp != '[') syn();
    n = indexes(x);
    if (findary(t, name)) error(10);
    newary(t, name, n, x);
  } while (have(','));
}
static void s_clear(void) {
  static u8 c;
  c = ch();
  if (c && c != ':') { strsize = evu(); if (have(',')) himem = (u8 *)evu(); }
  { static u8 *keep; keep = tp; layout(); tp = keep; }
  restart();
}
static void s_poke(void) { u16 ad = evu(); need(','); ex(); toint(); B(ad) = a.u.i; }
static void s_out(void) {
  static u8 p, v;
  p = evb(); need(','); v = evb(); rbc = p; ra = v;
  __asm
    ld a, (_rbc)
    ld c, a
    ld a, (_ra)
    out (c), a
  __endasm;
}
static void s_let(void) {
  u8 *p, *b; u8 t;
  b = strend;
  p = var(1); t = vt;
  need(0xEF); ex();
  store(p, t);
}
static void s_midlet(void) {
  u8 *p; u8 n = 255, i, k; int s;
  need('('); p = var(1); if (vt != STR) error(13);
  need(','); s = evi(); if (have(',')) n = evb(); need(')'); need(0xEF); evs();
  k = *p;
  if (s < 1 || s > k) fc();
  push(); load(p, STR); push(); newstr(k); sst_n -= 2;
  __builtin_memcpy(a.u.s.p, sst[sst_n + 1].p, k);
  for (i = 0, s--; i < n && i < sst[sst_n].n && s < k; i++, s++) a.u.s.p[s] = sst[sst_n].p[i];
  store(p, STR);
}
static void s_width(void) {
  static u8 n;
  n = evb();
  if (!n || n > 40) fc();
  if (SCRMOD) B(0xF3AF) = n > 32 ? 32 : n; else B(0xF3AE) = n;
  if (SCRMOD < 2) { ra = SCRMOD; bios(0x5F); }
}
static void s_locate(void) {
  static u8 x, y, c;
  x = CSRX; y = CSRY;
  c = ch();
  if (c != ',') x = evb() + 1;
  if (have(',')) { if (ch() != ',') y = evb() + 1; if (have(',')) evb(); }
  if (x > LINLEN) x = LINLEN;
  if (y > 24) y = 24;
  rhl = (x << 8) | y; bios(0xC6);
}
static void s_run(void) {
  static u8 c;
  c = ch();
  if (c == 0x0E || c == 0x0D) { static u8 *p; p = target(); if (!p) error(8); clearvars(); go(p); restart(); }
  if (c && c != ':') { if (!loadprog()) { tp = zero; ln = 0; error(0); } vartab = strend; }
  layout();
  go((u8 *)0x8001);
  if (!W(0x8001)) error(0);
  restart();
}
static void s_resume(void) {
  u8 c = ch();
  if (!inerr) error(22);
  inerr = 0;
  if (c == 0x83) { tp = errt; ln = errln; while (*tp && *tp != ':') skiptok(); return; }
  if ((c == 0x0E && W(tp + 1)) || c == 0x0D) { go(target()); return; }
  tp = errt; ln = errln; jump = 1;
}
static void s_open(void) {
  static u8 grp;
  evs(); grp = a.u.s.n > 2 && (a.u.s.p[0] & 0xDF) == 'G';
  if (!grp && (a.u.s.p[0] & 0xDF) != 'C') error(53);
  while (ch() && *tp != ':') skiptok();
}
static void s_key(void) {
  u8 c = ch();
  if (c == 0x95 || c == 0xEB) { tp++; bios(c == 0xEB ? 0xCC : 0xCF); return; }
  if (c == '(') { par(); state(); return; }
  if (c == 0x93) { tp++; return; }
  evb(); need(','); evs();
}

static void stmt(void) {
  u8 c = ch();
  if (c >= 'A' && c <= 'Z') { s_let(); return; }
  tp++;
  switch (c) {
    case 0x81: case 0x90: if (c == 0x90 && ch() && *tp != ':') { state(); return; } error(0);
    case 0x82: s_for(); return;
    case 0x83: s_next(); return;
    case 0x84: tp--; skiptok(); return;
    case 0x85: s_input(0); return;
    case 0x86: s_dim(); return;
    case 0x87: s_read(); return;
    case 0x88: s_let(); return;
    case 0x89: go(target()); return;
    case 0x8A: s_run(); return;
    case 0x8B: s_if(); return;
    case 0x8C: if (ch() == 0x0E || *tp == 0x0D) { static u8 *p; p = target(); if (!p) error(8); dp = p - 1; } else dp = (u8 *)0x8000; return;
    case 0x8D: { static u8 *p; p = target(); gosub(p, 0); return; }
    case 0x8E: s_return(); return;
    case 0x8F: while (*tp) tp++; return;
    case 0x91: s_print(); return;
    case 0x92: s_clear(); return;
    case 0x94: error(0);
    case 0x95: s_on(); return;
    case 0x96: { static u8 p, m, x; p = evb(); need(','); m = evb(); x = 0; if (have(',')) x = evb(); do { a.t = INT; rbc = p;
      __asm
        ld a, (_rbc)
        ld c, a
        in a, (c)
        ld (_rbc), a
      __endasm; } while (!(((u8)rbc ^ x) & m)); return; }
    case 0x97: s_def(); return;
    case 0x98: s_poke(); return;
    case 0x9B: while (ch() && *tp != ':') skiptok(); tp--; *tp = 0; s_run(); return;
    case 0x9C: s_out(); return;
    case 0x9F: raf = 0; bios(0xC3); return;
    case 0xA0: s_width(); return;
    case 0xA1: skipline(); return;
    case 0xA2: case 0xA3: return;
    case 0xA5: do { static u8 *p, *q; static u16 n; parsename(); p = findary(nt, nm); if (!p) fc(); n = W(p + 3); for (q = p + n; q < strend; q++) q[-n] = *q; strend -= n; } while (have(',')); return;
    case 0xA4: {
      u8 *p; static u8 *q; u8 t; static u8 i, x;
      p = var(1); t = vt; need(','); q = var(1); if (vt != t) error(13);
      for (i = 0; i < t; i++) { x = p[i]; p[i] = q[i]; q[i] = x; }
      return;
    }
    case 0xA6: error(evb());
    case 0xA7: s_resume(); return;
    case 0xAB: s_deft(STR); return;
    case 0xAC: s_deft(INT); return;
    case 0xAD: case 0xAE: s_deft(FLT); return;
    case 0xAF: if (have(0x85)) s_input(1); else s_line(); return;
    case 0xB0: s_open(); return;
    case 0xB4: while (ch() && *tp != ':') skiptok(); return;
    case 0xB3: s_put(); return;
    case 0xBC: s_circle(); return;
    case 0xBD: s_color(); return;
    case 0xBE: s_draw(); return;
    case 0xBF: s_paint(); return;
    case 0xC0: bios(0xC0); return;
    case 0xC1: s_play(); return;
    case 0xC2: s_pset(FORCLR); return;
    case 0xC3: s_pset(BAKCLR); return;
    case 0xC4: s_sound(); return;
    case 0xC5: s_screen(); return;
    case 0xC6: s_vpoke(); return;
    case 0xC7: if (ch() == '$') { tp++; s_sprite(); } else evset(6); return;
    case 0xC8: { static u8 r; need('('); r = evb(); need(')'); need(0xEF); rbc = r; rbc |= evb() << 8; bios(0x47); return; }
    case 0xCB: need(0xEF); JIFFY = evu(); return;
    case 0xCC: s_key(); return;
    case 0xCD: need(0xB7); need(0xEF); evb(); return;
    case 0xCE: if (ch() == 0x95 || *tp == 0xEB) tp++; return;
    case 0xCF: s_bload(); return;
    case 0xD8: s_locate(); return;
    case 0xFF:
      c = *tp++;
      if (c == 0x83) { s_midlet(); return; }
      if (c == 0xA3) { u8 n; need('('); n = evb(); need(')'); if (n > 4) fc(); evset(n); return; }
      if (c == 0x85) { need('E'); need('R'); need(0xFF); need(0x94); evset(5); inext = JIFFY + ivl; return; }
  }
  tp--;
  syn();
}

static void events(void) {
  static u8 i, m;
  if (ev_on & 32 && ivl && (int)(JIFFY - inext) >= 0) { inext += ivl; if (!(ev_str & 32) && evl[5]) { ev_str |= 32; gosub(evl[5], 6); return; } }
  if (ev_on & 64 && !(ev_str & 64) && B(0xF3E7) & 0x20 && evl[6]) { ev_str |= 64; gosub(evl[6], 7); return; }
  for (i = 0, m = 1; i < 5; i++, m <<= 1) if (ev_on & m && !(ev_str & m) && evl[i]) { ra = i; bios(0xD8); if (raf >> 8) { ev_str |= m; gosub(evl[i], i + 1); return; } }
}

void run(void) {
  static u8 c;
  for (;;) {
    c = ch();
    if (c == ':') { tp++; continue; }
    if (!c) {
      if (!ln || !W(tp + 1)) error(0);
      ln = tp + 1; tp += 5;
      if (B(0xFC9B) || brk) { B(0xFC9B) = 0; brk = 0; text(); outs("\r\nBreak"); error(0); }
      continue;
    }
    if (ev_on) { static u8 *was; was = tp; events(); if (was != tp) continue; }
    st = tp; sst_n = 0; jump = 0;
    stmt();
    if (jump) continue;
    c = ch();
    if (c && c != ':' && c != 0xA1) syn();
  }
}

/* error(n) comes here with an empty stack; 0 = the end of the program */
void errentry(void) {
  static const char *m; static u8 *keep;
  chan = 0;
  if (errn && errtp && !inerr) { inerr = 1; errt = st; errln = ln; W(0xF6B3) = ln ? W(ln + 2) : 0xFFFF; keep = errtp; go(keep); run(); }
  if (errn) {
    text();
    if (CSRX > 1) nl();
    for (m = msgs; *m && *m != errn; ) { m++; while (*m >= ' ') m++; }
    if (*m) for (m++; *m >= ' '; m++) out(*m); else outs("Unprintable error");
    if (ln) { outs(" in"); setu(W(ln + 2)); numstr(); outs(nb); }
    nl();
  } else { text(); }
  outs("Ok\r\n");
  for (;;) bios(0x9F);
}

void main(void) {
  static u8 i;
  seed = 0x1234; seed2 = 0x56;
  himem = CFG ? (u8 *)0xEB00 : (u8 *)0xF380;
  strsize = 200;
  B(0x8000) = 0; W(0x8001) = 0;
  vartab = (u8 *)0x8003;
  for (i = 0; i < 10; i++) USRTAB[i] = 0x4018;
  FORCLR = 15; BAKCLR = 4; B(0xF3EB) = 4;
  B(0xF3AE) = 37; B(0xF3AF) = 32;
  ra = 0; bios(0x5F);
  tp = zero; ln = 0;
  basesp = 0xF380;
  W(0xF676) = 0x8001;                                  /* TXTTAB */
  outs("Commander BASIC\r\n");
  basesp = (u16)himem - 0x100;
  layout();
  tp = zero;
  vartab = (u8 *)0x8003;
  if (!loadprog()) { ln = 0; error(0); }
  vartab = strend;
  layout();
  go((u8 *)0x8001);
  restart();
}
