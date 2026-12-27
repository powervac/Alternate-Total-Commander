; The commands of the V9938 (MSX2). The registers of a command lie at F806h (cb in gfx.h): R32 is the first one.
; While a command is prepared the interrupts are off: the status register 2 is selected then, and the BIOS needs 0.
	.module video2
	.area _CODE4
CB	= 0xF806
_pw_n	= CB + 15
ACPAGE	= 0xFAF6

	.macro reg n
	out (0x99), a
	ld a, #n | 0x80
	out (0x99), a
	.endm

; interrupts off, status register 2, until the last command is ready
begin:	di
	ld a, #2
	reg 15
	in a, (0x99)
	rrca
	ret nc
	xor a				; at work: the interrupts must go on while we wait
	reg 15
	ei
	nop
	jr begin
; status register 0 again
end:	xor a
	reg 15
	ei
	ret
; the registers from A on: B of them, from HL
regs:	reg 17
	ld c, #0x9B
	otir
	ret

; void vwait(void)
_vwait::	call begin
	jr end
; void vcmd(u8 cmd): all the registers
_vcmd::	ld (CB + 14), a
	call begin
	ld hl, #CB
	ld b, #15
	ld a, #32
	call regs
	jr end

; void pset2_(int x, int y): the colour is in cb[12], the way in cb[14]
_pset2_::	call begin
	ld a, #36
	reg 17
	ld c, #0x9B
	out (c), l
	out (c), h
	out (c), e
	ld a, (ACPAGE)
	add a, d
	out (0x9B), a
	ld hl, #CB + 12
	ld a, #44
	ld b, #3
	call regs
	jr end

; the start of point2 and srch2: x, y
from:	call begin
	ld a, #32
	reg 17
	ld c, #0x9B
	out (c), l
	out (c), h
	out (c), e
	ld a, (ACPAGE)
	add a, d
	out (0x9B), a
	ld a, #44
	reg 17
	ret
; u8 point2(int x, int y)
_point2::	call from
	xor a
	out (0x9B), a
	out (0x9B), a
	ld a, #0x40
	out (0x9B), a
1$:	in a, (0x99)
	rrca
	jr c, 1$
	ld a, #7
	reg 15
	in a, (0x99)
	ld l, a
	call end
	ld a, l
	ret
; int srch2(int x, int y): the colour in cb[12], the way in cb[13] -> the place or -1
_srch2::	call from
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
	reg 15
	in a, (0x99)
	ld e, a
	ld a, #9
	reg 15
	in a, (0x99)
	and #1
	ld d, a
2$:	jp end

; void chr2(void): the 8 bytes at cb[16] as points; cb[24], cb[25] = their colour and the one behind them; the registers 36 to 46 are ready (LMMC, 8 * 8)
_chr2::	call begin
	ld hl, #CB + 16
	ld a, (hl)
	ld bc, (CB + 24)		; C = the colour of a point, B = the other one
	rlca
	ld a, c
	jr c, 1$
	ld a, b
1$:	ld (CB + 12), a			; the first point goes with the command
	push bc
	push hl
	ld hl, #CB + 4
	ld b, #11
	ld a, #36
	call regs
	ld a, #44 | 0x80
	reg 17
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
5$:	rrca				; not ready: but is the command still at work?
	rrca
	jr c, 4$
	pop hl
	jp end

; Rows of a picture. pw_n = cb[15] = how many bits of the byte at HL are done; cb[8] = the points of the row; bits = the bits of a point.
; void rowput(u8 *p, u16 bits): sends a row, the registers 36 to 46 are ready (LMMC)
_rowput::	ld a, (_pw_n)
	ld c, a
	ld a, #8
	sub c
	ld b, a				; B = the bits that are left in D
	ld d, (hl)
	inc hl
	ld a, c
	or a
	jr z, 2$
1$:	rlc d
	dec a
	jr nz, 1$
2$:	push ix
	push hl
	ld ix, (CB + 8)
	ld c, e				; C = the bits of a point
	call 10$
	ld (CB + 12), a
	push bc
	push de
	call begin
	ld hl, #CB + 4
	ld b, #11
	ld a, #36
	call regs
	ld a, #44 | 0x80
	reg 17
	pop de
	pop bc
	pop hl
