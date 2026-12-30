; The disk functions of MSX-DOS 1 for machine code (F37Dh), written from their published description and from what they answer on an original, the decision
; whether a disk starts with its first sector, and programs of MSX-DOS (NAME.COM) without MSX-DOS. It works on sectors only and knows nothing of the
; files of BASIC (file.s)
	.module dos
	.include "m.inc"
	.globl up, entad, cphd, geom, geom1, geom2, _on, _ra, _raf, _rbc, _rde, _rhl, _bios, _phydio, _dossync, _stamp, _bootgo, mul8, div8, div16
SECBUF	= 0xFFA3
LINE	= 0xF55E
; what is known while a function runs, in the room for arithmetic
FCB	= 0xF806		; 0 the drive, 1 the name, 12 the block, 14 the size of a record, 15 the records, 16 the size, 20 the date, the time, 24, 26 the first cluster,
				; 28 the one that was used last, 30 its number, 32 the record, 33 that of the functions 21h-28h
SIZE	= FCB + 16
DHAVE	= FCB + 37		; the sector in the buffer, FFFFh = none
DRV	= FCB + 39
DGEO	= FCB + 40		; as FAT0 ... NCLUS of file.s
DFAT	= DGEO
DNF	= DGEO + 1		; FATs, their sectors, the sectors of the folder, of a cluster
DFS	= DGEO + 2
DDIR	= DGEO + 3
DDN	= DGEO + 5
DDAT	= DGEO + 6
DCL	= DGEO + 8
DNCL	= DGEO + 9
DBAD	= FCB + 51		; an error
DBOOT	= FCB + 52		; under a loader
	.area _DATA
_dta::	.ds 2			; the address for data
sfcb:	.ds 2			; the search: its FCB, the next entry
sidx:	.ds 2
fn:	.ds 1
fb:	.ds 2			; the FCB of the caller, how much of it goes back
keep:	.ds 1
sadd:	.ds 1			; seek
sk:	.ds 2
xw:	.ds 1			; xfer: 1 = write, the memory, how many, so many were done, so many in this sector, the place
xmem:	.ds 2
xn:	.ds 2
xdone:	.ds 2
xk:	.ds 2
xpos:	.ds 4
tb:	.ds 4
rn:	.ds 2			; records: how many, their size, all bytes, the first
rz:	.ds 2
all:	.ds 2
rec:	.ds 5
old	= rn
new:	.ds 11
	.area _CODE2

; BC bytes from DE to HL, one side is the memory of the caller: under a loader it may lie in pages 0 and 1, too (boot.s)
uc:	ld a, b
	or c
	ret z
	ld a, (DBOOT)
	or a
	jr nz, 1$
	ex de, hl
	ldir
	ret
1$:	ld (_on), bc
	jp 0xEF43
; A = the byte of the caller at HL; the byte A goes there. Keeps HL
ucget:	push hl
	ex de, hl
	ld hl, #tb
	ld bc, #1
	call uc
	pop hl
	ld a, (tb)
	ret
ucput:	push hl
	ld (tb), a
	ld de, #tb
	ld bc, #1
	call uc
	pop hl
	ret
isbad:	ld a, (DBAD)
	or a
	ret
; sector DE into the buffer, NZ = there was an error
rd:	ld hl, (DHAVE)
	or a
	sbc hl, de
	jr z, isbad
	ld h, #0
	jr rdwr
; the sector at hand was changed
dirwr:	ld de, (DHAVE)
wr:	ld h, #1
rdwr:	ld (DHAVE), de
	ld a, (DRV)
	ld l, a
	ld (_rbc), hl
	ex de, hl
	ld de, (SECBUF)
	call _phydio
	or a
	jr z, isbad
	ld a, #1
	ld (DBAD), a
none:	ld hl, #0xFFFF
	ld (DHAVE), hl
	or a
	ret
mount:	ld de, #0
	call rd
	ld ix, (SECBUF)
	ld iy, #DGEO
	call geom
	jp nc, geom2
	ld de, #1
	call rd
	ld a, 0 (ix)
	cp #0xF8
	jr c, 1$
	ld a, 1 (ix)
	inc a
	jr z, 2$
1$:	ld a, #1
	ld (DBAD), a
2$:	ld iy, #DGEO
	jp geom1

; ---- the FAT ----
; HL = a place in it -> DE = the sector
fsec:	ld e, h
	srl e
	ld a, (DFAT)
	add a, e
	ld e, a
	ld d, #0
	ret
fplace:	ld a, h
	and #1
	ld h, a
	ld de, (SECBUF)
	add hl, de
	ret
fget:	call fsec
	push hl
	call rd
	pop hl
	call fplace
	ld a, (hl)
	ret
fput:	push af
	call fsec
	push hl
	push de
	call rd
	pop de
	pop hl
	jr nz, 2$
	push de
	call fplace
	pop de
	pop af
	ld (hl), a
	ld a, (DNF)
	dec a
	jr z, 1$
	push de
	ld a, (DFS)
	add a, e
	ld e, a
	call wr
	pop de
1$:	jp wr
2$:	pop af
	ret
