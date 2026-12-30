; The pictures: PSET, LINE, CIRCLE, PAINT, PRINT #1, COPY. SCREEN 2 to 4 straight in the video memory (C-BIOS has no routines for it), from SCREEN 5 on by the
; commands of the V9938.
	.module gfx
	.include "m.inc"
	.globl back, _tp, _cs, _a, _nt, _nm, _ra, _rbc, _slot0, _fc, _syn, _error, _parsename, _findary, _room, _arrname, _picsave, _picarr
	.globl _ex, _toflt, _toint, _dmul, _ddiv, _dcmp, _argset, _dacset, _dacget, _itod, _vget, vputa, _ten, mul8
CB	= 0xF806		; the registers 32 to 46 of the video processor: a command (the place of a product in bcd.s); CB + 15 to CB + 25: a letter, a half byte that waits
_pw_n	= CB + 15
GRPHED	= 0xFCA6
; the numbers of CIRCLE lie where the original has its own (ASPECT to CXOFF, 40 bytes)
SK	= 0xF931		; an arc goes from the place SK to EK
EK	= 0xF933
N0	= 0xF935		; 0, 2, 4, 6, 8 eighths of the turn
N2	= N0 + 2
N8	= N0 + 8
RS	= 0xF93F		; a line from the middle to the start, to the end
RE	= 0xF940
FULL	= 0xF941		; no arc
CX	= 0xF942
CY	= 0xF944
CD	= 0xF946
KX	= 0xF948		; 256 times the width and the height
KY	= 0xF94A
CK	= 0xF94C		; a number of 8 bytes
XX	= CK
YY	= CK + 2
XY1	= CK + 4
YX	= CK + 6
; PAINT from SCREEN 5 on
SX0	= 0xF820		; the part of a row that is at work: from, to, the one it was found from, y, the way
SP0	= SX0 + 4
SP1	= SX0 + 6
SY	= SX0 + 8
SD	= SX0 + 9
TOP	= 0xF82A
LX	= 0xF82C
LE	= 0xF82E
LXE	= 0xF830
LFROM	= 0xF832
LY	= 0xF834
LD	= 0xF836
; COPY
PIC	= 0xF820		; w, h, x, y, the way of y, 4 = to the left, page, bits of the first byte that are done
QP	= 0xF830		; the place in the memory
QN	= 0xF832		; the bits of a row
QA	= 0xF834		; the place in the 16 KB
QR14	= 0xF836		; which 16 KB
QS	= 0xF837		; the bits before the first point in the video memory and in the memory
QD	= 0xF838
QR	= 0xF839
QG	= 0xF83A		; 1 = from the screen
	.area _DATA2
_rc::	.ds 1			; the colour of all points
_lex:	.ds 1
_ley:	.ds 1
_lsx:	.ds 1
whole:	.ds 1			; PAINT: all 8 points of a byte give the same answer
pad:	.ds 2			; the byte that was looked at last, its points, its colours
_pp:	.ds 1
_pk:	.ds 1
px0:	.ds 1
px1:	.ds 1
pxm:	.ds 1
pym:	.ds 1
	.area _DATA4
_pica::	.ds 2
_picn::	.ds 2
_pb:	.ds 1			; the border
kx0:	.ds 2
ky0:	.ds 1
	.area _CODE6

	.macro rdaddr
	di
	ld a, l
	out (0x99), a
	ld a, h
	out (0x99), a
	ei
	.endm
	.macro wraddr
	di
	ld a, l
	out (0x99), a
	ld a, h
	or #0x40
	out (0x99), a
	ei
	.endm
	.macro reg n
	out (0x99), a
	ld a, #n | 0x80
	out (0x99), a
	.endm

; ---- places ----
; HL = the width of the screen
sw:	ld hl, #256
	ld a, (SCRMOD)
	cp #6
	ret c
	cp #8
	ret nc
	inc h
	ret
; A = its height
sh:	ld a, (SCRMOD)
	cp #5
	ld a, #192
	ret c
	ld a, #212
	ret
; carry = (HL, DE) lies on the screen
onscr:	ld a, d
	or a
	ret nz
	call sh
	dec a
	cp e
	ccf
	ret nc
	push de
	ex de, hl
	call sw
	ld a, e
	sub l
	ld a, d
	sbc a, h
	ex de, hl
	pop de
	ret
; the last point GX, GY; moved to the edge when it lies outside -> HL, A
clipg:	call gxy
; the same for (HL, DE)
clip:	push de
	call clipx
	pop de
	bit 7, d
	jr nz, 1$
	call sh
	dec a
	ld c, a
	ld a, d
	or a
	ld a, c
	ret nz
	cp e
	ret c
	ld a, e
	ret
1$:	xor a
	ret
clipx:	bit 7, h
	jr z, 1$
	ld hl, #0
	ret
1$:	ex de, hl
	call sw
	dec hl
	push hl
	or a
	sbc hl, de
	pop hl
	ret c
	ex de, hl
	ret
; void xy_(void): (x, y) or STEP(x, y) -> GX, GY
_xy_::	HAVE 0xDC
	push af
	NEED LP
	EVI
	push de
	NEED COMMA
	EVI
	push de
	NEED RP
	pop de
	pop hl
	pop af
	jr z, 1$
	ld bc, (GX)
	add hl, bc
	ex de, hl
	ld bc, (GY)
	add hl, bc
	ex de, hl
1$:	ld (GX), hl
	ld (GY), de
	ret
gmode:	ld a, (SCRMOD)
	cp #2
	ret nc
	jp _fc
; u8 mask_(u8 c): may this screen have the colour? SCREEN 6 takes 0 to 31 and draws with the lowest two bits
_mask_::
	ld b, a
	ld a, (SCRMOD)
	cp #8
	jr nz, 1$
	call _ten
	ld a, b
	ret z
1$:	ld a, (SCRMOD)
	cp #6
	ld a, #31
	jr z, 2$
	ld a, #15
2$:	cp b
	jp c, _fc
	ld a, (SCRMOD)
	cp #6
	ld a, b
	ret nz
	and #3
	ret
; a colour behind a comma, else A
colour:	push af
	HAVE COMMA
	jr z, 1$
	CH
	cp #COMMA
	jr z, 1$
	pop af
	EVB
	jr 2$
1$:	pop af
2$:	call _mask_
	ld (ATRBYT), a
	ld (_rc), a
	xor a
	ld (LOGOPR), a
	ret
; the operation after a colour: XOR, TPSET, ... TAND and TOR begin with TAN and TO for the tokens
optlog:	ld a, (SCRMOD)
	cp #5
	ret c
optlog2: HAVE COMMA
	ret z
_logopf_::
	CH
	ld b, #9
	cp #0xFF
	jr nz, 1$
	inc hl
	ld a, (hl)
	cp #0x8D
	jr nz, 6$
	inc hl
	ld a, (hl)
	cp #'D'
	jr nz, 6$
	jr 5$
1$:	cp #0xD9
	jr nz, 2$
	inc b
	inc hl
	ld a, (hl)
	cp #'R'
	jr z, 5$
6$:	jp _syn
2$:	ld b, #0
	cp #'T'
	jr nz, 3$
	inc hl
	ld (_tp), hl
	CH
	ld b, #8
3$:	sub #0xC2
	jr z, 4$
	dec a
	jr nz, 7$
	ld a, #4
	jr 4$
7$:	sub #0xF6 - 0xC3
	cp #3
	jr nc, 6$
	inc a
4$:	or b
	ld b, a
5$:	inc hl
	ld (_tp), hl
	ld a, b
	ld (LOGOPR), a
	ret

; ---- one point ----
; A = 80h >> (L & 7)
maskof:	ld a, l
	and #7
	ld b, a
	inc b
	xor a
	scf
1$:	rra
	djnz 1$
	ret
; SCREEN 2: x = HL, y = DE -> the byte of the pattern
adr2:	ld a, e
	xor l
	and #7
	xor l
	ld l, a
	ld a, e
	rrca
	rrca
	rrca
	and #0x1F
	ld h, a
	ret
; SCREEN 3: the byte of two blocks
adr3:	ld a, e
	rrca
	rrca
	and #7
	ld c, a
	ld a, l
	and #0xF8
	or c
	ld l, a
	ld a, e
	rlca
	rlca
	rlca
	and #7
	ld h, a
	ret
; a point at (HL, DE) in the colour rc
_pset:	call onscr
	ret nc
	ld a, (SCRMOD)
	cp #5
	jr nc, dot2
	cp #3
	jr z, block
	ld h, e
	call maskof
	ld d, a
	ld a, (_rc)
	ld e, a
	jp _cell
dot2:	ld (CB + 4), hl
	call ypage
	xor a
	ld (CB + 13), a
	ld a, #0x50
