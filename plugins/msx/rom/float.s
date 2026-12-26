; Single precision for the Z80: the same names and calls as in the library of SDCC (which has them in C), so the linker takes these.
; first number in HLDE, second one on the stack, result in HLDE, the called routine removes the second one.
; While working: mantissa in H L D and the bits below it in E, exponent in C, sign in bit 7 of B, return address in IY.
	.module float
	.area _CODE
	.globl ___fsadd, ___fssub, ___fsmul, ___fsdiv, ___sint2fs, _findv

___fssub::
	ld iy, #5
	add iy, sp
	ld a, 0 (iy)
	xor #0x80
	ld 0 (iy), a
___fsadd::
	pop iy
	ld b, h
	ld a, l
	add a, a
	ld a, h
	adc a, a
	ld c, a
	set 7, l
	exx
	pop de
	pop hl
	ld b, h
	ld a, l
	add a, a
	ld a, h
	adc a, a
	ld c, a
	set 7, l
	exx
	jp z, same		; + 0
	ld a, c
	or a
	jp z, other		; 0 +
	exx
	sub c
	jr nc, 1$
	neg
	jr 2$
1$:	exx
2$:	cp #25			; the larger one is in the main registers
	jp nc, same
	push bc
	exx
	ld c, a
	ld h, l
	ld l, d
	ld d, e
	ld e, #0
3$:	ld a, c
	sub #8
	jr c, 4$
	ld c, a
	ld e, d
	ld d, l
	ld l, h
	ld h, #0
	jr 3$
4$:	inc c
	jr 6$
5$:	srl h
	rr l
	rr d
	rr e
6$:	dec c
	jr nz, 5$
	ld a, b
	push hl
	push de
	exx
	ld h, l
	ld l, d
	ld d, e
	ld e, #0
	ex de, hl
	xor b
	jp m, 7$
	pop bc
	add hl, bc
	ex de, hl
	pop bc
	adc hl, bc
	pop bc
	jr nc, round
	rr h
	rr l
	rr d
	rr e
	inc c
	jr round
7$:	pop bc
	or a
	sbc hl, bc
	ex de, hl
	pop bc
	sbc hl, bc
	pop bc
	jr nc, 8$
	ld a, b
	xor #0x80
	ld b, a
	xor a
	sub e
	ld e, a
	ld a, #0
	sbc a, d
	ld d, a
	ld a, #0
	sbc a, l
	ld l, a
	ld a, #0
	sbc a, h
	ld h, a
8$:	ld a, h
	or a
	jp m, round
	jr nz, 9$
	ld a, l
	or d
	or e
	jp z, zerof
	ld h, l
	ld l, d
	ld d, e
	ld e, #0
	ld a, c
	sub #8
	jp c, zerof
	jp z, zerof
	ld c, a
	jr 8$
9$:	dec c
	jp z, zerof
	sla e
	rl d
	adc hl, hl
	jp p, 9$
round:	sla e
	jr nc, pack
	inc d
	jr nz, pack
	inc l
	jr nz, pack
	inc h
	jr nz, pack
	ld h, #0x80
	inc c
pack:	ld e, d
	ld d, l
	ld l, h
	ld a, c
	inc a
	jp z, inff
same:	sla l
	ld a, c
	srl a
	ld h, a
	rr l
	bit 7, b
	jr z, 1$
	set 7, h
1$:	jp (iy)
other:	exx
	jp same
inff:	ld de, #0
	ld hl, #0x7F80
	bit 7, b
	jr z, 1$
	set 7, h
1$:	jp (iy)
zerof:	ld hl, #0
	ld d, h
	ld e, l
	jp (iy)

___fsmul::
	pop iy
	ld b, h
	ld a, l
	add a, a
	ld a, h
	adc a, a
	ld c, a
	set 7, l
	exx
	pop de
	pop hl
	jp z, zerof
	ld a, l
	add a, a
	ld a, h
	adc a, a
	jp z, zerof
	ld c, a
	set 7, l
	ld a, h
	exx
	xor b
	and #0x80
	ld b, a
	ld a, c
	exx
	add a, c
	exx
	ld c, a
	jr nc, 1$
	inc b
