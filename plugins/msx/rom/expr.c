#include "basic.h"
#include "core.h"
#include <math.h>
float far_expf(float), far_logf(float), far_sinf(float), far_cosf(float), far_tanf(float), far_atanf(float), far_sqrtf(float); /* rom.s */
/* The interpreter. The program is kept in the short form of the MSX (tokens), its numbers with a fraction as IEEE single precision. */
struct V a;
u8 *tp, *ln, *cs;       /* text, line, end of the memory, end of the variables, stack of FOR and GOSUB */
u8 ra; u16 raf, rbc, rde, rhl;
u16 basesp;
u8 vt;
u8 *st;
u16 strsize;
u8 *errtp, *errtx, *errln, *errt; u8 inerr;
u8 ev_on, ev_str, sst_n, chan, brk;
u16 seed, seed2;


void error(u8 n) { errn = n; throw_(); }
u8 ch(void) { while (*tp == ' ') tp++; return *tp; }
u8 have(u8 c) { if (ch() == c) { tp++; return 1; } return 0; }
void need(u8 c) { if (!have(c)) error(2); }
void syn(void) { error(2); }
void fc(void) { error(5); }

/* ---- output ---- */
static void con(u8 c) { ra = c; bios(0xA2); }
void out(u8 c) { if (chan) grpout(c); else con(c); }
void outs(const char *s) { while (*s) out(*s++); }
void nl(void) { out(13); out(10); }
void text(void) { chan = 0; if (SCRMOD > 1) { ra = 0; bios(0x5F); } }