; HL = a cluster -> its place. Keeps DE
foff:	push de
	ld d, h
	ld e, l
	srl h
	rr l
	add hl, de
	pop de
	ret
; the entry of the cluster HL -> HL
fat:	push hl
	call foff
	push hl
	call fget
	pop hl
	push af
	inc hl
	call fget
	ld h, a
	pop af
	ld l, a
	pop de
	bit 0, e
	jr z, 2$
	ld a, #4
1$:	srl h
	rr l
	dec a
	jr nz, 1$
2$:	ld a, h
	and #15
	ld h, a
	ret
; the entry of the cluster HL = DE
fset:	ld a, l
	rra
	push af
	call foff
	pop af
	jr c, 1$
	push de
	push hl
	ld a, e
	call fput
	pop hl
	inc hl
	push hl
	call fget
	pop hl
	pop de
	and #0xF0
	or d
	jr fput
1$:	ex de, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ex de, hl
	push de
	push hl
	push de
	push hl
	call fget
	pop hl
	pop de
	and #15
	or e
	call fput
	pop hl
	pop de
	inc hl
	ld a, d
	jp fput
; carry = HL is a cluster
good:	ld a, h
	or a
	jr nz, 1$
	ld a, l
	cp #2
	ccf
	ret nc
1$:	ld de, (DNCL)
	call cphd
	ret
; a new cluster behind the cluster HL -> HL; Z = the disk is full
grow:	push hl
	ld hl, #2
1$:	call good
	jr nc, 3$
	call isbad
	jr nz, 3$
	push hl
	call fat
	ld a, h
	or l
	pop hl
	jr z, 2$
	inc hl
	jr 1$
2$:	push hl
	ld de, #0xFFF
	call fset
	pop de
	pop hl
	push de
	ld a, h
	or l
	call nz, fset
	pop hl
	or #1
	ret
3$:	pop hl
	xor a
	ret
drop:	ld bc, (DNCL)
1$:	call good
	ret nc
	call isbad
	ret nz
	ld a, b
	or c
	ret z
	dec bc
	push bc
	push hl
	call fat
	ex (sp), hl
	ld de, #0
	call fset
	pop hl
	pop bc
	jr 1$
; the cluster number HL of the file -> HL, Z = there is none; A = 1: the file grows
seek:	ld (sadd), a
	ld (sk), hl
	ld hl, (FCB + 28)
	call good
	jr nc, 1$
	ld de, (FCB + 30)
	push hl
	ld hl, (sk)
	or a
	sbc hl, de
	pop hl
	jr nc, 3$
1$:	ld hl, (FCB + 26)
	call good
	jr c, 2$
	ld hl, #0
	call more
	ret z
	ld (FCB + 26), hl
2$:	ld de, #0
3$:	push hl
	ld hl, (sk)
	or a
	sbc hl, de
	pop hl
	jr z, 5$
	push de
	push hl
	call fat
	call good
	pop de
	jr c, 4$
	ex de, hl
	call more
	jr z, 6$
4$:	pop de
	inc de
	jr 3$
5$:	ld (FCB + 28), hl
	ld (FCB + 30), de
	or #1
	ret
6$:	pop de
	ret
more:	ld a, (sadd)
	or a
	ret z
	jp grow

; ---- the bytes of a file ----
; HL:DE = what is left of it; carry = nothing
xleft:	ld hl, (SIZE)
	ld de, (xpos)
	or a
	sbc hl, de
	push hl
	ld hl, (SIZE + 2)
	ld de, (xpos + 2)
	sbc hl, de
	pop de
	ret
; DE bytes of the file at xpos, from (A = 1) or to the memory at HL -> HL = how many were done
xfer:	ld (xw), a
	ld (xmem), hl
	ld (xn), de
	ld hl, #0
	ld (xdone), hl
	or a
	jr nz, 1$
	call xleft
	jp c, 9$
	ld a, h
	or l
	jr nz, 1$
	ld hl, (xn)
	call min
	ld (xn), hl
1$:	ld hl, (xn)
	ld a, h
	or l
	jp z, 9$
	ld hl, (xpos)
	ld a, h
	and #1
	ld d, a
	ld e, l
	ld hl, #512
	or a
	sbc hl, de
	ld de, (xn)
	call min
	ld (xk), hl
	ld hl, (xpos + 1)
	srl h
	rr l
	ld a, (DCL)
	ld c, a
	call div8
	push af
	ld a, (xw)
	call seek
	pop bc
	jp z, 9$
	push bc
	dec hl
	dec hl
	ex de, hl
	ld a, (DCL)
	call mul8
	pop af
	ld e, a
	ld d, #0
	add hl, de
	ld de, (DDAT)
	add hl, de
	ex de, hl
	call isbad
	jr nz, 9$
	ld a, (xw)
	or a
	jr z, 3$
	push de
	ld a, (xk + 1)
	cp #2
	call nz, rd
	ld hl, (xpos)
	call fplace
	ld de, (xmem)
	ld bc, (xk)
	call uc
	pop de
	call wr
	call 4$
	call xleft
	jr nc, 2$
	call setsize
