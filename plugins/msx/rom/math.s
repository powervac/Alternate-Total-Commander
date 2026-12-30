; SIN, COS, TAN, ATN, EXP, LOG, SQR, RND and ^ on decimal numbers of 14 digits. Programs that draw with them show where the original BASIC rounds: a dot is one place
; further. So its ways are followed here: which steps there are and where digits get lost was found out from its results, and the coefficients were fitted to them.
	.module math
	.include "m.inc"
	.globl _dadd, _dsub, _dmul, _ddiv, _dneg, _dfix, _dmag, _dcmp, _itod, _argset, _dacset, _dacget, _rndadd, _dnorm, _error
ARG	= 0xF847
RNDX	= 0xF857
; A formula is a row of bytes behind "call calc": what to do with DAC, and with which number; 0 = the end, A = the result of the last comparison
SET	= 0x20
GET	= 0x40
ADD	= 0x60
SUB	= 0x80
MUL	= 0xA0
DIV	= 0xC0
CMP	= 0xE0
NEG	= 1
FIX	= 2
CUT	= 3			; behind DIV: the other digits of a quotient are cut off, as the original does it here: takes back what was rounded
ABS	= 4
; the polynomials of X
EXPP	= 5
EXPQ	= 6
LOGP	= 7
LOGQ	= 8
SINS	= 9
ATNS	= 10
; the numbers
LN10	= 0
PIH	= 1			; pi / 2 in two parts
PIL	= 2
INV2PI	= 3
LOG10E	= 4
LEAST	= 5
ONE	= 6
Y0	= 7			; a line near to the root of 0.1 .. 1
Y1	= 8
Y2	= 9			; and of 0.01 .. 0.1
Y3	= 10
ROOT	= 11
HALF	= 12
RMUL	= 13
RADD	= 14
QUART	= 15
X	= 16			; from here on in the memory
V	= 17
P	= 18
Q	= 19
T	= 20
Z	= 21
REGS	= 0xFC18		; LINWRK, PATWRK
	.area _DATA5
mneg:	.ds 1
mj:	.ds 1
	.area _CODE
consts:	.db 0x41, 0x23, 0x02, 0x58, 0x50, 0x92, 0x99, 0x40
	.db 0x41, 0x15, 0x70, 0x79, 0x63, 0x26, 0x79, 0x49
	.db 0xB2, 0x33, 0x80, 0x76, 0x86, 0x78, 0x30, 0x84
	.db 0x40, 0x15, 0x91, 0x54, 0x94, 0x30, 0x91, 0x90
	.db 0x40, 0x43, 0x42, 0x94, 0x48, 0x19, 0x03, 0x24
	.db 0xC5, 0x32, 0x76, 0x80, 0, 0, 0, 0
	.db 0x41, 0x10, 0, 0, 0, 0, 0, 0
	.db 0x40, 0x25, 0x90, 0, 0, 0, 0, 0
	.db 0x40, 0x81, 0x90, 0, 0, 0, 0, 0
	.db 0x3F, 0x81, 0x90, 0, 0, 0, 0, 0
	.db 0x41, 0x25, 0x90, 0, 0, 0, 0, 0
	.db 0x40, 0x31, 0x62, 0x27, 0x76, 0x60, 0x16, 0x84
	.db 0x40, 0x50, 0, 0, 0, 0, 0, 0
	.db 0x40, 0x21, 0x13, 0x24, 0x86, 0x54, 0x05, 0x19
	.db 0x40, 0x14, 0x38, 0x98, 0x20, 0x42, 0x08, 0x21
	.db 0x40, 0x25, 0, 0, 0, 0, 0, 0
; A series begins with the number of its terms, the highest one comes first.
; 10 ^ v = (Q + v * P) / (Q - v * P), from v * v; the logarithm to 10: z * P / Q, from z * z; the sine of X turns / X, from X * X
polys:	.dw 1$, 2$, 3$, 4$, 5$, 6$
1$:	.db 3
	.db 0x42, 0x18, 0x31, 0x22, 0x87, 0x89, 0x96, 0x23
	.db 0x43, 0x83, 0x14, 0x00, 0x95, 0x15, 0x71, 0x86
	.db 0x44, 0x51, 0x78, 0x05, 0x27, 0x63, 0x11, 0x57
