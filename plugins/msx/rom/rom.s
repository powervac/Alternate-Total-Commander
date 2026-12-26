; The frame of the ROM: slot 2, pages 0 and 1. C-BIOS (slot 0) is switched into page 0 for every call.
	.module rom
	.globl _main, _ra, _raf, _rbc, _rde, _rhl, _basesp, _errentry, _run
	.area _HDR (ABS)
	.org 0x0000
	jp 0x0000
	.org 0x0038
	jp isr
	.org 0x4000
	.db 0x41, 0x42
	.dw init, 0, 0, 0
	.org 0x4010
	.db 0xED, 0xFE, 0xC9	; the emulator reads and writes sectors here (PHYDIO)
	.org 0x4020
	.db 0
	.area _FIX
init:	di
	ld a, #0xFA		; RAM, RAM, this ROM, this ROM
	out (0xA8), a
	ld sp, #0xF380
	ld hl, #0xF41F		; the variables of this program lie in KBUF
	ld de, #0xF420
	ld bc, #0x013E
	ld (hl), #0
	ldir
	ld hl, #0xF975		; and in the queues of PLAY and RS-232
	ld de, #0xF976
	ld bc, #0x01BF
	ld (hl), #0
	ldir
	ld hl, #ustub
	ld de, #0xF420
	ld bc, #ustubend - #ustub
	ldir
	ei
	jp _main

isr:	push af
	in a, (0xA8)
	push af
	and #0xFC
	out (0xA8), a
	call 0x0038
	di
	pop af
	out (0xA8), a
	pop af
	ei
	ret

jpix:	jp (ix)

_bios::	push ix
	push hl
	pop ix
	in a, (0xA8)
	push af
	and #0xFC
	out (0xA8), a
	ld bc, (_rbc)
	ld de, (_rde)
	ld hl, (_rhl)
	xor a
	ld a, (_ra)
	call jpix
	ld (_rhl), hl
	ld (_rde), de
	ld (_rbc), bc
	push af
	pop hl
	ld (_raf), hl
	pop af
	out (0xA8), a
	pop ix
	ei
	ret

; u8 slot0(u16 addr): a byte of the BIOS
_slot0::
	di
	in a, (0xA8)
	ld c, a
	and #0xFC
	out (0xA8), a
	ld b, (hl)
	ld a, c
	out (0xA8), a
	ld a, b
	ei
	ret

; u16 tapeblk(u8 *to, u16 n): bytes from the tape -> how many are missing
_tapeblk::
	push ix
	in a, (0xA8)
	push af
	and #0xFC
	out (0xA8), a
1$:	ld a, d
	or e
	jr z, 2$
	push hl
	push de
	call 0x00E4
	pop de
	pop hl
	jr c, 2$
	ld (hl), a
	inc hl
	dec de
	jr 1$
2$:	pop af
	out (0xA8), a
	pop ix
	ei
	ret

; u8 phydio(u16 sector, u8 *to): 0 = read
_phydio::
	push ix
	ex de, hl
	ld bc, #0x01F9
	xor a
	call 0x4010
	ld a, #0
	jr nc, 3$
	inc a
3$:	pop ix
	ei
	ret

_ucall::
	push ix
	push iy
	push hl
	pop ix
	call 0xF420
	pop iy
	pop ix
	ret

; in the RAM: a program of the user sees the usual slots (BIOS in pages 0 and 1)
ustub:	in a, (0xA8)
	push af
	and #0xF0
	out (0xA8), a
	ld hl, #0xF7F6
	ld a, #2
	call 0xF420 + ujp - ustub
	di
	pop af
	out (0xA8), a
	ei
	ret
ujp:	jp (ix)
ustubend:

; _FIX is in both banks at the same place; what follows is in page 0
	.area _CODE
_throw_::
	ld sp, (_basesp)
	ld a, #0xFA		; the first bank
	out (0xA8), a
	jp _errentry
_restart::
	ld sp, (_basesp)
	jp _run

; a function of the second bank (slot 1, page 1); its arguments and its result are in registers
far:	push af
	in a, (0xA8)
	ld b, a
	and #0xF3
	or #0x04
	out (0xA8), a
	pop af
	push bc
	call 9$
	pop bc
	push af
	ld a, b
	out (0xA8), a
	pop af
	ret
9$:	jp (iy)
	.macro bank2 name
	.globl name'_
name::	ld iy, #name'_
	jp far
	.endm
	bank2 _point
	bank2 _grpout
	bank2 _s_pset
	bank2 _s_line
	bank2 _s_circle
	bank2 _s_paint
	bank2 _s_draw
	bank2 _s_play
	bank2 _s_screen
	bank2 _s_color
	bank2 _s_put
	bank2 _s_sprite
	bank2 _s_vpoke
	bank2 _s_sound
	bank2 _numstr
	bank2 _val
	.macro math name
	.globl _'name
_far_'name::	ld iy, #_'name
	jp far
	.endm
	math expf
	math logf
	math sinf
	math cosf
	math tanf
	math atanf
	math sqrtf