2$:	ld hl, #FCB + 24
	res 6, (hl)
	jp 1$
3$:	call rd
	jr nz, 9$
	ld hl, (xpos)
	call fplace
	ex de, hl
	ld hl, (xmem)
	ld bc, (xk)
	call uc
	call 4$
	jp 1$
4$:	ld bc, (xk)
	ld hl, (xmem)
	add hl, bc
	ld (xmem), hl
	ld hl, (xdone)
	add hl, bc
	ld (xdone), hl
	ld hl, (xn)
	or a
	sbc hl, bc
	ld (xn), hl
	ld hl, (xpos)
	add hl, bc
	ld (xpos), hl
	ret nc
	ld hl, (xpos + 2)
	inc hl
	ld (xpos + 2), hl
	ret
9$:	ld hl, (xdone)
	ret
min:	call cphd
	ret c
	ex de, hl
	ret
setsize: ld hl, #xpos
	ld de, #SIZE
	ld bc, #4
	ldir
	ret

; ---- the folder ----
; entry HL -> its place in the buffer
entry:	ld a, l
	and #15
	push af
	ld b, #4
1$:	srl h
	rr l
	djnz 1$
	ld de, (DDIR)
	add hl, de
	ex de, hl
	call rd
	pop af
	jp entad
; carry = HL is an entry of the folder
inside:	push hl
	ld a, (DDN)
	ld l, a
	ld h, #0
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ex de, hl
	pop hl
	call cphd
	ret
; the first entry from HL on with the name of the FCB: carry = HL
find0:	ld hl, #0
find:	call inside
	ret nc
	call isbad
	ret nz
	push hl
	call entry
	ld a, (hl)
	or a
	jr z, 5$
	cp #0xE5
	jr z, 4$
	push hl
	ld de, #11
	add hl, de
	ld a, (hl)
	pop hl
	and #0x18
	jr nz, 4$
	ld de, #FCB + 1
	ld b, #11
2$:	ld a, (de)
	cp #'?'
	jr z, 3$
	cp (hl)
	jr nz, 4$
3$:	inc de
	inc hl
	djnz 2$
	pop hl
	scf
	ret
4$:	pop hl
	inc hl
	jr find
5$:	pop hl
	ret
; 11 letters at HL
upper:	ld b, #11
1$:	ld a, (hl)
	call up
	ld (hl), a
	inc hl
	djnz 1$
	ret
; the FCB gets what the entry HL says
opened:	push hl
	call entry
	ld de, #22
	add hl, de
	ld de, #FCB + 22
	ld bc, #4 + 6
	ldi
	ldi
	ld de, #FCB + 20
	ldi
	ldi
	ld de, #FCB + 28
	push hl
	ldi
	ldi
	pop hl
	ld de, #FCB + 26
	ldi
	ldi
	ld de, #FCB + 16
	ld c, #4
	ldir
	pop hl
	ld h, l
	ld l, #0x40
	ld (FCB + 24), hl
	xor a
	ld (FCB + 12), a
	ld (FCB + 14), a
	ld h, a
	ld l, a
	ld (FCB + 30), hl
	ld de, (SIZE + 2)	; the records, up to 128
	ld a, d
	or e
	ld a, #128
	jr nz, 1$
	ld hl, (SIZE)
	ld de, #127
	add hl, de
	jr c, 1$
	add hl, hl
	jr c, 1$
	cp h
	jr c, 1$
	ld a, h
1$:	ld (FCB + 15), a
	ret
closed:	ld a, (FCB + 24)
	and #0x40
	ld a, #0
	ret nz
	call find0
	ld a, #0xFF
	ret nc
	call entry
	push hl
	ld de, #26
	add hl, de
	ex de, hl
	ld hl, #FCB + 26
	ldi
	ldi
	ld hl, #SIZE
	ld bc, #4
	ldir
	jr stampit
; the entry on the stack gets the time
newent:	push hl
stampit: pop hl
	ld de, #22
	add hl, de
	call _stamp
	call dirwr
	xor a
	ret
; Z = there is a ? in the name
create:	ld hl, #FCB + 1
	ld bc, #11
	ld a, #'?'
	cpir
	jr z, 3$
	call find0
	jr nc, 1$
	push hl
	call entry
	ld de, #11
	add hl, de
	bit 0, (hl)
	ld de, #15
	add hl, de
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	pop de
	jr nz, 3$
	push de
	call drop
	jr 4$
1$:	ld hl, #0
2$:	call inside
	jr nc, 3$
	call isbad
	jr nz, 3$
	push hl
	call entry
	ld a, (hl)
	or a
	jr z, 4$
	cp #0xE5
	jr z, 4$
	pop hl
	inc hl
	jr 2$
3$:	ld a, #0xFF
	ret
4$:	pop hl
	push hl
	call entry
	push hl
	ld b, #32
	xor a
5$:	ld (hl), a
	inc hl
	djnz 5$
	pop de
	push de
	call getname
	pop hl
	call newent
	pop hl
	call opened
	xor a
	ret
getname: ld hl, #FCB + 1
copy11:	ld bc, #11
	ldir
	ret
