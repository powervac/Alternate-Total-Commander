; Values, strings, variables, functions and operators. The program is kept in the short form of the MSX (tokens), its numbers are decimal (bcd.s);
; what runs all the time is in fast.s
	.module expr
	.include "m.inc"
	.globl div16, _a, _bios, _slot0, _ucall, _throw_, _grpout, _fput, _beep, rows, _noyjk, isdig
	.globl _itod, _utod, _dmag, _dfix, _dsng, _dneg, _dadd, _dsub, _dmul, _ddiv, _dpow, _dcmp, _argset, _dac2arg, _dacset, _dacget, _findv
	.globl _dsqr, _drnd, _dsin, _dlog, _dexp, _dcos, _dtan, _datn, _numstr, _val, _fnum, _dski, _getsprite, _inputs, _instr, _xy, _point, _base, _vdpget, _varptr
	.globl _vchk, _vget, ver, seta, parb, mul8, _nextstr, _var, _ex, _ev, _parsename, _need
CSRY	= 0xF3DC
CSRX	= 0xF3DD
LINLEN	= 0xF3B0
TTY	= 0xF661
SST	= 0xF67A		; TEMPST: 10 strings that an expression still needs
STRTOP	= 0xF672
STRP	= 0xF69B
STRBOT	= 0xF674
VARTAB	= 0xF6C2
ARYTAB	= 0xF6C4
NB	= 0xF7C5
VALTYP	= 0xF663
	.area _DATA
_tp::	.ds 2			; the text, the line, the end of the memory for variables, the stack of FOR and GOSUB
_ln::	.ds 2
_cs::	.ds 2
_ra::	.ds 1			; registers for the BIOS
_raf::	.ds 2
_rbc::	.ds 2
_rde::	.ds 2
_rhl::	.ds 2
_basesp:: .ds 2
_vt::	.ds 1
_st::	.ds 2
_strsize:: .ds 2
_errtp:: .ds 2
_errln:: .ds 2
_errt::	.ds 2
_inerr:: .ds 1
_ev_on:: .ds 1
_ev_str:: .ds 1
_sst_n:: .ds 1
_chan::	.ds 1			; 0 the screen, 1 GRP:, 2 the printer, 3 the file pfile
_brk::	.ds 1
_errn::	.ds 1			; the error on its way, 0 = the end of the program
_nm::	.ds 2
_nt::	.ds 1
_zero::	.ds 8
_ax::	.ds 2
_ac::	.ds 1
_ar::	.ds 1
_mp::	.ds 2			; the little languages of DRAW and PLAY
_me::	.ds 2
_mgot::	.ds 1
glim:	.ds 2			; gc: the strings from here on have moved
gbest:	.ds 2
gd:	.ds 2
gold:	.ds 2
top:	.ds 2
ofs:	.ds 2			; elem, newary
art:	.ds 1
arn:	.ds 1
ll:	.ds 8			; the value to the left of an operator, its type
llt:	.ds 1
fsave:	.ds 2			; FN
fvp:	.ds 2
fnb:	.ds 2
	.area _CODE
; void error(u8 n)
stbig:	ld a, #16
	jr _error
ovf:	ld a, #6
	jr _error
tmis::	ld a, #13
	jr _error
_syn::	ld a, #2
	jr _error
_fc::	ld a, #5
_error::
	ld (_errn), a
	jp _throw_

; ---- output ----
; void out(u8 c)
_out::	ld c, a
	ld a, (_chan)
	or a
	jr z, con
	dec a
	ld b, a
	ld a, c
	jp z, _grpout
	bit 1, b
	jp nz, _fput
; a printer that is not there must not stop the program
	push af
	BIO 0xA8
	or a
	pop bc
	ret z
	ld a, (0xF418)		; RAWPRT; else OUTDLP: a TAB becomes spaces, and LPTPOS is counted there
	or a
	ld a, b
	ld hl, #0xA5
	jr nz, 1$
	ld hl, #0x14D
1$:	ld (_ra), a
	jp _bios
; C-BIOS forgets in its table of continued rows (LINTTB) what happens when the screen moves up
con:	call rows
	ld b, a
	ld a, (CSRY)
	cp b
	ld a, c
	jr c, 3$
	cp #10
	jr z, 1$
	cp #32
	jr c, 3$
	cp #127
	jr z, 3$
	ld a, (LINLEN)
	ld hl, #CSRX
	cp (hl)
	ld a, c
	jr nz, 3$
	ld a, (0xFCA7)		; no ESC sequence
	or a
	ld a, c
	jr nz, 3$
1$:	ld l, b
	ld h, #0
	ld de, #0xFBB1
	add hl, de
	ld b, (hl)
	push hl
	push bc
	BIO 0xA2
	pop bc
	pop hl
	ld (hl), #1
	ld a, c
	cp #10
	ld a, b
	jr z, 2$
	xor a
2$:	dec hl
	ld (hl), a
	jr 5$
3$:	cp #7
	jr nz, 4$
	call _beep
	jr 5$
4$:	ld (_ra), a
	ld hl, #0xA2
	call _bios
5$:	ld a, (CSRX)
	dec a
	ld (TTY), a
	ret
; void outs(const char *s)
_outs::	ld a, (hl)
	or a
	ret z
	inc hl
	push hl
	call _out
	pop hl
	jr _outs
_nl::	ld a, #13
	call _out
	ld a, #10
	jp _out
; the speed of the tape for SCREEN and CSAVE: 1 = 1200, 2 = 2400 baud
_baud::	call _evb
	ld hl, #0xF3FC
	dec a
	jr z, 1$
	ld hl, #0xF401
	dec a
	jp nz, _fc
1$:	ld de, #0xF406
	ld bc, #5
	ldir
	ret
; void text(void): the screen for text
_text::	xor a
	ld (_chan), a
	ld a, (SCRMOD)
	cp #2
	ret c
	cp #5
	jr c, 1$
	di
	xor a
	out (0x99), a
	ld a, #0x8E
	out (0x99), a
	ei
