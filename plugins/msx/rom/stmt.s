; The statements, the start and the errors
	.module stmt
	.include "m.inc"
	.globl _more
	.globl cphd, var1, _tp, _ln, _st, _cs, _a, _vt, _nt, _nm, _ra, _basesp, _zero, _errtp, _errln, _errt, _inerr, _ev_on, _ev_str, _sst_n, _chan, _brk, _errn, _strsize
	.globl _error, _throw_, _syn, _fc, tmis, _restart, _run, go, token, _skiptok, _toelse, _s_let, _var, _ex, _prim, _evs, _evu, _toint, _toflt, _seti, _setu, _val
	.globl _itod, _dsng, _dacget, _argset, _dadd, _dcmp, loada, storea, findnew, newary, _findary, _indexes, _parsename, _optdigit, _room, _push, sstat, chkstr
	.globl setstr, strnb, mkstr, _numstr, _fmtnum, _text, _nl, _out, _outs, _place, vwrite, rows, ver, eos, word, _vreg, _slot0, _hook, _bdosset, _boot
	.globl _editline, _ended, _savelinks, _textload, _crunch, _direct, _finsel, _fgetc_, _fend, _fpeek, _fchan, _pcol, _loadr, _loadprog, _closeall, _finit
	.globl _pbk, _prom, _pram, _pown, _cf1, _cf2, _try1, _try2, pairs, _spj, _spw, _errtext, _keytexts, _plinit, _prompt, _arrname, bit16, clr16, onoff, endq
	.globl _s_list, _s_delete, _s_auto, _s_renum, _s_files, _s_csave, _s_save, _s_merge, _get2, _s_get, _s_lset, _copy2, _s_copy, _s_call
	.globl _cls2, _dski, _s_put, _s_kanji, _s_putrec, _s_line, _s_pset
	.globl farst, _s_sprite, _s_maxfiles, _s_midlet
CSRY	= 0xF3DC
CSRX	= 0xF3DD
LINLEN	= 0xF3B0
CLMLST	= 0xF3B2
LPTPOS	= 0xF415
ERRFLG	= 0xF414
ERRLIN	= 0xF6B3
TTY	= 0xF661
LBUF	= 0xF55E
NB	= 0xF7C5
PROG	= 0xF676		; TXTTAB
STRTOP	= 0xF672
STRP	= 0xF69B
STRBOT	= 0xF674
VARTAB	= 0xF6C2
ARYTAB	= 0xF6C4
DP	= 0xF6C8		; DATPTR, DATLIN
DATLIN	= 0xF6A3
DEFT	= 0xF6CA
USRTAB	= 0xF39A
HIMEM	= 0xFC4A
JIFFY	= 0xFC9E
INTFLG	= 0xFC9B
DBEND	= 0xFAF5		; the end of the queues of PLAY
TRIG	= 0xFF4D		; hooks that only the original BASIC calls
IVL	= 0xFF4E
INEXT	= 0xFF50
KON	= 0xFF56
KPEND	= 0xFF58
KSTR	= 0xFF5B
LINKED	= 0xFF5D
CONTP	= 0xFF5E
CONTL	= 0xFF60
CLIMIT	= 0xFF7F
SECBUF	= 0xFFA3
DISK	= 0xFFA5
MAXF	= 0xFFA6
EVK	= 0xFEE9
CSTACK	= 520
FSZ	= 24			; the size of a FOR on the stack
	.area _DATA2
evl:	.ds 16			; the lines of STRIG, INTERVAL, SPRITE, STOP
_jump::	.ds 1			; 1 = tp is at the start of a statement
fvar:	.ds 2			; FOR
ftype:	.ds 1
fwhole:	.ds 1
flim:	.ds 10			; the limit, the step: a fraction and a whole number
fstep:	.ds 10
ito:	.ds 2			; item: the variable, what else ends it, its type
icol:	.ds 1
itype:	.ds 1
ibad:	.ds 1
fiw:	.ds 1			; INPUT: 1 = LINE INPUT, the file, the type, how many letters, the last one, quotes
fif:	.ds 1
fit:	.ds 1
fin:	.ds 1
fic:	.ds 1
fiq:	.ds 1
np	= fvar			; NEXT
nmore	= ftype
istart	= fvar
uo	= fvar			; PRINT USING: the place in the format, was there a number, are there more, is the line open, the size of a field
uany	= ftype
umore	= fwhole
uopen	= flim
ulen	= flim + 1
pend	= flim + 2
onp	= fvar
dimx	= flim
	.area _CODE7

; ---- lines ----
; u8 *line(u16 n), 0 = there is none
_line::	ld b, h
	ld c, l
	ld hl, (PROG)
1$:	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, d
	or e
	ret z
	inc hl
	ld a, (hl)
	cp c
	jr nz, 2$
	inc hl
	ld a, (hl)
	dec hl
	cp b
	jr z, 3$
2$:	ex de, hl
	jr 1$
3$:	dec hl
	dec hl
	ex de, hl
	ret
; u8 *bare(u8 *t): a typed line with nothing but graphic signs is an empty one
_bare::	push hl
1$:	ld a, (hl)
	cp #1
	jr nz, 2$
	inc hl
	jr 3$
2$:	cp #128
	jr c, 4$
3$:	inc hl
	jr 1$
4$:	or a
	ex de, hl
	pop hl
	ret z
	ex de, hl
	ret
; Z = there is a line number
isline:	CH
	cp #0x0E
	ret z
	cp #0x0D
	ret
; DE = the line with the number at tp, Z = there is none. The next time without a search; as in the original the address is that of the zero before the line
target:	call isline
	jp nz, _syn
	inc hl
	push hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (_tp), hl
	pop hl
	cp #0x0D
	jr z, 1$
	push hl
	ex de, hl
	call _line
	pop hl
	ld a, d
	or e
	ret z
	dec hl
	ld (hl), #0x0D
	inc hl
	dec de
	ld (hl), e
	inc hl
	ld (hl), d
	ld a, #1
	ld (LINKED), a
1$:	inc de
	or a
	ret
; the same, it must be there
mustline: call target
	ret nz
	ld a, #8
	jp _error
s_goto:	call mustline
	jp go
; to the end of the statement
skipst:	ld hl, (_tp)
1$:	ld a, (hl)
	or a
	jr z, 2$
	cp #':'
	jr z, 2$
	call token
	jr 1$
2$:	ld (_tp), hl
	ret
skipline: ld hl, (_tp)
1$:	ld a, (hl)
	or a
	jr z, 2$
	call token
	jr 1$
2$:	ld (_tp), hl
	ret
; ---- the stack of FOR and GOSUB ----
rnd0:	.db 0x40, 0x64, 0x96, 0x51, 0x37, 0x23, 0x58
_clearvars::
	ld hl, (VARTAB)
	ld (ARYTAB), hl
	ld (STREND), hl
	ld hl, (STRTOP)
	ld (STRP), hl
	ld hl, (STRBOT)
	ld (_cs), hl
	ld hl, (PROG)
	dec hl
	ld (DP), hl
	ld hl, #0
	ld (CONTP), hl
	ld (_errtp), hl
	ld (_ev_on), hl		; and ev_str
	ld (IVL), hl
	ld (KON), hl
	ld (KPEND), hl
	ld (KSTR), hl
	xor a
	ld (_inerr), a
	ld (_sst_n), a
	ld hl, #EVK
	ld b, #20
	call fill
	ld hl, #DEFT
	ld bc, #26 * 256 + 8
	ld a, c
	call fill
	ld hl, #rnd0
	ld de, #0xF858
	ld bc, #7
	ldir
	ret
fill:	ld (hl), a
	inc hl
	djnz fill
	ret
; from HIMEM down: the records of the files, our stack, the strings, FOR and GOSUB. The original has the buffers of its files where our stack is: programs
; without CLEAR put machine code there (DC80h), and it lies in the deep part of the stack, which is hardly ever used
_layout::
	ld hl, (VARTAB)
	ld de, (_strsize)
	add hl, de
	ld de, #CSTACK + 60
	add hl, de
	ex de, hl		; DE = so much is needed
	ld hl, (HIMEM)
	ld a, (DISK)
	or a
	jr z, 1$
	ld a, (MAXF)
	ld b, a
	ld a, h
	sub b
	ld h, a
	jr 2$
1$:	dec h
	ld (SECBUF), hl
	call cphd
	jr nc, 2$
	ld hl, #0		; CLEAR left little memory: no files with data on the tape
	ld (SECBUF), hl
	ld hl, (HIMEM)
2$:	call cphd
	jr c, mem
	ld (_basesp), hl
	ld de, #-CSTACK
	add hl, de
	ld (STRTOP), hl
	ld de, (_strsize)
	or a
	sbc hl, de
	ld (STRBOT), hl
	jp _clearvars
mem:	ld a, #7
	jp _error
; GOSUB to the line DE; A: 0 or the event that did it
s_gosub: call mustline
	xor a
