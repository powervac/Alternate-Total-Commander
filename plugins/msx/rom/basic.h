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
void text(void); void noyjk(void); void clm(void); void baud(void);
#define CLMLST B(0xF3B2)
u8 *var(u8 create);
extern u8 vt;
#define SCRMOD B(0xFCAF)
#define ATRBYT B(0xF3F2)                 /* the colour that was used last: DRAW goes on with it */
#define FORCLR B(0xF3E9)
#define BAKCLR B(0xF3EA)
#define JIFFY W(0xFC9E)
__sfr __at 0x98 VD;
__sfr __at 0x99 VC;
__sfr __at 0xA0 PR;
__sfr __at 0xA1 PW;
/* Our variables in hooks (FF4Dh-FFA6h) that only the original BASIC calls: SLTWRK, the usual place for cartridges, belongs to the ROM of a disk drive */
#define mon B(0xFF52)                    /* PLAY statements that have not ended */
#define mact B(0xFF53)                   /* the voices that still play in the first of them; PEEK gives it as MUSICF (FB3Fh) */
#define lastj W(0xFF54)
#define kon W(0xFF56)                    /* KEY(n) ON, the keys that were pressed, those that wait, KEY(n) STOP */
#define kpend W(0xFF58)
#define kwas B(0xFF5A)
#define kstr W(0xFF5B)
#define evk ((u16 *)0xFEE9)              /* the lines of ON KEY GOSUB, below our second stack. FF70h-FF73h and FF89h-FF8Ch stay free: programs put jumps there */
#define linked B(0xFF5D)                 /* the program has addresses in place of line numbers (target) */
#define contp (*(u8 **)0xFF5E)           /* edit.c: where CONT goes on */
#define contl (*(u8 **)0xFF60)
#define automode B(0xFF76)               /* AUTO */
#define autonum W(0xFF77)
#define autostep W(0xFF79)
#define llo W(0xFF7B)
#define lhi W(0xFF7D)
#define climit (*(u8 **)0xFF7F)          /* the end of the room for the short form of a line */
#define tokto (*(u8 **)0xFF81)
#define edx (*(u8 *)0xFF83)
#define edy (*(u8 *)0xFF84)
#define pkn B(0xFF62)
#define pkt ((u8 *)0xFF63)
/* file.c: the disk */
#define fat0 B(0xFF90)                   /* the first sector of the FAT, how many FATs, their sectors */
#define nfats B(0xFF91)
#define fatn B(0xFF92)
#define dir0 W(0xFF93)
#define dirn B(0xFF95)
#define dat0 W(0xFF96)
#define cls B(0xFF98)                    /* sectors in a cluster */
#define nclus W(0xFF99)                  /* the last cluster + 1 */
#define hint W(0xFF9B)                   /* the search for a free cluster starts here */
#define opend W(0xFF9D)                  /* bit n: file n is open on a disk */
#define opened W(0xFF9F)                 /* bit n: file n is open */
#define fatdirty W(0xFFA1)               /* bit n: sector n of the FAT was changed */
#define secbuf (*(u8 **)0xFFA3)          /* the buffer of the file that is in use: a sector, or a block of the tape */
#define disk B(0xFFA5)                   /* 0 = there is no disk, 1 = the emulator reads and writes sectors, 2 = the BIOS (PHYDIO) */
#define maxf B(0xFFA6)                   /* MAXFILES */
#define LPTPOS B(0xF415)
void mreset(void); u8 mput(u8 v);        /* rom.s: preset, pput with our own memory in page 2 */
/* gfx.c: in the second bank, called through rom.s */
#define gx (*(int *)0xFCB7)              /* GRPACX, GRPACY */
#define gy (*(int *)0xFCB9)
void xy(void);
void pset(int x, int y, u8 c);
void s_line(void); void s_pset(u8 c); void s_circle(void); void s_paint(void); void s_draw(void); void s_play(void);
void s_screen(void); void s_color(void); void s_put(void); void s_kanji(void); void kdots(int x, int y); void s_sprite(void); void s_vpoke(void); void s_sound(void);
int point(int x, int y);
void grpout(u8 c);
void vset(u16 ad); u8 vget(u16 ad); void vput(u16 ad, u8 v); void vcopy(u16 ad, const u8 *p, u16 n);
extern u8 *mp, *me; extern u8 mgot; u8 mch(void); u8 mcmd(void); u8 mblank(void); int mnum(int def); /* the little languages of DRAW and PLAY: expr.c */
u8 *macro(u8 *to); void varptr(void); void vchk(u16 ad); void plinit(void); void getsprite(void);
void vreg(u8 r, u8 v); void vdpset(void); void vdpget(void); void base(void); void baseset(void); void set2(void); void page(u8 d, u8 v); u8 get2(void); void copy2(void); u16 picrow(u8 get); u8 pictarget(u8 dir); void picsave(void); void picarr(void); void arrayof(void); extern u8 *pica; extern u16 picn; u8 arrname(void); void cls2(void); u8 turbo(void); /* gfx2.c, sprite.c */
/* file.c: in the third bank */
#define RECBUF(n) (himem - ((u16)(n) << 8)) /* the record of file n for FIELD, GET and PUT */
extern u8 fpeek, fend, loadr, onlytext, pcol, pfile;
void ocopy(void *to, const void *from); extern u16 on; u16 tapewr(const u8 *from, u16 n);
void finit(void); void closeall(void); void close0(void);
void finsel(u8 n);                       /* file n for INPUT # */
u8 fgetc_(void); u8 fchan(u8 n); void fput(u8 c); void fnum(u8 op);
u8 loadprog(void);                       /* loadr: ,R */
void s_open(void); void s_close(void); void s_field(void); void s_get(void); void s_putrec(void); void s_lset(u8 right); void s_maxfiles(void);
void s_save(void); void s_csave(void); void s_bsave(void); void s_bload(void); void s_files(void); void s_kill(void); void s_name(void); void s_copy(void); void s_call(void); void dski(u8 write); void rawsec(u8 d, u16 s); void stamp(u8 *p); void prompt(void); void beep(void); u16 place(u8 r, u8 c);
void savelinks(void); void textload(u8 merge); void s_merge(void);
u8 *mkvar(void); u8 *arrvar(void); void prim2(u8 c); void evop(u8 p); void mixi(void); /* what fast.s calls */
void next2(void); void stmt2(u8 c); void if2(void); u8 stopkey(void); void events(void); void keyevent(void);
u8 *nextstr(u8 *p);                       /* fast.s: the next variable for a string from p on, 0 = there is none */