1$:	call _noyjk
	ld a, (0xFCB0)
	and #1
	BIO 0x5F
; CLMLST: from this place on a comma of PRINT goes to the next line
_clm::	ld a, (LINLEN)
	ld b, a
1$:	sub #14
	jr nc, 1$
	ld c, a
	ld a, b
	sub c
	sub #28
	ld (0xF3B2), a
	ret

; ---- numbers ----
_toflt:: ld a, (_a)
	cp #3
	jp z, tmis
	ret nc
	ld hl, (_a + 3)
	call _itod
todbl:	ld a, #8
	ld (_a), a
	ret
; DE = -DE
neg16::	xor a
	sub e
	ld e, a
	sbc a, a
	sub d
	ld d, a
	ret
; the whole part of DAC as 16 bits, not more than HL -> DE
whole:	push hl
	call _dmag
	pop hl
	ld a, (DAC)
	rlca
	jr nc, 1$
	ld hl, #0x8000
	or a
	sbc hl, de
	jp c, ovf
	jr neg16
1$:	or a
	sbc hl, de
	jp c, ovf
	bit 7, d		; the original takes 65536 away first
	ret z
	ld a, (DAC + 3)
	and #15
	jr nz, 2$
	ld a, (DAC + 4)
	cp #0x50
	ret c
2$:	inc de
	ret
_toint:: ld a, (_a)
	cp #2
	ret z
	cp #3
	jp z, tmis
	ld hl, #32767
	call whole
	ex de, hl
; void seti(int i)
_seti::	ld (_a + 3), hl
	ld a, #2
	ld (_a), a
	ret
; void setu(u16 u)
_setu::	bit 7, h
	jr z, _seti
	call _utod
	jr todbl
; int evi(void)
_evi::	call _ex
	call _toint
	ld de, (_a + 3)
	ret
; u8 evb(void)
_evb::	call _evi
	ld a, d
	or a
	ld a, e
	ret z
	jp _fc
; u16 evu(void): an address; six digits count
_evu::	call _ex
addr:	ld de, (_a + 3)
	ld a, (_a)
	cp #2
	ret z
	call _toflt
	ld a, (DAC)
	rlca
	call nc, _dsng
	ld hl, #65535
	jp whole
; void evs(void)
_evs::	call _ex
chkstr::	ld a, (_a)
	cp #3
	ret z
	jp tmis
; a number without digits after the point becomes an int when it fits
shrink:	ld a, (DAC)
	and #0x7F
	cp #69
	jr c, 1$
	ret nz
	ld a, (DAC + 1)
	cp #0x33
	ret nc
1$:	call _dmag
	bit 7, d
	ret nz
	ld a, (DAC)
	rlca
	call c, neg16
	ex de, hl
	jr _seti

; ---- strings: a heap that grows down, literals stay in the program ----
; HL = a string (length, address); keeps BC, HL. gold = 0: is it the highest one that was not moved? Else: it moved from gold to gbest
look:	ld a, (hl)
	or a
	ret z
	push hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, (gold + 1)
	or a
	jr nz, 2$
	ld hl, (gbest)
	scf
	sbc hl, de
	jr nc, 1$
	ld hl, (glim)
	scf
	sbc hl, de
	jr c, 1$
	ld (gbest), de
	pop hl
	ld (gd), hl
	ret
2$:	cp d
	jr nz, 1$
	ld a, (gold)
	cp e
	jr nz, 1$
	ld de, (gbest)
	ld (hl), d
	dec hl
	ld (hl), e
1$:	pop hl
	ret
; all the strings
scan:	ld a, (_sst_n)
	ld b, a
	inc b
	ld hl, #SST
	jr 2$
1$:	call look
	inc hl
	inc hl
	inc hl
2$:	djnz 1$
	ld a, (_a)
	cp #3
	ld hl, #_a + 3
	call z, look
	ld hl, (VARTAB)
3$:	ld de, (ARYTAB)
	or a
	sbc hl, de
	add hl, de
	jr z, 4$
	call _nextstr
	ld a, d
	or e
	jr z, 4$
	ex de, hl
	inc hl
	inc hl
	inc hl
	call look
	inc hl
	inc hl
	inc hl
	jr 3$
4$:	ld hl, (ARYTAB)
5$:	ld de, (STREND)
	or a
	sbc hl, de
	add hl, de
	ret nc
	ld a, (hl)
	inc hl
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	push hl
	add hl, de
	ld de, #-5
	add hl, de
	ld b, h			; BC = the end
	ld c, l
	pop hl
	cp #3
	jr nz, 7$
	ld e, (hl)
	ld d, #0
	inc hl
	add hl, de
	add hl, de
6$:	or a
	sbc hl, bc
	add hl, bc
	jr nc, 7$
	call look
	inc hl
	inc hl
	inc hl
	jr 6$
7$:	ld h, b
	ld l, c
	jr 5$
; the highest string moves up first; variables may share the bytes of one string
gc:	ld hl, (STRTOP)
	ld (glim), hl
	ld (top), hl
1$:	ld hl, (STRP)
	ld (gbest), hl
	ld hl, #0
	ld (gd), hl
	ld (gold), hl
	call scan
	ld hl, (gd)
	ld a, h
	or l
	jr z, 3$
	ld c, (hl)
	ld b, #0
	ld de, (gbest)
	ld (glim), de
	ld hl, (top)
	or a
	sbc hl, bc
	ld (top), hl
	sbc hl, de
	add hl, de
	jr z, 1$
	push hl
	push de
	add hl, bc
	dec hl
	ex de, hl
	add hl, bc
	dec hl
	lddr
	pop hl
	ld (gold), hl
	pop hl
	ld (gbest), hl
	call scan
	jr 1$
3$:	ld hl, (top)
	ld (STRP), hl
	ret
