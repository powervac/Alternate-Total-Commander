; Decimal numbers: sign and exponent (excess 64) in the first byte, then 14 digits, two in a byte; the value is 0.d1d2d3... * 10^exponent.
; The first number and every result lie in DAC, the second one in ARG, the places that the MSX has for them. Results are rounded to 14 digits.
	.module bcd
	.globl _error, _nm
DAC	= 0xF7F6
ARG	= 0xF847
TAB	= 0xF806		; dmul: ARG times 1 .. 5; ddiv: ARG times 1, 2, 4, 8, then the same one digit to the right (8 bytes each, all in one page)
PRO	= 0xF82F		; the product, 14 bytes; the byte before it takes what is carried out
QUO	= ARG+1			; the quotient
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
	jr nc, 11$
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
11$:	call lead
	ld a, (DAC)
	and #0x7F
	ret z
	ld a, (DAC+8)		; the exact middle goes down after a subtraction
	cp #0x51
	jr round1

; leading zeros go away; DAC+1.. are 16 digits
norm:	call lead
	ld a, (DAC)
	and #0x7F
	ret z
	jr round
lead:	ld hl, #DAC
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
	ret

; void dround(void): 16 digits -> 14
_dround::
round:	ld a, (DAC+8)
	cp #0x50
round1:	ret c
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
	ld (DAC+1), a		; 0, FF is an int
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

; the first line of the table = ARG
line1:	ld hl, #ARG+1
	ld de, #TAB+1
	xor a
	ld (TAB), a
	.rept 7
	ldi
	.endm
	ret
; 8 digits pairs: (de) = (hl) + (bc), all three at the last byte; then they are at the byte before the first one
sum8:	or a
	.rept 8
	ld a, (bc)
	adc a, (hl)
	daa
	ld (de), a
	dec c
	dec e
	dec l
	.endm
	ret

; DAC = DAC * ARG. The digits of DAC become -4 .. 5 (with a carry), so that one addition or subtraction is enough for each of them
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
	cp #192			; also when the product itself would just fit, as in the original
	jp nc, ovf
	ld a, (DAC)
	ld hl, #ARG
	xor (hl)
	and #0x80
	ld b, a
	push bc
	ld a, (ARG+4)		; the shorter number gives the digits
	or a
	jr nz, 1$
	ld a, (DAC+4)
	or a
	jr z, 1$
	ld hl, #DAC+1
	ld de, #ARG+1
	.rept 7
	ld c, (hl)
	ld a, (de)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc e
	.endm
1$:	call line1
	ld hl, #TAB+7
	ld bc, #TAB+7
	ld de, #TAB+15
	call sum8		; 2 = 1 + 1
	ld hl, #TAB+15
	ld bc, #TAB+7
	ld de, #TAB+23
	call sum8		; 3 = 2 + 1
	ld hl, #TAB+15
	ld bc, #TAB+15
	ld de, #TAB+31
	call sum8		; 4 = 2 + 2
	ld hl, #TAB+31
	ld bc, #TAB+7
	ld de, #TAB+39
	call sum8		; 5 = 4 + 1
	xor a
	ld hl, #PRO
	.rept 14
	ld (hl), a
	inc l
	.endm
	ld a, #0x50
	ld (PRO-1), a
	ld hl, #DAC+7		; + 44444444444444: a digit is 4 too big now, the carries are right
	or a
	.rept 7
	ld a, (hl)
	adc a, #0x44
	daa
	ld (hl), a
	dec hl
	.endm
	sbc a, a		; the carry of the first digit
	push af
	ld b, #<(PRO+13)	; the first digits of the bytes, then the second ones
	ld de, #DAC+7
2$:	ld a, (de)
	and #0xF0
	cp #0x40
	jr z, 3$
	rrca
	rrca
	rrca
	rrca
	push de
	call digit
	pop de
3$:	dec de
	dec b
	ld a, b
	cp #<(PRO+6)
	jr nz, 2$
	ld hl, #PRO+13
	xor a
	.rept 14
	rld
	dec l
	.endm
	ld b, #<(PRO+13)
	ld de, #DAC+7