gosub:	push af
	push de
	ld hl, #6
	call _room
	ld hl, (_cs)
	ld de, #-6
	add hl, de
	ld (_cs), hl
	ld (hl), #'G'
	inc hl
	pop de
	pop af
	ld (hl), a
	inc hl
	ld bc, (_tp)
	ld (hl), c
	inc hl
	ld (hl), b
	inc hl
	ld bc, (_ln)
	ld (hl), c
	inc hl
	ld (hl), b
	jp go
; Z = HL is a FOR, carry clear = the stack is empty
isfor:	ld de, (STRBOT)
	call cphd
	jr nc, 1$
	ld a, (hl)
	cp #'F'
	scf
	ret
1$:	or #1
	ret
s_return: call isline
	ld de, #0
	call z, target
	push de
1$:	ld hl, (_cs)
	call isfor
	ld a, #3
	jp nc, _error
	jr nz, 2$
	ld de, #FSZ
	add hl, de
	ld (_cs), hl
	jr 1$
2$:	inc hl
	ld a, (hl)
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (_tp), de
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (_ln), de
	ld (_cs), hl
	or a
	jr z, 4$
	ld hl, #_jump		; back to the start of the statement that was next
	ld (hl), #1
	dec a
	cp #8
	jr nc, 3$
	call bit16
	ld a, l
	cpl
	ld hl, #_ev_str
	and (hl)
	ld (hl), a
	jr 4$
3$:	sub #8
	call bit16
	ex de, hl
	ld hl, #KSTR
	call clr16
4$:	pop de
	ld a, d
	or e
	ret z
	jp go
; "F", the variable, its type (5, 6 = counts in whole numbers), limit, step, text, line
s_for:	call var1
	ld a, (_vt)
	cp #3
	jp z, tmis
	ld (fvar), de
	ld (ftype), a
	ld hl, (ARYTAB)
	scf
	sbc hl, de
	jp c, _syn
	NEED EQ
	call _ex
	ld hl, (fvar)
	ld a, (ftype)
	call storea
	ld a, (_a)
	cp #2
	ld a, #0
	jr nz, 1$
	ld a, (ftype)
	sub #2			; 0 = no
1$:	ld (fwhole), a
	NEED 0xD9
	call _ex
	ld hl, #flim
	call 8$
	HAVE 0xDC
	jr z, 2$
	call _ex
	jr 3$
2$:	ld hl, #1
	call _seti
3$:	ld hl, #fstep
	call 8$
	ld a, (fstep)
	or a
	jr nz, 4$
	ld hl, #0x997F		; STEP 0 never ends
	ld (flim), hl
	ld hl, #32767
	ld (flim + 8), hl
4$:	ld hl, (_cs)		; the same FOR again, not one with the same variable at another place
5$:	call isfor
	jr nz, 6$
	push hl
	ld de, #20
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	inc hl
	inc hl
	ex de, hl
	ld bc, (_tp)
	or a
	sbc hl, bc
	ex de, hl
	pop de
	jr nz, 5$
	ld (_cs), hl
6$:	ld hl, #FSZ
	call _room
	ld hl, (_cs)
	ld de, #-FSZ
	add hl, de
	ld (_cs), hl
	ld (hl), #'F'
	inc hl
	ld de, (fvar)
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld a, (ftype)
	ld b, a
	ld a, (fwhole)
	or a
	ld a, b
	jr z, 7$
	cp #4
	ld a, #5
	jr nz, 7$
	inc a
7$:	ld (hl), a
	inc hl
	ex de, hl
	ld hl, #flim
	and #3			; 4 and 8: fractions
	jr z, 71$
	ld hl, #flim + 8
71$:	ld bc, #8
	ldir
	inc hl
	inc hl
	ld bc, #8
	ldir
	ex de, hl
	ld de, (_tp)
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld de, (_ln)
	ld (hl), e
	inc hl
	ld (hl), d
	ret
; the value goes to HL in both forms
8$:	push hl
	ld a, (ftype)
	cp #2
	call z, _toint
	ld a, (_a)
	cp #2
	jr z, 9$
	xor a
	ld (fwhole), a
9$:	pop hl
	push hl
	ld de, #8
	add hl, de
	ld de, (_a + 3)
	ld (hl), e
	inc hl
	ld (hl), d
	call _toflt
	ld a, (ftype)
	cp #4
	call z, _dsng
	pop hl
	jp _dacget
; NEXT that is not a count in whole numbers (fast.s)
_next2::
	ld hl, #0
	ld (np), hl
	xor a
	ld (nmore), a
	call endq
	jr z, 1$
	sub #'A'
	cp #26
	jp nc, _syn
	xor a
	call _var
	ld (np), de
	ld a, #1
	ld (nmore), a
1$:	ld hl, (_cs)
2$:	call isfor
	ld a, #1
	jp nz, _error
	push hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, (np)
	ld a, h
	or l
	jr z, 3$
	sbc hl, de
3$:	pop hl
	jr z, 4$
	ld de, #FSZ
	add hl, de
	ld (_cs), hl
	jr 2$
4$:	ld (np), de
	push ix
	push hl
	pop ix
	ex de, hl
	ld a, 3 (ix)
	cp #2
	jr z, 6$
	cp #5
	jr z, 5$
	cp #6
	jr nz, 9$
5$:	ld a, (hl)
	or a
	jr nz, 8$
	inc hl
	ld a, (hl)
	inc a
	jr nz, 8$
	inc hl
6$:	ld e, (hl)
	inc hl
	ld d, (hl)
	dec hl
	push hl
	ld l, 12 (ix)
	ld h, 13 (ix)
	ld a, h
	or a
	adc hl, de
	ex de, hl
	pop hl
	jp pe, 7$
	ld (hl), e
	inc hl
	ld (hl), d
	ld l, 4 (ix)
	ld h, 5 (ix)
	rlca
	jr nc, 61$
	ex de, hl
61$:	or a
	sbc hl, de
	ld a, h
	jp po, 62$
	cpl
62$:	rlca
	jp c, 20$
	jp 21$
7$:	ld a, 3 (ix)
	cp #2
	jr nz, 8$
	ld hl, (STRBOT)		; the original loses every FOR and GOSUB then
	ld (_cs), hl
	ld a, #6
	jp _error
; the variable got a fraction or is out of the range of an int
8$:	ld l, 4 (ix)
	ld h, 5 (ix)
	call _itod
	ld a, #4
	call place
	call _dacget
	ld l, 12 (ix)
	ld h, 13 (ix)
	call _itod
	ld a, #12
	call place
	call _dacget
	ld a, 3 (ix)
	cp #5
	ld a, #8
	jr z, 81$
	ld a, #4
81$:	ld 3 (ix), a
9$:	ld hl, (np)
	ld a, 3 (ix)
	call loada
	call _toflt
	ld a, #12
	call place
	call _argset
	ld hl, (STRBOT)
	ld (_cs), hl
	call _dadd
	ld (_cs), ix
	ld a, 3 (ix)
	cp #4
	jr nz, 10$
	ld hl, #0		; cut off, not rounded
	ld (DAC + 4), hl
	ld (DAC + 6), hl
10$:	ld hl, (np)
	call storea
	ld a, #4
	call place
	call _argset
	call _dcmp
	bit 7, 12 (ix)
	jr z, 11$
	neg
11$:	dec a			; 1 = it is behind the limit
	jr z, 20$
21$:	ld l, 20 (ix)
	ld h, 21 (ix)
	ld (_tp), hl
	ld l, 22 (ix)
	ld h, 23 (ix)
	ld (_ln), hl
	pop ix
	ret
20$:	pop ix
	ld hl, (_cs)
	ld de, #FSZ
	add hl, de
	ld (_cs), hl
	ld a, (nmore)
	or a
	ret z
	HAVE COMMA
	jp nz, _next2
	ret
; HL = IX + A
place:	push ix
	pop hl
	add a, l
	ld l, a
	ret nc
	inc h
	ret

; ---- IF, READ, INPUT ----
; IF behind its expression; the usual case is done in fast.s: a true whole number, then THEN
_if2::	ld a, (_jump)		; fast.s has seen THEN and a line number
	or a
	jp nz, s_goto
	ld a, (_a)
	cp #3
	jp z, tmis
	cp #2
	ld a, (DAC)
	jr nz, 1$
	ld hl, (_a + 3)
	ld a, h
	or l
1$:	push af
	HAVE COMMA
	HAVE 0xDA
	jr nz, 2$
	CH
	cp #0x89
	jp nz, _syn
2$:	pop af
	or a
	jr nz, 3$
	call _toelse
	or a
	ret z
3$:	ld a, #2
	ld (_jump), a
	call isline
	ret nz
	jp s_goto
; Z = the item ends with A
iend:	or a
	ret z
	cp #COMMA
	ret z
	push hl
	ld hl, #icol
	cp (hl)
	pop hl
	ret
; a string or a number of a DATA line or an answer to INPUT at HL for the variable DE of the type B, up to a comma, C or the end -> HL behind it,
; NZ = it is not what it should be; something is left in the variable all the same
item:	ld (ito), de
	ld (icol), bc
	xor a
	ld (ibad), a
	dec hl
