/* edit.c */
void direct(void); u8 key(void); u8 editline(u8 first);
void ended(void); void s_list(void); void s_new(void); void s_delete(void); void s_auto(void); void s_renum(void); void s_cont(void);
void *memmove(void *to, const void *from, u16 n);
/* what expr.c shares with stmt.c */
struct S { u8 n; u8 *p; };
extern u16 basesp;
#define sst ((struct S *)0xF67A)         /* TEMPST: 10 strings that an expression still needs */
#define deft ((u8 *)0xF6CA)              /* DEFTBL: the types of the names A-Z */
#define nb ((char *)0xF7C5)              /* FBUFFR: a number as text */
#define lbuf ((u8 *)0xF55E)              /* BUF: a line from the keyboard */
#define USRTAB ((u16 *)0xF39A)
#define CSTACK 520
#define FSZ 24                           /* the size of a FOR on the stack */
#define CSRX B(0xF3DD)
#define CSRY B(0xF3DC)
#define ROWS ((u8)(B(0xF3B1) + B(0xF3DE))) /* CRTCNT and CNSDFG (FFh): the last row for text, above the function keys */
#define LINLEN B(0xF3B0)
#define tty B(0xF661)                    /* TTYPOS: the column for POS, TAB and the comma. SCREEN and CLS by the BIOS alone do not change it */
#define vartab (*(u8 **)0xF6C2)          /* VARTAB, ARYTAB, MEMSIZ, FRETOP, STKTOP, DATPTR */
#define arytab (*(u8 **)0xF6C4)
#define strtop (*(u8 **)0xF672)
#define strp (*(u8 **)0xF69B)
#define strbot (*(u8 **)0xF674)
#define dp (*(u8 **)0xF6C8)
extern u8 *st;
extern u16 strsize;
extern u8 *errtp, *errln, *errt; extern u8 inerr;
extern u8 errn;                          /* the error on its way, 0 = the end of the program */
#define ERRFLG B(0xF414)                 /* ERR and ERL: they stay until the next error */
#define DBEND ((u8 *)0xFAF5)             /* the end of the queues of PLAY */
#define ERRLIN W(0xF6B3)
extern u8 ev_on, ev_str, sst_n, chan, brk;  /* chan: 0 the screen, 1 GRP:, 2 the printer, 3 the file pfile */
extern u8 zero[8];
extern u16 nm; extern u8 nt;
void syn(void);
void fc(void);
void nl(void);
void seti(int i);
void setu(u16 u);
void numstr(void);
void fmtnum(u8 *p, u8 *end);
u8 *val(u8 *p, u8 *end); void instr(void); void inputs(void);
void push(void);
void newstr(u8 n);
void room(u16 n);
void parsename(void);
u8 *findv(u8 t, u16 name);               /* float.s */
u8 *find(u8 t, u16 name, u8 create);
u8 *findary(u8 t, u16 name);
u8 *newary(u8 t, u16 name, u8 nd, int *dim);
u8 indexes(int *x);
void load(u8 *p, u8 t);
void store(u8 *p, u8 t);
void par(void);
u8 optdigit(void);
void prim(void);
