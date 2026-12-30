; Numbers to text and back
	.module num
	.globl ten16, _a, _seti, _error, _syn, _dround
DAC	= 0xF7F6
NB	= 0xF7C5		; FBUFFR
	.area _DATA5
_dig::	.ds 18			; the digits of DAC
vdot:	.ds 1
vneg:	.ds 1
vany:	.ds 1
vn:	.ds 1
vc:	.ds 1

; ---- for all the banks ----
	.area _CODE
; the 14 digits of DAC -> _dig
_unpack::
	ld hl, #DAC + 1
	ld de, #_dig
	ld b, #7
1$:	ld a, (hl)
	rrca
	rrca
	rrca
	rrca
	call 2$
	ld a, (hl)
	inc hl
	call 2$
	djnz 1$
	ret
2$:	and #15
	ld (de), a
	inc de
	ret
; the sign at HL, 0 = HL is DE, the end of the text
gc::	ld a, l
	cp e
	jr nz, 1$
	ld a, h
	cp d
	jr nz, 1$
	xor a
	ret
1$:	ld a, (hl)
	ret
; the same without spaces before it
gcs::	call gc
	cp #' '
	ret nz
	inc hl
	jr gcs
; a letter as a capital
up::	cp #'a'
	ret c
	cp #'z' + 1
	ret nc
	sub #32
	ret
; carry = a digit
isdig::	cp #'0'
	ccf
	ret nc
	cp #'9' + 1
	ret
; a number with the base C (2, 8, 16) from HL on, the text ends at DE -> BC, HL behind it
radix::	push hl
	ld hl, #0
	ex (sp), hl		; the number is on the stack
1$:	call gc
	cp #'a'
	jr c, 2$
	sub #32
2$:	sub #'0'
	cp #10
	jr c, 3$
	cp #17
	jr c, 6$
	sub #7
3$:	cp c
	jr nc, 6$
	ld b, a
	ex (sp), hl
	ld a, c
4$:	srl a
	jr c, 5$
	add hl, hl
	jr nc, 4$
	ld a, #6
	jp _error
5$:	ld a, l
	or b
	ld l, a
	ex (sp), hl
	inc hl
	jr 1$
6$:	pop bc
	ret

	.area _CODE
st0:	ld a, #'0'
st:	ld (de), a
	inc de
	ret
; HL as a number -> DE, with a 0 behind it
dec16:	xor a
1$:	push af
	ld bc, #0x100A
	xor a
2$:	add hl, hl
	rla
	cp c
	jr c, 3$
	sub c
	inc l
3$:	djnz 2$
	add a, #'0'
	ld c, a
	ld a, h
	or l
	ld a, c
	jr nz, 1$
4$:	ld (de), a
	or a
	ret z
	inc de
	pop af
	jr 4$
; void numstr_(void): the number in a as text, with the place for the sign
_numstr_::
	ld de, #NB
	ld a, (_a)
	cp #2
	jr nz, 2$
	ld hl, (_a + 3)
	ld a, #' '
	bit 7, h
	jr z, 1$
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
	ld a, #'-'
1$:	call st
	jr dec16
2$:	ld hl, #DAC
	ld a, (hl)
	rlca
	ld a, #' '
	jr nc, 3$
	ld a, #'-'
3$:	call st
	ld a, (hl)
	and #0x7F
	jr nz, 4$
	call st0
	jr 30$
4$:	sub #64
	push af
	push de
	call _unpack
	pop de
	pop af
	ld b, a			; B = the exponent
	ld hl, #_dig + 13
	ld c, #14		; C = so many digits without the zeros at the end
5$:	ld a, (hl)
	or a
	jr nz, 6$
	dec hl
	dec c
	jr nz, 5$
	inc c
6$:	ld hl, #_dig
	ld a, b
	inc a
	cp #16
	jr nc, 20$
7$:	ld a, b
	dec a
	jp m, 9$
	ld b, a
	ld a, c
	or a
	jr z, 8$
	call dg
	jr 7$
8$:	call st0
	jr 7$
9$:	ld a, c
	or a
	jr z, 30$
	ld a, #'.'
	call st
	bit 7, b
	call nz, st0
	call rest
	jr 30$
20$:	push bc
	call dg
	ld a, c
	or a
	ld a, #'.'
	call nz, st
	call rest
	pop bc
	ld a, #'E'
	call st
	dec b
	ld a, #'+'
	bit 7, b
	jr z, 21$
	xor a
	sub b
	ld b, a
	ld a, #'-'
21$:	call st
	ld a, b
	ld c, #'0' - 1
22$:	inc c
	sub #10
	jr nc, 22$
	add a, #10 + '0'
	ld b, a
	ld a, c
	call st
	ld a, b
	call st
30$:	xor a
	ld (de), a
	ret
; C digits
rest:	inc c
1$:	dec c
	ret z
	call dg
	inc c
	jr 1$
