; PLAY and SOUND, and the numbers and letters in the texts of DRAW and PLAY
	.module play
	.include "m.inc"
	.globl neg16, ten16, cphd, var1, _tp, _cs, _a, _vt, _mp, _me, _mgot, _sst_n, _fc, _syn, _var, loada, _toint, _evs, _push, _macro, _mreset, _mput, _slot0
	.globl up, div8, isdig
MON	= 0xFF52		; PLAY statements that have not ended, the voices that still play in the first of them
MACT	= 0xFF53
PKN	= 0xFF62		; a packet for the queues of music.s
PKT	= 0xFF63
; a voice: its text, the settings, that stay from one PLAY to the next
MP	= 0
ME	= 2
LEN	= 4
TEMPO	= 5
OCT	= 6
VOL	= 7
ENV	= 8
PER	= 9
VSIZE	= 11
	.area _DATA2
voices:	.ds 3 * VSIZE
before:	.ds VSIZE
todo:	.ds 1			; the voices that have not ended
full:	.ds 1			; those whose queues have no room
started: .ds 1
whole:	.ds 2
	.area _CODE
; A = the next letter, 0 = the end; 1 = the border of a text that X has put in
_mch::	ld hl, (_mp)
	ld de, (_me)
	call cphd
	ld a, #0
	ret nc
	ld a, (hl)
	inc hl
	ld (_mp), hl
	call up
	cp #' '
	jr z, _mch
	cp #1
	jr z, _mch
	ret
; A = the next command: one ; may stand behind the last one
_mcmd::	call _mch
	cp #0x3B
	ret nz
	call _mch
	cp #0x3B
	ret nz
bad:	jp _fc
; A = the next character that is no space, it stays there; 0 = the end
_mblank:: ld hl, (_mp)
	ld de, (_me)
	call cphd
	ld a, #0
	ret nc
	ld a, (hl)
	cp #' '
	ret nz
	inc hl
	ld (_mp), hl
	jr _mblank
skip:	ld hl, (_mp)
	inc hl
	ld (_mp), hl
	ret
; int mnum(int def): a number, or HL when there is none -> DE; mgot: 1 = there was one, 2 = as =name;
_mnum::	push hl
	xor a
	ld (_mgot), a
	ld b, a			; the sign
1$:	call _mblank
	cp #'+'
	jr z, 2$
	cp #'-'
	jr nz, 3$
	inc b
2$:	call skip
	jr 1$
3$:	push bc
	cp #0x3D
	ld bc, #0
	jr nz, 5$
	ld de, (_tp)
	push de
	inc hl
	ld (_tp), hl
	CH
	call up
	sub #'A'
	cp #26
	jr nc, bad
	call var1
	ex de, hl
	ld a, (_vt)
	call loada
	call _toint
	ld bc, (_a + 3)
	ld hl, (_tp)
	ld (_mp), hl
	pop hl
	ld (_tp), hl
	ld a, #2
	ld (_mgot), a
	call _mblank
	cp #0x3B
	jr nz, bad
	jr 6$
5$:	call _mblank
	sub #'0'
	cp #10
	jr nc, 6$
	call skip
	ld hl, #-6554
	add hl, bc
	jr c, bad1
	call ten16
	jr c, bad1
	ld b, h
	ld c, l
	ld a, #1
	ld (_mgot), a
	jr 5$
6$:	ld d, b
	ld e, c
	pop bc
	pop hl
	ld a, (_mgot)
	or a
	jr nz, 7$
	ex de, hl
	ret
7$:	bit 0, b
	ret z
	jp neg16
bad1:	jp _fc
	.area _CODE2
; A = a number from B to C, E when there is none
range:	push bc
	ld h, #0
	ld l, e
	call _mnum
	pop bc
	ld a, d
	or a
	jp nz, _fc
	ld a, c
	cp e
	jp c, _fc
	ld a, e
	cp b
	ret nc
	jp _fc

; the register A of the sound chip = E
psg:	ld d, #0
	BIO 0x93
	ret
; void s_sound_(void)
_s_sound_::
	EVB
	cp #14
	jp nc, _fc
	push af
	NEED COMMA
	EVB
	ld e, a
	pop af
	jr psg
; void plinit_(void)
_plinit_::
	call _mreset
	ld hl, #voices + LEN
	ld de, #VSIZE - 6
	ld b, #3
1$:	ld (hl), #4
	inc hl
	ld (hl), #120
	inc hl
	ld (hl), #4
	inc hl
	ld (hl), #8
	ld a, #3
