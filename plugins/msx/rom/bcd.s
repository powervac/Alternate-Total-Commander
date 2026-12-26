; Decimal numbers: sign and exponent (excess 64) in the first byte, then 14 digits, two in a byte; the value is 0.d1d2d3... * 10^exponent.
; The first number and every result lie in DAC, the second one in ARG, the places that the MSX has for them. Results are rounded to 14 digits.
	.module bcd
	.globl _error
DAC	= 0xF7F6
ARG	= 0xF847
TAB	= 0xF806		; ARG times 1, 2, 4 and 8 (four times 8 bytes, all in one page)
PRO	= 0xF826		; the product or the quotient
	.area _CODE

; void argset(u8 *p), dacset(u8 *p), dacget(u8 *p), dac2arg(void): copies of 8 bytes
_argset::
	ld de, #ARG
	jr cp8
_dac2arg::
	ld hl, #DAC
	ld de, #ARG
	jr cp8
_dacset::
	ld de, #DAC
	jr cp8
_dacget::
	ex de, hl
	ld hl, #DAC
cp8:	.rept 8
	ldi
	.endm
	ret

_dneg::
	ld hl, #DAC
neg0:	ld a, (hl)
	or a
	ret z
	xor #0x80
	ld (hl), a
	ret

; DAC = DAC - ARG, DAC + ARG
_dsub::
	ld hl, #ARG
	call neg0
_dadd::
	ld a, (ARG)
	and #0x7F
	ret z
	ld b, a
	ld a, (DAC)
	and #0x7F
	jr nz, 1$
	ld hl, #ARG
	jr _dacset
1$:	sub b
	jr nc, 3$
	neg
	push af
	ld hl, #DAC
	ld de, #ARG
	ld b, #8
2$:	ld c, (hl)
	ld a, (de)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc de
	djnz 2$
	pop af
3$:	cp #16
	ret nc
	ld hl, #DAC+8		; two more digits
	ld (hl), #0
	ld hl, #ARG+8
	ld (hl), #0
	or a
	jr z, 7$
	srl a			; the smaller number moves to the right: a whole number of bytes
	push af
	jr z, 5$
	ld c, a
	ld b, #0
	ld de, #ARG+8
	ld h, d
	ld a, e
	sub c
	ld l, a
	ld a, #8
	sub c
	push bc
	ld c, a
	lddr
	pop bc
	ld b, c
	xor a
45$:	ld (de), a
	dec de
	djnz 45$
5$:	pop af
	jr nc, 7$		; and one digit
	ld hl, #ARG+1
	call shr1
7$:	ld a, (DAC)
	ld hl, #ARG
	xor (hl)
	ld de, #DAC+8
	ld hl, #ARG+8
	jp m, 9$
	or a
	.rept 8
	ld a, (de)
	adc a, (hl)
	daa
	ld (de), a
	dec e
	dec l
	.endm
	jp nc, round
	ld hl, #DAC+1
	ld a, #1
	call shr
	call incexp
	jp round
9$:	or a
	.rept 8
	ld a, (de)
	sbc a, (hl)
	daa
	ld (de), a
	dec e
	dec l
	.endm
	jr nc, norm
	ld hl, #DAC+8
	ld b, #8
	or a
10$:	ld a, #0
	sbc a, (hl)
	daa
	ld (hl), a
	dec hl
	djnz 10$
	ld a, (hl)
	xor #0x80
	ld (hl), a

; leading zeros go away; DAC+1.. are 16 digits
norm:	ld hl, #DAC
	ld a, (hl)
	and #0x7F
	ld c, a
	ld b, #8
1$:	ld a, (DAC+1)
	or a
	jr nz, 2$
	push bc
	ld hl, #DAC+2
	ld de, #DAC+1
	ld bc, #7
	ldir
	xor a
	ld (de), a
	pop bc
	dec c
	dec c
	djnz 1$
	jp zero
