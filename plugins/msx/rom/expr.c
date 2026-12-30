#include "basic.h"
#include "core.h"
/* The interpreter. The program is kept in the short form of the MSX (tokens), its numbers are decimal (bcd.s). */
u8 *tp, *ln, *cs;       /* text, line, end of the memory, end of the variables, stack of FOR and GOSUB */
u8 ra; u16 raf, rbc, rde, rhl;
u16 basesp;
u8 vt;
u8 *st;
u16 strsize;
u8 *errtp, *errln, *errt; u8 inerr;
u8 ev_on, ev_str, sst_n, chan, brk;


u8 errn;
void error(u8 n) { errn = n; throw_(); }
void syn(void) { error(2); }
void fc(void) { error(5); }

/* ---- output ---- */
/* C-BIOS forgets in its table of continued rows (LINTTB) what happens when the screen moves up */
static void con(u8 c) {
  static u8 last; u8 *t;
  ra = c;
  if (CSRY >= ROWS && (c == 10 || (c >= 32 && c != 127 && CSRX == LINLEN && !B(0xFCA7)))) {   /* no ESC sequence */
    t = (u8 *)0xFBB1 + ROWS; last = *t; bios(0xA2);
    *t = 1; *--t = c == 10 ? last : 0;
  }
  else if (c == 7) beep(); else bios(0xA2);
  tty = CSRX - 1;
}
/* a printer that is not there must not stop the program */
static void lpt(u8 c) {
  ra = 0; bios(0xA8);
  if (raf >> 8) { ra = c; bios(B(0xF418) ? 0xA5 : 0x14D); } /* RAWPRT; else OUTDLP: a TAB becomes spaces, and LPTPOS is counted there */
}
void out(u8 c) { if (!chan) con(c); else if (chan == 3) fput(c); else if (chan == 1) grpout(c); else lpt(c); }
void outs(const char *s) { while (*s) out(*s++); }
void nl(void) { out(13); out(10); }
/* the speed of the tape for SCREEN and CSAVE: 1 = 1200, 2 = 2400 baud */
void baud(void) { u8 v = evb(); u8 *p = (u8 *)0xF3FC; if (--v) { if (--v) fc(); p = (u8 *)0xF401; } __builtin_memcpy((u8 *)0xF406, p, 5); }
/* CLMLST: from this place on a comma of PRINT goes to the next line */
void clm(void) { CLMLST = LINLEN - LINLEN % 14 - 14; }
void text(void) { chan = 0; if (SCRMOD > 1) { if (SCRMOD > 4) { VC = 0; VC = 0x8E; } noyjk(); ra = B(0xFCB0) & 1; bios(0x5F); clm(); } }
/* MSX2+: SCREEN 10 to 12 are SCREEN 8 with bits in register 25; RG25SA and the bit 5 of MODE say it, as in the original */
void noyjk(void) { u8 r; if (slot0(0x2D) > 1) { for (r = 25; r < 28; r++) if (B(0xFFFA - 25 + r)) vreg(r, 0); B(0xFAFC) &= ~0x20; } }
u8 ten(void) { return SCRMOD == 8 && B(0xFFFA) & 0x10 && !(B(0xFAFC) & 0x20); }

/* ---- numbers ---- */
void toflt(void) { if (a.t == INT) { itod(a.u.i); a.t = DBL; } else if (a.t == STR) error(13); }
static u16 word(u16 max) {                             /* the whole part of DAC as 16 bits */
  static u8 s; static u16 m;
  s = DAC[0] & 0x80; m = dmag();
  if (s) { if (m > 32768u) error(6); return -m; }
  if (m > max) error(6);
  if (m > 32767u && ((DAC[3] & 15) || DAC[4] >= 0x50)) m++;   /* the original takes 65536 away first */
  return m;
}
void toint(void) {
  if (a.t == INT) return;
  if (a.t == STR) error(13);
  a.u.i = word(32767); a.t = INT;
}
int evi(void) { ex(); toint(); return a.u.i; }
u8 evb(void) { static int i; i = evi(); if (i & 0xFF00) fc(); return i; }
static u16 addr(void) { if (a.t == INT) return a.u.i; toflt(); if (!(DAC[0] & 0x80)) dsng(); return word(65535u); } /* six digits count */
u16 evu(void) { ex(); return addr(); }
void evs(void) { ex(); if (a.t != STR) error(13); }
void seti(int i) { a.t = INT; a.u.i = i; }
void setu(u16 u) { if (u & 0x8000) { a.t = DBL; utod(u); } else seti(u); }
/* a number without digits after the point becomes an int when it fits */
static void shrink(void) { static u8 e; static u16 m; e = DAC[0] & 0x7F; if (e < 69 || (e == 69 && DAC[1] < 0x33)) { m = dmag(); if (m < 32768u) seti(DAC[0] & 0x80 ? -(int)m : (int)m); } }
static const u8 one[] = { 0x41, 0x10, 0, 0, 0, 0, 0, 0 };