5$:	ld a, (de)
	and #0x0F
	cp #4
	jr z, 6$
	push de
	call digit
	pop de
6$:	dec de
	dec b
	ld a, b
	cp #<(PRO+6)
	jr nz, 5$
	pop af
	ld a, #5
	call nz, digit
	ld hl, #PRO
	pop bc
; the result is at HL (9 bytes), its exponent + 64 in c, its sign in b
result:	push bc
	ld de, #DAC+1
	call cp8
	ld a, (DAC+1)
	and #0xF0
	jr nz, 1$
	ld a, (hl)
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
	dec c
	push bc
1$:	pop bc
	ld a, c
	sub #65
	jp c, zero
	inc a
	jp m, ovf
	or b
	ld (DAC), a
	jp round
; the product += TAB * (a - 4), b = the low half of the address of the last byte; b stays
digit:	ld e, b
	ld d, #>PRO
	sub #4
	jr c, 2$
	add a, a
	add a, a
	add a, a
	add a, #<(TAB-1)
	ld l, a
	ld h, d
	or a
	.rept 8
	ld a, (de)
	adc a, (hl)
	daa
	ld (de), a
	dec e
	dec l
	.endm
	ret nc
1$:	ld a, (de)
	add a, #1
	daa
	ld (de), a
	dec e
	jr c, 1$
	ret
2$:	neg
	add a, a
	add a, a
	add a, a
	add a, #<(TAB-1)
	ld l, a
	ld h, d
	or a
	.rept 8
	ld a, (de)
	sbc a, (hl)
	daa
	ld (de), a
	dec e
	dec l
	.endm
	ret nc
3$:	ld a, (de)
	sub #1
	daa
	ld (de), a
	dec e
	jr c, 3$
	ret

; DAC = DAC / ARG. What is left of DAC stays where it is: the table moves to the right, by one digit (its second half), then by the next one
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
	ld hl, #ARG+2
	xor a
	.rept 6
	or (hl)
	inc l
	.endm
	or a
	jp z, short
	call line1
	ld hl, #TAB+7
	ld bc, #TAB+7
	ld de, #TAB+15
	call sum8
	ld hl, #TAB+15
	ld bc, #TAB+15
	ld de, #TAB+23
	call sum8
	ld hl, #TAB+23
	ld bc, #TAB+23
	ld de, #TAB+31
	call sum8
	ld hl, #TAB		; the second half: the first byte is left out, it is 0 there
	ld de, #TAB+32
	ld b, #4
2$:	push bc
	ld a, (hl)
	inc l
	.rept 7
	ld c, (hl)		; the two digits before and these ones: the middle
	call mid
	.endm
	add a, a
	add a, a
	add a, a
	add a, a
	ld (de), a
	inc e
	pop bc
	djnz 2$
	xor a
	ld hl, #QUO
	.rept 9
	ld (hl), a
	inc l
	.endm
	ld hl, #DAC+8
	.rept 8
	ld (hl), a
	inc hl
	.endm
	ld (DAC), a
	ld hl, #QUO
	push hl
	ld de, #DAC
3$:	ld hl, #TAB+24
	call qdigit
	ld a, c
	add a, a
	add a, a
	add a, a
	add a, a
	pop hl
	ld (hl), a
	push hl
	inc de
	ld hl, #TAB+56
	call qdigit
	pop hl
	ld a, (hl)
	or c
	ld (hl), a
	inc l
	ld a, l
	cp #<(QUO+8)
	jr z, 5$
	push hl
	ld h, d			; is something left?
	ld l, e
	xor a
	.rept 8
	or (hl)
	inc hl
	.endm
	jr nz, 3$
	pop hl
5$:	ld hl, #QUO
	pop bc
	jp result
; a divisor of one or two digits: as on paper, what is left is a binary number. The quotient takes the place of the digits that are done
short:	xor a
	ld (DAC+8), a
	ld (DAC+9), a
	ld a, (ARG+1)
	call bin
	ld e, a
	ld d, #0
	ld a, (DAC+1)
	call bin
	ld l, a
	ld h, d
	call 5$
	ld bc, #DAC
	jr 3$
