#include "basic.h"
#include "core.h"
/* The statements. */
#pragma codeseg CODE1
#pragma constseg CODE1
static u8 *evl[8]; static u8 trig; static u16 ivl, inext;
void restart(void); void run(void);
/* the number + 80h, then the text */
static const char msgs[] = "\x81" "NEXT without FOR" "\x82" "Syntax error" "\x83" "RETURN without GOSUB" "\x84" "Out of DATA" "\x85" "Illegal function call" "\x86" "Overflow" "\x87" "Out of memory" "\x88" "Undefined line number" "\x89" "Subscript out of range" "\x8a" "Redimensioned array" "\x8b" "Division by zero" "\x8d" "Type mismatch" "\x8e" "Out of string space" "\x90" "String formula too complex" "\x91" "Can't CONTINUE" "\x93" "Device I/O error" "\x94" "Verify error" "\x95" "No RESUME" "\x96" "RESUME without error" "\x97" "Line buffer overflow" "\xb4" "Bad file number" "\xb5" "File not found" "\xb6" "File already open" "\xb7" "Input past end" "\xbb" "File not OPEN" "\xbc" "Direct statement in file" "\xbd" "Bad file mode" "\xc4" "Disk write protected" "\xc5" "Disk I/O error";

/* ---- lines ---- */
u8 *line(u16 n) {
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
  *tp = 0x0D; W(tp + 1) = (u16)p; tp += 3; linked = 1; /* the next time without a search */
  return p;
}
static u8 jump;                          /* tp is at the start of a statement */
static void go(u8 *p) { if (!p) error(8); ln = p; tp = p + 4; jump = 1; }
u8 skiptok(void) {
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
static const u8 rnd0[] = { 0x40, 0x64, 0x96, 0x51, 0x37, 0x23, 0x58 };
void clearvars(void) {
  static u8 i;
  contp = 0;
  arytab = strend = vartab;
  strp = strtop; sst_n = 0;
  cs = (u8 *)(basesp - CSTACK);
  errtp = 0; inerr = 0; dp = (u8 *)0x8000; ev_on = ev_str = 0; ivl = 0; kon = kpend = kstr = 0; fkind = 0; grpch = nulch = 0;
  for (i = 0; i < 10; i++) evk[i] = 0;
  plinit();
  for (i = 0; i < 26; i++) deft[i] = DBL;
  for (i = 0; i < 7; i++) B(0xF858 + i) = rnd0[i];
}
void layout(void) {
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
    if (*cs == 'F') { cs += FSZ; continue; }
    k = cs[1]; tp = (u8 *)W(cs + 2); ln = (u8 *)W(cs + 4); cs += 6;
    if (k > 8) kstr &= ~((u16)1 << (k - 9)); else if (k) ev_str &= ~(1 << (k - 1));
    if (k) jump = 1;                                   /* back to the start of the statement that was next */
    if (to) go(to);
    return;
  }
  error(3);
}
/* "F", the variable, its type (5, 6 = counts in whole numbers), limit, step, text, line */
static void s_for(void) {
  static u8 *p, *q; static u8 t; static u8 lim[8], step[8]; u8 whole; int il = 0, is;
  p = var(1); t = vt;
  if (t == STR) error(13);
  need(0xEF); ex(); store(p, t);
  whole = t != INT && a.t == INT;
  need(0xD9); ex(); if (t == INT) toint(); if (a.t != INT) whole = 0; else il = a.u.i; toflt(); dacget(lim);
  is = 1;
  if (have(0xDC)) { ex(); if (t == INT) toint(); if (a.t != INT) whole = 0; else is = a.u.i; } else seti(1);
  toflt(); dacget(step);
  for (q = cs; q < (u8 *)(basesp - CSTACK) && *q == 'F'; q += FSZ) if (W(q + 1) == (u16)p) { cs = q + FSZ; break; }
  room(FSZ); cs -= FSZ;
  cs[0] = 'F'; W(cs + 1) = (u16)p; cs[3] = whole ? (t == SNG ? 6 : 5) : t;
  if (whole || t == INT) { *(int *)(cs + 4) = il; *(int *)(cs + 12) = is; }
  else { __builtin_memcpy(cs + 4, lim, 8); __builtin_memcpy(cs + 12, step, 8); }
  W(cs + 20) = (u16)tp; W(cs + 22) = (u16)ln;
}
static void s_next(void) {
  static u8 *p; static u8 more;
  for (;;) {
    p = 0; more = 0;
    if (ch() >= 'A' && *tp <= 'Z') { p = var(0); more = 1; }
    for (;;) {
      if (cs >= (u8 *)(basesp - CSTACK) || *cs != 'F') error(1);
      if (!p || W(cs + 1) == (u16)p) break;
      cs += FSZ;
    }
    p = (u8 *)W(cs + 1);
    if (cs[3] == INT || ((cs[3] & 4) && cs[3] != SNG && W(p) == 0xFF00)) {
      static int v, s, o; static int *q;
      q = cs[3] == INT ? (int *)p : (int *)(p + 2);
      s = *(int *)(cs + 12); o = *q; v = o + s;
      if (((o ^ v) & (s ^ v)) >= 0) {
        *q = v;
        if (s < 0 ? v >= *(int *)(cs + 4) : v <= *(int *)(cs + 4)) goto again;
        goto done;
      }
      if (cs[3] == INT) error(6);
    }
    if (cs[3] == 5 || cs[3] == 6) {                    /* the variable got a fraction or is out of the range of an int */
      itod(*(int *)(cs + 4)); dacget(cs + 4); itod(*(int *)(cs + 12)); dacget(cs + 12); cs[3] = cs[3] == 5 ? DBL : SNG;
    }
    {
      static signed char o;
      load(p, cs[3]); toflt(); argset(cs + 12); dadd(); store(p, cs[3]);
      argset(cs + 4); o = dcmp();
      if (cs[12] & 0x80 ? o >= 0 : o <= 0) goto again;
    }
done:
    cs += FSZ;
    if (more && have(',')) continue;
    return;
  }
again:
  tp = (u8 *)W(cs + 20); ln = (u8 *)W(cs + 22);
}

