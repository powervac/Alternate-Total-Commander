; The registers of the video processor, BEEP, the clock of an MSX2 with SET and GET; MSX turbo R: PAUSE, PCMPLAY, PCMREC
	.module sys
	.include "m.inc"
	.globl var1, _page, _tp, _a, _vt, _nt, _ra, _raf, _rbc, _rde, _rhl, _slot0, _bios, _fc, _syn, _error, _setu, _evu, _evs, _ex, _toflt, _var
	.globl _vreg, _vstat, ver, seta, storea, eos, parb, same, up, _dfix, _newstr, _out, _outs, _nl
	.globl _plinit_, _arrayof, _pica, _picn
LINLEN	= 0xF3B0
NB	= 0xF7C5
DPPAGE	= 0xFAF5
LBUF	= 0xF55E
	.area _DATA5
from:	.ds 3			; PCMPLAY
len:	.ds 3
way:	.ds 1
	.area _CODE2

	.area _CODE
; ---- VDP(n), BASE(n) ----
; DE = a number in brackets
pari:	NEED LP
	EVI
	push de
	NEED RP
	pop de
	ret
_vdpset_::
	call pari
	push de
	NEED EQ
	EVB
	pop hl
	ld e, a
	inc h
	dec h
	jr nz, bad
	ld a, l
	cp #8
	jr c, 2$
	call ver
	jr z, bad
	ld b, a
	ld a, l
	sub #9
	cp #16
	jr c, 1$
	sub #33 - 9
	cp #15
	jr c, 1$
	add a, #33 - 26
	cp #3
	jr nc, bad
	ld a, b
	cp #2
	jr c, bad
1$:	dec l
2$:	ld a, l
	ld l, e
	jp _vreg
bad:	jp _fc
_vdpget_::
	call pari
	ex de, hl
	ld a, h
	or a
	jr nz, 3$
	ld a, l
	ld de, #0xF3DF
	cp #9
	jr c, 1$
	call ver
	jr z, bad
	ld b, a
	ld de, #0xFFE7 - 9
	ld a, l
	cp #25
	jr c, 1$
	inc de
	inc de
	sub #26
	cp #3
	jr nc, bad
	ld a, b
	cp #2
	jr c, bad
1$:	add hl, de
	ld a, (hl)
2$:	jp seta
3$:	inc a
	jr nz, bad
	call ver
	jr z, bad
	xor a
	sub l
	jr z, bad
	cp #10
	jr nc, bad
	call _vstat
	jr 2$
; the tables of a mode: names, colours, patterns, sprite attributes, sprite patterns
bases:	.db 0x18, 0x20, 0, 0x1E, 0x38, 0, 0, 0, 0x76, 0x78, 0, 0, 0, 0x76, 0x78, 0, 0, 0, 0xFA, 0xF0, 0, 0, 0, 0xFA, 0xF0
_base_::
	call parb
	ld l, a
	ld h, #0
	call ver
	jr z, 2$
	dec a
	jr z, 1$
	ld a, l
	cp #50
	jr c, 1$
	cp #65
	jr nc, bad
	sub #50			; SCREEN 10 to 12, there is no 9
11$:	sub #5
	jr nc, 11$
	add a, #45
	ld l, a
1$:	ld a, l
	cp #45
	jp nc, bad
2$:	call 4$
	jr nc, 3$
	ld e, (hl)
	inc hl
	ld d, (hl)
	ex de, hl
	jp _setu
3$:	call ver
	jp z, bad
	ld de, #bases - 20
	add hl, de
	ld h, (hl)
	ld l, #0
	jp _setu
4$:	ld a, l			; carry = the BIOS has it, HL = where
	cp #20
	ret nc
	add hl, hl
	ld de, #0xF3B3
	add hl, de
	scf
	ret
; the next SCREEN uses it
_baseset_::
	call parb
	push af
	NEED EQ
	call _evu
	pop af
	cp #20
	jp nc, bad
	ld c, a
	ld hl, #0x1FFF
	cp #11
	jr z, 2$
	cp #12
	jr z, 2$
1$:	sub #5
	jr nc, 1$
	add a, #5
	add a, a
	push de
	ld e, a
	ld d, #0
	ld hl, #masks
	add hl, de
	pop de
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
2$:	ld a, l
	and e
	jp nz, bad
	ld a, h
	or #0xC0
	and d
	jp nz, bad
	ld l, c
	ld h, #0
	add hl, hl
	ld bc, #0xF3B3
	add hl, bc
	ld (hl), e
	inc hl
	ld (hl), d
	ret
