#include "basic.h"
#include "dos.h"
/* The disk functions of MSX-DOS 1 for machine code (F37Dh), written from their published description and from what they answer on an original, and the
 * decision whether a disk starts with its first sector. It works on sectors only and knows nothing of the files of BASIC (file.c). In the last bank */
#pragma codeseg CODE6
#pragma constseg CODE6
u16 dta; static u16 sfcb, sidx;              /* the address for data; the search: its FCB, the next entry */
u8 dphy(u16 s, u8 *to);
void dossync(u8 after); /* file.c */
void bootgo(u8 dos);

/* bytes from or to the memory of the caller: under a loader it may lie in pages 0 and 1, too (boot.s) */
void uc(void *to, const void *from, u16 n) {
  if (!n) return;
  if (d.boot) { on = n; ((void (*)(void *, const void *))0xEF43)(to, from); } else __builtin_memcpy(to, from, n);
}
static void rd(u16 s) {
  if (d.have == s) return;
  rbc = d.drv; d.have = s;
  if (dphy(s, secbuf)) { d.bad = 1; d.have = NONE; }
}
static void wr(u16 s) { rbc = 0x100 | d.drv; d.have = s; if (dphy(s, secbuf)) { d.bad = 1; d.have = NONE; } }
/* sectors / 8, sectors of a FAT, of a cluster, of the folder: disks without these numbers in their first sector */
static const u8 media[] = { 90, 2, 2, 7, 180, 3, 2, 7, 80, 1, 2, 7, 160, 2, 2, 7, 45, 2, 1, 4, 90, 2, 2, 7, 40, 1, 1, 4, 80, 1, 2, 7 };
void mount(void) {
  u16 n; u8 f0; const u8 *m;
  rd(0);
  d.cl = secbuf[13]; d.nf = secbuf[16]; d.fs = secbuf[22]; f0 = secbuf[14]; d.dn = W(secbuf + 17) >> 4; n = W(secbuf + 19);
  if (W(secbuf + 11) != 512 || f0 != 1 || !d.cl || (d.cl & (d.cl - 1)) || !d.nf || d.nf > 2 || !d.fs || d.fs > 12 || !d.dn || n < 64) {
    rd(1);
    if (secbuf[0] < 0xF8 || secbuf[1] != 0xFF) d.bad = 1;
    m = media + ((secbuf[0] & 7) << 2);
    n = (u16)m[0] << 3; d.fs = m[1]; d.cl = m[2]; d.dn = m[3]; d.nf = 2;
  }
  d.dir = 1 + d.nf * d.fs; d.dat = d.dir + d.dn;
  d.ncl = (n - d.dat) / d.cl + 2;
  n = ((u16)d.fs << 10) / 3;
  if (d.ncl > n) d.ncl = n;
}
static u8 fb(u16 o) { rd(1 + (o >> 9)); return secbuf[o & 511]; }
static void fp(u16 o, u8 v) { u16 s = 1 + (o >> 9); rd(s); if (d.bad) return; secbuf[o & 511] = v; if (d.nf > 1) wr(s + d.fs); wr(s); }
static u16 fat(u16 c) { u16 o = c + (c >> 1), v = fb(o); v |= (u16)fb(o + 1) << 8; return c & 1 ? v >> 4 : v & 0xFFF; }
static void fset(u16 c, u16 v) {
  u16 o = c + (c >> 1);
  if (c & 1) { fp(o, (fb(o) & 15) | (v << 4)); fp(o + 1, v >> 4); } else { fp(o, v); fp(o + 1, (fb(o + 1) & 0xF0) | (v >> 8)); }
}
static u8 good(u16 c) { return c >= 2 && c < d.ncl; }
/* a new cluster behind the cluster c -> 0 = the disk is full */
static u16 grow(u16 c) {
  u16 n;
  for (n = 2; n < d.ncl && !d.bad; n++) if (!fat(n)) { fset(n, 0xFFF); if (c) fset(c, n); return n; }
  return 0;
}
static void drop(u16 c) { u16 k, n; for (k = d.ncl; good(c) && k && !d.bad; k--) { n = fat(c); fset(c, 0); c = n; } }
/* the cluster number k of the file. The FCB: 26 the first, 28 the one that was used last, 30 its number */
static u16 seek(u16 k, u8 add) {
  u16 c = FW(28), i = FW(30), n;
  if (!good(c) || i > k) { c = FW(26); i = 0; }
  if (!good(c)) { if (!add || !(c = grow(0))) return 0; FW(26) = c; }
  for (; i < k; i++) {
    n = fat(c);
    if (!good(n)) { if (!add || !(n = grow(c))) return 0; }
    c = n;
  }
  FW(28) = c; FW(30) = k;
  return c;
}
/* n bytes of the file at pos, from or to the memory at mem -> how many were done */
u16 xfer(unsigned long pos, u8 *mem, u16 n, u8 write) {
  u16 done, k, o, s, c;
  if (!write) { if (pos >= SIZE) return 0; if (n > SIZE - pos) n = SIZE - pos; }
  for (done = 0; done < n; done += k, mem += k, pos += k) {
    s = pos >> 9; o = (u16)pos & 511; k = 512 - o;
    if (k > n - done) k = n - done;
    c = seek(s / d.cl, write);
    if (!c || d.bad) break;
    s = d.dat + (c - 2) * d.cl + s % d.cl;
    if (write) {
      if (k != 512) rd(s);
      uc(secbuf + o, mem, k); wr(s);
      if (pos + k > SIZE) SIZE = pos + k;
      d.fcb[24] &= 0xBF;
    } else { rd(s); if (d.bad) break; uc(mem, secbuf + o, k); }
  }
  return done;
}
/* ---- the folder ---- */
static u8 *entry(u16 i) { rd(d.dir + (i >> 4)); return secbuf + ((i & 15) << 5); }
/* the first entry from i on with the name of the FCB */
u16 find(u16 i) {
  u8 k, *e;
  for (; i < (u16)d.dn << 4 && !d.bad; i++) {
    e = entry(i);
    if (!*e) break;
    if (*e == 0xE5 || e[11] & 0x18) continue;
    for (k = 0; k < 11 && (d.fcb[k + 1] == '?' || d.fcb[k + 1] == e[k]); k++);
    if (k == 11) return i;
  }
  return NONE;
}
static void upper(u8 *p) { u8 k; for (k = 0; k < 11; k++, p++) if (*p >= 'a' && *p <= 'z') *p -= 32; }
void opened_(u16 i) {
  u8 *e = entry(i); unsigned long n;
  d.fcb[12] = d.fcb[14] = 0;
  __builtin_memcpy(d.fcb + 16, e + 28, 4);
  FW(20) = W(e + 24); FW(22) = W(e + 22);
  d.fcb[24] = 0x40; d.fcb[25] = i; FW(26) = FW(28) = W(e + 26); FW(30) = 0;
  n = (SIZE + 127) >> 7; d.fcb[15] = n > 128 ? 128 : n;
}
static u8 closed(void) {
  u8 *e; u16 i;
  if (d.fcb[24] & 0x40) return 0;
  if ((i = find(0)) == NONE) return 0xFF;
  e = entry(i);
  __builtin_memcpy(e + 28, d.fcb + 16, 4); W(e + 26) = FW(26); stamp(e + 22);
  wr(d.dir + (i >> 4));
  return 0;
}
static u8 create(void) {
  u8 k, *e; u16 i;
  for (k = 1; k < 12; k++) if (d.fcb[k] == '?') return 0xFF;
  if ((i = find(0)) != NONE) { u16 c; e = entry(i); if (e[11] & 1) return 0xFF; c = W(e + 26); drop(c); }
  else {
    for (i = 0; ; i++) { if (i == (u16)d.dn << 4 || d.bad) return 0xFF; e = entry(i); if (!*e || *e == 0xE5) break; }
  }
  e = entry(i);
  __builtin_memset(e, 0, 32); __builtin_memcpy(e, d.fcb + 1, 11); stamp(e + 22);
  wr(d.dir + (i >> 4));
  opened_(i);
  return 0;
}
static u8 rename(void) {
  u16 i, n; u8 k, *e, old[11], nw[11]; u8 r = 0xFF;
  __builtin_memcpy(old, d.fcb + 1, 11);
  upper(d.fcb + 17);
  for (i = 0; (i = find(i)) != NONE; i++) {
    e = entry(i);
    for (k = 0; k < 11; k++) nw[k] = d.fcb[17 + k] == '?' ? e[k] : d.fcb[17 + k];
    __builtin_memcpy(d.fcb + 1, nw, 11); n = find(0); __builtin_memcpy(d.fcb + 1, old, 11);
    if (n != NONE) return 0xFF;
    __builtin_memcpy(entry(i), nw, 11); wr(d.dir + (i >> 4)); r = 0;
  }
  return r;
}
/* the file ends at pos */
static void resize(unsigned long pos) {
  u16 c, n, k = (pos + 511) >> 9;
  k = (k + d.cl - 1) / d.cl;
  FW(28) = 0;
  if (!k) { drop(FW(26)); FW(26) = 0; }
  else if ((c = seek(k - 1, 1))) { n = fat(c); if (good(n)) { fset(c, 0xFFF); drop(n); } }
  else return;
  SIZE = pos; d.fcb[24] &= 0xBF;
}

