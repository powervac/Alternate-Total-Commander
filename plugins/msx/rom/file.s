; Files on disks (FAT12, reading and writing), on cassettes and on the screen or printer; SAVE, LOAD, BSAVE, BLOAD, FIELD ...
	.module file
	.include "m.inc"
	.globl cphd, var1, _tp, _a, _vt, _zero, _chan, _strsize, _raf, _rbc, _pica, _picn, _on
	.globl _error, _syn, _fc, tmis, _var, _evs, _evu, _toint, _seti, _utod, _argset, _dmul, _dadd, _dacget, storea, _push, spop, _newstr, _room, _out, _nl, _baud
	.globl _ocopy, _phydio, _media, _bpb, _more, _tapeblk, _tapewr, _ucall, _stamp, _listline, _vget, vputa, vwrite, _picrow, _pictarget, _arrname, _arrayof
	.globl ver, eos, endq, bit16, clr16, set16, mul8, div8
CSRX	= 0xF3DD
LINLEN	= 0xF3B0
TTY	= 0xF661
PROG	= 0xF676
STRTOP	= 0xF672
STRBOT	= 0xF674
VARTAB	= 0xF6C2
ARYTAB	= 0xF6C4
HIMEM	= 0xFC4A
FHEAD	= 0xF7DD		; the end of FBUFFR
mdrive	= 0xFF8F		; the drive that all this belongs to
FAT0	= 0xFF90		; the first sector of the FAT, how many FATs, their sectors
NFATS	= 0xFF91
FATN	= 0xFF92
DIR0	= 0xFF93
DIRN	= 0xFF95
DAT0	= 0xFF96
CLS	= 0xFF98		; sectors in a cluster
NCLUS	= 0xFF99		; the last cluster + 1
HINT	= 0xFF9B		; the search for a free cluster starts here
OPEND	= 0xFF9D		; bit n: file n is open on a disk
OPENED	= 0xFF9F		; bit n: file n is open
FATDIRTY = 0xFFA1		; bit n: sector n of the FAT was changed
SECBUF	= 0xFFA3
DISK	= 0xFFA5
MAXF	= 0xFFA6
SYS	= 16			; the "file" with the directory and the FAT
OFILES	= 0x9B20		; the files that are not in use, 544 bytes each, in our own memory
OGEO1	= 0xBF50		; what is known of the disk in the second place for a FAT, while the other one is in use: from mdrive on
	.area _DATA
; the file in use. The others wait with their buffers in our own memory, together with the FAT
f:	.ds 29
MODE	= f			; 1 INPUT, 2 OUTPUT, 4 records, 8 no 1Ah at the end
DEV	= f + 1			; 0 CAS, 1 a disk, 2 GRP, 3 CRT, 4 LPT
FIRST	= f + 2			; the first cluster
SIZE	= f + 4
POS	= f + 8
CLUS	= f + 12		; the cluster with the position, which one of the file that is
CIDX	= f + 14
BSEC	= f + 16		; the sector in the buffer, FFFFh = none
DIRTY	= f + 18		; the buffer, the entry in the directory
CHG	= f + 19
DSEC	= f + 20		; the place of the entry, the drive
DENT	= f + 22
DRV	= f + 23
COL	= f + 24
LEN	= f + 25		; of records
REC	= f + 27
FSIZE	= 29
cur:	.ds 1
name:	.ds 11
len83:	.ds 1
dev:	.ds 1
drive:	.ds 1
mslot:	.ds 1
fw:	.ds 2
_fpeek:: .ds 1
_fend::	.ds 1
_loadr:: .ds 1
_onlytext:: .ds 1
_pcol::	.ds 1
_pfile:: .ds 1
ds:	.ds 2			; the directory: sector, entry, sectors that are left
di:	.ds 1
dk:	.ds 1
cp:	.ds 2
	.area _DATA2
gent:	.ds 1
g:	.ds 4
wr:	.ds 1			; at
dall:	.ds 1			; dirnext
onum:	.ds 1			; open, close: the number, the mode, add; the first cluster and the size
omode:	.ds 2
ofirst:	.ds 6
sm:	.ds 2			; one statement's own
bh:	.ds 6			; the head of a binary file
boff:	.ds 2
bb:	.ds 1
np:	.ds 2			; NAME, COPY: the names, how many, the name for them
cnt:	.ds 1
to:	.ds 11
cbuf:	.ds 2
ct:	.ds 1
cd:	.ds 1
cdate:	.ds 4
	.area _CODE2

; ---- the errors ----
	.macro ERR n		; the next one becomes the operand of ld hl
	ld a, #n
	.db 0x21
	.endm
e19:	ERR 19
e52:	ERR 52
e53:	ERR 53
e55:	ERR 55
e56:	ERR 56
e60:	ERR 60
e61:	ERR 61
e62:	ERR 62
e64:	ERR 64
e7:	ERR 7
e67:	ld a, #67
	jp _error

; ---- the file in use ----
; A = n -> HL = its place in our own memory
ofile:	ld l, a
	ld h, #0
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add a, a
	add a, h
	ld h, a
	ld de, #OFILES
	add hl, de
	ret
; BC bytes from DE to HL between our own memory and page 3
oc:	ld (_on), bc
	jp _ocopy
; Z = there is nothing in the buffer
nobuf:	ld hl, (BSEC)
	inc hl
	ld a, h
	or l
	ret
none:	ld hl, #0xFFFF
	ld (BSEC), hl
	ret
; file A goes to our own memory (C = 0) or comes back
move:	push bc
	call ofile
	pop bc
	push bc
	push hl
	ld de, #f
	ld a, c
	or a
	jr z, 1$
	ex de, hl
1$:	ld bc, #FSIZE
	call oc
	pop hl
	ld de, #32
	add hl, de
	pop bc
	push hl
	call nobuf
	pop hl
	ret z
; the buffer to our own memory at HL (C = 0) or back. On a machine without a disk it moves with CLEAR and may lie in page 2 itself: then in small pieces
	ld de, (SECBUF)
	ld a, d
	or e
	ret z
	ld a, d
	cp #0xC0
	jr c, 3$
	ld a, c
	or a
	jr z, 2$
	ex de, hl
2$:	ld bc, #512
	ld a, (DISK)
	or a
	jr nz, oc
	dec b
	jr oc
3$:	ld b, #8
4$:	push bc
	push hl
	push de
	ld a, c
	or a
	jr z, 5$
	ex de, hl
	ld hl, #0xF806
	ld bc, #32
	call oc
	ld hl, #0xF806
	pop de
	push de
	ld bc, #32
	ldir
	jr 6$
5$:	push hl
	ex de, hl
	ld de, #0xF806
	ld bc, #32
	ldir
	pop hl
	ld de, #0xF806
	ld bc, #32
	call oc
6$:	pop hl
	ld bc, #32
	add hl, bc
	ex de, hl
	pop hl
	add hl, bc
	pop bc
	djnz 4$
	ret
selsys:	ld a, #SYS
; file A is the one in use
sel:	ld hl, #cur
	cp (hl)
	ret z
	push af
	ld a, (hl)
	ld c, #0
	call move
	pop af
	ld (cur), a
	ld c, #1
	jp move
; NZ = bit A of DE is set
inbits:	call bit16
	ld a, l
	and e
	ld l, a
	ld a, h
	and d
	or l
	ret

; ---- sectors, FAT ----
; sector DE of the disk in use: read, write
wrds:	ld de, (ds)
secwr:	ld a, #128
	jr sector
secrd:	xor a
sector:	ld hl, #mdrive
	or (hl)
; A = the drive, + 128 = write
raw:	ld hl, (SECBUF)
; from or to HL
rawto:	push hl
	add a, a
	ld h, #0
	rl h
	rrca
	ld l, a
	ld (_rbc), hl
	ex de, hl
	pop de
	call _phydio
	ld hl, #_more
	ld (hl), #0
	or a
	ret z
	call none		; (keeps A)
	cp #3
	ld b, #70
	jr z, 2$
	dec a
	ld b, #68
	jr z, 2$
	inc b
2$:	ld a, b
	jp _error
; void rawsec(u8 d, u16 s): for DSKI$, DSKO$ and FORMAT
_rawsec_::
	push af
	push de
	call selsys
	call none
	pop de
	pop af
	jr raw
; the sector DE of the directory in the buffer
dsk:	push de
	call selsys
	pop de
	ld hl, (BSEC)
	or a
	sbc hl, de
	ret z
	push de
	call secrd
	pop hl
	ld (BSEC), hl
	ret
; HL = a place in the FAT -> the address. The FATs of two drives, or a large one of up to 12 sectors. Keeps BC
fatat:	ld de, #0x8320
	ld a, (mslot)
	or a
	jr z, 1$
	ld d, #0x8F
1$:	add hl, de
	ret
; HL = a cluster -> its place in the FAT
fatoff:	ld d, h
	ld e, l
	srl h
	rr l
	add hl, de
	ret
ldfw:	call fatoff
	call fatat
	ex de, hl
	ld hl, #fw
	ld bc, #2
	jp oc
; the entry of the cluster HL -> HL
fatget:	push hl
	call ldfw
	pop de
	ld hl, (fw)
	bit 0, e
	jr z, 1$
	ld a, #4
2$:	srl h
	rr l
	dec a
	jr nz, 2$
