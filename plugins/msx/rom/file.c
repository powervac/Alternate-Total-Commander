#include "basic.h"
#include "core.h"
#include "gfx.h"
/* Files on disks (FAT12, reading and writing), on cassettes and on the screen or printer; SAVE, LOAD, BSAVE, BLOAD, FIELD ... In the third bank. */
#pragma codeseg CODE3
#pragma constseg CODE3
void listline(u8 *p);
enum { CAS, DSK, GRP, CRT, LPT };        /* dev */
enum { INP = 1, OUT = 2, RND = 4, RAW = 8 }; /* mode; RAW: no 1Ah at the end */
struct F {
  u8 mode, dev;
  u16 first, clus, cidx;                 /* the first cluster; the one with the position, which one of the file that is */
  unsigned long size, pos;
  u16 bsec;                              /* the sector in the buffer, FFFFh = none */
  u8 dirty, changed;                     /* the buffer, the entry in the directory */
  u16 dsec; u8 dent, drv;                /* the place of the entry, the drive */
  u8 col;
  u16 len, rec;                          /* of records */
};
/* the file in use. The others wait with their buffers in our own memory, together with the FAT; 16 = the directory and the FAT */
static struct F f; static u8 cur;
#define SYS 16
#define OFAT 0x8320                      /* the FATs of two drives, or a large one of up to 12 sectors */
#define FATAT (OFAT + (mslot ? 0xC00 : 0))
#define OGEO(n) ((u8 *)0xBF40 + ((n) << 4)) /* what is known of the disk in the place n for a FAT, while the other one is in use: from fat0 on, the drive */
#define OFILE(n) (0x9B20 + (u16)(n) * 544)
#define BUFSIZE (disk ? 512 : 256)
#define NONE 0xFFFF
static u8 name[11], len83, dev, drive, mdrive, mslot; static u16 fw;
u8 fpeek, fend, loadr, onlytext, pcol, pfile;
u8 phydio(u16 sector, u8 *to);           /* rom.s; the drive in rbc, 100h = write */

static void oc(void *to, const void *from, u16 n) { on = n; ocopy(to, from); }
/* the buffer to our own memory or back. On a machine without a disk it moves with CLEAR and may lie in page 2 itself: then in small pieces */
static void swap(u8 *own, u8 back) {
  u16 i;
  if (!secbuf) return;
  if ((u16)secbuf >= 0xC000) { if (back) oc(secbuf, own, BUFSIZE); else oc(own, secbuf, BUFSIZE); return; }
  for (i = 0; i < 256; i += 32) {
    if (back) { oc((u8 *)0xF806, own + i, 32); __builtin_memcpy(secbuf + i, (u8 *)0xF806, 32); }
    else { __builtin_memcpy((u8 *)0xF806, secbuf + i, 32); oc(own + i, (u8 *)0xF806, 32); }
  }
}
static void sel(u8 n) {
  if (n == cur) return;
  oc((void *)OFILE(cur), &f, sizeof f);
  if (f.bsec != NONE) swap((u8 *)(OFILE(cur) + 32), 0);
  cur = n;
  oc(&f, (void *)OFILE(n), sizeof f);
  if (f.bsec != NONE) swap((u8 *)(OFILE(n) + 32), 1);
}
static u16 bit(u8 n) { return (u16)1 << n; }

