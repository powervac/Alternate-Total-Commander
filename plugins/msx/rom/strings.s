; MID$ in front of =, LOCATE, INSTR, INPUT$, VARPTR
	.module strings
	.include "m.inc"
	.globl var1, _a, _vt, _error, _fc, tmis, _ex, _evs, _toint, _seti, loada, storea
	.globl _push, spop, _newstr, _finsel, _fgetc_, _fend
CSRY	= 0xF3DC
LINLEN	= 0xF3B0
TTY	= 0xF661
LBUF	= 0xF55E
ARYTAB	= 0xF6C4
	.globl _var, _vt, _zero, loada, _toflt
HIMEM	= 0xFC4A
MAXF	= 0xFFA6
	.area _DATA2
vp:	.ds 2			; MID$: the variable, where the arrays began, the first letter, how many
ary:	.ds 2
from:	.ds 1
many:	.ds 1
	.area _CODE8
; the first sector of a disk (IX): carry = its numbers are of no use, else H = the sectors of the directory
_bpb_::
	ld a, 12 (ix)		; 512 bytes
	xor #2
	or 11 (ix)
	jr nz, 1$
	or 13 (ix)		; sectors of a cluster: 1, 2, 4 ...
	jr z, 1$
	dec a
	and 13 (ix)
	jr nz, 1$
	or 14 (ix)
	jr z, 1$
	ld a, 16 (ix)		; one FAT or two
	dec a
	cp #2
	jr nc, 1$
	ld a, 22 (ix)
	dec a
	cp #12
	jr nc, 1$
	ld l, 17 (ix)
	ld h, 18 (ix)
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld a, h
	or a
	jr z, 1$
	ld a, 20 (ix)
	or a
	ret nz
	ld a, 19 (ix)
	cp #64
	ret
1$:	scf
	ret
	.area _CODE7
; a new variable moved the arrays: the element of an array, too
moved:	ld hl, (vp)
	ld de, (ary)
	or a
	sbc hl, de
	ret c
	ld de, (ARYTAB)
	add hl, de
	ld (vp), hl
	ret
	.area _CODE8
markary: ld hl, (ARYTAB)
	ld (ary), hl
	ret
	.area _CODE1
_s_midlet_::
	NEED LP
	call var1
	ld (vp), de
	ld a, (_vt)
	cp #3
	jp nz, tmis
	call markary
	NEED COMMA
	EVI
	push de
	HAVE COMMA
	ld a, #255
	jr z, 1$
	EVB
1$:	pop de
	ld (many), a
	push de
	NEED RP
	NEED EQ
	call moved
	pop de
	ld a, d			; 1 to 255, and not behind the string
	or a
	jp nz, _fc
	or e
	jp z, _fc
	dec a
	ld (from), a
	ld hl, (vp)
	ld a, (hl)
	cp e
	jr nc, 2$
	ld a, (many)
	or a
	jp nz, _fc
2$:	ld a, #3		; first a copy of its own: MID$(A$,2)=A$ takes what it has just written
	call loada
	call _push
	ld a, (_a + 3)
	push af
	call _newstr
	push hl
	call spop
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	pop de
	pop bc
	ld c, b
	ld b, #0
	ld a, c
	or a
	jr z, 3$
	ldir
3$:	ld hl, (vp)
	ld a, #3
	call storea
	call markary
	call _evs
	call moved
	ld hl, (vp)
	ld c, (hl)
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ld a, (from)
	ld e, a
	ld d, #0
	add hl, de
	ex de, hl		; DE = the place, A = as many as fit
	ld b, a
	ld a, c
	sub b
	ret c
	ld hl, #many
	cp (hl)
	jr c, 4$
	ld a, (hl)
4$:	ld hl, #_a + 3
	cp (hl)
	jr c, 5$
	ld a, (hl)
5$:	or a
	ret z
	ld c, a
	ld b, #0
	ld hl, (_a + 4)
	ldir
	ret
	.area _CODE5
_s_locate_::
	CH
	cp #COMMA
	jr z, 1$
	EVB
	inc a
	ld (many), a
	jr 2$
