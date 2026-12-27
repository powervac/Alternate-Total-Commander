#include "basic.h"
#include "core.h"
/* The statements. */
#pragma codeseg CODE1
#pragma constseg CODE1
static u8 *evl[8]; 
#define trig B(0xFF4D)
#define ivl W(0xFF4E)
#define inext W(0xFF50)
extern u8 spj, spw;                                    /* sprites: the clock of the last meeting, one waits (rom.s) */
void restart(void); void run(void);
/* the number + 80h, then the text */
static const char msgs[] = "\x81" "NEXT without FOR" "\x82" "Syntax error" "\x83" "RETURN without GOSUB" "\x84" "Out of DATA" "\x85" "Illegal function call" "\x86" "Overflow" "\x87" "Out of memory" "\x88" "Undefined line number" "\x89" "Subscript out of range" "\x8a" "Redimensioned array" "\x8b" "Division by zero" "\x8c" "Illegal direct" "\x8d" "Type mismatch" "\x8e" "Out of string space" "\x8f" "String too long" "\x90" "String formula too complex" "\x91" "Can't CONTINUE" "\x92" "Undefined user function" "\x93" "Device I/O error" "\x94" "Verify error" "\x95" "No RESUME" "\x96" "RESUME without error" "\x98" "Missing operand" "\x99" "Line buffer overflow" "\xb2" "FIELD overflow" "\xb3" "Internal error" "\xb4" "Bad file number" "\xb5" "File not found" "\xb6" "File already open" "\xb7" "Input past end" "\xb8" "Bad file name" "\xb9" "Direct statement in file" "\xba" "Sequential I/O only" "\xbb" "File not OPEN" "\xbc" "Bad FAT" "\xbd" "Bad file mode" "\xbe" "Bad drive name" "\xbf" "Bad sector number" "\xc0" "File still open" "\xc1" "File already exists" "\xc2" "Disk full" "\xc3" "Too many files" "\xc4" "Disk write protected" "\xc5" "Disk I/O error" "\xc6" "Disk offline" "\xc7" "Rename across disk";

/* ---- lines ---- */
u8 *line(u16 n) {
  static u8 *p;
  for (p = (u8 *)0x8001; W(p); p = (u8 *)W(p)) if (W(p + 2) == n) return p;
  return 0;
}
void hook(u16 addr); void bdosset(void); void boot(void);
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
u8 jump;                          /* tp is at the start of a statement */
static void go(u8 *p) { if (!p) error(8); ln = p; tp = p + 4; jump = 1; }
u8 skiptok(void);                        /* fast.s: one token */
static void skipline(void) { while (*tp) skiptok(); }

