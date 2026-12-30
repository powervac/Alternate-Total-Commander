#include "basic.h"
#include "core.h"
/* What found no room in the other banks: in the last one, behind the entry 4666h */
#pragma codeseg CODE7
#pragma constseg CODE7
/* VARPTR(name), VARPTR(#n): the record of file n begins 9 bytes behind it, as on the original */
void varptr_(void) {
  u8 *p; u8 n;
  need('(');
  if (have('#')) { n = evb(); if (n > maxf) error(52); p = RECBUF(n) - 9; }
  else {
    p = var(0);
    if (p == zero) fc();
    if (vt & 12) { load(p, vt); toflt(); if (vt == DBL) dacget(p); else __builtin_memcpy(p, DAC, 4); }
  }
  need(')');
  seti((int)p);
}
