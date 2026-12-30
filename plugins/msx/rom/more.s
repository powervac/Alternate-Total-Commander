; The texts of the errors, WIDTH, KEY, CALL with FORMAT
	.module more
	.include "m.inc"
	.globl _tp, _a, _vt, _zero, _error, _syn, _fc, _var, _par, _evs, _toint, _toflt, _seti, loada
	.globl _out, _outs, _nl, _clm, onoff, bit16, eos, clr16, set16, _callext, _turbo, _rawsec_, ver
LINLEN	= 0xF3B0
TTY	= 0xF661
KON	= 0xFF56
KPEND	= 0xFF58
KSTR	= 0xFF5B
SECBUF	= 0xFFA3
DISK	= 0xFFA5
MAXF	= 0xFFA6
OPEND	= 0xFF9D
HIMEM	= 0xFC4A
FNKSTR	= 0xF87F
PROCNM	= 0xFD89
	.area _CODE2
; the number + 80h, then the text
; The number + 80h, then the text; in it 1, 2, ... = a word, that is the text with 60h more. FFh = the one for all other numbers
msgs:	.db 0x81
	.ascii "NEXT "
	.db 6
	.ascii "FOR"
	.db 0x82
	.ascii "Syntax"
	.db 1
	.db 0x83
	.ascii "RETURN "
	.db 6
	.ascii "GOSUB"
	.db 0x84
	.db 5
	.ascii "DATA"
	.db 0x85
	.ascii "Illegal function call"
	.db 0x86
	.ascii "Overflow"
	.db 0x87
	.db 5
	.ascii "memory"
	.db 0x88
	.db 9
	.ascii "line"
	.db 10
	.db 0x89
	.ascii "Subscript out of range"
	.db 0x8A
	.ascii "Redimensioned array"
	.db 0x8B
	.ascii "Division by zero"
	.db 0x8C
	.ascii "Illegal direct"
	.db 0x8D
	.ascii "Type mismatch"
	.db 0x8E
	.db 5
	.ascii "string space"
	.db 0x8F
	.db 13
	.ascii "too long"
	.db 0x90
	.db 13
	.ascii "formula too complex"
	.db 0x91
	.ascii "Can't CONTINUE"
	.db 0x92
	.db 9
	.ascii "user function"
	.db 0x93
	.ascii "Device "
	.db 12
	.db 1
	.db 0x94
	.ascii "Verify"
	.db 1
	.db 0x95
	.ascii "No RESUME"
	.db 0x96
	.ascii "RESUME without"
	.db 1
	.db 0x98
	.ascii "Missing operand"
	.db 0x99
	.ascii "Line buffer"
	.db 7
	.db 0xB2
	.ascii "FIELD"
	.db 7
	.db 0xB3
	.ascii "Internal"
	.db 1
	.db 0xB4
	.db 3
	.db 4
	.ascii "number"
	.db 0xB5
	.db 2
	.ascii "not found"
	.db 0xB6
	.db 2
	.db 11
	.ascii "open"
	.db 0xB7
	.ascii "Input past end"
	.db 0xB8
	.db 3
	.db 4
	.ascii "name"
	.db 0xB9
	.ascii "Direct statement in file"
	.db 0xBA
	.ascii "Sequential "
	.db 12
	.ascii " only"
	.db 0xBB
	.db 2
	.ascii "not OPEN"
	.db 0xBC
	.db 3
	.ascii "FAT"
	.db 0xBD
	.db 3
	.db 4
	.ascii "mode"
	.db 0xBE
	.db 3
	.ascii "drive name"
	.db 0xBF
	.db 3
	.ascii "sector"
	.db 10
	.db 0xC0
	.db 2
	.ascii "still open"
	.db 0xC1
	.db 2
	.db 11
	.ascii "exists"
	.db 0xC2
	.db 8
	.ascii "full"
	.db 0xC3
	.ascii "Too many files"
	.db 0xC4
	.db 8
	.ascii "write protected"
	.db 0xC5
	.db 8
	.db 12
	.db 1
	.db 0xC6
	.db 8
	.ascii "offline"
	.db 0xC7
	.ascii "Rename across disk"
	.db 0xFF
	.ascii "Unprintable"
	.db 1
	.db 0xE1
	.ascii " error"
	.db 0xE2
	.ascii "File "
	.db 0xE3
	.ascii "Bad "
	.db 0xE4
	.ascii "file "
	.db 0xE5
	.ascii "Out of "
	.db 0xE6
	.ascii "without "
	.db 0xE7
	.ascii " overflow"
	.db 0xE8
	.ascii "Disk "
	.db 0xE9
	.ascii "Undefined "
	.db 0xEA
	.ascii " number"
	.db 0xEB
	.ascii "already "
	.db 0xEC
	.ascii "I/O"
	.db 0xED
	.ascii "String "
	.db 0