rename:	ld de, #old
	call getname
	ld hl, #FCB + 17
	call upper
	ld a, #0xFF
	ld (tb), a
	ld hl, #0
1$:	call find
	ld a, (tb)
	ret nc
	push hl
	call entry
	ld de, #new
	ld ix, #FCB + 17
	ld b, #11
2$:	ld a, 0 (ix)
	cp #'?'
	jr nz, 3$
	ld a, (hl)
3$:	ld (de), a
	inc hl
	inc de
	inc ix
	djnz 2$
	ld hl, #new
	ld de, #FCB + 1
	call copy11
	call find0
	push af
	ld hl, #old
	ld de, #FCB + 1
	call copy11
	pop af
	pop hl
	ld a, #0xFF
	ret c
	push hl
	call entry
	ex de, hl
	ld hl, #new
	call copy11
	call dirwr
	xor a
	ld (tb), a
	pop hl
	inc hl
	jr 1$
; the file ends at xpos
resize:	ld hl, (xpos)
	ld a, h
	and #1
	or l
	ld hl, (xpos + 1)
	srl h
	rr l
	or a
	jr z, 1$
	inc hl
1$:	ld a, (DCL)
	ld c, a
	dec a
	ld e, a
	ld d, #0
	add hl, de
	call div8
	ld de, #0
	ld (FCB + 28), de
	ld a, h
	or l
	jr nz, 2$
	ld hl, (FCB + 26)
	ld (FCB + 26), de
	call drop
	jr 3$
2$:	dec hl
	ld a, #1
	call seek
	ret z
	push hl
	call fat
	call good
	pop de
	jr nc, 3$
	push hl
	ex de, hl
	ld de, #0xFFF
	call fset
	pop hl
	call drop
3$:	ld hl, #FCB + 24
	res 6, (hl)
	jp setsize

; ---- what needs no FCB ----
key:	ld hl, #0x9F
	call _bios
	ld a, (_raf + 1)
	ret
put:	ld (_ra), a
	ld hl, #0xA2
	jp _bios
; NZ = a key waits
waits:	ld hl, #0x9C
	call _bios
	ld a, (_raf)
	cpl
	and #0x40
	ret
plain:	ld hl, #retn		; the answer is A
	push hl
	ld de, (_rde)
	dec a
	jr nz, 1$
	call key
	push af
	call put
	pop af
	ret
1$:	dec a
	jr nz, 2$
	ld a, e
	push af
	call put
	pop af
	ret
2$:	dec a
	jr nz, 3$
	ld a, #0x1A
	ret
3$:	sub #2
	jr nz, 4$
	ld a, e
	ld (_ra), a
	ld hl, #0xA5
	call _bios
	xor a
	ret
4$:	dec a
	jr nz, 6$
	ld a, e
	inc a
	jr z, 5$
	dec a
	call put
	xor a
	ret
5$:	call waits
	ret z
	jr key
6$:	dec a
	jr z, key
	dec a
	jr z, key
	dec a
	jr nz, 8$
	ex de, hl
7$:	call ucget
	cp #'$'
	ld a, #0
	ret z
	ld a, (tb)
	push hl
	call put
	pop hl
	inc hl
	jr 7$
8$:	dec a
	jr z, getline
	dec a
	jr nz, 9$
	call waits
	ret z
	ld a, #0xFF
	ret
9$:	dec a
	jr nz, 10$
	ld a, #0x22
	ret
10$:	sub #2
	jr nz, 11$
	ld a, #2
	ret
11$:	sub #0x18 - 0x0E
	jr nz, 12$
	ld a, #3
	ret
12$:	sub #2
	jr nz, 13$
	ld (_dta), de
	ret
13$:	sub #0x2A - 0x1A
	jp z, clock
	dec a
	dec a
	jp z, clock
	xor a			; it knows no such function: a program that asks for the version of MSX-DOS sees 0 in B
	ld l, a
	ld h, a
	ld (_rbc), hl
	ret
; ra, HL = A
retn:	ld (_ra), a
	ld l, a
	ld h, #0
	ld (_rhl), hl
	ret
; a line from the keyboard. D = the room, E = how many letters there are
getline: ex de, hl
	call ucget
	ld d, a
	ld e, #0
1$:	push de
	call key
	pop de
	cp #13
	jr z, 5$
	cp #8
	jr z, 2$
	cp #29
	jr z, 2$
	cp #127
	jr nz, 3$
2$:	ld a, e
	or a
	jr z, 1$
	dec e
	push de
	ld a, #8
	call put
	ld a, #' '
	call put
	ld a, #8
	jr 6$
3$:	cp #32
	jr c, 4$
	ld b, a
	ld a, e
	inc a
	jr z, 4$
	cp d
	jr nc, 4$
	push de
	push bc
	call 7$
	pop af
	call ucput
	pop de
	inc e
	push de
	ld a, (tb)
	jr 6$
4$:	push de
	ld a, #7
6$:	call put
	pop de
	jr 1$
5$:	push de
	push af
	call 7$
	pop af
	call ucput
	pop de
	ld hl, (_rde)
	inc hl
	ld a, e
	call ucput
	ld a, #13
	call put
	xor a
	ret