/* ---- sectors, FAT ---- */
/* d: the drive, + 128 = write */
static void raw(u8 d, u16 s) {
  u8 e;
  rbc = d & 128 ? 0x100 | (d & 127) : d;
  e = phydio(s, secbuf);
  if (e) { f.bsec = NONE; error(e == 1 ? 68 : e == 3 ? 70 : 69); }
}
static void sector(u16 s, u8 write) { raw(write ? mdrive | 128 : mdrive, s); }
void rawsec_(u8 d, u16 s) { sel(SYS); f.bsec = NONE; raw(d, s); } /* for DSKI$, DSKO$ and FORMAT */
/* the sector s of the directory in the buffer */
static void dsk(u16 s) { sel(SYS); if (f.bsec != s) { sector(s, 0); f.bsec = s; } }
static u16 fatget(u16 c) {
  oc(&fw, (void *)(FATAT + c + (c >> 1)), 2);
  return c & 1 ? fw >> 4 : fw & 0xFFF;
}
static void fatset(u16 c, u16 v) {
  u16 o;
  o = c + (c >> 1);
  oc(&fw, (void *)(FATAT + o), 2);
  fw = c & 1 ? (fw & 15) | v << 4 : (fw & 0xF000) | v;
  oc((void *)(FATAT + o), &fw, 2);
  fatdirty |= bit(o >> 9) | bit((o + 1) >> 9);
}
static void flushfat(void) {
  u8 i, k;
  if (!fatdirty) return;
  sel(SYS);
  for (i = 0; i < fatn; i++) if (fatdirty & bit(i)) {
    f.bsec = NONE;
    oc(secbuf, (void *)(FATAT + ((u16)i << 9)), 512);
    for (k = 0; k < nfats; k++) sector(fat0 + i + k * fatn, 1);
  }
  fatdirty = 0;
}
/* disks of 1985 without numbers in their first sector: FAT byte F8h-FFh -> sectors / 8, sectors of a FAT, of a cluster, of the directory */
static const u8 media[] = { 90, 2, 2, 7, 180, 3, 2, 7, 80, 1, 2, 7, 160, 2, 2, 7, 45, 2, 1, 4, 90, 2, 2, 7, 40, 1, 1, 4, 80, 1, 2, 7 };
static void readfat(void) { u8 i; for (i = 0; i < fatn; i++) { sector(fat0 + i, 0); oc((void *)(FATAT + ((u16)i << 9)), secbuf, 512); } }
/* the other place for a FAT with what is known of its disk. The buffer is that of the directory then */
static void other(void) {
  flushfat();
  sel(SYS); f.bsec = NONE;
  oc(OGEO(mslot), (u8 *)0xFF90, 13); oc(OGEO(mslot) + 13, &mdrive, 1);
  mslot ^= 1;
  oc((u8 *)0xFF90, OGEO(mslot), 13); oc(&mdrive, OGEO(mslot) + 13, 1);
}
/* is a file of the disk mdrive open? entry: that with the entry (ds, di - 1) */
static u16 ds; static u8 di, dk;                       /* sector, entry, sectors that are left */
static u8 isopen(u8 entry) {
  u8 i; static struct { u16 dsec; u8 dent, drv; } g;   /* not on the stack: that may lie in page 2 */
  sel(SYS);
  for (i = 0; i < SYS; i++) if (opend & bit(i)) {
    oc(&g, (u8 *)OFILE(i) + ((u8 *)&f.dsec - (u8 *)&f), 4);
    if (g.drv == mdrive && (!entry || (g.dsec == ds && g.dent == di - 1))) return 1;
  }
  return 0;
}
#define inuse() isopen(1)
/* the disk of the file in use */
static void ownfat(void) { if (f.drv != mdrive) { u8 n = cur; other(); sel(n); } }
/* reads the FAT, unless files of the disk are open: it may be another one */
static void mount(void) {
  u8 i; u16 n;
  if (!disk) fc();
  if (drive != mdrive) { if (fatn > 6 && isopen(0)) error(64); other(); }
  if (isopen(0)) {
    if (drive == mdrive) return;
    other(); if (isopen(0)) error(64);                 /* files of two other drives are open */
  }
  sel(SYS); f.bsec = NONE; mdrive = drive; fatdirty = 0; hint = 2;
  sector(0, 0);
  cls = secbuf[13]; nfats = secbuf[16]; fatn = secbuf[22]; fat0 = secbuf[14]; dirn = W(secbuf + 17) >> 4; n = W(secbuf + 19);
  if (W(secbuf + 11) != 512 || !cls || (cls & (cls - 1)) || !nfats || nfats > 2 || !fatn || fatn > 12 || !fat0 || !dirn || n < 64) {
    static const u8 *m;
    sector(1, 0);
    if (secbuf[0] < 0xF8 || secbuf[1] != 0xFF) error(60);
    m = media + ((secbuf[0] & 7) << 2);
    n = (u16)m[0] << 3; fatn = m[1]; cls = m[2]; dirn = m[3]; nfats = 2; fat0 = 1;
  }
  dir0 = fat0 + nfats * fatn; dat0 = dir0 + dirn;
  nclus = (n - dat0) / cls + 2;
  n = ((u16)fatn << 10) / 3;                           /* no more than the FAT has room for */
  if (nclus > n) nclus = n;
  if (fatn > 6) { if (opend) error(64); mslot = 0; fw = 0xFFFF; oc(OGEO(1) + 13, &fw, 1); } /* it needs both places */
  readfat();
}
/* hint -> a free cluster; 0 = there is none */
static u8 free(void) {
  u16 n;
  for (n = nclus - 2; n; n--) {
    if (hint >= nclus) hint = 2;
    if (!fatget(hint)) return 1;
    hint++;
  }
  return 0;
}
static u16 newclus(void) {
  if (!free()) error(66);
  fatset(hint, 0xFFF);
  return hint++;
}
static void freechain(u16 c) {
  u16 n, k;
  for (n = c, k = nclus; n >= 2 && n < nclus && k; k--) { u16 x; x = fatget(n); fatset(n, 0); n = x; }
}

/* ---- the directory ---- */
static void dirstart(void) { mount(); ds = dir0; dk = dirn; di = 0; }
/* the next entry -> its place in the buffer; 0 = the end. all: also free places */
static u8 *dirnext(u8 all) {
  u8 *e;
  for (; dk; dk--, ds++, di = 0) {
    dsk(ds);
    while (di < 16) {
      e = secbuf + ((u16)di << 5); di++;
      if (all) { if (!*e || *e == 0xE5) return e; continue; }
      if (!*e) return 0;
      if (*e != 0xE5 && !(e[11] & 0x18)) return e;
    }
  }
  return 0;
}
static u8 fits(const u8 *e) { u8 k; for (k = 0; k < 11; k++) if (name[k] != '?' && name[k] != e[k]) return 0; return 1; }
static u8 *dirfind(void) {
  u8 *e;
  dirstart();
  while ((e = dirnext(0))) if (fits(e)) return e;
  return 0;
}