; void errtext(u8 n)
_errtext_::
	cp #0x60
	jr c, etext
unprin:	ld a, #0x7F
etext:	or #0x80
	ld c, a
	ld hl, #msgs
2$:	ld a, (hl)
	inc hl
	or a
	jr z, unprin
	cp c
	jr nz, 2$
3$:	ld a, (hl)
	cp #1
	ret c
	ret m
	push hl
	cp #32
	jr nc, 4$
	or #0xE0
	call etext
	jr 5$
4$:	call _out
5$:	pop hl
	inc hl
	jr 3$
fkeys:	.ascii "color |auto |goto |list |run"
	.db 13
	.ascii "|color 15,4,4"
	.db 13
	.ascii "|cload"
	.db 0x22
	.ascii "|cont"
	.db 13
	.ascii "|list."
	.db 13, 30, 30
	.ascii "|"
	.db 12
	.ascii "run"
	.db 13, 0
_keytexts_::
	ld hl, #FNKSTR
	push hl
	ld b, #160
	xor a
1$:	ld (hl), a
	inc hl
	djnz 1$
	pop hl
	ld de, #fkeys
2$:	push hl
3$:	ld a, (de)
	inc de
	or a
	jr z, 4$
	cp #'|'
	jr z, 4$
	ld (hl), a
	inc hl
	jr 3$
4$:	pop hl
	ld bc, #16
	add hl, bc
	or a
	jr nz, 2$
	ret
_s_width_::
	EVB
	ld e, a
	dec a
	cp #80
	jp nc, _fc
	ld a, (SCRMOD)
	ld d, a
	dec a
	jr z, 1$
	call ver
	jr nz, 2$
1$:	ld a, e
	cp #41
	jp nc, _fc
2$:	ld a, d
	dec a
	ld hl, #0xF3AE		; on a graphic screen it is for the next SCREEN 0
	jr nz, 4$
	ld a, e
	cp #33
	jr c, 3$
	ld e, #32
3$:	inc hl
4$:	ld (hl), e
	ld a, d
	cp #2
	ret nc
	ld hl, #LINLEN		; the pictures of the letters and the registers of the screen stay as they are
	ld a, (hl)
	cp e
	ret z
	cp #41
	sbc a, a
	ld c, a
	ld a, e
	cp #41
	sbc a, a
	cp c
	jr z, 5$
	ld a, d
	BIO 0x5F
	call _clm
	jr 6$
5$:	ld (hl), e
	call _clm
	xor a
	BIO 0xC3
6$:	xor a
	ld (TTY), a
	ret
_s_key_::
	CH
	inc hl
	cp #0x95
	jr z, 1$
	cp #0xEB
	jr nz, 2$
	ld (_tp), hl
	BIO 0xCC
	ret
1$:	ld (_tp), hl
	BIO 0xCF
	ret
2$:	cp #LP
	jr nz, keyno
	call _par
	call _toint
	ld hl, (_a + 3)
	dec l
	ld a, h
	or a
	jp nz, _fc
	ld a, l
	cp #10
	jp nc, _fc
	call bit16
	push hl
	call onoff
	pop de
	or a
	jr nz, 3$
	ld hl, #KON
	call clr16
	ld hl, #KPEND
	jp clr16