7$:	ld hl, (_rde)
	inc hl
	inc hl
	ld d, #0
	add hl, de
	ret
; 2Ah the date, 2Ch the time
clock:	pop hl
	ld hl, #tb
	call _stamp
	xor a
	ld (_ra), a
	ld a, (fn)
	cp #0x2A
	jr nz, 1$
	ld de, (tb + 2)		; year - 1980: 7 bits, month 4, day 5
	ld a, d
	srl a
	ld hl, #1980
	push de
	ld e, a
	ld d, #0
	add hl, de
	pop de
	ld a, e
	and #31
	ex de, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ex de, hl
	ld e, a
	ld a, d
	and #15
	jr 2$
1$:	ld de, (tb)		; hour 5 bits, minute 6, second / 2 5
	ld a, d
	rrca
	rrca
	rrca
	and #31
	ld h, a
	ld a, e
	and #31
	add a, a
	ex de, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld l, a
	ld a, h
	and #63
	ld e, a
	ld a, l
	ex de, hl
	ld e, #0
2$:	ld d, a
	ld (_rhl), hl
	ld (_rde), de
	ret

; ---- sectors: DE the first, H how many, L the drive; A = 1: write ----
sectors: ld (xw), a
	ld hl, (_rhl)
	ld a, l
	ld (DRV), a
	ld b, h
	ld hl, (_dta)
	ld de, (_rde)
1$:	ld a, b
	or a
	ret z
	call isbad
	ret nz
	push bc
	push hl
	push de
	ld bc, #512
	ld a, (xw)
	or a
	jr z, 2$
	ld de, (SECBUF)
	ex de, hl
	call uc
	pop de
	push de
	call wr
	jr 3$
2$:	call rd
	pop de
	pop hl
	push hl
	push de
	jr nz, 3$
	ld de, (SECBUF)
	ld bc, #512
	call uc
3$:	pop de
	inc de
	pop hl
	inc h
	inc h
	pop bc
	djnz 1$
	ret
; ---- records: 14h, 15h, 21h, 22h, 28h one of 128 bytes, 26h, 27h HL of them ----
records: ld c, #1
	cp #0x15
	jr z, 1$
	cp #0x22
	jr z, 1$
	cp #0x26
	jr z, 1$
	cp #0x28
	jr z, 1$
	dec c
1$:	ld b, a
	ld a, c
	ld (xw), a
	ld hl, #1
	ld (rn), hl
	ld l, #128
	ld (rz), hl
	ld a, b
	cp #0x20
	jr nc, 2$
	call blockrec
	ld (rec), hl
	ld hl, #0
	ld (rec + 2), hl
	jr 5$
2$:	ld hl, #FCB + 33
	ld de, #rec
	ld bc, #4
	ldir
	cp #0x26
	jr z, 3$
	cp #0x27
	jr z, 3$
	ld hl, (rec)
	ld a, l
	and #127
	ld (FCB + 32), a
	add hl, hl
	ld a, h
	ld (FCB + 12), a
	jr 4$
3$:	ld hl, (_rhl)
	ld (rn), hl
	ld hl, (FCB + 14)
	ld (rz), hl
	call small
	jr c, 5$
4$:	xor a
	ld (rec + 3), a
5$:	ld bc, (rz)
	ld a, b
	or c
	jr nz, 6$
	ld h, a
	ld l, a
	ld (_rhl), hl
	inc a
	ld (_ra), a
	ret
6$:	ld hl, #0		; xpos = the first record * its size
	ld d, h
	ld e, l
	ld a, #16
7$:	add hl, hl
	rl e
	rl d
	sla c
	rl b
	jr nc, 8$
	push bc
	ld bc, (rec)
	add hl, bc
	ex de, hl
	ld bc, (rec + 2)
	adc hl, bc
	ex de, hl
	pop bc
8$:	dec a
	jr nz, 7$
	ld (xpos), hl
	ld (xpos + 2), de
	ld hl, (rn)
	ld a, h
	or l
	jr nz, 9$
	ld a, (fn)
	cp #0x26
	jr nz, 9$
	call resize
	ld a, (DBAD)
	ld (_ra), a
	ret
9$:	ld bc, #0xFFFF		; no more than what does not run over the end of the memory
	ld de, (rz)
	call div16
	ld hl, (rn)
	or a
	sbc hl, bc
	add hl, bc
	jr nc, 10$
	ld b, h
	ld c, l
10$:	ld (rn), bc
	ld hl, #0
	ld a, #16
11$:	add hl, hl
	sla c
	rl b
	jr nc, 12$
	add hl, de
12$:	dec a
	jr nz, 11$
	ld (all), hl
	ld a, (fn)
	cp #0x28
	jr nz, 13$
	call xleft
	jr nc, 13$
	ld hl, #0
	ld (FCB + 28), hl
	ld (FCB + 30), hl
