/* A BASIC for the MSX, written from the published descriptions of the language. Part of Alternate Commander, plugins/msx/rom. */
typedef unsigned char u8;
typedef unsigned int u16;
#define B(a) (*(volatile u8 *)(a))
#define W(a) (*(volatile u16 *)(a))
enum { INT = 2, STR = 3, SNG = 4, DBL = 8 };
/* the value of the last expression: DAC, where the MSX has it. A number has 8 bytes there, a whole number lies at DAC + 2; in our strings length and address */
struct V { u8 t; u16 d; union { int i; struct { u8 n; u8 *p; } s; } u; u8 rest[3]; };
extern struct V a;                       /* F7F5 (rom.s) */
#define DAC ((u8 *)0xF7F6)
#define ARG ((u8 *)0xF847)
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
void toflt(void);
void toint(void);
/* bcd.s: DAC = DAC ? ARG */
void argset(const u8 *p); void dacset(const u8 *p); void dacget(u8 *p); void dac2arg(void);
void dadd(void); void dsub(void); void dmul(void); void ddiv(void); void dneg(void); void dsng(void); void dround(void); void dnorm(void); void rndadd(void);
signed char dcmp(void); void itod(int i); void utod(u16 u); u16 dmag(void); u8 dfix(void);
/* math.c, second bank */
void dsin(void); void dcos(void); void dtan(void); void datn(void); void dexp(void); void dlog(void); void dsqr(void); void dpow(void); void drnd(void);
void out(u8 c);
void outs(const char *s);
void text(void);
u8 *var(u8 create);
extern u8 vt;
#define CFG (B(0x4020) == 1)             /* 4020h: 0 = a tape is in, 1 = a disk, 2 = nothing */
#define SCRMOD B(0xFCAF)
#define FORCLR B(0xF3E9)
#define BAKCLR B(0xF3EA)
#define JIFFY W(0xFC9E)
#define secbuf ((u8 *)0xEC00)
#define fatbuf ((u8 *)0xEE00)
__sfr __at 0x98 VD;
__sfr __at 0x99 VC;
__sfr __at 0xA0 PR;
__sfr __at 0xA1 PW;
/* music.c. Its state lies in SLTWRK, the place for cartridges, which has room here */
#define mon B(0xFD4C)                    /* PLAY statements that have not ended */
#define mdone B(0xFD4D)                  /* the voices that have ended in the first of them */
#define pkn B(0xFD4E)
#define pkt ((u8 *)0xFD4F)
#define lastj W(0xFD58)
#define kon W(0xFD5A)                    /* KEY(n) ON, the keys that were pressed, those that wait, KEY(n) STOP */
#define kpend W(0xFD5C)
#define kwas B(0xFD5E)
#define kstr W(0xFD5F)
#define evk ((u16 *)0xFD61)              /* the lines of ON KEY GOSUB */
#define fkind B(0xFD75)                  /* the open file (one): its number + 1 */
#define grpch W(0xFD76)                  /* the numbers of files that are GRP: */
#define nulch W(0xFD78)                  /* LPT: */
#define contp (*(u8 **)0xFD7A)           /* edit.c: where CONT goes on */
#define contl (*(u8 **)0xFD7C)
#define linked B(0xFD7E)                 /* the program has addresses in place of line numbers (target) */
#define automode B(0xFD7F)               /* AUTO */
#define autonum W(0xFD80)
#define autostep W(0xFD82)
#define llo W(0xFD84)
#define lhi W(0xFD86)
#define climit (*(u8 **)0xFD89)          /* the end of the room for the short form of a line */
#define tokto (*(u8 **)0xFD8B)
#define edx (*(u8 *)0xFD8D)
#define edy (*(u8 *)0xFD8E)
void mreset(void); u8 mput(u8 v);        /* rom.s: preset, pput with our own memory in page 2 */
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
void plinit(void); void getsprite(void);
/* file.c */
void openfile(void);
u8 fget(void); extern u8 fend, fpeek;
void s_bload(void);
u8 loadprog(void); extern u8 loadr;      /* loadr: ,R */
void s_files(void);