/* ---- one file: bytes at its position ---- */
static void flushbuf(void) { if (f.dirty) { f.dirty = 0; sector(f.bsec, 1); } }
/* the sector with the position is in the buffer; write: the file may grow */
static void at(u8 write) {
  u16 s, want, n;
  ownfat();
  s = f.pos >> 9; want = s / cls;
  if (!f.first) { if (!write) error(55); f.first = newclus(); f.changed = 1; f.clus = 0; }
  if (!f.clus || want < f.cidx) { f.clus = f.first; f.cidx = 0; }
  while (f.cidx < want) {
    n = fatget(f.clus);
    if (n < 2 || n >= nclus) { if (!write) error(n > 0xFF0 ? 55 : 60); n = newclus(); fatset(f.clus, n); }
    f.clus = n; f.cidx++;
  }
  s = dat0 + (f.clus - 2) * cls + s % cls;
  if (f.bsec == s) return;
  flushbuf();
  if (write && !((u16)f.pos & 511) && f.pos >= f.size) __builtin_memset(secbuf, 0, 512); else sector(s, 0);
  f.bsec = s;
}
static void tapeblock(void) {
  ra = 0; bios(0xEA); if (raf & 1) error(19);
  if (tapewr(secbuf, 256)) error(19);
  bios(0xF0);
}
static void putb(u8 c) {
  if (f.dev == CAS) {
    secbuf[(u8)f.pos] = c; f.pos++;
    if (!(u8)f.pos) tapeblock();
    return;
  }
  if (!((u16)f.pos & 511) || f.bsec == NONE) at(1);
  secbuf[(u16)f.pos & 511] = c;
  f.dirty = f.changed = 1; f.pos++;
  if (f.pos > f.size) f.size = f.pos;
}
static void look(void) {
  fend = 0;
  if (f.dev == CAS) {
    if (!(u8)f.pos && f.bsec == NONE) { bios(0xE1); if (raf & 1 || tapeblk(secbuf, 256)) error(19); f.bsec = 0; }
    fpeek = secbuf[(u8)f.pos];
  } else {
    if (f.pos >= f.size) { fend = 1; return; }
    if (!((u16)f.pos & 511) || f.bsec == NONE) at(0);
    fpeek = secbuf[(u16)f.pos & 511];
  }
  if (fpeek == 0x1A) fend = 1;
}
/* n bytes in one piece: a program, a record */
/* the next bytes of the file, up to n, as they lie in the buffer: cp; 0 = the end */
static u8 *cp;
static u16 chunk(u16 n) {
  u16 k, o;
  if (f.pos >= f.size) return 0;
  at(0);
  o = (u16)f.pos & 511; k = 512 - o;
  if (k > n) k = n;
  if (k > f.size - f.pos) k = f.size - f.pos;
  cp = secbuf + o; f.pos += k;
  return k;
}
static u8 rdn(u8 *to, u16 n) {
  u16 k;
  if (f.dev == CAS) return tapeblk(to, n) == 0;
  for (; n; to += k, n -= k) { if (!(k = chunk(n))) return 0; __builtin_memcpy(to, cp, k); }
  return 1;
}
static void wrn(const u8 *p, u16 n) {
  u16 k, o;
  if (f.dev == CAS) { if (tapewr(p, n)) error(19); return; }
  while (n) {
    at(1);
    o = (u16)f.pos & 511; k = 512 - o;
    if (k > n) k = n;
    __builtin_memcpy(secbuf + o, p, k);
    f.dirty = f.changed = 1; p += k; f.pos += k; n -= k;
    if (f.pos > f.size) f.size = f.pos;
  }
}

/* ---- names ---- */
#define DRIVES (disk == 1 ? 2 : 8)
/* the next expression: "CAS:NAME", "A:NAME.EXT", "GRP:" or "NAME" -> dev, name */
static void getname(void) {
  u8 i, j, c, dot, gap, star; u8 *p; u8 n;
  evs();
  p = a.u.s.p; n = a.u.s.n;
  dev = disk ? DSK : CAS; drive = 0;
  if (n >= 4 && p[3] == ':') {
    c = p[0] & 0xDF;
    if (c == 'G') dev = GRP; else if (c == 'L') dev = LPT; else { u8 k = p[1] & 0xDF; if (c != 'C' || (k != 'R' && k != 'A')) error(56); dev = k == 'R' ? CRT : CAS; if (dev == CAS && slot0(0x2D) > 2) error(56); }
    p += 4; n -= 4;
  } else if (n >= 2 && p[1] == ':') {
    if (!disk) error(56);
    drive = (p[0] & 0xDF) - 'A'; dev = DSK; p += 2; n -= 2;
    if (drive >= DRIVES) error(62);
  }
  for (i = 0; i < 11; i++) name[i] = ' ';
  for (i = j = dot = gap = star = 0; i < n; i++) {
    c = p[i];
    if (c == ':') error(56);
    if (dev == DSK) {                                  /* not .X, A.B.C, more than 8 or 3 letters; spaces only behind each part */
      if (c == '.' && j && !dot) { j = 8; dot = 1; gap = star = 0; continue; }
      if (c == ' ') { gap = 1; continue; }
      if (c == '.' && j == 8) continue;                /* ABC.. */
      if (star || (c == '?' && (j == 11 || (j == 8 && !dot)))) continue; /* A*B is A* */
      if (c == '.' || gap || (j == 8 && !dot) || j == 11) error(56);
      if (c == '*') { c = j < 8 ? 8 : 11; while (j < c) name[j++] = '?'; star = 1; continue; }
      if (c >= 'a' && c <= 'z') c -= 32;
      if (c < 33 || c == '"' || c == '/' || c == '\\' || c == '|' || c == '<' || c == '>' || c == '+' || c == '=' || c == ';' || c == ',') error(56);
    }
    if (j < 11) name[j++] = c;
  }
  len83 = j;                                           /* 0 = no name, also when there are only spaces */
}
/* a name for one file */
static void onename(void) { u8 i; getname(); if (dev == DSK) { if (!len83) error(56); for (i = 0; i < 11; i++) if (name[i] == '?') error(56); } }

