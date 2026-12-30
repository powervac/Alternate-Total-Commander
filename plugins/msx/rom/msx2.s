; The screen: SCREEN, COLOR, sprites, VPOKE, PUT KANJI, DRAW
	.module msx2
	.include "m.inc"
	.globl neg16, _tp, _a, _vt, _ra, _rbc, _rde, _rhl, _fc, _syn, _evu, _evs, _ex, _var
	.globl _vreg, _vget, _vchk, vputa, vwrite, ver, eos, parb, mul8, _noyjk, _newstr
	.globl _cls2, _unmark, _clm, _baud, _xy, _mask, _logopf, _kdots
LINLEN	= 0xF3B0
NB	= 0xF7C5
DPPAGE	= 0xFAF5
LBUF	= 0xF55E
	.area _DATA5
cn:	.ds 1			; COLOR=(n, r, g, b)
cr:	.ds 1
cg:	.ds 1
cb:	.ds 1
	.area _CODE3

; ---- colours ----
pal:	.db 0x00, 0, 0x00, 0, 0x11, 6, 0x33, 7, 0x17, 1, 0x27, 3, 0x51, 1, 0x27, 6, 0x71, 1, 0x73, 3, 0x61, 6, 0x64, 6, 0x11, 4, 0x65, 2, 0x55, 5, 0x77, 7
; HL = where the picture of the palette lies in the video memory, for the colour A. Keeps DE
paltab:	.dw 0x0400, 0x2020, 0x1B80, 0x2020, 0x1B80, 0x7680, 0x7680, 0xFA80, 0xFA80
palad:	push de
	add a, a
	ld c, a
	ld b, #0
	ld a, (SCRMOD)
	or a
	jr nz, 1$
	ld a, (LINLEN)
	ld hl, #0x0F00
	cp #41
	jr nc, 2$
	xor a
1$:	add a, a
	ld e, a
	ld d, b
	ld hl, #paltab
	add hl, de
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
2$:	add hl, bc
	pop de
	ret
; the colour A = red and blue D, green E
setpal:	push af
	ld l, a
	ld a, #16
	call _vreg
	di
	ld a, d
	out (0x9A), a
	ld a, e
	out (0x9A), a
	ei
	pop af
	call palad
	ld a, d
	call vputa
	inc hl
	ld a, e
	jp vputa
; the colour A as the video memory has it -> D, E
getpal:	call palad
	call _vget
	ld d, a
	inc hl
	call _vget
	ld e, a
	ret
_newpal_::
	ld hl, #pal
	xor a
1$:	ld d, (hl)
	inc hl
	ld e, (hl)
	inc hl
	push hl
	push af
	call setpal
	pop af
	pop hl
	inc a
	cp #16
	jr nz, 1$
	ret
; COLOR=... and COLOR SPRITE...; Z = it is the usual COLOR
_color2_::
	call ver
	ret z
	call eos
	jr z, 1$
	cp #0xA1
	jr nz, 2$
1$:	call _newpal_
	jr 9$
2$:	HAVE EQ
	jr z, 5$
	HAVE 0x94
	jr nz, 1$
	HAVE 0x8C
	jr z, 4$
	xor a
3$:	push af
	call getpal
	pop af
	push af
	call setpal
	pop af
	inc a
	cp #16
	jr nz, 3$
	jr 9$
4$:	NEED LP
	EVB
	cp #16
	jp nc, _fc
	ld (cn), a
	call getpal		; what is left out stays: COLOR=(1,,3)
	ld a, d
	and #7
	ld (cb), a
	ld a, d
	rrca
	rrca
	rrca
	rrca
	and #7
	ld (cr), a
	ld a, e
	and #7
	ld (cg), a
	NEED COMMA
	ld de, #cr
	call 6$
	HAVE COMMA
	jr z, 41$
	ld de, #cg
	call 6$
	HAVE COMMA
	jr z, 41$
	ld de, #cb
	call 61$
41$:	NEED RP
	ld a, (cr)
	add a, a
	add a, a
	add a, a
	add a, a
	ld hl, #cb
	or (hl)
	ld d, a
	ld a, (cg)
	ld e, a
	ld a, (cn)
	call setpal
9$:	or #1
	ret
