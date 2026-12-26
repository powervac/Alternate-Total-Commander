/* A BASIC for the MSX, written from the published descriptions of the language. Part of Alternate Commander, plugins/msx/rom. */
typedef unsigned char u8;
typedef unsigned int u16;
#define B(a) (*(volatile u8 *)(a))
#define W(a) (*(volatile u16 *)(a))
enum { INT = 2, STR = 3, FLT = 4 };
struct V { u8 t; union { int i; float f; struct { u8 n; u8 *p; } s; } u; };
extern struct V a;                       /* the value of the last expression */
extern u8 *tp, *ln, *cs;
#define himem (*(u8 **)0xFC4A)           /* HIMEM, STREND: at the places where programs look for them */
#define strend (*(u8 **)0xF6C6)
extern u8 ra; extern u16 raf, rbc, rde, rhl;
void bios(u16 addr);
u8 slot0(u16 addr);
void ucall(u16 addr);
u16 tapeblk(u8 *to, u16 n);
u8 phydio(u16 sector, u8 *to);
void throw_(void);
void error(u8 n);
u8 ch(void);
void need(u8 c);
u8 have(u8 c);
void ev(u8 min);
void ex(void);
int evi(void);
u8 evb(void);
u16 evu(void);
void evs(void);
float evf(void);
void toflt(void);
void out(u8 c);
void outs(const char *s);
void text(void);
u8 *var(u8 create);
extern u8 vt;
#define CFG B(0x4020)                    /* 0 = a tape is in, 1 = a disk */
#define SCRMOD B(0xFCAF)
#define FORCLR B(0xF3E9)
#define BAKCLR B(0xF3EA)
#define JIFFY W(0xFC9E)
#define secbuf ((u8 *)0xEC00)
#define fatbuf ((u8 *)0xEE00)
__sfr __at 0x98 VD;
__sfr __at 0x99 VC;
/* gfx.c: in the second bank, called through rom.s */
#define gx (*(int *)0xFCB7)              /* GRPACX, GRPACY */
#define gy (*(int *)0xFCB9)
void xy(void);
void pset(int x, int y, u8 c);
void s_line(void); void s_pset(u8 c); void s_circle(void); void s_paint(void); void s_draw(void); void s_play(void);
void s_screen(void); void s_color(void); void s_put(void); void s_sprite(void); void s_vpoke(void); void s_sound(void);
int point(int x, int y);
void grpout(u8 c);
void vset(u16 ad); u8 vget(u16 ad); void vput(u16 ad, u8 v);
void psg(u8 r, u8 v);
/* file.c */
void s_bload(void);
u8 loadprog(void);