; the command A with the operation LOGOPR and the colour rc. SCREEN 10: a colour is colour * 16 + 8, three bits belong to the neighbours of the point
docmd:	ld b, a
	ld a, (LOGOPR)
	or b
	ld b, a
	ld a, (_rc)
	ld c, a
	call _ten
	jr z, cmdbc
	ld a, c
	add a, a
	add a, a
	add a, a
	add a, a
	ld c, a
	ld a, b
	and #15
	jr nz, cmdbc
	push bc
	ld c, #7
	inc b
	call cmdbc
	pop bc
	set 3, c
	inc b
	inc b
; the command B with the colour C
cmdbc:	ld a, c
	ld (CB + 12), a
	ld a, b
	jp _vcmd
; y = E in the page that is drawn to
ypage:	ld a, e
	ld (CB + 6), a
	ld a, (ACPAGE)
	ld (CB + 7), a
	ret
block:	push hl
	call adr3
	push hl
	call _vget
	ld c, a
	pop hl
	pop de
	ld a, (_rc)
	ld b, #0xF0
	bit 2, e
	jr nz, 1$
	rlca
	rlca
	rlca
	rlca
	ld b, #0x0F
1$:	ld e, a
	ld a, c
	and b
	or e
	jp vputa
; int point_(int x, int y)
_point_::
	call onscr
	jr c, 1$
	ld de, #-1
	ret
1$:	call seen
	ld e, a
	ld d, #0
	ret
; A = the colour of the point (HL, DE) on the screen
seen:	ld a, (SCRMOD)
	cp #5
	jr nc, seen2
	push hl
	cp #3
	jr nz, seen1
	call adr3
	call _vget
	pop hl
	bit 2, l
half:	jr nz, low
high:	rrca
	rrca
	rrca
	rrca
low:	and #15
	ret
seen1:	call adr2
	call _vget
	ld d, a
	ld a, (SCRMOD)
	cp #2
	jr nc, 2$
	pop hl			; the text modes: so does the original
	ld a, l
	and #7
	ld a, d
	jr half
2$:	set 5, h
	call _vget
	pop hl
	ld c, a
	call maskof
	and d
	ld a, c
	jr nz, high
	jr low
seen2:	call _point2
	ld c, a
	call _ten
	ld a, c
	ret z
	and #8
	ld a, #255
	ret z
	ld a, c
	jr high

; void cell(u16 yx, u16 mc): the points of mask D in the byte of (L, H) get the colour E. The pattern of a byte is at ad, its colours (points, background) at ad + 2000h
_cell:	ld a, l
	xor h
	and #0xF8
	xor h
	ld l, a
	ld a, h
	rrca
	rrca
	rrca
	and #0x1F
	ld h, a
	rdaddr
	nop
	nop
	nop
	in a, (0x98)
	ld b, a
	set 5, h
	rdaddr
	nop
	nop
	nop
	in a, (0x98)
	ld c, a
	res 5, h
	and #15
	cp e
	jr z, 3$		; the background first, as the original does
	ld a, c
	rrca
	rrca
	rrca
	rrca
	and #15
	cp e
	jr z, 2$
	ld a, b
	or d
	inc a
	jr z, 4$		; no point of the background would be left: that is free for the new colour
	ld a, c
	and #15
	ld c, a
	ld a, e
	add a, a
	add a, a
	add a, a
	add a, a
	or c
	call cellc
2$:	ld a, b
	or d
	jr put
4$:	ld a, c
	and #0xF0
	or e
	call cellc
3$:	ld a, d
	cpl
	and b
put:	ld b, a
	wraddr
	ld a, b
	out (0x98), a
	ret
cellc:	set 5, h		; a colour
	push bc
	call put
	pop bc
	res 5, h
	ret

; ---- lines ----
; the points of a line: from HL = (y, x) to (ley, lex), the mask D, the colour E; one after the other: o = e; if (o > -dx) e -= dy, a step in x; if (o < dy) e += dx,
; one in y. The other registers: BC = dx, DE = dy, HL = e
steps:	push hl
	push de
	ld a, (SCRMOD)
	cp #3
	jr z, 8$
	call _cell
1$:	pop de
	pop hl
	ld a, (_lex)
	cp l
	jr nz, 2$
	ld a, (_ley)
	cp h
	ret z
2$:	exx
	push hl			; o
	add hl, bc
	ld a, h
	rla
	jr c, 4$		; o + dx < 0
	ld a, h
	or l
	jr z, 4$
	pop hl
	push hl
	or a
	sbc hl, de
	exx
	ld a, (_lsx)
	rlca
	jr c, 3$
	inc l
	rrc d
	jr 5$
3$:	dec l
	rlc d
5$:	exx
	jr 6$
4$:	pop hl
	push hl
6$:	ex (sp), hl		; HL = o, on the stack e
	or a
	sbc hl, de
	pop hl
	jp p, 7$
	add hl, bc
	exx
	inc h
	jr steps
7$:	exx
	jr steps
8$:	call blk
	call block
	jr 1$
; the block (L, H) of SCREEN 3 -> its place HL, E
blk:	ld a, h
	add a, a
	add a, a
	ld e, a
	ld a, l
	add a, a
	add a, a
	ld l, a
	ld h, #0
	ret
linek:	push hl
	push de
	push bc
	call line
	pop bc
	pop de
	pop hl
	ret
; void drawto_(int x, int y): a line of DRAW in the colour rc
_drawto_::
	call clip
	ld b, a
	push bc
	push hl
	call clipg
	ld c, a
	ex de, hl
	pop hl
	ld a, c
	pop bc
	ld c, a
; a line from (HL, B) to (DE, C) in the colour rc; both are on the screen. Always downwards, as in the original: that decides where a step falls
line:	ld a, (SCRMOD)
	cp #5
	jp nc, line2
	ld a, b
	cp c
	jr z, flat
	jr c, 1$
	ex de, hl
	ld b, c
	ld c, a
1$:	ld h, b
	ld d, c
	ld a, (SCRMOD)
	cp #3
	jr nz, 3$
	ld b, #2		; steps from block to block
2$:	srl h
	srl l
	srl d
	srl e
	djnz 2$
3$:	ld (_lex), de
	ld c, #1
	ld a, e
	sub l
	jr nc, 4$
	neg
	ld c, #-1
4$:	ld e, a
	ld a, c
	ld (_lsx), a
	ld a, d
	sub h
	ld d, a
	ld b, #0
	cp e			; e = dx > dy ? (dx - 1) >> 1 : -((dy - 1) >> 1)
	jr nc, 5$
	ld a, e
	dec a
	srl a
	jr 6$
5$:	dec a
	srl a
	neg
	jr z, 6$
	dec b
6$:	ld c, a
	push bc
	push de
	exx
	pop hl
	ld b, #0
	ld c, l
	ld e, h
	ld d, b
	pop hl
	exx
	call maskof
	ld d, a
	ld a, (_rc)
	ld e, a
	jp steps
flat:	ex de, hl		; from its start on
	ld a, #1
; a row at B from L to E. A = 0: a surface, 1: a line that begins at L: that decides about the colours of a byte
hline:	ld c, a
	ld a, e
	cp l
	jr nc, 1$
	ld e, l
	ld l, a
	sla c
1$:	ld h, b
	ld a, (SCRMOD)
	cp #3
	jr z, 10$
2$:	call maskof		; D = the points in this byte
	add a, a
	dec a
	ld d, a
	ld a, l
	or #7
	cp e
	jr z, 3$
	jr c, 3$
	push hl
	ld l, e
	call maskof
	pop hl
	neg
	and d
	ld d, a
3$:	ld a, c
	or a
	jr z, 6$
	dec a
	jr nz, 4$
	ld a, d			; the first of them alone
	srl a
	cpl
	jr 5$
4$:	xor a
	sub d
5$:	and d
	push hl
	push de
	push bc
	ld d, a
	ld a, (_rc)
	ld e, a
	call _cell
	pop bc
	pop de
	pop hl
	jr 7$
6$:	ld a, d
	inc a
	jr nz, 7$
	ld a, e			; whole bytes
	sub l
	sub #7
	srl a
	srl a
	srl a
	inc a
	push de
	push hl
	push af
	ld e, a
	ld a, (_rc)
	ld d, a
	call yxad
	call fill8
	pop af
	pop hl
	pop de
	add a, a
	add a, a
	add a, a
	ret z			; 32 of them
	add a, l
	ret c
	ld l, a
	jr 8$
7$:	push hl
	push de
	push bc
	ld a, (_rc)
	ld e, a
	call _cell
	pop bc
	pop de
	pop hl
	ld a, l
	or #7
	inc a
	ret z
	ld l, a
8$:	ld a, e
	cp l
	ret c
	jr 2$
10$:	push hl			; SCREEN 3
	push de
	ld e, h
	ld h, #0
	call block
	pop de
	pop hl
	ld a, l
	or #3
	inc a
	ret z
	ld l, a
	ld a, e
	cp l
	ret c
	jr 10$
; (L, H) -> the byte of the pattern
yxad:	ld a, l
	xor h
	and #0xF8
	xor h
	ld l, a
	ld a, h
	rrca
	rrca
	rrca
	and #0x1F
	ld h, a
	ret