/* ---- opening and closing ---- */
static void clean(void) { __builtin_memset(&f, 0, sizeof f); f.bsec = NONE; }
void finit_(void) {
  u8 i;
  cur = SYS; clean(); mslot = mdrive = fatn = fatdirty = 0; fw = 0xFFFF; oc(OGEO(1) + 13, &fw, 1);
  for (i = 0; i < SYS; i++) oc((void *)OFILE(i), &f, sizeof f);
}
#define fhead ((u8 *)0xF7DD)             /* the end of FBUFFR */
/* the next file of the tape with this name (any, when no name was given) -> its type */
static u8 tapefind(void) {
  u8 i;
  for (;;) {
    bios(0xE1);
    if (raf & 1) error(19);
    for (i = 0; i < 10; i++) {                         /* not more than needed: a block with other data may be very short */
      if (tapeblk(fhead + i, 1)) error(19);
      if (i ? fhead[i] != fhead[0] : fhead[0] != 0xD0 && fhead[0] != 0xD3 && fhead[0] != 0xEA) break;
    }
    if (i < 10) continue;
    if (tapeblk(fhead + 10, 6)) error(19);
    if (len83) { for (i = 0; i < 6 && fhead[10 + i] == name[i]; i++); if (i < 6) continue; }
    return fhead[0];
  }
}
/* the name of a file on the tape, 10 times its type before it */
static void tapehead(u8 t) {
  u8 i;
  for (i = 0; i < 10; i++) fhead[i] = t;
  for (i = 0; i < 6; i++) fhead[10 + i] = name[i];
  ra = 1; bios(0xEA); if (raf & 1) error(19);
  if (tapewr(fhead, 16)) error(19);
  bios(0xF0);
}
/* opens the file "name" as number n; add: at its end */
static void open(u8 n, u8 mode, u8 add) {
  u8 *e; u16 c, s; unsigned long z; u8 k;
  if (opened & bit(n)) error(54);
  if (dev == CAS) {
    if (!secbuf) error(7);
    if (mode & INP) { while (tapefind() != 0xEA) if (len83) error(61); } else tapehead(0xEA);
    sel(n); clean();
  } else if (dev == DSK) {
    e = dirfind(); c = 0; z = 0;
    if (e) {
      if (inuse()) error(54);
      if (mode & OUT && !(mode & RND) && e[11] & 1) error(68);
      c = W(e + 26); z = *(unsigned long *)(e + 28);
    }
    if (mode & INP && !(mode & OUT)) { if (!e) error(53); }
    else if (!e || (!add && !(mode & RND))) {          /* a new entry, or the old one without its contents */
      if (!e) {
        dirstart(); e = dirnext(1);
        if (!e) error(67);
        __builtin_memset(e, 0, 32);
        for (k = 0; k < 11; k++) e[k] = name[k];
      } else if (c) { freechain(c); c = 0; }
      z = 0;
      __builtin_memset(e + 22, 0, 10);
      stamp(e + 22);
      sector(ds, 1);
      flushfat();
    }
    s = ds; k = di - 1;
    sel(n); clean();
    f.first = c; f.size = z; f.dsec = s; f.dent = k; f.drv = mdrive;
    opend |= bit(n);
  } else { sel(n); clean(); }
  f.mode = mode; f.dev = dev; f.len = 256;
  opened |= bit(n);
  if (add && f.size) {                                 /* the mark of the end goes away */
    f.pos = f.size - 1; look();
    if (!fend) f.pos++;
  }
}
static void close(u8 n) {
  u16 c, s; unsigned long z; u8 k, m; u8 *e;
  if (!(opened & bit(n))) return;
  sel(n);
  m = f.mode; f.mode = 0;
  opened &= ~bit(n);
  if (f.dev == CAS) {
    if (m & RAW) bios(m & OUT ? 0xF0 : 0xE7);
    else if (m & OUT) { putb(0x1A); while ((u8)f.pos) putb(0x1A); } else bios(0xE7);
  }
  if (f.dev == DSK && m & OUT) {
    ownfat();
    opend &= ~bit(n);                                  /* an error below: the file counts as closed */
    if (!(m & (RND | RAW)) && ((u16)f.pos & (((u16)cls << 9) - 1) || free())) putb(0x1A); /* a full disk: without the mark of the end */
    flushbuf();
    c = f.first; z = f.size; s = f.dsec; k = f.dent; m = f.changed;
    f.bsec = NONE;
    if (m) {
      dsk(s);
      e = secbuf + ((u16)k << 5);
      W(e + 26) = c; *(unsigned long *)(e + 28) = z; stamp(e + 22);
      sector(s, 1);
    }
    flushfat();
  } else f.bsec = NONE;
  opend &= ~bit(n);
}
void closeall_(void) { u8 i; for (i = 0; opened && i < SYS; i++) close(i); opened = opend = 0; }
void close0_(void) { close(0); }