/* ---- statements ---- */
static void s_if(void) {
  static u8 c, nest, yes;
  ex();
  if (a.t == STR) error(13);
  yes = a.t == INT ? a.u.i != 0 : DAC[0] != 0;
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
    static u8 n, i;
    n = e - p;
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
    c = key();
    if (c == 13) { lbuf[n] = 0; nl(); return n; }
    if (c == 3) { lbuf[0] = 0; brk = 1; return 0; }
    if (c == 8) { if (n) { n--; out(8); out(' '); out(8); } }
    else if (c >= 32 && c != 127 && n < 250) { lbuf[n++] = c; out(c); }
  }
}
/* INPUT #n and LINE INPUT #n */
static void fileinput(u8 whole) {
  u8 *p; u8 t; static u8 n, c, q;
  if (evb() + 1 != fkind) error(59);
  need(',');
  do {
    p = var(1); t = vt; n = 0; q = 0;
    if (whole && t != STR) error(13);
    if (fend) error(55);
    if (!whole) {
      do c = fget(); while (!fend && (c == ' ' || c == 13 || c == 10));
      if (c == '"' && t == STR) q = 1; else if (c > ' ') lbuf[n++] = c;
      if (c == ',') { n = 0; goto got; }
    }
    while (!fend && n < 250) {
      c = fget();
      if (q) { if (c == '"') { q = 2; break; } }
      else if (c == 13) { if (!fend && fpeek == 10) fget(); break; }
      else if (!whole && (c == ',' || (c == ' ' && t != STR))) break;
      if (c != 10 || whole) lbuf[n++] = c;
    }
    if (q == 2) while (!fend && (fpeek == ' ' || fpeek == ',' || fpeek == 13 || fpeek == 10)) { c = fget(); if (c == ',' || (c == 13 && fpeek != 10) || c == 10) break; }
got:
    if (t == STR) { newstr(n); __builtin_memcpy(a.u.s.p, lbuf, n); } else val(lbuf, lbuf + n);
    store(p, t);
  } while (!whole && have(','));
}
static void s_input(u8 whole) {
  u8 *start, *p, *q; u8 t, mark = !whole;
  if (have('#')) { fileinput(whole); return; }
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
static void using(void) {
  u8 *f, *e, *p; u8 any, open = 0; u8 more = 1;
  evs(); f = a.u.s.p; e = f + a.u.s.n; need(';');
  if (f == e) fc();
  push();
  while (more) {
    p = f; any = 0;
    while (p < e) {
      u8 c = *p; u8 *q = p;
      if (c == '#' || (c == '.' && p + 1 < e && p[1] == '#') || ((c == '+' || c == '*' || c == '$') && p + 1 < e && (p[1] == '#' || p[1] == c))) {
        while (q < e && (*q == '#' || *q == '.' || *q == ',' || *q == '*' || *q == '$' || (q == p && *q == '+'))) q++;
        if (q + 3 < e && *q == '^' && q[1] == '^' && q[2] == '^' && q[3] == '^') q += 4;
        if (q < e && (*q == '-' || *q == '+') && c != '+') q++;
      } else if (c == '!' || c == '&') { q++; if (c == '&') { while (q < e && *q == ' ') q++; if (q < e && *q == '&') q++; else q = p + 1; } }
      if (q == p) { out(c); p++; continue; }
      if (!more) break;
      ex(); any = 1;
      if (c == '!' || c == '&') {
        u8 n = q - p, i;
        if (a.t != STR) error(13);
        if (c == '&' && n == 1) outstr(); else for (i = 0; i < n; i++) out(i < a.u.s.n ? a.u.s.p[i] : ' ');
      } else fmtnum(p, q);
      p = q;
      more = 0;
      if (have(',') || have(';')) { u8 x = ch(); if (x && x != ':') more = 1; else open = 1; }
    }
    if (!any) fc();
  }
  sst_n--;
  if (!open) nl();
}
/* the number of an open file for output -> 1 = GRP:, 2 = LPT:, 0 = CRT: */
static u8 channel(void) {
  static u8 n;
  n = evb(); if (n > 15) error(52);
  if (n + 1 == fkind) error(61);
  return grpch >> n & 1 ? 1 : nulch >> n & 1 ? 2 : 0;
}
static void s_printc(void);
static void s_print(void) {
  chan = 0;
  if (have('#')) { chan = channel(); if (ch() && *tp != ':') need(','); }
  s_printc();
}
static void s_printc(void) {
  u8 c, end = 1;
  for (;;) {
    c = ch();
    if (!c || c == ':' || c == 0xA1) break;
    end = 1;
    if (c == ';') { tp++; end = 0; continue; }
    if (c == ',') { tp++; end = 0; c = column(); c = c - c % 14 + 14; if (!chan && c + 14 > LINLEN) nl(); else { static u8 k; for (k = column(); k < c; k++) out(' '); } continue; }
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
  if (c == 0x90) { tp++; need(0x8D); evl[7] = target(); return; }
  if (c == 0xCC) { tp++; need(0x8D); for (i = 0; i < 10; i++) { if ((c = ch()) == 0x0E || c == 0x0D) evk[i] = (u16)target(); if (!have(',')) break; } return; }
  n = evb();
  c = ch(); tp++;
  if (c != 0x89 && c != 0x8D) syn();
  p = 0; i = 0;
  do { u8 *t = 0; u8 k = ch(); if (k == 0x0E || k == 0x0D) { t = target(); } if (++i == n) { if (!t) error(8); p = t; } } while (have(','));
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
    d = find((nt << 4) | 2, nm, 1);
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
static void s_poke(void) { u16 ad = evu(); need(','); B(ad) = evb(); }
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
static void fetch(void) { if (!loadprog()) { tp = zero; ln = 0; error(0); } vartab = strend; linked = 0; }
/* LOAD, CLOAD: only with ,R the program starts */
static void s_load(void) {
  fetch(); layout();
  tp = zero; ln = 0;
  if (!loadr) error(0);
  go((u8 *)0x8001);
  restart();
}
static void s_run(void) {
  static u8 c;
  c = ch();
  if (c == 0x0E || c == 0x0D) { static u8 *p; p = target(); if (!p) error(8); clearvars(); go(p); restart(); }
  if (c && c != ':') fetch();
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
  static u8 k, n, mode; static u8 *keep;
  keep = tp; evs(); k = 0;
  if (a.u.s.n > 3 && a.u.s.p[a.u.s.n < 5 ? a.u.s.n - 1 : 3] == ':') k = a.u.s.p[0] & 0xDF;
  mode = 0;
  if (have(0x82)) { mode = ch(); tp++; if (mode == 0x9C) { need(0xB3); } else if (mode == 'A') { need('P'); need('P'); need(0x81); } else if (mode != 0x85) syn(); }
  need('A'); need('S'); have('#'); n = evb();
  if (n > 15) error(52);
  if (have(0xFF)) { need(0x92); need(0xEF); evb(); }   /* LEN = */
  if (k == 'G') { grpch |= (u16)1 << n; return; }
  if (k == 'L') { nulch |= (u16)1 << n; return; }
  if (k == 'C' && CFG) return;
  if (mode != 0x85) error(68);                         /* disks can only be read */
  if (fkind) error(54);
  { static u8 *end; end = tp; tp = keep; openfile(); tp = end; }
  fkind = n + 1;
}
static void s_key(void) {
  u8 c = ch();
  if (c == 0x95 || c == 0xEB) { tp++; bios(c == 0xEB ? 0xCC : 0xCF); return; }
  static u8 n, i; static u16 m; static u8 *p;
  if (c == '(') {
    par(); toint(); n = a.u.i - 1; if (n > 9) fc();
    m = (u16)1 << n; n = state();
    if (!n) { kon &= ~m; kpend &= ~m; } else { kon |= m; if (n == 1) kstr &= ~m; else kstr |= m; }
    return;
  }
  if (c == 0x93) { tp++; for (n = 0; n < 160; n++) { static u8 k; k = B(0xF87F + n); if (k) out(k < ' ' ? ' ' : k); if ((n & 15) == 15) nl(); } return; }
  n = evb() - 1; need(','); evs();
  if (n > 9) fc();
  p = (u8 *)0xF87F + (n << 4);                         /* FNKSTR */
  for (i = 0; i < 15; i++) p[i] = i < a.u.s.n ? a.u.s.p[i] : 0;
  p[15] = 0;
  if (B(0xF3DE)) bios(0xCF);
}

static void breakin(void) {
  mreset(); text(); if (CSRX > 1) nl();
  outs("Break"); if (ln) { outs(" in"); setu(W(ln + 2)); numstr(); outs(nb); }
  error(0);
}

static void stmt(void) {
  u8 c = ch();
  if (c >= 'A' && c <= 'Z') { s_let(); return; }
  tp++;
  switch (c) {
    case 0x81: error(0);
    case 0x90: if (ch() && *tp != ':' && *tp != 0xA1) { evset(7); return; } breakin();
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
    case 0x93: s_list(); return;
    case 0x94: s_new(); return;
    case 0x99: s_cont(); jump = 1; return;
    case 0xA8: s_delete(); return;
    case 0xA9: s_auto(); return;
    case 0xAA: s_renum(); return;
    case 0xB7: s_files(); return;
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
    case 0x9B: case 0xB5: s_load(); return;
    case 0x9C: s_out(); return;
    case 0x9F: raf = 0; bios(0xC3); return;
    case 0xA0: s_width(); return;
    case 0xA1: skipline(); return;
    case 0xA2: case 0xA3: return;
    case 0xA5: do { static u8 *p, *q; static u16 n; parsename(); p = findary(nt, nm); if (!p) fc(); n = W(p + 3); for (q = p + n; q < strend; q++) q[-n] = *q; strend -= n; } while (have(',')); return;
    case 0xA4: {
      u8 *p; static u8 *q; u8 t; static u8 i, x;
      p = var(1); t = vt; need(','); q = var(0); if (vt != t) error(13); if (q == zero) fc();
      for (i = 0; i < t; i++) { x = p[i]; p[i] = q[i]; q[i] = x; }
      return;
    }
    case 0xA6: error(evb());
    case 0xA7: s_resume(); return;
    case 0xAB: s_deft(STR); return;
    case 0xAC: s_deft(INT); return;
    case 0xAD: s_deft(SNG); return;
    case 0xAE: s_deft(DBL); return;
    case 0xAF: if (have(0x85)) s_input(1); else s_line(); return;
    case 0xB0: s_open(); return;
    case 0xB4: {                                       /* CLOSE */
      static u8 n;
      if (!ch() || *tp == ':') { fkind = 0; grpch = nulch = 0; return; }
      do { have('#'); n = evb(); if (n > 15) error(52); if (n + 1 == fkind) fkind = 0; grpch &= ~((u16)1 << n); nulch &= ~((u16)1 << n); } while (have(','));
      return;
    }
    case 0x9D: chan = 2; s_printc(); return;
    case 0x9E: while (ch() && *tp != ':') skiptok(); return;
    case 0xB3: s_put(); return;
    case 0xBC: s_circle(); return;
    case 0xBD: s_color(); return;
    case 0xBE: s_draw(); return;
    case 0xBF: s_paint(); return;
    case 0xC0: bios(0xC0); plinit(); return;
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
  for (i = 0, m = 1; i < 5; i++, m <<= 1) if (ev_on & m && evl[i]) {
    ra = i; bios(0xD8);
    if (!(raf >> 8)) trig &= ~m; else if (!(trig & m) && !(ev_str & m)) { trig |= m; ev_str |= m; gosub(evl[i], i + 1); return; }
  }
}
static void keyevent(void) {
  static u8 i; static u16 m;
  for (i = 0, m = 1; i < 10; i++, m <<= 1) if (kpend & ~kstr & m) {
    kpend &= ~m;
    W(0xF3FA) = W(0xF3F8);                             /* the text of the key does not reach INKEY$ */
    if (evk[i]) { kstr |= m; gosub((u8 *)evk[i], i + 9); return; }
  }
}
/* STOP waits for the next STOP, CTRL+STOP ends the program or calls ON STOP */
static u8 stopkey(void) {
  if (B(0xFC9B) == 4 && !brk) { B(0xFC9B) = 0; while (!B(0xFC9B)); if (B(0xFC9B) == 4) { B(0xFC9B) = 0; return 0; } }
  B(0xFC9B) = 0; brk = 0;
  if (ev_on & 128 && evl[7]) { if (!(ev_str & 128)) { ev_str |= 128; gosub(evl[7], 8); return 1; } return 0; }
  breakin();
  return 0;
}

void run(void) {
  static u8 c;
  for (;;) {
    c = ch();
    if (c == ':') { tp++; continue; }
    if (!c) {
      if (!ln || !W(tp + 1)) error(0);
      ln = tp + 1; tp += 5;
      continue;
    }
    if ((B(0xFC9B) || brk) && stopkey()) continue;
    if (!ln) kpend = 0;
    else if (ev_on & 127) { static u8 *was; was = tp; events(); if (was != tp) continue; }
    if (kpend) { static u8 *was; was = tp; keyevent(); if (was != tp) continue; }
    st = tp; sst_n = 0; jump = 0;
    stmt();
    if (brk) { tp = st; stopkey(); continue; }          /* INPUT was broken off: CONT asks again */
    if (jump) continue;
    c = ch();
    if (c && c != ':' && c != 0xA1) syn();
  }
}

/* error(n) comes here with an empty stack; 0 = the end of the program */
void errentry(void) {
  static const char *m; static u8 *keep;
  chan = 0;
  if (ln) { contp = errn || (!*tp && !W(tp + 1)) ? 0 : tp; contl = ln; }
  if (errn && errtp && !inerr && ln) { inerr = 1; errt = st; errln = ln; W(0xF6B3) = ln ? W(ln + 2) : 0xFFFF; keep = errtp; go(keep); run(); }
  if (errn) {
    text();
    if (CSRX > 1) nl();
    for (m = msgs; *m && *m != (char)(errn | 128); m++);
    if (*m) for (m++; *m && *m < 128; m++) out(*m); else outs("Unprintable error");
    if (ln) { outs(" in"); setu(W(ln + 2)); numstr(); outs(nb); }
    nl();
  } else { text(); if (CSRX > 1) nl(); }
  inerr = 0;
  outs("Ok\r\n");
  direct();
}

static const char fkeys[] = "color |auto |goto |list |run\r|color 15,4,4\r|cload\"|cont\r|list.\r|\x0crun\r|";
void main(void) {
  static u8 i; static const char *m;
  himem = CFG ? (u8 *)0xEB00 : (u8 *)0xF380;
  strsize = 200; B(0xFC9B) = 0;
  B(0x8000) = 0; W(0x8001) = 0;
  vartab = (u8 *)0x8003;
  for (i = 0; i < 10; i++) USRTAB[i] = 0x4018;
  FORCLR = 15; BAKCLR = 4; B(0xF3EB) = 4;
  B(0xF3AE) = 37; B(0xF3AF) = 32;
  ra = 0; bios(0x5F);
  tp = zero; ln = 0;
  basesp = 0xF380;
  W(0xF676) = 0x8001;                                  /* TXTTAB */
  outs("Custom open source basic by Powervac\r\n");
  for (i = 0; i < 160; i++) B(0xF87F + i) = 0;
  for (i = 0, m = fkeys; *m; m++) if (*m == '|') i = (i + 16) & 0xF0; else B(0xF87F + i++) = *m;
  basesp = (u16)himem - 0x100;
  layout();
  tp = zero;
  vartab = (u8 *)0x8003;
  if (B(0x4020) == 2) error(0);
  fetch();
  layout();
  go((u8 *)0x8001);
  restart();
}
