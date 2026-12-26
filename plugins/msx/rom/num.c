#include "basic.h"
#include "core.h"
/* Numbers to text and back. */
#pragma codeseg CODE2
#pragma constseg CODE2
static u8 dig[18], ndig;                 /* the digits of DAC, without the zeros at the end */
static void digits(void) {
  static u8 i; static u8 *p;
  for (i = 0, p = DAC + 1; i < 14; p++) { dig[i++] = *p >> 4; dig[i++] = *p & 15; }
  for (ndig = 14; ndig > 1 && !dig[ndig - 1]; ndig--);
}
static char *o;
static void expo(int e) {
  *o++ = 'E';
  if (e < 0) { *o++ = '-'; e = -e; } else *o++ = '+';
  *o++ = '0' + (u8)e / 10; *o++ = '0' + (u8)e % 10;
}
/* the number in a as text, with the place for the sign */
void numstr_(void) {
  static int e; static u8 i, n;
  o = nb;
  if (a.t == INT) {
    static u16 u; u = a.u.i;
    if (a.u.i < 0) { *o++ = '-'; u = -u; } else *o++ = ' ';
    i = 0; do { dig[i++] = '0' + u % 10; u /= 10; } while (u);
    while (i) *o++ = dig[--i];
    *o = 0; return;
  }
  *o++ = DAC[0] & 0x80 ? '-' : ' ';
  if (!DAC[0]) { *o++ = '0'; *o = 0; return; }
  digits();
  e = (DAC[0] & 0x7F) - 64; n = 0;
  if (e > 14 || e < -1) {
    *o++ = '0' + dig[n++];
    if (n < ndig) { *o++ = '.'; while (n < ndig) *o++ = '0' + dig[n++]; }
    expo(e - 1);
  } else {
    while (e > 0) { *o++ = n < ndig ? '0' + dig[n++] : '0'; e--; }
    if (n < ndig) { *o++ = '.'; if (e < 0) *o++ = '0'; while (n < ndig) *o++ = '0' + dig[n++]; }
  }
  *o = 0;
}
/* text -> number in a, returns what follows */
u8 *val_(u8 *p, u8 *end) {
  static int e, x; static u8 c, dot, neg, xn, any, n, i;
#define v dig
  e = 0; dot = neg = any = n = 0;
  while (p < end && *p == ' ') p++;
  if (p < end && (*p == '-' || *p == '+')) neg = *p++ == '-';
  if (p + 1 < end && *p == '&') {
    static u16 u; static u8 sh;
    c = p[1] & 0xDF; sh = c == 'H' ? 4 : c == 'B' ? 1 : 3;
    p += 2; u = 0;
    for (; p < end; p++) { c = *p; if (c >= 'a') c -= 32; c -= '0'; if (c > 9) c -= 7; if (c >> sh) break; u = (u << sh) | c; }
    seti(neg ? -u : u); return p;
  }
  for (; p < end; p++) {
    c = *p;
    if (c == ' ') continue;
    if (c == '.' && !dot) { dot = 1; continue; }
    c -= '0';
    if (c > 9) break;
    any = 1;
    if (n || c) { if (n < 15) v[n++] = c; if (!dot) e++; } else if (dot) e--;
  }
  xn = 0;
  if (any && p < end && ((*p & 0xDE) == 'D' || (*p & 0xDF) == 'E')) {
    dot = 1;
    p++; x = 0;
    if (p < end && (*p == '-' || *p == '+')) xn = *p++ == '-';
    for (; p < end && (c = *p - '0') <= 9; p++) if (x < 1000) x = x * 10 + c;
    e += xn ? -x : x;
  } else if (p < end && (*p == '%' || *p == '!' || *p == '#')) p++;
  if (!n) { seti(0); return p; }
  if (!dot && n < 6) {
    static unsigned long u;
    for (u = 0, i = 0; i < n; i++) u = u * 10 + v[i];
    if (u < 32768UL) { seti(neg ? -(int)u : (int)u); return p; }
  }
  while (n < 16) v[n++] = 0;
  for (i = 0; i < 8; i++) DAC[i + 1] = v[i << 1] << 4 | v[(i << 1) + 1];
  if (e > 63) error(6);
  a.t = DBL;
  if (e < -63) seti(0); else { DAC[0] = (e + 64) | (neg ? 0x80 : 0); dround(); }
  return p;
}
/* one number by PRINT USING: ##.## with + - ** $$ , ^^^^ */
void fmtnum_(u8 *p, u8 *end) {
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
  if (DAC[0]) { digits(); e = (DAC[0] & 0x7F) - 64; } else { for (i = 0; i < 14; i++) dig[i] = 0; e = 0; }
  dig[14] = 0;
  if (ex) { k = e; e = w; if (!plus && !minus && w) e--; k -= e; if (!DAC[0]) k = 0; }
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
    if (e <= 0) { if (w) put('0'); }
    else for (j = 0; j < e && n < 30; j++) { put(j < 14 ? '0' + dig[j] : '0'); if (comma && j < e - 1 && (e - 1 - j) % 3 == 0) put(','); }
    if (dot) { put('.'); for (i = 0; i < d && n < 34; i++) { j = e + i; put(j >= 0 && j < 14 ? '0' + dig[j] : '0'); } }
  }
  if (ex) { o = nb + n; expo(k); n += 4; }
  if (minus) put(neg ? '-' : minus == 2 ? '+' : ' ');
  if (n > len) out('%');
  for (i = n; i < len; i++) out(star ? '*' : ' ');
  for (i = 0; i < n; i++) out(nb[i]);
}
