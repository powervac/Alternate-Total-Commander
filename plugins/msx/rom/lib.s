; What all banks use: the video memory, the registers of the video processor, the machine
	.module lib
	.include "m.inc"
	.globl _var, _tp, _syn, _slot0, _fc, _vouts, _seti
	.area _CODE
; A = the machine: 0 = MSX, 1 = MSX2, 2 = MSX2+, 3 = turbo R; Z = MSX
ver::	push hl
	ld hl, #0x2D
	call _slot0
	pop hl
	or a
	ret
; an MSX has 16 KB of video memory
_vchk::	ld a, h
	cp #0x40
	ret c
	call ver
	ret nz
	jp _fc
; void vset(u16 ad): an address to read from, setw: to write to. From SCREEN 5 on it counts from the page that is drawn to. Changes A, BC
_vset::	ld b, #0
	jr set
setw::	ld b, #0x40
set:	ld a, (SCRMOD)
	cp #5
	jr c, 3$
	cp #7
	ld a, (ACPAGE)
	jr c, 2$
	add a, a
2$:	add a, a
	ld c, a
	ld a, h
	rlca
	rlca
	and #3
	add a, c
	di
	out (0x99), a
	ld a, #0x8E
	out (0x99), a
3$:	di
	ld a, l
	out (0x99), a
	ld a, h
	and #0x3F
	or b
	out (0x99), a
	ei
	ret
_vget::	call _vset
	in a, (0x98)
	ret
; HL = the address, A = the byte
vputa::	push af
	call setw
	pop af
	out (0x98), a
	ret
; BC bytes from DE to HL. Not over a border of 16 KB
vwrite:: push bc
	call setw
	ex de, hl
	pop de
	jp _vouts
; void vreg(u8 r, u8 v): a register with its copy for VDP(n)
_vreg::	ld c, a
	ld b, l
	ld a, l
	di
	out (0x99), a
	ld a, c
	or #0x80
	out (0x99), a
	ei
	ld h, #0xF3
	ld a, c
	cp #8
	jr c, 1$
	ld h, #0xFF
	cp #24
	jr c, 1$
	cp #28
	ret nc
	inc a
	inc a
1$:	add a, #0xDF
	ld l, a
	ld (hl), b
	ret
; MSX2+: SCREEN 10 to 12 are SCREEN 8 with bits in register 25; RG25SA and the bit 5 of MODE say it, as in the original
; void noyjk(void): the registers 25 to 27 are 0
_noyjk::
	call ver
	cp #2
	ret c
	ld hl, #0xFFFA
1$:	ld a, (hl)
	or a
	jr z, 2$
	push hl
	ld a, l
	sub #0xE1
	ld l, #0
	call _vreg
	pop hl
2$:	inc l
	ld a, l
	cp #0xFD
	jr nz, 1$
	ld hl, #0xFAFC
	res 5, (hl)
	ret
; u8 ten(void): SCREEN 10? NZ = yes. Changes only A
_ten::	ld a, (0xFFFA)
	and #0x10
	ret z
	ld a, (0xFAFC)
	cpl
	and #0x20
	ret z
	ld a, (SCRMOD)
	sub #8
	jr z, 1$
	xor a
	ret
1$:	inc a
	ret
; C, HL = DE * A
mul8::	ld bc, #0x0800
	ld h, c
	ld l, c
1$:	add hl, hl
	rl c
	add a, a
	jr nc, 2$
	add hl, de
	jr nc, 2$
	inc c
2$:	djnz 1$
	ret
; HL / C -> HL, the rest in A
div8::	ld b, #16
	xor a
1$:	add hl, hl
	rla
	jr c, 2$
	cp c
	jr c, 3$
2$:	sub c
	inc l
3$:	djnz 1$
	ret
; a whole number as the value: A, HL
seta::	ld l, a
	ld h, #0
	jp _seti
; Z = the statement ends here
eos::	CH
	ret z
	cp #':'
	ret
; a byte in brackets
parb::	NEED LP
	EVB
	push af
	NEED RP
	pop af
	ret
; the text at HL and the word behind the call, that ends with 0. NZ = the same, HL behind it
word::	pop de
	call same
	push de
	ret
; the same for the word at DE; DE behind it
same::	ld a, (de)
	inc de
	or a
	jr z, 2$
	cp (hl)
	inc hl
	jr z, same
1$:	ld a, (de)
	inc de
	or a
	jr nz, 1$
	ret
2$:	inc a
	ret
; HL = the bit A
bit16::	ld hl, #1
	inc a
1$:	dec a
	ret z
	add hl, hl
	jr 1$
; ON, OFF, STOP -> A = 1, 0, 2
onoff::	CH
	inc hl
	ld (_tp), hl
	sub #0x95
	jr z, 1$
	sub #0xEB - 0x95
	ret z
	cp #0xA5		; STOP
	ld a, #2
	ret z
	jp _syn
1$:	inc a
	ret
; (HL) = (HL) without the bits DE
clr16::	ld a, e
	cpl
	and (hl)
	ld (hl), a
	inc hl
	ld a, d
	cpl
	and (hl)
	ld (hl), a
	ret
; (HL) = (HL) with the bits DE. Keeps A
set16::	push af
	ld a, (hl)
	or e
	ld (hl), a
	inc hl
	ld a, (hl)
	or d
	ld (hl), a
	pop af
	ret
; Z = the statement ends here, also before ELSE
endq::	call eos
	ret z
	cp #0xA1
	ret
; BC / DE -> BC, the rest in HL
div16::	ld hl, #0
	ld a, #16
1$:	sla c
	rl b
	adc hl, hl
	jr c, 2$
	sbc hl, de
	jr nc, 3$
	add hl, de
	jr 4$
2$:	or a
	sbc hl, de
3$:	inc c
4$:	dec a
	jr nz, 1$
	ret
; HL - DE: the flags
cphd::	or a
	sbc hl, de
	add hl, de
	ret
; a variable that may be new
var1::	ld a, #1
	jp _var
; HL = BC * 10 + A, carry = too much in the last step. BC = A
ten16::	ld h, b
	ld l, c
	add hl, hl
	add hl, hl
	add hl, bc
	add hl, hl
	ld c, a
	ld b, #0
	add hl, bc
	ret
; A = the background; SCREEN 6 makes four points of it as the original does: a colour above 3 (chosen on another screen) counts with all of its bits
back::	ld a, (0xF3EA)
	ld c, a
	ld a, (0xFCAF)
	cp #6
	ld a, c
	ret nz
	rrca
	rrca
	or c
	ret
