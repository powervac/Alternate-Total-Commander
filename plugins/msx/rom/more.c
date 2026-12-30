#include "basic.h"
#include "core.h"
/* Statements that found no room in stmt.c: in the third bank */
#pragma codeseg CODE3
#pragma constseg CODE3
static u8 state(void) { u8 c = ch(); tp++; return c == 0x95 ? 1 : c == 0xEB ? 0 : c == 0x90 ? 2 : (syn(), 0); }
/* the number + 80h, then the text */
static const char msgs[] = "\x81" "NEXT without FOR" "\x82" "Syntax error" "\x83" "RETURN without GOSUB" "\x84" "Out of DATA" "\x85" "Illegal function call" "\x86" "Overflow" "\x87" "Out of memory" "\x88" "Undefined line number" "\x89" "Subscript out of range" "\x8a" "Redimensioned array" "\x8b" "Division by zero" "\x8c" "Illegal direct" "\x8d" "Type mismatch" "\x8e" "Out of string space" "\x8f" "String too long" "\x90" "String formula too complex" "\x91" "Can't CONTINUE" "\x92" "Undefined user function" "\x93" "Device I/O error" "\x94" "Verify error" "\x95" "No RESUME" "\x96" "RESUME without error" "\x98" "Missing operand" "\x99" "Line buffer overflow" "\xb2" "FIELD overflow" "\xb3" "Internal error" "\xb4" "Bad file number" "\xb5" "File not found" "\xb6" "File already open" "\xb7" "Input past end" "\xb8" "Bad file name" "\xb9" "Direct statement in file" "\xba" "Sequential I/O only" "\xbb" "File not OPEN" "\xbc" "Bad FAT" "\xbd" "Bad file mode" "\xbe" "Bad drive name" "\xbf" "Bad sector number" "\xc0" "File still open" "\xc1" "File already exists" "\xc2" "Disk full" "\xc3" "Too many files" "\xc4" "Disk write protected" "\xc5" "Disk I/O error" "\xc6" "Disk offline" "\xc7" "Rename across disk";

void errtext_(u8 n) {
  const char *m;
  for (m = msgs; *m && *m != (char)(n | 128); m++);
  if (*m) for (m++; *m && *m < 128; m++) out(*m); else outs("Unprintable error");
}
static const char fkeys[] = "color |auto |goto |list |run\r|color 15,4,4\r|cload\"|cont\r|list.\r\x1e\x1e|\x0crun\r|";
void keytexts_(void) {
  u8 i; const char *m;
  for (i = 0; i < 160; i++) B(0xF87F + i) = 0;
  for (i = 0, m = fkeys; *m; m++) if (*m == '|') i = (i + 16) & 0xF0; else B(0xF87F + i++) = *m;
}
void s_midlet_(void) {
  u8 *p; u8 n = 255, i, k; int s;
  need('('); p = var(1); if (vt != STR) error(13);
  { u8 *ar = arytab;
  need(','); s = evi(); if (have(',')) n = evb(); need(')'); need(0xEF); if (p >= ar) p += arytab - ar; }
  k = *p;
  if (s < 1 || s > 255 || (s > k && n)) fc();
  load(p, STR); push(); newstr(k); sst_n--;             /* first a copy of its own: MID$(A$,2)=A$ takes what it has just written */
  __builtin_memcpy(a.u.s.p, sst[sst_n].p, k); store(p, STR);
  { u8 *ar = arytab; evs(); if (p >= ar) p += arytab - ar; }
  { u8 *q = *(u8 **)(p + 1);
  for (i = 0, s--; i < n && i < a.u.s.n && s < k; i++, s++) q[s] = a.u.s.p[i]; }
}
void s_width_(void) {
  u8 n;
  n = evb();
  if (!n || n > (SCRMOD != 1 && slot0(0x2D) ? 80 : 40)) fc();
  if (SCRMOD == 1) { if (n > 32) n = 32; B(0xF3AF) = n; } else B(0xF3AE) = n; /* on a graphic screen it is for the next SCREEN 0 */
  if (SCRMOD > 1 || n == B(0xF3B0)) return;            /* the pictures of the letters and the registers of the screen stay as they are */
  if ((n > 40) != (B(0xF3B0) > 40)) { ra = SCRMOD; bios(0x5F); clm(); tty = 0; return; }
  B(0xF3B0) = n; clm(); raf = 0; bios(0xC3); tty = 0;
}
void s_locate_(void) {
  u8 x, y, c;
  x = CSRX; y = CSRY;
  c = ch();
  if (c != ',') x = evb() + 1;
  if (have(',')) { if (ch() != ',') y = evb() + 1; if (have(',')) evb(); }
  if (x > LINLEN) x = LINLEN;
  if (y > 24) y = 24;
  rhl = (x << 8) | y; bios(0xC6); tty = x - 1;
}
void s_key_(void) {
  u8 c = ch();
  if (c == 0x95 || c == 0xEB) { tp++; bios(c == 0xEB ? 0xCC : 0xCF); return; }
  u8 n, i; u16 m; u8 *p;
  if (c == '(') {
    par(); toint(); n = a.u.i - 1; if (n > 9) fc();
    m = (u16)1 << n; n = state();
    if (!n) { kon &= ~m; kpend &= ~m; } else { kon |= m; if (n == 1) kstr &= ~m; else kstr |= m; }
    return;
  }
  if (c == 0x93) { tp++; for (n = 0; n < 160; n++) { u8 k; k = B(0xF87F + n); if (k) out(k < ' ' ? ' ' : k); if ((n & 15) == 15) nl(); } return; }
  n = evb() - 1; need(','); evs();
  if (n > 9) fc();
  p = (u8 *)0xF87F + (n << 4);                         /* FNKSTR */
  for (i = 0; i < 15; i++) p[i] = i < a.u.s.n ? a.u.s.p[i] : 0;
  p[15] = 0;
  if (B(0xF3DE)) bios(0xCF);
}
/* INSTR, INPUT$ */
void instr_(void) {
  static u8 i, j; u8 s = 1; static struct S *x;
  need('('); ex();
  if (a.t != STR) { toint(); if (a.u.i < 1 || a.u.i > 255) fc(); s = a.u.i; need(','); evs(); }
  push(); need(','); evs(); need(')');
  x = sst + --sst_n;
  for (i = s - 1; ; i++) {
    if (i >= x->n || (u16)i + a.u.s.n > x->n) { seti(0); return; }
    for (j = 0; j < a.u.s.n && x->p[i + j] == a.u.s.p[j]; j++);
    if (j == a.u.s.n) { seti(i + 1); return; }
  }
}
void inputs_(void) {
  u8 n, i, f;
  need('$'); need('('); n = evb(); f = 0; if (have(',')) { have('#'); f = evb() + 1; finsel((f - 1) | 128); } need(')');
  if (!n) fc();
  for (i = 0; i < n; i++) { if (f) { if (fend) error(55); lbuf[i] = fgetc_(); } else { bios(0x9F); lbuf[i] = raf >> 8; if (B(0xFC9B) == 3) break; } }
  newstr(n); __builtin_memcpy(a.u.s.p, lbuf, n);
}