2$:	ld a, (bc)		; its second digit, then the first one of the next byte
	and #0x0F
	call 4$
	dec bc
3$:	add a, a
	add a, a
	add a, a
	add a, a
	ld (bc), a
	inc bc
	inc bc
	ld a, (bc)
	rrca
	rrca
	rrca
	rrca
	and #0x0F
	call 4$
	dec bc
	dec bc
	push hl
	ld h, b
	ld l, c
	or (hl)
	ld (hl), a
	pop hl
	inc bc
	inc bc
	ld a, c
	cp #<(DAC+9)
	jr nz, 2$
	xor a
	ld (DAC+8), a
	ld hl, #DAC
	ld de, #QUO
	push de
	ld bc, #9
	ldir
	pop hl
	pop bc
	jp result
4$:	push de			; what is left * 10 + a
	ld d, h
	ld e, l
	add hl, hl
	add hl, hl
	add hl, de
	add hl, hl
	ld e, a
	ld d, #0
	add hl, de
	pop de
5$:	ld a, #0xFF
	or a
6$:	inc a
	sbc hl, de
	jr nc, 6$
	add hl, de
	ret
; two digits -> a binary number
bin:	ld b, a
	and #0xF0
	rrca
	ld c, a
	rrca
	rrca
	add a, c
	ld c, a
	ld a, b
	and #0x0F
	add a, c
	ret
; (de) = the second digit of a and the first one of c, a = c
mid:	add a, a
	add a, a
	add a, a
	add a, a
	ld b, a
	ld a, c
	rrca
	rrca
	rrca
	rrca
	and #0x0F
	or b
	ld (de), a
	inc e
	inc l
	ld a, c
	ret
; how many times goes the divisor into the 8 bytes at DE -> c; HL = 8 times the divisor; DE stays
qdigit:	ld bc, #0x0800		; b = 8, 4, 2, 1; c = the digit
1$:	ld a, (de)
	cp (hl)
	jr c, 5$
	jr nz, 3$
	inc de			; mostly the second bytes tell it
	inc l
	ld a, (de)
	cp (hl)
	dec de
	jr c, 6$
	jr nz, 7$
	push de
	push hl
	inc de
	.rept 6
	inc de
	inc l
	ld a, (de)
	cp (hl)
	jr nz, 2$
	.endm
2$:	pop hl
	pop de
	jr c, 6$
7$:	dec l
3$:	push de
	push hl
	ld a, l
	add a, #7
	ld l, a
	ld a, e
	add a, #7
	ld e, a
	jr nc, 4$
	inc d
4$:	or a
	.rept 8
	ld a, (de)
	sbc a, (hl)
	daa
	ld (de), a
	dec de
	dec l
	.endm
	pop hl
	pop de
	ld a, c
	add a, b
	ld c, a
5$:	ld a, l
	sub #8
	ld l, a
	srl b
	jp nz, 1$
	ret
6$:	ld a, l
	sub #9
	ld l, a
	srl b
	jp nz, 1$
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
	ld a, h
	or a
	jr nz, 2$
	ld h, l
	ld b, #8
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
	and #15
	add a, #2
	ld (_nm), de
	ld d, a			; to the next variable, from the second byte on
	ld hl, (0xF6C4)
	ld b, l
	ld hl, (0xF6C2)
1$:	ld a, l
	cp b
	jr z, 7$
2$:	ld a, (hl)
	cp c
	jr nz, 5$
	inc hl
	ld a, (hl)
	cp e
	jr z, 4$
3$:	ld a, l
	add a, d
	ld l, a
	jr nc, 1$
	inc h
	jr 1$
4$:	inc hl
	ld a, (_nm+1)
	cp (hl)
	inc hl
	jr z, 8$
	dec hl
	dec hl
	jr 3$
5$:	and #15			; another type
	add a, #3
	add a, l
	ld l, a
	jr nc, 1$
	inc h
	jr 1$
7$:	ld a, (0xF6C5)		; perhaps the end
	cp h
	jr nz, 2$
	ld de, #0
	ret
8$:	ex de, hl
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