2$:	.db 4
	.db 0x41, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
	.db 0x43, 0x15, 0x93, 0x73, 0x20, 0x56, 0x67, 0x17
	.db 0x44, 0x27, 0x09, 0x29, 0x68, 0x74, 0x88, 0x07
	.db 0x44, 0x44, 0x97, 0x59, 0x94, 0x84, 0x05, 0x01
3$:	.db 4
	.db 0xC1, 0x99, 0x19, 0x75, 0x90, 0x33, 0x06, 0x86
	.db 0x42, 0x86, 0x50, 0x29, 0x00, 0x81, 0x26, 0x62
	.db 0xC3, 0x18, 0x85, 0x09, 0x73, 0x16, 0x20, 0x64
	.db 0x43, 0x11, 0x67, 0x81, 0x66, 0x26, 0x16, 0x37
4$:	.db 5
	.db 0x41, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
	.db 0xC2, 0x31, 0x58, 0x58, 0x25, 0x05, 0x53, 0x14
	.db 0x43, 0x15, 0x99, 0x82, 0x32, 0x98, 0x54, 0x25
	.db 0xC3, 0x26, 0x18, 0x46, 0x46, 0x82, 0x10, 0x46
	.db 0x43, 0x13, 0x44, 0x49, 0x85, 0x77, 0x37, 0x80
5$:	.db 9
	.db 0x40, 0x10, 0x41, 0x83, 0x84, 0x91, 0x62, 0x30
	.db 0xC0, 0x71, 0x81, 0x60, 0x04, 0x49, 0x30, 0x20
	.db 0x41, 0x38, 0x19, 0x95, 0x14, 0x43, 0x40, 0x63
	.db 0xC2, 0x15, 0x09, 0x46, 0x42, 0x56, 0x88, 0x70
	.db 0x42, 0x42, 0x05, 0x86, 0x93, 0x94, 0x45, 0x72
	.db 0xC2, 0x76, 0x70, 0x58, 0x59, 0x75, 0x29, 0x56
	.db 0x42, 0x81, 0x60, 0x52, 0x49, 0x27, 0x60, 0x87
	.db 0xC2, 0x41, 0x34, 0x17, 0x02, 0x24, 0x04, 0x00
	.db 0x41, 0x62, 0x83, 0x18, 0x53, 0x07, 0x17, 0x96
6$:	.db 6
	.db 0x3F, 0x76, 0x92, 0x30, 0x76, 0x92, 0x30, 0x77
	.db 0x3F, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x91
	.db 0x40, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x11
	.db 0x40, 0x14, 0x28, 0x57, 0x14, 0x28, 0x57, 0x14
	.db 0x40, 0x20, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
	.db 0x40, 0x33, 0x33, 0x33, 0x33, 0x33, 0x33, 0x33
; atn(j / 10): the first 14 digits, then the next 14
atnt:	.db 0x3F, 0x99, 0x66, 0x86, 0x52, 0x49, 0x11, 0x62, 0x30, 0x27, 0x37, 0x84, 0x46, 0x11, 0x98, 0x78
	.db 0x40, 0x19, 0x73, 0x95, 0x55, 0x98, 0x49, 0x88, 0x31, 0x75, 0x83, 0x70, 0x04, 0x97, 0x65, 0x19
	.db 0x40, 0x29, 0x14, 0x56, 0x79, 0x44, 0x77, 0x87, 0xB2, 0x29, 0x08, 0x00, 0x43, 0x95, 0x37, 0x86
	.db 0x40, 0x38, 0x05, 0x06, 0x37, 0x71, 0x12, 0x36, 0x32, 0x48, 0x86, 0x30, 0x35, 0x87, 0x91, 0x68
	.db 0x40, 0x46, 0x36, 0x47, 0x60, 0x90, 0x00, 0x81, 0xB2, 0x38, 0x83, 0x78, 0x57, 0x43, 0x76, 0x85
	.db 0x40, 0x54, 0x04, 0x19, 0x50, 0x02, 0x70, 0x58, 0x32, 0x41, 0x55, 0x44, 0x35, 0x78, 0x36, 0x46
	.db 0x40, 0x61, 0x07, 0x25, 0x96, 0x43, 0x89, 0x21, 0xB2, 0x13, 0x83, 0x45, 0x62, 0x41, 0x12, 0x35
	.db 0x40, 0x67, 0x47, 0x40, 0x94, 0x22, 0x23, 0x55, 0x32, 0x26, 0x63, 0x05, 0x65, 0x20, 0x97, 0x36
	.db 0x40, 0x73, 0x28, 0x15, 0x10, 0x17, 0x86, 0x51, 0xB2, 0x34, 0x08, 0x35, 0x92, 0x07, 0x92, 0x73
	.db 0x40, 0x78, 0x53, 0x98, 0x16, 0x33, 0x97, 0x45, 0xB2, 0x16, 0x90, 0x38, 0x43, 0x39, 0x15, 0x42

