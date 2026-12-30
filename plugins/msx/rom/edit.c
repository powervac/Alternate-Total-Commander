#include "basic.h"
#include "core.h"
/* The direct mode: the editor of the screen, lines that are stored in the program, LIST, DELETE, AUTO, RENUM, NEW, CONT. */
#define LT ((u8 *)0xFBB1)                /* LINTTB: 0 = the text of this row (1-24) goes on in the next one */
#define INS B(0xFCAA)                    /* CSTYLE: the flat cursor = insert */
#define PROG W(0xF676)                   /* TXTTAB: programs move the text by it */
#define dbuf (DBEND - 320)
/* variables in places that only the original BASIC uses (AUTLIN to OLDLIN): FB20h-FB35h between our own belongs to the ROM of a disk drive, FB3Fh and FB40h to the interrupt of the BIOS */
#define rn W(0xF6AB)
#define rs W(0xF6AD)
#define rold W(0xF6AF)
#define rp (*(u8 **)0xF6B1)
#define last W(0xF6B5)
#define inp (*(u8 **)0xF6B7)
#define inb (*(u8 **)0xF6B9)
#define inl W(0xF6BB)
void dline(u8 *p);
u8 *crunch(u8 *p, u8 *t); void listline(u8 *p);
u8 skiptok(void); u8 *line(u16 n); void clearvars(void); void layout(void);
#define x edx
#define y edy

/* ---- the editor ---- */
static void cursor(u8 on) { out(27); out(on ? 'y' : 'x'); out('5'); }
#define at place
u16 place(u8 r, u8 c) {                   /* the address of a place on the text screen */
  static u8 w;
  w = SCRMOD ? 32 : LINLEN > 40 ? 80 : 40;
  return W(0xF922) + (u16)(r - 1) * w + ((u8)(w - LINLEN + 1) >> 1) + c - 1;
}
void openrow(u8 r);                     /* rows.c */
static u8 rd(u16 ad) { rhl = ad; bios(0x4A); return raf >> 8; }
static void wr(u16 ad, u8 v) { rhl = ad; ra = v; bios(0x4D); }
static u8 step(void) {                   /* x, y one place on -> 0 = this was the last of the line */
  if (x < LINLEN) x++; else if (!LT[y] && y < ROWS) { y++; x = 1; } else return 0;
  return 1;
}
static void delchar(void) {
  static u16 ad;
  do { ad = at(y, x); if (!step()) { wr(ad, ' '); return; } wr(ad, rd(at(y, x))); } while (1);
}
static void inschar(void) {
  static u8 c, t; static u16 ad;
  c = ' ';
  do { ad = at(y, x); t = rd(ad); wr(ad, c); c = t; } while (step());
  if (c == ' ') return;
  if (y < ROWS) openrow(++y);
  else { u8 r = CSRY, k = CSRX; B(0xFBCA)--; CSRY = y; out(10); CSRY = r - 1; CSRX = k; }
  LT[y - 1] = 0;
  wr(at(y, 1), c);
}
/* waits for a key with the cursor on; CTRL+STOP is 3 */
void chge(void);
u8 key(void) {
  static u8 c;
  cursor(1);
  if (B(0xFDC2) != 0xC9) { bios((u16)chge); c = raf >> 8; if (c) return c; } /* a program gives the letters */
  for (;;) {
    if (B(0xFC9B) == 3) { c = 3; break; }
    bios(0x9C);
    if (raf >> 8) { bios(0x9F); c = raf >> 8; break; }
  }
  cursor(0);
  return c;
}
/* FSTPOS: where INPUT has begun. A line that starts there has the text before it left out, even when the cursor was in it */
#define fy B(0xFBCA)
#define fx B(0xFBCB)
static void start(void) { while (y != fy && y > 1 && !LT[y - 1]) y--; x = y == fy ? fx : 1; }
/* a line from the screen into lbuf -> 0 when CTRL+STOP was pressed. first: from the cursor on, for INPUT */
u8 editline(u8 first) {
  static u8 c, n;
  INS = 0; fy = first ? CSRY : 0; fx = CSRX;
  for (;;) {
    c = key();
    y = CSRY; x = CSRX;
    if (c == 3 || c == 13) break;
    switch (c) {
      case 18: INS = !INS; continue;
      case 8:
        if (x > 1) x--; else if (y > 1 && !LT[y - 1]) { y--; x = LINLEN; } else continue;
        CSRX = x; CSRY = y;
      case 127: delchar(); continue;
      case 5: do wr(at(y, x), ' '); while (step()); continue;
      case 21: start(); CSRY = y; CSRX = x; do wr(at(y, x), ' '); while (step()); continue;
      case 14: while (step()); while (x > 1 && rd(at(y, x)) == ' ') x--; if (x < LINLEN && rd(at(y, x)) != ' ') x++; CSRY = y; CSRX = x; continue;
      case 2: case 6: case 24: case 27: continue;
    }
    if (c >= 32) { if (INS) inschar(); } else if (c != 1) INS = 0;
    out(c);
    if (y == ROWS && CSRY == y && (c == 10 || (c > 31 && CSRX < x))) fy--; /* the screen has moved up */
  }
  start();
  n = 0;
  do {
    CSRY = y;
    { u8 k = rd(at(y, x)); if (n < 254) { if (k < 32 && k) { lbuf[n++] = 1; k += 64; } if (k) lbuf[n++] = k; } }
  } while (step());
  while (n && lbuf[n - 1] == ' ') n--;
  lbuf[n] = 0;
  INS = 0;
  nl();
  return c != 3;
}