5$:	HAVE 0xC7
	ret z
	HAVE 0x24
	push af
	ld a, (SCRMOD)
	cp #4
	jp c, _fc
	call parb
	cp #32
	jp nc, _fc
	push af
	NEED EQ
	pop af
	pop bc
	push af
	ld a, b
	or a
	jr z, 7$
	call _evs
	pop af
	call sprcol
	ld de, (_a + 4)
	ld a, (_a + 3)
	ld b, a
	ld c, #16
51$:	ld a, b
	or a
	jr z, 9$
	dec b
	push bc
	ld a, (de)
	call vputa
	inc de
	inc hl
	pop bc
	dec c
	jr nz, 51$
	jr 9$
7$:	EVB
	ld c, a
	pop af
	call sprline
	jr 9$
6$:	CH			; 0 to 7 -> (DE)
	cp #COMMA
	ret z
61$:	push de
	EVB
	pop de
	cp #8
	jp nc, _fc
	ld (de), a
	ret
; ---- sprites ----
; HL = the colours (from SCREEN 4 on), the places or the pictures of the sprites
sprtab:	.db 0x1C, 0x1C, 0x74, 0xF8, 0x1B, 0x1E, 0x76, 0xFA, 0x38, 0x38, 0x78, 0xF0
sprpt:	ld a, #8
	jr spr
sprat:	ld a, #4
	jr spr
sprcols: xor a
spr:	ld hl, #sprtab
	add a, l
	ld l, a
	jr nc, 1$
	inc h
1$:	ld a, (SCRMOD)
	sub #4
	jr c, 2$
	inc hl
	jr z, 2$
	inc hl
	sub #3
	jr c, 2$
	inc hl
2$:	ld h, (hl)
	ld l, #0
	ret
; HL = HL + A * 16, * 8, * 4
add16:	ld c, #16
	jr adds
add8:	ld c, #8
	jr adds
add4:	ld c, #4
adds:	ld b, #0
	push de
	ld d, b
	ld e, a
1$:	add hl, de
	dec c
	jr nz, 1$
	pop de
	ret
sprcol:	push af
	call sprcols
	pop af
	jr add16
; the sprite A gets the colour C
sprline: ld e, c
	call sprcol
	ld d, #16
1$:	ld a, e
	call vputa
	inc hl
	dec d
	jr nz, 1$
	ret
; the bit "32 points to the left" is in the colours: E
sprshift: ld a, (SCRMOD)
	cp #4
	ret c
	ld a, (cn)
	call sprcol
	ld d, #16
1$:	call _vget
	and #0x7F
	or e
	call vputa
	inc hl
	dec d
	jr nz, 1$
	ret
; void page_(u8 seen, u8 drawn)
_page_::
	ld h, l
	ld l, a
	ld a, (SCRMOD)
	cp #7
	ld a, #3
	jr c, 1$
	ld a, #1
1$:	cp l
	jr c, 9$
	cp h
9$:	jp c, _fc
	ld (DPPAGE), hl
	ld a, l
	rrca
	rrca
	rrca
	ld e, a			; the page * 32
	ld a, (SCRMOD)
	cp #7
	jr nc, 2$
	push hl
	ld a, #11
	call _vreg
	ld a, e
	rrca
	or #0x0F
	jr 3$
2$:	ld a, l
	add a, a
	inc a
	ld l, a
	push hl
	ld a, #11
	call _vreg
	ld a, e
	or #0x1E
3$:	ld l, a
	ld a, #6
	call _vreg
	pop hl
	ld a, e
	or #0x1F
	ld l, a
	ld a, #2
	jp _vreg
; after CHGMOD of the BIOS
mode2:	ld a, (SCRMOD)		; SCREEN 10 to 12 keep their picture
	cp #8
	jr nz, 1$
	ld a, (0xFFFA)
	and #8
	ld c, a
	jr nz, 11$
1$:	ld c, #0
	ld hl, #0
	ld (DPPAGE), hl
11$:	xor a
	ld (LOGOPR), a
	push bc
	call ver
	pop bc
	ret z
	push bc
	call _newpal_
	pop bc
	ld a, (SCRMOD)
	cp #4
	ret c
	jr z, 2$
	ld a, c
	or a
	jr nz, 2$
	call _cls2
	xor a
	ld l, a
	call _page_
2$:	ld e, #0		; no sprites
3$:	call sprat
	ld a, e
	call add4
	ld a, #217
	call vputa
	inc hl
	xor a
	call vputa
	inc hl
	call picno
	inc hl
	ld a, (FORCLR)
	and #15
	push de
	push af
	call vputa
	pop bc
	pop de
	ld c, b
	ld a, e
	push de
	call sprline
	pop de
	inc e
	bit 5, e
	jr z, 3$
	ret