calc:	pop hl
1$:	ld a, (hl)
	inc hl
	or a
	jr nz, 2$
	ex af, af'
	or a
	jp (hl)
2$:	push hl
	call 3$
	ex af, af'
	pop hl
	jr 1$
3$:	ld c, a
	and #0x1F
	cp c
	jr z, 5$
	ld l, a
	ld h, #0
	add hl, hl
	add hl, hl
	add hl, hl
	ld de, #consts
	cp #X
	jr c, 4$
	ld de, #REGS - 8 * X
4$:	add hl, de
	ld a, c
	rlca
	rlca
	rlca
	and #7
	dec a
	jp z, _dacset
	dec a
	jp z, _dacget
	push af
	call _argset
	pop af
	dec a
	jp z, _dadd
	dec a
	jp z, _dsub
	dec a
	jp z, _dmul
	dec a
	jp z, _ddiv
	jp _dcmp
5$:	dec a
	jp z, _dneg
	dec a
	jp z, _dfix
	dec a
	jr z, 7$
	dec a
	jr nz, 6$
	ld hl, #DAC
	res 7, (hl)
	ret
6$:	add a, a		; DAC = a polynomial of X
	ld e, a
	ld d, #0
	ld hl, #polys - 2
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, (de)
	ld b, a
	inc de
	push bc
	push de
	ex de, hl
	call _dacset
	pop hl
	pop bc
	dec b
61$:	ld de, #8
	add hl, de
	push bc
	push hl
	call calc
	.db MUL + X, 0
	pop hl
	push hl
	call _argset
	call _dadd
	pop hl
	pop bc
	djnz 61$
	ret
7$:	ld a, (DAC + 8)
	cp #0x50
	ret c
	ld hl, #REGS + 8 * (T - X)
	ld a, (DAC)
	and #0x7F
	sub #13
	ld (hl), a
	inc hl
	ld (hl), #0x10
	ld b, #6
71$:	inc hl
	ld (hl), #0
	djnz 71$
	ld a, (DAC)
	rlca
	jr c, 72$
	call calc
	.db SUB + T, 0
	ret
72$:	call calc
	.db ADD + T, 0
	ret

; As the original: the angle in turns, rounded to 14 digits, then one series. That is worse than possible, but pictures get the same dots.
; (c * x is a little away from a quarter for x = pi / 2; the coefficients were fitted to the results of the original)
_dcos_::
	ld a, #1
	jr trig
_dsin_::
	xor a
trig:	ld (mneg), a
	call calc
	.db MUL + INV2PI, 0
	ld a, (mneg)
	or a
	jr z, 1$
	call calc		; cos x = -sin(x - a quarter)
	.db ABS, SUB + QUART, 0
1$:	call calc
	.db GET + V, FIX, NEG, ADD + V, 0
	ld a, (DAC)
	rlca
	jr nc, 2$
	call flip
	call _dneg
2$:	call calc
	.db CMP + HALF, 0
	jp m, 3$
	call flip
	call calc
	.db SUB + HALF, 0
3$:	call calc
	.db CMP + QUART, 0
	dec a
	jr nz, 4$
	call calc
	.db NEG, ADD + HALF, 0
4$:	call calc
	.db GET + V, MUL + V, GET + X, SINS, MUL + V, 0
	ld a, (mneg)
	or a
	ret z
	jp _dneg
flip:	ld hl, #mneg
	ld a, (hl)
	xor #1
	ld (hl), a
	ret
over:	ld a, #6
	jp _error