/* ---- strings: a heap that grows down, literals stay in the program ---- */
static u8 *glim, *gbest, *gold; static struct S *gd;
static void look(void *x) {
  static struct S *d;
  d = x;
  if (!d->n) return;
  if (gold) { if (d->p == gold) d->p = gbest; return; }
  if (d->p >= gbest && d->p < glim && d->p >= strp) { gbest = d->p; gd = d; }
}
static void scan(void) {
  static u8 *p, *q, *e; static u8 i;
  for (i = 0; i < sst_n; i++) look(sst + i);
  if (a.t == STR) look(&a.u.s);
  for (p = vartab; p != arytab; p += 6) { p = nextstr(p); if (!p) break; look(p + 3); }
  for (p = arytab; p < strend; p = e) {
    e = p + W(p + 3);
    if (*p == STR) for (q = p + 6 + (p[5] << 1); q < e; q += 3) look(q);
  }
}
/* the highest string moves up first; variables may share the bytes of one string */
static void gc(void) {
  static u8 *top; static u8 n;
  top = glim = strtop;
  for (;;) {
    gbest = strbot; gd = 0; gold = 0;
    scan();
    if (!gd) break;
    glim = gbest; n = gd->n; top -= n;
    if (top != gbest) { memmove(top, gbest, n); gold = gbest; gbest = top; scan(); }
  }
  strp = top;
}
static u8 *alloc(u8 n) {
  if (strp - strbot < n) { gc(); if (strp - strbot < n) error(14); }
  strp -= n;
  return strp;
}
void push(void) { if (sst_n == 10) error(16); sst[sst_n].n = a.u.s.n; sst[sst_n].p = a.u.s.p; sst_n++; }
/* a = a copy of n bytes at p; p may lie in the heap: then it is in sst[0..] and is fetched again by the caller */
void newstr(u8 n) { static u8 *p; a.t = INT; p = alloc(n); a.t = STR; a.u.s.n = n; a.u.s.p = p; }
static void strnb(char *s) { static u8 n; for (n = 0; s[n]; n++); newstr(n); __builtin_memcpy(a.u.s.p, s, n); }