13$:	ld hl, (_dta)
	ld de, (all)
	ld a, (xw)
	call xfer
	ld b, h
	ld c, l
	ld de, (all)
	or a
	sbc hl, de
	ld a, #0
	rla
	ld (tb + 1), a		; 1 = not all
	push bc
	ld de, (rz)
	call div16
	pop de			; BC records, the rest HL, DE bytes
	ld a, h
	or l
	jr z, 15$
	ld a, (xw)
	or a
	jr nz, 15$
	inc bc
	push bc
	push de
	ex de, hl		; zeros up to the end of the record
	ld hl, (rz)
	or a
	sbc hl, de
	ld b, h
	ld c, l
	pop de
	ld hl, (_dta)
	add hl, de
14$:	push bc
	xor a
	call ucput
	pop bc
	inc hl
	dec bc
	ld a, b
	or c
	jr nz, 14$
	pop bc
	ld hl, (rz)
	ld de, (all)
	call cphd
	jr nz, 15$
	ld de, #128
	sbc hl, de
	jr nz, 15$
	xor a
	ld (tb + 1), a
15$:	ld a, (fn)
	cp #0x26
	jr z, 16$
	cp #0x27
	jr nz, 18$
16$:	ld (_rhl), bc
	ld hl, (rec)
	add hl, bc
	ld (FCB + 33), hl
	ld hl, (rec + 2)
	jr nc, 17$
	inc hl
17$:	ld a, l
	ld (FCB + 35), a
	call small
	ld a, h
	jr nc, 171$
	ld (FCB + 36), a
171$:	ld a, (tb + 1)
	ld (_ra), a
	ret
18$:	cp #0x20
	jr nc, 19$
	ld a, b
	or c
	jr z, 19$
	ld hl, #FCB + 32
	ld a, (hl)
	inc a
	and #127
	ld (hl), a
	jr nz, 19$
	ld hl, #FCB + 12
	inc (hl)
19$:	ld a, (tb + 1)
	jp retn
; carry = the records are smaller than 64 bytes: their number has 4 bytes. Keeps HL
small:	ld de, (rz)
	ld a, d
	or a
	ret nz
	ld a, e
	cp #64
	ret
; HL = the record of the block
blockrec: ld a, (FCB + 12)
	ld h, a
	ld l, #0
	srl h
	rr l
	ld a, (FCB + 32)
	ld e, a
	ld d, #0
	add hl, de
	ret

; void dos(void): the function C with DE, HL
_dos_::
	push ix
	call 1$
	pop ix
	ret
1$:	ld a, (_rbc)
	cp #0xF0		; boot.s asks for the next program
	jp z, shell
	ld (fn), a
	ld hl, (0xF37E)
	ld de, #0xFEBC
	or a
	sbc hl, de
	ld a, h
	or l
	call reset
	ld a, (fn)
	cp #0x0F
	jp c, plain
	cp #0x18
	jr c, 2$
	cp #0x1B
	jr z, 2$
	cp #0x21
	jp c, plain
	cp #0x25
	jp z, plain
	cp #0x29
	jr c, 2$
	cp #0x2F
	jp c, plain
	cp #0x31
	jp nc, plain
2$:	xor a
	call _dossync
	ld a, (fn)
	sub #0x2F
	jr c, 3$
	call sectors
	ld a, (DBAD)
	call retn
	jp end
3$:	cp #0x1B - 0x2F & 0xFF
	jr nz, 7$
	ld a, (_rde)		; the size of the disk
	cp #3
	ld b, #0xFF
	jr nc, 6$
	or a
	jr z, 4$
	dec a
	ld (DRV), a
4$:	call mount
	ld hl, #0
	ld (_rhl), hl
	ld l, #2
5$:	call good
	jr nc, 51$
	call isbad
	jr nz, 51$
	push hl
	call fat
	ld a, h
	or l
	jr nz, 50$
	ld hl, (_rhl)
	inc hl
	ld (_rhl), hl
50$:	pop hl
	inc hl
	jr 5$
51$:	ld hl, #512
	ld (_rbc), hl
	ld hl, (DNCL)
	dec hl
	dec hl
	ld (_rde), hl
	call isbad
	jr nz, 6$
	ld a, (DCL)
	ld b, a
6$:	ld a, b
	ld (_ra), a
	ret
7$:	ld a, (fn)
	ld hl, (_rde)
	cp #0x12
	jr nz, 8$
	ld hl, (sfcb)
8$:	ld (fb), hl
	ex de, hl
	ld hl, #FCB
	ld bc, #37
	call uc
	ld a, (FCB)
	or a
	jr z, 9$
	dec a
	ld (DRV), a
9$:	ld hl, #FCB + 1
	call upper
	call mount
	ld a, #33
	ld (keep), a
	ld hl, #answer
	push hl
	ld a, (fn)
	sub #0x0F
	jr nz, 11$
	call find0
	ld a, #0xFF
	ret nc
	call opened
	xor a
	ret
11$:	dec a
	jp z, closed
	dec a
	jr nz, 12$
	ld hl, (fb)
	ld (sfcb), hl
	ld hl, #0
	ld (sidx), hl
	jr 13$
12$:	dec a
	jr nz, 15$
13$:	ld (keep), a
	ld hl, (sidx)
	call find
	jr c, 14$
	call inside
	ld (sidx), de
	ld a, #0xFF
	ret