masks:	.dw 0x3FF, 0x3F, 0x7FF, 0x7F, 0x7FF

	.area _CODE2
; ---- the clock (RP5C01), SET and GET ----
; A = the register A; the register B = C
rtc:	out (0xB4), a
	in a, (0xB5)
	and #15
	ret
rtw:	ld a, b
	out (0xB4), a
	ld a, c
	out (0xB5), a
	ret
; A = the register C of the block B
kept:	ld a, #13
	out (0xB4), a
	ld a, b
	or #8
	out (0xB5), a
	ld a, c
	call rtc
run:	ld bc, #0x0D08		; the clock itself again
	push af
	call rtw
	pop af
	ret
; the word behind the call, as word; the text goes on behind it
word2:	CH
	pop de
	call same
	push de
	ret z
	ld (_tp), hl
	ret
; the registers of the tens for the three places of a time (A = 0) or a date -> HL; the BIOS tells the order of a date (002Bh). A year is counted from 1980
places:	.db 5, 3, 1, 12, 10, 8, 10, 8, 12, 8, 10, 12
order:	or a
	ld hl, #places
	ret z
	ld hl, #0x2B
	call _slot0
	rrca
	rrca
	rrca
	rrca
	and #7
1$:	sub #3
	jr nc, 1$
	add a, #3
	ld e, a
	add a, a
	add a, e
	ld e, a
	ld d, #0
	ld hl, #places + 3
	add hl, de
	ret
settime: push af
	call _evs
	ld a, (_a + 3)
	cp #8
	jp nz, _syn
	pop af
	push af
	call order
	push hl
	ld de, (_a + 4)
	ld bc, #NB
1$:	push bc
	call digit
	ld b, a
	add a, a
	add a, a
	add a, b
	add a, a
	ld b, a
	call digit
	add a, b
	ld b, a
	inc de
	ld a, (hl)
	inc hl
	ld c, #23
	cp #5
	jr z, 4$
	ld c, #59
	jr c, 4$
	ld c, #31
	cp #8
	jr z, 3$
	ld c, #12
	cp #10
	jr z, 3$
	ld a, b
	sub #80
	jr nc, 2$
	add a, #100
2$:	ld b, a
	ld c, #99
	jr 4$
3$:	ld a, b
	or a
	jp z, _fc
4$:	ld a, c
	cp b
	jp c, _fc
	ld a, b
	pop bc
	ld (bc), a
	inc bc
	ld a, c
	cp #<(NB + 3)
	jr nz, 1$
	pop hl
	ld bc, #0x0D00		; it stands still, the first block
	call rtw
	pop af
	push af
	jr nz, 5$
	ld b, #15
	call rtw
5$:	ld de, #NB
6$:	ld a, (hl)
	ld b, a
	cp #12
	ld a, (de)
	jr nz, 7$
	push af
	and #3
	ld (way), a
	pop af
7$:	ld c, #-1
8$:	inc c
	sub #10
	jr nc, 8$
	add a, #10
	push af
	call rtw
	pop af
	ld c, a
	dec b
	call rtw
	inc hl
	inc de
	ld a, e
	cp #<(NB + 3)
	jr nz, 6$
	pop af
	or a
	jp z, run
	ld bc, #0x0D01
	call rtw
	ld b, #11
	ld a, (way)
	ld c, a
	call rtw
	jp run
digit:	ld a, (de)
	inc de
	sub #'0'
	cp #10
	ret c
	jp _fc
; The settings in the memory of the clock (its blocks 2 and 3), as an MSX2 keeps them there: when there are none yet, those of a new MSX2. Leaves block 2
fresh:	.db 10, 0, 0, 0, 5, 2, 15, 4, 4, 3, 1, 0
cmos:	ld bc, #0x0D0A
	call rtw
	xor a
	call rtc
	cp #10
	ret z
	ld hl, #fresh
	ld b, #0
1$:	ld c, (hl)
	call rtw
	inc hl
	inc b
	ld a, b
	cp #12
	jr nz, 1$
	call block3
	ld bc, #0x0000
	jp rtw
block3:	ld bc, #0x0D0B
	jp rtw