/* the disk functions for machine code (dos.c) use the buffer and may change the FAT while files of BASIC are open */
void dossync_(u8 after) {
  u8 i;
  if (W(0xF37E) != 0xFEBC) return;                     /* a loader runs, not BASIC */
  if (!after) { sel(SYS); flushfat(); f.bsec = NONE; return; }
  for (i = 0; i < 2; i++) { if (isopen(0)) readfat(); other(); }
}

static u8 number(void) { u8 n; have('#'); n = evb(); if (n > maxf) error(52); return n; }
void s_open_(void) {
  u8 n, mode, add; u16 len;
  getname();
  mode = INP | OUT | RND; add = 0;
  if (have(0x82)) {                                    /* FOR INPUT, OUT PUT, A P P END */
    n = ch(); tp++; mode = OUT;
    if (n == 0x85) mode = INP;
    else if (n == 0x9C) need(0xB3);
    else if (n == 'A') { need('P'); need('P'); need(0x81); add = 1; }
    else syn();
  }
  { u8 keep[11], l, d, r; u8 i;          /* the number may be an expression with a file in it */
    for (i = 0; i < 11; i++) keep[i] = name[i];
    l = len83; d = dev; r = drive;
    need('A'); need('S'); n = number(); if (!n) error(52);
    len = 256;
    if (have(0xFF)) { need(0x92); need(0xEF); len = evu(); if (!len || len > 256) fc(); }
    for (i = 0; i < 11; i++) { name[i] = keep[i]; if (d == DSK && name[i] == '?') error(56); }
    len83 = l; dev = d; drive = r;
  }
  if (dev == DSK && !len83) error(56);
  if (dev != DSK && (add || (dev == CAS && mode & RND))) error(56);
  if (dev >= GRP) { if (mode == INP) error(56); mode = OUT; }
  open(n, mode, add);
  f.len = len;
}
void s_close_(void) {
  if (!ch() || *tp == ':' || *tp == 0xA1) { closeall_(); return; }
  do { u8 n; n = number(); close(n); } while (have(','));
}
/* MAXFILES = n: everything as after CLEAR (stmt.c) */
void s_maxfiles_(void) {
  u8 n;
  need(0xB7); need(0xEF); n = evb();
  if (n > 15) fc();
  if (disk && (u16)himem - ((u16)n << 8) - strsize < (u16)vartab + CSTACK + 60) error(7);
  closeall_();
  maxf = n;
}

/* ---- reading and writing by the statements ---- */
static void choose(u8 n) { if (n > maxf) error(52); if (!(opened & bit(n))) error(59); sel(n); }
/* n + 128: INPUT$ */
void finsel_(u8 n) { choose(n & 127); if (f.mode & RND) error(61); if (!(f.mode & INP)) error(n & 128 ? 55 : 52); look(); }
/* the byte that was looked at; then the next one is looked at */
u8 fgetc__(void) {
  u8 c;
  c = fpeek; f.pos++;
  if (f.dev == CAS && !(u8)f.pos) f.bsec = NONE;
  look();
  return c;
}
u8 fchan_(u8 n) {
  choose(n);
  if (f.mode & RND) error(61);
  if (!(f.mode & OUT)) error(52);
  pfile = n; pcol = f.col;
  return f.dev == GRP ? 1 : f.dev == LPT ? 2 : f.dev == CRT ? 0 : 3;
}
void fput_(u8 c) {
  sel(pfile);
  putb(c);
  if (c == 13) f.col = 0; else if (c >= 32) f.col++;
  pcol = f.col;
}
static const u8 K64K[] = { 0x45, 0x65, 0x53, 0x60, 0, 0, 0, 0 };
static void setl(unsigned long v) {
  if (v < 32768UL) { seti(v); return; }
  a.t = DBL; utod(v >> 16); argset(K64K); dmul();
  { u8 h[8]; dacget(h); utod(v); argset(h); dadd(); }
}
/* EOF, LOC, LOF: the number of the file is in a. DSKF: the number of the drive */
void fnum_(u8 op) {
  u8 n; u16 c, k;
  toint(); n = a.u.i;
  if (a.u.i & 0xFF00) fc();
  if (op == 0xA7) error(n > maxf ? 52 : 51);           /* FPOS: only devices of cartridges know it */
  if (op == 0xA6) {
    if (n > DRIVES) error(62);
    drive = n ? n - 1 : 0; mount();
    for (k = 0, c = 2; c < nclus; c++) if (!fatget(c)) k++;
    seti(k);
    return;
  }
  choose(n);
  if (op == 0xAB) { if (f.mode & RND || !(f.mode & INP)) error(61); look(); seti(fend ? -1 : 0); }
  else if (op == 0xAC) {                               /* a file with records: the last one; writing: the blocks of 256 bytes that are full; reading: the end of this block */
    unsigned long v = f.mode & RND ? f.rec : f.pos & ~255UL;
    if (!(f.mode & OUT)) { if (!f.pos || (u8)f.pos) v += 256; if (v > f.size) v = f.size; }
    setl(v);
  }
  else setl(f.mode & (INP | RND) || !f.changed ? f.size : f.size & ~255UL);   /* writing: what has left the buffer of 256 bytes */
}