void ended(void) { u8 c = ch(); if (c && c != ':' && c != 0xA1) syn(); } /* nothing more may follow */

/* ---- the program ---- */
/* line numbers in the program that were replaced by addresses (target() in stmt.c) and back */
static void links(u8 on) {
  static u8 *p, *q, *keep;
  keep = tp;
  for (p = (u8 *)PROG; W(p); p = (u8 *)W(p)) for (tp = p + 4; *tp; ) {
    if (*tp == (on ? 0x0E : 0x0D)) {
      if (on) { q = line(W(tp + 1)); if (q) { *tp = 0x0D; W(tp + 1) = (u16)q - 1; } }
      else { *tp = 0x0E; W(tp + 1) = W(W(tp + 1) + 3); }
    }
    skiptok();
  }
  tp = keep; linked = on;
}
static void shift(u8 *p, u16 d) { for (; W(p); p = (u8 *)W(p)) W(p) = W(p) + d; }
/* the first line with this number or a higher one */
static u8 *from(u16 n) { static u8 *p; for (p = (u8 *)PROG; W(p) && W(p + 2) < n; p = (u8 *)W(p)); return p; }
/* the lines from p up to q disappear */
static void cut(u8 *p, u8 *q) {
  memmove(p, q, vartab - q);
  vartab -= q - p; shift(p, p - q);
}
void savelinks(void) { if (linked) links(0); }
static void change(void) { closeall(); savelinks(); clearvars(); }
/* last: no line of the program has a higher number: a new one with a higher number goes to the end */
static void insert(u16 n, u8 *t) {
#define p inp
#define b inb
#define l inl
  if (*t) { b = vartab + 400; climit = b + 320; if (climit + 20 > cs) { b = dbuf; climit = DBEND; } l = crunch(t, b) - b + 4; room(l); }
  if (n > last) p = vartab - 2;
  else {
    p = from(n);
    if (W(p) && W(p + 2) == n) cut(p, (u8 *)W(p)); else if (!*t) error(8);
  }
  if (*t) {
    memmove(p + l, p, vartab - p); vartab += l;
    shift(p + l, l);
    W(p) = (u16)(p + l); W(p + 2) = n; memmove(p + 4, b, l - 4);
  }
}
#undef p
#undef b
#undef l
u8 *bare(u8 *t);
static void storeline(u16 n, u8 *t) { t = bare(t); if (!*t && !line(n)) error(8); change(); last = 65535u; insert(n, t); layout(); }
static u8 *lineno(u8 *p, u16 *to) {
  static u16 n;
  u8 *q;
  for (n = 0, q = p; ; q++) { if (*q == ' ') continue; if ((u8)(*q - '0') > 9) break; if (n > 6552) syn(); n = n * 10 + (*q - '0'); p = q + 1; } /* also 1 0 PRINT */
  *to = n;
  return p;
}
/* the lines of file 0 */
void textload(u8 merge) {
  u8 n, c, e; u8 *p; u16 num;
  savelinks();
  if (!merge) { W(PROG) = 0; vartab = (u8 *)PROG + 2; }
  tp = zero; ln = 0; contp = 0; last = 0; e = 0;
  for (p = (u8 *)PROG; W(p); p = (u8 *)W(p)) last = W(p + 2);
  arytab = strend = vartab;
  finsel(0);
  while (!fend && !e) {
    n = 0;
    while (!fend && (c = fgetc_()) != 13 && c != 10) { if (n < 254) lbuf[n++] = c; else e = 23; }
    lbuf[n] = 0;
    for (p = lbuf; *p == ' '; p++);
    if (!*p) continue;
    if ((u8)(*p - '0') > 9) { e = 57; break; }
    p = lineno(p, &num);
    if (*p == ' ' && num) p++;                         /* line 0 keeps its space */
    if (!*p) continue;
    arytab = strend = vartab;
    insert(num, p);
    if (num > last) last = num;
  }
  arytab = strend = vartab;
  close0();
  if (e) { layout(); error(e); }
}
void s_merge(void) { onlytext = 1; loadprog(); textload(1); layout(); error(0); }
/* a line number or a small number -> lhi */
static u8 number(void) {
  static u8 c;
  c = ch();
  if (c == 0x0E || c == 0x1C) lhi = W(tp + 1); else if (c == 0x0D) lhi = W(W(tp + 1) + 3);
  else if (c == 0x0F) { lhi = B(tp + 1); tp += 2; return 1; }
  else if (c >= 0x11 && c <= 0x1A) { lhi = c - 0x11; tp++; return 1; }
  else return 0;
  tp += 3;
  return 1;
}
/* n, n-, -n, n-n -> llo, lhi */
static u8 range(void) {
  u8 any;
  llo = 0; lhi = 65535u; any = 0;
  if (number()) { llo = lhi; any = 1; }
  if (have(0xF2)) { any = 1; if (!number()) lhi = 65535u; }
  if (ch() && *tp != ':') syn();
  return any;
}
void s_list(void) {
  static u8 *p;
  range();
  for (p = from(llo); W(p) && W(p + 2) <= lhi; p = (u8 *)W(p)) {
    { u8 v = B(0xFC9B); if (v && v != 3) { B(0xFC9B) = 0; while (!(v = B(0xFC9B))); } if (v) { B(0xFC9B) = 0; if (v == 3) { outs("Break"); break; } } }
    listline(p); nl();
  }
  error(0);
}
void s_delete(void) {
  range();
  if (llo > lhi || !line(lhi)) fc();                   /* the last line must be there, the first one need not */
  change();
  cut(from(llo), from(lhi + 1));
  layout(); error(0);
}
void s_auto(void) {
  autonum = autostep = 10;
#define k B(0xF6A9)
  k = number(); if (k) autonum = lhi;
  if (have(',')) { if (number()) autostep = lhi; else if (!k) fc(); }
#undef k
  ended();
  automode = 1;
  error(0);
}
/* RENUM new, old, step */
void s_renum(void) {
#define n rn
#define s rs
#define old rold
#define p rp
  n = s = 10; old = 0;
  if (number()) n = lhi;
  if (have(',')) { if (number()) old = lhi; if (have(',') && number()) s = lhi; }
  ended();
  if (!s) fc();
  for (p = (u8 *)PROG; W(p) && W(p + 2) < old; p = (u8 *)W(p)) if (n <= W(p + 2)) fc(); /* the lines before it keep their numbers */
  change();
  links(1);
  for (; W(p); p = (u8 *)W(p)) { W(p + 2) = n; n += s; }
  links(0);
  layout(); error(0);
}
#undef n
#undef s
#undef old
#undef p
/* waits for lines; a direct one is started from here */
void direct(void) {
  static u8 *p; static u16 n;
  for (;;) {
    ln = 0; st = zero;
    if (automode) { setu(autonum); numstr(); outs(nb + 1); out(line(autonum) ? '*' : ' '); }
    if (!editline(0)) { automode = 0; B(0xFC9B) = 0; continue; }
    B(0xFC9B) = 0;
    for (p = lbuf; *p == ' '; p++);
    if ((u8)(*p - '0') < 10) {
      p = lineno(p, &n);
      if (automode) { if (*p == '*') p++; }
      if (*p == ' ' && n) p++;
      if (automode) { if (!*p) continue; autonum = n + autostep; }
      storeline(n, p);
      continue;
    }
    automode = 0;
    if (!*p) continue;
    dline(p);
  }
}