static u8 key(void) { u8 c; bios(0x9F); c = raf >> 8; return c; }
static void put(u8 c) { ra = c; bios(0xA2); }
/* what needs no FCB */
static void plain(u8 fn) {
  u8 r = 0, c, n; u16 k;
  switch (fn) {
  case 1: r = key(); put(r); break;
  case 2: r = rde; put(r); break;
  case 3: r = 0x1A; break;
  case 5: r = ra = rde; bios(0xA5); r = 0; break;
  case 6: if ((u8)rde != 0xFF) { put(rde); break; } bios(0x9C); if (!(raf & 0x40)) r = key(); break;
  case 7: case 8: r = key(); break;
  case 9: for (k = rde; ; k++) { uc(&c, (u8 *)k, 1); if (c == '$') break; put(c); } break;
  case 0x0A:
    uc(&r, (u8 *)rde, 1);
    for (n = 0; (c = key()) != 13;) {
      if (c == 8 || c == 29 || c == 127) { if (n) { n--; put(8); put(' '); put(8); } continue; }
      if (c < 32 || n + 1 >= r) { put(7); continue; }
      uc((u8 *)rde + 2 + n, &c, 1); n++; put(c);
    }
    uc((u8 *)rde + 2 + n, &c, 1); uc((u8 *)rde + 1, &n, 1); put(13); r = 0; break;
  case 0x0B: bios(0x9C); r = raf & 0x40 ? 0 : 0xFF; break;
  case 0x0C: rhl = 0x22; ra = 0x22; return;
  case 0x0E: r = 2; break;
  case 0x18: r = 3; break;
  case 0x1A: dta = rde; break;
  case 0x2A: case 0x2C: {
    u16 t[2];
    stamp((u8 *)t); ra = 0; n = fn;
    if (n == 0x2A) { rhl = 1980 + (t[1] >> 9); rde = (t[1] & 0x1E0) << 3 | (t[1] & 31); }
    else { rhl = (t[0] >> 3 & 0x1F00) | (t[0] >> 5 & 63); rde = (t[0] & 31) << 9; }
    return; }
  }
  ra = r; rhl = r;
}
/* sectors: DE the first, H how many, L the drive */
static void sectors(u8 write) {
  u8 n; u16 s = rde; u8 *m = (u8 *)dta;
  d.drv = rhl;
  for (n = rhl >> 8; n && !d.bad; n--, s++, m += 512) {
    if (write) { uc(secbuf, m, 512); wr(s); } else { rd(s); if (!d.bad) uc(m, secbuf, 512); }
  }
}
/* records: 14h, 15h, 21h, 22h, 28h one of 128 bytes, 26h, 27h HL of them */
static void records(u8 fn) {
  u16 n, z, done, all; unsigned long rec, pos; u8 write = fn == 0x15 || fn == 0x22 || fn == 0x26 || fn == 0x28, r;
  n = 1; z = 128;
  if (fn < 0x20) rec = ((u16)d.fcb[12] << 7) + d.fcb[32];
  else {
    rec = *(unsigned long *)(d.fcb + 33);
    if (fn == 0x26 || fn == 0x27) { n = rhl; z = FW(14); if (z >= 64) rec &= 0xFFFFFF; }
    else { rec &= 0xFFFFFF; d.fcb[12] = rec >> 7; d.fcb[32] = (u8)rec & 127; }
  }
  if (!z) { ra = 1; rhl = 0; return; }
  pos = rec * z;
  if (fn == 0x26 && !n) { resize(pos); ra = d.bad; return; }
  if ((unsigned long)n * z > 0xFFFF) n = 0xFFFF / z;                  /* the data would run over the end of the memory */
  all = n * z;
  if (fn == 0x28 && pos > SIZE) { __builtin_memset(d.fcb + 28, 0, 4); }
  done = xfer(pos, (u8 *)dta, all, write);
  r = done < all;
  n = done / z;
  if (done % z) {
    if (!write) {
      u8 no = 0; u16 k;
      n++;
      for (k = done; k < n * z; k++) uc((u8 *)dta + k, &no, 1);
      if (z == 128 && all == 128) r = 0;
    }
  }
  if (fn == 0x26 || fn == 0x27) {
    rec += n; __builtin_memcpy(d.fcb + 33, &rec, z < 64 ? 4 : 3);
    ra = r; rhl = n; return;
  }
  if (fn < 0x20 && n && !(d.fcb[32] = (d.fcb[32] + 1) & 127)) d.fcb[12]++;
  ra = r; rhl = r;
}
void dos_(void) {
  u8 fn = rbc, r; u8 *b = (u8 *)rde; u16 i; u8 keep = 33;
  if (fn == 0xF0) { shell_(); return; }                /* boot.s asks for the next program */
  d.boot = W(0xF37E) != 0xFEBC; d.bad = 0; d.have = NONE; d.drv = 0;
  if (fn < 0x0F || fn > 0x30 || (fn > 0x17 && fn < 0x1B) || (fn > 0x28 && fn < 0x2F) || (fn > 0x1B && fn < 0x21) || fn == 0x25) { plain(fn); return; }
  dossync(0);
  r = 0;
  if (fn >= 0x2F) { sectors(fn == 0x30); ra = d.bad; rhl = ra; goto end; }
  if (fn == 0x1B) {
    if ((u8)rde > 2) { ra = 0xFF; return; }
    if ((u8)rde) d.drv = (u8)rde - 1;
    mount();
    for (rhl = 0, i = 2; i < d.ncl && !d.bad; i++) if (!fat(i)) rhl++;
    rbc = 512; rde = d.ncl - 2; ra = d.bad ? 0xFF : d.cl; return;
  }
  if (fn == 0x12) b = (u8 *)sfcb;
  uc(d.fcb, b, 37);
  if (d.fcb[0]) d.drv = d.fcb[0] - 1;
  upper(d.fcb + 1);
  mount();
  switch (fn) {
  case 0x0F: if ((i = find(0)) == NONE) r = 0xFF; else opened_(i); break;
  case 0x10: r = closed(); break;
  case 0x11: sfcb = (u16)b; sidx = 0;
  case 0x12:
    if ((i = find(sidx)) == NONE) { r = 0xFF; sidx = (u16)d.dn << 4; }
    else { sidx = i + 1; r = d.drv + 1; uc((u8 *)dta, &r, 1); uc((u8 *)dta + 1, entry(i), 32); r = 0; }
    keep = 0; break;
  case 0x13:
    for (r = 0xFF, i = 0; (i = find(i)) != NONE; i++) { u8 *e = entry(i); u16 c = W(e + 26); *e = 0xE5; wr(d.dir + (i >> 4)); drop(c); r = 0; }
    keep = 0; break;
  case 0x16: r = create(); break;
  case 0x17: r = rename(); keep = 0; break;
  case 0x23:
    if ((i = find(0)) == NONE) r = 0xFF;
    else { unsigned long n; __builtin_memcpy(&n, entry(i) + 28, 4); n = (n + 127) >> 7; __builtin_memcpy(d.fcb + 33, &n, 3); keep = 36; }
    break;
  case 0x24: i = ((u16)d.fcb[12] << 7) + d.fcb[32]; FW(33) = i; d.fcb[35] = 0; keep = 36; break;
  default: records(fn); if (fn > 0x20) keep = fn == 0x26 || fn == 0x27 ? (FW(14) < 64 ? 37 : 36) : 33; goto back;
  }
  if (d.bad) r = 0xFF;
  ra = r; rhl = r;
back:
  if (keep) uc(b + 12, d.fcb + 12, keep - 12);
end:
  if (fn == 0x30 || fn == 0x13 || fn == 0x15 || fn == 0x16 || fn == 0x17 || fn == 0x22 || fn == 0x26 || fn == 0x28 || fn == 0x10) dossync(1);
}

/* does the disk start with its first sector? The one that every formatted disk has only looks for MSXDOS.SYS: such a disk goes straight to BASIC,
   or to the programs of its AUTOEXEC.BAT (shell.c) */
static u8 loader(void) {
  static const u8 word[] = "MSXDOS"; u8 i; u16 k;
  if (secbuf[0] != 0xEB && secbuf[0] != 0xE9) return 0;
  i = secbuf[30];
  if (!i || i == 0xC9 || i == 0xFF || i == 0xE5 || i == 0xF6) return 0;
  for (k = 30; k < 506; k++) { for (i = 0; i < 6 && secbuf[k + i] == word[i]; i++); if (i == 6) return 0; }
  return 1;
}
void boot_(void) {
  if (W(0xF31E) == 0x5AA5) { W(0xF31E) = 0; return; }                  /* it has been here and gave up (boot.s) */
  rbc = 0;
  if (dphy(0, secbuf)) return;
  if (loader()) bootgo(0);
  if (dosdisk()) bootgo(1);
}