1$:	ld a, h
	and #15
	ld h, a
	ret
; the entry of the cluster HL = DE
fatset:	push hl
	push de
	call ldfw
	pop de
	pop hl
	push hl
	bit 0, l
	ld hl, (fw)
	jr z, 1$
	ld a, l
	and #15
	ex de, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	or l
	ld l, a
	jr 2$
1$:	ld a, h
	and #0xF0
	or d
	ld h, a
	ld l, e
2$:	ld (fw), hl
	pop hl
	call fatoff
	push hl
	call fatat
	ld de, #fw
	ld bc, #2
	call oc
	pop hl
	push hl
	call 3$
	pop hl
	inc hl
3$:	ld a, h
	srl a
	call bit16
	ex de, hl
	ld hl, #FATDIRTY
	jp set16
; sector A of the FAT -> HL = its address
fatsec:	add a, a
	ld h, a
	ld l, #0
	jp fatat
flushfat: ld hl, (FATDIRTY)
	ld a, h
	or l
	ret z
	call selsys
	xor a
1$:	push af
	ld de, (FATDIRTY)
	call inbits
	jr z, 3$
	call none
	pop af
	push af
	call fatsec
	ex de, hl
	ld hl, (SECBUF)
	ld bc, #512
	call oc
	pop af
	push af
	ld hl, #FAT0
	add a, (hl)
	ld c, a
	ld a, (NFATS)
	ld b, a
2$:	push bc
	ld e, c
	ld d, #0
	call secwr
	pop bc
	ld a, (FATN)
	add a, c
	ld c, a
	djnz 2$
3$:	pop af
	inc a
	ld hl, #FATN
	cp (hl)
	jr c, 1$
	ld hl, #0
	ld (FATDIRTY), hl
	ret
; the other place for a FAT with what is known of its disk. The buffer is that of the directory then
other:	call flushfat
	call selsys
	call none
	call ogeo
	call oc
	ld hl, #mslot
	ld a, (hl)
	xor #1
	ld (hl), a
	call ogeo
	ex de, hl
	jp oc
; -> HL = the place for it, DE, BC = what goes there
ogeo:	ld de, #mdrive
	ld bc, #14
	ld hl, #OGEO1
	ld a, (mslot)
	or a
	ret nz
	ld l, #<(OGEO1 - 16)
	ret
; the drive of the second place: none
nogeo:	ld hl, #0xFFFF
	ld (fw), hl
	ld hl, #OGEO1
	ld de, #fw
	ld bc, #1
	jp oc
; NZ = a file of the disk mdrive is open; inuse: that with the entry (ds, di - 1)
notuse:	call inuse
	ret z
	jp e64
isname:	ld a, (len83)
	or a
	ret nz
	jp e56
inuse:	ld a, #1
	jr isopn
isopen:	xor a
isopn:	ld (gent), a
	call selsys
	ld a, #SYS - 1
1$:	push af
	ld de, (OPEND)
	call inbits
	jr z, 2$
	pop af
	push af
	call ofile
	ld de, #DSEC - f
	add hl, de
	ex de, hl
	ld hl, #g
	ld bc, #4
	call oc
	ld a, (mdrive)
	ld hl, #g + 3
	cp (hl)
	jr nz, 2$
	ld a, (gent)
	or a
	jr z, 3$
	ld hl, (g)
	ld de, (ds)
	sbc hl, de
	jr nz, 2$
	ld a, (di)
	dec a
	ld hl, #g + 2
	cp (hl)
	jr z, 3$
2$:	pop af
	dec a
	jp p, 1$
	xor a
	ret
3$:	pop af
	or #1
	ret
; the disk of the file in use
ownfat:	ld a, (DRV)
	ld hl, #mdrive
	cp (hl)
	ret z
	ld a, (cur)
	push af
	call other
	pop af
	jp sel
; What the first sector (at IX) says of a disk, to the 11 bytes at IY, that are laid out as from FAT0 on. Carry = nothing useful; else B = the sectors of the
; directory, C = of a cluster, DE = of the disk, for geom2
geom::	push iy
	call _bpb
	pop iy
	ret c
	ld c, 13 (ix)
	ld a, 14 (ix)
	ld 0 (iy), a
	ld a, 16 (ix)
	ld 1 (iy), a
	ld a, 22 (ix)
	ld 2 (iy), a
	ld b, h
	ld e, 19 (ix)
	ld d, 20 (ix)
	ret
geom1::	push iy
	call _media
	pop iy
	ld b, h
	ld c, l
	ld 2 (iy), a
	ld 0 (iy), #1
	ld 1 (iy), #2
geom2::	ld 8 (iy), c
	ld 5 (iy), b
	push de
	ld b, 1 (iy)
	ld d, #0
	ld e, 2 (iy)
	ld h, d
	ld l, 0 (iy)
1$:	add hl, de
	djnz 1$
	ld 3 (iy), l
	ld 4 (iy), h
	ld e, 5 (iy)
	add hl, de
	ld 6 (iy), l
	ld 7 (iy), h
	ex de, hl
	pop hl
	or a
	sbc hl, de
	call div8
	inc hl
	inc hl
	ex de, hl
	ld a, 2 (iy)		; no more than the FAT has room for
	add a, a
	add a, a
	ld h, a
	ld l, #0
	ld c, #3
	call div8
	call cphd
	jr c, 2$
	ex de, hl
2$:	ld 9 (iy), l
	ld 10 (iy), h
	ret
needdisk: ld a, (DISK)
	or a
	ret nz
	jp _fc
; reads the FAT, unless files of the disk are open: it may be another one
mount:	call needdisk
	ld a, (drive)
	ld hl, #mdrive
	cp (hl)
	jr z, 2$
	ld a, (FATN)
	cp #7
	jr c, 1$
	call isopen
	jp nz, e64
1$:	call other
2$:	call isopen
	jr z, 3$
	ld a, (drive)
	ld hl, #mdrive
	cp (hl)
	ret z
	call other
	call isopen
	jp nz, e64		; files of two other drives are open
3$:	call selsys
	call none
	ld a, (drive)
	ld (mdrive), a
	ld hl, #2
	ld (HINT), hl
	ld l, h
	ld (FATDIRTY), hl
	ex de, hl
	call secrd
	push ix
	push iy
	ld ix, (SECBUF)
	ld iy, #FAT0
	call geom
	jr nc, 5$
	ld de, #1
	call secrd
	ld a, 0 (ix)
	cp #0xF8
	jp c, e60
	inc 1 (ix)		; (the buffer counts for nothing afterwards)
	jp nz, e60
	call geom1
	jr 6$
5$:	call geom2
6$:	pop iy
	pop ix
	ld a, (FATN)
	cp #7
	jr c, readfat
	ld hl, (OPEND)
	ld a, h
	or l
	jp nz, e64
	ld (mslot), a		; it needs both places
	call nogeo
; every other sector first: the next one is past the head before this one is put away
readfat: ld a, #1
	call 1$
	xor a
1$:	ld hl, #FATN
	cp (hl)
	ret nc
	push af
	ld hl, #FAT0
	add a, (hl)
	ld e, a
	ld d, #0
	call secrd
	pop af
	push af
	call fatsec
	ld de, (SECBUF)
	ld bc, #512
	call oc
	pop af
	inc a
	inc a
	jr 1$
; NZ = HINT is a free cluster
free:	ld hl, (NCLUS)
	dec hl
	dec hl
1$:	ld a, h
	or l
	ret z
	push hl
	ld hl, (HINT)
	ld de, (NCLUS)
	call cphd
	jr c, 2$
	ld hl, #2
	ld (HINT), hl
2$:	call fatget
	ld a, h
	or l
	pop hl
	jr nz, 3$
	inc a
	ret
3$:	ld de, (HINT)
	inc de
	ld (HINT), de
	dec hl
	jr 1$
; -> HL
newclus: call free
	ld a, #66
	jp z, _error
	ld hl, (HINT)
	push hl
	ld de, #0xFFF
	call fatset
	pop hl
	push hl
	inc hl
	ld (HINT), hl
	pop hl
	ret
; carry = HL is a cluster
clok:	ld a, h
	or a
	jr nz, 1$
	ld a, l
	cp #2
	ccf
	ret nc
1$:	ld de, (NCLUS)
	call cphd
	ret
freechain:
	ld bc, (NCLUS)
1$:	call clok
	ret nc
	ld a, b
	or c
	ret z
	dec bc
	push bc
	push hl
	call fatget
	ex (sp), hl
	ld de, #0
	call fatset
	pop hl
	pop bc
	jr 1$

; ---- the directory ----
dirstart: call mount
; the same without a look at the disk: it was just read
diragain:
	ld hl, (DIR0)
	ld (ds), hl
	ld a, (DIRN)
	ld (dk), a
	xor a
	ld (di), a
	ret
; the next entry -> HL = its place in the buffer; Z = the end. dirfree: a free place
dirfree: ld a, #1
	jr dirnx
dirnext: xor a
dirnx:	ld (dall), a
2$:	ld a, (dk)
	or a
	ret z
	ld de, (ds)
	call dsk
3$:	ld hl, #di
	ld a, (hl)
	cp #16
	jr nc, 6$
	inc (hl)
	call entad
	ld a, (dall)
	or a
	ld a, (hl)
	jr z, 4$
	or a
	jr z, 5$
	cp #0xE5
	jr nz, 3$
	jr 5$