1$:	inc hl
	ld a, (hl)
	cp #' '
	jr z, 1$
	ld d, h
	ld e, l
	cp #0x22
	jr z, 4$
2$:	ld a, (hl)
	call iend
	jr z, 3$
	inc hl
	jr 2$
3$:	push hl
	ld a, (itype)
	cp #3
	jr z, 8$
	ex de, hl
	push de
	call _val
	pop hl
	dec de
31$:	inc de
	ld a, (de)
	cp #' '
	jr z, 31$
	or a
	sbc hl, de
	jr z, 9$
	jr 72$
4$:	inc hl
	ld d, h
	ld e, l
5$:	ld a, (hl)
	or a
	jr z, 7$
	cp #0x22
	jr z, 6$
	inc hl
	jr 5$
6$:	push hl
61$:	inc hl
	ld a, (hl)
	cp #' '
	jr z, 61$
	call iend
	jr z, 62$
	ld a, #1
	ld (ibad), a
62$:	ex (sp), hl
	jr 71$
7$:	push hl
71$:	ld a, (itype)
	cp #3
	jr z, 8$
	ld hl, #0
	call _seti
72$:	ld a, #1
	ld (ibad), a
	jr 9$
8$:	or a			; HL = the end, DE = the start
	sbc hl, de
	ld b, l
	ex de, hl
	ld a, (icol)
	cp #':'
	ld a, b
	jr nz, 81$
	call setstr
	jr 9$
81$:	call mkstr
9$:	ld hl, (ito)
	ld a, (itype)
	call storea
	pop hl
	ld a, (ibad)
	or a
	ret
s_read:	call var1
	push de
	ld a, (_vt)
	push af
	ld hl, (DP)
	ld a, (hl)
	cp #COMMA
	jr z, 4$
	jr 2$
1$:	inc hl			; only at the start of a statement: not behind THEN and ELSE
2$:	ld a, (hl)
	cp #' '
	jr z, 1$
	cp #0x84
	jr z, 4$
3$:	ld a, (hl)
	cp #':'
	jr z, 1$
	or a
	jr z, 31$
	call token
	jr 3$
31$:	inc hl
	ld a, (hl)
	inc hl
	or (hl)
	ld a, #4
	jp z, _error
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld (DATLIN), de		; the line for an error
	jr 1$
4$:	inc hl
	pop bc
	pop de
	ld c, #':'
	call item
	ld a, #0x82
	jp nz, _error
	ld (DP), hl
	HAVE COMMA
	jr nz, s_read
	ret
; a line from the keyboard -> HL = BUF; NZ = it was broken off
getline: ld a, #1
	call _editline
	or a
	jr nz, 1$
	ld (LBUF), a
	ld hl, #_brk
	set 0, (hl)
1$:	ld hl, #LBUF
	ld a, (_brk)
	and #127
	ret
; INPUT #n and LINE INPUT #n
fileinput:
	EVB
	ld (fif), a
	NEED COMMA
1$:	call var1
	push de
	ld a, (_vt)
	ld (fit), a
	ld a, (fif)
	call _finsel
	ld a, (fiw)
	or a
	jr z, 2$
	ld a, (fit)
	cp #3
	jp nz, tmis
2$:	ld a, (_fend)
	or a
	ld a, #55
	jp nz, _error
	xor a
	ld (fin), a
	ld (fiq), a
	ld a, (fiw)
	or a
	jr nz, 5$
3$:	call _fgetc_
	ld (fic), a
	ld c, a
	ld a, (_fend)
	or a
	ld a, c
	jr nz, 31$
	cp #' '
	jr z, 3$
	cp #13
	jr z, 3$
	cp #10
	jr z, 3$
31$:	cp #COMMA
	jp z, 11$
	cp #0x22
	jr nz, 4$
	ld a, (fit)
	cp #3
	jr nz, 32$
	ld a, #1
	ld (fiq), a
	jr 5$
32$:	ld a, c
4$:	cp #' ' + 1
	jr nc, 7$
5$:	ld a, (_fend)
	or a
	jr nz, 8$
	ld a, (fin)
	cp #250
	jr nc, 8$
	call _fgetc_
	ld (fic), a
	ld c, a
	ld a, (fiq)
	or a
	ld a, c
	jr z, 6$
	cp #0x22
	jr nz, 61$
	ld a, #2
	ld (fiq), a
	jr 8$
6$:	cp #13
	jr nz, 62$
	ld a, (_fend)
	or a
	jr nz, 8$
	ld a, (_fpeek)
	cp #10
	call z, _fgetc_
	jr 8$
62$:	ld a, (fiw)
	or a
	ld a, c
	jr nz, 7$
	cp #COMMA
	jr z, 8$
	cp #' '
	jr nz, 61$
	ld a, (fit)
	cp #3
	jr nz, 8$
	ld a, c
61$:	cp #10
	jr nz, 7$
	ld a, (fiw)
	or a
	jr z, 5$
	ld a, c
7$:	ld hl, #fin
	ld e, (hl)
	inc (hl)
	ld d, #0
	ld hl, #LBUF
	add hl, de
	ld (hl), a
	jr 5$
8$:	ld a, (fiq)
	cp #2
	jr z, 9$
	ld a, (fic)
	cp #' '
	jr nz, 11$
	ld a, (fit)
	cp #3
	jr z, 11$
9$:	ld a, (_fend)
	or a
	jr nz, 11$
	ld a, (_fpeek)
	cp #' '
	jr z, 10$
	cp #COMMA
	jr z, 10$
	cp #13
	jr z, 10$
	cp #10
	jr nz, 11$
10$:	call _fgetc_
	cp #COMMA
	jr z, 11$
	cp #10
	jr z, 11$
	cp #13
	jr nz, 9$
	ld a, (_fpeek)
	cp #10
	jr z, 9$
11$:	ld hl, #LBUF
	ld a, (fit)
	cp #3
	ld a, (fin)
	jr nz, 12$
	call mkstr
	jr 13$
12$:	ld e, a
	ld d, #0
	ex de, hl
	add hl, de
	ex de, hl
	call _val
13$:	pop hl
	ld a, (fit)
	call storea
	ld a, (fiw)
	or a
	ret nz
	HAVE COMMA
	jp nz, 1$
	ret
quest2:	.db '?'
quest:	.asciz "? "
redo:	.ascii "?Redo from start"
	.db 13, 10, 0
extra:	.ascii "?Extra ignored"
	.db 13, 10, 0
s_input: xor a
input:	ld (fiw), a
	HAVE 0x23
	jp nz, fileinput
	ld a, (SCRMOD)
	cp #2
	call nc, _text
	ld hl, (_tp)
	ld (istart), hl
1$:	ld hl, (istart)
	ld (_tp), hl
	CH
	cp #0x22
	ld a, (fiw)
	jr nz, 3$
	call _prim
	call outstr
	HAVE COMMA
	jr nz, 3$
	NEED 0x3B
	ld a, (fiw)
3$:	or a
	ld hl, #quest
	call z, _outs
	call getline
	ret nz
	ld a, (fiw)
	or a
	jr z, 4$
	call var1
	push de
	ld a, (_vt)
	cp #3
	jp nz, tmis
	ld hl, #LBUF
	call strnb
	pop hl
	ld a, #3
	jp storea
4$:	ld a, (hl)		; only RETURN: the variables stay as they are
	or a
	jr nz, 5$
	ld de, #LBUF
	sbc hl, de
	add hl, de
	jp z, skipst
5$:	push hl
	call var1
	pop hl
	ld bc, (_vt - 1)
	ld c, #COMMA
	call item
	jr nz, 8$
	push hl
	HAVE COMMA
	pop hl
	jr z, 7$
	ld a, (hl)
	cp #COMMA
	inc hl
	jr z, 4$
	ld hl, #quest2
	call _outs
	call getline
	ret nz
	jr 4$
7$:	ld a, (hl)
	or a
	ret z
	ld hl, #extra
	jp _outs
8$:	ld hl, #redo
	call _outs
	jp 1$

; ---- PRINT ----
; PRINT writes letters into the video memory itself, as long as they stay in the line: through the BIOS every one of them costs two changes of the slots.
; Not after CHR$(1) or ESC, with a visible cursor or when somebody wants to see the letters (H.CHPU). Z = yes; keeps HL, BC
direct1: ld a, (_chan)
	or a
	ret nz
	ld a, (SCRMOD)
	and #0xFE
	ret nz
	ld a, (0xFDA4)
	cp #0xC9
	ret nz
	push hl
	ld hl, (0xFCA6)
	ld a, h
	or l
	ld hl, #0xFCA9
	or (hl)
	pop hl
	ret
; the string in a; A letters at HL
outstr:	ld a, (_a + 3)
	ld hl, (_a + 4)
puts:	or a
	ret z