/* ---- files with records ---- */
static void random(u8 n) { choose(n); if (!(f.mode & RND)) error(61); }
void s_field_(void) {
  u8 n, w; u16 o; u8 *p;
  n = number(); random(n);
  o = 0;
  while (have(',')) {
    w = evb(); need('A'); need('S'); p = var(1);
    if (vt != STR) error(13);
    sel(n);
    if (o + w > f.len) error(50);
    *p = w; *(u8 **)(p + 1) = RECBUF(n) + o;
    o += w;
  }
}
static u8 rn;
/* #n [, record]: the position */
static void record(void) {
  u16 r;
  rn = number(); random(rn);
  r = f.rec + 1;
  if (have(',')) { r = evu(); if (!r) fc(); sel(rn); }
  f.rec = r; f.pos = (unsigned long)(r - 1) * f.len;
}
void s_get_(void) {
  u16 n;
  record();
  if (f.pos >= f.size) error(55);
  n = f.len; if (f.size - f.pos < n) n = f.size - f.pos;
  __builtin_memset(RECBUF(rn), 0, f.len);
  rdn(RECBUF(rn), n);
}
void s_putrec_(void) { record(); wrn(RECBUF(rn), f.len); }
/* LSET, RSET v$ = x$: the length of v$ stays, also its place when it belongs to a FIELD */
void s_lset_(u8 right) {
  u8 *p, *q; u8 n, k, i;
  p = var(1); if (vt != STR) error(13);
  need(0xEF); evs();
  n = *p;
  if (*(u8 **)(p + 1) < strtop) { push(); newstr(n); store(p, STR); sst_n--; a.u.s.n = sst[sst_n].n; a.u.s.p = sst[sst_n].p; }
  q = *(u8 **)(p + 1);
  k = a.u.s.n < n ? a.u.s.n : n;
  if (right) for (i = n - k; i; i--) *q++ = ' ';
  for (i = 0; i < k; i++) *q++ = a.u.s.p[i];
  if (!right) for (i = n - k; i; i--) *q++ = ' ';
}

/* ---- programs and memory ---- */
#define PROG ((u8 *)W(0xF676))
static u16 plen(void) { return (u16)vartab - W(0xF676); }
/* SAVE "name" [,A]. On a cassette always as text */
void s_save_(void) {
  u8 txt; u8 *p;
  onename();
  txt = dev != DSK;
  if (have(',')) { need('A'); txt = 1; }
  close(0);
  open(0, txt ? OUT : OUT | RAW, 0);
  if (txt) {
    chan = fchan_(0);
    for (p = PROG; W(p); p = (u8 *)W(p)) { listline(p); nl(); }
    chan = 0;
  } else { putb(0xFF); wrn(PROG, plen()); }
  close(0);
  if (txt) error(0);                                   /* like LIST it ends the program */
}
void s_csave_(void) {
  u8 i;
  getname(); dev = CAS;
  if (have(',')) baud();
  for (i = 0; i < 7; i++) zero[i] = 0;
  close(0);
  tapehead(0xD3);
  ra = 0; bios(0xEA); if (raf & 1) error(19);
  if (tapewr(PROG, plen()) || tapewr(zero, 7)) error(19);
  bios(0xF0);
}
/* BSAVE "name", from, to [, start] [,S] */
void s_bsave_(void) {
  u16 h[3], i; u8 vram, c;
  onename();
  need(','); h[0] = h[2] = evu(); need(','); h[1] = evu(); vram = 0;
  while (have(',')) if (ch() == 'S') { tp++; vram = 1; } else h[2] = evu();
  if (h[1] < h[0]) fc();
  if (dev > DSK) error(61);
  close(0);
  if (dev == CAS) {
    tapehead(0xD0); ra = 0; bios(0xEA); if (raf & 1) error(19);
    sel(0); clean(); f.dev = CAS;
  } else { open(0, OUT | RAW, 0); putb(0xFE); }
  wrn((u8 *)h, 6);
  if (vram) for (i = h[0]; ; i++) { c = vget(i); wrn(&c, 1); if (i == h[1]) break; }
  else wrn((u8 *)h[0], h[1] - h[0] + 1);
  if (dev == CAS) bios(0xF0); else close(0);
}
static void loadbin(u8 run) {
  u16 h[3]; u16 off; u8 vram;
  if (dev == CAS) { bios(0xE1); sel(0); clean(); f.dev = CAS; }
  if (!rdn((u8 *)h, 6)) error(19);
  off = 0; vram = 0;
  while (have(',')) {
    if (ch() == 'R') { tp++; run = 1; }
    else if (ch() == 'S') { tp++; vram = 1; }
    else off = evu();
  }
  sel(0);
  if (vram) {
    u16 n = h[1] - h[0] + 1, k, ad = h[0] + off; u8 b;
    for (; n; ad += k, n -= k) {
      if (dev == CAS) { if (!rdn(&b, 1)) break; vput(ad, b); k = 1; continue; }
      k = 0x4000 - (ad & 0x3FFF);
      if (!(k = chunk(k > n ? n : k))) break;
      vcopy(ad, cp, k);
    }
  } else if (!rdn((u8 *)(h[0] + off), h[1] - h[0] + 1)) error(19);
  if (dev == CAS) bios(0xE7); else close(0);
  W(0xFCBF) = h[2] + off;
  if (run) ucall(h[2] + off);
}
void s_bload_(void) {
  u8 id;
  onename();
  close(0);
  if (dev == DSK) { open(0, INP | RAW, 0); if (!rdn(&id, 1) || id != 0xFE) error(61); }
  else while (tapefind() != 0xD0) if (len83) error(61);
  loadbin(0);
}
/* the program whose name is the next expression; without one: the first of the tape, AUTOEXEC.BAS of the disk.
   0 = that was machine code, 1 = the program is there, 2 = it is a text: file 0 is open */