4$:	or a
	ret z
	cp #0xE5
	jr z, 3$
	push hl
	ld de, #11
	add hl, de
	ld a, (hl)
	pop hl
	and #0x18
	jr nz, 3$
5$:	or #1
	ret
6$:	ld (hl), #0
	ld hl, #dk
	dec (hl)
	ld hl, (ds)
	inc hl
	ld (ds), hl
	jr 2$
; entry A of the sector in the buffer
entad::	ld l, a
	ld h, #0
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld de, (SECBUF)
	add hl, de
	ret
; Z = the name fits to the entry HL
fits:	push hl
	ld de, #name
	ld b, #11
1$:	ld a, (de)
	cp #'?'
	jr z, 2$
	cp (hl)
	jr nz, 3$
2$:	inc de
	inc hl
	djnz 1$
3$:	pop hl
	ret
; the next entry that fits; dirfind: the first one. Z = there is none
dirfind: call dirstart
nextfit: call dirnext
	ret z
	call fits
	jr nz, nextfit
	or #1
	ret

; ---- one file: bytes at its position ----
flushbuf: ld hl, #DIRTY
	ld a, (hl)
	or a
	ret z
	ld (hl), #0
	ld de, (BSEC)
	jp secwr
; Z = the position is at the edge of a sector
edge:	ld hl, (POS)
	ld a, h
	and #1
	or l
	ret
; carry = the position is at the end, else HL:DE = the bytes that are left
left:	ld hl, (SIZE)
	ld de, (POS)
	or a
	sbc hl, de
	push hl
	ld hl, (SIZE + 2)
	ld de, (POS + 2)
	sbc hl, de
	pop de
	ret
atend:	call left
	ret c
	ld a, h
	or l
	or d
	or e
	ret nz
	scf
	ret
; the sector with the position is in the buffer; at1: the file may grow
at1:	ld a, #1
	jr at
at0:	xor a
at:	ld (wr), a
	call where
	ld hl, (BSEC)
	or a
	sbc hl, de
	ret z
	push de
	call flushbuf
	ld a, (wr)		; a new sector at the end is not read
	or a
	jr z, 7$
	call edge
	jr nz, 7$
	call atend
	jr nc, 7$
	ld hl, (SECBUF)
	ld bc, #512
	call zero
	jr 8$
7$:	pop de
	push de
	call secrd
8$:	pop hl
	ld (BSEC), hl
	ret
zero:	ld (hl), #0
	inc hl
	dec bc
	ld a, b
	or c
	jr nz, zero
	ret
; -> DE = the sector with the position
where:	call ownfat
	ld hl, (FIRST)
	ld a, h
	or l
	jr nz, 1$
	ld a, (wr)
	or a
	jp z, e55
	call newclus
	ld (FIRST), hl
	ld a, #1
	ld (CHG), a
	ld hl, #0
	ld (CLUS), hl
1$:	ld hl, (POS + 1)
	srl h
	rr l
	ld a, (CLS)
	ld c, a
	call div8
	push af			; which sector of the cluster
	ex de, hl		; DE = which cluster of the file
	ld hl, (CLUS)
	ld a, h
	or l
	jr z, 2$
	ld hl, (CIDX)
	or a
	sbc hl, de
	jr c, 3$
	jr z, 3$
2$:	ld hl, (FIRST)
	ld (CLUS), hl
	ld hl, #0
	ld (CIDX), hl
3$:	ld hl, (CIDX)
	or a
	sbc hl, de
	jr nc, 6$
	push de
	ld hl, (CLUS)
	call fatget
	call clok
	jr c, 5$
	ld a, (wr)
	or a
	jr nz, 4$
	ld de, #0xFF1
	or a
	sbc hl, de
	jp nc, e55
	jp e60
4$:	call newclus
	push hl
	ex de, hl
	ld hl, (CLUS)
	call fatset
	pop hl
5$:	ld (CLUS), hl
	ld hl, (CIDX)
	inc hl
	ld (CIDX), hl
	pop de
	jr 3$
6$:	ld de, (CLUS)
	dec de
	dec de
	ld a, (CLS)
	call mul8
	pop af
	ld e, a
	ld d, #0
	add hl, de
	ld de, (DAT0)
	add hl, de
	ex de, hl
	ret
; the tape
tcheck:	ld a, (_raf)
	rrca
	ret nc
	jp e19
trd:	call _tapeblk
	jr tdone
twr:	call _tapewr
tdone:	ld a, d
	or e
	ret z
	jp e19
; A = 1: a long pause before it
tapon:	BIO 0xEA
	jr tcheck
; HL = the place of the position in the buffer. Keeps BC
bufat:	ld hl, (POS)
	ld a, (DEV)		; a block of the tape has 256 bytes
	and h
	ld h, a
	ld de, (SECBUF)
	add hl, de
	ret
incpos:	ld bc, #1
; the position goes on by BC; NZ
addpos:	ld hl, (POS)
	add hl, bc
	ld (POS), hl
	ret nc
	ld hl, (POS + 2)
	inc hl
	ld (POS + 2), hl
	ret
; something was written: the file may have grown
grow:	ld hl, #0x0101
	ld (DIRTY), hl
	call left
	ret nc
	ld hl, #POS
	ld de, #SIZE
	ld bc, #4
	ldir
	ret
; the letter A
putb:	push af
	ld a, (DEV)
	or a
	jr nz, 1$
	call bufat
	pop af
	ld (hl), a
	call incpos
	ld a, (POS)
	or a
	ret nz
	call tapon
	ld hl, (SECBUF)
	ld de, #256
	call twr
	BIO 0xF0
	ret
1$:	call edge
	jr z, 2$
	call nobuf
	jr nz, 3$
2$:	call at1
3$:	call bufat
	pop af
	ld (hl), a
	call incpos
	jr grow
look:	xor a
	ld (_fend), a
	ld a, (DEV)
	or a
	jr nz, 1$
	ld a, (POS)
	or a
	jr nz, 3$
	call nobuf
	jr nz, 3$
	BIO 0xE1
	call tcheck
	ld hl, (SECBUF)
	ld de, #256
	call trd
	ld hl, #0
	ld (BSEC), hl
	jr 3$
1$:	call atend
	jr c, 4$
	call edge
	jr z, 2$
	call nobuf
	jr nz, 3$
2$:	call at0
3$:	call bufat
	ld a, (hl)
	ld (_fpeek), a
	cp #0x1A
	ret nz
4$:	ld a, #1
	ld (_fend), a
	ret
; HL = the smaller one of HL and BC
min:	or a
	sbc hl, bc
	add hl, bc
	ret c
	ld h, b
	ld l, c
	ret
; HL = what is left of the sector, not more than BC
room:	call edge
	ld a, h
	and #1
	ld d, a
	ld e, l
	ld hl, #512
	or a
	sbc hl, de
	jr min
; the next bytes of the file, up to BC, as they lie in the buffer at cp -> BC; Z = the end
chunk:	push bc
	call atend
	pop bc
	jr c, 2$
	push bc
	call at0
	pop bc
	call room
	push hl
	call left
	pop bc
	ld a, h
	or l
	jr nz, 1$
	ex de, hl
	call min
	ld b, h
	ld c, l
1$:	call bufat
	ld (cp), hl
	call addpos
	ld a, b
	or c
	ret
2$:	xor a
	ret
; carry = less than a sector of the BC bytes is wanted or there; for writing (wr = 1): or no cluster is free. Keeps BC
whole:	ld a, b
	cp #2
	ret c
	ld a, (wr)
	or a
	jr z, 1$
	push bc
	call free
	pop bc
	scf
	ret z
	ccf
	ret
1$:	call left
	ret c
	ld a, h
	or l
	ret nz
	ld a, d
	cp #2
	ret
; whole sectors straight between HL and the disk, as many at once as lie one behind the other, up to DE bytes; A = 1: write. HL and DE go on. Carry = none
bulk:	ld (wr), a
	bit 7, h
	scf
	ret z
	push hl
	push de
	ld b, d
	ld c, e
	call edge
	jr nz, 9$
	call whole
	jr c, 9$
	push bc
	call where
	push de
	call flushbuf
	pop de
	pop bc
	push de
3$:	push de
	push bc			; one more sector
	ld bc, #512
	call addpos
	pop bc
	dec b
	dec b
	call whole
	jr c, 5$
	push bc
	call where
	pop bc
	pop hl
	inc hl
	or a
	sbc hl, de
	jr nz, 6$		; it does not lie behind the last one
	ld hl, #_more
	inc (hl)
	jr 3$
5$:	pop de
6$:	pop de
	pop hl
	or a
	sbc hl, bc
	ex (sp), hl
	push bc
	push hl
	ld a, (wr)
	rrca
	ld hl, #mdrive
	or (hl)
	pop hl
	push hl
	call rawto
	ld a, (wr)
	or a
	jr z, 8$
	call none		; the buffer may hold one of them
	call grow
	xor a
	ld (DIRTY), a
8$:	pop hl
	pop de
	pop bc
	add hl, bc
	or a
	ret
9$:	pop de
	pop hl
	scf
	ret
; DE bytes to HL in one piece: a program, a record. Carry = they are not there; rd19, rd55: that is an error
rd19:	call rdn
	ret nc
	jp e19