; HL = room for A bytes
alloc:	ld c, a
	ld b, #0
	call 1$
	ret nc
	push bc
	call gc
	pop bc
	call 1$
	ret nc
	ld a, #14
	jp _error
1$:	ld hl, (STRP)
	ld de, (STRBOT)
	or a
	sbc hl, de
	sbc hl, bc
	ret c
	add hl, de
	ld (STRP), hl
	or a
	ret
; HL = the entry A of TEMPST; changes C
sstat::	ld c, a
	add a, a
	add a, c
	add a, #<SST
	ld l, a
	ld h, #>SST
	ret
; void push(void): the string in a, pushat: at HL, must wait
_push::	ld hl, #_a + 3
pushat:	ld a, (_sst_n)
	cp #10
	jp z, stbig
	ex de, hl
	call sstat
	ex de, hl
	ld a, (_sst_n)
	inc a
	ld (_sst_n), a
; three bytes from HL to DE
copy3:	ld bc, #3
	ldir
	ret
; HL = the last one that waits
spop::	ld hl, #_sst_n
	dec (hl)
	ld a, (hl)
	jr sstat
; HL = the address of the string at HL; changes A
strat:	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ret
; void newstr(u8 n): a = a string with room for A letters, HL = where. A string in the heap must be in TEMPST meanwhile
_newstr:: ld hl, #_a
	ld (hl), #2
	push af
	call alloc
	pop af
; a = the string at HL with A letters
setstr::	ld (_a + 3), a
	ld (_a + 4), hl
	ld a, #3
	ld (_a), a
	ret
; a = a copy of the text at HL that ends with 0
strnb::	push hl
	ld c, #-1
	xor a
1$:	inc c
	cp (hl)
	inc hl
	jr nz, 1$
	pop hl
	ld a, c
; a = a copy of A bytes at HL
mkstr::	push hl
	call _newstr
	ex de, hl
	ld a, (_a + 3)
	ld c, a
	ld b, #0
	pop hl
	or a
	ret z
	ldir
	ret
; a = the letter A
chr1:	push af
	ld a, #1
	call _newstr
	pop af
	ld (hl), a
	ret
; a = A times the letter C
strn:	push bc
	push af
	call _newstr
	pop af
	pop bc
	or a
	ret z
	ld b, a
1$:	ld (hl), c
	inc hl
	djnz 1$
	ret

; ---- variables ----
; COPY: is the next thing the name of an array and no text? A = 0: no
_arrname::
	CH
	sub #'A'
	cp #26
	ld a, #0
	ret nc
1$:	inc hl
	ld a, (hl)
	cp #'0'
	jr c, 2$
	cp #'Z' + 1
	jr c, 1$
2$:	sub #'$'
	ret z
	ld a, #1
	ret
; void room(u16 n); keeps BC
_room::	ld de, (STREND)
	add hl, de
	jr c, 1$
	ld de, #20
	add hl, de
	jr c, 1$
	ex de, hl
	ld hl, (_cs)
	or a
	sbc hl, de
	ret nc
1$:	ld a, #7
	jp _error
; fast.s reads the name and looks for it; here a new variable is made and the place in an array is found
_mkvar:: ld a, (_nt)
	ld de, (_nm)
; DE = the variable of the type A with the name DE
findnew:: push af
	push de
	call _findv
	pop bc
	pop hl
	ld a, d
	or e
	ret nz
	push hl
	push bc
	ld a, h
	and #15
	add a, #3
	ld c, a
	ld b, #0
	ld h, b
	ld l, c
	call _room
	ld hl, (STREND)
	ld d, h
	ld e, l
	add hl, bc
	ld (STREND), hl
	push bc
	ex de, hl
	ld bc, (ARYTAB)		; the arrays move up
	push hl
	or a
	sbc hl, bc
	ld b, h
	ld c, l
	pop hl
	ld a, b
	or c
	jr z, 1$
	dec hl
	dec de
	lddr
1$:	pop bc
	ld hl, (ARYTAB)
	push hl
	add hl, bc
	ld (ARYTAB), hl
	pop hl
	pop de
	pop af
	ld (hl), a
	inc hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	push hl
	and #15
	ld b, a
2$:	ld (hl), #0
	inc hl
	djnz 2$
	pop de
	ret
; u8 *findary(u8 t, u16 name) -> DE, 0 = there is none; Z = none
_findary::
	ld c, a
	ld hl, (ARYTAB)
1$:	push de
	ld de, (STREND)
	or a
	sbc hl, de
	add hl, de
	pop de
	jr nc, 3$
	push hl
	ld a, (hl)
	cp c
	jr nz, 2$
	inc hl
	ld a, (hl)
	cp e
	jr nz, 2$
	inc hl
	ld a, (hl)
	cp d
	jr nz, 2$
	pop de
	inc a			; (a name has a letter: NZ)
	ret
2$:	pop hl
	push de
	inc hl
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	add hl, de
	ld de, #-4
	add hl, de
	pop de
	jr 1$
3$:	ld de, #0
	xor a
	ret
; HL = HL * DE, carry = more than 65535
mul16:	ld b, h
	ld c, l
	ld hl, #0
	ld a, #16
1$:	add hl, hl
	ret c
	sla c
	rl b
	jr nc, 2$
	add hl, de
	ret c
2$:	dec a
	jr nz, 1$
	ret
sub9:	ld a, #9
	jp _error
; a new array of the type A with the name DE, C dimensions, their sizes at HL -> DE
newary::
	ld (art), a
	ld a, c
	ld (arn), a
	push de
	push hl
	ld b, c
	ex de, hl
	ld a, (art)
	ld l, a
	ld h, #0
