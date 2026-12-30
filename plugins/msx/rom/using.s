; Numbers of PRINT USING: ##.## with + - ** $$ , ^^^^
	.module using
	.globl _toflt, _numstr, _out, _outs, _dig, _unpack
DAC	= 0xF7F6
NB	= 0xF7C5		; FBUFFR: the finished text
	.area _DATA3
vw:	.ds 1			; places before the point
vd:	.ds 1			; places behind it
vdot:	.ds 1			; these are 0 or a sign
vcomma:	.ds 1
vstar:	.ds 1
vplus:	.ds 1
vminus:	.ds 1			; behind the number: "-", "+"
vdollar:.ds 1
vex:	.ds 1
vk:	.ds 1			; the exponent that is printed
ve:	.ds 1			; the number has so many digits before the point
vsign:	.ds 1
vlen:	.ds 1
np:	.ds 2			; the next place in NB
	.area _CODE

; void fmtnum(u8 *p, u8 *end)
_fmtnum::
	push hl
	push de
	ld hl, #vw
	ld b, #11
	call clear
	pop de
	pop hl
	ld a, e
	sub l
	ld (vlen), a
	jr z, 20$
	ld b, a
	ld c, #1		; this is the first sign
1$:	ld a, (hl)
	inc hl
	cp #'.'
	jr nz, 2$
	ld (vdot), a
	jr 10$
2$:	cp #','
	jr nz, 3$
	ld (vcomma), a
	jr 8$
3$:	cp #'^'
	jr nz, 4$
	ld (vex), a
	jr 10$
4$:	cp #'-'
	jr z, 5$
	cp #'+'
	jr nz, 6$
	dec c
	jr nz, 5$
	ld (vplus), a
	jr 10$
5$:	ld (vminus), a
	jr 10$
6$:	cp #'*'
	jr nz, 7$
	ld (vstar), a
7$:	cp #'$'
	jr z, 11$
	cp #'\'
	jr nz, 12$
11$:	ld (vdollar), a
12$:	ld a, (vdot)
	or a
	ld de, #vd
	jr nz, 9$
8$:	ld de, #vw
9$:	ld a, (de)
	inc a
	ld (de), a
10$:	ld c, #0
	djnz 1$
20$:	call _toflt
	ld hl, #_dig
	ld b, #15
	call clear
	ld hl, #DAC
	ld a, (hl)
	rlca
	ld a, #'+'
	jr nc, 21$
	ld a, #'-'
21$:	ld (vsign), a
	ld a, (hl)
	or a
	jr z, 30$
	and #0x7F
	sub #64
	ld (ve), a
	call _unpack
	ld a, (vex)
	or a
	jr z, 25$
	ld hl, #vplus		; ^^^^: all places before the point are used, one of them for the sign
	ld a, (hl)
	inc hl
	or (hl)
	ld a, (vw)
	jr nz, 24$
	dec a
24$:	ld hl, #ve
	ld c, (hl)
	ld (hl), a
	ld a, c
	sub (hl)
	ld (vk), a
	jr 30$
25$:	ld a, (ve)
	or a
	jp m, 30$
	cp #15
	jr c, 30$
	call _numstr		; too long for this
	ld hl, #NB
	ld (hl), #' '
	push hl
	ld a, #'%'
	call _out
	pop hl
	jp _outs

30$:	ld a, (ve)		; so many digits stay
	ld hl, #vd
	add a, (hl)
	jp pe, 40$
	ld bc, #0
	ld d, b			; D = round up
	bit 7, a
	jr nz, 31$
	cp #14
	jr nc, 40$
	ld c, a
	ld hl, #_dig
	add hl, bc
	ld a, (hl)
	cp #5
	ccf
	rl d
31$:	ld hl, #_dig
	add hl, bc
	ld a, #14
	sub c
	ld b, a
	push hl
	call clear
	pop hl
	dec d
	jr nz, 40$
	ld b, c
	inc b
	jr 33$
32$:	dec hl
	inc (hl)
	ld a, (hl)
	cp #10
	jr nz, 40$
	ld (hl), #0
