#include "basic.h"
#include "core.h"
/* What happens 50 times in a second: the music of PLAY and the function keys of ON KEY. Runs inside the interrupt (rom.s) with 16 KB of memory
   of our own in page 2 (slot 2), which no program sees. A voice is a queue of packets: flags, length (2), then tone (2), volume, period (2), shape. */
struct Q { u8 ring[256]; u8 r, w, used; u16 left; };
#define Qs ((struct Q *)0x8000)
void preset(void) { static u8 i; for (i = 0; i < 3; i++) { Qs[i].r = Qs[i].w = Qs[i].used = 0; Qs[i].left = 0; } mon = 0; mact = 0; }
/* a packet for voice v -> was there room */
u8 pput(u8 v) {
  static struct Q *q; static u8 i;
  q = Qs + v;
  if (q->used + pkn > 128) return 0;
  for (i = 0; i < pkn; i++) q->ring[q->w++] = pkt[i];
  q->used += pkn;
  return 1;
}
static void reg(u8 r, u8 v) { __asm__("di"); PR = r; PW = v; }
static struct Q *q;
static u8 get(void) { q->used--; return q->ring[q->r++]; }
void ptick(void) {
  static u8 n, v, d; static u16 j;
  j = JIFFY; n = j - lastj; lastj = j;
  if (!n || n > 20) n = 1;
  if (kon) {
    static u8 now, up;
    now = (u8)~((B(0xFBEB) >> 5) | (B(0xFBEC) << 3)) & 31; up = now & ~kwas; kwas = now;
    if (up) kpend |= (B(0xFBEB) & 1 ? (u16)up : (u16)up << 5) & kon;
  }
  for (; n && mon; n--) {
    if (!mact) mact = 7;
    for (v = 0; v < 3; v++) {
      if (!(mact & (1 << v))) continue;
      q = Qs + v;
      if (q->left && --q->left) continue;
      if (!q->used) continue;
      d = get();
      if (d & 128) { reg(8 + v, 0); mact &= ~(1 << v); continue; }
      *(u8 *)&q->left = get(); ((u8 *)&q->left)[1] = get();
      if (d & 1) { reg(v << 1, get()); reg((v << 1) + 1, get()); }
      if (d & 4) { reg(11, get()); reg(12, get()); }
      if (d & 8) reg(13, get());
      if (d & 2) reg(8 + v, get());
    }
    if (!mact) { mon = mon - 1; if (mon) mact = 7; }
  }
}