1$:	push bc
	ld a, (de)
	inc de
	ld c, a
	ld a, (de)
	inc de
	ld b, a
	inc bc
	push de
	ld d, b
	ld e, c
	call mul16
	pop de
	pop bc
	jr c, sub9
	djnz 1$
	ld de, #32001
	or a
	sbc hl, de
	add hl, de
	ld a, #7
	jp nc, _error
	ld a, (arn)
	add a, a
	add a, #6
	ld e, a
	ld d, #0
	add hl, de
	push hl
	call _room
	pop bc
	ld hl, (STREND)
	ld (ofs), hl
	ld (hl), #0
	ld d, h
	ld e, l
	inc de
	push bc
	dec bc
	ldir
	ld (STREND), de
	pop bc
	pop hl			; the sizes
	pop de			; the name
	push hl
	ld hl, (ofs)
	ld a, (art)
	ld (hl), a
	inc hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld (hl), c
	inc hl
	ld (hl), b
	inc hl
	ld a, (arn)
	ld (hl), a
	ld b, a
	pop de
2$:	inc hl
	ld a, (de)
	inc de
	add a, #1
	ld (hl), a
	inc hl
	ld a, (de)
	inc de
	adc a, #0
	ld (hl), a
	djnz 2$
	ld de, (ofs)
	ret
; the numbers behind the name of an array -> HL, A = how many (up to 4)
_indexes::
	ex de, hl
	ld hl, (_tp)
	inc hl
	ld (_tp), hl
	ld c, #0
1$:	ld a, c
	cp #4
	jp z, sub9
	push bc
	push de
	call _evi
	bit 7, d
	jp nz, _fc
	pop hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	push hl
	HAVE COMMA
	pop de
	pop bc
	inc c
	or a
	jr nz, 1$
	push bc
	HAVE RP
	pop bc
	or a
	ld a, c
	ret nz
	push bc
	NEED 0x5D
	pop bc
	ld a, c
	ret
tens:	.dw 10, 10, 10, 10
_arrvar::
	ld a, (_nt)
	push af
	ld hl, (_nm)
	push hl
	ld hl, #-8
	add hl, sp
	ld sp, hl
	call _indexes
	ld b, a			; how many
	ld hl, #8
	add hl, sp
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	inc hl
	ld a, (hl)
	ld (_vt), a
	push bc
	push de
	call _findary
	pop hl
	pop bc
	jr nz, 1$
	push bc
	ex de, hl
	ld c, b
	ld a, (_vt)
	ld hl, #tens
	call newary
	pop bc
1$:	ld hl, #5		; DE = the array
	add hl, de
	ld a, (hl)
	cp b
	jp nz, sub9
	ld c, b
	ld b, #0
	add hl, bc
	add hl, bc
	ex de, hl		; DE = the last byte of its sizes, HL = of the numbers
	ld hl, #-1
	add hl, sp
	add hl, bc
	add hl, bc
	push de
	push hl
	ld hl, #0
	ld (ofs), hl
	pop hl
	ld b, c
2$:	push bc
	ld b, (hl)
	dec hl
	ld c, (hl)
	dec hl
	ex de, hl
	push de
	ld d, (hl)
	dec hl
	ld e, (hl)
	dec hl
	push hl
	ld h, b
	ld l, c
	or a
	sbc hl, de
	jp nc, sub9
	ld hl, (ofs)
	ld a, h
	or l
	jr z, 3$
	push bc
	call mul16
	pop bc
3$:	add hl, bc
	ld (ofs), hl
	pop de
	pop hl
	pop bc
	djnz 2$
	pop de
	inc de
	ld a, (_vt)
	ld hl, (ofs)
	ld b, h
	ld c, l
	add hl, hl
	cp #2
	jr z, 5$
	cp #3
	jr z, 4$
	add hl, hl
	cp #4
	jr z, 5$
	add hl, hl
	jr 5$
4$:	add hl, bc
5$:	add hl, de
	ex de, hl
	ld hl, #12
	add hl, sp
	ld sp, hl
	ret
; a = the variable at HL of the type A. A whole number in a variable for fractions stays an int: 0, FF, then the int (a number whose first byte is 0 is
; zero); VARPTR makes it decimal
loada::	cp #3
	jr z, 5$
	jr c, 4$
	ld b, a
	ld a, (hl)
	or a
	jr nz, 1$
	inc hl
	ld a, (hl)
	inc hl
	inc a
	jr z, 4$
	ld hl, #0
	jp _seti
1$:	ld a, b
	ld (_a), a
	cp #8
	jp z, _dacset
	ld de, #DAC
	ld bc, #4
	ldir
	xor a
	ld b, #4
3$:	ld (de), a
	inc de
	djnz 3$
	ret
4$:	ld e, (hl)
	inc hl
	ld d, (hl)
	ex de, hl
	jp _seti
5$:	ld (_a), a
	ld de, #_a + 3
	jp copy3
; the variable at HL of the type A = a
storea:: cp #3
	jr z, 3$
	jr nc, 1$
	push hl
	call _toint
	ld de, (_a + 3)
	pop hl
	ld (hl), e
	inc hl
	ld (hl), d
	ret
1$:	ld c, a
	ld a, (_a)
	cp #2
	jr nz, 2$
	ld de, (_a + 3)
	ld (hl), #0
	inc hl
	ld (hl), #0xFF
	inc hl
	ld (hl), e
	inc hl
	ld (hl), d
	ret
2$:	cp #3
	jp z, tmis
	ld a, c
	cp #8
	jp z, _dacget
	push hl
	call _dsng
	pop de
	ld hl, #DAC
	ld bc, #4
	ldir
	ret
3$:	push hl
	call chkstr
	ld a, (_a + 3)
	or a
	jr z, 4$
	ld hl, (_a + 4)		; a part of a record or of a direct line: they change
	ld de, (STRTOP)
	sbc hl, de
	add hl, de
	call nc, mkstr
4$:	pop de
	ld hl, #_a + 3
	jp copy3

; ---- functions ----
_par::	NEED LP
	call _ex
	NEED RP
	ret
; a digit behind USR, DEF USR; 0 = there is none
_optdigit::
	CH
	sub #0x11
	cp #10
	jr nc, 1$
	inc hl
	ld (_tp), hl
	ret
1$:	xor a
	ret