1$:	ld b, a
	call direct1
	jr nz, 5$
	ld a, (CSRX)		; the last place of a line is for the BIOS
	ld c, a
	ld a, (LINLEN)
	sub c
	jr z, 5$
	jr c, 5$
	cp b
	jr c, 2$
	ld a, b
2$:	ld e, a
	ld d, #0
	push hl
3$:	ld a, (hl)
	cp #32
	jr c, 4$
	cp #127
	jr z, 4$
	inc hl
	inc d
	dec e
	jr nz, 3$
4$:	pop hl
	ld a, d
	or a
	jr z, 5$
	push bc
	push de
	push hl
	ld a, (CSRX)
	ld l, a
	ld a, (CSRY)
	call _place
	ex de, hl
	pop de
	pop bc
	push bc
	push de
	ld c, b
	ld b, #0
	call vwrite
	pop hl
	pop de
	ld a, (CSRX)
	add a, d
	ld (CSRX), a
	dec a
	ld (TTY), a
	ld e, d
	ld d, #0
	add hl, de
	pop bc
	ld a, b
	sub e
	jr nz, 1$
	ret
5$:	push bc
	push hl
	ld a, (hl)
	call _out
	pop hl
	pop bc
	inc hl
	ld a, b
	dec a
	jr nz, 1$
	ret
_line1:: call direct1
	jp nz, _nl
	call rows
	dec a
	ld hl, #CSRY
	cp (hl)
	jp c, _nl
	inc (hl)
	inc hl
	ld (hl), #1
	xor a
	ld (TTY), a
	ret
blank:	.ascii "              "
; A spaces
spaces:	or a
	ret z
	ld b, a
	sub #14
	jr nc, 1$
	xor a
	jr 2$
1$:	ld b, #14
2$:	push af
	ld a, b
	ld hl, #blank
	call puts
	pop af
	jr spaces
; A = the column
column:	ld hl, #TTY
	ld a, (_chan)
	or a
	jr z, 1$
	ld hl, #LPTPOS
	cp #2
	jr z, 1$
	ld hl, #_pcol
	jr nc, 1$
	ld hl, (GX)
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	add hl, hl
	ld a, h
	ret
1$:	ld a, (hl)
	ret
; the format of PRINT USING lies in TEMPST: a new string may move it. HL = the place, B = how many letters are left, Z = none
upos:	ld a, (_sst_n)
	dec a
	call sstat
	ld b, (hl)
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ld a, (uo)
	ld e, a
	ld d, #0
	add hl, de
	ld a, b
	sub e
	ld b, a
	ret
; the letter at HL, the one behind it; 0 = the end
pk2:	ld a, b
	cp #2
	jr c, pk0
	inc hl
	ld a, (hl)
	dec hl
	ret
pk:	ld a, b
	or a
	ret z
	ld a, (hl)
	ret
pk0:	xor a
	ret
nx:	inc hl
	dec b
	ret
; A = the size of the field at HL, 0 = it is none
field:	push hl
	push bc
	ld c, (hl)
	ld a, c
	cp #'+'
	call z, nx
	call pk
	cp #'*'
	jr z, 1$
	cp #'$'
	jr nz, 2$
1$:	ld e, a
	call pk2
	cp e
	jr nz, 2$
	call nx
	call nx
	ld a, e
	cp #'*'
	jr nz, 4$
	call pk
	cp #'$'
	call z, nx
	jr 4$
2$:	call pk
	cp #'#'
	jr z, 4$
	cp #'.'
	jr nz, 3$
	call pk2
	cp #'#'
	jr z, 4$
3$:	pop bc
	pop hl
	ld a, (hl)
	cp #'!'
	jr z, 30$
	cp #'&'
	jr z, 30$
	cp #0x5C
	ld a, #0
	ret nz
	push hl
	push bc
31$:	call nx
	call pk
	cp #' '
	jr z, 31$
	cp #0x5C
	jr z, 32$
	pop bc
	pop hl
	xor a
	ret
32$:	call nx
	jr 9$
30$:	ld a, #1
	ret
4$:	call pk
	cp #'#'
	jr z, 5$
	cp #COMMA
	jr nz, 6$
5$:	call nx
	jr 4$
6$:	cp #'.'
	jr nz, 8$
7$:	call nx
	call pk
	cp #'#'
	jr z, 7$
8$:	ld a, b
	cp #4
	jr c, 82$
	push hl
	ld e, #4
80$:	ld a, (hl)
	cp #'^'
	jr nz, 81$
	inc hl
	dec e
	jr nz, 80$
	pop de
	push hl
	ld a, b
	sub #4
	ld b, a
81$:	pop hl
82$:	ld a, c
	cp #'+'
	jr z, 9$
	call pk
	cp #'+'
	call z, nx
	jr z, 9$
	cp #'-'
	call z, nx
9$:	ld a, b
	pop bc
	pop hl
	neg
	add a, b
	ret
using:	call _evs
	ld a, (_a + 3)
	push af
	NEED 0x3B
	pop af
	or a
	jp z, _fc
	call _push
	xor a
	ld (uopen), a
1$:	ld a, #1
	ld (umore), a
	xor a
	ld (uo), a
	ld (uany), a
2$:	call upos
	jp z, 8$
	call field
	or a
	jr nz, 3$
	ld a, (hl)
	call _out
	ld hl, #uo
	inc (hl)
	jr 2$
3$:	ld (ulen), a
	ld a, (umore)
	or a
	jp z, 9$
	call _ex
	call upos
	ld a, (hl)
	cp #'&'
	jr z, 7$
	cp #'!'
	jr z, 4$
	cp #0x5C
	jr z, 4$
	ld a, (ulen)
	ld e, a
	ld d, #0
	ex de, hl
	add hl, de
	ex de, hl
	call _fmtnum
	jr 71$
4$:	call chkstr
	ld hl, (_a + 3)
	ld c, l
	ld hl, (_a + 4)
	ld a, (ulen)
	ld b, a
5$:	ld a, c
	or a
	ld a, #' '
	jr z, 6$
	ld a, (hl)
	inc hl
	dec c
6$:	push bc
	push hl
	call _out
	pop hl
	pop bc
	djnz 5$
	jr 71$
7$:	call chkstr
	call outstr
71$:	ld a, (ulen)
	ld hl, #uo
	add a, (hl)
	ld (hl), a
	ld hl, #uany
	ld (hl), #1
	xor a
	ld (umore), a
	HAVE COMMA
	jr nz, 72$
	HAVE 0x3B
	jp z, 2$
72$:	call eos
	ld hl, #uopen
	jr z, 73$
	ld hl, #umore
73$:	ld (hl), #1
	jp 2$
8$:	ld a, (uany)
	or a
	jp z, _fc
	ld a, (umore)
	or a
	jp nz, 1$
9$:	ld hl, #_sst_n
	dec (hl)
	ld a, (uopen)
	or a
	ret nz
	jp _nl
s_lprint: ld a, #2
	ld (_chan), a
	jr print
s_print: xor a
	ld (_chan), a
	HAVE 0x23
	jr z, print
	EVB
	call _fchan
	ld (_chan), a
	call eos
	jr z, print
	NEED COMMA
print:	ld a, #1
	ld (pend), a
2$:	call endq
	jp z, 9$
	inc hl
	cp #0x3B
	jr nz, 3$
	ld (_tp), hl
	jr 34$
3$:	cp #COMMA
	jr nz, 4$
	ld (_tp), hl
	call column
	ld b, a
	ld a, (_chan)
	or a
	jr nz, 31$
	ld a, b
	ld hl, #CLMLST
	cp (hl)
	jr c, 31$
	call _nl
	jr 34$
31$:	ld a, b
32$:	sub #14
	jr nc, 32$
	neg
33$:	call spaces
34$:	xor a
	ld (pend), a
	jr 2$
4$:	cp #0xE4
	jr nz, 5$
	ld (_tp), hl
	call using
	jr 10$
5$:	cp #0xDB
	jr z, 51$
	cp #0xDF
	jr nz, 6$
51$:	ld (_tp), hl
	push af
	EVB
	push af
	NEED RP
	pop bc
	pop af
	cp #0xDF
	ld a, b
	jr z, 33$
	push bc
	call column
	pop bc
	ld c, a
	ld a, b
	sub c
	jr nc, 33$
	jr 34$
6$:	call _ex
	ld a, (_a)
	cp #3
	jr nz, 7$
	call outstr
	jr print
7$:	call _numstr
	ld hl, #NB
	ld b, #-1
8$:	inc b
	ld a, (hl)
	inc hl
	or a
	jr nz, 8$
	dec hl
	ld (hl), #' '
	ld a, (_chan)
	or a
	jr nz, 81$
	ld a, (TTY)
	add a, b
	ld c, a
	ld a, (LINLEN)
	cp c
	push bc
	call c, _nl
	pop bc
81$:	ld a, b
	inc a
	ld hl, #NB
	call puts
	jp print
9$:	ld a, (pend)
	or a
	call nz, _line1
10$:	xor a
	ld (_chan), a
	ret

