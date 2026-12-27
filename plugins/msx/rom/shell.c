#include "basic.h"
#include "dos.h"
/* Programs of MSX-DOS (NAME.COM) without MSX-DOS: AUTOEXEC.BAT is read line by line and the programs that it names are loaded to 0100h. The machine they
 * find is made by boot.s, their disk functions are those of dos.c. There is no prompt: after the last line comes BASIC */
#pragma codeseg CODE5
#pragma constseg CODE5
#define line ((u8 *)0xF55E)

/* a name from the text p into the FCB at to: drive, 8 + 3 letters with spaces, * = ???; -> behind it */
static u8 *name(u8 *p, u8 *to) {
  u8 k = 1, end = 9;
  __builtin_memset(to, 0, 16); __builtin_memset(to + 1, ' ', 11);
  if (*p && p[1] == ':') { *to = (*p & 0xDF) - 64; p += 2; }
  for (; *p > ' ' && *p != '/' && *p != ',' && *p != '='; p++) {
    if (*p == '\\') continue;
    if (*p == '.') { k = 9; end = 12; continue; }
    if (*p == '*') { while (k < end) to[k++] = '?'; continue; }
    if (k < end) to[k++] = *p;
  }
  return p;
}
static u16 look(const u8 *n) { __builtin_memcpy(d.fcb + 1, n, 11); return find(0); }
static const u8 bat[] = "AUTOEXECBAT", bas[] = "AUTOEXECBAS", sys[] = "MSXDOS  SYS";
/* does the disk start under MSX-DOS? */
u8 dosdisk(void) {
  d.boot = d.bad = d.drv = 0; d.have = NONE;
  mount();
  return !d.bad && look(bat) != NONE && (look(sys) != NONE || look(bas) == NONE);
}
/* HL = where the next line of AUTOEXEC.BAT begins -> A = 0: a program is in the memory */
void shell_(void) {
  u16 pos = rhl, i; u8 k, n, *p;
  d.boot = 1; d.bad = 0; d.have = NONE; d.drv = 0;
  mount();
  while (!d.bad) {
    if ((i = look(bat)) == NONE) break;
    opened_(i);
    n = xfer(pos, line, 120, 0);
    if (!n || *line == 0x1A) break;
    for (k = 0; k < n && line[k] != 13 && line[k] != 10 && line[k] != 0x1A; k++) if (line[k] >= 'a' && line[k] <= 'z') line[k] -= 32;
    pos += k; if (line[k] != 0x1A) pos++;
    line[k] = 0;
    for (p = line; *p == ' ' || *p == 9 || *p == '@'; p++);
    if (!*p) continue;
    p = name(p, d.fcb);
    if (d.fcb[1] == 'M' && d.fcb[2] == 'O' && d.fcb[3] == 'D' && d.fcb[4] == 'E' && d.fcb[5] == ' ') { /* MODE 40, MODE 80 */
      for (k = 0; *p; p++) if (*p >= '0' && *p <= '9') k = k * 10 + *p - '0';
      if (k && k <= 80) { B(0xF3AE) = k; ra = 0; bios(0x5F); }
      continue;
    }
    if (d.fcb[9] != ' ' && d.fcb[9] != 'C') continue;
    d.fcb[9] = 'C'; d.fcb[10] = 'O'; d.fcb[11] = 'M';
    if ((i = find(0)) == NONE) continue;
    opened_(i);
    if (SIZE > 0xE700) continue;
    xfer(0, (u8 *)0x100, SIZE, 0);
    if (d.bad) break;
    for (k = 0; p[k]; k++);
    p[k] = 13; uc((u8 *)0x80, &k, 1); uc((u8 *)0x81, p, k + 1); p[k] = 0;
    for (k = 0; k < 2; k++) { while (*p == ' ') p++; p = name(p, d.fcb); uc((u8 *)0x5C + (k << 4), d.fcb, 16); }
    dta = 0x80; ra = 0; rhl = pos;
    return;
  }
  ra = 1;
}
