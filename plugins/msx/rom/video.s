; Screen 2, eight points at a time: the pattern of a byte is at ad, its colours (points, background) at ad + 2000h.
	.module video
	.area _CODE4
	.globl _cell, _fill8, _same8, _pp, _pk, _line8, _ldx, _ldy, _le, _lsx, _lsy, _lex, _ley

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

; void cell(u16 yx, u16 mc): the points of mask m in the byte of (x, y) get the colour c
_cell::
	ld a, l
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
	ld c, a
	set 5, h
	wraddr
	ld a, c
	out (0x98), a
	res 5, h
2$:	wraddr
	ld a, b
	or d
	out (0x98), a
	ret
4$:	ld a, c
	and #0xF0
	or e
	ld c, a
	set 5, h
	wraddr
	ld a, c
	out (0x98), a
	res 5, h
3$:	wraddr
	ld a, d
	cpl
	and b
	out (0x98), a
	ret

; void line8(u16 yx, u16 mc): the points from (x, y) to (lex, ley), one after the other: o = e; if (o > -dx) e -= dy, a step in x; if (o < dy) e += dx, one in y
_line8::
	exx
	ld bc, (_ldx)
	ld de, (_ldy)
	ld hl, (_le)
	exx
1$:	push hl
	push de
	call _cell
	pop de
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
	ld a, (_lsy)
	add a, h
	ld h, a
	jr 1$
7$:	exx
	jr 1$

; void fill8(u16 ad, u16 cn): n whole bytes to the right get the colour c: as background, without points
_fill8::
	set 5, h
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
	jr nz, _fill8
	ret

; u8 same8(u16 ad, int step, u8 max): how many of the next bytes are the same as pp, pk
_same8::
	pop iy
	dec sp			; B = max; what lies above it on the stack is never below SP: an interrupt would write there
	pop bc
	ld c, #0
	inc b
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
	jp (iy)