; ---- events ----
; ON INTERVAL: the next time after now. The ones that have passed count as one
tick:	ld de, (IVL)
	ld a, d
	or e
	ret z
	ld hl, (JIFFY)
	ld bc, (INEXT)
	sbc hl, bc
	ret m
1$:	or a
	sbc hl, de
	jr nc, 1$
	ex de, hl
	ld hl, (JIFFY)
	or a
	sbc hl, de
	ld (INEXT), hl
	ret
; ON, OFF or STOP for the event A
evset:	call bit16
	push hl
	call onoff
	pop bc			; C = the bit
	ld de, (_ev_on)		; E: on, D: stopped
	ld b, a
	ld a, c
	cpl
	dec b
	jr z, 1$
	dec b
	jr z, 2$
	and e
	ld e, a
	jr 3$
1$:	and d
	ld d, a
	ld a, c
	or e
	ld e, a
	jr 3$
2$:	ld a, c
	or d
	ld d, a
3$:	ld (_ev_on), de
	ret
; DE = the line of ON ... GOSUB, 0 = none is given
evline:	call isline
	ld de, #0
	ret nz
	jp mustline
; B lines go to the table at HL
evlines: push hl
	push bc
	call evline
	pop bc
	pop hl
	ld a, d
	or e
	jr z, 1$
	ld (hl), e
	inc hl
	ld (hl), d
	dec hl
1$:	inc hl
	inc hl
	push hl
	push bc
	HAVE COMMA
	pop bc
	pop hl
	ret z
	djnz evlines
	ret
; INTERVAL is crunched as INT E R VAL
erval:	NEED 0x45
	NEED 0x52
	NEED 0xFF
	NEED 0x94
	ret
s_on:	CH
	inc hl
	cp #0xA6
	jr nz, 2$
	ld (_tp), hl
	NEED 0x89
	CH
	cp #0x0E
	jr nz, 1$
	inc hl
	ld a, (hl)
	inc hl
	or (hl)
	jr nz, 1$
	inc hl
	ld (_tp), hl
	ld hl, #0
	ld (_errtp), hl
	ld a, (_inerr)
	dec a
	ret nz
	ld hl, (_errln)
	ld (_ln), hl
	jp _throw_
1$:	call mustline
	ld (_errtp), de
	ret
2$:	cp #0xFF
	jr nz, 5$
	ld a, (hl)
	inc hl
	cp #0x85		; but ON INT(X) GOTO
	jr nz, 4$
	ld de, (_tp)
	push de
	ld (_tp), hl
	CH
	pop de
	cp #0x45
	jr z, 3$
	ld (_tp), de
	jr 9$
3$:	call erval
	NEED EQ
	call _evu
	ld (IVL), de
	ld a, d
	or e
	jp z, _fc
	NEED 0x8D
	call evline
	ld (evl + 10), de
	ld hl, (JIFFY)
	ld de, (IVL)
	add hl, de
	ld (INEXT), hl
	ret
4$:	cp #0xA3
	jr nz, 9$
	ld (_tp), hl
	NEED 0x8D
	ld hl, #evl
	ld b, #5
	jp evlines
5$:	cp #0xCC
	jr nz, 6$
	ld (_tp), hl
	NEED 0x8D
	ld hl, #EVK
	ld b, #10
	jp evlines
6$:	cp #0xC7
	jr nz, 7$
	ld (_tp), hl
	NEED 0x8D
	call evline
	ld (evl + 12), de
	ret
7$:	cp #0x90
	jr nz, 9$
	ld (_tp), hl
	NEED 0x8D
	call evline
	ld (evl + 14), de
	ret
9$:	EVB
	ld b, a
	CH
	inc hl
	ld (_tp), hl
	ld c, a
	cp #0x89
	jr z, 10$
	cp #0x8D
	jp nz, _syn
10$:	ld hl, #0
	ld (onp), hl
11$:	push bc
	call isline
	ld de, #0
	jr nz, 12$
	call target
	pop bc
	push bc
	jr 13$
12$:	pop bc
	push bc
	ld a, b
	dec a
	jp z, _syn
13$:	pop bc
	djnz 14$
	ld a, d
	or e
	ld a, #8
	jp z, _error
	ld (onp), de
14$:	push bc
	HAVE COMMA
	pop bc
	jr nz, 11$
	ld de, (onp)
	ld a, d
	or e
	ret z
	ld a, c
	cp #0x89
	jp z, go
	xor a
	jp gosub
; GOSUB to the line DE for the event with the bit B, A = its number
fire:	ld c, a
	ld hl, #_ev_str
	ld a, (hl)
	or b
	ld (hl), a
	ld a, c
	jp gosub
_events::
	ld a, (_ev_on)
	bit 5, a
	jr z, 3$
	ld de, (IVL)
	ld a, d
	or e
	jr z, 3$
	ld hl, (INEXT)
	ld bc, (JIFFY)
	sbc hl, bc
	jr z, 2$
	jp m, 2$
	or a
	sbc hl, de		; machine code has changed the clock
	jr c, 3$
	jr z, 3$
	ex de, hl
	add hl, bc
	ld (INEXT), hl
	jr 3$
2$:	ld a, (_ev_str)
	bit 5, a
	jr nz, 3$
	ld de, (evl + 10)
	ld a, d
	or e
	jr z, 3$
	push de
	call tick
	pop de
	ld b, #0x20
	ld a, #6
	jr fire
3$:	ld a, (_ev_on)		; sprites: once in a picture, and one that comes while it is stopped waits
	bit 6, a
	jr z, 5$
	ld a, (0xF3E7)
	and #0x20
	jr z, 4$
	ld a, (JIFFY)
	ld hl, #_spj
	cp (hl)
	jr z, 4$
	ld (hl), a
	ld a, #1
	ld (_spw), a
4$:	ld a, (_spw)
	or a
	jr z, 5$
	ld a, (_ev_str)
	bit 6, a
	jr nz, 5$
	ld de, (evl + 12)
	ld a, d
	or e
	jr z, 5$
	xor a
	ld (_spw), a
	ld b, #0x40
	ld a, #7
	jp fire
5$:	ld bc, #1		; B = the button, C = its bit
	ld hl, #evl
6$:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld a, (_ev_on)
	and c
	jr z, 8$
	ld a, d
	or e
	jr z, 8$
	push hl
	push de
	push bc
	ld a, b
	BIO 0xD8
	pop bc
	pop de
	ld hl, #TRIG
	or a
	jr nz, 7$
	ld a, c
	cpl
	and (hl)
	ld (hl), a
	pop hl
	jr 8$
7$:	ld a, (_ev_str)
	or (hl)
	and c
	jr nz, 71$
	ld a, (hl)
	or c
	ld (hl), a
	pop hl
	ld a, b
	inc a
	ld b, c
	jp fire
71$:	pop hl
8$:	sla c
	inc b
	ld a, b
	cp #5
	jr nz, 6$
	ret
_keyevent::
	ld hl, (KPEND)
	ld de, (KSTR)
	ld a, d
	cpl
	and h
	ld h, a
	ld a, e
	cpl
	and l
	ld l, a
	or h
	ret z
	ld a, #-1
1$:	inc a
	srl h
	rr l
	jr nc, 1$
	push af
	call bit16
	ex de, hl
	ld hl, #KPEND
	call clr16
	ld hl, (0xF3F8)		; the text of the key does not reach INKEY$
	ld (0xF3FA), hl
	pop af
	push af
	push de
	add a, a
	add a, #<EVK
	ld l, a
	ld h, #>EVK
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	or h
	pop de
	jr z, 2$
	push hl
	ld hl, (KSTR)
	ld a, l
	or e
	ld l, a
	ld a, h
	or d
	ld h, a
	ld (KSTR), hl
	pop de
	pop af
	add a, #9
	jp gosub
2$:	pop af
	jr _keyevent
; " in", then the number HL
inline:	push hl
	ld hl, #intext
	call _outs
	pop hl
number:	call _setu
	call _numstr
	ld hl, #NB
	ret
; HL = the number of the line
lnnum:	ld hl, (_ln)
	inc hl
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ret
intext:	.asciz " in"
break:	.asciz "Break"
freshl:	ld a, (TTY)
	or a
	ret z
	jp _nl
breakin: call _plinit
	call _text
	call freshl
	ld hl, #break
	call _outs
	ld hl, (_ln)
	ld a, h
	or l
	jr z, err0
	call lnnum
	call inline
	call _outs
err0:	xor a
	jp _error
; u8 stopkey(void): STOP waits for the next STOP, CTRL+STOP ends the program or calls ON STOP
_stopkey::
	ld a, (_brk)
	rlca
	jr nc, 3$
	ld hl, (_ln)
	ld a, h
	or l
	jr z, 3$
	inc hl
	inc hl
	inc hl
1$:	inc hl
	ld a, (hl)
	cp #' '
	jr z, 1$
	cp #':'
	jr z, 1$
	ld de, (_tp)
	or a
	sbc hl, de
	jr nz, 3$
	ld a, #'['
	call _out
	call lnnum
	call number
	inc hl
	call _outs
	ld a, #']'
	call _out