; E whole bytes to the right get the colour D: as background, without points
fill8:	set 5, h
	wraddr
	ld a, d
	out (0x98), a
	res 5, h
	wraddr
	xor a
	out (0x98), a
	ld a, l
	add a, #8
	ld l, a
	dec e
	jr nz, fill8
	ret

; the same line by the video processor
line2:	ld a, b
	cp c
	jr z, fillbox
	jr c, 1$
	ex de, hl
	ld b, c
	ld c, a
1$:	push de
	ld e, b
	call ypage
	pop de
	ld a, c
	sub b
	ld c, a			; dy
	ld b, #0		; the ways
	ld (CB + 4), hl
	ex de, hl
	or a
	sbc hl, de
	jr nc, 2$
	ex de, hl
	ld hl, #0
	or a
	sbc hl, de
	ld b, #4
2$:	ld e, c
	ld d, #0
	push hl
	or a
	sbc hl, de
	pop hl
	jr nc, 3$
	ex de, hl
	inc b
3$:	ld (CB + 8), hl
	ld (CB + 10), de
	ld a, b
	ld (CB + 13), a
	ld a, #0x70
	jp docmd
; a filled box, two corners
fillbox: ld a, c
	cp b
	jr nc, 1$
	ld c, b
	ld b, a
1$:	push hl
	or a
	sbc hl, de
	pop hl
	jr c, 2$
	ex de, hl
2$:	ld a, (SCRMOD)
	cp #5
	jr nc, box2
3$:	push hl
	push de
	push bc
	xor a
	call hline
	pop bc
	pop de
	pop hl
	ld a, (SCRMOD)
	cp #3
	ld a, b
	jr nz, 4$
	or #3
4$:	cp c
	ret nc
	inc a
	ld b, a
	jr 3$
; the corners and the size of a box for a command; HL = its width, DE = x
boxset:	ld (CB + 4), hl
	ld a, c
	sub b
	inc a
	ld (CB + 10), a
	xor a
	ld (CB + 11), a
	ld (CB + 13), a
	push de
	ld e, b
	call ypage
	pop de
	ex de, hl
	or a
	sbc hl, de
	inc hl
	ld (CB + 8), hl
	ret
; Whole bytes go faster than points; a big box has its edges as points and the rest as bytes
box2:	call boxset
	call _ten
	jr nz, 1$
	ld a, (LOGOPR)
	or a
	jr nz, 1$
	call rims
	or b
	jr z, 2$
	ld a, (CB + 10)
	cp #5
	jr c, 1$
	ld a, h
	or a
	jr nz, 2$
	ld a, l
	cp #17
	jr nc, 2$
1$:	ld a, #0x80
	jp docmd
2$:	ld a, #0x80
; A strip of the width HL in three parts: B, D: the points on the left and on the right that share their byte with others (B before it), C = the points of a byte - 1.
; A = the command for points, + 40h: the one for bytes
parts:	ld (CB + 14), a
	ld a, b
	or a
	jr z, 1$
	ld a, c
	inc a
	sub b
	ld b, a
1$:	add a, d
	ld e, a
	ld a, l
	sub e
	ld l, a
	jr nc, 2$
	dec h
2$:	push de
	push bc
	push hl
	ld a, b
	call 5$
	pop hl
	pop bc
	ld a, (_rc)
	ld e, a
	dec c
	jp m, 4$
	jr z, 3$
	and #3
	ld e, a
	rlca
	rlca
	or e
	ld e, a
3$:	rlca
	rlca
	rlca
	rlca
	or e
	ld e, a
4$:	ld c, e
	ld a, (CB + 14)
	push af
	or #0x40
	call 6$
	pop af
	ld (CB + 14), a
	pop de
	ld a, d
5$:	or a
	ret z
	ld l, a
	ld h, #0
	ld a, (_rc)
	ld c, a
	ld a, (CB + 14)
6$:	ld (CB + 8), hl
	push hl
	ld b, a
	call cmdbc
	pop de
	ld hl, (CB + 4)
	add hl, de
	ld (CB + 4), hl
	ld hl, (CB)
	add hl, de
	ld (CB), hl
	ret
; x = DE, the width HL -> B, D, C (parts); A = D
rims:	ld c, #1
	ld a, (SCRMOD)
	cp #6
	jr nz, 1$
	ld c, #3
1$:	cp #8
	jr nz, 2$
	dec c
2$:	ld a, e
	and c
	ld b, a
	ld a, e
	add a, l
	and c
	ld d, a
	ret

; void cls2_(void)
_cls2_::
	ld hl, (LOGOPR)
	push hl
	xor a
	ld (LOGOPR), a
	call back
	ld (_rc), a
	call _ten
	jr z, 1$
	ld a, (_rc)
	add a, a
	add a, a
	add a, a
	add a, a
	or #8
	ld c, a
	ld b, #0xC0
	call page8
	jr 2$
1$:	call sw
	dec hl
	ex de, hl
	ld hl, #0
	call sh
	dec a
	ld c, a
	ld b, l
	call box2
2$:	pop hl
	ld a, l
	ld (LOGOPR), a
	jp _vwait
; the command B with the colour C on a page of SCREEN 8
page8:	push bc
	ld hl, #0
	ld de, #255
	ld bc, #211
	call boxset
	pop bc
	jp cmdbc
; void unmark_(void): from SCREEN 12 to 10 or 11: the bit 3 of all points goes away, it is the mark of a colour there
_unmark_::
	ld bc, #0x81F7
	call page8
	jp _vwait

; void s_pset_(u8 c)
_s_pset_::
	push af
	call gmode
	call _xy_
	pop af
	call colour
	call optlog
	call gxy
	jp _pset
; void s_line_(void): what lies outside goes to the edge of the screen: LINE (-9,-9)-(300,300),,B is a frame
_s_line_::
	call gmode
	CH
	cp #MINUS
	call nz, _xy_
	call clipg
	push hl
	push af
	NEED MINUS
	call _xy_
	ld a, (FORCLR)
	call colour
	ld b, #0
	HAVE COMMA
	jr z, 1$
	CH
	cp #COMMA
	jr z, 1$
	NEED 0x42
	inc b
	ld hl, (_tp)
	ld a, (hl)
	cp #'F'
	jr nz, 1$
	inc hl
	ld (_tp), hl
	inc b
1$:	push bc
	call optlog
	call clipg
	ex de, hl
	pop bc
	ld c, a
	pop af
	pop hl
	dec b
	jr z, 3$
	dec b
	ld b, a
	jr z, 2$
	jp line
2$:	jp fillbox
3$:	ld b, a			; a frame. Every corner only once: XOR
	push bc
	ld c, b
	call linek
	pop bc
	ld a, b
	cp c
	ret z
	push bc
	ld b, c
	call linek
	pop bc
	ld a, c
	cp b
	jr nc, 4$
	ld c, b
	ld b, a
4$:	inc b
	dec c
	ld a, c
	cp b
	ret c
	push de
	ld d, h
	ld e, l
	call linek
	pop de
	or a
	sbc hl, de
	ret z
	ld h, d
	ld l, e
	jp line

; ---- CIRCLE ----
; A circle, an ellipse or an arc in whole numbers. The places on the circle are counted as the MSX does it: n steps for every eighth of the turn, n = r / sqrt(2).
; A line goes from the middle to every point with the place SK or EK: next to 45 degrees there may be two
K256:	.db 0x43, 0x25, 0x60, 0, 0, 0, 0, 0
KTURN:	.db 0x41, 0x12, 0x73, 0x23, 0x95, 0x44, 0x73, 0x52
K1:	.db 0x41, 0x10, 0, 0, 0, 0, 0, 0
; HL * BC / 256 -> the word at DE, DE + 2
scale:	push de
	ld a, b
	or a
	jr nz, 1$
	ex de, hl
	ld a, c
	call mul8
	ld a, l
	rlca
	ld l, h
	ld h, c
	jr nc, 1$
	inc hl
1$:	ex de, hl
	pop hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ex de, hl
	ret
gxy:	ld hl, (GX)
	ld de, (GY)
	ret
neghl:	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
	ret
; the next angle as a place -> HL, A = it was negative
angle:	call _ex
	call _toflt
	ld a, (DAC)
	and #0x80
	push af
	ld hl, #DAC
	res 7, (hl)
	ld hl, #KTURN
	call _argset
	call _dmul
	ld hl, #CK
	call _dacget
	ld hl, (N2)
	srl h
	rr l
	call _itod
	ld hl, #CK
	call _argset
	call _dmul
	call toi
	pop af
	ret
toi:	ld a, #8
	ld (_a), a
	call _toint
	ld hl, (_a + 3)
	ret
; void s_circle_(void)
_s_circle_::
	call gmode
	call _xy_
	NEED COMMA
	EVI
	ex de, hl
	bit 7, h
	call nz, neghl
	push hl
	ld a, (FORCLR)
	call colour
	pop de
	ld (CX), de
	ld a, d
	cp #0x20
	jr c, 1$
	ld de, #0		; it lies outside