; HEX$, OCT$, BIN$: A bits for a digit
fhex:	ld b, #4
	jr digits
foct:	ld b, #3
	jr digits
fbin:	ld b, #1
digits:	push bc
	NEED LP
	call _evu
	push de
	NEED RP
	pop hl
	pop bc
	ld de, #NB + 17
	xor a
	ld (de), a
1$:	push bc
	xor a
2$:	srl h
	rr l
	rra
	djnz 2$
	pop bc
	push bc
3$:	rlca
	djnz 3$
	pop bc
	cp #10
	jr c, 4$
	add a, #7
4$:	add a, #'0'
	dec de
	ld (de), a
	ld a, h
	or l
	jr nz, 1$
	ex de, hl
	jp strnb
inkey:	BIO 0x9C
	ld a, (_raf)
	and #0x40
	jr z, 1$
	ld hl, #_zero
	xor a
	jp setstr
1$:	BIO 0x9F
	jp chr1
; LEFT$, RIGHT$, MID$
parts:	push af
	NEED LP
	call _evs
	call _push
	NEED COMMA
	call _evb
	ld e, a
	pop af
	push af
	push de
	cp #0x83
	jr nz, 1$
	ld a, e
	or a
	jp z, _fc
	HAVE COMMA
	ld a, #255
	call nz, _evb
	pop de
	ld d, a
	push de
1$:	NEED RP
	call spop
	pop de			; E = the number, D = the third one of MID$
	ld c, d
	pop af
	ld b, (hl)		; the part begins at D and has B letters
	ld d, #0
	cp #0x82
	ld a, b
	jr z, 2$
	jr nc, 3$
	cp e
	jr c, 5$
	ld b, e
	jr 5$
2$:	sub e
	jr c, 5$
	ld d, a
	ld b, e
	jr 5$
3$:	cp e
	jr nc, 4$
	ld b, d
	jr 5$
4$:	dec e
	ld d, e
	sub e
	ld b, a
	ld a, c
	cp b
	jr nc, 5$
	ld b, c
; a part of a literal shares its bytes, a part of a string in the heap is copied. The whole stays on the stack meanwhile: gc must not see a string inside of another
5$:	call strat
	ld a, b
	or a
	jr z, 7$
	push de
	ld de, (STRP)
	sbc hl, de
	add hl, de
	jr c, 6$
	ld de, (STRTOP)
	or a
	sbc hl, de
	add hl, de
	jr nc, 6$
	ld hl, #_sst_n
	inc (hl)
	push bc
	ld a, b
	call _newstr
	push hl
	call spop
	call strat
	pop de
	pop bc
	ld c, b
	pop af
	ld b, #0
	push bc
	ld c, a
	add hl, bc
	pop bc
	ldir
	ret
6$:	pop de
7$:	ld e, d
	ld d, #0
	add hl, de
	ld a, b
	jp setstr
; void func(A)
func:	cp #0x81
	jp c, _syn
	cp #0x84
	jp c, parts
	cp #0x9B
	jp z, fhex
	cp #0x9A
	jp z, foct
	cp #0x9D
	jp z, fbin
	push af
	call _par
	pop af
	cp #0xB1
	jp nc, _syn
	ld c, a
	sub #0x87
	cp #8
	jr nc, 1$
	push bc
	call _toflt
	call todbl
	pop bc
1$:	ld a, c
	sub #0x84
	add a, a
	ld e, a
	ld d, #0
	ld hl, #funcs
	add hl, de
	ld e, (hl)
	inc hl
	ld d, (hl)
	push de
	ld hl, (_a + 3)		; HL = the int or the length, A = the type, Z = a string, C = the function
	ld a, (_a)
	cp #3
	ret
funcs:	.dw fsgn, fint, fabs, _dsqr, _drnd, _dsin, _dlog, _dexp, _dcos, _dtan, _datn, ffre, finp, fpos, flen, fstr, fval, fasc, fchr, fpeek, fvpeek, fspace, _syn, _syn
	.dw flpos, _syn, _toint, fcsng, fcdbl, ffix, fstick, fstrig, fpdl, fpad, ffile, ffile, fcv, fcv, fcv, ffile, ffile, ffile, fmk, fmk, fmk
ffile:	ld a, c
	jp _fnum
fsgn:	jr nc, 1$
	ld a, h
	or l
	jr z, 3$
	ld a, h
	jr 2$
1$:	call _toflt
	ld a, (DAC)
	or a
3$:	jp z, seta
2$:	rlca
	sbc a, a
	ld h, a
	or #1
	ld l, a
	jp _seti
fint:	ret c
	call _toflt
	ld a, (DAC)
	push af
	call _dfix
	pop bc
	or a
	jp z, shrink
	bit 7, b
	jp z, shrink
	ld hl, #one
	call _argset
	call _dsub
	jp shrink
one:	.db 0x41, 0x10, 0, 0, 0, 0, 0, 0
ffix:	ret c
	call _toflt
	call _dfix
	jp shrink
fabs:	jr nc, 1$
	bit 7, h
	ret z
	ex de, hl
	call neg16
	ex de, hl
	bit 7, h
	jp z, _seti
1$:	call _toflt
	ld hl, #DAC
	res 7, (hl)
	ret
ffre:	jr z, 1$
	ld hl, (_cs)
	ld de, (STREND)
	jr 2$
1$:	call gc
	ld hl, (STRP)
	ld de, (STRBOT)
2$:	or a
	sbc hl, de
	jp _setu
finp:	call _toint
	ld a, (_a + 3)
	ld c, a
	in a, (c)
	jp seta
flpos:	ld a, (0xF415)
	jp seta
fpos:	ld a, (TTY)
	jp seta
flen:	jp nz, tmis
	ld a, l
	jp seta
fstr:	jp z, tmis
	call _numstr
	ld hl, #NB
	jp strnb
fval:	jp nz, tmis
	ld e, l
	ld d, #0
	ld hl, (_a + 4)
	ex de, hl
	add hl, de
	ex de, hl
	jp _val