; Z = there are such settings
settings: call ver
	jr nz, 1$
	dec a
	ret
1$:	ld bc, #0x0200
	call kept
	cp #10
	ret
must:	call eos		; there must be something
	ret nz
	ld a, #24
	jp _error
_set2_::
	call ver
	jp z, _fc
	call word2
	.asciz "PAGE"
	jr z, 2$
	call must
	ld a, (SCRMOD)
	cp #5
	jp c, _fc
	ld hl, (DPPAGE)
	push hl
	CH
	cp #COMMA
	jr z, 1$
	EVB
	pop hl
	ld l, a
	push hl
1$:	HAVE COMMA
	jr z, 11$
	EVB
	pop hl
	ld h, a
	push hl
11$:	pop hl
	ld a, l
	ld l, h
	jp _page
2$:	call ver
	dec a
	jr z, 5$
	call word2
	.asciz "SCROLL"
	jr z, 5$
	call must
	cp #COMMA
	jr z, 3$
	EVI
	ld a, d
	and #0xFE
	jp nz, _fc
	push de
	ld hl, #7
	add hl, de
	srl h
	rr l
	srl h
	rr l
	srl l
	res 6, l
	ld a, #26
	call _vreg
	pop de
	xor a
	sub e
	and #7
	ld l, a
	ld a, #27
	call _vreg
3$:	HAVE COMMA
	ret z
	call eos
	ret z
	cp #COMMA
	jr z, 31$
	EVB
	ld l, a
	ld a, #23
	call _vreg
31$:	ld d, #2		; the 8 points on the left are hidden, two pages side by side
4$:	push de
	HAVE COMMA
	pop de
	ret z
	CH
	cp #COMMA
	jr z, 42$
	push de
	EVB
	pop de
	cp #2
	jp nc, _fc
	ld b, a
	ld a, (0xFFFA)
	or d
	dec b
	jr z, 41$
	xor d
41$:	ld l, a
	ld a, #25
	call _vreg
42$:	dec d
	jr nz, 4$
	ret
5$:	call word2
	.asciz "ADJUST"
	jr z, 6$
	NEED LP
	EVI
	call 7$
	push af
	NEED COMMA
	EVI
	call 7$
	push af
	NEED RP
	pop af
	add a, a
	add a, a
	add a, a
	add a, a
	pop bc
	or b
	ld l, a
	ld a, #18
	jp _vreg
7$:	ld hl, #7		; -7 to 8 -> -n & 15
	add hl, de
	ld a, h
	or a
	jp nz, _fc
	ld a, l
	cp #16
	jp nc, _fc
	ld a, e
	neg
	and #15
	ret
6$:	HAVE 0xCB
	jr z, 8$
	xor a
	jr 9$
8$:	call word2
	.asciz "DATE"
	jr z, sbeep
9$:	call settime		; (A = 1: a date)
alarm:	HAVE COMMA
	ret z
	NEED 0x41
	ret
sbeep:	HAVE 0xC0		; BEEP tone, volume
	jr z, 13$
	call cmos
	ld bc, #0x0D0A
	call rtw
	ld a, c
	call rtc
	push af
	call must
	pop bc
	ld a, b
	and #3
	ld c, a
	ld a, b
	rrca
	rrca
	and #3
	ld b, a
	CH
	cp #COMMA
	jr z, 11$
	push bc
	call one4
	pop bc
	ld b, a
11$:	push bc
	HAVE COMMA
	pop bc
	jr z, 12$
	push bc
	call one4
	pop bc
	ld c, a
12$:	ld a, b
	add a, a
	add a, a
	or c
	push af
	ld bc, #0x0D0A
	call rtw
	pop bc
	ld c, b
	ld b, #10
	call rtw
	jp run
13$:	HAVE 0xC5		; SCREEN: there is nothing that keeps it
	ret nz
	call word2
	.asciz "PROMPT"
	jr z, 16$
	call _evs		; 6 letters, two half bytes for each
	call cmos
	call block3
	ld bc, #0x0002
	call rtw
	ld hl, (_a + 4)
	ld a, (_a + 3)
	ld e, a
	inc b
14$:	ld a, e
	or a
	jr z, 15$
	dec e
	ld a, (hl)
	inc hl
15$:	ld c, a
	call rtw
	inc b
	ld a, c
	rrca
	rrca
	rrca
	rrca
	ld c, a
	call rtw
	inc b
	ld a, b
	cp #13
	jr nz, 14$
	jp run