1$:	ld bc, #0xB505		; r / sqrt(2)
	ld hl, #0
	ld a, #16
2$:	srl b
	rr c
	jr nc, 3$
	add hl, de
3$:	rr h
	rr l
	dec a
	jr nz, 2$
	add hl, hl
	ex de, hl
	ld h, a
	ld l, a
	ld (SK), hl
	ld (RS), hl
	ld (CY), hl
	ld bc, #N0
4$:	ld a, l
	ld (bc), a
	inc bc
	ld a, h
	ld (bc), a
	inc bc
	add hl, de
	ld a, c
	cp #<(N8 + 2)
	jr nz, 4$
	ld hl, (N8)
	ld (EK), hl
	call sw			; the points of SCREEN 6 and 7 are half as wide
	ld a, h
	ld hl, #256
	ld (KX), hl
	dec a
	jr z, 5$
	ld hl, #128
5$:	ld (KY), hl
	HAVE COMMA
	jr z, 12$
	CH
	cp #COMMA
	jr z, 6$
	call angle
	ld (SK), hl
	ld (RS), a
6$:	HAVE COMMA
	jr z, 12$
	CH
	jr z, 7$
	cp #COMMA
	jr z, 7$
	call angle
	ld (EK), hl
	ld (RE), a
7$:	HAVE COMMA
	jr z, 12$
	call _ex
	call _toflt
	ld a, (DAC)
	rlca
	jp c, _fc
	ld hl, #K1
	call _argset
	call _dcmp
	dec a
	jr nz, 8$
	ld hl, #CK		; higher than wide
	call _dacget
	ld hl, #K256
	call _dacset
	ld hl, #CK
	call _argset
	call _ddiv
	call toi
	ld (KX), hl
	ld hl, #256
	jr 9$
8$:	ld hl, #K256
	call _argset
	call _dmul
	call toi
9$:	ld (KY), hl
12$:	ld de, (N8)
	ld a, d
	or e
	jr nz, 13$
	ld (RS), a
	ld (RE), a
13$:	ld hl, (EK)
	or a
	sbc hl, de
	ld hl, (SK)
	ld a, h
	jr nc, 14$
	inc a			; (not 0: SK has 15 bits)
14$:	or l
	ld hl, #RS
	or (hl)
	inc hl
	or (hl)
	ld (FULL), a		; 0 = a whole circle
	ld hl, (CX)
	ld a, h
	cp #0x20
	ret nc
	ex de, hl
	ld hl, #1
	or a
	sbc hl, de
	ld (CD), hl
ring:	ld hl, (CX)
	ld de, (CY)
	ld a, (FULL)
	or a
	jr nz, 1$		; an arc also has the first places behind 45 degrees
	sbc hl, de
	ret c
1$:	ld hl, (CX)
	ld bc, (KX)
	ld de, #XX
	call scale
	ld hl, (CY)
	ld bc, (KY)
	call scale
	ld hl, (CY)
	ld bc, (KX)
	call scale
	ld hl, (CX)
	ld bc, (KY)
	call scale
	ld c, #0
2$:	push bc
	call dot
	pop bc
	inc c
	bit 3, c
	jr z, 2$
	ld hl, (CY)
	ld de, (CX)
	or a
	sbc hl, de
	ret nc
	ld hl, (CY)
	inc hl
	ld (CY), hl
	add hl, hl
	inc hl
	ld de, (CD)
	bit 7, d
	jr nz, 3$
	ld bc, (CX)
	dec bc
	ld (CX), bc
	or a
	sbc hl, bc
	or a
	sbc hl, bc
3$:	add hl, de
	ld (CD), hl
	jr ring
; the point in the eighth C (0 to 7)
dot:	ld hl, (XX)
	ld de, (YY)
	ld a, c
	inc a
	ld b, a
	and #2
	jr z, 1$
	ld hl, (XY1)
	ld de, (YX)
1$:	inc b
	bit 2, b
	call nz, neghl
	ex de, hl
	bit 2, c
	call z, neghl
	push bc
	ld bc, (GY)
	add hl, bc
	ex de, hl
	ld bc, (GX)
	add hl, bc
	pop bc
	ld a, (FULL)
	or a
	jp z, _pset
	push hl
	push de
	ld a, c			; its place: N[(c + 1) / 2] + y or - y
	inc a
	and #0xFE
	add a, #<N0
	ld l, a
	ld h, #>N0
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, (CY)
	bit 0, c
	call nz, neghl
	add hl, de
	ex de, hl		; DE = the place
	ld hl, (EK)
	or a
	sbc hl, de		; carry = behind the end
	ld a, #0
	ld b, a
	jr nz, 2$
	ld a, (RE)
	ld b, a
	xor a
2$:	rla
	ld c, a
	ld hl, (SK)
	or a
	sbc hl, de
	jr nz, 3$
	ld a, (RS)
	or b
	ld b, a
	scf
3$:	ld a, #0		; before the start: DE < SK, no carry
	jr c, 4$
	inc a
4$:	push bc
	push af
	ld hl, (EK)
	ld de, (SK)
	or a
	sbc hl, de
	pop de
	pop bc
	ld a, d			; A = before the start, C = behind the end
	jr c, 5$
	or c
	jr 6$
5$:	and c
6$:	pop de
	pop hl
	ret nz
	ld a, b
	or a
	jp z, _pset
	call clip
	ld b, a
	push bc
	push hl
	call clipg
	pop de
	pop bc
	ld c, b
	ld b, a
	jp line

; ---- PAINT ----
; void s_paint_(void)
_s_paint_::
	call gmode
	call _xy_
	ld a, (FORCLR)
	call colour
	ld a, (_rc)
	ld (_pb), a
	HAVE COMMA
	jr z, 1$
	EVB
	ld b, a
	ld a, (SCRMOD)
	res 2, a
	cp #2
	jr z, 1$
	ld a, b
	call _mask_
	ld (_pb), a
1$:	call gxy
	call onscr
	jp nc, _fc
	ld a, (SCRMOD)
	cp #5
	jp nc, paint2
; the points still to look at lie in the free memory, IY = its end
	ld h, e
	ld bc, #0xBFFF
	cp #3
	jr nz, 2$
	srl h
	srl h
	srl l
	srl l
	ld bc, #0x2F3F
2$:	ld (pxm), bc
	ld iy, (STREND)
	call pushp
paint:	push iy
	pop hl
	ld de, (STREND)
	or a
	sbc hl, de
	ret z
	dec iy
	dec iy
	ld l, 0 (iy)
	ld h, 1 (iy)
	call nopad
	call edge
	jr nz, paint
	push hl
1$:	ld a, (whole)		; to the left
	or a
	jr z, 2$
	ld a, l
	and #0xF8
	ld l, a
	jr z, 3$
	ld de, #-8
	call same8
	ld b, a
	ld a, l
	sub b
	ld l, a
2$:	ld a, l
	or a
	jr z, 3$
	dec l
	call edge
	jr z, 1$
	inc l
3$:	ld a, l
	ld (px0), a
	pop hl
	call edge
4$:	ld a, (whole)		; to the right
	or a
	jr z, 5$
	ld a, l
	or #7
	ld l, a
	cpl
	ld de, #8
	call same8
	add a, l
	ld l, a
5$:	ld a, (pxm)
	cp l
	jr z, 6$
	inc l
	call edge
	jr z, 4$
	dec l
6$:	ld a, l
	ld (px1), a
	push hl
	ld b, h
	ld de, (px0)
	ld l, e
	ld e, d
	ld a, (SCRMOD)
	cp #3
	jr nz, 7$
	ld a, #2
61$:	sla b
	sla e
	sla l
	dec a
	jr nz, 61$
7$:	xor a
	call hline
	pop hl
	ld a, h
	or a
	jr z, 8$
	dec h
	call look
	inc h
8$:	ld a, (pym)
	cp h
	jp z, paint
	inc h
	call look
	jp paint
; the row H from px0 to px1: every part of it that is to be painted gives a point
look:	ld a, (px0)
	ld l, a
	call nopad
	ld e, #0
1$:	call edge
	jr z, 2$
	ld e, #0
	jr 3$
2$:	ld a, e
	or a
	jr nz, 3$
	inc e
	push de
	call pushp
	pop de
3$:	ld a, (whole)
	or a
	jr z, 4$
	ld a, l
	or #7
	inc a
	ret z
	ld l, a
	ld a, (px1)
	sub l
	ret c
	jr z, 1$
	inc a
	push de
	ld de, #8
	call same8
	pop de
	add a, l
	ret c
	ld l, a
	jr 5$
4$:	inc l
	ret z
5$:	ld a, (px1)
	cp l
	jr nc, 1$
	ret
nopad:	ld de, #-1
	ld (pad), de
	ret
pushp:	ld 0 (iy), l
	ld 1 (iy), h
	inc iy
	inc iy
	push hl
	push iy
	pop de
	call free40
	pop hl
	ret