3$:	ld hl, #KON
	call set16
	ld hl, #KSTR
	dec a
	jp z, clr16
	jp set16
keyno:	cp #0x93
	jr nz, 10$
	ld (_tp), hl
	ld hl, #FNKSTR
	ld bc, #160 * 256 + 0
7$:	push bc
	push hl
	ld a, (hl)
	or a
	jr z, 9$
	cp #' '
	jr nc, 8$
	ld a, #' '
8$:	call _out
9$:	pop hl
	push hl
	inc hl
	ld a, l
	and #15
	cp #15
	call z, _nl
	pop hl
	pop bc
	inc hl
	djnz 7$
	ret
10$:	EVB
	push af
	NEED COMMA
	call _evs
	pop af
	dec a
	cp #10
	jp nc, _fc
	add a, a
	add a, a
	add a, a
	add a, a
	ld l, a
	ld h, #0
	ld de, #FNKSTR
	add hl, de
	ex de, hl
	ld hl, (_a + 3)
	ld c, l
	ld hl, (_a + 4)
	ld b, #15
11$:	ld a, c
	or a
	jr z, 12$
	ld a, (hl)
	inc hl
	dec c
12$:	ld (de), a
	inc de
	djnz 11$
	xor a
	ld (de), a
	ld a, (0xF3DE)
	or a
	ret z
	BIO 0xCF
	ret
; ---- CALL name: the cartridges get the name in PROCNM. Only extensions that work with the BIOS alone can do something with it ----
; one of two keys, from A on; 0 = any key -> A; carry = CTRL+STOP
choice:	ld c, a
1$:	push bc
	BIO 0x9F
	pop bc
	ld b, a
	ld a, (0xFC9B)
	cp #3
	scf
	ret z
	ld a, c
	or a
	ret z
	ld a, b
	cp #'a'
	jr c, 2$
	sub #32
	ld b, a
2$:	sub c
	cp #2
	jr nc, 1$
	push af
	ld a, b
	call _out
	pop af
	or a
	ret
ask1:	.asciz "Drive name? (A,B) "
ask2:	.db 13, 10
	.ascii "1 - One side, 360 KB"
	.db 13, 10
	.ascii "2 - Two sides, 720 KB"
	.db 13, 10
	.asciz "? "
ask3:	.db 13, 10
	.ascii "All files will be lost."
	.db 13, 10
	.asciz "Strike a key when ready "
done:	.db 13, 10
	.ascii "Format complete"
	.db 13, 10, 0
head:	.db 0xEB, 0xFE, 0x90
	.ascii "ALTCOM  "
	.db 0, 2, 2, 1, 0, 2, 112, 0
headend:
; CALL FORMAT: an empty file system. The disk is not magnetized anew: it is an image, or was formatted before
s_format:
	ld hl, (OPEND)
	ld a, h
	or l
	ld a, #64
	jp nz, _error
	ld hl, #ask1
	call _outs
	ld a, #'A'
	call choice
	ret c
	push af
	ld hl, #ask2
	call _outs
	ld a, #'1'
	call choice
	pop de
	ret c
	ld e, a			; D = the drive, E = 1: two sides
	push de
	ld hl, #ask3
	call _outs
	xor a
	call choice
	pop hl
	ret c
	push hl
	ld de, #719
	dec l
	jr nz, 1$
	ld de, #1439
1$:	ld a, h
	call _rawsec_		; is the disk large enough?
	pop bc
	ld a, c
	add a, #6
	add a, a
	dec a			; the last sector of the directory
2$:	push af
	push bc
	ld hl, (SECBUF)
	push hl
	ld d, h
	ld e, l
	inc de
	ld (hl), #0
	ld bc, #511
	ldir
	pop hl
	pop bc
	push bc
	push af
	dec a
	jr z, 3$		; 1: the first FAT
	sub #2
	cp c			; 3 + C: the second one
	jr nz, 4$