3$:	ld hl, #INTFLG
	ld a, (_brk)
	and #127
	jr nz, 5$
	ld a, (hl)
	or a
	ret z
	cp #3			; any other number than 3 is STOP, too: POKE &HFC9B,1 waits
	jr z, 5$
	ld (hl), #0
4$:	ld a, (hl)
	or a
	jr z, 4$
	cp #3
	jr z, 5$
	xor a
	ld (hl), a
	ret
5$:	ld (hl), #0
	ld hl, #_brk
	ld a, (hl)
	and #128
	ld (hl), a
	ld a, (_ev_on)
	rlca
	jp nc, breakin
	ld de, (evl + 14)
	ld a, d
	or e
	jp z, breakin
	ld a, (_ev_str)
	rlca
	ld a, #0
	ret c
	ld b, #128
	ld a, #8
	call fire
	ld a, #1
	ret

; ---- DEF, DIM, CLEAR ----
s_def:	CH
	inc hl
	ld (_tp), hl
	cp #0xDD
	jr nz, 1$
	call _optdigit
	push af
	NEED EQ
	call _evu
	pop af
	add a, a
	ld c, a
	ld b, #0
	ld hl, #USRTAB
	add hl, bc
	ld (hl), e
	inc hl
	ld (hl), d
	ret
1$:	cp #0xDE
	jp nz, _syn
	call _parsename
	ld a, (_nt)
	rlca
	rlca
	rlca
	rlca
	or #2
	ld de, (_nm)
	call findnew
	ld hl, (_tp)
	ex de, hl
	ld (hl), e
	inc hl
	ld (hl), d
	HAVE LP
	jr z, 3$
2$:	call _parsename
	HAVE COMMA
	jr nz, 2$
	NEED RP
3$:	jp skipst
; a letter -> A, B; tp behind it
letter:	CH
	cp #'A'
	jp c, _syn
	cp #'Z' + 1
	jp nc, _syn
	inc hl
	ld (_tp), hl
	ret
s_defstr: ld a, #3
	jr deftype
s_defint: ld a, #2
	jr deftype
s_defsng: ld a, #4
	jr deftype
s_defdbl: ld a, #8
deftype: ld b, a
1$:	call letter
	ld c, a
	ld e, a
	push bc
	push de
	HAVE 0xF2
	pop de
	pop bc
	jr z, 2$
	call letter
	ld e, a
	cp c
	jp c, _syn
2$:	ld a, c
	add a, #<(DEFT - 'A')
	ld l, a
	ld h, #>(DEFT - 'A')
3$:	ld (hl), b
	inc hl
	inc c
	ld a, e
	cp c
	jr nc, 3$
	push bc
	HAVE COMMA
	pop bc
	jr nz, 1$
	ret
s_dim:	call _parsename
	ld a, (_nt)
	push af
	ld de, (_nm)
	push de
	CH
	cp #LP
	jr z, 1$
	cp #0x5B
	jr z, 1$
	pop de
	pop af
	call findnew
	jr 2$
1$:	ld hl, #dimx
	call _indexes
	pop de
	pop bc
	ld c, a
	ld a, b
	push bc
	push de
	call _findary
	ld a, #10
	jp nz, _error
	pop de
	pop bc
	ld a, b
	ld hl, #dimx
	call newary
2$:	HAVE COMMA
	jr nz, s_dim
	ret
relayout: ld hl, (_tp)
	push hl
	call _layout
	pop hl
	ld (_tp), hl
	jp _restart
s_clear: call eos
	jr z, 9$
	EVI
	bit 7, d
	jp nz, _fc
	push de
	HAVE COMMA
	ld de, (HIMEM)
	jr z, 1$
	call _evu
	ld hl, #0x8000
	or a
	sbc hl, de
	jp nc, _fc
1$:	ld hl, (VARTAB)		; before anything changes: else no line could be typed any more
	ld bc, #CSTACK + 60
	add hl, bc
	ld a, (DISK)
	or a
	jr z, 2$
	ld a, (MAXF)
	add a, h
	ld h, a
2$:	ex de, hl		; HL = the new end, DE = the least
	pop bc
	push hl
	or a
	sbc hl, de
	jp c, mem
	sbc hl, bc
	jp c, mem
	pop hl
	ld (HIMEM), hl
	ld (_strsize), bc
9$:	call _closeall
	jr relayout
s_poke:	call _evu
	push de
	NEED COMMA
	EVB
	pop hl
	ld (hl), a
	ret
s_out:	EVI
	push de
	NEED COMMA
	EVB
	pop bc
	out (c), a
	ret
s_wait:	EVB
	ld e, a
	push de
	NEED COMMA
	EVB
	pop de
	ld d, a
	push de
	HAVE COMMA
	ld a, #0
	jr z, 1$
	EVB
1$:	pop de
	ld c, e
	ld e, a
2$:	in a, (c)
	xor e
	and d
	jr z, 2$
	ret

; ---- programs ----
s_new:	call _ended
	xor a
	ld (_brk), a
	call _closeall
	ld hl, (PROG)
	ld (hl), #0
	inc hl
	ld (hl), #0
	inc hl
	ld (VARTAB), hl
	call _layout
	jp err0
s_cont:	ld hl, (_ln)
	ld a, h
	or l
	ld hl, (CONTP)
	jr nz, 1$
	ld a, h
	or l
	jr nz, 2$
1$:	ld a, #17
	jp _error
2$:	ld (_tp), hl
	ld hl, (CONTL)
	ld (_ln), hl
	ld hl, #_inerr
	ld a, (hl)
	or a
	jr z, 3$
	ld (hl), #1
3$:	ld a, #1
	ld (_jump), a
	ret
; void dline(u8 *p): a direct line: its short form lies at the end of the queues of PLAY. Programs begin at F975h there with their machine code
_dline::
	push hl
	ld hl, (STREND)
	ld de, #400
	add hl, de
	push hl
	ld de, #320
	add hl, de
	ld (CLIMIT), hl
	ld de, #20
	add hl, de
	ld de, (_cs)
	ex de, hl
	or a
	sbc hl, de
	pop de
	jr nc, 1$
	ld hl, #DBEND
	ld (CLIMIT), hl
	ld de, #DBEND - 320
1$:	pop hl
	push de
	call _crunch
	pop hl
	ex de, hl		; HL = the end, DE = the start
	push hl
	or a
	sbc hl, de
	ld b, h
	ld c, l
	pop hl
	ld de, #DBEND - 1
	dec hl
	ld a, b
	or c
	jr z, 2$
	lddr
2$:	inc de
	ld (_tp), de
	ld hl, #0
	ld (_ln), hl
	jp _run
; The addresses in a file may be wrong (tools of the magazines did that): the lines are looked for by their ends, as the original does it, that is to say
; a byte 0Bh to 1Fh is a number with its bytes even in a text
relink:	ld hl, (STREND)
	ld d, h
	ld e, l
	xor a
	ld (hl), a
	inc hl
	ld (hl), a
	ld hl, (PROG)
1$:	ld a, (hl)
	inc hl
	or (hl)
	dec hl
	jr z, 9$
	call cphd
	jr nc, 9$
	push hl
	ld bc, #4
	add hl, bc
2$:	ld a, (hl)
	inc hl
	or a
	jr z, 8$
	cp #0x20
	jr nc, 2$
	cp #0x0B
	jr c, 2$
	ld c, #2
	cp #0x0F
	jr c, 3$
	jr z, 4$
	cp #0x1C
	jr z, 3$
	ld c, #4
	cp #0x1D
	jr z, 3$
	ld c, #8
	cp #0x1F
	jr nz, 2$
3$:	add hl, bc
	jr 2$
4$:	inc hl
	jr 2$
8$:	pop bc
	ld a, l
	ld (bc), a
	inc bc
	ld a, h
	ld (bc), a
	jr 1$
9$:	xor a
	ld (hl), a
	inc hl
	ld (hl), a
	inc hl
	ld (STREND), hl
	ret
; tp and ln: nowhere
nowhere: ld hl, #_zero
	ld (_tp), hl
	ld hl, #0
	ld (_ln), hl
	ret
fetch:	call _loadprog
	or a
	jr nz, 1$
	call nowhere
	jp err0
1$:	cp #2
	jr nz, 2$
	xor a
	call _textload
	jr 3$
2$:	call relink
3$:	ld hl, (STREND)
	ld (VARTAB), hl
	xor a
	ld (LINKED), a
	ret
tape:	call ver		; the turbo R has no recorder
	cp #3
	ret c
	jp _syn
; LOAD, CLOAD: only with ,R the program starts
s_cload: call tape
	jr load
s_load:	call eos
	ld a, #24
	jp z, _error
load:	call fetch
	call _layout
	call nowhere
	ld a, (_loadr)
	or a
	jp z, err0