rd55:	call rdn
	ret nc
	jp e55
rdn:	ld a, (DEV)
	or a
	jr nz, 1$
	call _tapeblk
	ld a, d
	or e
	ret z
	scf
	ret
1$:	ld a, d
	or e
	ret z
	xor a
	call bulk
	jr nc, 1$
	push hl
	push de
	ld b, d
	ld c, e
	call chunk
	pop hl
	jr z, 2$
	or a
	sbc hl, bc
	ex (sp), hl
	ex de, hl
	ld hl, (cp)
	ldir
	ex de, hl
	pop de
	jr 1$
2$:	pop hl
	scf
	ret
; DE bytes from HL
wrn:	ld a, (DEV)
	or a
	jp z, twr
1$:	ld a, d
	or e
	ret z
	ld a, #1
	call bulk
	jr nc, 1$
	push hl
	push de
	call at1
	pop bc
	push bc
	call room
	ld b, h
	ld c, l
	pop hl
	or a
	sbc hl, bc
	ex (sp), hl
	push bc
	push hl
	call bufat
	ex de, hl
	pop hl
	ldir
	pop bc
	push hl
	call addpos
	call grow
	pop hl
	pop de
	jr 1$

; ---- names ----
; A = how many drives there are
drives:	ld a, (DISK)
	dec a
	ld a, #2
	ret z
	ld a, #8
	ret
bad:	.db 0x22, 0x2F, 0x5C, 0x7C, 0x3C, 0x3E, 0x2B, 0x3D, 0x3B, 0x2C
nbad	= . - bad
; the next expression: "CAS:NAME", "A:NAME.EXT", "GRP:" or "NAME" -> dev, name
getname: call _evs
	ld a, (_a + 3)
	ld c, a			; HL = the text, C = how many letters
	ld hl, (_a + 4)
	ld a, (DISK)
	or a
	jr z, 1$
	ld a, #1
1$:	ld (dev), a
	xor a
	ld (drive), a
	ld a, c
	cp #2
	jr c, 5$
	cp #4
	jr c, 3$
	push hl
	inc hl
	inc hl
	inc hl
	ld a, (hl)
	pop hl
	cp #':'
	jr nz, 3$
	ld a, (hl)
	inc hl
	ld b, (hl)
	inc hl
	inc hl
	inc hl
	dec c
	dec c
	dec c
	dec c
	and #0xDF
	ld e, #2
	cp #'G'
	jr z, 2$
	ld e, #4
	cp #'L'
	jr z, 2$
	cp #'C'
	jp nz, 11$
	dec e
	ld a, b
	and #0xDF
	cp #'R'
	jr z, 2$
	cp #'A'
	jr nz, 11$
	push bc
	call ver
	pop bc
	cp #3
	jr nc, 11$
	ld e, #0
2$:	ld a, e
	ld (dev), a
	jr 5$
3$:	inc hl
	ld a, (hl)
	dec hl
	cp #':'
	jr nz, 5$
	ld a, (DISK)
	or a
	jr z, 11$
	ld a, (hl)
	inc hl
	inc hl
	dec c
	dec c
	and #0xDF
	sub #'A'
	ld (drive), a
	ld b, a
	call drives
	dec a
	cp b
	jp c, e62
5$:	push hl
	ld hl, #name
	ld b, #11
6$:	ld (hl), #' '
	inc hl
	djnz 6$
	pop hl
	ld d, b			; B = the place in the name, D: bit 0 = behind the point, 1 = behind a space, 2 = behind *
7$:	ld a, c
	or a
	jr nz, 8$
	ld a, b			; 0 = no name, also when there are only spaces
	ld (len83), a
	ret
8$:	dec c
	ld a, (hl)
	inc hl
	ld e, a
	cp #':'
	jr z, 11$
	ld a, (dev)
	dec a
	jp nz, 20$
	ld a, e			; not .X, A.B.C, more than 8 or 3 letters; spaces only behind each part
	cp #'.'
	jr nz, 10$
	ld a, b
	or a
	jr z, 9$
	bit 0, d
	jr nz, 9$
	ld b, #8
	ld d, #1
	jr 7$
9$:	ld a, b			; ABC..
	cp #8
	jr z, 7$
	bit 2, d
	jr nz, 7$
11$:	jp e56
10$:	cp #' '
	jr nz, 12$
	set 1, d
	jr 7$
12$:	bit 2, d		; A*B is A*
	jr nz, 7$
	bit 1, d
	jr z, 13$
	cp #'?'
	jr nz, 11$
13$:	ld a, b			; is there no more room?
	cp #11
	jr z, 14$
	cp #8
	jr nz, 15$
	bit 0, d
	jr nz, 15$
14$:	ld a, e
	cp #'?'
	jr z, 7$
	jr 11$
15$:	bit 1, d
	jr nz, 11$
	ld a, e
	cp #'*'
	jr nz, 17$
	set 2, d
	ld a, b
	cp #8
	ld a, #8
	jr c, 16$
	ld a, #11
16$:	ld e, #'?'
	push af
	call put
	pop af
	cp b
	jr nz, 16$
	jr 7$
17$:	cp #33
	jr c, 11$
	push hl
	push bc
	ld hl, #bad
	ld bc, #nbad
	cpir
	pop bc
	pop hl
	jr z, 11$
	cp #'a'
	jr c, 20$
	cp #'z' + 1
	jr nc, 20$
	sub #32
	ld e, a
20$:	ld a, b
	cp #11
	call c, put
	jp 7$
; the letter E at the place B
put:	push hl
	ld a, #<name
	add a, b
	ld l, a
	ld a, #>name
	adc a, #0
	ld h, a
	ld (hl), e
	pop hl
	inc b
	ret
; Z = there is a ? in the name
quests:	ld hl, #name
	ld bc, #11
	ld a, #'?'
	cpir
	ret
; a name for one file
onename: call getname
oneq:	ld a, (dev)
	dec a
	ret nz
	call isname
	call quests
	ret nz
	jp e56
; names on a disk
dname:	call needdisk
	call getname
	call isdsk
	ld a, (len83)
	or a
	ret nz
	jp e56
isdsk:	ld a, (dev)
	dec a
	ret z
	jp e62

; ---- opening and closing ----
; file A is the one in use, empty
fresh:	call sel
clean:	ld hl, #f
	ld bc, #FSIZE
	call zero
	jp none
_finit_::
	ld a, #SYS
	ld (cur), a
	call clean
	ld hl, #0
	ld (FATDIRTY), hl
	xor a
	ld (FATN), a
	ld (mdrive), a
	ld (mslot), a
	ld (_more), a
	call nogeo
	ld a, #SYS - 1
1$:	push af
	call ofile
	ld de, #f
	ld bc, #FSIZE
	call oc
	pop af
	dec a
	jp p, 1$
	ret
; the next file of the tape with this name (any, when no name was given) -> A = its type
tapefind: BIO 0xE1
	call tcheck
	ld hl, #FHEAD
	ld b, #0
1$:	push hl			; not more than needed: a block with other data may be very short
	push bc
	ld de, #1
	call trd
	pop bc
	pop hl
	ld e, (hl)
	ld a, b
	or a
	ld a, e
	jr nz, 2$
	cp #0xD0
	jr z, 3$
	cp #0xD3
	jr z, 3$
	cp #0xEA
	jr nz, tapefind
	jr 3$
2$:	ld a, (FHEAD)
	cp e
	jr nz, tapefind
3$:	inc hl
	inc b
	ld a, b
	cp #10
	jr nz, 1$
	push hl
	ld de, #6
	call trd
	pop hl
	ld a, (len83)
	or a
	jr z, 5$
	ld de, #name
	ld b, #6
4$:	ld a, (de)
	cp (hl)
	jr nz, tapefind
	inc hl
	inc de
	djnz 4$
5$:	ld a, (FHEAD)
	ret
; the name of a file on the tape, 10 times its type A before it
tapehead: ld hl, #FHEAD
	push hl
	ld b, #10
1$:	ld (hl), a
	inc hl
	djnz 1$
	ex de, hl
	ld hl, #name
	ld bc, #6
	ldir
	ld a, #1
	call tapon
	pop hl
	ld de, #16
	call twr
	BIO 0xF0
	ret
; opens the file "name" as number A; C = the mode, B = 1: at its end
open:	ld (onum), a
	ld (omode), bc
	ld de, (OPENED)
	call inbits
	ld a, #54
	jp nz, _error
	push ix
	ld a, (dev)
	dec a
	jr z, 4$
	inc a
	jr nz, 3$
	ld hl, (SECBUF)
	ld a, h
	or l
	jp z, e7
	ld a, (omode)
	rrca
	jr nc, 2$
1$:	call tapefind
	cp #0xEA
	jr z, 3$
	ld a, (len83)
	or a
	jr z, 1$
	jp e61
2$:	ld a, #0xEA
	call tapehead
3$:	ld a, (onum)
	call fresh
	jp 9$
4$:	call dirfind
	push hl
	pop ix
	jr z, 6$
	call inuse
	ld a, #54
	jp nz, _error
	ld a, (omode)
	and #6
	cp #2
	jr nz, 5$
	bit 0, 11 (ix)
	ld a, #68
	jp nz, _error