fasc:	jp nz, tmis
	ld a, l
	or a
	jp z, _fc
	ld hl, (_a + 4)
	ld a, (hl)
	jp seta
fcsng:	call _toflt
	call _dsng
	ld a, #4
	ld (_a), a
	ret
fcdbl:	call _toflt
	jp todbl
fpeek:	call addr
	ex de, hl
	ld a, h
	cp #0x40
	jr c, 2$
	cp #0xF6
	jr nz, 1$
	ld a, l
	cp #0x66
	jr nz, 1$
	ld a, (_tp)		; CONTXT: a place in the text; programs know an MSX by it
	jp seta
1$:	ld a, h
	cp #0xFB
	jr nz, 3$
	ld a, l
	cp #0x3F
	jr nz, 3$
	ld hl, #0xFF53		; MUSICF
3$:	ld a, (hl)
	jp seta
2$:	call _slot0
	jp seta
fvpeek:	call addr
	ex de, hl
	call _vchk
	call _vget
	jp seta
; CVI, CVS, CVD, MKI$, MKS$, MKD$: 1, 2, 3 -> 2, 4, 8 bytes
bytes:	ld b, a
	ld a, #1
1$:	add a, a
	djnz 1$
	ret
fcv:	jp nz, tmis
	ld a, c
	sub #0xA7
	call bytes
	ld e, a
	ld a, l
	cp e
	jp c, _fc
	ld a, e
	ld hl, (_a + 4)
	jp loada
fmk:	ld a, c
	sub #0xAD
	call bytes
	push af
	cp #3
	call nc, _toflt
	pop af
	push af
	ld hl, #NB
	call storea
	pop af
	ld hl, #NB
	jp mkstr
; A = the argument, 0 to 255
byte:	call _toint
	ld hl, (_a + 3)
	ld a, h
	or a
	ld a, l
	ret z
	jp _fc
; less than B
below:	push bc
	call byte
	pop bc
	cp b
	ret c
	jp _fc
fchr:	call byte
	jp chr1
fspace:	call byte
	ld c, #' '
	jp strn
fstick:	ld b, #3
	call below
	BIO 0xD5
	jp seta
fstrig:	ld b, #5
	call below
	BIO 0xD8
; a = -1, when A is not 0
bool:	neg
	sbc a, a
	ld h, a
	ld l, a
	jp _seti
fpdl:	ld b, #13
	call below
	or a
	jp z, _fc
	call ver
	cp #3
	ld a, #0
	jr nc, 1$
	dec a
1$:	jp seta
fpad:	call ver
	ld b, #8
	jr z, 1$
	ld b, #20
1$:	call below
	push af
	BIO 0xDB
	pop bc
	ld c, a
	ld a, b
	and #3
	dec a
	cp #2
	ld a, c
	jr nc, bool
	jp seta

; FN: the old values of its variables lie on the stack, those of strings in TEMPST: gc must see them
fn:	call _parsename
	ld a, (_nt)
	push af
	rlca
	rlca
	rlca
	rlca
	or #2
	ld de, (_nm)
	call _findv
	ld a, d
	or e
	ld a, #18
	jp z, _error
	ex de, hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, (_tp)
	ld (_tp), de
	push hl			; the text behind FN, how many variables
	ld b, #0
	push bc
	HAVE LP
	jp z, 5$
1$:	pop bc
	push bc
	ld a, b
	cp #3
	jp z, _syn
	ld a, #1
	call _var
	pop bc
	pop hl
	push de
	ld a, (_vt)
	ld c, a
	push bc
	ld de, (_tp)
	ld (_tp), hl
	push de
	ld a, b
	or a
	ld a, #LP
	jr z, 2$
	ld a, #COMMA
2$:	call _need
	call _ex
	pop hl
	ld de, (_tp)
	ld (_tp), hl
	ld (fsave), de
	pop bc
	pop hl
	ld (fvp), hl
	ld (fnb), bc
	ld a, c
	cp #3
	jr nz, 3$
	call pushat
	jr 4$
3$:	srl a
	ld b, a
30$:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	push de
	djnz 30$
4$:	ld hl, (fvp)
	push hl
	ld a, (fnb)
	push af
	call storea
	ld hl, (fsave)
	push hl
	ld a, (fnb + 1)
	inc a
	ld b, a
	push bc
	HAVE COMMA
	jr nz, 1$
	NEED RP
	pop bc
	pop hl
	ld de, (_tp)
	ld (_tp), hl
	push de
	push bc
	NEED RP
	pop bc
	pop de
	ld hl, (_tp)
	ld (_tp), de
	push hl
	push bc
5$:	NEED EQ
	call _ex
	pop bc
	ld a, b
	ld (fnb), a
	pop hl
	ld (fsave), hl
6$:	ld hl, #fnb
	ld a, (hl)
	or a
	jr z, 9$
	dec (hl)
	pop af
	pop hl
	cp #3
	jr z, 8$
	ld c, a
	ld b, #0
	add hl, bc
	srl a
	ld b, a
7$:	pop de
	dec hl
	ld (hl), d
	dec hl
	ld (hl), e
	djnz 7$
	jr 6$
8$:	push hl
	call spop
	pop de
	call copy3
	jr 6$
9$:	ld hl, (fsave)
	ld (_tp), hl
	pop af
	cp #3
	jp c, _toint
	jp z, chkstr
	ld b, a
	ld a, (_a)
	cp #3
	jp z, tmis
	ret c
	bit 2, b
	jp nz, _dsng
	ret
usr:	call _optdigit
	push af
	call _par
	ld a, (_a)
	ld (VALTYP), a		; the number is in DAC already
	cp #3
	jr nz, 1$
	call _push		; in TEMPST, as in the original: programs look for it at F67Ah
	call spop
	ld (0xF7F8), hl