/* ---- the stack of FOR and GOSUB ---- */
static const u8 rnd0[] = { 0x40, 0x64, 0x96, 0x51, 0x37, 0x23, 0x58 };
void clearvars(void) {
  static u8 i;
  contp = 0;
  arytab = strend = vartab;
  strp = strtop; sst_n = 0;
  cs = (u8 *)(basesp - CSTACK);
  errtp = 0; inerr = 0; dp = (u8 *)0x8000; ev_on = ev_str = 0; ivl = 0; kon = kpend = kstr = 0;
  for (i = 0; i < 10; i++) evk[i] = 0;
  plinit();
  for (i = 0; i < 26; i++) deft[i] = DBL;
  for (i = 0; i < 7; i++) B(0xF858 + i) = rnd0[i];
}
void layout(void) {
  strtop = RECBUF(disk ? maxf : 1); strbot = strtop - strsize;
  if (!disk) {
    secbuf = strtop;
    if (strbot < vartab + CSTACK + 60) { secbuf = 0; strtop = himem; strbot = strtop - strsize; } /* CLEAR left little memory: no files with data on the tape */
  }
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
  if (p >= arytab) syn();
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
/* NEXT that is not a count in whole numbers (fast.s) */
void next2(void) {
  static u8 *p; static u8 more;
  for (;;) {
    p = 0; more = 0;
    if (ch() >= 'A' && *tp <= 'Z') { p = var(0); more = 1; } else if (*tp && *tp != ':' && *tp != 0xA1) syn();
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
void s_let(void); u8 toelse(void);            /* fast.s */
/* IF behind its expression; the usual case is done in fast.s: a true whole number, then THEN */
void if2(void) {
  static u8 c, yes;
  if (jump) { go(target()); return; }                  /* fast.s has seen THEN and a line number */
  if (a.t == STR) error(13);
  yes = a.t == INT ? a.u.i != 0 : DAC[0] != 0;
  have(',');
  if (!have(0xDA) && ch() != 0x89) syn();
  if (!yes && !toelse()) return;
  c = ch();
  jump = 2;
  if (c == 0x0E || c == 0x0D) go(target());
}
/* a string or a number of a DATA line or an answer to INPUT: from *p up to a comma, a colon (only DATA) or the end */
/* returns 0 when it is not what t needs */
static u8 *item(u8 *p, u8 *to, u8 t, u8 colon) {
  u8 *f; static u8 *e; static u8 c, q; u8 bad = 0;
  while (*p == ' ') p++;
  q = *p == '"';
  e = p;
  if (q) { p++; for (e = p; *e && *e != '"'; e++); }
  else while ((c = *e) && c != ',' && !(colon && c == ':')) e++;
  f = e;
  if (q && *f) { f++; while (*f == ' ') f++; }
  if (*f && *f != ',' && !(colon && *f == ':')) bad = 1;
  if (t == STR) {
    static u8 n, i;
    n = e - p;
    if (colon) { a.t = STR; a.u.s.n = n; a.u.s.p = p; } else { newstr(n); for (i = 0; i < n; i++) a.u.s.p[i] = p[i]; }
    store(to, STR);
  } else { u8 *x; if (q) { seti(0); bad = 1; } else { x = val(p, e); while (*x == ' ') x++; if (x != e) bad = 1; } store(to, t); } /* also a wrong item leaves something */
  return bad ? 0 : f;
}
static void s_read(void) {
  u8 *p, *d; u8 t;
  do {
    p = var(1); t = vt; d = dp;
    if (*d == ',') d++;
    else {
      u8 *keep = tp;
      tp = dp;
      for (;;) {
        for (;;) {                                     /* only at the start of a statement: not behind THEN and ELSE */
          if (ch() == 0x84) { tp++; goto got; }
          while (*tp && *tp != ':') skiptok();
          if (!*tp) break;
          tp++;
        }
        if (!W(tp + 1)) { tp = keep; error(4); }
        W(0xF6A3) = W(tp + 3);                         /* DATLIN: the line for an error */
        tp += 5;
      }
got:  d = tp; tp = keep;
    }
    d = item(d, p, t, 1);
    if (!d) error(0x82);
    dp = d;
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
  u8 *p; u8 t; static u8 n, c, q, file;
  file = evb();
  need(',');
  do {
    p = var(1); t = vt; n = 0; q = 0;
    finsel(file);
    if (whole && t != STR) error(13);
    if (fend) error(55);
    if (!whole) {
      do c = fgetc_(); while (!fend && (c == ' ' || c == 13 || c == 10));
      if (c == '"' && t == STR) q = 1; else if (c > ' ') lbuf[n++] = c;
      if (c == ',') { n = 0; goto got; }
    }
    while (!fend && n < 250) {
      c = fgetc_();
      if (q) { if (c == '"') { q = 2; break; } }
      else if (c == 13) { if (!fend && fpeek == 10) fgetc_(); break; }
      else if (!whole && (c == ',' || (c == ' ' && t != STR))) break;
      if (c != 10 || whole) lbuf[n++] = c;
    }
    if (q == 2 || (c == ' ' && t != STR)) while (!fend && (fpeek == ' ' || fpeek == ',' || fpeek == 13 || fpeek == 10)) { c = fgetc_(); if (c == ',' || (c == 13 && fpeek != 10) || c == 10) break; }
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
    q = item(q, p, t, 0);
    if (!q) { outs("?Redo from start\r\n"); goto again; }
    if (!have(',')) break;
    if (*q == ',') q++; else { outs("?? "); getline(); if (brk) return; q = lbuf; }
  }
  if (*q) outs("?Extra ignored\r\n");
}
/* PRINT writes letters into the video memory itself, as long as they stay in the line: through the BIOS every one of them costs two changes of the slots.
   Not after CHR$(1) or ESC, with a visible cursor or when somebody wants to see the letters (H.CHPU) */
static u8 direct1(void) { return !chan && SCRMOD < 2 && B(0xFDA4) == 0xC9 && !(B(0xFCA6) | B(0xFCA7) | B(0xFCA9)); }
static void puts(const u8 *p, u8 n) {
  u8 k, r;
  while (n) {
    k = 0;
    if (direct1()) for (r = LINLEN - CSRX; k < r && k < n && p[k] >= 32 && p[k] != 127; k++); /* the last place of a line is for the BIOS */
    if (k) { vcopy(place(CSRY, CSRX), p, k); B(0xF661) = CSRX += k; }
    else out(p[k++]);
    p += k; n -= k;
  }
}
void line1(void) { if (direct1() && CSRY < B(0xF3B1)) { CSRX = 1; CSRY++; B(0xF661) = 1; } else nl(); }
static void spaces(u8 n) { static const u8 sp[] = "              "; u8 k; for (; n; n -= k) { k = n > 14 ? 14 : n; puts(sp, k); } }
static void outstr(void) { puts(a.u.s.p, a.u.s.n); }
static u8 column(void) { return !chan ? CSRX - 1 : chan == 1 ? gx >> 3 : chan == 2 ? LPTPOS : pcol; }
static void using(void) {
  u8 *f, *e, *p; u8 any, open = 0; u8 more = 1;
  evs(); f = a.u.s.p; e = f + a.u.s.n; need(';');
  if (f == e) fc();
  push();
  while (more) {
    p = f; any = 0;
    while (p < e) {
      u8 c = *p; u8 *q = p;
      if (c == '+') q++;
      if (q + 1 < e && (*q == '*' || *q == '$') && q[1] == *q) { q += 2; if (q[-1] == '*' && q < e && *q == '$') q++; }
      else if (!(q < e && (*q == '#' || (*q == '.' && q + 1 < e && q[1] == '#')))) q = p;
      if (q != p || c == '#' || c == '.') {
        if (q == p && c == '.' && (q + 1 >= e || q[1] != '#')) goto plain;
        while (q < e && (*q == '#' || *q == ',')) q++;
        if (q < e && *q == '.') { q++; while (q < e && *q == '#') q++; }
        if (q + 3 < e && *q == '^' && q[1] == '^' && q[2] == '^' && q[3] == '^') q += 4;
        if (q < e && (*q == '-' || *q == '+') && c != '+') q++;
      } else if (c == '!' || c == '&') q++;
      else if (c == '\\') { q++; while (q < e && *q == ' ') q++; if (q < e && *q == '\\') q++; else q = p; }
plain:
      if (q == p) { out(c); p++; continue; }
      if (!more) break;
      ex(); any = 1;
      if (c == '!' || c == '&' || c == '\\') {
        u8 n = q - p, i;
        if (a.t != STR) error(13);
        if (c == '&') outstr(); else for (i = 0; i < n; i++) out(i < a.u.s.n ? a.u.s.p[i] : ' ');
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
static void s_printc(void);
static void s_print(void) {
  chan = 0;
  if (have('#')) { static u8 n; n = evb(); chan = fchan(n); if (ch() && *tp != ':') need(','); }
  s_printc();
}
static void s_printc(void) {
  u8 c, end = 1;
  for (;;) {
    c = ch();
    if (!c || c == ':' || c == 0xA1) break;
    end = 1;
    if (c == ';') { tp++; end = 0; continue; }
    if (c == ',') { tp++; end = 0; c = column(); c = c - c % 14 + 14; if (!chan && c + 14 > LINLEN) nl(); else spaces(c - column()); continue; }
    if (c == 0xE4) { tp++; using(); chan = 0; return; }
    if (c == 0xDB || c == 0xDF) {
      u8 n; tp++; n = evb(); need(')'); end = 0;
      if (c == 0xDB) { c = column(); n = n > c ? n - c : 0; }
      spaces(n);
      continue;
    }
    ex();
    if (a.t == STR) outstr();
    else {
      static u8 n; numstr(); for (n = 0; nb[n]; n++);
      if (!chan && CSRX > 1 && CSRX - 1 + n > LINLEN) nl();
      nb[n] = ' '; puts((u8 *)nb, n + 1);
    }
  }
  if (end) line1();
  chan = 0;
}
/* ON INTERVAL: the next time after now. The ones that have passed count as one */
static void tick(void) { u16 k = JIFFY - inext; if (ivl && (int)k >= 0) inext = JIFFY + ivl - k % ivl; }
static u8 state(void) { u8 c = ch(); tp++; return c == 0x95 ? 1 : c == 0xEB ? 0 : c == 0x90 ? 2 : (syn(), 0); }
static void evset(u8 bit) {
  u8 s = state();
  if (s == 1) { ev_on |= 1 << bit; ev_str &= ~(1 << bit); } else if (s == 0) ev_on &= ~(1 << bit); else ev_str |= 1 << bit;
}
/* the line of ON ... GOSUB, 0 = none is given */
static u8 *evline(void) { static u8 *p; u8 c = ch(); if (c != 0x0E && c != 0x0D) return 0; p = target(); if (!p) error(8); return p; }
static void s_on(void) {
  u8 c = ch(), n, i; u8 *p;
  if (c == 0xA6) { tp++; need(0x89); if (ch() == 0x0E && !W(tp + 1)) { tp += 3; errtp = 0; if (inerr) { ln = errln; throw_(); } return; } p = target(); if (!p) error(8); errtp = p; return; }
  p = tp;
  if (c == 0xFF && tp[1] == 0x85 && (tp += 2, ch()) == 'E') {   /* INTERVAL, crunched as INT E R VAL; but ON INT(X) GOTO */
    tp++; need('R'); need(0xFF); need(0x94); need(0xEF); ivl = evu(); if (!ivl) fc(); need(0x8D); evl[5] = evline(); inext = JIFFY + ivl; return;
  }
  if (c == 0xFF && tp[1] == 0xA3) { tp += 2; need(0x8D); for (i = 0; i < 5; i++) { if ((c = ch()) == 0x0E || c == 0x0D) evl[i] = evline(); if (!have(',')) break; } return; }
  if (c == 0xC7) { tp++; need(0x8D); evl[6] = evline(); return; }
  if (c == 0x90) { tp++; need(0x8D); evl[7] = evline(); return; }
  if (c == 0xCC) { tp++; need(0x8D); for (i = 0; i < 10; i++) { if ((c = ch()) == 0x0E || c == 0x0D) evk[i] = (u16)evline(); if (!have(',')) break; } return; }
  tp = p;
  n = evb();
  c = ch(); tp++;
  if (c != 0x89 && c != 0x8D) syn();
  p = 0; i = 0;
  do { u8 *t = 0; u8 k = ch(); if (k == 0x0E || k == 0x0D) t = target(); else if (i + 1 == n) syn(); if (++i == n) { if (!t) error(8); p = t; } } while (have(','));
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
    if (have('(')) { do parsename(); while (have(',')); need(')'); }
    while (*tp && *tp != ':') skiptok();
    return;
  }
  syn();
}
static void s_deft(u8 t) {
  static u8 x, y;
  do { x = y = ch(); if (x < 'A' || x > 'Z') syn(); tp++; if (have(0xF2)) { y = ch(); if (y < x || y > 'Z') syn(); tp++; } for (; x <= y; x++) deft[x - 'A'] = t; } while (have(','));
}
static void s_dim(void) {
  do {
    int x[4]; u8 t, n; u16 name;
    parsename(); t = nt; name = nm;
    if (ch() != '(' && *tp != '[') { find(t, name, 1); continue; }
    n = indexes(x);
    if (findary(t, name)) error(10);
    newary(t, name, n, x);
  } while (have(','));
}
static void relayout(void) { static u8 *keep; keep = tp; layout(); tp = keep; restart(); }
static void s_clear(void) {
  static u8 c;
  c = ch();
  if (c && c != ':') { int n = evi(); u16 h; if (n < 0) fc(); h = (u16)himem; if (have(',')) { h = evu(); if (h < 0x8001) fc(); } strsize = n; himem = (u8 *)h; }
  closeall();
  relayout();
}
static void s_poke(void) { u16 ad = evu(); need(','); B(ad) = evb(); }
static void s_out(void) {
  static u8 p, v;
  p = evi(); need(','); v = evb(); rbc = p; ra = v;
  __asm
    ld a, (_rbc)
    ld c, a
    ld a, (_ra)
    out (c), a
  __endasm;
}
static void s_midlet(void) {
  u8 *p; u8 n = 255, i, k; int s;
  need('('); p = var(1); if (vt != STR) error(13);
  { u8 *ar = arytab;
  need(','); s = evi(); if (have(',')) n = evb(); need(')'); need(0xEF); if (p >= ar) p += arytab - ar; }
  k = *p;
  if (s < 1 || (s > k && n)) fc();
  load(p, STR); push(); newstr(k); sst_n--;             /* first a copy of its own: MID$(A$,2)=A$ takes what it has just written */
  __builtin_memcpy(a.u.s.p, sst[sst_n].p, k); store(p, STR);
  { u8 *ar = arytab; evs(); if (p >= ar) p += arytab - ar; }
  { u8 *q = *(u8 **)(p + 1);
  for (i = 0, s--; i < n && i < a.u.s.n && s < k; i++, s++) q[s] = a.u.s.p[i]; }
}
static void s_width(void) {
  static u8 n;
  n = evb();
  if (!n || n > (!SCRMOD && slot0(0x2D) ? 80 : 40)) fc();
  if (SCRMOD && n > 32) n = 32;
  if (SCRMOD) B(0xF3AF) = n; else B(0xF3AE) = n;
  if (SCRMOD > 1 || n == B(0xF3B0)) return;            /* the pictures of the letters and the registers of the screen stay as they are */
  if ((n > 40) != (B(0xF3B0) > 40)) { ra = SCRMOD; bios(0x5F); return; }
  B(0xF3B0) = n; raf = 0; bios(0xC3);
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
static void fetch(void) {
  static u8 k;
  k = loadprog();
  if (!k) { tp = zero; ln = 0; error(0); }
  if (k == 2) textload(0);
  vartab = strend; linked = 0;
}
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
  if (c == 0x0E || c == 0x0D) { static u8 *p; p = target(); if (!p) error(8); closeall(); clearvars(); go(p); restart(); }
  if (c && c != ':') fetch(); else closeall();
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

/* run() of fast.s does LET and NEXT itself; tp is behind c */
void stmt2(u8 c) {
  switch (c) {
    case 0x81: c = ch(); if (c && c != ':' && c != 0xA1) syn(); closeall(); error(0);
    case 0x90: if (ch() && *tp != ':' && *tp != 0xA1) { evset(7); return; } breakin();
    case 0x82: s_for(); return;
    case 0x84: tp--; skiptok(); return;
    case 0x85: s_input(0); return;
    case 0x86: s_dim(); return;
    case 0x87: s_read(); return;
    case 0x88: s_let(); return;
    case 0x89: go(target()); return;
    case 0x8A: s_run(); return;
    case 0x8C: if (ch() == 0x0E || *tp == 0x0D) { static u8 *p; p = target(); if (!p) error(8); dp = p - 1; } else { if (*tp && *tp != ':' && *tp != 0xA1) error(8); dp = (u8 *)0x8000; } return;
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
    case 0xBB: chan = 2; s_files(); chan = 0; return;
    case 0x9A: savelinks(); s_csave(); return;
    case 0xBA: savelinks(); s_save(); return;
    case 0xB6: s_merge(); return;
    case 0xB1: s_field(); return;
    case 0xB2: if (!get2()) s_get(); return;
    case 0xB8: s_lset(0); return;
    case 0xB9: s_lset(1); return;
    case 0xD0: s_bsave(); return;
    case 0xD2: set2(); return;
    case 0xD3: s_name(); return;
    case 0xD4: s_kill(); return;
    case 0xD6: if (ch() == '(' || arrname()) copy2(); else s_copy(); return;
    case 0xCA: case '_': s_call(); return;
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
    case 0xB5: if (!ch() || *tp == ':') error(24);
    case 0x9B: s_load(); return;
    case 0x9C: s_out(); return;
    case 0x9F: if (SCRMOD > 4) { cls2(); return; } raf = 0; bios(0xC3); return;
    case 0xA0: s_width(); return;
    case 0xA1: skipline(); return;
    case 0xA2: case 0xA3: return;
    case 0xA5: do { static u8 *p, *q; static u16 n; parsename(); p = findary(nt, nm); if (!p) fc(); n = W(p + 3); for (q = p + n; q < strend; q++) q[-n] = *q; strend -= n; } while (have(',')); return;
    case 0xA4: {
      u8 *p; static u8 *q; u8 t; static u8 i, x;
      p = var(1); t = vt; need(','); q = arytab; { u8 *ar = q; q = var(1); if (vt != t) error(13); if (arytab != ar) fc(); }
      for (i = 0; i < t; i++) { x = p[i]; p[i] = q[i]; q[i] = x; }
      return;
    }
    case 0xA6: c = evb(); if (!c) fc(); error(c);
    case 0xD1: dski(1); return;
    case 0xD7: if (B(0xFE0D) != 0xC9) { ch(); hook(0xFE0D); if (!ra) return; }  /* CMD belongs to the program that has set the hook H.CMD */
    case 0xD5: fc();                                   /* IPL */
    case 0xA7: s_resume(); return;
    case 0xAB: s_deft(STR); return;
    case 0xAC: s_deft(INT); return;
    case 0xAD: s_deft(SNG); return;
    case 0xAE: s_deft(DBL); return;
    case 0xAF: if (have(0x85)) s_input(1); else s_line(); return;
    case 0xB0: s_open(); return;
    case 0xB4: s_close(); return;
    case 0x9D: chan = 2; s_printc(); return;
    case 0x9E: chan = 2; s_list(); return;
    case 0xB3: if (ch() == 0xC7) s_put(); else s_putrec(); return;
    case 0xBC: s_circle(); return;
    case 0xBD: s_color(); return;
    case 0xBE: s_draw(); return;
    case 0xBF: s_paint(); return;
    case 0xC0: beep(); return;
    case 0xC1: s_play(); return;
    case 0xC2: s_pset(FORCLR); return;
    case 0xC3: s_pset(BAKCLR); return;
    case 0xC4: s_sound(); return;
    case 0xC5: s_screen(); return;
    case 0xC6: s_vpoke(); return;
    case 0xC7: if (ch() == '$') { tp++; s_sprite(); } else { if (!(ev_on & 64)) { spw = 0; spj = B(0xFC9E); } evset(6); } return;
    case 0xC8: vdpset(); return;
    case 0xC9: baseset(); return;
    case 0xCB: need(0xEF); { u16 t = evu(); inext += t - JIFFY; if (spj == (u8)JIFFY) spj = t; JIFFY = t; } return; /* ON INTERVAL counts for itself */
    case 0xCC: s_key(); return;
    case 0xCD: s_maxfiles(); relayout();
    case 0xCE: if (ch() == 0x95 || *tp == 0xEB) tp++; return;
    case 0xCF: s_bload(); return;
    case 0xD8: s_locate(); return;
    case 0xFF:
      c = *tp++;
      if (c == 0x83) { s_midlet(); return; }
      if (c == 0xA3) { u8 n; need('('); n = evb(); need(')'); if (n > 4) fc(); evset(n); return; }
      if (c == 0x85) { need('E'); need('R'); need(0xFF); need(0x94); { u8 was = ev_on & 32; evset(5); if (!was) tick(); } return; }
  }
  tp--;
  syn();
}

void events(void) {
  static u8 i, m;
  if (ev_on & 32 && ivl) {
    if ((u16)(inext - JIFFY) > ivl && (int)(JIFFY - inext) < 0) inext = JIFFY + ivl; /* machine code has changed the clock */
    if ((int)(JIFFY - inext) >= 0 && !(ev_str & 32) && evl[5]) { tick(); ev_str |= 32; gosub(evl[5], 6); return; }
  }
  if (ev_on & 64) {                                    /* sprites: once in a picture, and one that comes while it is stopped waits */
    if (B(0xF3E7) & 0x20 && spj != B(0xFC9E)) { spj = B(0xFC9E); spw = 1; }
    if (spw && !(ev_str & 64) && evl[6]) { spw = 0; ev_str |= 64; gosub(evl[6], 7); return; }
  }
  for (i = 0, m = 1; i < 5; i++, m <<= 1) if (ev_on & m && evl[i]) {
    ra = i; bios(0xD8);
    if (!(raf >> 8)) trig &= ~m; else if (!(trig & m) && !(ev_str & m)) { trig |= m; ev_str |= m; gosub(evl[i], i + 1); return; }
  }
}
void keyevent(void) {
  static u8 i; static u16 m;
  for (i = 0, m = 1; i < 10; i++, m <<= 1) if (kpend & ~kstr & m) {
    kpend &= ~m;
    W(0xF3FA) = W(0xF3F8);                             /* the text of the key does not reach INKEY$ */
    if (evk[i]) { kstr |= m; gosub((u8 *)evk[i], i + 9); return; }
  }
}
/* STOP waits for the next STOP, CTRL+STOP ends the program or calls ON STOP */
u8 stopkey(void) {
  if (B(0xFC9B) == 4 && !brk) { B(0xFC9B) = 0; while (!B(0xFC9B)); if (B(0xFC9B) == 4) { B(0xFC9B) = 0; return 0; } }
  B(0xFC9B) = 0; brk = 0;
  if (ev_on & 128 && evl[7]) { if (!(ev_str & 128)) { ev_str |= 128; gosub(evl[7], 8); return 1; } return 0; }
  breakin();
  return 0;
}

/* error(n) comes here with an empty stack; 0 = the end of the program */
void errentry(void) {
  static const char *m; static u8 *keep; u8 data;
  chan = 0; data = errn == 0x82; if (data) errn = 2;   /* an item of DATA that READ cannot take: the error is in its line */
  if (ln) { contp = errn || (!*tp && !W(tp + 1)) ? 0 : tp; contl = ln; }
  if (errn && errtp && !inerr && ln) { inerr = 1; errt = st; errln = data ? line(W(0xF6A3)) : ln; /* RESUME: until the next line begins the line is that of the DATA */ W(0xF6B3) = data ? W(0xF6A3) : W(ln + 2); keep = errtp; go(keep); run(); }
  if (errn) {
    text();
    if (CSRX > 1) nl();
    for (m = msgs; *m && *m != (char)(errn | 128); m++);
    if (*m) for (m++; *m && *m < 128; m++) out(*m); else outs("Unprintable error");
    if (ln) { outs(" in"); setu(data ? W(0xF6A3) : W(ln + 2)); numstr(); outs(nb); }
    nl();
  } else { text(); if (CSRX > 1) nl(); }
  inerr = 0;
  prompt();
  direct();
}

static const char fkeys[] = "color |auto |goto |list |run\r|color 15,4,4\r|cload\"|cont\r|list.\r|\x0crun\r|";
/* the slots with our other banks and with 16 KB of memory of our own */
extern u8 pbk[2], prom[2], pram[2], pown[2], cf1, cf2; u16 try1(void); u8 try2(void);
static u8 findslot(u8 mem) {
  u8 p, s, x; u8 *q;
  q = mem ? pown : pbk;
  for (p = 0; p < 4; p++) for (s = 0; s < 4; s++) {
    x = B(0xFCC1 + p) & 0x80;
    if (s && !x) break;
    q[0] = p * 0x55; q[1] = s * 0x55;
    if (mem) {
      if (q[0] == pram[0] && q[1] == pram[1]) continue;
      cf2 = x; x = try2(); cf2 = q[0] == pram[0]; /* the same slot: other subslots */
    } else { cf1 = x; x = try1() == 0x4250; cf1 = q[0] == prom[0] && q[1] != prom[1]; }
    if (x) return 1;
  }
  return 0;
}
void main(void) {
  static u8 i, kind; static const char *m;
  kind = B(0x4020);                                    /* 0 = start from the tape, 1 = from the disk, 2 = only the command line, 3 = that with a disk */
  /* programs that switch slots themselves expect pages 2 and 3 in one slot; C-BIOS takes the first memory it finds for page 2 */
  if (pown[0] != pram[0] || pown[1] != pram[1]) {
    cf2 = B(0xFCC1 + (pown[0] & 3)) & 0x80;
    if (try2()) { pram[0] = pown[0]; pram[1] = pown[1]; try2(); }
    cf2 = 0;
  }
  if (!findslot(0)) for (;;);
  disk = B(0xFFA7) != 0xC9 ? 2 : kind & 1;             /* H.PHYD: the ROM of a disk drive */
  himem = disk == 2 ? himem - 512 : disk ? (u8 *)0xF141 : (u8 *)0xF380;
  if (disk == 1) {                                     /* F341h-F344h: the slot of the memory, as the ROM of a disk drive says it */
    i = pram[0] & 3;
    if (B(0xFCC1 + i) & 0x80) i |= 0x80 | (pram[1] & 0x0C);
    W(0xF341) = W(0xF343) = i * 0x101;
    W(0xF351) = (u16)himem;                            /* the buffer of DSKI$ */
  }
  secbuf = himem; maxf = 1;
  strsize = 200; B(0xFC9B) = 0; LPTPOS = 0;
  B(0x8000) = 0; W(0x8001) = 0;
  vartab = (u8 *)0x8003;
  for (i = 0; i < 10; i++) USRTAB[i] = 0x4018;
  if (slot0(0x2D) && !(B(0xFAFC) & 6)) B(0xFAFC) |= 4;  /* the size of the video memory, 128 KB: C-BIOS does not say it */
  W(0xFCBC) = 0; ATRBYT = FORCLR = 15; BAKCLR = 4; B(0xF3EB) = 4;
  B(0xF3AE) = 37; B(0xF3AF) = 32;
  if (slot0(0x2D) && slot0(0x2B) & 0x80) vreg(9, B(0xFFE8) | 2);   /* 50 pictures in a second: C-BIOS says so, but does not switch it on */
  ra = 0; bios(0x5F);
  tp = zero; ln = 0;
  basesp = (u16)himem - 0x100;
  W(0xF676) = 0x8001;                                  /* TXTTAB */
  for (i = 0; i < 160; i++) B(0xF87F + i) = 0;
  for (i = 0, m = fkeys; *m; m++) if (*m == '|') i = (i + 16) & 0xF0; else B(0xF87F + i++) = *m;
  if (!findslot(1)) { outs("16 KB of memory are missing"); for (;;); }
  if (disk == 1) boot();                               /* the first sector of the disk may be a loader */
  outs("Custom open source basic by Powervac\r\n");
  finit(); if (disk == 1) bdosset();
  layout();
  tp = zero;
  vartab = (u8 *)0x8003;
  if (kind & 2) error(0);
  fetch();
  layout();
  go((u8 *)0x8001);
  restart();
}