/* ---- numbers ---- */
void toflt(void) { static int i; if (a.t == INT) { i = a.u.i; a.u.f = i; a.t = FLT; } else if (a.t == STR) error(13); }
void toint(void) {
  static float f;
  if (a.t == INT) return;
  if (a.t == STR) error(13);
  f = a.u.f;
  if (f >= 32768.0f || f <= -32769.0f) error(6);
  a.u.i = (int)f; a.t = INT;
}
int evi(void) { ex(); toint(); return a.u.i; }
u8 evb(void) { static int i; i = evi(); if (i & 0xFF00) fc(); return i; }
u16 evu(void) {
  static float f;
  ex();
  if (a.t == INT) return a.u.i;
  toflt(); f = a.u.f;
  if (f >= 65536.0f || f <= -32769.0f) error(6);
  return f < 0 ? (u16)(int)f : (u16)f;
}
float evf(void) { ex(); toflt(); return a.u.f; }
void evs(void) { ex(); if (a.t != STR) error(13); }
void seti(int i) { a.t = INT; a.u.i = i; }
void setf(float f) { a.t = FLT; a.u.f = f; }
void setu(u16 u) { if (u & 0x8000) setf((float)u); else seti(u); }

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
  for (p = vartab; p < arytab; p += 3 + (*p & 7)) if (*p == STR) look(p + 3);
  for (p = arytab; p < strend; p = e) {
    e = p + W(p + 3);
    if (*p == STR) for (q = p + 6 + (p[5] << 1); q < e; q += 3) look(q);
  }
}
/* the highest string moves up first; variables may share the bytes of one string */
static void gc(void) {
  static u8 *top, *q, *e; static u8 n;
  top = glim = strtop;
  for (;;) {
    gbest = strbot; gd = 0; gold = 0;
    scan();
    if (!gd) break;
    glim = gbest; n = gd->n; q = top; top -= n;
    if (top != gbest) { e = gbest + n; do *--q = *--e; while (--n); gold = gbest; gbest = top; scan(); }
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
static void strnb(char *s) { static u8 n, i; for (n = 0; s[n]; n++); newstr(n); for (i = 0; i < n; i++) a.u.s.p[i] = s[i]; }

/* ---- variables ---- */
void room(u16 n) { if (strend + n + 20 > cs) error(7); }
u16 nm; u8 nt;
void parsename(void) {
  static u8 c;
  c = ch();
  if (c < 'A' || c > 'Z') syn();
  nt = deft[c - 'A']; nm = c; tp++;
  c = *tp;
  if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) { nm |= c << 8; do c = *++tp; while ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')); }
  if (c == '%') { nt = INT; tp++; } else if (c == '$') { nt = STR; tp++; } else if (c == '!' || c == '#') { nt = FLT; tp++; }
}
u8 zero[4];
u8 *find(u8 t, u16 name, u8 create) {
  static u8 *p, *q; static u8 n;
  p = findv(t, name);
  if (p || !create) return p;
  n = 3 + (t & 7);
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
  for (i = 0; i < nd; i++) { n *= (u16)(dim[i] + 1); if (n > 40000) error(7); }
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
  o = 0;
  for (i = n; i--;) { if ((u16)x[i] >= W(p + 6 + (i << 1))) error(9); o = o * W(p + 6 + (i << 1)) + x[i]; }
  i = *p;
  return p + 6 + (n << 1) + (i == INT ? o << 1 : i == FLT ? o << 2 : o * 3);
}
u8 *var(u8 create) {
  u8 c, t; u16 name;
  parsename();
  c = ch(); t = nt; name = nm;
  if (c == '(' || c == '[') {
    int x[4]; u8 n = indexes(x); static u8 *p; static u8 i;
    p = findary(t, name);
    if (!p) { static int d[4]; for (i = 0; i < n; i++) d[i] = 10; p = newary(t, name, n, d); }
    vt = t;
    return elem(p, n, x);
  }
  vt = t;
  {
    static u8 *q;
    q = find(t, name, create);
    return q ? q : zero;
  }
}
/* a whole number in a variable with a fraction stays an int: the upper half is FFFF, which no number of IEEE that we make has */
void load(u8 *p, u8 t) {
  if (t == FLT) { if (W(p + 2) == 0xFFFF) t = INT; else if (!W(p + 2)) { seti(0); return; } }
  a.t = t;
  if (t == INT) a.u.i = *(int *)p; else if (t == FLT) a.u.f = *(float *)p; else { a.u.s.n = *p; a.u.s.p = *(u8 **)(p + 1); }
}
void store(u8 *p, u8 t) {
  if (t == INT) { toint(); *(int *)p = a.u.i; }
  else if (t == FLT) { if (a.t == INT) { *(int *)p = a.u.i; W(p + 2) = 0xFFFF; } else { toflt(); *(float *)p = a.u.f; } }
  else { if (a.t != STR) error(13); *p = a.u.s.n; *(u8 **)(p + 1) = a.u.s.p; }
}

/* ---- expressions ---- */
void par(void) { need('('); ex(); need(')'); }
u8 optdigit(void) { u8 c = ch(); if (c >= 0x11 && c <= 0x1A) { tp++; return c - 0x11; } return 0; }
static void rnd(void) {
  static float f; static unsigned long s; static u8 *q;
  f = a.u.f;
  if (f < 0) { q = (u8 *)&f; seed = (q[0] | q[1] << 8) ^ 0x5A5A; seed2 = q[2] ^ 0x35; }
  s = ((unsigned long)seed2 << 16) | seed;
  if (f != 0) { s = (s * 214013UL + 2531011UL) & 0xFFFFFFUL; seed = s; seed2 = (s >> 16) & 0xFF; }
  setf((float)s / 16777216.0f);
}
static void power(void) {
  static float x, y, r; static u16 n;
  /* x is in sst-free storage, set by the caller */
  x = *(float *)0xF847; y = a.u.f;
  if (y == floorf(y) && y < 100.0f && y > -100.0f) {
    n = y < 0 ? (u16)-y : (u16)y; r = 1.0f;
    for (; n; n >>= 1) { if (n & 1) r *= x; if (n > 1) x *= x; }
    setf(y < 0 ? 1.0f / r : r);
  } else if (x == 0) setf(0);
  else { if (x < 0) fc(); setf(far_expf(y * far_logf(x))); }
}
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
    a.u.s.n = l; a.u.s.p += s;                        /* a part shares the bytes of the whole */
    if (a.u.s.p >= strp && a.u.s.p < strtop && l) { push(); newstr(l); sst_n--; __builtin_memcpy(a.u.s.p, sst[sst_n].p, l); }
    return;
  }
  if (c == 0x9B) { radix(4); return; }
  if (c == 0x9A) { radix(3); return; }
  if (c == 0x9D) { radix(1); return; }
  par();
  switch (c) {
    case 0x84: if (a.t != INT) { toflt(); seti(a.u.f > 0 ? 1 : a.u.f < 0 ? -1 : 0); } else seti(a.u.i > 0 ? 1 : a.u.i < 0 ? -1 : 0); return;
    case 0x85: if (a.t != INT) { toflt(); a.u.f = floorf(a.u.f); if (a.u.f < 32768.0f && a.u.f > -32769.0f) toint(); } return;
    case 0xA1: if (a.t != INT) { toflt(); a.u.f = a.u.f < 0 ? ceilf(a.u.f) : floorf(a.u.f); } return;
    case 0x86: if (a.t == INT && a.u.i != -32768) { if (a.u.i < 0) a.u.i = -a.u.i; } else { toflt(); if (a.u.f < 0) a.u.f = -a.u.f; } return;
    case 0x87: toflt(); if (a.u.f < 0) fc(); a.u.f = far_sqrtf(a.u.f); return;
    case 0x88: toflt(); rnd(); return;
    case 0x89: toflt(); a.u.f = far_sinf(a.u.f); return;
    case 0x8A: toflt(); if (a.u.f <= 0) fc(); a.u.f = far_logf(a.u.f); return;
    case 0x8B: toflt(); a.u.f = far_expf(a.u.f); return;
    case 0x8C: toflt(); a.u.f = far_cosf(a.u.f); return;
    case 0x8D: toflt(); a.u.f = far_tanf(a.u.f); return;
    case 0x8E: toflt(); a.u.f = far_atanf(a.u.f); return;
    case 0x8F: if (a.t == STR) { gc(); setu(strp - strbot); } else setu(cs - strend); return;
    case 0x91: seti(CSRX - 1); return;
    case 0x92: if (a.t != STR) error(13); seti(a.u.s.n); return;
    case 0x93: if (a.t == STR) error(13); numstr(); strnb(nb); return;
    case 0x94: if (a.t != STR) error(13); val(a.u.s.p, a.u.s.p + a.u.s.n); return;
    case 0x95: if (a.t != STR) error(13); if (!a.u.s.n) fc(); seti(*a.u.s.p); return;
    case 0x9E: toint(); return;
    case 0x9F: case 0xA0: toflt(); return;
    case 0x97: case 0x98: {
      static u16 ad;
      if (a.t != INT) { toflt(); ad = a.u.f < 0 ? (u16)(int)a.u.f : (u16)a.u.f; } else ad = a.u.i;
      if (c == 0x98) seti(vget(ad)); else seti(ad < 0x4000 ? slot0(ad) : B(ad));
      return;
    }
  }
  toint(); i = a.u.i; n = i;
  if (i & 0xFF00) fc();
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
    case 0xA4: seti(0); return;
    case 0xA5: ra = n; bios(0xDB); seti(raf >> 8); return;
    case 0xAB: seti(-1); return;
  }
  syn();
}
static void fn(void) {
  static u8 *d; u8 *save, *arg; u8 t, n = 0, i;
  u8 *vp[3]; u8 vty[3]; u8 old[3][4];
  parsename(); t = nt;
  d = find(0x82, nm | (nt << 13), 0);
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
      __builtin_memcpy(old[n], vp[n], 4);
      if (vty[n] == INT) old[n][3] = 0;
      store(vp[n], vty[n]);
      n++;
    } while (have(','));
    need(')');
    arg = tp; tp = save; need(')'); save = tp; tp = arg;
  }
  need(0xEF);
  ex();
  for (i = n; i--;) __builtin_memcpy(vp[i], old[i], vty[i]);
  if (t == INT) toint(); else if (t == FLT) toflt(); else if (a.t != STR) error(13);
  tp = save;
}
static void usr(void) {
  u8 n = optdigit();
  par();
  B(0xF663) = a.t == FLT ? 8 : a.t;
  if (a.t == INT) W(0xF7F8) = a.u.i;
  else if (a.t == STR) { B(0xF7F0) = a.u.s.n; W(0xF7F1) = (u16)a.u.s.p; W(0xF7F8) = 0xF7F0; }
  if (USRTAB[n] == 0x4018) fc();
  ucall(USRTAB[n]);
  if (B(0xF663) == INT) seti(W(0xF7F8));
}
void prim(void) {
  u8 c = ch(), t;
  if (c >= 'A' && c <= 'Z') { static u8 *p; p = var(0); load(p, vt); return; }
  tp++;
  if (c >= 0x11 && c <= 0x1A) { seti(c - 0x11); return; }
  switch (c) {
    case 0x0F: seti(*tp++); return;
    case 0x0B: case 0x0C: case 0x1C: seti(*(int *)tp); tp += 2; return;
    case 0x0E: setu(*(u16 *)tp); tp += 2; return;
    case 0x1D: setf(*(float *)tp); tp += 4; return;
    case 0x1F: setf(*(float *)tp); tp += 8; return;
    case '(': ex(); need(')'); return;
    case '"': a.t = STR; a.u.s.p = tp; for (t = 0; *tp && *tp != '"'; tp++) t++; a.u.s.n = t; if (*tp) tp++; return;
    case '&': if ((*tp & 0xDF) == 'B') { static u16 u; u = 0; for (tp++; *tp == '0' || *tp == '1'; tp++) u = u << 1 | (*tp & 1); seti(u); return; } break;
    case 0xF1: ev(12); return;
    case 0xF2: ev(12); if (a.t == INT && a.u.i != -32768) a.u.i = -a.u.i; else { toflt(); a.u.f = -a.u.f; } return;
    case 0xE0: ev(7); toint(); a.u.i = ~a.u.i; return;
    case 0xFF: c = *tp++; if (c == 0xA3 && 0) return; func(c); return;
    case 0xDE: fn(); return;
    case 0xDD: usr(); return;
    case 0xE1: setu(errln ? W(errln + 2) : 0); return;
    case 0xE2: seti(errn); return;
    case 0xCB: setu(JIFFY); return;
    case 0xE8: seti(CSRY - 1); return;
    case 0xEC: inkey(); return;
    case 0xED: { static int x, y; need('('); x = evi(); need(','); y = evi(); need(')'); seti(point(x, y)); return; }
    case 0xC9: { static u8 n; static const u16 bs[] = { 0, 0, 0x800, 0, 0, 0x1800, 0x2000, 0, 0x1B00, 0x3800, 0x1800, 0x2000, 0, 0x1B00, 0x3800, 0x800, 0, 0, 0x1B00, 0x3800 };
      need('('); n = evb(); need(')'); if (n > 19) fc(); seti(bs[n]); return; }
    case 0xC8: { static u8 n; need('('); n = evb(); need(')'); if (n > 8) fc(); seti(B(n == 8 ? 0xF3E7 : 0xF3DF + n)); return; }
    case 0xE7: need('('); { static u8 *p; p = var(1); setu((u16)p); } need(')'); return;
    case 0xE3: {                                       /* STRING$ */
      u8 n; need('('); n = evb(); need(','); ex();
      if (a.t == STR) { if (!a.u.s.n) fc(); c = *a.u.s.p; } else { toint(); c = a.u.i; }
      need(')'); newstr(n); while (n) a.u.s.p[--n] = c;
      return;
    }
    case 0xE5: {                                       /* INSTR */
      static u8 i, j; u8 s = 1; static struct S *x;
      need('('); ex();
      if (a.t != STR) { toint(); if (a.u.i < 1 || a.u.i > 255) fc(); s = a.u.i; need(','); evs(); }
      push(); need(','); evs(); need(')');
      x = sst + --sst_n;
      for (i = s - 1; ; i++) {
        if ((u16)i + a.u.s.n > x->n || i == 255) { seti(0); return; }
        for (j = 0; j < a.u.s.n && x->p[i + j] == a.u.s.p[j]; j++);
        if (j == a.u.s.n) { seti(i + 1); return; }
      }
    }
  }
  syn();
}