1$:	pop af
	add a, a
	add a, #0x9A		; USRTAB
	ld l, a
	ld h, #0xF3
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	ld de, #0x4018
	or a
	sbc hl, de
	jp z, _fc
	add hl, de
	ld de, (_tp)
	push de
	call _ucall
	pop hl			; the program may have read a text of its own with our entries
	ld (_tp), hl
	ld a, (VALTYP)
	cp #3
	jr nz, 2$
	ld hl, (0xF7F8)
	jp loada
2$:	ld (_a), a
	cp #4
	ret nz
clrdac::	ld hl, #0
	ld (DAC + 4), hl
	ld (DAC + 6), hl
	ret

; void prim2(u8 c): what prim of fast.s leaves to us: everything but whole numbers and variables; tp is behind c
_prim2::
	ld hl, (_tp)
	cp #'.'
	jp z, pnum
	call isdig
	jp c, pnum
	ld c, a
	sub #'a'		; DRAW "r=a(i);"
	cp #26
	ld a, c
	jr nc, 1$
	dec hl
	ld (_tp), hl
	xor a
	call _var
	ex de, hl
	ld a, (_vt)
	jp loada
1$:	ld hl, #prims
	ld bc, #nprims
	cpir
	jp nz, _syn
	ld hl, #primat
	add hl, bc
	add hl, bc
	ld e, (hl)
	inc hl
	ld d, (hl)
	push de
	ld hl, (_tp)
	ret
prims:	.db 0x22, 0xFF, 0x1D, 0x28, 0xF2, 0x1F, 0xEC, 0xCB, 0xDE, 0xED, 0x0C, 0x0B, 0x0E, 0xE0, 0xE3, 0xDD, 0xE1, 0xE2, 0xE8, 0xF1, 0xC7, 0xC1, 0x85, 0xE5, 0xC9, 0xC8, 0xE7, 0x26, 0xEA, 0xE9, 0x3A, 0
nprims	= . - prims
primat:	.dw pend, pend, _fc, pdski, pval, _varptr, _vdpget, _base, _instr, _inputs, pplay, _getsprite, pplus, pcsr, perr, perl, usr, pstr, pnot, pset
	.dw pint, pint, ppoint, fn, ptime, inkey, pdbl, pminus, ppar, psng, pfunc, ptext
pnum:	push hl			; SET PAGE1,1: behind a name digits stay digits
	dec hl
1$:	inc hl
	ld a, (hl)
	cp #'.'
	jr z, 1$
	cp #' '
	jr z, 1$
	call isdig
	jr c, 1$
	ex de, hl
	pop hl
pval2:	dec hl
	call _val
	ld (_tp), de
	ret
pval:	ld de, #0xFFFF		; &B; &H and &O in a text that machine code reads with our entries
	jr pval2
ptext:	ld d, h
	ld e, l
	ld b, #0
1$:	ld a, (hl)
	or a
	jr z, 3$
	cp #0x22
	jr z, 2$
	inc hl
	inc b
	jr 1$
2$:	inc hl
3$:	ld (_tp), hl
	ex de, hl
	ld a, b
	jp setstr
pfunc:	ld a, (hl)
	inc hl
	ld (_tp), hl
	jp func
ppar:	call _ex
	NEED RP
	ret
pint:	ld a, #2
	jr const
psng:	ld a, #4
	jr const
pdbl:	ld a, #8
const:	push hl
	ld c, a
	ld b, #0
	add hl, bc
	ld (_tp), hl
	pop hl
	jp loada
pset:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (_tp), hl
	ex de, hl
	jp _setu
pend:	dec hl
	ld (_tp), hl
	ld a, #24
	jp _error
pdski:	xor a
	jp _dski
pplus:	ld a, #12
	jp _ev
pminus:	ld a, #12
	call _ev
	ld a, (_a)
	cp #2
	jr nz, 1$
	ld de, (_a + 3)
	call neg16
	ld (_a + 3), de
	ld hl, #0x8000
	or a
	sbc hl, de
	ret nz
1$:	call _toflt
	jp _dneg
pnot:	ld a, #7
	call _ev
	call _toint
	ld hl, (_a + 3)
	ld a, l
	cpl
	ld l, a
	ld a, h
	cpl
	ld h, a
	jp _seti
perl:	ld hl, (0xF6B3)
	jp _setu
perr:	ld a, (0xF414)
	jp seta
ptime:	ld hl, (0xFC9E)
	jp _setu
pcsr:	ld a, (CSRY)
	dec a
	jp seta
pplay:	call parb
	cp #4
	jp nc, _fc
	or a
	jr z, 2$
	cp #3
	jr nz, 1$
	inc a
1$:	ld hl, #0xFF53
	and (hl)
	jp bool
2$:	ld a, (0xFF52)
	jp bool
ppoint:	ld hl, (GX)
	push hl
	ld hl, (GY)
	push hl
	call _xy
	ld hl, (GX)
	ld de, (GY)
	pop bc
	ld (GY), bc
	pop bc
	ld (GX), bc
	call _point
	ex de, hl
	jp _seti
pstr:	NEED LP
	EVB
	push af
	NEED COMMA
	call _ex
	ld a, (_a)
	cp #3
	jr nz, 1$
	ld a, (_a + 3)
	or a
	jp z, _fc
	ld hl, (_a + 4)
	ld a, (hl)
	jr 2$
1$:	call _toint
	ld a, (_a + 3)
2$:	push af
	NEED RP
	pop bc
	pop af
	ld c, b
	jp strn

; ---- operators ----
; void evop(u8 p), for ev of fast.s: the operator at tp with the rank p; to its left is a string or a number that is not whole
_evop::	ld hl, (_tp)
	ld c, (hl)
	ld b, #0		; what is asked: 1 = more, 2 = the same, 4 = less
	push af
	cp #7
	jr nz, 2$
1$:	CH
	sub #0xEE
	cp #3
	jr nc, 3$
	inc a
	cp #3
	jr nz, 11$
	inc a
11$:	or b
	ld b, a