14$:	push hl
	inc hl
	ld (sidx), hl
	ld hl, (_dta)
	ld a, (DRV)
	inc a
	call ucput
	pop hl
	call entry
	ex de, hl
	ld hl, (_dta)
	inc hl
	ld bc, #32
	call uc
	xor a
	ret
15$:	dec a
	jr nz, 17$
	ld (keep), a
	ld b, #0xFF
	ld h, a
	ld l, a
16$:	push bc
	call find
	pop bc
	ld a, b
	ret nc
	push hl
	call entry
	ld (hl), #0xE5
	ld de, #26
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	push de
	call dirwr
	pop hl
	call drop
	pop hl
	inc hl
	ld b, #0
	jr 16$
17$:	sub #3
	jp z, create
	dec a
	jr nz, 18$
	ld (keep), a
	jp rename
18$:	sub #0x23 - 0x17
	jr nz, 20$
	call find0
	ld a, #0xFF
	ret nc
	call entry
	ld de, #28
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ex de, hl		; DE:HL = the size
	ld bc, #127
	add hl, bc
	jr nc, 19$
	inc de
19$:	add hl, hl
	rl e
	rl d
	ld a, h
	ld (FCB + 33), a
	ld (FCB + 34), de
	jr 21$
20$:	dec a
	jr nz, 22$
	call blockrec
	ld (FCB + 33), hl
	xor a
	ld (FCB + 35), a
21$:	ld a, #36
	ld (keep), a
	xor a
	ret
22$:	pop hl
	ld a, (fn)
	call records
	ld a, (fn)
	and #0xFE
	cp #0x26
	jr nz, back
	call small
	ld a, #36
	adc a, #0
	ld (keep), a
	jr back
answer:	ld b, a
	call isbad
	jr z, 1$
	ld b, #0xFF
1$:	ld a, b
	call retn
back:	ld a, (keep)
	sub #12
	jr c, end
	ld c, a
	ld b, #0
	ld hl, (fb)
	ld de, #12
	add hl, de
	ld de, #FCB + 12
	call uc
end:	ld a, (fn)
	ld hl, #writers
	ld bc, #9
	cpir
	ret nz
	ld a, #1
	jp _dossync
writers: .db 0x10, 0x13, 0x15, 0x16, 0x17, 0x22, 0x26, 0x28, 0x30
; A = under a loader?
reset:	ld (DBOOT), a
	xor a
	ld (DBAD), a
	ld (DRV), a
	jp none

; ---- the start from a disk ----
; does the disk start with its first sector? The one that every formatted disk has only looks for MSXDOS.SYS: such a disk goes straight to BASIC,
; or to the programs of its AUTOEXEC.BAT
sys:	.ascii "MSXDOS  SYS"
bat:	.ascii "AUTOEXECBAT"
bas:	.ascii "AUTOEXECBAS"
_boot_::
	ld hl, (0xF31E)
	ld de, #0x5AA5
	or a
	sbc hl, de
	jr nz, 1$
	ld (0xF31E), hl		; it has been here and gave up (boot.s)
	ret
1$:	ld hl, #0
	ld (_rbc), hl
	ld de, (SECBUF)
	call _phydio
	or a
	ret nz
	ld hl, (SECBUF)
	ld a, (hl)
	and #0xFD
	cp #0xE9
	jr nz, 6$
	ld de, #30
	add hl, de
	ld a, (hl)
	inc a
	cp #2
	jr c, 6$		; FFh, 0
	cp #0xCA
	jr z, 6$
	cp #0xE6
	jr z, 6$
	cp #0xF7
	jr z, 6$
	ld bc, #506 - 30
2$:	push hl
	push bc
	ld de, #sys
	ld b, #6
3$:	ld a, (de)
	cp (hl)
	jr nz, 4$
	inc de
	inc hl
	djnz 3$
4$:	pop bc
	pop hl
	jr z, 6$
	inc hl
	dec bc
	ld a, b
	or c
	jr nz, 2$
	jp _bootgo
6$:	xor a
	call reset
	push ix
	call mount
	pop ix
	call isbad
	ret nz
	ld hl, #bat
	call look
	ret nc
	ld hl, #sys
	call look
	jr c, 7$
	ld hl, #bas
	call look
	ret c
7$:	ld a, #1
	jp _bootgo
; carry = the disk has the file with the name at HL
look:	ld de, #FCB + 1
	call copy11
	jp find0
; a name from the text at HL into the FCB: drive, 8 + 3 letters with spaces, * = ???; -> behind it
name:	push hl
	ld hl, #FCB
	ld (hl), #0
	inc hl
	ld b, #11
1$:	ld (hl), #' '
	inc hl
	djnz 1$
	ld b, #4
2$:	ld (hl), #0
	inc hl
	djnz 2$
	pop hl
	ld a, (hl)
	or a
	jr z, 3$
	inc hl
	ld a, (hl)
	dec hl
	cp #':'
	jr nz, 3$
	ld a, (hl)
	and #0xDF
	sub #64
	ld (FCB), a
	inc hl
	inc hl