5$:	push ix
	pop hl
	ld de, #26
	add hl, de
	ld de, #ofirst
	ld bc, #6
	ldir
	ld a, (omode)
	and #7
	cp #2			; the old file without its contents?
	jr nz, 8$
	ld a, (omode + 1)
	or a
	jr nz, 8$
	ld hl, (ofirst)
	call freechain
	jr 7$
6$:	ld a, (omode)
	and #7
	dec a
	jp z, e53
	call diragain
	call dirfree
	jp z, e67
	push hl
	pop ix
	push hl
	ld bc, #32
	call zero
	pop de
	ld hl, #name
	ld bc, #11
	ldir
7$:	ld hl, #ofirst
	ld bc, #6
	call zero
	push ix
	pop hl
	ld de, #22
	add hl, de
	push hl
	ld bc, #10
	call zero
	pop hl
	call _stamp
	call wrds
	call flushfat
8$:	ld a, (onum)
	call fresh
	ld hl, #ofirst
	ld de, #FIRST
	ld bc, #6
	ldir
	ld hl, (ds)
	ld (DSEC), hl
	ld a, (di)
	dec a
	ld (DENT), a
	ld a, (mdrive)
	ld (DRV), a
	call onbit
	ld hl, #OPEND
	call set16
9$:	pop ix
	ld a, (omode)
	ld l, a
	ld a, (dev)
	ld h, a
	ld (MODE), hl
	ld hl, #256
	ld (LEN), hl
	call onbit
	ld hl, #OPENED
	call set16
	ld a, (omode + 1)
	or a
	ret z
	ld hl, (SIZE)		; the mark of the end goes away
	ld de, (SIZE + 2)
	ld a, h
	or l
	jr nz, 10$
	or d
	or e
	ret z
	dec de
10$:	dec hl
	ld (POS), hl
	ld (POS + 2), de
	call look
	ld a, (_fend)
	or a
	ret nz
	jp incpos
; DE = the bit of the file ONUM
onbit:	ld a, (onum)
	call bit16
	ex de, hl
	ret
; closes the file A
_close0_::
close0:	xor a
close:	ld (onum), a
	ld de, (OPENED)
	call inbits
	ret z
	ld a, (onum)
	call sel
	ld hl, #MODE
	ld a, (hl)
	ld (hl), #0
	ld (omode), a
	call onbit
	ld hl, #OPENED
	call clr16
	ld a, (DEV)
	dec a
	jr z, 4$
	inc a
	jp nz, 8$
	ld a, (omode)
	bit 1, a
	jr z, 3$
	bit 3, a
	jr z, 2$
	BIO 0xF0
	jp 8$
2$:	ld a, #0x1A
	call putb
	ld a, (POS)
	or a
	jr nz, 2$
	jr 8$
3$:	BIO 0xE7
	jr 8$
4$:	ld a, (omode)
	bit 1, a
	jr z, 8$
	call ownfat
	call onbit		; an error below: the file counts as closed
	ld hl, #OPEND
	call clr16
	ld a, (omode)
	and #12
	jr nz, 6$
	call edge		; a full disk: without the mark of the end
	jr nz, 5$
	ld a, (CLS)
	dec a
	add a, a
	ld hl, #POS + 1
	and (hl)
	call z, free
	jr z, 6$
5$:	ld a, #0x1A
	call putb
6$:	call flushbuf
	call none
	ld a, (CHG)
	or a
	jr z, 7$
	ld hl, #FIRST
	ld de, #ofirst
	ld bc, #6
	ldir
	ld de, (DSEC)
	ld a, (DENT)
	push af
	call dsk
	pop af
	call entad
	ld de, #22
	add hl, de
	push hl
	ld de, #4
	add hl, de
	ex de, hl
	ld hl, #ofirst
	ld bc, #6
	ldir
	pop hl
	call _stamp
	ld de, (BSEC)
	call secwr
7$:	call flushfat
	jr 9$
8$:	call none
9$:	call onbit
	ld hl, #OPEND
	jp clr16
_closeall_::
	xor a
1$:	push af
	ld hl, (OPENED)
	ld a, h
	or l
	jr z, 2$
	pop af
	push af
	call close
	pop af
	inc a
	cp #SYS
	jr nz, 1$
	push af
2$:	pop af
	ld hl, #0
	ld (OPENED), hl
	ld (OPEND), hl
	ret
; the disk functions for machine code (dos.s) use the buffer and may change the FAT while files of BASIC are open. A = 1: afterwards
_dossync_::
	ld hl, (0xF37E)
	ld de, #0xFEBC		; else a loader runs, not BASIC
	or a			; (does not change A)
	sbc hl, de
	ret nz
	or a
	jr nz, 1$
	call selsys
	call flushfat
	jp none
1$:	call 2$
2$:	call isopen
	call nz, readfat
	jp other
number:	HAVE 0x23
	EVB
numchk:	ld hl, #MAXF
	cp (hl)
	ret z
	ret c
	jp e52
_s_open_::
	call getname
	HAVE 0x82		; FOR INPUT, OUT PUT, A P P END
	ld bc, #7
	jr z, 4$
	CH
	inc hl
	ld (_tp), hl
	ld bc, #1
	cp #0x85
	jr z, 4$
	cp #0x9C
	jr nz, 1$
	NEED 0xB3
	ld bc, #2
	jr 4$
1$:	cp #'A'
	jp nz, _syn
	NEED 0x50
	NEED 0x50
	NEED 0x81
	ld bc, #0x0102
4$:	push bc
	ld a, (drive)		; (the number may be an expression with DSKF)
	push af
	NEED 0x41
	NEED 0x53
	call number
	or a
	jp z, e52
	push af
	HAVE 0xFF
	ld de, #256
	jr z, 5$
	NEED 0x92
	NEED EQ
	call _evu
	ld a, d
	or e
	jp z, _fc
	ld hl, #256
	sbc hl, de
	jp c, _fc
5$:	pop hl			; H = the number
	pop af
	ld (drive), a
	pop bc
	push de
	push hl
	push bc
	call oneq
	pop bc
	ld a, (dev)
	dec a
	jr z, 7$
	bit 0, b
	jp nz, e56
	inc a
	jr nz, 6$
	bit 2, c
	jp nz, e56
	jr 7$
6$:	dec c
	jp z, e56
	ld c, #2
7$:	pop af
	call open
	pop hl
	ld (LEN), hl
	ret
_s_close_::
	call endq
	jp z, _closeall_
1$:	call number
	call close
	HAVE COMMA
	jr nz, 1$
	ret
; MAXFILES = n: everything as after CLEAR (stmt.s)
_s_maxfiles_::
	NEED 0xB7
	NEED EQ
	EVB
	cp #16
	jp nc, _fc
	push af
	ld b, a
	ld a, (DISK)
	or a
	jr z, 1$
	ld hl, (HIMEM)
	ld a, h
	sub b
	ld h, a
	ld de, (_strsize)
	sbc hl, de
	ld de, (VARTAB)
	or a
	sbc hl, de
	jp c, e7
	ld de, #580		; the stack
	sbc hl, de
	jp c, e7
1$:	call _closeall_
	pop af
	ld (MAXF), a
	ret

; ---- reading and writing by the statements ----
; the open file A
choose:	call numchk
	push af
	ld de, (OPENED)
	call inbits
	ld a, #59
	jp z, _error
	pop af
	jp sel
; void finsel(u8 n): file n for INPUT #; n + 128: INPUT$
_finsel_::
	push af
	and #127
	call choose
	ld a, (MODE)
	bit 2, a
	jp nz, e61
	rrca
	jr nc, 1$
	pop af
	jp look
1$:	pop af
	rlca
	jp c, e55
	jp e52
; u8 fgetc_(void): the byte that was looked at; then the next one is looked at
_fgetc__::
	ld a, (_fpeek)
	push af
	call incpos
	ld a, (DEV)
	or a
	jr nz, 1$
	ld a, (POS)
	or a
	call z, none
1$:	call look
	pop af
	ret
chans:	.db 3, 3, 1, 0, 2
; u8 fchan(u8 n): for PRINT # -> the channel
_fchan_::
	push af
	call choose
	ld a, (MODE)
	bit 2, a
	jp nz, e61
	bit 1, a
	jp z, e52
	pop af
	ld (_pfile), a
	ld a, (COL)
	ld (_pcol), a
	ld a, (DEV)
	ld e, a
	ld d, #0
	ld hl, #chans
	add hl, de
	ld a, (hl)
	ret
_fput_::
	push af
	ld a, (_pfile)
	call sel
	pop af
	push af
	call putb
	pop af
	ld hl, #COL
	cp #13
	jr nz, 1$
	ld (hl), #0
1$:	cp #32
	jr c, 2$
	inc (hl)
2$:	ld a, (hl)
	ld (_pcol), a
	ret
K64K:	.db 0x45, 0x65, 0x53, 0x60, 0, 0, 0, 0
; the number HL:DE as the value
setl:	ld a, d
	and #0x80
	or h
	or l
	ex de, hl
	jp z, _seti
	ld a, #8
	ld (_a), a
	push hl
	ex de, hl
	call _utod
	ld hl, #K64K
	call _argset
	call _dmul
	ld hl, #FHEAD
	call _dacget
	pop hl
	call _utod
	ld hl, #FHEAD
	call _argset
	jp _dadd
