/* dos.c, shell.c: what is known while a disk function runs, in the room for arithmetic */
#define NONE 0xFFFF
#define find dfind                                      /* stmt.c has one, too */
struct D { u8 fcb[37]; u16 have; u8 drv, nf, fs, cl, dn, bad, boot; u16 dir, dat, ncl; };
#define d (*(struct D *)0xF806)
#define FW(n) W(d.fcb + (n))
#define SIZE (*(unsigned long *)(d.fcb + 16))
extern u16 dta;
void uc(void *to, const void *from, u16 n);
void mount(void);
u16 find(u16 i);
void opened_(u16 i);
u16 xfer(unsigned long pos, u8 *mem, u16 n, u8 write);
u8 dosdisk(void);
void shell_(void);