; the sprite E has the picture E
picno:	ld a, e
; the picture A: four numbers for a big one
picput:	ld c, a
	call big
	ld a, c
	jr z, 1$
	add a, a
	add a, a
1$:	jp vputa
; NZ = the sprites have 16 * 16 points
big:	ld a, (0xF3E0)
	and #2
	ret
_s_vpoke_::
	call _evu
	push de
	ex de, hl
	call _vchk
	NEED COMMA
	EVB
	pop hl
	jp vputa
_s_screen_::
	CH
	cp #COMMA
	jp z, 6$
	EVB
	ld e, a			; the new one
	call ver
	ld c, a
	ld b, #3
	jr z, 1$
	ld b, #8
	dec a
	jr z, 1$
	ld b, #12
1$:	ld a, b
	cp e
	jp c, _fc
	ld a, e
	cp #9
	jp z, _fc
	ld d, #0		; D = the bits of SCREEN 10 to 12 that were set
	ld a, (SCRMOD)
	cp #8
	jr nz, 2$
	ld a, (0xFFFA)
	and #0x18
	ld d, a
2$:	ld a, e
	cp #10
	jr c, 21$
	ld a, d
	or a
	jr nz, 4$
21$:	push de
	push bc
	ld a, (SCRMOD)
	cp #5
	jr c, 22$
	di
	xor a
	out (0x99), a
	ld a, #0x8E
	out (0x99), a
	ei
22$:	pop bc
	ld a, c
	or a
	call nz, _noyjk
	pop de
	push de
	ld a, e
	cp #8
	jr c, 23$
	ld a, #8
23$:	BIO 0x5F
	call mode2
	pop de
	ld d, #0
4$:	ld a, e
	cp #10
	jr c, 5$
	ld l, #24
	cp #12
	jr nz, 41$
	ld l, #8
41$:	ld a, (0xFFFA)
	and #7
	or l
	ld l, a
	ld a, #25
	call _vreg
	ld hl, #0xFAFC
	res 5, (hl)
	ld a, e
	cp #10
	jr z, 42$
	set 5, (hl)
42$:	cp #12
	jr z, 5$
	ld a, d
	cp #8
	call z, _unmark
5$:	ld hl, #0
	ld (GX), hl
	ld (GY), hl
	call _clm
6$:	HAVE COMMA
	ret z
	CH
	cp #COMMA
	jr z, 9$
	EVB			; the size of the sprites
	cp #4
	jp nc, _fc
	ld e, a
	ld a, (0xF3E0)
	and #0xFC
	or e
	ld b, a
	ld c, #1
	BIO 0x47
	ld a, (SCRMOD)
	cp #4
	call nc, mode2
	ld a, (SCRMOD)
	or a
	jr z, 9$
	call sprpt		; the pictures of the sprites go away
7$:	xor a
	call vputa
	inc hl
	ld a, h
	and #7
	or l
	jr nz, 7$
9$:	ld e, #0		; the click of the keys, the speed of the tape, the printer, interlace
10$:	push de
	HAVE COMMA
	pop de
	ret z
	inc e
	call ver
	ld a, #3
	jr z, 101$
	inc a
101$:	cp e
	jp c, _syn
	CH
	cp #COMMA
	jr z, 10$
	push de
	ld a, e
	cp #2
	jr nz, 102$
	call _baud
	pop de
	jr 10$
102$:	EVB
	pop de
	ld hl, #0xF3DB
	ld d, e
	dec d
	jr z, 103$
	ld hl, #0xF417
	dec d
	dec d
	jr nz, 104$
103$:	ld (hl), a
	jr 10$
104$:	cp #4
	jp nc, _fc
	ld c, a			; bit 0 -> 3, bit 1 -> 2
	ld a, (0xFFE8)
	and #0xF3
	bit 0, c
	jr z, 106$
	or #8
106$:	bit 1, c
	jr z, 107$
	or #4
107$:	ld l, a
	ld a, #9
	call _vreg
	jr 10$