; void fnum(u8 op): EOF, LOC, LOF: the number of the file is in a. DSKF: the number of the drive
_fnum_::
	push af
	call _toint
	pop bc
	ld hl, (_a + 3)
	ld a, h
	or a
	jp nz, _fc
	ld c, l
	ld a, b
	cp #0xA7		; FPOS: only devices of cartridges know it
	jr nz, 1$
	ld a, c
	call numchk
	ld a, #51
	jp _error
1$:	cp #0xA6
	jr nz, 5$
	call drives
	cp c
	jp c, e62
	ld a, c
	or a
	jr z, 2$
	dec a
2$:	ld (drive), a
	call mount
	ld hl, #2
	ld bc, #0
3$:	ld de, (NCLUS)
	call cphd
	jr nc, 4$
	push hl
	push bc
	call fatget
	ld a, h
	or l
	pop bc
	pop hl
	inc hl
	jr nz, 3$
	inc bc
	jr 3$
4$:	ld h, b
	ld l, c
	jp _seti
5$:	push bc
	ld a, c
	call choose
	pop af
	ld hl, #MODE
	cp #0xAB
	jr nz, 6$
	ld a, (hl)
	and #5
	dec a
	jp nz, e61
	call look
	ld a, (_fend)
	neg
	ld l, a
	ld h, a
	jp _seti
6$:	cp #0xAC
	jr nz, 8$
	ld a, (hl)		; a file with records: the last one; writing: the blocks of 256 bytes that are full; reading: the end of this block
	ld hl, #0
	ld de, (REC)
	bit 2, a
	jp nz, setl
	ld hl, (POS + 2)
	ld de, (POS)
	bit 1, a
	jr z, 7$
	ld e, #0
	jp setl
7$:	ld a, e
	or a
	jr nz, 71$
	ld a, d
	or h
	or l
	jr nz, 72$
71$:	ld e, #0
	inc d
	jr nz, 72$
	inc hl
72$:	push hl			; not more than the size
	push de
	ld bc, (SIZE)
	ex de, hl
	or a
	sbc hl, bc
	ex de, hl
	ld bc, (SIZE + 2)
	sbc hl, bc
	pop de
	pop hl
	jp c, setl
	ld hl, (SIZE + 2)
	ld de, (SIZE)
	jp setl
8$:	ld a, (hl)		; writing: what has left the buffer of 256 bytes
	ld hl, (SIZE + 2)
	ld de, (SIZE)
	and #5
	jp nz, setl
	ld a, (CHG)
	or a
	jp z, setl
	ld e, #0
	jp setl

; ---- files with records ----
random:	call choose
	ld a, (MODE)
	bit 2, a
	ret nz
	jp e61
; HL = the record of file ONUM for FIELD, GET and PUT. Keeps BC, DE
recbuf:	ld hl, (HIMEM)
	ld a, (onum)
	neg
	add a, h
	ld h, a
	ret
_s_field_::
	call number
	ld (onum), a
	call random
	ld hl, #0
	ld (sm), hl
1$:	HAVE COMMA
	ret z
	EVB
	push af
	NEED 0x41
	NEED 0x53
	call var1
	ld a, (_vt)
	cp #3
	jp nz, tmis
	push de
	ld a, (onum)
	call sel
	pop hl
	pop bc			; B = the length
	push hl
	ld hl, (sm)
	push hl
	ld e, b
	ld d, #0
	add hl, de
	ld (sm), hl
	ex de, hl
	ld hl, (LEN)
	or a
	sbc hl, de
	ld a, #50
	jp c, _error
	call recbuf
	pop de
	add hl, de
	ex de, hl
	pop hl
	ld (hl), b
	inc hl
	ld (hl), e
	inc hl
	ld (hl), d
	jr 1$
; #n [, record]: the position
record:	call number
	ld (onum), a
	call random
	ld de, (REC)
	inc de
	push de
	HAVE COMMA
	pop de
	jr z, 1$
	call _evu
	ld a, d
	or e
	jp z, _fc
	push de
	ld a, (onum)
	call sel
	pop de
1$:	ld (REC), de
	dec de
	ld a, (LEN)
	or a
	jr nz, 2$
	ld h, e			; 256
	ld l, a
	ld c, d
	jr 3$
2$:	call mul8
3$:	ld (POS), hl
	ld l, c
	ld h, #0
	ld (POS + 2), hl
	ret
_s_get_::
	call record
	call atend
	jp c, e55
	ld bc, (LEN)
	ld a, h
	or l
	jr nz, 1$
	ex de, hl
	call min
	ld b, h
	ld c, l
1$:	push bc
	call recbuf
	ld bc, (LEN)
	call zero
	pop de
	call recbuf
	jp rdn
_s_putrec_::
	call record
	call recbuf
	ld de, (LEN)
	jp wrn
; void s_lset(u8 right): the length of v$ stays, also its place when it belongs to a FIELD
_s_lset_::
	push af
	call var1
	ld a, (_vt)
	cp #3
	jp nz, tmis
	push de
	NEED EQ
	call _evs
	pop hl
	push hl
	ld a, (hl)
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, (STRTOP)
	scf
	sbc hl, de
	jr c, 1$
	push af
	call _push
	pop af
	call _newstr
	pop hl
	push hl
	ld a, #3
	call storea
	call spop
	ld a, (hl)
	ld (_a + 3), a
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld (_a + 4), de
1$:	pop hl
	ld b, (hl)
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, (_a + 3)
	cp b
	jr c, 2$
	ld a, b
2$:	ld l, a			; L letters, B spaces
	ld a, b
	sub l
	ld b, a
	pop af
	or a
	push af
	call nz, 4$
	ld c, l
	ld a, c
	or a
	jr z, 3$
	push bc
	ld b, #0
	ld hl, (_a + 4)
	ldir
	pop bc
3$:	pop af
	ret nz
4$:	inc b
	dec b
	ret z
	ld a, #' '
5$:	ld (de), a
	inc de
	djnz 5$
	ret

; ---- programs and memory ----
; HL = the program, DE = its length
prog:	ld hl, (VARTAB)
	ld de, (PROG)
	or a
	sbc hl, de
	ex de, hl
	ret
; SAVE "name" [,A]. On a cassette always as text
_s_save_::
	call onename
	ld a, (dev)
	sub #1
	jr z, 1$
	ld a, #1
1$:	push af
	HAVE COMMA
	jr z, 2$
	NEED 0x41
	pop af
	ld a, #1
	push af
2$:	call close0
	pop af
	or a
	push af
	ld bc, #2
	jr nz, 3$
	ld c, #10
3$:	xor a
	call open
	pop af
	jr nz, 4$
	ld a, #0xFF
	call putb
	call prog
	call wrn
	jp close0
4$:	xor a
	call _fchan_
	ld (_chan), a
	ld hl, (PROG)
5$:	ld e, (hl)
	inc hl
	ld d, (hl)
	dec hl
	ld a, d
	or e
	jr z, 6$
	push de
	call _listline
	call _nl
	pop hl
	jr 5$
6$:	ld (_chan), a
	call close0
	xor a			; like LIST it ends the program
	jp _error
_s_csave_::
	call getname
	xor a
	ld (dev), a
	HAVE COMMA
	call nz, _baud
	ld hl, #_zero
	ld bc, #7
	call zero
	call close0
	ld a, #0xD3
	call tapehead
	xor a
	call tapon
	call prog
	call twr
	ld hl, #_zero
	ld de, #7
	call twr
	BIO 0xF0
	ret
; BSAVE "name", from, to [, start] [,S]
_s_bsave_::
	call onename
	NEED COMMA
	call _evu
	ld (bh), de
	ld (bh + 4), de
	NEED COMMA
	call _evu
	ld (bh + 2), de
	xor a
	ld (sm), a
1$:	HAVE COMMA
	jr z, 3$
	CH
	cp #'S'
	jr nz, 2$
	inc hl
	ld (_tp), hl
	ld (sm), a
	jr 1$
2$:	call _evu
	ld (bh + 4), de
	jr 1$
3$:	ld hl, (bh + 2)
	ld de, (bh)
	or a
	sbc hl, de
	jp c, _fc
	ld a, (dev)
	cp #2
	jp nc, e61
	call close0
	ld a, (dev)
	or a
	jr nz, 4$
	ld a, #0xD0
	call tapehead
	xor a
	call tapon
	xor a
	call fresh
	jr 5$
4$:	xor a
	ld bc, #10
	call open
	ld a, #0xFE
	call putb
5$:	ld hl, #bh
	ld de, #6
	call wrn
	ld a, (sm)
	or a
	jr nz, 6$
	call bhlen
	call wrn
	jr 8$
6$:	ld hl, (bh)
7$:	push hl
	call _vget
	ld (bb), a
	ld hl, #bb
	ld de, #1
	call wrn
	pop hl
	ld de, (bh + 2)
	call cphd
	inc hl
	jr nz, 7$
8$:	ld a, (dev)
	or a
	jp nz, close0
	BIO 0xF0
	ret
; HL = the start, DE = the length
bhlen:	ld hl, (bh + 2)
	ld de, (bh)
	or a
	sbc hl, de
	inc hl
	ex de, hl
	ret