16$:	call word2
	.asciz "TITLE"
	jr nz, 17$
	call word2
	.asciz "PASSWORD"
	jr z, svideo
17$:	call _evs
	HAVE COMMA
	ret z
one4:	EVB			; 1 to 4 -> 0 to 3
	dec a
	cp #4
	ret c
	jp _fc
svideo:	call word2
	.asciz "VIDEO"
	jp z, _syn
19$:	call eos
	ret z
	HAVE COMMA
	jr nz, 19$
	EVB
	jr 19$
; u8 get2_(void): GET DATE a$, GET TIME a$ -> 0 = another GET
_get2_::
	call ver
	ret z
	HAVE 0xCB
	ld a, #0
	jr nz, 1$
	call word2
	.asciz "DATE"
	ret z
1$:	or a
	push af
	call var1
	ld a, (_vt)
	cp #3
	ld a, #13
	jp nz, _error
	pop af
	push de
	push af
	call run
	pop af
	push af
	call order
	pop af
	ld c, #':'
	jr z, 3$
	ld c, #'/'
3$:	xor a
	call rtc
	ld b, a
	push bc
	push hl
	ld de, #NB
4$:	push bc
	ld a, (hl)
	call tens
	ld a, (hl)
	cp #12
	ld a, b
	pop bc
	jr nz, 6$
	add a, #8
	cp #10
	jr c, 6$
	sub #10
6$:	add a, #'0'
	ld (de), a
	inc de
	ld a, (hl)
	dec a
	call rtc
	add a, #'0'
	ld (de), a
	inc de
	ld a, c
	ld (de), a
	inc de
	inc hl
	ld a, e
	cp #<(NB + 9)
	jr nz, 4$
	pop hl
	pop bc
	xor a
	call rtc
	cp b
	jr nz, 3$		; the next second came in between
	ld a, #8
	call _newstr
	ld hl, #NB
	ld de, (_a + 4)
	ld bc, #8
	ldir
	pop hl
	ld a, #3
	call storea
	call alarm
	ld a, #1
	ret
; ---- the memory of the clock: SET PROMPT, SET BEEP ----
_prompt_::
	call settings
	jr nz, 3$
	ld bc, #0x0300
	call kept
	cp #2
	jr nz, 3$
	ld c, #1
1$:	ld b, #3
	push bc
	inc c
	call kept
	rlca
	rlca
	rlca
	rlca
	pop bc
	push bc
	push af
	call kept
	pop bc
	or b
	jr z, 2$
	call _out
	pop bc
	inc c
	inc c
	ld a, c
	cp #13
	jr nz, 1$
	jp _nl
2$:	pop bc
	jp _nl
3$:	ld hl, #oktext
	call _outs
	jp _nl
oktext:	.asciz "Ok"
sn:	di			; the register B of the sound chip = C
	ld a, b
	out (0xA0), a
	ld a, c
	out (0xA1), a
	ei
	ret
delay:	dec de
	ld a, d
	or e
	jr nz, delay
	ret
; C-BIOS has no BEEP. The four sounds of an MSX2: one note; a chord, two notes and three notes that fade away. The louder, the smaller the steps
vols:	.db 4, 7, 10, 15
tones:	.db 166, 0, 42, 53, 0, 107, 71, 85, 0
waits:	.dw 10650, 6085, 4260, 2840, 3487, 1992, 1395, 930
_beep_::
	call _plinit_
	call settings
	ld a, #1		; an MSX has the first one
	jr nz, 1$
	ld bc, #0x020A
	call kept
1$:	ld e, a			; the tone and the volume
	ld bc, #0x0100
2$:	call sn
	inc b
	inc b
	bit 3, b
	jr z, 2$
	ld a, e
	and #3
	ld l, a
	ld h, #0
	ld bc, #vols
	add hl, bc
	ld d, (hl)
	ld a, e
	cp #4
	jr c, 3$
	and #12
	cp #4
	jr z, 4$
3$:	ld bc, #0x07BE
	call sn
4$:	ld a, e
	cp #4
	jr nc, 5$
	ld bc, #0x0055
	call sn
	ld b, #8
	ld c, d
	call sn
	ld de, #4880
	call delay
	jr 9$