3$:	ld bc, #0x0109		; B = the place, C = the end of this part
4$:	ld a, (hl)
	cp #' ' + 1
	ret c
	cp #'/'
	ret z
	cp #COMMA
	ret z
	cp #'='
	ret z
	inc hl
	cp #0x5C
	jr z, 4$
	cp #'.'
	jr nz, 5$
	ld bc, #0x090C
	jr 4$
5$:	cp #'*'
	jr nz, 7$
6$:	ld a, #'?'
	call 8$
	jr c, 6$
	jr 4$
7$:	call 8$
	jr 4$
8$:	ld e, a			; carry = there was room
	ld a, b
	cp c
	ret nc
	ld a, e
	ex de, hl
	ld h, #>FCB
	ld l, b
	inc b
	push af
	ld a, l
	add a, #<FCB
	ld l, a
	pop af
	ld (hl), a
	ex de, hl
	scf
	ret
spaces:	ld a, (hl)
	cp #' '
	ret nz
	inc hl
	jr spaces
mode:	.ascii "MODE "
; Programs of MSX-DOS without MSX-DOS: AUTOEXEC.BAT is read line by line and the programs that it names are loaded to 0100h. The machine they find is
; made by boot.s. There is no prompt: after the last line comes BASIC. HL = where the next line begins -> A = 0: a program is in the memory
shell:	ld hl, (_rhl)
	ld (sidx), hl
	ld a, #1
	call reset
	call mount
1$:	call isbad
	jp nz, 20$
	ld hl, #bat
	call look
	jp nc, 20$
	call opened
	ld hl, (sidx)
	ld (xpos), hl
	ld hl, #0
	ld (xpos + 2), hl
	ld hl, #LINE
	ld de, #120
	xor a
	call xfer
	ld a, l
	or a
	jp z, 20$
	ld b, a
	ld hl, #LINE
	ld a, (hl)
	cp #0x1A
	jp z, 20$
	ld de, (sidx)
2$:	ld a, (hl)
	cp #13
	jr z, 3$
	cp #10
	jr z, 3$
	cp #0x1A
	jr z, 4$
	call up
	ld (hl), a
	inc hl
	inc de
	djnz 2$
	ld a, (hl)
	cp #0x1A
	jr z, 4$
3$:	inc de
4$:	ld (sidx), de
	ld (hl), #0
	ld hl, #LINE - 1
5$:	inc hl
	ld a, (hl)
	or a
	jr z, 1$
	cp #' '
	jr z, 5$
	cp #9
	jr z, 5$
	cp #'@'
	jr z, 5$
	call name
	push hl
	ld hl, #FCB + 1
	ld de, #mode
	ld b, #5
6$:	ld a, (de)
	cp (hl)
	jr nz, 7$
	inc de
	inc hl
	djnz 6$
7$:	pop hl
	jr nz, 11$
	ld c, #0		; MODE 40, MODE 80
8$:	ld a, (hl)
	inc hl
	or a
	jr z, 10$
	sub #'0'
	cp #10
	jr nc, 8$
	ld b, a
	ld a, c
	add a, a
	add a, a
	add a, c
	add a, a
	add a, b
	ld c, a
	jr 8$
10$:	ld a, c
	dec a
	cp #80
	jp nc, 1$
	inc a
	ld (0xF3AE), a
	xor a
	ld (_ra), a
	ld hl, #0x5F
	call _bios
	jp 1$
11$:	ld a, (FCB + 9)
	cp #' '
	jr z, 12$
	cp #'C'
	jp nz, 1$
12$:	push hl
	ld hl, #'O' * 256 + 'C'
	ld (FCB + 9), hl
	ld a, #'M'
	ld (FCB + 11), a
	call find0
	jr nc, 13$
	call opened
	ld hl, (SIZE + 2)
	ld a, h
	or l
	jr nz, 13$
	ld de, (SIZE)
	ld hl, #0xE700
	sbc hl, de
	jr nc, 14$
13$:	pop hl
	jp 1$
14$:	ld hl, #0
	ld (xpos), hl
	ld (xpos + 2), hl
	ld h, #1
	xor a
	call xfer
	pop hl
	call isbad
	jr nz, 20$
	push hl
	ld bc, #0		; what stands behind the name
15$:	ld a, (hl)
	or a
	jr z, 16$
	inc hl
	inc bc
	jr 15$
16$:	ld (hl), #13
	ex (sp), hl
	push hl
	ld a, c
	inc bc
	push bc
	ld hl, #0x80
	call ucput
	pop bc
	pop de
	push de
	ld hl, #0x81
	call uc
	pop hl
	ex (sp), hl
	ld (hl), #0
	pop hl
	ld de, #0x5C
	call 17$
	ld de, #0x6C
	call 17$
	ld hl, #0x80
	ld (_dta), hl
	ld hl, (sidx)
	ld (_rhl), hl
	xor a
	ld (_ra), a
	ret
17$:	push de
	call spaces
	call name
	ex (sp), hl
	ld de, #FCB
	ld bc, #16
	call uc
	pop hl
	ret
20$:	ld a, #1
	ld (_ra), a
	ret