2$:	and #0xF0
	jr nz, 3$
	push bc
	ld hl, #DAC+8
	call shl
	pop bc
	dec c
3$:	ld a, c
	dec a
	jp m, zero
	ld hl, #DAC
	ld a, (hl)
	and #0x80
	or c
	ld (hl), a

; void dround(void): 16 digits -> 14
_dround::
round:	ld a, (DAC+8)
	cp #0x50
	ret c
	ld hl, #DAC+7
	ld b, #7
up:	scf
1$:	ld a, (hl)
	adc a, #0
	daa
	ld (hl), a
	ret nc
	dec hl
	djnz 1$
	ld a, #0x10
	ld (DAC+1), a
incexp:	ld hl, #DAC
	inc (hl)
	ld a, (hl)
	and #0x7F
	ret nz
ovf:	ld a, #6
	jp _error
zero:	xor a
	ld (DAC), a
	ret

; 16 digits from (hl) on, one place to the right, a comes in; to the left, (hl) is the last byte
shr1:	xor a
shr:	.rept 8
	rrd
	inc hl
	.endm
	ret
shl:	xor a
	ld b, #8
1$:	rld
	dec hl
	djnz 1$
	ret

; round DAC to 6 digits
_dsng::
	ld hl, #DAC+4
	ld a, (hl)
	cp #0x50
	push af
	xor a
	.rept 4
	ld (hl), a
	inc hl
	.endm
	pop af
	ret c
	ld hl, #DAC+3
	ld b, #3
	jr up

; signed char dcmp(void): DAC - ARG: -1, 0, 1
_dcmp::
	ld hl, #DAC
	ld de, #ARG
	ld a, (de)
	xor (hl)
	jp p, 1$
	ld a, (hl)		; not the same sign
	or a
	jp m, 3$
	jr 2$
1$:	ld a, (hl)
	or a
	jr z, 5$
	add a, a
	ex af, af'		; carry = both are negative
	ld b, #8
4$:	ld a, (de)
	cp (hl)
	jr nz, 6$
	inc hl
	inc de
	djnz 4$
	xor a
	ret
5$:	ld a, (de)
	or a
	ret z
	jr 3$
6$:	jr c, 7$
	ex af, af'
	jr c, 2$
3$:	ld a, #-1
	ret
7$:	ex af, af'
	jr c, 3$
2$:	ld a, #1
	ret

; the table for a product or a quotient
table:	ld hl, #ARG+1
	ld de, #TAB+1
	xor a
	ld (TAB), a
	.rept 7
	ldi
	.endm
	ld hl, #TAB+7
	call 1$
	ld hl, #TAB+15
	call 1$
	ld hl, #TAB+23
1$:	ld a, l
	add a, #8
	ld e, a
	ld d, h
	or a
	.rept 8
	ld a, (hl)
	adc a, a
	daa
	ld (de), a
	dec l
	dec e
	.endm
	ret

; DAC = DAC * ARG
_dmul::
	ld a, (ARG)
	and #0x7F
	jp z, zero
	ld b, a
	ld a, (DAC)
	and #0x7F
	ret z
	add a, b
	ld c, a			; the sum of the exponents
	ld a, (DAC)
	ld hl, #ARG
	xor (hl)
	and #0x80
	ld b, a
	push bc
	call table
	ld hl, #PRO
	ld b, #15
	xor a
1$:	ld (hl), a
	inc hl
	djnz 1$
	ld c, #6		; the first digits of the bytes, then the second ones
2$:	call byte
	jr z, 3$
	and #0xF0
	rrca
	rrca
	rrca
	rrca
	call nz, digit
3$:	dec c
	jp p, 2$
	ld hl, #PRO+13
	ld b, #14
	xor a
4$:	rld
	dec hl
	djnz 4$
	ld c, #6
5$:	call byte
	jr z, 6$
	and #0x0F
	call nz, digit
