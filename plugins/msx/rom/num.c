#include "basic.h"
#include "core.h"
/* Numbers to text and back. */
#pragma codeseg CODE2
#pragma constseg CODE2
u8 dig[18], ndig;                        /* the digits of DAC, without the zeros at the end */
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
extern u8 valsat;
u8 *val_(u8 *p, u8 *end) {
  static int e, x; static u8 c, dot, neg, xn, any, n, i;
#define v dig
  e = 0; dot = neg = any = n = 0;
  while (p < end && *p == ' ') p++;
  if (p < end && (*p == '-' || *p == '+')) neg = *p++ == '-';
  if (p < end && *p == '&') {
    static u16 u; static u8 sh;
    c = p + 1 < end ? p[1] & 0xDF : 0; sh = c == 'H' ? 4 : c == 'B' ? 1 : c == 'O' ? 3 : 0;
    if (!sh) syn();
    p += 2; u = 0;
    for (; p < end; p++) { c = *p; if (c >= 'a') c -= 32; c -= '0'; if (c > 9) c -= 7; if (c >> sh) break; if (u >> (16 - sh)) error(6); u = (u << sh) | c; }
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
    while (p < end && *p == ' ') p++;
    if (p < end && (*p == '-' || *p == '+')) xn = *p++ == '-';
    for (; p < end; p++) { if (*p == ' ') continue; c = *p - '0'; if (c > 9) break; if (x < 1000) x = x * 10 + c; }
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
  if (valsat) { if (e > 63) e = 63; }
  else if (e > 63 || e < -64) error(6);
  if (e < -63) { seti(0); return p; }
  a.t = DBL;
  DAC[0] = (e + 64) | (neg ? 0x80 : 0); dround();
  return p;
}