; error 7 when there are no 40 bytes free from DE on
free40:	ld hl, (_cs)
	or a
	sbc hl, de
	ld de, #40
	sbc hl, de
	ret nc
	ld a, #7
	jp _error
; is the point (L, H) a border? NZ = yes; whole = that holds for all 8 points of its byte. Keeps DE, HL
edge:	push de
	push hl
	ld a, (SCRMOD)
	cp #3
	jr nz, 1$
	xor a
	ld (whole), a
	call blk		; x and y are blocks here
	call seen
	ld hl, #_rc
	cp (hl)
	jr z, 10$
	ld hl, #_pb
	cp (hl)
	jr z, 10$
	xor a
	jr 11$
10$:	or #1
11$:	pop hl
	pop de
	ret
1$:	call yxad
	ld de, (pad)
	or a
	sbc hl, de
	add hl, de
	jr z, 2$
	ld (pad), hl
	call _vget
	ld (_pp), a
	set 5, h
	call _vget
	ld (_pk), a
2$:	ld a, (_rc)
	ld b, a
	ld a, (_pk)
	ld c, a
	ld de, #0
	and #15
	cp b
	jr nz, 3$
	inc e			; E = the background is a border, D = the points are
3$:	ld a, c
	rlca
	rlca
	rlca
	rlca
	and #15
	cp b
	jr nz, 4$
	inc d
4$:	ld hl, #_pp
	ld a, d
	cp e
	jr z, 5$
	ld a, (hl)
	inc a
	cp #2
	ld a, #0
	jr nc, 6$
5$:	ld a, #1
6$:	ld (whole), a
	pop hl
	push hl
	call maskof
	ld hl, #_pp
	and (hl)
	ld a, e
	jr z, 7$
	ld a, d
7$:	or a
	jr 11$
; A = 8 * how many of the next A / 8 bytes, DE from one to the next, have the same points and colours as the last one. Keeps HL
same8:	push hl
	rrca
	rrca
	rrca
	and #0x1F
	inc a
	ld b, a
	ld c, #0
	ld hl, (pad)
1$:	dec b
	jr z, 2$
	add hl, de
	rdaddr
	nop
	nop
	nop
	in a, (0x98)
	push hl
	ld hl, #_pp
	cp (hl)
	pop hl
	jr nz, 2$
	set 5, h
	rdaddr
	nop
	nop
	nop
	in a, (0x98)
	res 5, h
	push hl
	ld hl, #_pk
	cp (hl)
	pop hl
	jr nz, 2$
	inc c
	jr 1$
2$:	ld a, c
	add a, a
	add a, a
	add a, a
	pop hl
	ret

; from SCREEN 5 on. A part of a row that is to be filled: from x0 to x1, the border on both sides. It was found from the row y - d, that is filled from p0 to p1:
; there only what lies beyond is still to be looked at (d = 0: the first row). Only the border ends a row: points that have the colour of the paint already are
; gone over. A row with nothing else is not gone on from
paint2:	ld a, e
	ld (SY), a
	ld de, (STREND)
	ld (TOP), de
	ld d, h
	ld e, l
	ld (SX0), hl
	ld (SX0 + 2), hl
	xor a
	ld (LY + 1), a
	call look2
1$:	ld hl, (TOP)
	ld de, (STREND)
	or a
	sbc hl, de
	ret z
	add hl, de
	ld a, (0xFC9B)
	cp #3
	ret z
	ld de, #SD
	ld bc, #10
	dec hl
	lddr
	inc hl
	ld (TOP), hl
	ld a, (SD)
	or a
	jr z, 2$
	ld hl, (SX0)
	ld (LX), hl
	ld hl, (SX0 + 2)
	ld (LE), hl
	ld a, (SY)
	ld (LY), a
	call fresh
	jr nc, 1$		; filled from another side
2$:	ld hl, (SX0)
	ld de, (SX0 + 2)
	ld a, (SY)
	ld b, a
	ld c, a
	call box2
	ld a, (SD)
	or a
	jr z, 3$
	neg
	ld hl, (SP0)
	dec hl
	dec hl
	ex de, hl
	ld hl, (SX0)
	call look2
	ld hl, (SP1)
	inc hl
	inc hl
	ld de, (SX0 + 2)
	ld a, (SD)
	neg
	call look2
	ld a, (SD)
	jr 4$
3$:	dec a
	call 5$
	ld a, #1
4$:	call 5$
	jr 1$
5$:	ld hl, (SX0)
	ld de, (SX0 + 2)
; the row SY + A from HL to DE
look2:	ld b, a
	ld a, (SY)
	add a, b
	ld c, a
	call sh
	dec a
	cp c
	ret c
	ld a, c
	ld (LY), a
	ld a, b
	ld (LD), a
	ld (LXE), de
	ld (LFROM), hl
1$:	ld (LX), hl
	ex de, hl
	ld hl, (LXE)
	bit 7, h
	ret nz
	or a
	sbc hl, de
	ret c
	ex de, hl
	ld de, (LY)
	call seen2
	ld hl, #_pb
	cp (hl)
	jr nz, 2$
	ld c, #2
	call srb
	bit 7, h
	ret nz
	jr 1$
2$:	ld c, #0
	call srb
	bit 7, h
	jr z, 3$
	call sw
3$:	dec hl
	ld (LE), hl
	ld hl, (LX)
	ld de, (LFROM)
	or a
	sbc hl, de
	jr nz, 4$
	ld c, #4
	call srb
	inc hl
	ld (LX), hl
4$:	ld a, (LD)
	or a
	jr z, 5$
	call fresh
	jr nc, 6$
5$:	ld de, (TOP)
	call free40
	ld de, (TOP)
	ld hl, #LX
	ld bc, #4
	ldir
	ld hl, #SX0
	ld c, #4
	ldir
	ld hl, #LY
	ldi
	ld a, (LD)
	ld (de), a
	inc de
	ld (TOP), de
6$:	ld hl, (LE)
	inc hl
	inc hl
	jp 1$
; carry = there is something to do between LX and LE
fresh:	ld hl, (LX)
	ld de, (LY)
	call seen2
	ld hl, #_rc
	cp (hl)
	scf
	ret nz
	ld c, #2
	call sr
	ex de, hl
	ld a, d
	or a
	ret m
	ld hl, (LE)
	sbc hl, de
	ccf
	ret
; from LX on to the first point with the colour of the border (C = 0) or with another one (2) -> HL or -1; + 4: to the left. sr: the colour is in A
srb:	ld a, (_pb)
sr:	ld b, a
	ld hl, (LX)
	call _ten
	jr nz, 1$
	ld a, b
	ld (CB + 12), a
	ld a, c
	ld (CB + 13), a
	ld de, (LY)
	call _srch2
	ex de, hl
	ret
1$:	ld a, h
	or a
	jr z, 2$
	ld hl, #-1
	ret
2$:	push hl
	push bc
	ld de, (LY)
	call seen2
	pop bc
	pop hl
	cp b
	jr z, 3$
	bit 1, c
	ret nz
	jr 4$
3$:	bit 1, c
	ret z
4$:	inc hl
	bit 2, c
	jr z, 1$
	dec hl
	dec hl
	jr 1$

; ---- PRINT #1 on the graphics screen ----
; void grpout_(u8 c): CHR$(1) makes a graphic sign of the next letter; SCREEN 3 has a block of 4 x 4 for every point of a letter. Behind the right edge comes the
; next line, behind the last line the first one
_grpout_::
	ld c, a
	call gmode
	ld hl, #GRPHED
	ld a, (hl)
	ld (hl), #0
	or a
	ld a, c
	jr z, 1$
	and #0xE0
	cp #0x40
	ld a, c
	jr nz, 1$
	res 6, c
	jr 2$
1$:	cp #1
	jr nz, 11$
	ld (hl), a
	ret
11$:	cp #13
	jp z, 12$
	cp #32
	ret c
2$:	push bc
	call gxy
	call onscr
	pop bc
	ret nc			; a letter that begins outside is not there
	ld b, #0		; its picture -> CB + 16
	push bc
	ld hl, #5
	call _slot0
	push af
	ld hl, #4
	call _slot0
	pop hl
	ld l, a
	pop bc
	push hl
	ld h, b
	ld l, c
	add hl, hl
	add hl, hl
	add hl, hl
	pop bc
	add hl, bc
	ld de, #CB + 16
	ld b, #8
3$:	push bc
	push hl
	call _slot0
	pop hl
	pop bc
	ld (de), a
	inc hl
	inc de
	djnz 3$
	ld a, (FORCLR)
	ld (ATRBYT), a
	ld (_rc), a
	call gxy
	ld a, (SCRMOD)
	cp #3
	jr c, 6$
	jp z, 20$
	cp #5
	jr c, 6$
	call _ten
	jp nz, 20$
	call sh
	sub #8
	cp e
	jp c, 20$
	ld (CB + 4), hl		; it is as a whole on the screen: with its background, in the way of the last PSET
	call ypage
	ld hl, #8
	ld (CB + 8), hl
	ld (CB + 10), hl
	ld a, h
	ld (CB + 13), a
	ld a, (LOGOPR)
	or #0xB0
	ld (CB + 14), a
	ld hl, (FORCLR)
	ld (CB + 24), hl
	call chr2
	jr 10$
