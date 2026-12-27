#include "basic.h"
#include "core.h"
/* Numbers of PRINT USING. */
#pragma codeseg CODE1
#pragma constseg CODE1
extern u8 dig[18];
static void digits1(void) {
  static u8 i; static u8 *p;
  for (i = 0, p = DAC + 1; i < 14; p++) { dig[i++] = *p >> 4; dig[i++] = *p & 15; }
}
/* one number by PRINT USING: ##.## with + - ** $$ , ^^^^ */
void fmtnum(u8 *p, u8 *end) {
  static u8 z;
  static u8 w, d, dot, neg, comma, star, plus, minus, dollar, ex, n, i, len, first; static int e, k;
  len = end - p;
  w = d = dot = comma = star = plus = minus = dollar = ex = 0; first = 1;
  for (; p < end; p++, first = 0) {
    i = *p;
    if (i == '.') dot = 1;
    else if (i == ',') { comma = 1; w++; }
    else if (i == '^') ex = 1;
    else if (i == '-') minus = 1;
    else if (i == '+') { if (first) plus = 1; else minus = 2; }
    else { if (i == '*') star = 1; if (i == '$' || i == '\\') dollar = 1; if (dot) d++; else w++; }
  }
  toflt();
  neg = DAC[0] & 0x80;
  if (DAC[0]) { digits1(); e = (DAC[0] & 0x7F) - 64; } else { for (i = 0; i < 14; i++) dig[i] = 0; e = 0; }
  dig[14] = 0;
  if (e > 14 && !ex) { numstr(); nb[0] = ' '; out('%'); outs(nb); return; }
  if (ex) { k = 0; if (DAC[0]) { k = e; e = w; if (!plus && !minus) e--; k -= e; } }
  k = ex ? k : 0;
  { static int pos;                                   /* so many digits stay */
    pos = e + d;
    if (pos < 0) { for (i = 0; i < 14; i++) dig[i] = 0; }
    else if (pos < 14) {
      static u8 up;
      up = dig[pos] >= 5;
      for (i = pos; i < 14; i++) dig[i] = 0;
      for (i = pos; up && i; ) { i--; if (++dig[i] == 10) dig[i] = 0; else up = 0; }
      if (up) { for (i = 13; i; i--) dig[i] = dig[i - 1]; dig[0] = 1; if (ex) k++; else e++; }
    }
  }
  n = 0;
#define put(c) nb[n++] = c
  if (neg && !minus) put('-'); else if (plus) put(neg ? '-' : '+');
  if (dollar) put('$');
  { static int j;
    z = n + (dot ? d + 1 : 0) + (ex ? 4 : 0) + (minus ? 1 : 0);
    if (e <= 0) { if (w && (z < len || !d)) put('0'); }
    else for (j = 0; j < e && n < 30; j++) { put(j < 14 ? '0' + dig[j] : '0'); if (comma && !ex && j < e - 1 && (e - 1 - j) % 3 == 0) put(','); }
    if (dot) { put('.'); for (i = 0; i < d && n < 34; i++) { j = e + i; put(j >= 0 && j < 14 ? '0' + dig[j] : '0'); } }
  }
  if (ex) { nb[n++] = 'E'; if (k < 0) { nb[n++] = '-'; k = -k; } else nb[n++] = '+'; nb[n++] = '0' + (u8)k / 10; nb[n++] = '0' + (u8)k % 10; }
  if (minus) put(neg ? '-' : minus == 2 ? '+' : ' ');
  if (n > len) out('%');
  for (i = n; i < len; i++) out(star ? '*' : ' ');
  for (i = 0; i < n; i++) out(nb[i]);
}