/* ---- variables ---- */
/* COPY: is the next thing the name of an array and no text? */
u8 arrname(void) { u8 *p; u8 c = ch(); if (c < 'A' || c > 'Z') return 0; for (p = tp; (c = *p) >= '0' && c <= 'Z'; p++); return c != '$'; }
void room(u16 n) { if (strend + n + 20 > cs) error(7); }
u16 nm; u8 nt;
u8 zero[8];
u8 *find(u8 t, u16 name, u8 create) {
  static u8 *p, *q; static u8 n;
  p = findv(t, name);
  if (p || !create) return p;
  n = 3 + (t & 15);
  room(n);
  for (q = strend; q > arytab;) { q--; q[n] = *q; }
  p = arytab; arytab += n; strend += n;
  *p = t; W(p + 1) = name;
  for (q = p + 3; q < arytab; q++) *q = 0;
  return p + 3;
}
u8 *findary(u8 t, u16 name) {
  static u8 *p;
  for (p = arytab; p < strend; p += W(p + 3)) if (*p == t && W(p + 1) == name) return p;
  return 0;
}
u8 *newary(u8 t, u16 name, u8 nd, int *dim) {
  static u8 i; static unsigned long n; static u8 *p, *q;
  n = t;
  for (i = 0; i < nd; i++) { n *= (u16)(dim[i] + 1); if (n > 65535) error(9); }
  if (n > 32000) error(7);
  n += 6 + (nd << 1);
  room(n);
  p = strend; strend += n;
  *p = t; W(p + 1) = name; W(p + 3) = n; p[5] = nd;
  for (i = 0; i < nd; i++) W(p + 6 + (i << 1)) = dim[i] + 1;
  for (q = p + 6 + (nd << 1); q < strend; q++) *q = 0;
  return p;
}
u8 indexes(int *x) {
  u8 n = 0;
  tp++;
  do { if (n == 4) error(9); x[n] = evi(); if (x[n] < 0) fc(); n++; } while (have(','));
  if (!have(')')) need(']');
  return n;
}
static u8 *elem(u8 *p, u8 n, int *x) {
  static u16 o; static u8 i;
  if (p[5] != n) error(9);
  i = n - 1; o = x[i]; if (o >= W(p + 6 + (i << 1))) error(9);
  while (i) { i--; if ((u16)x[i] >= W(p + 6 + (i << 1))) error(9); o = o * W(p + 6 + (i << 1)) + x[i]; }
  i = *p;
  if (n == 1 && i == INT) return p + 8 + (o << 1);
  return p + 6 + (n << 1) + (i == INT ? o << 1 : i == SNG ? o << 2 : i == DBL ? o << 3 : o * 3);
}
/* fast.s reads the name and looks for it; here a new variable is made and the place in an array is found */
u8 *mkvar(void) { return find(nt, nm, 1); }
u8 *arrvar(void) {
  u8 t = nt; u16 name = nm;
  int x[4]; u8 n = indexes(x); static u8 *p; static u8 i;
  p = findary(t, name);
  if (!p) { static int d[4]; for (i = 0; i < n; i++) d[i] = 10; p = newary(t, name, n, d); }
  vt = t;
  return elem(p, n, x);
}
/* a whole number in a variable for fractions stays an int: 0, FF, then the int (a number whose first byte is 0 is zero); VARPTR makes it decimal */
void load(u8 *p, u8 t) {
  if (t & 12) {
    if (!*p) { seti(p[1] == 0xFF ? *(int *)(p + 2) : 0); return; }
    a.t = t;
    if (t == DBL) dacset(p); else { __builtin_memcpy(DAC, p, 4); W(DAC + 4) = 0; W(DAC + 6) = 0; }
    return;
  }
  a.t = t;
  if (t == INT) a.u.i = *(int *)p; else { a.u.s.n = *p; a.u.s.p = *(u8 **)(p + 1); }
}
void store(u8 *p, u8 t) {
  if (t == INT) { toint(); *(int *)p = a.u.i; }
  else if (t & 12) {
    if (a.t == INT) { W(p) = 0xFF00; *(int *)(p + 2) = a.u.i; return; }
    toflt();
    if (t == DBL) dacget(p); else { dsng(); __builtin_memcpy(p, DAC, 4); }
  }
  else {
    if (a.t != STR) error(13);
    if (a.u.s.n && a.u.s.p >= strtop) {                /* a part of a record or of a direct line: they change */
      static u8 *q; static u8 n;
      q = a.u.s.p; n = a.u.s.n; newstr(n); __builtin_memcpy(a.u.s.p, q, n);
    }
    *p = a.u.s.n; *(u8 **)(p + 1) = a.u.s.p; }
}