/* CALL name: the cartridges get the name in PROCNM. Only extensions that work with the BIOS alone can do something with it */
#define PROCNM ((u8 *)0xFD89)
void rawsec_(u8 d, u16 s);
u8 callext(u8 slot, u16 addr);           /* below: 0 = not known there */
static u8 rds(u8 slot, u16 ad) { ra = slot; rhl = ad; bios(0x0C); return raf >> 8; }
/* CALL FORMAT: an empty file system. The disk is not magnetized anew: it is an image, or was formatted before */
static u8 choice(u8 from) {                            /* one of two keys; 0xFF = CTRL+STOP */
  u8 c;
  for (;;) {
    bios(0x9F); c = raf >> 8;
    if (B(0xFC9B) == 3) return 0xFF;
    if (!from) return 0;
    if (c >= 'a') c -= 32;
    if ((u8)(c - from) < 2) { out(c); return c - from; }
  }
}
static void s_format(void) {
  static const u8 head[] = { 0xEB, 0xFE, 0x90, 'A', 'L', 'T', 'C', 'O', 'M', ' ', ' ', 0, 2, 2, 1, 0, 2, 112, 0 };
  u8 n, two, k; u16 s;
  if (opend) error(64);
  outs("Drive name? (A,B) "); if ((n = choice('A')) == 0xFF) return;
  outs("\r\n1 - One side, 360 KB\r\n2 - Two sides, 720 KB\r\n? "); if ((two = choice('1')) == 0xFF) return;
  outs("\r\nAll files will be lost.\r\nStrike a key when ready "); if (choice(0)) return;
  rawsec_(n, two ? 1439 : 719);                         /* is the disk large enough? */
  k = 2 + two;
  for (s = 8 + 2 * k; s--;) {
    __builtin_memset(secbuf, 0, 512);
    if (s == 1 || s == 1 + k) { secbuf[0] = 0xF8 + two; secbuf[1] = secbuf[2] = 0xFF; }
    if (!s) {
      __builtin_memcpy(secbuf, head, sizeof head);
      W(secbuf + 19) = two ? 1440 : 720; secbuf[21] = 0xF8 + two; secbuf[22] = k; secbuf[24] = 9; secbuf[26] = 1 + two; secbuf[30] = 0xC9;
    }
    rawsec_(n | 128, s);
  }
  outs("\r\nFormat complete\r\n");
}
void s_call_(void) {
  u8 i, p, s, c, id; u16 ad;
  ch();
  for (i = 0; (c = *tp) && c != '(' && c != ':' && c != ' '; tp++) { if (c >= 0x80) syn(); if (c >= 'a' && c <= 'z') c -= 32; if (i < 15) PROCNM[i++] = c; }
  PROCNM[i] = 0;
  if (!i) syn();
  if (disk) for (i = 0; PROCNM[i] == (u8)"FORMAT"[i]; i++) if (i == 6) { if (ch() && *tp != ':') syn(); s_format(); return; }
  /* without DOS (F346h) it is an error; the disk ROM would jump to the original BASIC for it */
  if (disk) for (i = 0; PROCNM[i] == (u8)"SYSTEM"[i]; i++) if (i == 6) { if (ch() && *tp != ':') syn(); if (!B(0xF346)) error(5); break; }
  if (slot0(0x2D) > 2 && turbo()) return;
  /* these two do not come back: C-BIOS goes on with its own BASIC then, others with the original one */
  for (p = 0; p < 2; p++) { const char *w = p ? "KANJI" : "MUSIC"; for (i = 0; PROCNM[i] == (u8)w[i]; i++) if (i == 5) syn(); }
  for (p = 0; p < 4; p++) for (s = 0; s < 4; s++) {
    id = p;
    if (B(0xFCC1 + p) & 0x80) id |= 0x80 | s << 2; else if (s) break;
    if (rds(id, 0x4000) != 0x41 || rds(id, 0x4001) != 0x42) continue;
    ad = rds(id, 0x4004) | rds(id, 0x4005) << 8;
    if (ad && callext(id, ad)) return;
  }
  syn();
}