2$:	inc hl
	ld (_tp), hl
	inc b
	dec b
	jr nz, 1$
3$:	pop af
	inc a
	push bc
	ld e, a
	ld a, (_a)
	cp #3
	jr z, strop
	ld hl, (DAC + 2)
	jr c, 5$
	ld hl, (DAC)
	push hl
	ld hl, (DAC + 2)
	push hl
	ld hl, (DAC + 4)
	push hl
	ld hl, (DAC + 6)
	push hl
	ld a, e
	call _ev
	pop hl
	ld (ll + 6), hl
	pop hl
	ld (ll + 4), hl
	pop hl
	ld (ll + 2), hl
	pop hl
	ld (ll), hl
	ld a, #8
	jr 6$
5$:	push hl
	ld a, e
	call _ev
	pop hl
	ld (ll + 2), hl
	ld a, #2
6$:	ld (llt), a
	pop bc
	jp arith
strop:	push de
	call _push
	pop de
	ld a, e
	call _ev
	call chkstr
	pop bc
	ld a, b
	or a
	jr z, 7$
	push bc
	call spop
	ld c, (hl)		; the letters of the left one, B: of the right one
	call strat
	ld de, (_a + 4)
	ld a, (_a + 3)
	ld b, a
1$:	ld a, c
	or a
	jr z, 3$
	ld a, b
	or a
	jr z, 4$
	dec b
	dec c
	ld a, (de)
	cp (hl)
	inc hl
	inc de
	jr z, 1$
	jr c, 4$
2$:	ld a, #4
	jr 5$
3$:	ld a, b
	or a
	jr nz, 2$
	ld a, #2
	jr 5$
4$:	ld a, #1
5$:	pop bc
	and b
	jp bool
7$:	ld a, c
	cp #0xF1
	jp nz, tmis
	call _push
	ld a, (_sst_n)
	sub #2
	call sstat
	ld a, (hl)
	inc hl
	inc hl
	inc hl
	add a, (hl)
	ld b, a
	ld a, #15
	jp c, _error
	ld a, b
	call _newstr
	ex de, hl
	ld hl, #_sst_n
	dec (hl)
	dec (hl)
	ld a, (hl)
	call sstat
	call 8$
	inc hl
	inc hl
	inc hl
8$:	push hl
	ld c, (hl)
	ld b, #0
	call strat
	ld a, c
	or a
	jr z, 9$
	ldir
9$:	pop hl
	ret
; void mixi(void): the whole number ax to the left, the operator ac, the comparison ar
_mixi::	ld hl, (_ax)
	ld (ll + 2), hl
	ld a, #2
	ld (llt), a
	ld bc, (_ac)
; ll and a, the operator C, the comparison B
arith:	ld a, (_a)
	cp #3
	jp z, tmis
	ld a, c
	cp #0xF6
	jp nc, logic
	push bc
	cp #0xF3
	jr nz, 2$
	ld a, (_a)
	ld hl, #llt
	or (hl)
	cp #2
	jr nz, 2$
	ld hl, (ll + 2)		; two small ones
	ld de, #181
	add hl, de
	ld de, #363
	or a
	sbc hl, de
	jr nc, 2$
	ld hl, (_a + 3)
	ld de, #180
	add hl, de
	ld de, #361
	or a
	sbc hl, de
	jr nc, 2$
	pop bc
	ld a, (_a + 4)
	rlca
	ld a, (_a + 3)
	ld de, (ll + 2)
	jr nc, 1$
	neg
	push af
	call neg16
	pop af
1$:	call mul8
	jp _seti
2$:	call _toflt
	call _dac2arg
	ld hl, (ll + 2)
	ld a, (llt)
	cp #2
	jr nz, 3$
	call _itod
	jr 4$
3$:	ld hl, #ll
	call _dacset
4$:	pop bc
	ld a, b
	or a
	jr z, 7$
	push bc
	call _dcmp
	pop bc
	or a
	ld c, #2
	jr z, 5$
	rlca
	ld c, #4
	jr c, 5$
	ld c, #1
5$:	ld a, c
	and b
	jp bool
7$:	ld a, #8
	ld (_a), a
	ld a, c
	sub #0xF1
	jp z, _dadd
	dec a
	jp z, _dsub
	dec a
	jp z, _dmul
	dec a
	jp z, _ddiv
	jp _dpow
logic:	push bc
	call _toint
	ld hl, (_a + 3)
	push hl
	ld hl, (ll + 2)
	ld a, (llt)
	cp #2
	jr z, 1$
	ld hl, #ll
	call _dacset
	call todbl
	call _toint
	ld hl, (_a + 3)
1$:	pop de
	pop bc
	ld a, c
	sub #0xF6
	cp #5
	jr nc, 5$
	ld c, a			; 0 AND, 1 OR, 2 XOR, 3 EQV, 4 IMP
	ld a, l
	ld b, e
	call 2$
	ld l, a
	ld a, h
	ld b, d
	call 2$
	ld h, a
	jp _seti
2$:	bit 2, c
	jr nz, 4$
	bit 1, c
	jr nz, 3$
	bit 0, c
	jr nz, 41$
	and b
	ret
3$:	xor b
	bit 0, c
	ret z
	cpl
	ret
4$:	cpl
41$:	or b
	ret
; MOD and the division of whole numbers
5$:	ld a, d
	or e
	ld a, #11
	jp z, _error
	push bc
	ld a, h
	push af
	xor d
	push af
	bit 7, d
	call nz, neg16
	ex de, hl
	bit 7, d
	call nz, neg16
	ld b, d
	ld c, e
	ex de, hl
	call div16
	ex de, hl
	pop hl			; H, L = the signs of the result and of the rest
	pop af
	ld l, a
	ex (sp), hl
	ld a, l
	pop hl
	cp #0xFB
	ld a, l
	jr z, 9$
	ld a, h
	ld d, b
	ld e, c
9$:	rlca
	call c, neg16
	ex de, hl
	jp _seti