33$:	djnz 32$
	ld hl, #_dig + 12	; 99.9 gets one more digit
	ld de, #_dig + 13
	ld c, #13
	lddr
	ld a, #1
	ld (de), a
	ld hl, #vk
	ld a, (vex)
	or a
	jr nz, 34$
	inc hl
34$:	inc (hl)

40$:	ld hl, #NB
	ld (np), hl
	ld hl, #vplus
	ld a, (hl)
	or a
	ld a, (vsign)
	jr nz, 41$
	cp #'+'
	jr z, 42$
	inc hl
	inc (hl)
	dec (hl)
	jr nz, 42$
41$:	call put
42$:	ld a, (vdollar)
	or a
	ld a, #'$'
	call nz, put
	ld a, (ve)
	dec a
	jp m, 50$
	ld b, a			; the digits before the point: E = which, B = how many come behind it
	ld e, #0
43$:	ld a, (np)
	cp #NB - 0xF700 + 30
	jr nc, 52$
	ld a, e
	call putdig
	inc e
	ld a, b
	or a
	jr z, 52$
	ld a, (vex)
	or a
	jr nz, 46$
	ld a, (vcomma)
	or a
	jr z, 46$
	ld a, b
44$:	sub #3
	jr c, 46$
	jr nz, 44$
	ld a, #','
	call put
46$:	dec b
	jr 43$
50$:	ld a, (vw)		; a 0 before the point, when there is room for it
	or a
	jr z, 52$
	ld a, (vd)
	or a
	jr z, 51$
	ld hl, #np
	add a, (hl)
	sub #NB - 0xF700 - 1
	ld b, a
	ld a, (vex)
	or a
	jr z, 53$
	inc b
	inc b
	inc b
	inc b
53$:	ld a, (vminus)
	or a
	jr z, 54$
	inc b
54$:	ld a, (vlen)
	dec a
	cp b
	jr c, 52$
51$:	ld a, #'0'
	call put
52$:	ld a, (vdot)
	or a
	jr z, 60$
	call put
	ld a, (ve)
	ld e, a
	ld a, (vd)
	or a
	jr z, 60$
	ld b, a
55$:	ld a, (np)
	cp #NB - 0xF700 + 34
	jr nc, 60$
	ld a, e
	call putdig
	inc e
	djnz 55$
60$:	ld a, (vex)
	or a
	jr z, 64$
	ld a, #'E'
	call put
	ld a, (vk)
	ld b, a
	or a
	ld a, #'+'
	jp p, 61$
	xor a
	sub b
	ld b, a
	ld a, #'-'
61$:	call put
	ld a, b
	ld c, #'0' - 1
62$:	inc c
	sub #10
	jr nc, 62$
	add a, #10 + '0'
	ld b, a
	ld a, c
	call put
	ld a, b
	call put
64$:	ld a, (vminus)
	or a
	jr z, 66$
	ld b, a
	ld a, (vsign)
	cp #'+'
	jr nz, 65$
	cp b
	jr z, 65$
	ld a, #' '
65$:	call put
66$:	ld hl, (np)
	ld (hl), #0
	ld a, l
	sub #NB - 0xF700
	ld b, a
	ld a, (vlen)
	sub b
	jr z, 72$
	jr nc, 70$
	ld a, #'%'
	call _out
	jr 72$
70$:	ld b, a
71$:	push bc
	ld a, (vstar)
	or a
	jr nz, 73$
	ld a, #' '
73$:	call _out
	pop bc
	djnz 71$
72$:	ld hl, #NB
	jp _outs

; B bytes from HL on = 0
clear:	ld (hl), #0
	inc hl
	djnz clear
	ret
; digit A of the number into the text; B, C, D, E stay
putdig:	cp #14
	jr c, 1$
	xor a
	jr 2$
1$:	add a, #<_dig
	ld l, a
	ld h, #>_dig
	ld a, (hl)
2$:	add a, #'0'
; the sign A into the text
put:	ld hl, (np)
	ld (hl), a
	inc hl
	ld (np), hl
	ret