/* ---- expressions ---- */
void par(void) { need('('); ex(); need(')'); }
u8 optdigit(void) { u8 c = ch(); if (c >= 0x11 && c <= 0x1A) { tp++; return c - 0x11; } return 0; }
static void radix(u8 sh) {
  static u16 u; static char *o; static u8 c;
  need('('); u = evu(); need(')');
  o = nb + 17; *o = 0;
  do { c = u & ((1 << sh) - 1); *--o = c > 9 ? c + 55 : c + '0'; u >>= sh; } while (u);
  strnb(o);
}
static void inkey(void) {
  bios(0x9C);
  if (raf & 0x40) { a.t = STR; a.u.s.n = 0; a.u.s.p = zero; return; }
  bios(0x9F);
  { static u8 c; c = raf >> 8; newstr(1); a.u.s.p[0] = c; }
}
static void func(u8 c) {
  u8 n; int i;
  if (c <= 0x83 && c >= 0x81) {                       /* LEFT$ RIGHT$ MID$ */
    static u8 l, s;
    need('('); evs(); push(); need(',');
    i = evi(); if (i < 0 || i > 255 || (c == 0x83 && !i)) fc();
    n = 255;
    if (c == 0x83 && have(',')) n = evb();
    need(')');
    sst_n--; a.t = STR; a.u.s.n = sst[sst_n].n; a.u.s.p = sst[sst_n].p;
    l = a.u.s.n; s = 0;
    if (c == 0x81) { if (i < l) l = i; }
    else if (c == 0x82) { if (i < l) { s = l - i; l = i; } }
    else { if (i > l) l = 0; else { s = i - 1; l -= s; if (n < l) l = n; } }
    /* a part of a literal shares its bytes, a part of a string in the heap is copied. The whole stays on the stack meanwhile: gc() must not see a string inside of another */
    if (a.u.s.p >= strp && a.u.s.p < strtop && l) { push(); newstr(l); sst_n--; __builtin_memcpy(a.u.s.p, sst[sst_n].p + s, l); }
    else { a.u.s.n = l; a.u.s.p += s; }
    return;
  }
  if (c == 0x9B) { radix(4); return; }
  if (c == 0x9A) { radix(3); return; }
  if (c == 0x9D) { radix(1); return; }
  par();
  if (c == 0xA6 || c == 0xA7 || (c >= 0xAB && c <= 0xAD)) { fnum(c); return; }
  switch (c) {
    case 0x84: if (a.t != INT) { toflt(); seti(!DAC[0] ? 0 : DAC[0] & 0x80 ? -1 : 1); } else seti(a.u.i > 0 ? 1 : a.u.i < 0 ? -1 : 0); return;
    case 0x85: if (a.t != INT) { static u8 neg; toflt(); neg = DAC[0] & 0x80; if (dfix() && neg) { argset(one); dsub(); } shrink(); } return;
    case 0xA1: if (a.t != INT) { toflt(); dfix(); shrink(); } return;
    case 0x86: if (a.t == INT && a.u.i != -32768) { if (a.u.i < 0) a.u.i = -a.u.i; } else { toflt(); DAC[0] &= 0x7F; } return;
    case 0x87: case 0x88: case 0x89: case 0x8A: case 0x8B: case 0x8C: case 0x8D: case 0x8E: {
      static void (*const fs[])(void) = { dsqr, drnd, dsin, dlog, dexp, dcos, dtan, datn };
      toflt(); a.t = DBL; fs[c - 0x87](); return;
    }
    case 0x8F: if (a.t == STR) { gc(); setu(strp - strbot); } else setu(cs - strend); return;
    case 0x91: seti(tty); return;
    case 0x92: if (a.t != STR) error(13); seti(a.u.s.n); return;
    case 0x93: if (a.t == STR) error(13); numstr(); strnb(nb); return;
    case 0x94: if (a.t != STR) error(13); val(a.u.s.p, a.u.s.p + a.u.s.n); return;
    case 0x95: if (a.t != STR) error(13); if (!a.u.s.n) fc(); seti(*a.u.s.p); return;
    case 0x9C: seti(LPTPOS); return;
    case 0x9E: toint(); return;
    case 0x9F: toflt(); dsng(); a.t = SNG; return;
    case 0xA0: toflt(); a.t = DBL; return;
    case 0x97: case 0x98: {
      static u16 ad;
      ad = addr(); if (c == 0x98) vchk(ad); else if (ad == 0xFB3F) ad = (u16)&mact;
      if (c == 0x98) seti(vget(ad)); else seti(ad < 0x4000 ? slot0(ad) : ad == 0xF666 ? (u8)(u16)tp : B(ad)); /* CONTXT: a place in the text; programs know an MSX by it */
      return;
    }
  }
  if (c >= 0xA8 && c <= 0xAA) {                       /* CVI CVS CVD */
    static u8 *p;
    if (a.t != STR) error(13);
    n = c == 0xA8 ? 2 : c == 0xA9 ? 4 : 8;
    if (a.u.s.n < n) fc();
    p = a.u.s.p;
    if (n == 2) seti(*(int *)p); else load(p, n);
    return;
  }
  if (c >= 0xAE && c <= 0xB0) {                       /* MKI$ MKS$ MKD$ */
    static u8 b[8];
    if (c == 0xAE) { toint(); *(int *)b = a.u.i; n = 2; } else { toflt(); if (c == 0xAF) dsng(); dacget(b); n = c == 0xAF ? 4 : 8; }
    newstr(n); __builtin_memcpy(a.u.s.p, b, n);
    return;
  }
  toint(); i = a.u.i; n = i;
  if ((i & 0xFF00 && c != 0x90) || (c >= 0xA2 && c <= 0xA5 && n > (c == 0xA2 ? 2 : c == 0xA3 ? 4 : c == 0xA4 ? 12 : slot0(0x2D) ? 19 : 7))) fc();
  switch (c) {
    case 0x90: rbc = n; { static u8 v; v = 0;
      __asm
        ld a, (_rbc)
        ld c, a
        in a, (c)
        ld (_rbc), a
      __endasm; v = rbc; seti(v); } return;
    case 0x96: newstr(1); *a.u.s.p = n; return;
    case 0x99: newstr(n); while (n) a.u.s.p[--n] = ' '; return;
    case 0xA2: ra = n; bios(0xD5); seti(raf >> 8); return;
    case 0xA3: ra = n; bios(0xD8); seti(raf >> 8 ? -1 : 0); return;
    case 0xA4: if (!n) fc(); seti(slot0(0x2D) > 2 ? 0 : 255); return;
    case 0xA5: ra = n; bios(0xDB); { u8 v = raf >> 8; n &= 3; seti(n == 1 || n == 2 ? v : v ? -1 : 0); } return;
  }
  syn();
}
static void fn(void) {
  static u8 *d; u8 *save, *arg; u8 t, n = 0, i;
  u8 *vp[3]; u8 vty[3]; u8 old[3][8];
  parsename(); t = nt;
  d = find((nt << 4) | 2, nm, 0);
  if (!d) error(18);
  arg = *(u8 **)d;
  save = tp;
  tp = arg;
  if (have('(')) {
    do {
      if (n == 3) syn();
      vp[n] = var(1); vty[n] = vt;
      arg = tp; tp = save;
      need(n ? ',' : '(');
      ex();
      save = tp; tp = arg;
      if (vty[n] == STR) { if (sst_n == 10) error(16); __builtin_memcpy(sst + sst_n, vp[n], 3); sst_n++; } else __builtin_memcpy(old[n], vp[n], 8); /* gc() must see the old text */
      store(vp[n], vty[n]);
      n++;
    } while (have(','));
    need(')');
    arg = tp; tp = save; need(')'); save = tp; tp = arg;
  }
  need(0xEF);
  ex();
  for (i = n; i--;) __builtin_memcpy(vp[i], vty[i] == STR ? (u8 *)(sst + --sst_n) : old[i], vty[i]);
  if (t == INT) toint(); else if (t & 12) { if (a.t == STR) error(13); if (t == SNG && a.t != INT) dsng(); } else if (a.t != STR) error(13);
  tp = save;
}
static void usr(void) {
  u8 n = optdigit(); u8 *t;
  par(); t = tp;
  B(0xF663) = a.t;                                     /* VALTYP; the number is in DAC already */
  if (a.t == STR) { push(); W(0xF7F8) = (u16)(sst + --sst_n); } /* in TEMPST, as in the original: programs look for it at F67Ah */
  if (USRTAB[n] == 0x4018) fc();
  ucall(USRTAB[n]); tp = t;                            /* the program may have read a text of its own with our entries */
  n = B(0xF663);
  if (n == STR) { u8 *d = (u8 *)W(0xF7F8); a.u.s.n = *d; a.u.s.p = *(u8 **)(d + 1); }
  else if (n == SNG) { W(DAC + 4) = 0; W(DAC + 6) = 0; }
  a.t = n;
}
/* what prim() of fast.s leaves to us: everything but whole numbers and variables; tp is behind c */
void prim2(u8 c) {
  u8 t;
  if ((c >= '0' && c <= '9') || c == '.') { u8 *e = tp; while ((*e >= '0' && *e <= '9') || *e == '.' || *e == ' ') e++; tp = val(tp - 1, e); return; } /* SET PAGE1,1: behind a name digits stay digits */
  if ((u8)(c - 'a') < 26) { u8 *p; tp--; p = var(0); load(p, vt); return; } /* DRAW "r=a(i);" */
  switch (c) {
    case 0: case ':': tp--; error(24);
    case 0xE9: fc();                                  /* ATTR$ */
    case 0xEA: dski(0); return;
    case 0x0B: case 0x0C: seti(*(int *)tp); tp += 2; return;
    case 0x0E: setu(*(u16 *)tp); tp += 2; return;
    case 0x1D: load(tp, SNG); tp += 4; return;
    case 0x1F: load(tp, DBL); tp += 8; return;
    case '(': ex(); need(')'); return;
    case '"': a.t = STR; a.u.s.p = tp; for (t = 0; *tp && *tp != '"'; tp++) t++; a.u.s.n = t; if (*tp) tp++; return;
    case '&': tp = val(tp - 1, (u8 *)0xFFFF); return;   /* &B; &H and &O in a text that machine code reads with our entries */
    case 0xF1: ev(12); return;
    case 0xF2: ev(12); if (a.t == INT && a.u.i != -32768) a.u.i = -a.u.i; else { toflt(); dneg(); } return;
    case 0xE0: ev(7); toint(); a.u.i = ~a.u.i; return;
    case 0xFF: c = *tp++; func(c); return;
    case 0xDE: fn(); return;
    case 0xDD: usr(); return;
    case 0xE1: setu(ERRLIN); return;
    case 0xE2: seti(ERRFLG); return;
    case 0xCB: setu(JIFFY); return;
    case 0xE8: seti(CSRY - 1); return;
    case 0xEC: inkey(); return;
    case 0xC7: getsprite(); return;
    case 0xC1: { u8 n; need('('); n = evb(); need(')'); if (n > 3) fc(); if (n == 3) n = 4; n = n ? mact & n : mon; if (n) n = 0xFF; seti((signed char)n); return; }
    case 0x85: inputs(); return;
    case 0xE5: instr(); return;
    case 0xED: { static int x, y; static int gx0, gy0; gx0 = gx; gy0 = gy; xy(); x = gx; y = gy; gx = gx0; gy = gy0; seti(point(x, y)); return; }
    case 0xC9: base(); return;
    case 0xC8: vdpget(); return;
    case 0xE7: varptr(); return;
    case 0xE3: {                                       /* STRING$ */
      u8 n; need('('); n = evb(); need(','); ex();
      if (a.t == STR) { if (!a.u.s.n) fc(); c = *a.u.s.p; } else { toint(); c = a.u.i; }
      need(')'); newstr(n); while (n) a.u.s.p[--n] = c;
      return;
    }
  }
  syn();
}