5$:	ld hl, #tones
	cp #8
	jr c, 6$
	inc hl
	inc hl
	cp #12
	jr c, 6$
	inc hl
	inc hl
	inc hl
6$:	ld a, (hl)
	or a
	jr z, 9$
	inc hl
	ld b, #0
	ld c, a
	call sn
	ld bc, #0x02A7
	call sn
	ld bc, #0x04A8
	call sn
	push hl
	ld a, e
	and #15
	cp #12
	jr nc, 61$
	and #3
61$:	and #7
	add a, a
	ld c, a
	ld b, #0
	ld hl, #waits
	add hl, bc
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ld c, d
7$:	call sn3
	push de
	ld d, h
	ld e, l
	call delay
	pop de
	dec c
	jr nz, 7$
	pop hl
	jr 6$
9$:	ld c, #0
	call sn3
	jp _plinit_
sn3:	ld b, #8
	call sn
	inc b
	call sn
	inc b
	jp sn

; void stamp_(u8 *p): the time and the date of now for an entry; an MSX without a clock: 1 January 1984
_stamp_::
	push hl
	call ver
	ld de, #0
	ld bc, #0x0821
	jr z, 1$
	call run
	ld hl, #0
	ld a, #5
	ld b, #1
	call 2$
	ld b, #6
	ld a, #3
	call 2$
	ld a, #1
	call clk
	srl a
	ld b, #5
	call 3$
	push hl
	ld hl, #0
	ld a, #12
	ld b, #1
	call 2$
	ld b, #4
	ld a, #10
	call 2$
	ld b, #5
	ld a, #8
	call 2$
	ld b, h
	ld c, l
	pop de
1$:	pop hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld (hl), c
	inc hl
	ld (hl), b
	ret
2$:	push bc			; HL = HL << B | the number at the registers A - 1, A
	call clk
	pop bc
3$:	add hl, hl
	djnz 3$
	or l
	ld l, a
	ret
clk:	call tens
	dec c
	ld a, c
	call rtc
	ld c, a
	ld a, b
	add a, a
	add a, a
	add a, b
	add a, a
	add a, c
	ret
; B = the register A with tens, without the bits that mean something else; C = A
tens:	ld c, a
	call rtc
	ld b, a
	ld a, c
	cp #5
	jr z, 1$
	cp #8
	jr z, 1$
	cp #10
	ret nz
	res 1, b
1$:	res 2, b
	res 3, b
	ret

; ---- MSX turbo R: CALL PAUSE, PCMPLAY, PCMREC ----
; the clock E6h, E7h counts 255682 times in a second -> DE
ticks:	in a, (0xE7)
	ld d, a
	in a, (0xE6)
	ld e, a
	in a, (0xE7)
	cp d
	jr nz, ticks
	ret
named:	ld hl, #0xFD89		; is that the name behind CALL?
	pop de
1$:	ld a, (de)
	inc de
	cp (hl)
	jr nz, 2$
	inc hl
	or a
	jr nz, 1$
	push de
	inc a
	ret
2$:	or a
	jr z, 3$
	ld a, (de)
	inc de
	jr 2$
3$:	push de
	ret
endstmt: NEED RP
	call eos
	ret z
	jp _syn
; an address up to 1FFFFh -> A, HL: the video memory has so many
wide:	call _ex
	ld hl, (_a + 3)
	ld a, (_a)
	sub #2
	ret z
	call _toflt
	call _dfix
	ld a, (DAC)
	ld hl, #0
	cp #65
	jr nc, 1$
	xor a
	ret
1$:	sub #64
	cp #7
	jp nc, _fc
	ld b, a
	ld c, h
2$:	push hl			; the next digit
	ld hl, #DAC + 3
	xor a
	rld
	dec hl
	rld
	dec hl
	rld
	pop hl
	push af
	ld a, c			; * 10
	ld d, h
	ld e, l
	add hl, hl
	adc a, a
	add hl, hl
	adc a, a
	add hl, de
	adc a, c
	add hl, hl
	adc a, a
	ld c, a
	pop af
	add a, l
	ld l, a
	jr nc, 5$
	inc h
	jr nz, 5$
	inc c
5$:	djnz 2$
	ld a, c
	cp #2
	ret c
	jp _fc
_turbo_::
	call named
	.asciz "PAUSE"
	jr z, 5$
	NEED LP
	call _evu
	push de
	call endstmt
	pop bc
	call ticks
	ld h, d
	ld l, e			; HL = the last one, BC = how many
	exx
	ld b, #0
	exx