static const u8 prec[] = { 7, 7, 7, 8, 8, 11, 11, 13, 5, 4, 3, 2, 1, 9, 10 };
static signed char order(struct S *x) {               /* x ? a */
  static u8 i, n;
  n = x->n < a.u.s.n ? x->n : a.u.s.n;
  for (i = 0; i < n; i++) if (x->p[i] != a.u.s.p[i]) return x->p[i] < a.u.s.p[i] ? -1 : 1;
  return x->n < a.u.s.n ? -1 : x->n > a.u.s.n;
}
void ev(u8 min) {
  u8 c, p, r; struct V l;
  prim();
  for (;;) {
    c = ch();
    if (c < 0xEE || c > 0xFC) return;
    p = prec[c - 0xEE];
    if (p < min) return;
    r = 0;
    if (p == 7) { while ((c = ch()) >= 0xEE && c <= 0xF0) { r |= c == 0xEE ? 1 : c == 0xEF ? 2 : 4; tp++; } } else tp++;
    l.t = a.t; l.u.f = a.u.f;
    if (l.t == STR) push();
    ev(p + 1);
    if (l.t == STR) {
      static struct S *x; static signed char o;
      if (a.t != STR) error(13);
      if (r) { x = sst + --sst_n; o = order(x); seti((o > 0 && (r & 1)) || (o == 0 && (r & 2)) || (o < 0 && (r & 4)) ? -1 : 0); continue; }
      if (c != 0xF1) error(13);
      push();
      { static u16 n; n = sst[sst_n - 1].n + sst[sst_n - 2].n; if (n > 255) error(15); newstr(n); }
      x = sst + (sst_n -= 2);
      if (x->n) __builtin_memcpy(a.u.s.p, x->p, x->n);
      if (x[1].n) __builtin_memcpy(a.u.s.p + x->n, x[1].p, x[1].n);
      continue;
    }
    if (a.t == STR) error(13);
    if (p < 7 || p == 9 || p == 10) {
      static int x, y;
      toint(); y = a.u.i;
      if (l.t == INT) x = l.u.i; else { setf(l.u.f); toint(); x = a.u.i; }
      switch (c) {
        case 0xF6: x &= y; break;
        case 0xF7: x |= y; break;
        case 0xF8: x ^= y; break;
        case 0xF9: x = ~(x ^ y); break;
        case 0xFA: x = ~x | y; break;
        default: if (!y) error(11); if (c == 0xFB) x %= y; else x /= y;
      }
      seti(x);
      continue;
    }
    if (l.t == INT && a.t == INT) {
      static int x, y, z;
      x = l.u.i; y = a.u.i;
      if (r) { seti((x > y && (r & 1)) || (x == y && (r & 2)) || (x < y && (r & 4)) ? -1 : 0); continue; }
      if (c == 0xF1) { z = x + y; if (((x ^ z) & (y ^ z)) >= 0) { a.u.i = z; continue; } }
      if (c == 0xF2) { z = x - y; if (((x ^ y) & (x ^ z)) >= 0) { a.u.i = z; continue; } }
      if (c == 0xF3 && x < 182 && x > -182 && y < 181 && y > -181) { a.u.i = x * y; continue; }
    }
    {
      static float x, y;
      toflt(); y = a.u.f;
      if (l.t == INT) { static int i; i = l.u.i; x = i; } else x = l.u.f;
      if (r) { seti((x > y && (r & 1)) || (x == y && (r & 2)) || (x < y && (r & 4)) ? -1 : 0); continue; }
      switch (c) {
        case 0xF1: a.u.f = x + y; break;
        case 0xF2: a.u.f = x - y; break;
        case 0xF3: a.u.f = x * y; break;
        case 0xF4: if (y == 0) error(11); a.u.f = x / y; break;
        default: *(float *)0xF847 = x; power();
      }
      if ((W((u8 *)&a.u.f + 2) & 0x7F80) == 0x7F80) error(6);
    }
  }
}
void ex(void) { ev(1); }


void vset(u16 ad) { __asm__("di"); VC = ad; VC = (ad >> 8) & 0x3F; __asm__("ei"); }
u8 vget(u16 ad) { vset(ad); return VD; }
void vput(u16 ad, u8 v) { __asm__("di"); VC = ad; VC = ((ad >> 8) & 0x3F) | 0x40; __asm__("ei"); VD = v; }