2$:	inc hl
	ld (hl), #0
	dec a
	jr nz, 2$
	add hl, de
	djnz 1$
tones:	ld a, #7
	ld e, #0xB8
	jr psg
; the first of the PLAY statements that wait begins
go:	ld hl, #MON
	ld a, (hl)
	or a
	jr nz, 1$
	ld a, #7
	ld (MACT), a
1$:	inc (hl)
	ret
periods: .dw 3421, 3229, 3048, 2877, 2715, 2563, 2419, 2283, 2155, 2034, 1920, 1812
semi:	.db 9, 11, 0, 2, 4, 5, 7
; void s_play_(void): the notes go into the queues of music.s, the program waits only when they are full
_s_play_::
	CH
	cp #'#'
	jp z, _syn
	push ix
	ld hl, #0x2B		; the BIOS knows how often the interrupt comes: 50 or 60 times in a second
	call _slot0
	rlca
	ld hl, #14400
	jr nc, 1$
	ld hl, #12000
1$:	ld (whole), hl
	ld ix, #voices
	ld hl, (STREND)
	inc h			; the texts are copied to the free memory: they need no room among the strings there
	ld b, #3
2$:	push hl
	ld hl, #0
	ld d, h
	ld e, l
	call vtext
	pop hl
	push bc
	push hl
	ld a, b
	cp #3
	jr z, 21$
	HAVE COMMA
	jr z, 9$
21$:	CH
	cp #COMMA
	jr z, 9$
	call _evs
	pop hl
	push hl
	ld a, (_a + 3)
	or a
	jr z, 3$
	ld de, #1024
	add hl, de
	ld de, (_cs)
	sbc hl, de
3$:	ld a, #0
	rla
	push af			; 1 = there is room
	pop bc
	pop hl
	push bc
	ld a, b
	or a
	jr z, 4$
	ex de, hl
	ld hl, (_a + 4)
	ld (_a + 4), de
	ld a, (_a + 3)
	ld c, a
	ld b, #0
	ldir
	ex de, hl
4$:	call _macro
	push de
	call _mblank
	cp #0x3B
	jp z, _fc
	ld hl, (_mp)
	ld de, (_me)
	call vtext
	pop hl
	pop af
	push hl
	or a
	call z, _push
9$:	pop hl
	pop bc
	ld de, #VSIZE
	add ix, de
	djnz 2$
	xor a
	ld (_sst_n), a
	ld (started), a
	ld (full), a
	call tones
	ld a, #7
	ld (todo), a
play:	ld a, (todo)
	or a
	jr z, 9$
	ld hl, #full
	cp (hl)
	jr nz, 1$
	ld hl, #started		; no room: start what is there, then wait
	ld a, (hl)
	ld (hl), #1
	or a
	call z, go
	ld a, (0xFC9B)
	cp #3
	jr z, 10$
	ei
	halt
1$:	xor a
	ld (full), a
	ld ix, #voices
	ld c, #1		; C = the bit of the voice
2$:	ld a, (todo)
	and c
	push bc
	call nz, packet
	pop bc
	ld de, #VSIZE
	add ix, de
	sla c
	bit 3, c
	jr z, 2$
	jr play
9$:	ld a, (started)
	or a
	call z, go
	ei
	halt
10$:	pop ix
	ret
vtext:	ld MP (ix), l
	ld MP + 1 (ix), h
	ld ME (ix), e
	ld ME + 1 (ix), d
	ret
; the next note of the voice C goes into its queue
packet:	push bc
	push ix
	pop hl
	ld de, #before
	ld bc, #VSIZE
	ldir
	ld l, MP (ix)
	ld h, MP + 1 (ix)
	ld (_mp), hl
	ld l, ME (ix)
	ld h, ME + 1 (ix)
	ld (_me), hl
	xor a
	ld (PKN), a
1$:	call command
	ld a, (PKN)
	or a
	jr z, 1$
	pop bc
	push bc
	ld a, c
	srl a			; 1, 2, 4 -> 0, 1, 2
	call _mput
	pop bc
	or a
	jr z, 2$
	ld hl, (_mp)
	ld MP (ix), l
	ld MP + 1 (ix), h
	ld a, (PKT)
	rlca
	ret nc
	ld hl, #todo
	jr 3$
2$:	push bc
	push ix
	pop de
	ld hl, #before
	ld bc, #VSIZE
	ldir
	pop bc
	ld hl, #full