6$:	dec c
	jp p, 5$
	pop bc
; the result is in PRO, its exponent + 64 in c, its sign in b
result:	push bc
	ld hl, #PRO
	ld de, #DAC+1
	call cp8
	ld a, (DAC+1)
	and #0xF0
	pop bc
	jr nz, 1$
	dec c
	push bc
	ld a, (PRO+8)
	rrca
	rrca
	rrca
	rrca
	and #0x0F
	ld hl, #DAC+8
	ld b, #8
2$:	rld
	dec hl
	djnz 2$
	pop bc
1$:	ld a, c
	sub #65
	jp c, zero
	inc a
	jp m, ovf
	or b
	ld (DAC), a
	jp round
byte:	ld a, c
	add a, #<(DAC+1)
	ld l, a
	ld h, #>(DAC+1)
	ld a, (hl)
	or a
	ret
; PRO += TAB * a at the place c
digit:	ld de, #TAB+7
1$:	srl a
	jr nc, 3$
	push af
	push de
	ld a, c
	add a, #<(PRO+7)
	ld l, a
	ld h, #>(PRO+7)
	or a
	.rept 8
	ld a, (de)
	adc a, (hl)
	daa
	ld (hl), a
	dec e
	dec l
	.endm
	jr nc, 2$
4$:	ld a, (hl)
	add a, #1
	daa
	ld (hl), a
	dec l
	jr c, 4$
2$:	pop de
	pop af
3$:	ret z
	ld h, a
	ld a, e
	add a, #8
	ld e, a
	ld a, h
	or a
	jr 1$

; DAC = DAC / ARG
_ddiv::
	ld a, (ARG)
	and #0x7F
	jr nz, 1$
	ld a, #11
	jp _error
1$:	ld b, a
	ld a, (DAC)
	and #0x7F
	ret z
	add a, #129		; one more, for the digit before the point
	sub b
	ld c, a
	ld a, (DAC)
	ld hl, #ARG
	xor (hl)
	and #0x80
	ld b, a
	push bc
	call table
	xor a
	ld (DAC), a		; DAC is what is left: 16 digits
	ld hl, #PRO
	ld b, #9
2$:	ld (hl), a
	inc hl
	djnz 2$
	ld hl, #PRO
	ld b, #18
3$:	push bc
	push hl
	call qdigit
	pop hl
	pop bc
	bit 0, b
	jr nz, 4$
	rlca
	rlca
	rlca
	rlca
	ld (hl), a
	jr 5$
4$:	or (hl)
	ld (hl), a
	inc hl
5$:	push hl
	ld hl, #DAC+7
	xor a
	ld c, a
	.rept 8
	rld
	ld d, a
	ld a, (hl)
	or c
	ld c, a
	ld a, d
	dec hl
	.endm
	pop hl
	ld a, c
	or a
	jr z, 6$
	djnz 3$
6$:	pop bc
	jp result
; how many times goes the divisor into DAC -> a
qdigit:	ld bc, #0x0800		; b = 8, 4, 2, 1; c = the digit
	ld de, #TAB+24
1$:	push de
	ld hl, #DAC
	.rept 7
	ld a, (de)
	cp (hl)
	jr nz, 2$
	inc e
	inc l
	.endm
	ld a, (de)
	cp (hl)
	jr z, 3$
2$:	jr nc, 4$
3$:	pop de
	push de
	ld a, e
	add a, #7
	ld e, a
	ld hl, #DAC+7
	ex de, hl
	or a
	.rept 8
	ld a, (de)
	sbc a, (hl)
	daa
	ld (de), a
	dec e
	dec l
	.endm
	ld a, c
	add a, b
	ld c, a
4$:	pop de
	ld a, e
	sub #8
	ld e, a
	srl b
	jr nz, 1$
	ld a, c
	ret

; void itod(int i): DAC = i; void utod(unsigned)
_itod::
	ld b, #0
	bit 7, h
	jr z, tod
	ld b, #0x80
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
	jr tod