6$:	ld h, e			; SCREEN 2 and 4
	ld de, #CB + 16
7$:	ld a, h
	cp #192
	jr nc, 10$
	ld a, l
	and #7
	ld c, #0
	inc a
	ld b, a
	ld a, (de)
	inc de
	push de
	jr 72$
71$:	srl a
	rr c
72$:	djnz 71$
	push hl
	push bc
	or a
	jr z, 73$
	call 9$
73$:	pop bc
	pop hl
	ld a, c
	or a
	jr z, 8$
	push hl
	ld a, l
	add a, #8
	ld l, a
	ld a, c
	call nc, 9$
	pop hl
8$:	pop de
	inc h
	ld a, e
	cp #<(CB + 24)
	jr nz, 7$
10$:	ld hl, (GX)
	ld de, #8
	ld a, (SCRMOD)
	cp #3
	jr nz, 101$
	ld e, #32
101$:	add hl, de
	ld (GX), hl
	push de
	ex de, hl
	call sw
	dec hl
	or a
	sbc hl, de
	pop de
	ret nc
	jr 13$
12$:	ld e, #8
	ld a, (SCRMOD)
	cp #3
	jr nz, 13$
	ld e, #32
13$:	ld hl, #0
	ld (GX), hl
	ld a, (GY)
	add a, e
	ld l, a
	call sh
	dec a
	cp l
	jr nc, 14$
	ld l, h
14$:	ld (GY), hl
	ret
9$:	ld d, a
	ld a, (_rc)
	ld e, a
	jp _cell
; point after point; SCREEN 3: only its own points
20$:	ld hl, #CB + 16
21$:	ld c, (hl)
	inc hl
	push hl
	ld b, #8
	ld hl, (GX)
22$:	push bc
	push hl
	push de
	ld a, (FORCLR)
	bit 7, c
	jr nz, 23$
	ld a, (SCRMOD)
	cp #3
	jr z, 24$
	ld a, (BAKCLR)
23$:	ld (_rc), a
	call _pset
24$:	pop de
	pop hl
	pop bc
	sla c
	inc hl
	ld a, (SCRMOD)
	cp #3
	jr nz, 25$
	inc hl
	inc hl
	inc hl
25$:	djnz 22$
	inc e
	ld a, (SCRMOD)
	cp #3
	jr nz, 26$
	inc e
	inc e
	inc e
26$:	pop hl
	ld a, l
	cp #<(CB + 24)
	jr nz, 21$
	jp 10$
; void kdots_(int x, int y): 16 points of PUT KANJI: the bits are in rbc, the colour is in ra
_kdots_::
	ld b, #16
1$:	push bc
	push hl
	push de
	ld bc, (_rbc)
	sla c
	rl b
	ld (_rbc), bc
	ld a, (_ra)
	jr c, 2$
	ld a, (BAKCLR)
2$:	ld (_rc), a
	call _pset
	pop de
	pop hl
	pop bc
	inc hl
	djnz 1$
	ret

; ---- COPY of pictures ----
mode5:	ld a, (SCRMOD)
	cp #5
	jp c, _fc
	xor a
	ld (LOGOPR), a
	ret
; (x, y); a point beyond the edge is moved to the edge -> HL, A
corner:	call _xy_
	call clipg
	ld (GX), hl
	ld (GY), a
	push af
	xor a
	ld (GY + 1), a
	pop af
	ret
; A = a page of this screen?
pgchk:	ld b, a
	ld a, (SCRMOD)
	cp #7
	ld a, #3
	jr c, 1$
	ld a, #1
1$:	cp b
	jp c, _fc
	ld a, b
	ret
; , page, operation -> A
topage:	ld a, (ACPAGE)
	push af
	HAVE COMMA
	jr z, 1$
	CH
	cp #COMMA
	jr z, 2$
	pop af
	EVB
	push af
2$:	call optlog2
1$:	pop af
	jr pgchk
; void arrayof_(void): the numbers of an array as plain bytes
_arrayof_::
	call _parsename
	ld a, (_nt)
	ld de, (_nm)
	call _findary
	ld a, d
	or e
	jp z, _fc
	ld hl, #5
	add hl, de
	ld a, (hl)
	add a, a
	add a, #6
	ld c, a
	ld b, #0
	dec hl
	ld d, (hl)
	dec hl
	ld e, (hl)
	ex de, hl
	or a
	sbc hl, bc
	ld (_picn), hl
	ex de, hl
	add hl, bc
	dec hl
	dec hl
	dec hl
	ld (_pica), hl
	HAVE LP
	ret z
	NEED RP
	ret
; the bits of a point -> A
bits2:	ld a, (SCRMOD)
	sub #6
	jr z, 1$
	cp #2
	ld a, #8
	ret z
	ld a, #4
	ret
1$:	ld a, #2
	ret
; HL points -> HL bits
bitsof:	call bits2
bitsa:	add hl, hl
1$:	rrca
	bit 0, a
	ret nz
	add hl, hl
	jr 1$
; A = HL & 7, HL = HL / 8
shr3:	ld a, l
	srl h
	rr l
	srl h
	rr l
	srl h
	rr l
	and #7
	ret
; u8 pictarget_(u8 dir): for a picture from a file; the bits of a point
_pictarget_::
	push ix
	ld ix, (STREND)
	push af
	call mode5
	pop af
	call target
	pop ix
	jr bits2
; the place where a picture goes to: (x, y), page, operation. A = the way: 1 = from the right, 2 = from the bottom
target:	cp #4
	jp nc, _fc
	push af
	call corner
	call topage
	pop bc
	ld 10 (ix), a
	call gxy
	ld c, b
	ld a, b
	and #1
	add a, a
	add a, a
	ld b, a
	bit 1, c
; x, y, B = 4: to the left, NZ = upwards
way:	ld 4 (ix), l
	ld 5 (ix), h
	ld 6 (ix), e
	ld 7 (ix), #0
	ld 9 (ix), b
	ld 8 (ix), #1
	jr z, 1$
	ld 8 (ix), #-1
1$:	ld 11 (ix), #0
	ret
; HL = the way from DE to HL as a size, carry = it is negative
size:	or a
	sbc hl, de
	jr nc, 1$
	call neghl
	scf
1$:	inc hl
	ret
; void copy2_(void)
_copy2_::
	CH
	cp #LP
	jr z, 1$
	ld hl, (_tp)		; an array into a file: all its bytes
	push hl
	call _arrayof_
	HAVE 0xD9
	jr z, 11$
	CH
	cp #LP
	jr z, 11$
	pop hl
	jp _picarr
11$:	pop hl			; an array to the screen
	ld (_tp), hl
	call mode5
	push ix
	call _arrayof_
	HAVE COMMA
	jr z, 21$
	EVB
21$:	push af
	NEED 0xD9
	pop af
	ld ix, #PIC
	call target
	ld hl, (_pica)
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (PIC), de
	ld c, (hl)
	inc hl
	ld b, (hl)
	inc hl
	xor a
	jp 5$
1$:	call mode5
	push ix
	call corner
	ld (kx0), hl
	ld (ky0), a
	NEED MINUS
	call corner		; from the first corner towards the second one
	ld b, #0
	ld de, (kx0)
	call size
	push hl			; the width
	jr nc, 2$
	set 2, b
2$:	ld hl, (GY)
	ld a, (ky0)
	ld e, a
	ld d, #0
	call size
	push hl			; the height
	jr nc, 3$
	set 3, b
3$:	push bc
	HAVE COMMA
	ld a, (ACPAGE)
	jr z, 4$
	EVB
4$:	call pgchk
	push af
	NEED 0xD9
	CH
	cp #LP
	jp z, 8$
	call _arrname		; into an array or a file: width, height, the points one after the other
	or a
	jr z, 6$
	call _arrayof_
	ld ix, #PIC
	call 7$
	ex de, hl		; HL = the width
	push bc
	call bitsof
	ex de, hl
	pop bc
	push bc
	ld a, c
	call mul8
	ld de, #47		; so does the original: 5 bytes more
	add hl, de
	jr nc, 41$
	inc c
41$:	ld b, #3
42$:	srl c
	rr h
	rr l
	djnz 42$
	ex de, hl
	ld hl, (_picn)
	or a
	sbc hl, de
	jp c, _fc
	pop bc
	ld hl, (_pica)
	ld de, (PIC)
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld (hl), c
	inc hl
	ld (hl), b
	inc hl
	ld a, #1
; all rows of a picture in an array: BC of them
5$:	ld (QP), hl
	ld (QG), a