_dtan_::
	ld a, (DAC)
	and #0x7F
	cp #79
	jr nc, over		; 0 / 0 in the original
	call calc
	.db GET + P, 0
	call _dsin_
	call calc
	.db GET + Q, SET + P, 0
	call _dcos_
	call calc
	.db GET + P, SET + Q, DIV + P, CUT, 0
	ret
_datn_::
	ld a, (DAC)
	push af
	xor a
	ld (mneg), a
	ld (mj), a
	call calc
	.db ABS, GET + P, GET + Q, CMP + ONE, 0
	dec a
	jr nz, 1$
	call flip
	call calc
	.db SET + ONE, DIV + P, GET + Q, 0
1$:	ld hl, #DAC		; near to j / 10; above 1 the same with 1 / x
	ld a, (hl)
	cp #64
	jr c, 5$
	inc (hl)
	call calc
	.db ADD + HALF, FIX, 0
	call _dmag
	ld a, e
	ld (mj), a
	ld hl, #DAC
	dec (hl)
	call calc
	.db NEG, ADD + Q, GET + Q, 0
	ld a, (mj)
	ld l, a
	ld h, #0
	call _itod
	ld hl, #DAC
	dec (hl)
	call calc
	.db GET + Z, MUL + P, 0
	ld a, (mneg)
	or a
	call nz, _dneg
	call calc
	.db ADD + ONE, GET + Q, 0
	ld a, (mneg)
	or a
	jr z, 3$
	call calc		; (1 - c * x) / (x + c)
	.db SET + P, ADD + Z, GET + V, SET + Q, DIV + V, GET + Q, 0
	jr 5$
3$:	call calc		; (x - c) / (1 + c * x)
	.db SET + Z, NEG, ADD + P, DIV + Q, GET + Q, 0
5$:	call calc
	.db SET + Q, MUL + Q, NEG, GET + X, ATNS, MUL + X, MUL + Q, ADD + Q, 0
	ld a, (mj)
	or a
	jr z, 6$
	add a, a
	add a, a
	add a, a
	add a, a
	ld e, a
	ld d, #0
	ld hl, #atnt - 8
	add hl, de
	push hl
	call 9$
	pop hl
	ld de, #-8
	add hl, de
	call 9$
6$:	ld a, (mneg)
	or a
	jr z, 7$
	call calc
	.db NEG, ADD + PIL, ADD + PIH, 0
7$:	pop af
	rlca
	ret nc
	jp _dneg
9$:	call _argset
	jp _dadd
_dexp_::
	call calc
	.db MUL + LOG10E, 0
	ld a, (DAC)
	rlca
	jr nc, 2$
	call _dmag		; too small: 0 or an error, as the exponent of the original runs over: the result is 0.x * 10^-m
	ld hl, #-129
	add hl, de
	jr nc, 1$
	ld hl, #0x8000
	or a
	sbc hl, de
	jp c, over
	jr zero
1$:	ld a, e
	cp #65
	jr nc, 9$
	cp #64
	jr z, zero
	jr 3$
2$:	cp #68 * 2
9$:	jp nc, over
3$:	ld a, (DAC)
	push af
	call calc
	.db GET + V, FIX, 0
	call _dmag
	pop af
	rlca
	jr nc, 4$
	ld hl, #0
	or a
	sbc hl, de
	ex de, hl
4$:	push de
	call calc		; also below 0: there -1 .. 0, for which the fraction is not made, but so does the original
	.db NEG, ADD + V, CMP + HALF, 0
	push af
	jp m, 5$
	call calc
	.db SUB + HALF, 0
5$:	call calc
	.db GET + V, MUL + V, GET + X, EXPP, MUL + V, GET + P, EXPQ, GET + Q
	.db SUB + P, GET + V, SET + Q, ADD + P, DIV + V, CUT, 0
	pop af
	pop hl
	jp m, 6$
	push hl
	call calc
	.db MUL + ROOT, 0
	pop hl
	inc hl
6$:	ld a, (DAC)
	ld e, a
	ld d, #0
	add hl, de
	bit 7, h
	jr nz, zero
	ld a, h
	or a
	jr nz, 7$
	ld a, l
	ld (DAC), a
	rlca
	ret nc
7$:	jp over
zero:	xor a
	ld (DAC), a
	ret
nofc:	ld a, #5
	jp _error