; the rest of a binary file; A = 1: with ,R
loadbin: ld (sm), a
	ld a, (dev)
	or a
	jr nz, 1$
	BIO 0xE1
	xor a
	call fresh
1$:	ld hl, #bh
	ld de, #6
	call rd19
	ld hl, #0
	ld (boff), hl
	xor a
	ld (sm + 1), a
2$:	HAVE COMMA
	jr z, 5$
	CH
	inc hl
	cp #'R'
	jr nz, 3$
	ld (_tp), hl
	ld (sm), a
	jr 2$
3$:	cp #'S'
	jr nz, 4$
	ld (_tp), hl
	ld (sm + 1), a
	jr 2$
4$:	call _evu
	ld (boff), de
	jr 2$
5$:	xor a
	call sel
	call bhlen
	ld bc, (boff)
	add hl, bc
	ld a, (sm + 1)
	or a
	jr nz, 6$
	call rd19
	jr 9$
6$:	ld a, d			; to the video memory: HL = the place, DE = how many
	or e
	jr z, 9$
	push hl
	push de
	ld a, (dev)
	or a
	jr nz, 7$
	ld hl, #bb
	ld de, #1
	call rdn
	pop de
	pop hl
	jr c, 9$
	ld a, (bb)
	push hl
	push de
	call vputa
	pop de
	pop hl
	inc hl
	dec de
	jr 6$
7$:	ld a, h			; not over a border of 16 KB
	and #0x3F
	ld b, a
	ld c, l
	ld hl, #0x4000
	or a
	sbc hl, bc
	ld b, d
	ld c, e
	call min
	ld b, h
	ld c, l
	call chunk
	pop hl
	pop de
	jr z, 9$
	or a
	sbc hl, bc
	push hl
	push de
	push bc
	ex de, hl
	ld de, (cp)
	call vwrite
	pop bc
	pop hl
	add hl, bc
	pop de
	jr 6$
9$:	ld a, (dev)
	or a
	jr z, 10$
	call close0
	jr 11$
10$:	BIO 0xE7
11$:	ld hl, (bh + 4)
	ld de, (boff)
	add hl, de
	ld (0xFCBF), hl
	ld a, (sm)
	or a
	ret z
	jp _ucall
_s_bload_::
	call onename
	call close0
	ld a, (dev)
	dec a
	jr z, 2$
1$:	call tapefind
	cp #0xD0
	jr z, 3$
	ld a, (len83)
	or a
	jr z, 1$
	jp e61
2$:	call openrd
	call rdn
	jp c, e61
	ld a, (bb)
	cp #0xFE
	jp nz, e61
3$:	xor a
	jp loadbin
; opens file 0 for its bytes; HL, DE: the first of them goes to bb
openrd:	xor a
	ld bc, #9
	call open
	ld hl, #bb
	ld de, #1
	ret
autoexec: .ascii "AUTOEXECBAS"
; the end of the program is at HL
setend:	xor a
	ld (hl), a
	inc hl
	ld (hl), a
	inc hl
	ld (VARTAB), hl
	ld (ARYTAB), hl
	ld (STREND), hl
	ret
; u8 loadprog(void): the program whose name is the next expression; without one: the first of the tape, AUTOEXEC.BAS of the disk.
; 0 = that was machine code, 1 = the program is there, 2 = it is a text: file 0 is open
_loadprog_::
	call eos
	jr z, 1$
	call getname
	ld a, (dev)
	dec a
	jr nz, 3$
	call isname
	jr 3$
1$:	xor a
	ld (drive), a
	ld (len83), a
	ld a, (DISK)
	or a
	jr z, 2$
	ld a, #1
2$:	ld (dev), a
	ld hl, #autoexec
	ld de, #name
	ld bc, #11
	ldir
3$:	xor a
	ld (_loadr), a
	ld hl, #_onlytext
	ld b, (hl)
	ld (hl), a
	push bc
	ld hl, (_tp)
	push hl
	HAVE COMMA
	jr z, 4$
	CH
	cp #'R'
	jr nz, 4$
	pop de
	inc hl
	push hl
	ld (_loadr), a
4$:	pop hl
	ld (_tp), hl
	ld a, (dev)
	cp #2
	jp nc, e61
	ld a, (_loadr)
	or a
	jr z, 5$
	call close0
	jr 6$
5$:	call _closeall_
6$:	ld a, (dev)
	or a
	jr z, 9$
	call openrd
	call rd55
	pop bc			; B = 1: only a text
	ld a, (bb)
	cp #0xFE
	jr c, 8$
	dec b
	jp z, e61
	inc a
	jr nz, 10$
	ld hl, (SIZE)
	dec hl
	push hl
	ld hl, (PROG)
	push hl
	call setend
	ld hl, (SIZE)
	ld de, #0x7001
	or a
	sbc hl, de
	jp nc, e7
	ld hl, (SIZE + 2)
	ld a, h
	or l
	jp nz, e7
	pop de
	pop bc
	push bc
	push de
	ld hl, (STRBOT)
	or a
	sbc hl, de
	jp c, e7
	sbc hl, bc
	jp c, e7
	ld de, #62
	sbc hl, de
	jp c, e7
	pop hl
	pop de
	push hl
	push de
	call rdn
	call close0
	pop hl
	pop de
	add hl, de
	ld (STREND), hl		; fetch() in stmt.s looks for the lines
	ld a, #1
	ret
8$:	ld hl, #0
	ld (POS), hl
	ld (POS + 2), hl
	ld a, #2
	ret
9$:	call tapefind
	pop bc
	push bc
	cp #0xEA
	jr z, 11$
	dec b
	jr z, 9$
	cp #0xD0
	jr nz, 11$
	pop bc
10$:	ld a, #1
	call loadbin
	xor a
	ret
11$:	pop bc
	push af
	xor a
	call fresh
	pop af
	cp #0xEA
	jr nz, 12$
	ld hl, (SECBUF)
	ld a, h
	or l
	jp z, e7
	ld a, #1
	ld (MODE), a
	ld hl, #OPENED
	set 0, (hl)
	inc a
	ret
12$:	BIO 0xE1
	ld hl, (PROG)
	ld (np), hl		; the line, the address of it when the program was saved
	call setend
	ld hl, #0
	ld (boff), hl
13$:	ld hl, #bh
	ld de, #2
	call rdn
	jr c, 18$
	ld hl, (bh)
	ld a, h
	or l
	jr z, 18$
	ld de, (boff)
	ld a, d
	or e
	jr nz, 15$
	ld d, h
	ld e, #1
	ld bc, #0x8002
	sbc hl, bc
	jr c, 15$
	ld bc, #0x8120 - 0x8002
	sbc hl, bc
	jr nc, 15$
	ld d, #0x80
15$:	ld hl, (bh)
	ld (boff), hl
	or a
	sbc hl, de		; HL = the length of the line
	ld a, h
	or a
	jr nz, 16$
	ld a, l
	cp #5
	jp c, e19
16$:	ld de, #301
	or a
	sbc hl, de
	jp nc, e19
	add hl, de
	push hl
	ld de, (np)
	add hl, de
	ld (bh + 2), hl		; the next line
	ld de, #80
	add hl, de
	ld de, (STRBOT)
	or a
	sbc hl, de
	jr c, 17$
	jp nz, e7
17$:	pop de
	dec de
	dec de
	ld hl, (np)
	inc hl
	inc hl
	call rd19
	ld hl, (np)
	ld de, (bh + 2)
	ld (np), de
	ld (hl), e
	inc hl
	ld (hl), d
	ex de, hl
	call setend
	jp 13$
18$:	BIO 0xE7
	ld a, #1
	ret

; ---- the disk as a whole ----
_s_files_::
	call needdisk
	call endq
	jr z, 1$
	call getname
	call isdsk
	ld a, (_a + 3)
	or a
	jp z, e56
	jr 2$
1$:	xor a
	ld (drive), a
	ld (len83), a
2$:	ld a, (len83)
	or a
	jr nz, 4$
	ld hl, #name
	ld b, #11
3$:	ld (hl), #'?'
	inc hl
	djnz 3$
4$:	xor a
	ld (sm), a
	call dirfind
	jp z, e53
5$:	push hl
	ld a, (_chan)
	or a
	jr nz, 7$
	ld hl, #TTY
	ld a, (sm)
	or a
	jr z, 6$
	ld a, (CSRX)
	add a, #11
	ld hl, #LINLEN
	cp (hl)
	jr c, 7$
	ld a, #1
	jr 61$
6$:	ld a, (hl)
61$:	or a
	call nz, _nl
7$:	pop hl
	ld b, #0
8$:	ld a, b
	cp #8
	jr nz, 9$
	ld a, (hl)
	cp #' '
	jr z, 81$
	ld a, #'.'
81$:	call outk
9$:	ld a, (hl)
	call outk
	inc hl
	inc b
	ld a, b
	cp #11
	jr nz, 8$
	ld (sm), a
	ld a, #' '
	call outk
	ld a, (_chan)
	or a
	call nz, _nl
	call nextfit
	jr nz, 5$
	ret
outk:	push hl
	push bc
	call _out
	pop bc
	pop hl
	ret
_s_kill_::
	call dname
	call dirfind
	jp z, e53