1$:	push bc
	ld c, l
	ld hl, #0
	exx
	ld a, e
	or a
	exx
	jr z, 2$
	ld b, a
	xor a
	call mul8
2$:	ex af, af'
	exx
	ld a, d
	or a
	exx
	ld b, a
	jr z, 3$
	ex af, af'
	call mul8
	jr 4$
3$:	ex af, af'
	ld l, h
	ld h, a
	xor a
4$:	ex af, af'
	exx
	ld a, l
	exx
	ld b, a
	ex af, af'
	call mul8
	pop de
	or a
	jp m, 5$
	sla b
	adc hl, hl
	adc a, a
	jr 6$
5$:	inc de
6$:	bit 7, b
	jr z, 7$
	inc l
	jr nz, 7$
	inc h
	jr nz, 7$
	inc a
	jr nz, 7$
	ld a, #0x80
	inc de
7$:	ld b, d
	res 7, d
	ld c, l
	ld l, h
	ld h, a
	ld a, e
	sub #127
	ld e, a
	ld a, d
	sbc a, #0
	jp c, zerof
	jp nz, inff
	ld a, e
	or a
	jp z, zerof
	ld d, c
	ld c, e
	jp pack

; A HL = (A HL + C DE * B) / 256, B = the bits that fall out
mul8:	rr b
	.rept 8
	.db 0x30, 2		; jr nc over the addition
	add hl, de
	adc a, c
	rra
	rr h
	rr l
	rr b
	.endm
	ret

___fsdiv::
	pop iy
	ld b, h
	ld a, l
	add a, a
	ld a, h
	adc a, a
	ld c, a
	set 7, l
	exx
	pop de
	pop hl
	jp z, zerof
	ld a, l
	add a, a
	ld a, h
	adc a, a
	ld c, a
	set 7, l
	ld a, h
	exx
	jp z, inff
	xor b
	ld b, a
	ld a, c
	exx
	sub c
	exx
	ld c, a
	sbc a, a
	ld h, a
	ld a, c
	add a, #127
	ld c, a
	ld a, h
	adc a, #0
	jp m, zerof
	jp nz, inff
	or c
	jp z, zerof
	push bc
	ld c, l
	ex de, hl
	exx
	ld a, l
	push de
	ld hl, #0
	ld d, l
	ld e, l
	ld b, #24
	exx
	pop de
	ld b, a
	or a
	sbc hl, de
	ld a, c
	sbc a, b
	jr nc, 1$
	add hl, de
	exx
	inc d
	exx
	add hl, hl
	rl c
	jr 2$
1$:	add hl, de
	or a
2$:	jr c, 4$
	sbc hl, de
	ld a, c
	sbc a, b
	jr c, 3$
	ld c, a
	scf
	jr 5$
3$:	add hl, de
	or a
	jr 5$
4$:	or a
	sbc hl, de
	ld a, c
	sbc a, b
	ld c, a
	scf
5$:	exx
	adc hl, hl
	rl e
	exx
	add hl, hl
	rl c
	exx
	dec b
	exx
	jr nz, 2$
	jr c, 6$
	sbc hl, de
	ld a, c
	sbc a, b
	ccf
6$:	ld a, #0
	rra
	exx
	pop bc
	dec d
	jr nz, 7$
	dec c
	jp z, zerof
7$:	ld d, l
	ld l, h
	ld h, e
	ld e, a
	jp round

___sint2fs::
	pop iy
	ld b, h
	bit 7, h
	jr z, 1$
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
1$:	ld a, h
	or l
	jp z, zerof
	ld c, #0x8E
	bit 7, h
	jr nz, 3$
2$:	dec c
	add hl, hl
	bit 7, h
	jr z, 2$
3$:	ld d, #0
	jp pack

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
	and #7
	inc a
	jr 6$
4$:	ld a, c
	and #7
	add a, #2
	jr 6$
5$:	and #7
	add a, #3
6$:	add a, l
	ld l, a
	jr nc, 1$
	inc h
	jr 1$
7$:	ld de, #0
	ret