_s_put_::
	NEED 0xC7
	EVB
	cp #32
	jp nc, _fc
	ld (cn), a
	ld a, (SCRMOD)
	or a
	jp z, _fc
	NEED COMMA
	CH
	cp #COMMA
	call nz, _xy
	xor a
	ld (cg), a		; 1 = there is a colour
	HAVE COMMA
	jr z, 1$
	CH
	cp #COMMA
	jr z, 1$
	EVB
	ld (cr), a
	ld b, a
	ld a, #1
	ld (cg), a
	ld a, (SCRMOD)
	cp #4
	jr c, 1$
	bit 7, b
	jp nz, _fc
1$:	ld hl, (GX)
	ld e, #0
	bit 7, h
	jr z, 2$
	ld bc, #32
	add hl, bc
	ld e, #0x80
2$:	ld d, l
	call sprat
	ld a, (cn)
	call add4
	ld a, (GY)
	call vputa
	inc hl
	ld a, d
	call vputa
	inc hl
	push hl
	inc hl
	ld a, (SCRMOD)
	cp #4
	jr nc, 3$
	call _vget
	and #15
	or e
	call vputa
3$:	ld a, (cg)
	or a
	jr z, 5$
	ld a, (SCRMOD)
	cp #4
	ld a, (cr)
	jr nc, 4$
	cp #16			; the place is written already then, as on the original
	jr nc, 41$
	or e
	call vputa
	jr 6$
41$:	jp _fc
4$:	or e
	ld c, a
	ld a, (cn)
	call sprline
	jr 6$
5$:	call sprshift
6$:	HAVE COMMA
	ld a, (cn)		; no picture given: the one with the number of the sprite
	jr z, 7$
	EVB
7$:	pop hl
	jp picput
; PUT KANJI (x,y),code,colour,operation,rows: 0 = all 16 rows, 1 = the even ones, 2 = the odd ones. The letters are behind the ports D8h-DBh
_s_kanji_::
	ld a, (SCRMOD)
	cp #5
	jp c, _fc
	CH
	cp #COMMA
	call nz, _xy
	NEED COMMA
	call _evu
	push de
	xor a
	ld (cg), a
	ld (LOGOPR), a
	ld a, (FORCLR)
	ld (cr), a
	HAVE COMMA
	jr z, 3$
	CH
	cp #COMMA
	jr z, 1$
	EVB
	ld (cr), a
1$:	HAVE COMMA
	jr z, 3$
	CH
	cp #COMMA
	call nz, _logopf
	HAVE COMMA
	jr z, 3$
	EVB
	cp #3
	jp nc, _fc
	ld (cg), a
3$:	ld a, (cr)
	call _mask
	ld (cr), a
	pop de
	ld a, e
	sub #0x21
	cp #94
	ret nc			; there is no such letter
	ld a, d
	ld bc, #0x04D8
	sub #0x21
	cp #0x29 - 0x21
	jr nc, 4$
	inc a
	ld b, #0
	jr 5$
4$:	sub #0x30 - 0x21
	ret c
	cp #0x75 - 0x30
	ret nc
	cp #0x20
	jr c, 5$
	sub #0x20
	ld bc, #0x00DA
5$:	ld l, a			; * 96
	ld h, #0
	push de
	ld d, h
	ld e, l
	add hl, hl
	add hl, de
	pop de
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld a, e
	sub #0x20
	add a, l
	ld l, a
	jr nc, 6$
	inc h
6$:	ld a, h
	add a, b
	ld h, a
	ld a, l
	and #63
	out (c), a
	add hl, hl
	add hl, hl
	inc c
	out (c), h
	ld hl, #LBUF
	ld b, #32
	ld d, #0xFF
7$:	in a, (c)
	ld (hl), a
	inc hl
	and d
	ld d, a
	djnz 7$
	ld a, c
	cp #0xDB
	jr nz, 8$
	inc d
	ret z			; no ROM with the second level
8$:	ld hl, (GX)
	bit 7, h
	jr nz, 11$
	ld de, (GY)
	bit 7, d
	jr nz, 11$
	ld a, (cg)
	ld c, a
	srl c			; the row: 0 or 1, 2 = the first one is the second
	add a, #0xFF
	sbc a, a
	neg
	inc a
	ld b, a			; steps of 1 or 2
9$:	push bc
	ld a, c
	and #7
	bit 3, c
	jr z, 10$
	or #16
10$:	add a, #<LBUF
	ld l, a
	ld h, #>LBUF
	ld b, (hl)
	ld a, l
	add a, #8
	ld l, a
	ld c, (hl)
	ld (_rbc), bc
	ld a, (cr)
	ld (_ra), a
	ld hl, (GX)
	push de
	call _kdots
	pop de
	inc de
	pop bc
	ld a, c
	add a, b
	ld c, a
	cp #16
	jr c, 9$