3$:	dec ix
	push ix
	ex (sp), hl
	ld a, h
	or l
	pop hl
	jp z, 9$
	ld a, b
	or a
	jr nz, 4$
	bit 3, c
	jr nz, 20$
	bit 2, c
	jr nz, 30$
11$:	ld d, (hl)
	inc hl
	ld b, #8
4$:	call 10$
	ld e, a
5$:	in a, (0x99)
	rlca
	jr c, 6$
	rrca
	rrca
	jr c, 5$
	jr 9$				; the edge: the command has ended
6$:	ld a, e
	out (0x9B), a
	jr 3$
9$:	pop ix
	jp end
; whole bytes, one point each: as many as there are left
20$:	push ix
	pop bc
	ld b, c				; 0 = 256
21$:	in a, (0x99)
	rlca
	jr nc, 22$
	ld a, (hl)
	inc hl
	out (0x9B), a
	djnz 21$
	jr 9$
22$:	rrca
	rrca
	jr c, 21$
	jr 9$
; whole bytes, two points each
30$:	push ix
	ex (sp), hl
	ld a, l
	and #1
	ld e, a				; the odd point at the end
	srl h
	rr l
	ld b, l				; 0 = 256
	ld a, h
	or l
	ld l, e
	ld h, #0
	jr z, 31$
	ex (sp), hl
	pop ix
	jr 32$
31$:	pop hl				; only one point is left
	jr 11$
32$:	ld e, (hl)
	inc hl
33$:	in a, (0x99)
	rlca
	jr nc, 35$
	ld a, e
	rrca
	rrca
	rrca
	rrca
	out (0x9B), a
34$:	in a, (0x99)
	rlca
	jr nc, 36$
	ld a, e
	out (0x9B), a
	djnz 32$
	push ix				; is there an odd point?
	ex (sp), hl
	ld a, l
	pop hl
	or a
	jr nz, 11$
	jr 9$
35$:	rrca
	rrca
	jr c, 33$
	jr 9$
36$:	rrca
	rrca
	jr c, 34$
	jr 9$
; the next point -> A
10$:	ld a, b
	sub c
	ld b, a
	bit 3, c
	ld a, d
	ret nz
	rlc d
	rlc d
	ld a, d
	and #3
	bit 1, c
	ret nz
	rlc d
	rlc d
	ld a, d
	and #15
	ret

; void rowget(u8 *p, u16 bits): reads a row, the registers 32 to 46 are ready (LMCM)
_rowget::	push ix
	ld ix, (CB + 8)
	ld c, e
	ld a, (_pw_n)
	ld b, a				; B = the bits that D has already
	ld d, #0
	or a
	jr z, 2$
	ld d, (hl)
	ld a, #8
	sub b
1$:	srl d
	dec a
	jr nz, 1$
2$:	push hl
	push bc
	push de
	call begin
	ld a, #7
	reg 15
	in a, (0x99)			; the old answer goes away
	ld a, #2
	reg 15
	ld hl, #CB
	ld b, #15
	ld a, #32
	call regs
	pop de
	pop bc
	pop hl
3$:	in a, (0x99)
	rlca
	jr nc, 3$
	ld a, #7
	reg 15
	in a, (0x99)
	ld e, a
	ld a, #2
	reg 15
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
5$:	dec ix
	push ix
	ex (sp), hl
	ld a, h
	or l
	pop hl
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
7$:	pop ix
	jp end

; bytes one after the other from or to the video memory, the address is set. HL = the memory, DE = how many (not 0)
count:	ld b, e				; B, D = the turns of the loops
	ld a, e
	or a
	jr z, 1$
	inc d
1$:	ld c, #0x98
	ret
; void vrd(u8 *p, u16 n)
_vrd::	call count
1$:	inir
	dec d
	jr nz, 1$
	ret
; void vwr(u8 *p, u16 n)
_vwr::	call count
1$:	otir
	dec d
	jr nz, 1$
	ret
; the same moved by half a byte: CB + 15 has the upper half that waits
; void vrd4(u8 *p, u16 n)
_vrd4::	call count
	ld a, (_pw_n)
	ld e, a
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
; void vwr4(u8 *p, u16 n)
_vwr4::	call count
	ld a, (_pw_n)
	ld e, a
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
; u8 vstat(u8 n)
_vstat::	di
	reg 15
	in a, (0x99)
	ex af, af'
	xor a
	reg 15
	ex af, af'
	ei
	ret