static signed char order(struct S *x) {               /* x ? a */
  static u8 i, n;
  n = x->n < a.u.s.n ? x->n : a.u.s.n;
  for (i = 0; i < n; i++) if (x->p[i] != a.u.s.p[i]) return x->p[i] < a.u.s.p[i] ? -1 : 1;
  return x->n < a.u.s.n ? -1 : x->n > a.u.s.n;
}
/* ev() of fast.s: the operator at tp with the rank p; to its left is a string or a number that is not whole */
static void arith(u8 c, u8 r);
static void rel(signed char o, u8 r) { seti(r & (o > 0 ? 1 : o ? 4 : 2) ? -1 : 0); }  /* o: more, the same, less; r: what is asked */
static struct V ll;
void evop(u8 p) {
  u8 c = *tp, r = 0; struct V l;
  if (p == 7) { static u8 k; while ((k = ch()) >= 0xEE && k <= 0xF0) { r |= k == 0xEE ? 1 : k == 0xEF ? 2 : 4; tp++; } } else tp++;
  l = a;
  if (l.t == STR) push();
  ev(p + 1);
  if (l.t == STR) {
    static struct S *x; static signed char o;
    if (a.t != STR) error(13);
    if (r) { x = sst + --sst_n; o = order(x); rel(o, r); return; }
    if (c != 0xF1) error(13);
    push();
    { static u16 n; n = sst[sst_n - 1].n + sst[sst_n - 2].n; if (n > 255) error(15); newstr(n); }
    x = sst + (sst_n -= 2);
    if (x->n) __builtin_memcpy(a.u.s.p, x->p, x->n);
    if (x[1].n) __builtin_memcpy(a.u.s.p + x->n, x[1].p, x[1].n);
    return;
  }
  ll = l;
  arith(c, r);
}
/* the whole number ax to the left, the operator ac, the comparison ar */
int ax; u8 ac, ar;
void mixi(void) { ll.t = INT; ll.u.i = ax; arith(ac, ar); }
/* ll c a */
static void arith(u8 c, u8 r) {
  if (a.t == STR) error(13);
  if (c >= 0xF6) {
    static int x, y;
    toint(); y = a.u.i;
    if (ll.t == INT) x = ll.u.i; else { a = ll; toint(); x = a.u.i; }
    switch (c) {
      case 0xF6: x &= y; break;
      case 0xF7: x |= y; break;
      case 0xF8: x ^= y; break;
      case 0xF9: x = ~(x ^ y); break;
      case 0xFA: x = ~x | y; break;
      default: if (!y) error(11); if (c == 0xFB) x %= y; else x /= y;
    }
    seti(x);
    return;
  }
  if (c == 0xF3 && ll.t == INT && a.t == INT && ll.u.i < 182 && ll.u.i > -182 && a.u.i < 181 && a.u.i > -181) { a.u.i *= ll.u.i; return; }
  toflt(); dac2arg();
  if (ll.t == INT) itod(ll.u.i); else dacset((u8 *)&ll.d);
  if (r) { static signed char o; o = dcmp(); rel(o, r); return; }
  a.t = DBL;
  switch (c) {
    case 0xF1: dadd(); break;
    case 0xF2: dsub(); break;
    case 0xF3: dmul(); break;
    case 0xF4: ddiv(); break;
    default: dpow();
  }
}