11$:	ld hl, (GX)
	ld de, #16
	add hl, de
	ld (GX), hl
	ret
; the picture of the sprite A -> HL, B = its bytes
sprnum:	push af
	call sprpt
	call big
	ld b, #8
	jr z, 1$
	pop af
	and #63
	call add16
	call add16
	ld b, #32
	ret
1$:	pop af
	call add8
	ld b, #8
	ret
; SPRITE$(n) as a value
_getsprite_::
	NEED 0x24
	call parb
	call sprnum
	push hl
	push bc
	ld a, b
	call _newstr
	pop bc
	pop hl
	ld de, (_a + 4)
1$:	push bc
	call _vget
	pop bc
	ld (de), a
	inc de
	inc hl
	djnz 1$
	ret
	.area _CODE4
_s_sprite_::
	call parb
	push af
	NEED EQ
	call _evs
	ld a, (SCRMOD)
	or a
	jp z, _fc
	pop af
	call sprnum
	ld a, (_a + 3)
	cp b
	jr c, 1$
	ld a, b
1$:	push hl
	push bc
	push af
	ld de, (_a + 4)
	ld c, a
	ld b, #0
	or a
	call nz, vwrite		; in one piece
	pop af
	pop bc
	pop hl
	ld e, a
	ld d, #0
	add hl, de
	ld a, b
	sub e
	ret z
	ld b, a
2$:	push bc
	xor a
	call vputa
	pop bc
	inc hl
	djnz 2$
	ret

; ---- DRAW and COLOR ----
	.globl _macro, _mblank, _mcmd, _mch, _mnum, _mgot, _rc, _drawto
SCALE	= 0xFCBC		; DRWSCL, DRWANG: S and A stay for the next DRAW
ANGLE	= 0xFCBD
; DE = -DE
; DE * S / 4 -> DE
scale:	ld a, (SCALE)
	or a
	jr nz, 1$
	ld a, #4
1$:	call mul8
	bit 7, h
	jr z, 2$
	inc hl
	inc hl
	inc hl
2$:	sra h
	rr l
	sra h
	rr l
	ex de, hl
	ret
; A times (-1, 0, 1) the number HL -> DE
times:	ld de, #0
	or a
	ret z
	ld d, h
	ld e, l
	rlca
	ret nc
	jp neg16
dirs:	.db 0, -1, 1, -1, 1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1
dcol0:	ld a, (ATRBYT)
dcol:	call _mask
	ld (ATRBYT), a
	ld (_rc), a
	ret
names:	.ascii "UERFDGLH"
_s_draw_::
	ld a, (SCRMOD)
	cp #2
	jp c, _fc
	call _evs
	ld hl, (STREND)
	inc h
	call _macro
	call _mblank
	cp #0x3B
	jp z, _fc
	call dcol0
	xor a
	ld (LOGOPR), a
again:	xor a
	ld (cn), a		; bit 0 = B, bit 1 = N
draw:	call _mcmd
	or a
	ret z
	ld hl, #draw
	push hl
	ld hl, #cn
	cp #'B'
	jr nz, 10$
	set 0, (hl)
	ret
10$:	cp #'N'
	jr nz, 12$
	set 1, (hl)
	ret
12$:	cp #'C'
	jr nz, 14$
	ld hl, #16
	call _mnum
	ld a, e
	jr dcol
14$:	cp #'S'
	jr nz, 15$
	ld hl, #256
	call _mnum
	ld a, d
	or a
	jp nz, _fc
	ld a, e
	ld (SCALE), a
	ret
15$:	cp #'A'
	jr nz, 16$
	ld hl, #4
	call _mnum
	ld a, e
	cp #4
	jp nc, _fc
	ld (ANGLE), a
	ret
16$:	cp #'M'
	jr nz, 20$
	call _mblank
	push af
	ld hl, #0
	call _mnum
	push de
	call _mch
	cp #0x3B
	jr nz, 17$
	ld a, (_mgot)
	cp #2
	jr nz, 18$
	call _mch
17$:	cp #COMMA
18$:	jp nz, _fc
	ld hl, #0
	call _mnum
	ld a, (_mgot)
	or a
	jp z, _fc
	pop hl
	pop af
	cp #'+'
	jr z, 181$
	cp #'-'
	jr nz, 30$