1$:	ld a, b
	or c
	jr z, 9$
	ld a, (0xFC9B)
	cp #3
	jr z, 9$
	dec bc
	exx			; 255 or 256 of them, 255.682 on the average
	ld a, b
	add a, #174
	ld b, a
	exx
	ld a, #0
	jr c, 2$
	dec a
2$:	push bc
	ld b, a
3$:	call ticks
	ex de, hl
	or a
	sbc hl, de
	inc h
	dec h
	jr nz, 4$
	ld a, b
	or a
	jr z, 31$
	cp l
	jr z, 4$
31$:	ex de, hl
	jr 3$
4$:	ld l, b
	ld h, #0
	ld a, b
	or a
	jr nz, 41$
	inc h
41$:	add hl, de
	pop bc
	jr 1$
9$:	ld a, #1
	ret
5$:	call named
	.asciz "PCMREC"
	push af			; A = 1: to record
	jr nz, 6$
	call named
	.asciz "PCMPLAY"
	jr nz, 6$
	pop bc
	ret
6$:	NEED LP
	HAVE 0x40
	push af
	jr z, 7$
	call wide
	ld (from), hl
	ld (from + 2), a
	NEED COMMA
	call wide
	ld de, (from)
	or a
	sbc hl, de
	ld (len), hl
	ld hl, #from + 2
	sbc a, (hl)
	jp c, _fc
	ld (len + 2), a
	ld hl, (len)
	inc hl
	ld (len), hl
	ld a, h
	or l
	jr nz, 8$
	ld hl, #len + 2
	inc (hl)
	jr 8$
7$:	xor a
	ld (from + 2), a
	ld (len + 2), a
	call _arrayof
	ld a, (_nt)
	cp #3
	jp z, _fc
	ld hl, (_pica)
	ld (from), hl
	ld hl, (_picn)
	ld (len), hl
	NEED COMMA
	CH
	cp #COMMA
	jr z, 8$
	call _evu
	ld hl, (_picn)
	or a
	sbc hl, de
	jp c, _fc
	ld (len), de
	ld a, d
	or e
	jp z, _fc
8$:	NEED COMMA
	EVB
	cp #4
	jp nc, _fc
	pop de			; D = there are addresses
	pop hl			; H = to record
	ld e, a			; the way
	ld a, h
	ld (way), a
	ld b, #2
	dec h
	jr nz, 10$
	ld b, h
10$:	push de			; the level that starts the recording, 1 = silence gets short; S = the video memory
	push bc
	HAVE COMMA
	pop bc
	pop de
	jr z, 15$
	CH
	cp #COMMA
	jr z, 14$
	call up
	cp #'S'
	jr nz, 11$
	ld a, d
	or a
	jr z, 11$
	inc hl
	ld (_tp), hl
	set 7, e
	jr 15$
11$:	bit 1, b
	jp nz, _syn
	push de
	push bc
	EVB
	pop bc
	pop de
	bit 0, b
	jr z, 12$
	cp #2
	jr nc, 13$
	add a, a
	add a, a
	jr 131$
12$:	bit 7, a
	jr z, 130$
13$:	jp _fc
130$:	and #0x78
131$:	or e
	ld e, a
14$:	inc b
	ld a, b
	cp #3
	jr nz, 10$
15$:	bit 7, e
	jr nz, 16$
	ld a, (from + 2)	; it must lie below FFFFh
	or a
	jr nz, 13$
	ld hl, (from)
	ld bc, (len)
	add hl, bc
	ld a, (len + 2)
	adc a, #0
	jr z, 16$
	dec a
	or h
	or l
	jr nz, 13$
16$:	push de
	call endstmt
	pop de
	ld a, e
	ld (_ra), a
	ld hl, (from)
	ld (_rhl), hl
	ld hl, (len)
	ld (_rbc), hl
	ld a, (from + 2)
	ld l, a
	ld a, (len + 2)
	ld h, a
	ld (_rde), hl
	ld hl, #0x186
	ld a, (way)
	or a
	jr z, 17$
	ld l, #0x89
17$:	call _bios
	ld hl, (_raf)
	bit 0, l
	jr z, 18$
	dec h
	jp z, _fc		; 15.75 kHz is too fast for the Z80
18$:	ld a, #1
	ret