/* an MSX has 16 KB of video memory */
void vchk(u16 ad) { if (ad >= 0x4000 && !slot0(0x2D)) fc(); }
/* from SCREEN 5 on an address counts from the page that is drawn to */
void vset(u16 ad) {
  __asm__("di");
  if (SCRMOD > 4) { VC = (ad >> 14) + (B(0xFAF6) << (SCRMOD > 6 ? 2 : 1)); VC = 0x8E; }
  VC = ad; VC = (ad >> 8) & 0x3F; __asm__("ei"); }
u8 vget(u16 ad) { vset(ad); return VD; }
void vouts(const u8 *p, u16 n);
/* n bytes to the video memory, not over a border of 16 KB */
void vcopy(u16 ad, const u8 *p, u16 n) { vset(ad); __asm__("di"); VC = ad; VC = ((ad >> 8) & 0x3F) | 0x40; __asm__("ei"); vouts(p, n); }
void vput(u16 ad, u8 v) { vset(ad); __asm__("di"); VC = ad; VC = ((ad >> 8) & 0x3F) | 0x40; __asm__("ei"); VD = v; }

/* ---- the little languages of DRAW and PLAY ---- */
u8 *mp, *me; u8 mgot;                    /* mgot: there was a number */
/* a register beyond 7, with its copy for VDP(n) */
void vreg(u8 r, u8 v) { __asm__("di"); VC = v; VC = r | 0x80; __asm__("ei"); if (r < 8) B(0xF3DF + r) = v; else if (r < 24) B(0xFFE7 - 8 + r) = v; else if (r < 28) B(0xFFFA - 25 + r) = v; }