181$:	ld a, (ANGLE)		; A turns this too
	and #3
	ld b, a
	inc b
	jr 191$
19$:	ex de, hl
	call neg16
191$:	djnz 19$
	push hl
	call scale
	pop hl
	push de
	ex de, hl
	call scale
	pop hl			; HL = the way in y, DE = in x
	jr 25$
20$:	ld hl, #names
	ld bc, #8
	cpir
	jp nz, _fc
	ld a, (ANGLE)
	add a, a
	ld b, a
	ld a, #7
	sub c
	sub b
	and #7
	push af
	ld hl, #1
	call _mnum
	call scale
	pop af
	push de
	add a, a
	ld e, a
	ld d, #0
	ld hl, #dirs
	add hl, de
	ld a, (hl)
	inc hl
	ld c, (hl)
	pop hl
	call times
	push de
	ld a, c
	call times
	pop hl
	ex de, hl
25$:	ld bc, (GY)
	add hl, bc
	ex de, hl
	ld bc, (GX)
	add hl, bc
30$:	pop af			; (draw)
	push hl
	push de
	ld a, (cn)
	rrca
	call nc, _drawto
	pop de
	pop hl
	ld a, (cn)
	bit 1, a
	jr nz, 31$
	ld (GX), hl
	ld (GY), de
31$:	jp again
_s_color_::
	call _color2_
	ret nz
	CH
	cp #0x3D
	jp z, _fc
	ld hl, #FORCLR
	cp #COMMA
	call nz, 9$
	HAVE COMMA
	jr z, 2$
	CH
	ld hl, #BAKCLR
	cp #COMMA
	call nz, 9$
	HAVE COMMA
	ld hl, #0xF3EB
	call nz, 9$
2$:	ld a, (FORCLR)
	ld (ATRBYT), a
	ld b, a
	ld a, (SCRMOD)
	cp #5
	jr c, 4$
	cp #8
	ld a, (0xF3EB)
	jr z, 3$
	and #15
	ld c, a
	ld a, b
	rlca
	rlca
	rlca
	rlca
	and #0xF0
	or c
3$:	ld l, a
	ld a, #7
	jp _vreg
4$:	BIO 0x62
	ret
9$:	push hl
	EVB
	call _mask
	pop hl
	ld (hl), a
	ret

	.area _CODE6
; void entry_(u16 at): the entries for hook(), at = the address + 3. HL = the text, DE = a number
_entry_::
	xor a
	ld (_ra), a
	ld bc, #0x67D3		; FRESTR: where length and address of the text are
	or a
	sbc hl, bc
	jr nz, 1$
	ld hl, (0xF7F8)
	jr 9$
1$:	ld de, #0x67D3 - 0x4669	; CHRGTR
	add hl, de
	ld a, h
	or l
	jr nz, 2$
	ld hl, (_tp)
	inc hl
	ld (_tp), hl
	jr 8$
2$:	ld de, #0x4669 - 0x5432	; a number up to 65535
	add hl, de
	ld a, h
	or l
	jr nz, 3$
	call _evu
	ld (_rde), de
	jr 8$
3$:	ld de, #0x5432 - 0x521F	; a byte
	add hl, de
	ld a, h
	or l
	jr nz, 4$
	EVB
	ld l, a
	ld h, #0
	ld (_rde), hl
	ld a, #1
	ld (_ra), a
8$:	CH
	ld hl, (_tp)
9$:	ld (_rhl), hl
	ret
4$:	CH			; FRMEVL; a variable alone gives its own place, so the program can write into it
	ld hl, (_tp)
	push hl
	sub #'A'
	cp #26
	jr nc, 6$
	ld a, #1
	call _var
	push de
	ld a, (_vt)
	cp #3
	jr nz, 5$
	call eos
	jr z, 7$
	cp #COMMA
	jr z, 7$
	cp #RP
	jr z, 7$
	cp #0xA1
	jr z, 7$
5$:	pop de
6$:	pop hl
	ld (_tp), hl
	call _ex
	ld a, (_a)
	ld (0xF663), a
	cp #3
	jr nz, 8$
	ld a, (_a + 3)
	ld (0xF7F0), a
	ld hl, (_a + 4)
	ld (0xF7F1), hl
	ld hl, #0xF7F0
	jr 71$
7$:	pop hl
	pop de
	ld a, #3
	ld (0xF663), a
71$:	ld (0xF7F8), hl
	jr 8$