u8 loadprog_(void) {
  u8 m;
  u8 *p; u16 w[2], n, base; u8 i;
  static const u8 autoexec[] = "AUTOEXECBAS";
  if (ch() && ch() != ':') { getname(); if (dev == DSK && !len83) error(56); }
  else { dev = disk ? DSK : CAS; drive = 0; len83 = 0; for (i = 0; i < 11; i++) name[i] = autoexec[i]; }
  loadr = 0; m = onlytext; onlytext = 0;
  p = tp;
  if (have(',')) { if (ch() == 'R') { tp++; loadr = 1; } else tp = p; }
  if (dev > DSK) error(61);
  if (loadr) close(0); else closeall_();
  if (dev == DSK) {
    open(0, INP | RAW, 0);
    if (!rdn(&i, 1)) error(55);
    if (m && (i == 0xFE || i == 0xFF)) error(61);
    if (i == 0xFE) { loadbin(1); return 0; }
    if (i != 0xFF) { f.pos = 0; return 2; }
    n = f.size - 1; p = PROG; W(p) = 0; vartab = arytab = strend = p + 2;
    if (f.size > 0x7000 || (u16)strbot - (u16)p < n + 62) error(7);
    rdn(p, n); close(0); strend = p + n;                /* fetch() in stmt.c looks for the lines */
    return 1;
  } else {
    do i = tapefind(); while (m && i != 0xEA);
    if (i == 0xD0) { loadbin(1); return 0; }
    sel(0); clean(); f.dev = CAS;
    if (i == 0xEA) { if (!secbuf) error(7); f.mode = INP; opened |= 1; return 2; }
    bios(0xE1);
  }
  p = PROG; base = 0; W(p) = 0;
  for (;;) {
    if (!rdn((u8 *)w, 2)) w[0] = 0;
    if (!w[0]) break;
    if (!base) base = w[0] > 0x8001 && w[0] < 0x8120 ? 0x8001 : w[0] & 0xFF00 | 1;
    n = w[0] - base; base = w[0];
    if (n < 5 || n > 300) error(19);
    if (p + n > strbot - 80) error(7);
    if (!rdn(p + 2, n - 2)) error(19);
    W(p) = (u16)(p + n);
    p += n; W(p) = 0; vartab = arytab = strend = p + 2;
  }
  bios(0xE7);
  return 1;
}