dg:	dec c
	ld a, (hl)
	inc hl
	add a, #'0'
	jp st

; - or + at HL: behind it; Z = it was -
sign:	call gcs
	cp #'+'
	jr z, 1$
	cp #'-'
	ret nz
	inc hl
	ret
1$:	inc hl
	or a
	ret
; u8 *val_(u8 *p, u8 *end): text -> number in a, returns what follows
_val_::	push hl
	ld hl, #vdot
	xor a
	ld (hl), a
	inc hl
	ld (hl), a
	inc hl
	ld (hl), a
	inc hl
	ld (hl), a
	pop hl
	ld b, a			; BC = the exponent
	ld c, a
	call sign
	jr nz, 1$
	ld a, #0x80
	ld (vneg), a
1$:	call gc
	cp #'&'
	jr nz, 10$
	inc hl
	call gc
	and #0xDF
	ld c, #16
	cp #'H'
	jr z, 2$
	ld c, #8
	cp #'O'
	jr z, 2$
	ld c, #2
	cp #'B'
	jp nz, _syn
2$:	inc hl
	call radix
	jp setbc
10$:	call gcs
	cp #'.'
	jr nz, 11$
	ld a, (vdot)
	or a
	jr nz, 20$
	inc a
	ld (vdot), a
	jr 15$
11$:	sub #'0'
	cp #10
	jr nc, 20$
	push hl
	ld (vc), a
	ld hl, #vany
	ld (hl), #1
	inc hl
	or (hl)
	jr z, 13$
	ld a, (hl)
	cp #15
	jr nc, 12$
	inc (hl)
	add a, #<_dig
	ld l, a
	ld h, #>_dig
	ld a, (vc)
	ld (hl), a
12$:	ld a, (vdot)
	or a
	jr nz, 14$
	inc bc
	jr 14$
13$:	ld a, (vdot)
	or a
	jr z, 14$
	dec bc
14$:	pop hl
15$:	inc hl
	jr 10$
20$:	ld a, (vany)
	or a
	jr z, 26$
	call gc
	and #0xDE		; D, E
	cp #'D'
	jr nz, 26$
	ld a, #1
	ld (vdot), a
	push bc
	inc hl
	call sign
	push af
	ld bc, #0
21$:	call gcs
	sub #'0'
	cp #10
	jr nc, 23$
	push hl
	ld h, a
	ld a, b
	cp #4
	jr nc, 22$		; that many are too many in any case
	ld a, h
	call ten16
	ld b, h
	ld c, l
22$:	pop hl
	inc hl
	jr 21$
23$:	pop af
	ex (sp), hl
	jr z, 24$
	add hl, bc
	jr 25$
24$:	or a
	sbc hl, bc
25$:	ld b, h
	ld c, l
	pop hl
	jr 28$
26$:	call gc
	cp #'%'
	jr z, 27$
	cp #'!'
	jr z, 27$
	cp #'#'
	jr nz, 28$
27$:	inc hl
28$:	ld a, (vn)
	or a
	jr nz, many
zero:	ld bc, #0
setbc:	push hl			; BC with the sign
	ld h, b
	ld l, c
	ld a, (vneg)
	or a
	jr z, 1$
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
1$:	call _seti
	pop de
	ret
many:	push hl
	ld hl, #vdot		; up to 5 digits without a point: a whole number?
	cp #6
	jr nc, 33$
	bit 0, (hl)
	jr nz, 33$
	push bc
	ld b, a
	ld hl, #0
	ld de, #_dig
31$:	push bc
	ld b, h
	ld c, l
	add hl, hl
	add hl, hl
	add hl, bc
	add hl, hl		; only this one and the next can be too much
	jr c, 32$
	ld a, (de)
	inc de
	ld c, a
	ld b, #0
	add hl, bc
	jr c, 32$
	pop bc
	djnz 31$
	bit 7, h
	jr nz, 325$
	pop bc
	ld b, h
	ld c, l
	pop hl
	jr setbc
32$:	pop bc
325$:	pop bc
33$:	ld hl, #_dig		; zeros behind the digits
	ld de, #DAC + 1
	ld a, (vn)
	push bc
	ld c, a
	ld b, #8
34$:	call digit
	rlca
	rlca
	rlca
	rlca
	ld (de), a
	call digit
	ex de, hl
	or (hl)
	ld (hl), a
	inc hl
	ex de, hl
	djnz 34$
	pop bc
	ld hl, #64
	add hl, bc
	ld a, h
	or a
	jr nz, 35$
	or l
	jp p, 36$
35$:	ld a, #6
	jp _error
36$:	pop hl
	jr z, zero
	push hl
	ld hl, #vneg
	or (hl)
	ld (DAC), a
	ld a, #8
	ld (_a), a
	call _dround
	pop de
	ret
; the next of C digits, then 0
digit:	ld a, c
	or a
	ret z
	dec c
	ld a, (hl)
	inc hl
	ret