begin:	ld de, (PROG)
	call go
	ld hl, (PROG)
	ld a, (hl)
	inc hl
	or (hl)
	jp z, err0
	jp _restart
s_run:	call isline
	jr nz, 1$
	call mustline
	push de
	call _closeall
	call _clearvars
	pop de
	call go
	jp _restart
1$:	call eos
	jr z, 2$
	call fetch
	jr 3$
2$:	call _closeall
3$:	call _layout
	jr begin
s_resume:
	ld hl, #_inerr
	ld a, (hl)
	dec a
	jr z, 1$
	ld hl, #0
	ld (_errtp), hl
	ld a, #22
	jp _error
1$:	ld (hl), a
	ld (ERRFLG), a
	CH
	cp #0x83
	jr z, 3$
	cp #0x0D
	jp z, s_goto
	cp #0x0E
	jr nz, 2$
	inc hl
	ld a, (hl)
	inc hl
	or (hl)
	jp nz, s_goto
2$:	ld a, #1
	ld (_jump), a
4$:	ld hl, (_errt)
	ld (_tp), hl
	ld hl, (_errln)
	ld (_ln), hl
	ret
3$:	call 4$
	jp skipst

; ---- the other statements ----
; void stmt2(u8 c): run of fast.s does LET and NEXT itself; tp is behind c
_stmt2::
	cp #0xFF
	jr z, 2$
	cp #0x5F
	jp z, _s_call
	sub #0x81
	cp #0xD9 - 0x81
	jp nc, _syn
	add a, a
	ld e, a
	ld d, #0
	ld hl, #stmts
	add hl, de
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	bit 7, h
	jp nz, farst
	xor a
	jp (hl)
2$:	ld hl, (_tp)
	ld a, (hl)
	inc hl
	ld (_tp), hl
	cp #0x83
	jp z, _s_midlet
	cp #0xA3
	jr nz, 3$
	call parb
	cp #5
	jp nc, _fc
	jp evset
3$:	cp #0x85
	jp nz, _syn
	call erval
	ld a, (_ev_on)
	push af
	ld a, #5
	call evset
	pop af
	and #0x20
	ret nz
	jp tick
	.globl parb
; build.js: b_s_open = 8000h when _s_open_ lies in bank B, else 0
	.include "far.inc"
stmts:	.dw s_end, s_for, _syn, s_data, s_input, s_dim, s_read, _s_let, s_goto, s_run, _syn, s_restore, s_gosub, s_return, s_rem, s_stop
	.dw s_print, s_clear, _s_list, s_new, s_on, s_wait, s_def, s_poke, s_cont, s_csave, s_cload, s_out, s_lprint, s_llist, s_cls, _s_width_ + b_s_width
	.dw skipline, s_tron, s_troff, s_swap, s_erase, s_error, s_resume, _s_delete, _s_auto, _s_renum, s_defstr, s_defint, s_defsng, s_defdbl, s_line, _s_open_ + b_s_open
	.dw _s_field_ + b_s_field, s_get, s_put, _s_close_ + b_s_close, s_load, _s_merge, _s_files_ + b_s_files, _s_lset_ + b_s_lset, s_rset, s_save, s_lfiles, _s_circle_ + b_s_circle, _s_color_ + b_s_color, _s_draw_ + b_s_draw, _s_paint_ + b_s_paint, _beep_ + b_beep
	.dw _s_play_ + b_s_play, s_pset, s_preset, _s_sound_ + b_s_sound, _s_screen_ + b_s_screen, _s_vpoke_ + b_s_vpoke, s_sprite, _vdpset_ + b_vdpset, _baseset_ + b_baseset, _s_call_ + b_s_call, s_time, _s_key_ + b_s_key, s_max, s_motor, _s_bload_ + b_s_bload, _s_bsave_ + b_s_bsave
	.dw s_dsko, _set2_ + b_set2, _s_name_ + b_s_name, _s_kill_ + b_s_kill, _fc, s_copy, s_cmd, _s_locate_ + b_s_locate
s_end:	call _ended
	call _closeall
	jp err0
s_stop:	call endq
	jp z, breakin
	ld a, #7
	jp evset
s_data:	ld hl, (_tp)
	dec hl
	ld (_tp), hl
	jp _skiptok
s_restore:
	call isline
	jr nz, 1$
	call mustline
	jr 2$
1$:	call endq
	ld a, #8
	jp nz, _error
	ld de, (PROG)
2$:	dec de
	ld (DP), de
	ret
s_rem:	ld hl, (_tp)
	dec hl
1$:	inc hl
	ld a, (hl)
	or a
	jr nz, 1$
	ld (_tp), hl
	ret
s_csave: call tape
	call _savelinks
	jp _s_csave
s_save:	call _savelinks
	jp _s_save
s_llist: ld a, #2
	ld (_chan), a
	jp _s_list
s_lfiles: ld a, #2
	ld (_chan), a
	call _s_files
	xor a
	ld (_chan), a
	ret
s_cls:	ld a, (SCRMOD)
	cp #5
	jp nc, _cls2
	BIO 0xC3
	ret
s_tron:	ld hl, #_brk		; stopkey shows the lines
	set 7, (hl)
	ret
s_troff: ld hl, #_brk
	res 7, (hl)
	ret
s_swap:	call var1
	push de
	ld a, (_vt)
	push af
	NEED COMMA
	ld hl, (ARYTAB)
	push hl
	call var1
	pop bc
	pop af
	ld hl, #_vt
	cp (hl)
	jp nz, tmis
	ld hl, (ARYTAB)
	or a
	sbc hl, bc
	jp nz, _fc
	pop hl
	ld b, a
1$:	ld c, (hl)
	ld a, (de)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc de
	djnz 1$
	ret
s_erase: call _parsename
	ld a, (_nt)
	ld de, (_nm)
	call _findary
	jp z, _fc
	ld h, d
	ld l, e
	inc hl
	inc hl
	inc hl
	ld c, (hl)
	inc hl
	ld b, (hl)
	ld h, d
	ld l, e
	add hl, bc		; the next one
	push hl
	push de
	ex de, hl
	ld hl, (STREND)
	or a
	sbc hl, de
	ld b, h
	ld c, l
	pop de
	pop hl
	ld a, b
	or c
	jr z, 1$
	ldir
1$:	ld (STREND), de
	HAVE COMMA
	jr nz, s_erase
	ret
s_error: EVB
	push af
	call _ended
	pop af
	or a
	jp z, _fc
	jp _error
s_line:	HAVE 0x85
	jp nz, input
	jp _s_line
s_get:	call _get2
	or a
	ret nz
	jp _s_get
s_put:	CH
	cp #0xC7
	jp z, _s_put
	call word
	.asciz "KANJI"
	jp z, _s_putrec
	ld (_tp), hl
	jp _s_kanji
s_rset:	inc a
	jp _s_lset
s_pset:	ld a, (FORCLR)
	jp _s_pset
s_preset: ld a, (BAKCLR)
	jp _s_pset
s_sprite: CH
	cp #'$'
	jr nz, 1$
	inc hl
	ld (_tp), hl
	jp _s_sprite
1$:	ld a, (_ev_on)
	and #64
	jr nz, 2$
	ld (_spw), a
	ld a, (JIFFY)
	ld (_spj), a
2$:	ld a, #6
	jp evset
; ON INTERVAL counts for itself
s_time:	NEED EQ
	call _evu
	ld bc, (JIFFY)
	ld h, d
	ld l, e
	or a
	sbc hl, bc
	push bc
	ld bc, (INEXT)
	add hl, bc
	ld (INEXT), hl
	pop bc
	ld hl, #_spj
	ld a, (hl)
	cp c
	jr nz, 1$
	ld (hl), e
1$:	ld (JIFFY), de
	ret
s_max:	call _s_maxfiles
	jp relayout
s_motor: call tape
	CH
	cp #0x95
	jr z, 1$
	cp #0xEB
	ret nz
1$:	inc hl
	ld (_tp), hl
	ret
s_dsko:	inc a
	jp _dski
; COPY SCREEN digitizes: without such a device nothing happens
s_copy:	HAVE 0xC5
	jr z, 2$
	call eos
	jr z, 1$
	cp #COMMA
	jr z, 1$
	EVB
	cp #2
	jp nc, _fc
1$:	HAVE COMMA
	ret z
	EVB
	ret
2$:	CH
	cp #LP
	jp z, _copy2
	call _arrname
	or a
	jp nz, _copy2
	jp _s_copy
; CMD belongs to the program that has set the hook H.CMD
s_cmd:	CH
	ld hl, #0xFE0D
	ld a, (hl)
	cp #0xC9
	jp z, _fc
	call _hook
	ld a, (_ra)
	or a
	ret z
	jp _fc

; ---- the end of a program and errors ----
; void fall(void): behind the last line
_fall::	call _closeall
	ld hl, #_inerr
	ld a, (hl)
	or a
	jr z, 1$
	ld (hl), #1
	ld a, #21
	jp _error
1$:	ld h, a
	ld l, a
	ld (_ln), hl
	ld (CONTP), hl
	jp _error