_dlog_::
	ld a, (DAC)
	dec a
	cp #0x7F
	jr nc, nofc		; (0 also)
	call calc
	.db CMP + ONE, 0
	jr z, zero
	ld hl, #DAC
	ld a, (hl)
	ld (hl), #64
	sub #64
	ld l, a
	rlca
	sbc a, a
	ld h, a
	push hl
	call calc
	.db GET + V, SUB + ROOT, GET + Z, SET + V, ADD + ROOT, GET + V, SET + Z, DIV + V
	.db GET + Z, MUL + Z, GET + X, LOGP, MUL + Z, GET + P, LOGQ, GET + V
	.db SET + P, DIV + V, SUB + HALF, GET + P, 0
	pop hl
	call _itod
	call calc
	.db ADD + P, MUL + LN10, 0
	ret
_dsqr_::
	ld hl, #DAC
	ld a, (hl)
	or a
	ret z
	jp m, nofc
	ld (hl), #64
	sub #64
	bit 0, a
	jr z, 1$
	dec (hl)
	inc a
1$:	push af
	call calc
	.db GET + X, 0
	ld a, (DAC)
	cp #64
	jr nc, 2$
	call calc
	.db MUL + Y3, ADD + Y2, 0
	jr 3$
2$:	call calc
	.db MUL + Y1, ADD + Y0, 0
3$:	ld b, #4
4$:	push bc
	call calc
	.db GET + V, SET + X, DIV + V, CUT, ADD + V, 0
	ld a, (DAC + 1)
	cp #0x20
	jr c, 5$
	ld hl, #DAC + 7		; the half is cut off, not rounded, as in the original
	res 0, (hl)
5$:	call calc
	.db MUL + HALF, 0
	pop bc
	djnz 4$
	pop af
	sra a
	ld hl, #DAC
	add a, (hl)
	ld (hl), a
	ret
; DAC to the power of ARG
_dpow_::
	call calc
	.db GET + P, 0
	ld hl, #ARG
	call _dacset
	call calc
	.db GET + Q, 0
	ld a, (DAC)
	or a
	jp z, one
	ld b, a
	ld a, (REGS + 8 * (P - X))
	or a
	jr nz, 1$
	bit 7, b
	jp z, zero
	ld a, #11
	jp _error
1$:	call calc
	.db CMP + LEAST, 0
	jr nz, 2$
	call calc		; the original cannot turn -32768 around
	.db SET + P, CMP + ONE, 0
	ret z
	jp over
2$:	ld a, (DAC)
	and #0x7F
	cp #69
	jr c, 3$
	jr nz, 10$
	ld a, (DAC + 1)
	cp #0x33
	jr nc, 10$
3$:	call _dfix
	or a
	jr nz, 10$
	call _dmag
	bit 7, d
	jr nz, 10$
	push de			; the same steps as the original: the last digit is the same too
	call one
	pop de
4$:	srl d
	rr e
	push de
	jr nc, 5$
	call calc
	.db MUL + P, 0
5$:	pop de
	ld a, d
	or e
	jr z, 6$
	push de
	call calc
	.db GET + V, SET + P, MUL + P, GET + P, SET + V, 0
	pop de
	jr 4$
6$:	ld a, (REGS + 8 * (Q - X))
	rlca
	ret nc
	call calc
	.db GET + P, SET + ONE, DIV + P, 0
	ret
10$:	ld a, (REGS + 8 * (P - X))
	rlca
	jp c, nofc
	call calc
	.db SET + Q, CMP + HALF, 0
	push af
	call calc
	.db SET + P, 0
	pop af
	jp z, _dsqr_
	call _dlog_
	call calc
	.db MUL + Q, 0
	jp _dexp_
one:	call calc
	.db SET + ONE, 0
	ret
; the next number is (this one * RMUL + RADD) mod 10^14, a negative argument gives the start, 0 = the last one again
_drnd_::
	ld a, (DAC)
	or a
	jr z, 1$
	ld hl, #RNDX
	call m, _dacget
	call 2$
	call calc
	.db MUL + RMUL, 0
	ld hl, #consts + 8 * RADD
	call _argset
	call _rndadd
	call 2$
	jp _dnorm
1$:	call 2$
	jp _dnorm
2$:	ld hl, #RNDX
	call _dacset
	ld a, #64
	ld (DAC), a
	ret