1$:	push hl
	call notuse
	pop hl
	push hl
	ld de, #11
	add hl, de
	bit 0, (hl)
	ld a, #68
	jp nz, _error
	ld de, #15
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	pop hl
	push de
	ld (hl), #0xE5
	call wrds
	pop hl
	call freechain
	call nextfit
	jr nz, 1$
	jp flushfat
; 11 letters: name <-> HL; name = (HL); to = name
swapname: ld de, #name
	ld b, #11
1$:	ld c, (hl)
	ld a, (de)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc de
	djnz 1$
	ret
getnp:	ld hl, (np)
setname: ld de, #name
	jr copy11
keepto:	ld hl, #name
	ld de, #to
copy11:	ld bc, #11
	ldir
	ret
; the names that fit, one after the other in the free memory, np = behind them, cnt = how many; then np = the first
names:	call dirfind
	jp z, e53
	ld de, (STREND)
	ld (np), de
	xor a
	ld (cnt), a
1$:	push hl
	ld hl, (np)
	ld de, (STREND)
	or a
	sbc hl, de
	ld de, #700
	add hl, de
	call _room
	pop hl
	ld de, (np)
	call copy11
	ld (np), de
	ld hl, #cnt
	inc (hl)
	call nextfit
	jr nz, 1$
	ld hl, (np)
	ld (cbuf), hl
	ld hl, (STREND)
	ld (np), hl
	ret
; name = the name for that at np: ? stands for the same letter
newname: ld hl, #to
	call setname
	ld hl, #name
	ld de, (np)
	ld b, #11
1$:	ld a, (hl)
	cp #'?'
	jr nz, 2$
	ld a, (de)
	ld (hl), a
2$:	inc hl
	inc de
	djnz 1$
	ret
; the next name; Z = there is none
nextnp:	ld hl, (np)
	ld de, #11
	add hl, de
	ld (np), hl
	ld hl, #cnt
	dec (hl)
	ret
; NAME "old" AS "new"
_s_name_::
	call dname
	call keepto
	ld a, (drive)
	push af
	NEED 0x41
	NEED 0x53
	call getname
	call isdsk
	pop bc
	ld a, (drive)
	cp b
	ld a, #71
	jp nz, _error
	call isname
	ld hl, #to
	call swapname
	call names
1$:	call getnp
	call dirfind
	call notuse
	call newname
	call dirfind
	ld a, #65
	jp nz, _error
	ld hl, (np)
	call swapname
	call dirfind
	ex de, hl
	ld hl, (np)
	call copy11
	call wrds
	call nextnp
	jr nz, 1$
	ret
; a picture into a file: its width and height, then the points as in an array. C = the mode
picopen: ld a, (MAXF)
	cp #15
	jp z, e67
	ld a, (dev)
	dec a
	jr z, 1$
	ld a, (DISK)
	or a
	jp z, e56
	jp e62
1$:	push bc
	call close0
	pop bc
	set 3, c
	ld b, #0
	xor a
	jp open
_picsave_::
	call onename
	ld c, #2
	call picopen
	ld hl, (STREND)
	ld de, #4
	call wrn
	call pich
1$:	ld a, #1
	call _picrow
	push de
	call picbuf
	call wrn
	pop de
	call picback
	jr nz, 1$
	call picn
	or a
	jr z, 2$
	call picbuf
	ld de, #1
	call wrn
2$:	jp close0
; np = the height
pich:	ld hl, (STREND)
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld (np), de
	ret
; HL = the row in the memory. Keeps DE
picbuf:	ld hl, (STREND)
	ld bc, #32
	add hl, bc
	ret
; A = the half byte that is left
picn:	ld hl, (STREND)
	ld bc, #11
	add hl, bc
	ld a, (hl)
	ret
; the row had DE bytes: what is behind them begins the next one; Z = that was the last
picback: call picbuf
	push hl
	add hl, de
	ld a, (hl)
	pop hl
	ld (hl), a
	ld hl, (np)
	dec hl
	ld (np), hl
	ld a, h
	or l
	ret
_picarr_::
	call onename
	ld c, #2
	call picopen
	ld hl, (_pica)
	ld de, (_picn)
	call wrn
	jp close0
picload: push af
	ld hl, #600
	call _room
	pop af
	call _pictarget
	ld (cnt), a
	ld c, #1
	call picopen
	ld hl, (STREND)
	push hl
	ld de, #4
	call rd55
	pop hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	dec de
	ld a, d
	cp #2
	jp nc, _fc
	call pich
1$:	ld hl, (STREND)
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, (cnt)
	call mul8
	push hl
	call picn
	pop hl
	ld e, a
	add a, #7
	ld c, a
	ld b, #0
	add hl, bc
	ld b, #3
2$:	srl h
	rr l
	djnz 2$
	ld a, e
	or a
	jr z, 3$
	dec hl
	ld a, #1
3$:	ex de, hl
	call picbuf
	ld c, a
	add hl, bc		; (B = 0)
	call rd55
	xor a
	call _picrow
	call picback
	jr nz, 1$
	jp close0
_s_copy_::
	ld a, (MAXF)
	cp #15
	jp z, e67
	call getname
	HAVE COMMA
	ld c, #0
	jr z, 1$
	EVB
	or #0x80
	ld c, a
1$:	push bc			; C = the direction, + 128
	CH
	cp #0xD9
	jr nz, 6$
	push hl
2$:	inc hl
	ld a, (hl)
	cp #' '
	jr z, 2$
	cp #LP
	jr nz, 3$
	ld (_tp), hl
	pop de
	pop bc
	ld a, c
	and #0x7F
	jp picload
3$:	pop hl
	pop bc
	push bc
	push hl
	ld a, c
	or a
	jr nz, 5$
	inc hl
	ld (_tp), hl
	call _arrname
	or a
	jr z, 5$
	pop hl
	pop bc
	call _arrayof
	ld c, #1
	call picopen
	call left		; (from its start on)
	ld bc, (_picn)
	ld a, h
	or l
	jr nz, 4$
	ex de, hl
	call min
	ld b, h
	ld c, l
4$:	ld d, b
	ld e, c
	ld hl, (_pica)
	call rdn
	jp close0
5$:	pop hl
	ld (_tp), hl
6$:	pop bc
	ld a, c
	or a
	jp nz, _syn
	call needdisk
	ld a, (dev)
	push af
	dec a
	jr nz, 7$
	call isname
7$:	call keepto
	ld a, (drive)
	ld (ct), a
	NEED 0xD9
	call getname
	pop af
	dec a
	jp nz, e62
	call isdsk
	ld a, (len83)
	or a
	ld hl, #to		; "B:"
	call z, setname
	call quests
	jr z, 8$
	call dirfind
	jr z, 8$
	call notuse
8$:	ld hl, #to
	call swapname
	ld a, (drive)
	ld (cd), a
	ld a, (ct)
	ld (drive), a
	call names
9$:	call getnp
	ld a, (ct)
	ld (drive), a
	call dirfind
	push hl
	call notuse
	pop hl
	ld de, #22
	add hl, de
	ld de, #cdate
	ld bc, #4
	ldir
	call close0
	ld a, #15
	call close
	call openrd
	call newname
	ld hl, #drive
	ld a, (cd)
	ld (hl), a
	ld a, (ct)
	cp (hl)
	jr nz, 11$
	ld hl, (np)
	ld de, #name
	ld b, #11
10$:	ld a, (de)
	cp (hl)
	jr nz, 11$
	inc hl
	inc de
	djnz 10$
	jp _fc
11$:	call dirfind
	jr z, 12$
	call notuse
12$:	ld a, #15
	ld bc, #10
	call open
13$:	xor a			; 512 bytes at a time through the free memory
	call sel
	call atend
	jr c, 15$
	ld bc, #512
	ld a, h
	or l
	jr nz, 14$
	ex de, hl
	call min
	ld b, h
	ld c, l
14$:	push bc
	ld d, b
	ld e, c
	ld hl, (cbuf)
	call rdn
	ld a, #15
	call sel
	pop de
	ld hl, (cbuf)
	call wrn
	jr 13$
15$:	ld a, #15
	call close
	call close0
	call dirfind		; a copy is as old as the file
	ld de, #22
	add hl, de
	ex de, hl
	ld hl, #cdate
	ld bc, #4
	ldir
	call wrds
	call nextnp
	jp nz, 9$
	ret
; void dski(u8 write): DSKI$(drive, sector), DSKO$ drive, sector. The data are at the address in F351h; drive 1 = A:, 0 = the usual one
_dski_::
	ld (wr), a
	or a
	jr nz, 1$
	NEED LP
1$:	EVB
	push af
	NEED COMMA
	call _evu
	push de
	ld a, (wr)
	or a
	jr nz, 2$
	NEED RP
2$:	call needdisk
	call drives
	pop de
	pop bc
	cp b
	jp c, e62
	ld a, b
	or a
	jr z, 3$
	dec a
3$:	push af
	push de
	call selsys
	ld a, (wr)
	or a
	jr z, 4$
	ld hl, (0xF351)
	ld de, (SECBUF)
	call 6$
4$:	pop de
	pop bc
	ld a, (wr)
	rrca
	or b
	call _rawsec_
	ld a, (wr)
	or a
	ret nz
	ld (_a + 3), a
	ld a, #3
	ld (_a), a
	ld hl, (SECBUF)
	ld de, (0xF351)
6$:	call cphd
	ret z
	ld bc, #512
	ldir
	ret
