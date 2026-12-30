/* the screen: gfx.c, gfx2.c (MSX2), video.s and video2.s are in the bank CODE4, sprite.c in CODE2 */
#define DPPAGE B(0xFAF5)                 /* the page that is seen, the one that is drawn to */
#define ACPAGE B(0xFAF6)
#define LOGOPR B(0xFB02)                 /* 0 = PSET, 1 AND, 2 OR, 3 XOR, 4 PRESET, + 8: colour 0 is not drawn */
#define cb ((u8 *)0xF806)                /* a command for the video processor (the place of a product in bcd.s) */
#define cbx(i) (*(u16 *)(0xF806 + (i)))
__sfr __at 0x9A VP;
#define sw() (SCRMOD == 6 || SCRMOD == 7 ? 512 : 256)
#define sh() (SCRMOD > 4 ? 212 : 192)
void xy_(void);
void vreg(u8 r, u8 v); u8 vstat(u8 n); void vwait(void); void vcmd(u8 cmd);
/* video2.s: the colour and the way of a point go through cb */
void pset2_(int x, int y); int srch2(int x, int y); void chr2(void); void rowput(u8 *p, u16 bits); void rowget(u8 *p, u16 bits);
/* n bytes from or to the video memory, 4: moved by half a byte, the other half is in cb[15] */
void vrd(u8 *p, u16 n); void vwr(u8 *p, u16 n); void vrd4(u8 *p, u16 n); void vwr4(u8 *p, u16 n);
/* a picture on its way between the screen and a file or an array */
struct pic { int w, h, x, y; signed char dy; u8 back, page, n; };
#define PIC ((struct pic *)strend)
#define PICBUF (strend + 32)
u8 point2(int x, int y); void box2(int x0, int y0, int x1, int y1, u8 c); void line2(int x0, int y0, int x1, int y1, u8 c);
void paint2(u8 c, u8 b); void char2(int x, int y, u16 f);
u8 color2(void); void newpal_(void); void logop(void);
void cls2_(void); void unmark_(void); void unmark(void);
void noyjk(void); u8 ten(void);          /* no register 25 to 27; is it SCREEN 10? There a point with a colour is colour * 16 + 8 + three bits that belong to its neighbours */
void dot2(int x, int y, u8 c); u8 seen2(int x, int y);
