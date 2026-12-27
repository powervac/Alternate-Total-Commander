#include "basic.h"
#include "core.h"
/* the editor: a new row between two others */
#pragma codeseg CODE2
#pragma constseg CODE2
#define LT ((u8 *)0xFBB1)                /* LINTTB: 0 = the text of this row (1-24) goes on in the next one */
#define ROWS B(0xF3B1)
static u16 at(u8 r, u8 c) {
  static u8 w;
  w = SCRMOD ? 32 : LINLEN > 40 ? 80 : 40;
  return W(0xF922) + (u16)(r - 1) * w + ((u8)(w - LINLEN + 1) >> 1) + c - 1;
}
void openrow_(u8 r) {
  static u8 i;
  for (i = ROWS; i > r; i--) {
    static u8 c, n;
    for (c = 1; c <= LINLEN; c += 40) {                /* the room there has 40 places */
      n = LINLEN - c + 1; if (n > 40) n = 40;
      rhl = at(i - 1, c); rde = 0xFC18; rbc = n; bios(0x59);
      rhl = 0xFC18; rde = at(i, c); rbc = n; bios(0x5C);
    }
    LT[i] = LT[i - 1];
  }
  for (i = 1; i <= LINLEN; i++) { rhl = at(r, i); ra = ' '; bios(0x4D); };
  LT[r] = 1;
}
