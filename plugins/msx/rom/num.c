#include "basic.h"
#include "core.h"
#include <math.h>
/* Numbers to text and back. */
#pragma codeseg CODE2
#pragma constseg CODE2
static const float p10[] = { 1e1f, 1e2f, 1e4f, 1e8f, 1e16f, 1e32f };
static float scale(float f, int e) {
  u8 i, n = e < 0 ? -e : e;
  for (i = 0; n; n >>= 1, i++) if (n & 1) { if (e < 0) f /= p10[i]; else f *= p10[i]; }
  return f;
}
/* the number in a as text, with the place for the sign */
void numstr_(void) {
  static float f; static unsigned long d; static int e; static char dig[8]; static u8 i, n, top; static char *o;
  o = nb;
  if (a.t == INT) {
    static u16 u; u = a.u.i;
    if (a.u.i < 0) { *o++ = '-'; u = -u; } else *o++ = ' ';
    i = 0; do { dig[i++] = '0' + u % 10; u /= 10; } while (u);
    while (i) *o++ = dig[--i];
    *o = 0; return;
  }
  f = a.u.f;
  if (f < 0) { *o++ = '-'; f = -f; } else *o++ = ' ';
  if (f == 0) { *o++ = '0'; *o = 0; return; }
  if (f < 9999999.0f && f == floorf(f)) { d = f; top = 7; e = 7; for (i = 7; i--;) { dig[i] = d % 10; d /= 10; } }
  else {
    e = 0;
    while (f >= 1e10f) { f /= 1e5f; e += 5; }
    while (f >= 1.0f) { f /= 10.0f; e++; }
    while (f < 1e-5f) { f *= 1e5f; e -= 5; }
    while (f < 0.1f) { f *= 10.0f; e--; }
    top = 6;
    d = f * 1e6f + 0.5f;
    if (d >= 1000000UL) { d /= 10; e++; }
    for (i = 6; i--;) { dig[i] = d % 10; d /= 10; }
  }
  for (n = 0; n < top - 1 && !dig[n]; n++) e--;
  while (top > n + 1 && !dig[top - 1]) top--;
  if (e > 14 || e < -1) {
    *o++ = '0' + dig[n++];
    if (n < top) { *o++ = '.'; while (n < top) *o++ = '0' + dig[n++]; }
    *o++ = 'E'; e--;
    if (e < 0) { *o++ = '-'; e = -e; } else *o++ = '+';
    *o++ = '0' + e / 10; *o++ = '0' + e % 10;
  } else {
    while (e > 0) { *o++ = n < top ? '0' + dig[n++] : '0'; e--; }
    if (n < top) { *o++ = '.'; while (e < 0) { *o++ = '0'; e++; } while (n < top) *o++ = '0' + dig[n++]; }
  }
  *o = 0;
}
/* text -> number in a, returns what follows */
u8 *val_(u8 *p, u8 *end) {
  static float f; static int e, x; static u8 c, dot, neg, xn, any;
  f = 0; e = 0; dot = neg = any = 0;
  while (p < end && *p == ' ') p++;
  if (p < end && (*p == '-' || *p == '+')) neg = *p++ == '-';
  if (p + 1 < end && *p == '&') {
    static u16 u; static u8 sh;
    c = p[1] & 0xDF; sh = c == 'H' ? 4 : c == 'B' ? 1 : 3;
    p += 2; u = 0;
    for (; p < end; p++) { c = *p; if (c >= 'a') c -= 32; c -= '0'; if (c > 9) c -= 7; if (c >> sh) break; u = (u << sh) | c; }
    seti(u); return p;
  }
  for (; p < end; p++) {
    c = *p;
    if (c == ' ') continue;
    if (c == '.' && !dot) { dot = 1; continue; }
    c -= '0';
    if (c > 9) break;
    any = 1;
    f = f * 10.0f + c;
    if (dot) e--;
  }
  if (any && p < end && ((*p & 0xDE) == 'D' || (*p & 0xDF) == 'E')) {
    p++; xn = 0; x = 0;
    if (p < end && (*p == '-' || *p == '+')) xn = *p++ == '-';
    for (; p < end && (c = *p - '0') <= 9; p++) x = x * 10 + c;
    e += xn ? -x : x;
  } else if (p < end && (*p == '%' || *p == '!' || *p == '#')) p++;
  if (e) f = scale(f, e);
  if (neg) f = -f;
  if (!e && f < 32768.0f && f > -32769.0f) seti((int)f); else setf(f);
  return p;
}