; void errentry(void): error(n) comes here with an empty stack; 0 = the end of the program
_errentry::
	xor a
	ld (_chan), a
	ld (_more), a		; a broken chain of clusters while several sectors were counted
	ld a, (_errn)
	ld c, #0		; C = 1: an item of DATA that READ cannot take: the error is in its line
	cp #0x82
	jr nz, 1$
	inc c
	ld a, #2
	ld (_errn), a
1$:	ld b, a			; B = the error
	ld hl, (_ln)
	ld a, h
	or l
	jr z, 3$
	ld (CONTL), hl
	ld hl, (_tp)
	ld a, b
	or a
	jr z, 2$
	ld hl, #0
2$:	ld (CONTP), hl
3$:	ld a, b
	or a
	jr z, 5$
	ld (ERRFLG), a
	ld hl, (DATLIN)
	bit 0, c
	jr nz, 4$
	ld hl, (_ln)
	ld a, h
	or l
	ld hl, #-1
	call nz, lnnum
4$:	ld (ERRLIN), hl
5$:	push bc
	ld a, (LPTPOS)
	or a
	jr z, 6$
	ld a, #2
	ld (_chan), a
	call _nl
	xor a
	ld (_chan), a
6$:	pop bc
	ld a, b
	or a
	jr z, 8$
	ld hl, (_errtp)
	ld a, h
	or l
	jr z, 7$
	ld a, (_inerr)
	dec a
	jr z, 7$
	ld a, #1
	ld (_inerr), a
	push hl
	ld hl, (_st)
	ld (_errt), hl
	ld de, (_ln)		; RESUME: until the next line begins the line is that of the DATA
	bit 0, c
	jr z, 61$
	ld hl, (DATLIN)
	call _line
61$:	ld (_errln), de
	pop de
	call go
	jp _run
7$:	call _text
	call _plinit		; the music goes on over RUN, CLEAR and NEW, but not over an error
	call freshl
	ld a, (_errn)
	call _errtext
	ld hl, (_ln)
	ld a, h
	or l
	jr z, 71$
	ld hl, (ERRLIN)
	call inline
	call _outs
71$:	call _nl
	xor a
	jr 9$
8$:	call _text
	call freshl
	ld a, (_inerr)		; STOP in the lines for errors: CONT goes on there
	or a
	jr z, 9$
	ld hl, (CONTP)
	ld a, h
	or l
	jr z, 9$
	ld a, #2
9$:	ld (_inerr), a
	call _prompt
	jp _direct

; ---- the start ----
; the slots with our other banks (A = 0) and with 16 KB of memory of our own (A = 1); A = 1: found
findslot:
	ld c, a
	ld de, #0		; D = the slot, E = the subslot
1$:	ld hl, #0xFCC1
	ld a, l
	add a, d
	ld l, a
	ld a, (hl)
	and #0x80
	ld b, a
	jr nz, 2$
	ld a, e
	or a
	jr nz, 8$
2$:	push de
	push bc
	ld hl, #_pbk
	ld a, c
	or a
	jr z, 3$
	ld hl, #_pown
3$:	push hl
	ld a, d
	call x55
	ld (hl), a
	inc hl
	ld a, e
	call x55
	ld (hl), a
	pop hl
	ld a, c
	or a
	jr z, 5$
	ld de, #_pram
	push hl
	ld a, (de)
	cp (hl)
	jr nz, 4$
	inc de
	inc hl
	ld a, (de)
	cp (hl)
4$:	pop hl
	ld a, #0
	jr z, 7$
	ld a, b
	ld (_cf2), a
	call _try2
	push af
	ld hl, #_pown
	ld de, #_pram
	call pairs		; the same slot: other subslots
	ld (_cf2), a
	pop af
	jr 7$
5$:	ld a, b
	ld (_cf1), a
	call _try1
	push de
	ld hl, #_pbk
	ld de, #_prom
	call pairs
	ld (_cf1), a
	pop hl
	ld de, #0x4250
	or a
	sbc hl, de
	ld a, #1
	jr z, 7$
	xor a
7$:	pop bc
	pop de
	or a
	ret nz
	inc e
	ld a, e
	cp #4
	jr nz, 1$
8$:	ld e, #0
	inc d
	ld a, d
	cp #4
	jp nz, 1$
	xor a
	ret
x55:	push bc			; a slot, for all pages
	ld b, a
	add a, a
	add a, a
	or b
	ld b, a
	add a, a
	add a, a
	add a, a
	add a, a
	or b
	pop bc
	ret
nomem:	.asciz "16 KB of memory are missing"
hello:	.ascii "Custom open source basic by Powervac"
	.db 13, 10, 0
stuck:	jr stuck
_main::	ld hl, (_pown)		; programs that switch slots themselves expect pages 2 and 3 in one slot; C-BIOS takes the first memory it finds for page 2
	ld de, (_pram)
	or a
	sbc hl, de
	jr z, 2$
	ld a, (_pown)
	and #3
	add a, #0xC1
	ld l, a
	ld h, #0xFC
	ld a, (hl)
	and #0x80
	ld (_cf2), a
	call _try2
	or a
	jr z, 1$
	ld hl, (_pown)
	ld (_pram), hl
	call _try2
1$:	xor a
	ld (_cf2), a
2$:	xor a
	call findslot
	or a
	jr z, stuck
	ld hl, #0x4020		; 0 = start from the tape, 1 = from the disk, 2 = only the command line, 3 = that with a disk
	ld a, (0xFFA7)		; H.PHYD: the ROM of a disk drive
	cp #0xC9
	ld a, #2
	jr nz, 3$
	dec a
	and (hl)
3$:	ld (DISK), a
	cp #2
	jr nz, 4$
	ld hl, (0xF34F)		; the ROM of a disk drive has a buffer above HIMEM (F351h: that of DSKI$)
	ld de, (HIMEM)
	call cphd
	jr c, 31$
	ld de, #0xF1A1
	call cphd
	jr c, 6$
31$:	ld hl, (HIMEM)
	dec h
	dec h
	jr 5$
4$:	or a
	ld hl, #0xF380
	jr z, 5$
	ld hl, #0xF141
	ld (0xF351), hl		; the buffer of DSKI$
	ld a, (_pram)		; F341h-F344h: the slot of the memory, as the ROM of a disk drive says it
	and #3
	ld b, a
	add a, #0xC1
	ld e, a
	ld d, #0xFC
	ld a, (de)
	and #0x80
	jr z, 41$
	ld a, (_pram + 1)
	and #0x0C
	or #0x80
41$:	or b
	ld d, a
	ld e, a
	ld (0xF341), de
	ld (0xF343), de
5$:	ld (HIMEM), hl
6$:	ld (SECBUF), hl
	ld a, #1
	ld (MAXF), a
	ld hl, #200
	ld (_strsize), hl
	xor a
	ld (INTFLG), a
	ld (LPTPOS), a
	ld (ERRFLG), a
	ld (0x8000), a
	ld h, a
	ld l, a
	ld (0x8001), hl
	ld (0xFCBC), hl
	ld (ERRLIN), hl
	ld (0xFFFB), hl		; the copies of registers 25 to 27
	ld (0xFFFA), a
	ld hl, #0x8003
	ld (VARTAB), hl
	ld hl, #USRTAB
	ld b, #10
7$:	ld (hl), #0x18
	inc hl
	ld (hl), #0x40
	inc hl
	djnz 7$
	ld a, #15
	ld (ATRBYT), a
	ld (FORCLR), a
	ld a, #4
	ld (BAKCLR), a
	ld (0xF3EB), a
	ld hl, #32 * 256 + 37
	ld (0xF3AE), hl
	call ver
	jr z, 9$
	ld hl, #0xFAFC		; the size of the video memory, 128 KB: C-BIOS does not say it
	ld a, (hl)
	and #6
	jr nz, 8$
	set 2, (hl)
8$:	ld hl, #0x2B		; 50 pictures in a second: C-BIOS says so, but does not switch it on
	call _slot0
	rlca
	jr nc, 9$
	ld a, (0xFFE8)
	or #2
	ld l, a
	ld a, #9
	call _vreg
9$:	xor a
	BIO 0x5F
	call nowhere
	ld hl, (HIMEM)
	dec h
	ld (_basesp), hl
	dec h
	dec h
	dec h
	ld (STRBOT), hl
	ld hl, #0x8001
	ld (PROG), hl
	call _keytexts
	ld a, #1
	call findslot
	or a
	jr nz, 11$
	ld hl, #nomem
	call _outs
	jp stuck
11$:	call _plinit
	ld a, (DISK)
	dec a
	call z, _boot		; the first sector of the disk may be a loader
	ld hl, #hello
	call _outs
	call _finit
	ld a, (DISK)
	dec a
	call z, _bdosset
	call _layout
	ld hl, #0x8003
	ld (VARTAB), hl
	call nowhere
	ld a, (0x4020)
	and #2
	jp nz, err0
	call fetch
	call _layout
	jp begin