3$:	ld a, (hl)
	xor c
	ld (hl), a
	ret
command: call _mcmd
	or a
	jr nz, 1$
	ld a, #128
	ld (PKT), a
	ld a, #1
	ld (PKN), a
	ret
1$:	cp #'O'
	jr nz, 2$
	ld de, #4
	ld bc, #0x0108
	call range
	ld OCT (ix), a
	ret
2$:	cp #'L'
	jr nz, 3$
	ld e, #4
	ld bc, #0x0140
	call range
	ld LEN (ix), a
	ret
3$:	cp #'T'
	jr nz, 4$
	ld e, #120
	ld bc, #0x20FF
	call range
	ld TEMPO (ix), a
	ret
4$:	cp #'V'
	jr nz, 5$
	ld e, #8
	ld bc, #15
	call range
	ld VOL (ix), a
	ld ENV (ix), #0
	ret
5$:	cp #'S'
	jr nz, 6$
	ld e, #1
	ld bc, #15
	call range
	or #16
	ld ENV (ix), a
	ret
6$:	cp #'M'
	jr nz, 7$
	ld hl, #255
	call _mnum
	ld a, d
	or e
	jp z, _fc
	ld PER (ix), e
	ld PER + 1 (ix), d
	ret
7$:	ld d, #255		; D = the note, C = its length
	ld c, LEN (ix)
	cp #'N'
	jr nz, 8$
	ld e, #255
	push bc
	ld bc, #96
	call range
	pop bc
	dec a
	ld d, a
	jr 12$
8$:	cp #'R'
	jr nz, 9$
	ld e, c
	ld bc, #0x0140
	call range
	ld c, a
	ld d, #255
	ld a, (_mgot)
	or a
	jr nz, 12$
	push bc
	push de
	call _mblank
	pop de
	pop bc
	cp #'.'
	jp z, _fc
	jr 12$
9$:	sub #'A'
	cp #7
	jp nc, _fc
	ld e, a
	ld d, #0
	ld hl, #semi
	add hl, de
	ld b, OCT (ix)
	ld a, (hl)
	jr 91$
90$:	add a, #12
91$:	djnz 90$
	ld d, a
	push de
	call _mblank
	pop de
	inc d
	cp #'#'
	jr z, 10$
	cp #'+'
	jr z, 10$
	dec d
	cp #'-'
	jr nz, 11$
	dec d
10$:	call skip
11$:	push de
	push bc
	call _mblank
	pop bc
	call isdig
	jr nc, 111$
	push bc
	ld bc, #64
	ld e, #4
	call range
	pop bc
	or a
	jr z, 111$
	ld c, a
111$:	pop de
12$:	push de			; a whole note in interrupts, divided by the tempo and the length
	push bc
	ld hl, (whole)
	ld c, TEMPO (ix)
	call div8
	pop bc
	call div8
	ld b, h
	ld c, l			; BC = the length, HL = what a dot adds
13$:	push hl
	call _mblank
	pop hl
	cp #'.'
	jr nz, 14$
	push hl
	call skip
	pop hl
	srl h
	rr l
	ex de, hl
	ld h, b
	ld l, c
	add hl, de
	ld b, h
	ld c, l
	ex de, hl
	jr 13$
14$:	ld a, b
	or c
	jr nz, 15$
	inc c
15$:	ld (PKT + 1), bc
	pop de
	inc d
	jr nz, 16$
	ld a, #2		; a rest
	ld (PKT), a
	xor a
	ld (PKT + 3), a
	ld a, #4
	ld (PKN), a
	ret
16$:	dec d
	ld a, d
	ld b, #0
17$:	inc b
	sub #12
	jr nc, 17$
	add a, #12
	add a, a
	ld e, a
	ld d, #0
	ld hl, #periods
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	jr 19$
18$:	srl d
	rr e
19$:	djnz 18$
	ld (PKT + 3), de
	ld hl, #PKT + 5
	ld b, #3
	ld a, ENV (ix)
	or a
	jr z, 21$
	ld b, #11
	ld e, PER (ix)
	ld d, PER + 1 (ix)
	ld a, d
	or e
	jr z, 20$
	ld b, #15
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
20$:	ld a, ENV (ix)
	and #15
	ld (hl), a
	inc hl
	ld (hl), #16
	jr 22$
21$:	ld a, VOL (ix)
	ld (hl), a
22$:	ld a, b
	ld (PKT), a
	ld a, l
	sub #<PKT - 1
	ld (PKN), a
	ret