1$:	ld a, (CSRY + 1)
	ld (many), a
2$:	ld a, (CSRY)
	ld (from), a
	HAVE COMMA
	jr z, 4$
	CH
	cp #COMMA
	jr z, 3$
	EVB
	inc a
	ld (from), a
3$:	HAVE COMMA
	jr z, 4$
	EVB
4$:	ld hl, (from)
	ld a, (LINLEN)
	cp h
	jr nc, 5$
	ld h, a
5$:	ld a, #24
	cp l
	jr nc, 6$
	ld l, a
6$:	push hl
	BIO 0xC6
	pop af
	dec a
	ld (TTY), a
	ret
	.area _CODE
; INSTR([from,] a$, b$)
_instr_::
	NEED LP
	call _ex
	ld a, (_a)
	cp #3
	ld a, #1
	jr z, 1$
	call _toint
	ld hl, (_a + 3)
	ld a, h
	or a
	jp nz, _fc
	or l
	jp z, _fc
	push af
	NEED COMMA
	call _evs
	pop af
1$:	push af
	call _push
	NEED COMMA
	call _evs
	NEED RP
	call spop
	ld b, (hl)		; B = its length, HL = the place, C = the number of it
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	pop af
	ld c, a
	dec a
	ld e, a
	ld d, #0
	add hl, de
	ld a, b
	sub e
	jr c, 6$
	jr z, 6$
	ld b, a			; so many letters are left
2$:	ld a, (_a + 3)
	or a
	jr z, 5$
	ld d, a
	ld a, b
	cp d
	jr c, 6$
	push hl
	push bc
	ld b, d
	ld de, (_a + 4)
3$:	ld a, (de)
	cp (hl)
	jr nz, 4$
	inc de
	inc hl
	djnz 3$
4$:	pop bc
	pop hl
	jr z, 5$
	inc hl
	inc c
	djnz 2$
6$:	ld c, #0
5$:	ld l, c
	ld h, #0
	jp _seti
; INPUT$(n [, #file])
_inputs_::
	NEED 0x24
	NEED LP
	EVB
	ld e, a
	push de
	HAVE COMMA
	jr z, 1$
	HAVE 0x23
	EVB
	pop de
	ld d, #1
	push de
	or #128
	call _finsel
1$:	NEED RP
	pop de
	ld a, e
	or a
	jp z, _fc
	ld hl, #LBUF
	ld b, e
2$:	push hl
	push bc
	push de
	dec d
	jr nz, 3$
	ld a, (_fend)
	or a
	ld a, #55
	jp nz, _error
	call _fgetc_
	jr 4$
3$:	BIO 0x9F
4$:	pop de
	pop bc
	pop hl
	ld (hl), a
	inc hl
	ld a, d
	or a
	jr nz, 5$
	ld a, (0xFC9B)
	cp #3
	jr z, 6$
5$:	djnz 2$
6$:	ld a, e
	push af
	call _newstr
	pop bc
	ld c, b
	ld b, #0
	ex de, hl
	ld hl, #LBUF
	ldir
	ret
; VARPTR(name), VARPTR(#n): the record of file n begins 9 bytes behind it, as on the original
_varptr_::
	NEED LP
	HAVE 0x23
	jr z, 1$
	EVB
	ld b, a
	ld a, (MAXF)
	cp b
	ld a, #52
	jp c, _error
	ld hl, (HIMEM)
	ld de, #-9
	add hl, de
	ld a, h
	sub b
	ld h, a
	jr 3$
1$:	call _var		; (A = 0)
	ld hl, #_zero
	or a
	sbc hl, de
	jp z, _fc
	push de
	ld a, (_vt)
	and #12
	jr z, 2$
	ex de, hl
	push hl
	ld a, (_vt)
	call loada
	call _toflt
	pop de
	ld hl, #DAC
	ld a, (_vt)
	ld c, a
	ld b, #0
	ldir
2$:	pop hl
3$:	push hl
	NEED RP
	pop hl
	jp _seti