51$:	ld a, b
	or c
	jr z, 52$
	push bc
	call row
	ex de, hl
	ld hl, (QP)
	add hl, de
	ld (QP), hl
	pop bc
	dec bc
	ld a, 7 (ix)		; behind the edge there is nothing
	or a
	jr z, 51$
52$:	pop ix
	ret
6$:	ld hl, #600
	call _room
	ld ix, (STREND)
	call 7$
	call _picsave
	jr 52$
; the picture from (kx0, ky0): what lies on the stack goes to IX. DE = its width, BC = its height
7$:	pop hl			; the way back
	pop af
	ld 10 (ix), a
	pop af			; the ways
	pop bc
	pop de
	push hl
	ld 0 (ix), e
	ld 1 (ix), d
	ld 2 (ix), c
	ld 3 (ix), b
	push de
	push bc
	ld b, a
	and #4
	bit 3, b
	ld b, a
	ld hl, (kx0)
	ld de, (ky0)
	call way
	pop bc
	pop de
	ret
; from the screen to the screen
8$:	call corner
	call topage
	ld (CB + 7), a
	ld hl, (GX)
	ld (CB + 4), hl
	ld a, (GY)
	ld (CB + 6), a
	ld hl, (kx0)
	ld (CB), hl
	ld a, (ky0)
	ld (CB + 2), a
	pop af
	ld (CB + 3), a
	pop af
	ld (CB + 13), a
	pop hl
	ld (CB + 10), hl
	pop hl
	ld (CB + 8), hl
	pop ix
	ld b, a			; whole bytes when both places do not touch each other and lie alike in their bytes
	and #4
	ld a, (LOGOPR)
	jr nz, 81$
	or a
	jr nz, 81$
	ld a, h
	or a
	jr nz, 82$
	ld a, l
	cp #16
	jr c, 81$
82$:	ld de, (CB + 4)		; the width goes beyond the edge?
	add hl, de
	dec hl
	ex de, hl
	call sw
	dec hl
	or a
	sbc hl, de
	jr c, 81$
	ld a, (CB + 6)		; and the height
	bit 3, b
	ld hl, #CB + 10
	jr z, 83$
	inc a
	sub (hl)
	jr c, 81$
	jr 84$
83$:	add a, (hl)
	jr nc, 84$
	jr nz, 81$
84$:	ld hl, (CB + 4)
	ld de, (CB)
	call size
	dec hl
	push hl
	ld hl, (CB + 8)
	ld de, (CB + 4)
	call rims
	pop hl
	ld a, l
	and c
	jr nz, 81$
	push de
	push bc
	ld de, (CB + 8)
	or a
	sbc hl, de
	jr nc, 85$
	ld hl, (CB + 6)
	ld de, (CB + 2)
	call size
	ld de, (CB + 10)
	or a			; (one more than the way)
	sbc hl, de
	jr c, 85$
	scf
	jr z, 85$
	or a
85$:	pop bc
	pop de
	ld hl, (CB + 8)
	ld a, #0x90
	jp nc, parts
81$:	ld a, (LOGOPR)
	or #0x90
	jp _vcmd

	.area _CODE4
; u16 picrow_(u8 get): the next row of a picture in a file (file.s)
_picrow_::
	push ix
	ld ix, (STREND)
	ld hl, #32
	ld de, (STREND)
	add hl, de
	ld (QP), hl
	ld (QG), a
	call row
	ex de, hl
	pop ix
	ret
	.area _CODE1
; The next row of a picture between the screen and the memory; its points lie one after the other, a row may begin within a byte -> HL = how many bytes are done
row:	ld a, 7 (ix)
	or a
	jp nz, 9$
	ld e, 4 (ix)
	ld d, 5 (ix)
	ld a, 9 (ix)
	or a
	jr z, 1$
	ex de, hl
	inc hl
	jr 2$
1$:	call sw
	or a
	sbc hl, de
2$:	ld e, 0 (ix)
	ld d, 1 (ix)
	push hl
	or a
	sbc hl, de
	pop hl
	jr c, 3$
	ex de, hl
3$:	push hl			; the points that lie on the screen
	ld hl, #QG
	ld a, (hl)
	dec a
	jr z, 4$
	ld a, (LOGOPR)
4$:	or 9 (ix)
	jr nz, 5$
	call aim
	jr nc, 5$
	pop hl
	call bitsof
	ld (QN), hl
	call quick
	jr 9$
5$:	pop hl
	ld de, #1
	ld (CB + 10), de
	ld a, 9 (ix)
	ld (CB + 13), a
	ld a, 11 (ix)
	ld (CB + 15), a
	ld e, 6 (ix)
	ld d, 10 (ix)
	ld c, 4 (ix)
	ld b, 5 (ix)
	ld a, (QG)
	or a
	jr z, 6$
	ld (CB), bc
	ld (CB + 2), de
	ld l, 0 (ix)
	ld h, 1 (ix)
	ld (CB + 8), hl
	xor a
	ld (CB + 12), a
	ld a, #0xA0
	ld (CB + 14), a
	call bits2
	ld e, a
	ld hl, (QP)
	call _rowget
	jr 9$
6$:	ld (CB + 4), bc
	ld (CB + 6), de
	ld (CB + 8), hl
	ld a, (LOGOPR)
	or #0xB0
	ld (CB + 14), a
	call bits2
	ld e, a
	ld hl, (QP)
	call _rowput
9$:	ld l, 6 (ix)
	ld h, 7 (ix)
	inc hl
	bit 7, 8 (ix)
	jr z, 10$
	dec hl
	dec hl
10$:	ld 6 (ix), l
	ld 7 (ix), h
	ld l, 0 (ix)
	ld h, 1 (ix)
	call bitsof
	ld e, 11 (ix)
	ld d, #0
	add hl, de
	call shr3
	ld 11 (ix), a
	ret
; Bytes between the memory and the video memory without a command: many times faster than point after point.
; The place of the row -> QA, QR14, QS, QD. No carry = the points lie in another way in the memory than on the screen (SCREEN 6)
aim:	ld l, 4 (ix)
	ld h, 5 (ix)
	call bits2
	ld b, a
	ld c, #0
	jr 2$
1$:	srl h
	rr l
	rr c
	add a, a
2$:	cp #8
	jr nz, 1$
	ld a, c
	rlca
	rlca
	rlca
	ld (QS), a
	ld c, a
	ld a, 11 (ix)
	ld (QD), a
	xor c
	jr z, 3$
	ld a, b
	cp #4
	ccf
	ret nc
3$:	ld d, 10 (ix)
	ld e, #0
	ld b, 6 (ix)
	ld a, (SCRMOD)
	cp #7
	jr nc, 4$
	srl d
	rr b
	rr e
4$:	ld a, b
	rlca
	rlca
	and #3
	sla d
	sla d
	or d
	ld (QR14), a
	ld a, b
	and #0x3F
	ld d, a
	add hl, de
	ld (QA), hl
	call _vwait
	scf
	ret
quick:	ld hl, (QN)
	ld a, (QG)
	or a
	jr z, 10$
	ld a, (QD)		; from the screen
	ld e, a
	ld d, #0
	add hl, de
	call at2r
	ld a, (QS)
	cp e
	ld de, (QP)
	jr nz, 5$
	call ffsr
	push de
	ex de, hl
	ld c, (hl)
	ld b, a
	push bc
	push hl
	ld hl, #7
	add hl, de
	ld a, e
	and #7
	ld (QR), a
	call shr3
	ex de, hl
	pop hl
	call _vrd
	ld a, (QR)
	or a
	jr z, 1$
	call ffsr
	cpl
	dec hl
	and (hl)
	ld (hl), a
1$:	pop bc
	pop hl
	ld a, (hl)
	xor c
	and b
	xor c
	ld (hl), a
	ret
5$:	call shr3
	ld (QR), a
	ld a, (QS)
	or a
	jr z, 6$
	in a, (0x98)
	jr 7$
6$:	ld a, (de)
	rrca
	rrca
	rrca
	rrca
7$:	rlca
	rlca
	rlca
	rlca
	and #0xF0
	ld (_pw_n), a
	ex de, hl
	ld a, d
	or e
	call nz, _vrd4
	ld a, (QR)
	or a
	ret z
	ld a, (_pw_n)
	ld (hl), a
	ret
10$:	ld a, (QS)		; to the screen
	ld e, a
	ld d, #0
	add hl, de
	call shr3		; HL = whole bytes from here on, QR = the bits behind them
	ld (QR), a
	ex de, hl
	ld a, (QD)
	cp l
	ld hl, (QP)
	jr nz, 15$
	or a
	jr z, 12$
	call ffsr
	ld c, a
	ld a, d
	or e
	jr z, 14$
	call rim
	inc hl
	dec de
	push hl
	ld hl, #QA
	inc (hl)		; (a row never goes over a border of 256 bytes)
	pop hl
12$:	ld a, d
	or e
	jr z, 13$
	push de
	call at2w
	call _vwr
	pop de
	call qadd