/* ---- the disk as a whole ---- */
void s_files_(void) {
  u8 *e; u8 k, any;
  if (!disk) fc();
  if (ch() && *tp != ':' && *tp != 0xA1) { getname(); if (dev != DSK) error(62); if (!a.u.s.n) error(56); }
  else { drive = 0; len83 = 0; }
  if (!len83) for (k = 0; k < 11; k++) name[k] = '?';
  any = 0;
  dirstart();
  while ((e = dirnext(0))) if (fits(e)) {
    if (!chan && (any ? CSRX + 12 > LINLEN : tty)) nl();
    for (k = 0; k < 11; k++) { if (k == 8) out(e[8] == ' ' ? ' ' : '.'); out(e[k]); }
    out(' '); any = 1; if (chan) nl();
  }
  if (!any) error(53);
}
void s_kill_(void) {
  u8 *e; u8 any; u16 c;
  if (!disk) fc();
  getname(); if (dev != DSK) error(62); if (!len83) error(56);
  any = 0;
  dirstart();
  while ((e = dirnext(0))) if (fits(e)) {
    if (inuse()) error(64);
    if (e[11] & 1) error(68);
    c = W(e + 26); any = 1;
    *e = 0xE5; sector(ds, 1);
    freechain(c);
  }
  if (!any) error(53);
  flushfat();
}
static void swapname(u8 *q) { u8 i, c; for (i = 0; i < 11; i++) { c = name[i]; name[i] = q[i]; q[i] = c; } }
/* the names that fit, one after the other in the free memory -> how many; to = the name for one of them: ? stands for the same letter */
static u8 names(void) {
  u8 *e, *p = strend; u8 n = 0;
  dirstart();
  while ((e = dirnext(0))) if (fits(e)) { room(p - strend + 700); __builtin_memcpy(p, e, 11); p += 11; n++; }
  if (!n) error(53);
  return n;
}
static void newname(u8 *to, const u8 *old) { u8 i; for (i = 0; i < 11; i++) name[i] = to[i] == '?' ? old[i] : to[i]; }
/* NAME "old" AS "new" */
void s_name_(void) {
  u8 to[11], d, i, n; u8 *e, *p;
  if (!disk) fc();
  getname(); if (dev != DSK) error(62); if (!len83) error(56);
  for (i = 0; i < 11; i++) to[i] = name[i];
  d = drive;
  need('A'); need('S'); getname();
  if (dev != DSK) error(62);
  if (drive != d) error(71);
  if (!len83) error(56);
  swapname(to);
  for (n = names(), p = strend; n; n--, p += 11) {
    for (i = 0; i < 11; i++) name[i] = p[i];
    dirfind(); if (inuse()) error(64);
    newname(to, p); if (dirfind()) error(65);
    swapname(p); e = dirfind();
    for (i = 0; i < 11; i++) e[i] = p[i];
    sector(ds, 1);
  }
}
/* a picture into a file: its width and height, then the points as in an array */
static void picopen(u8 mode) { if (maxf == 15) error(67); if (dev != DSK) error(disk ? 62 : 56); close(0); open(0, mode | RAW, 0); }
void picsave_(void) {
  u16 n, h;
  onename(); picopen(OUT);
  wrn((u8 *)PIC, 4);
  for (h = PIC->h; h; h--) { n = picrow(1); wrn(PICBUF, n); PICBUF[0] = PICBUF[n]; }
  if (PIC->n) wrn(PICBUF, 1);
  close(0);
}
void picarr_(void) { onename(); picopen(OUT); wrn(pica, picn); close(0); }
static void picload(u8 dir) {
  u16 n, h; u8 k, bi;
  room(600); bi = pictarget(dir);
  picopen(INP);
  if (!rdn((u8 *)PIC, 4)) error(55);
  if ((u16)(PIC->w - 1) > 511) fc();
  for (h = PIC->h; h; h--) {
    k = PIC->n ? 1 : 0;
    n = ((PIC->w * bi + PIC->n + 7) >> 3) - k;
    if (n && !rdn(PICBUF + k, n)) error(55);
    n = picrow(0); PICBUF[0] = PICBUF[n];
  }
  close(0);
}
void s_copy_(void) {
  u8 to[11], d, i, l, t, k; u16 n, date[2]; u8 *e, *p, *buf;
  if (maxf == 15) error(67);
  getname(); d = dev; l = len83;
  i = 0; if (have(',')) i = evb() | 0x80;
  if (ch() == 0xD9) { p = tp + 1; while (*p == ' ') p++; if (*p == '(') { tp = p; picload(i & 0x7F); return; }
    p = tp++; if (!i && arrname()) { arrayof(); picopen(INP); if (picn > f.size) picn = f.size; rdn(pica, picn); close(0); return; }
    tp = p;
  }
  if (i) syn();
  if (!disk) fc();
  if (d == DSK && !l) error(56);
  for (i = 0; i < 11; i++) to[i] = name[i];
  t = drive;
  need(0xD9); getname();
  if (d != DSK || dev != DSK) error(62);
  if (!len83) for (i = 0; i < 11; i++) name[i] = to[i];   /* "B:" */
  for (i = 0; i < 11 && name[i] != '?'; i++);
  if (i == 11 && dirfind() && inuse()) error(64);
  swapname(to); d = drive; drive = t;
  k = names(); buf = strend + 11 * k;
  for (p = strend; k; k--, p += 11) {
    for (i = 0; i < 11; i++) name[i] = p[i];
    drive = t; e = dirfind(); if (inuse()) error(64);
    date[0] = W(e + 22); date[1] = W(e + 24);
    close(0); close(15);
    open(0, INP | RAW, 0);
    newname(to, p); drive = d;
    for (i = 0; i < 11 && name[i] == p[i]; i++);
    if (i == 11 && t == drive) fc();
    if (dirfind() && inuse()) error(64);
    open(15, OUT | RAW, 0);
    for (;;) {                                         /* 512 bytes at a time through the free memory */
      sel(0);
      if (f.pos >= f.size) break;
      n = f.size - f.pos < 512 ? f.size - f.pos : 512;
      rdn(buf, n);
      sel(15); wrn(buf, n);
    }
    close(15); close(0);
    e = dirfind(); W(e + 22) = date[0]; W(e + 24) = date[1]; sector(ds, 1);   /* a copy is as old as the file */
  }
}
/* ---- sectors: DSKI$(drive, sector), DSKO$ drive, sector. The data are at the address in F351h; drive 1 = A:, 0 = the usual one */
void dski_(u8 write) {
  u8 n; u16 s; u8 *p;
  if (!write) need('(');
  n = evb(); need(','); s = evu();
  if (!write) need(')');
  if (!disk) fc();
  if (n > DRIVES) error(62);
  if (n) n--;
  sel(SYS);
  p = *(u8 **)0xF351;
  if (write && p != secbuf) __builtin_memcpy(secbuf, p, 512);
  rawsec_(write ? n | 128 : n, s);
  if (!write) { if (p != secbuf) __builtin_memcpy(p, secbuf, 512); a.t = STR; a.u.s.n = 0; }
}
