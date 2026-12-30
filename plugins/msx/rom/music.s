; What happens 50 times in a second: the music of PLAY and the function keys of ON KEY. Runs inside the interrupt (rom.s) with 16 KB of memory
; of our own in page 2, which no program sees. A voice v has a queue of packets there: 8000h + v * 100h, and its variables at 8300h + v + ...
; The FAT begins at 8320h (file.s).
; A packet: flags, length (2), then tone (2), period (2), shape, volume, each only when its flag is set.
	.module music
JIFFY	= 0xFC9E
MON	= 0xFF52		; and MACT
MACT	= 0xFF53
LASTJ	= 0xFF54
KON	= 0xFF56
KWAS	= 0xFF5A
PKN	= 0xFF62
PKT	= 0xFF63
QR	= 0			; where to read, where to write, how many bytes, the time that is left (its high byte: QLEFT + 3)
QW	= 3
QUSED	= 6
QLEFT	= 9
	.area _CODE

; void preset(void)
_preset::
	ld hl, #0x8300
	ld b, #15
1$:	ld (hl), #0
	inc l
	djnz 1$
	ld h, b
	ld l, b
	ld (MON), hl
	ret

; u8 pput(u8 v): the packet for voice v -> was there room
_pput::
	ld c, a
	add a, #QUSED
	ld l, a
	ld h, #0x83
	ld a, (PKN)
	ld b, a
	add a, (hl)
	cp #129
	jr c, 1$
	xor a
	ret
1$:	ld (hl), a
	dec l
	dec l
	dec l
	ld e, (hl)
	ld a, e
	add a, b
	ld (hl), a
	ld a, c
	add a, #0x80
	ld d, a
	ld hl, #PKT
2$:	ld a, (hl)
	inc hl
	ld (de), a
	inc e
	djnz 2$
	ld a, d
	ret

; E = the voice -> A = its next byte; HL is used, the others stay
get:	ld a, e
	add a, #QUSED
	ld l, a
	ld h, #0x83
	dec (hl)
	ld l, e
	ld a, (hl)
	inc (hl)
	ld l, a
	ld a, e
	add a, #0x80
	ld h, a
	ld a, (hl)
	ret
; register A of the sound chip = the next byte
getreg:	push af
	call get
	ld b, a
	pop af
reg:	di
	out (0xA0), a
	ld a, b
	out (0xA1), a
	ret

; HL = where the high byte of the time that is left lies; A stays
left:	ld hl, #0x8300 + QLEFT + 3
	add hl, de
	ld h, #0x83
	ret

; void ptick(void)
_ptick::
	ld de, (JIFFY)
	ld hl, (LASTJ)
	ld (LASTJ), de
	ld a, e
	sub l
	jr z, 1$
	cp #21
	jr c, 2$
1$:	ld a, #1
2$:	push af
	ld hl, (KON)
	ld a, h
	or l
	jr z, 4$
	ld de, (0xFBEB)		; the rows of the function keys
	ld a, d
	rl e
	rla
	rl e
	rla
	rl e
	rla
	cpl
	and #31
	ld c, a
	ld hl, #KWAS
	ld a, (hl)
	cpl
	and c
	ld (hl), c
	jr z, 4$
	ld l, a
	ld h, #0
	ld a, (0xFBEB)
	rra
	jr c, 3$
	add hl, hl		; with SHIFT: F6 to F10
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
3$:	ex de, hl		; KPEND |= DE & KON
	ld hl, #KON
	ld a, (hl)
	and e
	ld e, a
	inc l
	ld a, (hl)
	and d
	ld d, a
	inc l
	ld a, (hl)
	or e
	ld (hl), a
	inc l
	ld a, (hl)
	or d
	ld (hl), a
4$:	pop bc
tick:	ld a, (MON)
	or a
	ret z
	push bc
	ld hl, #MACT
	ld a, (hl)
	or a
	jr nz, 1$
	ld (hl), #7
1$:	ld de, #0x0100		; D = the bit of the voice, E = its number
voice:	ld a, (MACT)
	and d
	jr z, nextv
	call left
	ld b, (hl)
	dec l
	dec l
	dec l
	ld c, (hl)
	ld a, b
	or c
	jr z, 1$
	dec bc
	ld (hl), c
	inc l
	inc l
	inc l
	ld (hl), b
	ld a, b
	or c
	jr nz, nextv
1$:	ld a, e
	add a, #QUSED
	ld l, a
	ld a, (hl)
	or a
	jr z, nextv
	call get
	ld c, a
	rla
	jr nc, 2$
	ld a, e			; the end of this voice
	add a, #8
	ld b, #0
	call reg
	ld hl, #MACT
	ld a, (hl)
	xor d
	ld (hl), a
	jr nextv
2$:	call get
	push af
	call get
	call left
	ld (hl), a
	dec l
	dec l
	dec l
	pop af
	ld (hl), a
	bit 0, c
	jr z, 3$
	ld a, e
	add a, a
	call getreg
	ld a, e
	add a, a
	inc a
	call getreg
3$:	bit 2, c
	jr z, 4$
	ld a, #11
	call getreg
	ld a, #12
	call getreg
4$:	bit 3, c
	ld a, #13
	call nz, getreg
	bit 1, c
	ld a, e
	jr z, nextv
	add a, #8
	call getreg
nextv:	inc e
	sla d
	bit 3, d
	jr z, voice
	pop bc
	ld hl, #MACT
	ld a, (hl)
	or a
	jr nz, 1$
	dec l
	dec (hl)
	ret z
	inc l
	ld (hl), #7
1$:	dec b
	jp nz, tick
	ret