13$:	ld c, #0xFF
14$:	ld a, (QR)
	or a
	ret z
	call ffsr
	cpl
	and c
	ld c, a
	jr rim
15$:	ld a, (QS)
	or a
	jr z, 16$
	call at2r
	in a, (0x98)
	jr 17$
16$:	ld a, (hl)
	inc hl
	rlca
	rlca
	rlca
	rlca
17$:	and #0xF0
	ld (_pw_n), a
	ld a, d
	or e
	jr z, 18$
	push de
	call at2w
	call _vwr4
	pop de
	call qadd
18$:	ld hl, #_pw_n
	jr 13$
qadd:	push hl
	ld hl, (QA)
	add hl, de
	ld (QA), hl
	pop hl
	ret
; the points under the mask C in one byte come from the one at HL. Keeps DE, HL
rim:	call at2r
	in a, (0x98)
	ld b, a
	ld a, (hl)
	xor b
	and c
	xor b
	push af
	call at2w
	pop af
	out (0x98), a
	ret
; A = FFh >> A
ffsr:	ld b, a
	ld a, #0xFF
	inc b
	jr 2$
1$:	srl a
2$:	djnz 1$
	ret
; the video memory from QA on: to write, to read. Changes A
at2w:	ld a, #0x40
	jr at2
at2r:	xor a
at2:	push hl
	ld hl, (QA)
	or h
	ld h, a
	ld a, (QR14)
	di
	out (0x99), a
	ld a, #0x8E
	out (0x99), a
	ld a, l
	out (0x99), a
	ld a, h
	out (0x99), a
	ei
	pop hl
	ret

; ---- the commands of the V9938 ----
; While a command is prepared the interrupts are off: the status register 2 is selected then, and the BIOS needs 0.
; interrupts off, status register 2, until the last command is ready
begin:	di
	ld a, #2
	call reg15
	in a, (0x99)
	rrca
	ret nc
	xor a			; at work: the interrupts must go on while we wait
	call reg15
	ei
	nop
	jr begin
; void vwait(void)
_vwait::
	call begin
; status register 0 again
end:	xor a
	call reg15
	ei
	ret
; void vcmd(u8 cmd): all the registers
_vcmd::	ld (CB + 14), a
	call begin
	call all
	jr end
all:	ld hl, #CB
	ld b, #15
	ld a, #32
; the registers from A on: B of them, from HL
regs:	reg 17
	ld c, #0x9B
	otir
	ret
; the registers 36 to 46, then 44 alone
togo:	call begin
	ld hl, #CB + 4
	ld b, #11
	ld a, #36
	call regs
	ld a, #44 | 0x80
	reg 17
	ret
; the status register A
stat:	call reg15
	in a, (0x99)
	ret
; the start of point2 and srch2: x, y
from:	call begin
	ld a, #32
	reg 17
	ld c, #0x9B
	out (c), l
	out (c), h
	out (c), e
	ld a, (ACPAGE)
	out (0x9B), a
	ld a, #44
	reg 17
	ret
; u8 point2(int x, int y)
_point2: call from
	xor a
	out (0x9B), a
	out (0x9B), a
	ld a, #0x40
	out (0x9B), a
1$:	in a, (0x99)
	rrca
	jr c, 1$
	ld a, #7
	call stat
	ld l, a
	call end
	ld a, l
	ret
; int srch2(int x, int y): the colour in CB + 12, the way in CB + 13 -> the place or -1
_srch2:	call from
	ld hl, (CB + 12)
	out (c), l
	out (c), h
	ld a, #0x60
	out (0x9B), a
1$:	in a, (0x99)
	ld e, a
	rrca
	jr c, 1$
	bit 4, e
	ld de, #-1
	jr z, 2$
	ld a, #8
	call stat
	ld e, a
	ld a, #9
	call stat
	and #1
	ld d, a
2$:	jp end
; the 8 bytes at CB + 16 as points; CB + 24, CB + 25 = their colour and the one behind them; the registers 36 to 46 are ready (LMMC, 8 * 8)
chr2:	ld hl, #CB + 16
	ld a, (hl)
	ld bc, (CB + 24)	; C = the colour of a point, B = the other one
	rlca
	ld a, c
	jr c, 1$
	ld a, b
1$:	ld (CB + 12), a		; the first point goes with the command
	push bc
	push hl
	call togo
	pop hl
	pop bc
	ld e, #8
	ld d, (hl)
	rlc d
	inc hl
	ld a, #7
	jr 3$
2$:	ld d, (hl)
	inc hl
	ld a, #8
3$:	push hl
	ld l, a
4$:	in a, (0x99)
	rlca
	jr nc, 5$
	rlc d
	ld a, c
	jr c, 6$
	ld a, b
6$:	out (0x9B), a
	dec l
	jr nz, 4$
	pop hl
	dec e
	jr nz, 2$
	jp end
5$:	rrca			; not ready: but is the command still at work?
	rrca
	jr c, 4$
	pop hl
	jp end

; Rows of a picture. pw_n = how many bits of the byte at HL are done; CB + 8 = the points of the row; E = the bits of a point.
; sends a row, the registers 36 to 46 are ready (LMMC)
_rowput: ld c, e
	ld a, (_pw_n)
	ld b, a
	ld a, #8
	sub b			; the bits that are left in D
	ld d, (hl)
	inc hl
	inc b
	jr 2$
1$:	rlc d
2$:	djnz 1$
	ld b, a
	exx
	ld de, (CB + 8)
	exx
	call bitput
	ld (CB + 12), a
	push hl
	push bc
	push de
	call togo
	pop de
	pop bc
	pop hl
3$:	exx
	dec de
	ld a, d
	or e
	exx
	jp z, end
	ld a, b
	or a
	jr nz, 4$
	ld d, (hl)
	inc hl
	ld b, #8
4$:	call bitput
	ld e, a
5$:	in a, (0x99)
	rlca
	jr c, 6$
	rrca
	rrca
	jr c, 5$
	jp end			; the edge: the command has ended
6$:	ld a, e
	out (0x9B), a
	jr 3$
; the next point -> A
bitput:	ld a, b
	sub c
	ld b, a
	ld a, d
	bit 3, c
	ret nz
	rlca
	rlca
	bit 1, c
	jr nz, 1$
	rlca
	rlca
	ld d, a
	and #15
	ret
1$:	ld d, a
	and #3
	ret
; reads a row, the registers 32 to 46 are ready (LMCM)
_rowget: ld c, e
	ld a, (_pw_n)
	ld b, a			; B = the bits that D has already
	ld d, (hl)
	ld a, #8
	sub b
1$:	srl d
	dec a
	jr nz, 1$
	exx
	ld de, (CB + 8)
	exx
	push hl
	push bc
	push de
	call begin
	ld a, #7
	call stat		; the old answer goes away
	ld a, #2
	call reg15
	call all
	pop de
	pop bc
	pop hl
3$:	in a, (0x99)
	rlca
	jr nc, 3$
	ld a, #7
	call stat
	ld e, a
	ld a, #2
	call reg15
	ld a, c
4$:	sla d
	dec a
	jr nz, 4$
	ld a, d
	or e
	ld d, a
	ld a, b
	add a, c
	ld b, a
	cp #8
	jr c, 5$
	ld (hl), d
	inc hl
	ld b, #0
5$:	exx
	dec de
	ld a, d
	or e
	exx
	jr nz, 3$
	ld a, b
	or a
	jr z, 7$
	ld a, #8
	sub b
6$:	sla d
	dec a
	jr nz, 6$
	ld (hl), d
7$:	jp end

; bytes one after the other from or to the video memory, the address is set. HL = the memory, DE = how many (not 0)
count:	ld b, e			; B, D = the turns of the loops
	ld a, e
	or a
	jr z, 1$
	inc d
1$:	ld c, #0x98
	ld a, (_pw_n)
	ld e, a
	ret
_vrd:	call count
1$:	inir
	dec d
	jr nz, 1$
	ret
_vwr:	call count
1$:	otir
	dec d
	jr nz, 1$
	ret
; the same moved by half a byte: pw_n has the upper half that waits
_vrd4:	call count
1$:	in a, (0x98)
	rrca
	rrca
	rrca
	rrca
	ld (hl), a
	and #15
	or e
	ld e, a
	ld a, (hl)
	ld (hl), e
	inc hl
	and #0xF0
	ld e, a
	djnz 1$
	dec d
	jr nz, 1$
	ld (_pw_n), a
	ret
_vwr4:	call count
1$:	ld a, (hl)
	inc hl
	rrca
	rrca
	rrca
	rrca
	ld c, a
	and #15
	or e
	out (0x98), a
	ld a, c
	and #0xF0
	ld e, a
	djnz 1$
	dec d
	jr nz, 1$
	ld (_pw_n), a
	ret

; from every bank
	.area _CODE
reg15:	reg 15
	ret
; u8 vstat(u8 n)
_vstat::
	di
	call reg15
	in a, (0x99)
	ex af, af'
	xor a
	call reg15
	ex af, af'
	ei
	ret