3$:	push hl
	ld a, #0xF8
	add a, c
	ld (hl), a
	inc hl
	ld (hl), #0xFF
	inc hl
	ld (hl), #0xFF
	pop hl
4$:	pop af
	or a
	jr nz, 5$
	push bc
	ex de, hl
	ld hl, #head
	ld bc, #headend - head
	ldir
	pop bc
	ld hl, #720
	dec c
	inc c
	jr z, 41$
	add hl, hl
41$:	ex de, hl		; DE = the sectors
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld a, #0xF8
	add a, c
	ld (hl), a
	inc hl
	ld a, #2
	add a, c
	ld (hl), a
	inc hl
	inc hl
	ld (hl), #9
	inc hl
	inc hl
	dec a
	ld (hl), a
	inc hl
	inc hl
	inc hl
	inc hl
	ld (hl), #0xC9
5$:	pop bc
	pop af
	push af
	push bc
	ld e, a
	ld d, #0
	ld a, b
	or #128
	call _rawsec_
	pop bc
	pop af
	dec a
	cp #0xFF
	jr nz, 2$
	ld hl, #done
	jp _outs
; Z = PROCNM is the word behind the call
isname:	pop hl
	ld de, #PROCNM
	ld b, #0
1$:	ld a, (de)
	xor (hl)
	or b
	ld b, a
	ld a, (hl)
	inc hl
	inc de
	or a
	jr nz, 1$
	or b
	jp (hl)
rds:	push hl			; a byte of the slot C at HL
	push de
	push bc
	ld a, c
	BIO 0x0C
	pop bc
	pop de
	pop hl
	inc hl
	ret
_s_call_::
	CH
	ld de, #PROCNM
	ld b, #15
1$:	ld a, (hl)
	or a
	jr z, 3$
	jp m, _syn
	cp #LP
	jr z, 3$
	cp #':'
	jr z, 3$
	cp #' '
	jr z, 3$
	inc hl
	cp #'a'
	jr c, 2$
	cp #'z' + 1
	jr nc, 2$
	sub #32
2$:	dec b
	jp m, 21$
	ld (de), a
	inc de
	jr 1$
21$:	inc b
	jr 1$
3$:	ld (_tp), hl
	xor a
	ld (de), a
	ld a, (PROCNM)
	or a
	jr z, 9$
	ld a, (DISK)
	or a
	jr z, 5$
	call isname
	.asciz "FORMAT"
	jr nz, 4$
	call eos
	jr nz, 9$
	jp s_format
4$:	call isname
	.asciz "SYSTEM"
	jr nz, 5$
	call eos
	jr nz, 9$
	ld a, (0xF346)		; without DOS it is an error; the disk ROM would jump to the original BASIC for it
	or a
	jp z, _fc
5$:	call ver
	cp #3
	jr c, 6$
	call _turbo
	or a
	ret nz
6$:	call isname		; these two do not come back: C-BIOS goes on with its own BASIC then, others with the original one
	.asciz "MUSIC"
	jr z, 9$
	call isname
	.asciz "KANJI"
	jr nz, 10$
9$:	jp _syn
10$:	ld c, #0		; the slot
11$:	ld a, c
	and #3
	add a, #0xC1
	ld l, a
	ld h, #0xFC
	ld a, (hl)
	and #0x80
	jr z, 12$
	or c
	ld c, a
12$:	ld hl, #0x4000
	call rds
	cp #0x41
	jr nz, 13$
	call rds
	cp #0x42
	jr nz, 13$
	inc hl
	inc hl
	call rds
	ld e, a
	call rds
	ld d, a
	or e
	jr z, 13$
	push bc
	ld a, c
	call _callext
	pop bc
	or a
	ret nz
13$:	bit 7, c		; the next subslot, the next slot
	jr z, 14$
	ld a, c
	add a, #4
	ld c, a
	and #0x0C
	jr nz, 11$
14$:	ld a, c
	and #3
	inc a
	ld c, a
	cp #4
	jr nz, 11$
	jr 9$