_utod::
	ld b, #0
tod:	ld a, h
	or l
	jp z, zero
	push bc
	ld de, #0
	ld bc, #0x1000
2$:	add hl, hl
	ld a, e
	adc a, a
	daa
	ld e, a
	ld a, d
	adc a, a
	daa
	ld d, a
	rl c
	djnz 2$
	pop af			; the sign
	or #70
	ld hl, #DAC
	ld (hl), a
	inc hl
	ld (hl), c
	inc hl
	ld (hl), d
	inc hl
	ld (hl), e
	inc hl
	xor a
	.rept 5
	ld (hl), a
	inc hl
	.endm
	jp norm

; unsigned dmag(void): the whole part of DAC without its sign, up to 65535
_dmag::
	ld hl, #0
	ld a, (DAC)
	and #0x7F
	sub #65
	jr c, 9$
	inc a
	cp #6
	jp nc, ovf
	ld b, a
	ld de, #DAC+1
	ld c, #0
1$:	ld a, (de)
	bit 0, c
	jr nz, 2$
	rrca
	rrca
	rrca
	rrca
	jr 3$
2$:	inc de
3$:	inc c
	push bc
	and #0x0F
	add hl, hl
	jp c, ovf
	ld b, h
	ld c, l
	add hl, hl
	jp c, ovf
	add hl, hl
	jp c, ovf
	add hl, bc
	jp c, ovf
	ld c, a
	ld b, #0
	add hl, bc
	jp c, ovf
	pop bc
	djnz 1$
9$:	ex de, hl
	ret

; u8 dfix(void): the digits after the point go away -> were there any
_dfix::
	ld a, (DAC)
	and #0x7F
	ret z
	sub #64
	jr z, 1$
	jr nc, 2$
1$:	xor a
	ld (DAC), a
	inc a
	ret
2$:	cp #14
	ld b, a
	ld a, #0
	ret nc
	ld a, b
	srl b
	ld hl, #DAC+1
	ld e, b
	ld d, #0
	add hl, de
	ld c, d
	rra
	jr nc, 3$
	ld a, (hl)
	and #0x0F
	ld c, a
	ld a, (hl)
	and #0xF0
	ld (hl), a
	inc hl
3$:	ld a, l
	cp #<(DAC+8)
	jr z, 4$
	ld a, c
	or (hl)
	ld c, a
	ld (hl), d
	inc hl
	jr 3$
4$:	ld a, c
	or a
	ret z
	ld a, #1
	ret
; u8 *findv(u8 t, u16 name): the value of a variable or 0
_findv::
	ld c, a
	ld hl, (0xF6C2)
1$:	ld a, (0xF6C4)
	cp l
	jr nz, 2$
	ld a, (0xF6C5)
	cp h
	jr z, 7$
2$:	ld a, (hl)
	cp c
	jr nz, 5$
	inc hl
	ld a, (hl)
	cp e
	jr nz, 4$
	inc hl
	ld a, (hl)
	cp d
	jr nz, 3$
	inc hl
	ex de, hl
	ret
3$:	ld a, c
	and #15
	inc a
	jr 6$
4$:	ld a, c
	and #15
	add a, #2
	jr 6$
5$:	and #15
	add a, #3
6$:	add a, l
	ld l, a
	jr nc, 1$
	inc h
	jr 1$
7$:	ld de, #0
	ret
; void dnorm(void): DAC with leading zeros
_dnorm::
	xor a
	ld (DAC+8), a
	jp norm
; void rndadd(void): RNDX = the last 14 digits of the product + ARG
_rndadd::
	ld hl, #PRO+13
	ld de, #ARG+7
	ld bc, #0xF857+7
	or a
	.rept 7
	ld a, (de)
	adc a, (hl)
	daa
	ld (bc), a
	dec hl
	dec de
	dec bc
	.endm
	ret
