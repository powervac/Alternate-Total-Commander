; The direct mode: the editor of the screen, lines that are stored in the program, LIST, DELETE, AUTO, RENUM, MERGE
	.module edit
	.globl ten16, _tp, _ln, _st, _cs, _zero, _fend, _onlytext, _raf, _ra, _rbc, _rde, _rhl
	.globl _bios, _chge, _out, _outs, _nl, _ch, _have, _syn, _fc, _error, _line, _bare, _skiptok, _crunch, _listline, _room, _layout, _clearvars, _closeall
	.globl _finsel, _fgetc_, _close0, _loadprog, _setu, _numstr, _dline, isdig, bio
LINLEN	= 0xF3B0
CSRY	= 0xF3DC		; and CSRX
SCRMOD	= 0xFCAF
INTFLG	= 0xFC9B
INS	= 0xFCAA		; CSTYLE: the flat cursor = insert
LT	= 0xFBB1		; LINTTB: 0 = the text of this row (1-24) goes on in the next one
FY	= 0xFBCA		; FSTPOS: where INPUT has begun, row and column. A line that starts there has the text before it left out, even when the cursor was in it
EDX	= 0xFF83		; the place that the editor looks at, and EDY behind it
EDY	= 0xFF84
LINWRK	= 0xFC18
LBUF	= 0xF55E
NB	= 0xF7C5
VARTAB	= 0xF6C2
ARYTAB	= 0xF6C4
STREND	= 0xF6C6
PROG	= 0xF676		; TXTTAB: programs move the text by it
DBEND	= 0xFAF5
; places that only the original BASIC uses (AUTLIN to OLDLIN)
RN	= 0xF6AB
RS	= 0xF6AD
ROLD	= 0xF6AF
LAST	= 0xF6B5
INB	= 0xF6B9
INL	= 0xF6BB
LINKED	= 0xFF5D
CONTP	= 0xFF5E
AUTOMODE = 0xFF76
AUTONUM	= 0xFF77
AUTOSTEP = 0xFF79
LLO	= 0xFF7B
LHI	= 0xFF7D
CLIMIT	= 0xFF7F
	.area _DATA5
lon:	.ds 1
lerr:	.ds 1
	.area _CODE

; a function of the BIOS below 100h, its address is the byte behind the call. Registers as there; no flags come back
bio::	ld (_rhl), hl
	ld (_rde), de
	ld (_rbc), bc
	ld (_ra), a
	pop hl
	ld a, (hl)
	inc hl
	push hl
	ld l, a
	ld h, #0
	call _bios
	ld a, (_raf + 1)
	ld bc, (_rbc)
	ld de, (_rde)
	ld hl, (_rhl)
	ret

; ---- the editor ----
cursor:	push af
	ld a, #27
	call _out
	pop af
	call _out
	ld a, #'5'
	jp _out
; the last row for text, above the function keys: CRTCNT and CNSDFG (FFh)
rows::	push hl
	ld hl, #0xF3B1
	ld a, (0xF3DE)
	add a, (hl)
	pop hl
	ret
; u16 place(u8 r, u8 c): the address of a place on the text screen
_place::
	ld e, l
	ld c, a
	ld a, (LINLEN)
	ld b, a
	ld hl, #32
	ld a, (SCRMOD)
	or a
	jr nz, 1$
	ld l, #40
	ld a, b
	cp #41
	jr c, 1$
	ld l, #80
1$:	ld a, l
	sub b
	inc a
	srl a
	add a, e
	dec a
	ex de, hl
	ld l, a
	ld h, #0
	ld b, c
	jr 3$
2$:	add hl, de
3$:	djnz 2$
	ld de, (0xF922)
	add hl, de
	ex de, hl
	ret
rdxy:	call atxy
rd:	call bio
	.db 0x4A
	ret
wrxy:	push af
	call atxy
	pop af
wr:	call bio
	.db 0x4D
	ret
atxy:	ld hl, (EDX)
	ld a, h
	call _place
	ex de, hl
	ret
; A = LINTTB of row A
lt:	push hl
	ld hl, #LT
	add a, l
	ld l, a
	ld a, (hl)
	pop hl
	or a
	ret
; one place on; Z = this was the last of the line
step:	ld hl, (EDX)
	ld a, (LINLEN)
	cp l
	jr z, 1$
	jr c, 1$
	inc l
	jr 2$
1$:	ld a, h
	call lt
	jr nz, 3$
	call rows
	cp h
	jr z, 3$
	jr c, 3$
	inc h
	ld l, #1
2$:	ld (EDX), hl
	ld a, h
	or a
	ret
3$:	xor a
	ret
delchar:
	call atxy
	push hl
	call step
	jr z, 1$
	call rdxy
	pop hl
	call wr
	jr delchar
1$:	pop hl
	ld a, #' '
	jr wr
inschar:
	ld c, #' '
1$:	push bc
	call rdxy
	pop bc
	ld b, a
	ld a, c
	push bc
	call wr
	call step
	pop bc
	ld c, b
	jr nz, 1$
	ld a, c
	cp #' '
	ret z
	push bc
	call rows
	ld hl, (EDX)
	cp h
	jr z, 2$
	jr c, 2$
	inc h
	ld (EDX), hl
	ld a, h
	call openrow
	jr 3$
2$:	ld hl, (CSRY)		; at the last row the screen moves up
	push hl
	ld hl, #FY
	dec (hl)
	ld a, (EDY)
	ld (CSRY), a
	ld a, #10
	call _out
	pop hl
	dec l
	ld (CSRY), hl
3$:	ld a, (EDY)
	ld hl, #LT - 1
	add a, l
	ld l, a
	ld (hl), #0
	ld a, (EDY)
	ld l, #1
	call _place
	ex de, hl
	pop bc
	ld a, c
	jp wr
; a new row A between two others
openrow:
	ld d, a
	call rows
	ld e, a
1$:	ld a, d
	cp e
	jr nc, 5$
	push de
	ld c, #1
2$:	ld a, (LINLEN)		; the room there has 40 places
	sub c
	inc a
	cp #41
	jr c, 3$
	ld a, #40
3$:	ld b, a
	push bc
	push de
	ld a, e
	dec a
	call 6$
	ex de, hl
	ld de, #LINWRK
	call bio
	.db 0x59
	pop de
	pop bc
	push bc
	push de
	ld a, e
	call 6$
	ld hl, #LINWRK
	call bio
	.db 0x5C
	pop de
	pop bc
	ld a, c
	add a, #40
	ld c, a
	ld a, (LINLEN)
	cp c
	jr nc, 2$
	ld hl, #LT - 1
	ld d, #0
	add hl, de
	ld a, (hl)
	inc hl
	ld (hl), a
	pop de
	dec e
	jr 1$
5$:	ld a, d
	ld hl, #LT
	add a, l
	ld l, a
	ld (hl), #1
	ld a, d
	ld l, #1
	call _place
	ex de, hl
	ld bc, (LINLEN)
	ld b, #0
	ld a, #' '
	call bio
	.db 0x56
	ret
6$:	push bc			; row A, column C -> DE; BC = B
	ld l, c
	call _place
	pop bc
	ld c, b
	ld b, #0
	ret

; u8 key(void): waits for a key with the cursor on; CTRL+STOP is 3
_key::	ld a, #'y'
	call cursor
	ld a, (0xFDC2)
	cp #0xC9
	jr z, 1$
	ld hl, #_chge		; a program gives the letters
	call _bios
	ld a, (_raf + 1)
	or a
	ret nz
1$:	ld a, (INTFLG)
	cp #3
	jr z, 2$
	call bio
	.db 0x9C
	or a
	jr z, 1$
	call bio
	.db 0x9F
2$:	push af
	ld a, #'x'
	call cursor
	pop af
	ret
; to the start of this line
start:	ld hl, (EDX)
	ld a, (FY)
	cp h
	ld a, (FY + 1)
	jr z, 2$
	dec h
	jr z, 1$
	ld a, h
	call lt
	jr nz, 1$
	ld (EDX), hl
	jr start
1$:	inc h
	ld a, #1
2$:	ld l, a
	ld (EDX), hl
	ret
setcsr:	ld hl, (EDX)
	ld a, h
	ld h, l
	ld l, a
	ld (CSRY), hl
	ret
; u8 editline(u8 first): a line from the screen into BUF -> 0 when CTRL+STOP was pressed. first: from the cursor on, for INPUT
_editline::
	ld hl, (CSRY)
	or a
	jr nz, 1$
	ld l, a
1$:	ld (FY), hl
	xor a
	ld (INS), a
nextkey: call _key
	ld hl, (CSRY)
	ld d, l
	ld e, h
	ld (EDX), de
	cp #3
	jp z, 20$
	cp #13
	jp z, 20$
	ld hl, #nextkey
	push hl
	cp #18
	jr nz, 2$
	ld hl, #INS
	ld a, (hl)
	sub #1
	sbc a, a
	and #1
	ld (hl), a
	ret
2$:	cp #8
	jr nz, 4$
	ld a, e
	dec a
	jr nz, 3$
	dec d
	ret z
	ld a, d
	call lt
	ret nz
	ld a, (LINLEN)
3$:	ld e, a
	ld (EDX), de
	call setcsr
	jp delchar
4$:	cp #127
	jp z, delchar
	cp #21
	jr nz, 5$
	call start
	call setcsr
	jr 6$
5$:	cp #5
	jr nz, 7$
6$:	ld a, #' '
	call wrxy
	call step
	jr nz, 6$
	ret
7$:	cp #14
	jr nz, 11$
8$:	call step
	jr nz, 8$
9$:	ld a, (EDX)
	dec a
	jr z, 10$
	call rdxy
	cp #' '
	jr nz, 10$
	ld hl, #EDX
	dec (hl)
	jr 9$
10$:	ld a, (LINLEN)
	ld hl, #EDX
	cp (hl)
	jp z, setcsr
	call rdxy
	cp #' '
	jp z, setcsr
	ld hl, #EDX
	inc (hl)
	jp setcsr
11$:	cp #2
	ret z
	cp #6
	ret z
	cp #24
	ret z
	cp #27
	ret z
	cp #32
	jr c, 12$
	push af
	ld a, (INS)
	or a
	call nz, inschar
	pop af
	jr 13$
12$:	cp #1
	jr z, 13$
	ld hl, #INS
	ld (hl), #0
13$:	push af
	call _out
	pop bc
	ld a, (EDY)
	ld hl, #CSRY
	cp (hl)
	ret nz
	ld c, a
	call rows
	cp c
	ret nz
	ld a, b
	cp #10
	jr z, 14$
	cp #32
	ret c
	ld a, (CSRY + 1)
	ld hl, #EDX
	cp (hl)
	ret nc
14$:	ld hl, #FY		; the screen has moved up
	dec (hl)
	ret
20$:	push af
	call start
	ld hl, #LBUF
21$:	ld a, (EDY)
	ld (CSRY), a
	push hl
	call rdxy
	pop hl
	call full
	jr c, 23$
	or a
	jr z, 23$
	cp #32
	jr nc, 22$
	ld (hl), #1
	inc hl
	add a, #64
22$:	ld (hl), a
	inc hl
23$:	push hl
	call step
	pop hl
	jr nz, 21$
24$:	ld de, #LBUF
	push hl
	or a
	sbc hl, de
	pop hl
	jr z, 25$
	dec hl
	ld a, (hl)
	cp #' '
	jr z, 24$
	inc hl
25$:	xor a
	ld (hl), a
	ld (INS), a
	call _nl
	pop af
	sub #3
	ret
; carry = HL is behind the 254th sign of BUF
full:	push hl
	ld de, #-(LBUF + 254)
	add hl, de
	pop hl
	ret

; void ended(void): nothing more may follow
_ended::
	call _ch
	or a
	ret z
	cp #':'
	ret z
	cp #0xA1
	ret z
	jp _syn

; ---- the program ----
; line numbers in the program that were replaced by addresses (target() in stmt.s) and back. A = 1: addresses, 0: numbers
links:	ld (lon), a
	ld hl, (_tp)
	push hl
	ld hl, (PROG)
1$:	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, d
	or e
	jr z, 8$
	push de
	inc hl
	inc hl
2$:	inc hl
	ld (_tp), hl
	ld a, (hl)
	or a
	jr z, 7$
	sub #0x0D
	ld b, a
	ld a, (lon)
	cp b
	jr nz, 5$
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ex de, hl
	or a
	jr z, 3$
	call _line
	ld a, d
	or e
	jr z, 5$
	dec de
	ld a, #0x0D
	jr 4$
3$:	inc hl
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld a, #0x0E
4$:	ld hl, (_tp)
	ld (hl), a
	inc hl
	ld (hl), e
	inc hl
	ld (hl), d
5$:	call _skiptok
	ld hl, (_tp)
	dec hl
	jr 2$
7$:	pop hl
	jr 1$
8$:	pop hl
	ld (_tp), hl
	ld a, (lon)
	ld (LINKED), a
	ret
; the pointers of the lines from HL on + DE
shift:	ld c, (hl)
	inc hl
	ld b, (hl)
	ld a, b
	or c
	ret z
	push hl
	ld h, d
	ld l, e
	add hl, bc
	ld b, h
	ld c, l
	pop hl
	ld (hl), b
	dec hl
	ld (hl), c
	ld h, b
	ld l, c
	jr shift
; HL = the first line with the number BC or a higher one
from:	ld hl, (PROG)
1$:	ld e, (hl)
	inc hl
	ld d, (hl)
	dec hl
	ld a, d
	or e
	ret z
	push hl
	inc hl
	inc hl
	ld a, (hl)
	sub c
	inc hl
	ld a, (hl)
	sbc a, b
	pop hl
	ret nc
	ex de, hl
	jr 1$
; the lines from HL up to DE disappear
cut:	push hl
	push de
	ld hl, (VARTAB)
	or a
	sbc hl, de
	ld b, h
	ld c, l
	pop hl
	pop de
	push de
	push hl
	ldir
	ld (VARTAB), de
	pop de
	pop hl
	push hl
	or a
	sbc hl, de
	ex de, hl
	pop hl
	jr shift
; void savelinks(void)
_savelinks::
	ld a, (LINKED)
	or a
	ret z
	xor a
	jp links
change:	call _closeall
	call _savelinks
	jp _clearvars
; u8 *tobuf(u8 *t): the short form of a text, in the free memory or in the queues of PLAY; INB = where, DE = its end
_tobuf::
	push hl
	ld hl, (VARTAB)
	ld de, #400
	add hl, de
	push hl
	ld de, #320
	add hl, de
	push hl
	ld de, #20
	add hl, de
	ex de, hl
	ld hl, (_cs)
	or a
	sbc hl, de
	pop de
	pop hl
	jr nc, 1$
	ld hl, #DBEND - 320
	ld de, #DBEND
1$:	ld (CLIMIT), de
	ld (INB), hl
	ex de, hl
	pop hl
	jp _crunch
; the line HL with the text DE goes into the program. LAST: no line there has a higher number: a new one with a higher number goes to the end
insert:	push hl
	ld hl, #0
	ld a, (de)
	or a
	jr z, 1$
	ex de, hl
	call _tobuf
	ld hl, (INB)
	ex de, hl
	or a
	sbc hl, de
	ld de, #4
	add hl, de
1$:	ld (INL), hl
	ld a, h
	or l
	call nz, _room
	pop bc
	push bc
	ld hl, (LAST)
	or a
	sbc hl, bc
	jr nc, 2$
	ld hl, (VARTAB)
	dec hl
	dec hl
	jr 5$
2$:	call from
	push hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld a, d
	or e
	jr z, 3$
	ld a, (hl)
	cp c
	jr nz, 3$
	inc hl
	ld a, (hl)
	cp b
	jr nz, 3$
	pop hl
	push hl
	call cut
	pop hl
	jr 5$
3$:	pop hl
	ld de, (INL)
	ld a, d
	or e
	ld a, #8
	jp z, _error
5$:	pop bc
	ld de, (INL)
	ld a, d
	or e
	ret z
	push bc
	push hl
	ld hl, (VARTAB)
	push hl
	add hl, de
	ld (VARTAB), hl
	ex de, hl
	pop hl
	pop bc
	push bc
	push hl
	or a
	sbc hl, bc
	ld b, h
	ld c, l
	pop hl
	dec hl
	dec de
	lddr
	ex de, hl
	inc hl
	push hl
	ld de, (INL)
	call shift
	pop de
	pop hl
	pop bc
	ld (hl), e
	inc hl
	ld (hl), d
	inc hl
	ld (hl), c
	inc hl
	ld (hl), b
	inc hl
	push hl
	ld hl, (INL)
	ld de, #-4
	add hl, de
	ld b, h
	ld c, l
	pop de
	ld hl, (INB)
	ldir
	ret
storeline:
	push hl
	ex de, hl
	call _bare
	ld a, (de)
	or a
	pop hl
	push hl
	push de
	jr nz, 1$
	call _line
	ld a, d
	or e
	ld a, #8
	jp z, _error
1$:	call change
	ld hl, #-1
	ld (LAST), hl
	pop de
	pop hl
	call insert
	jp _layout
; a line number from HL on, also 1 0 PRINT -> BC, HL behind its last digit; carry = it is too high
lnum::	ld bc, #0
	ld d, h
	ld e, l
1$:	ld a, (hl)
	cp #' '
	jr z, 2$
	sub #'0'
	cp #10
	jr nc, 4$
	push hl
	ld hl, #-6553
	add hl, bc
	jr c, 3$
	call ten16
	ld b, h
	ld c, l
	pop hl
	ld d, h
	ld e, l
	inc de
2$:	inc hl
	jr 1$
3$:	pop hl
	ex de, hl
	ret
4$:	ex de, hl
	or a
	ret
; one space behind the number; line 0 keeps it
lspace:	ld a, (hl)
	cp #' '
	ret nz
	ld a, b
	or c
	ret z
	inc hl
	ret
; no variables behind the program
novars:	ld hl, (VARTAB)
	ld (ARYTAB), hl
	ld (STREND), hl
	ret
; HL = the first sign of BUF that is no space
lbuf0:	ld hl, #LBUF - 1
1$:	inc hl
	ld a, (hl)
	cp #' '
	jr z, 1$
	ret
; void textload(u8 merge): the lines of file 0
_textload::
	push af
	call _savelinks
	pop af
	ld hl, (PROG)
	or a
	jr nz, 1$
	ld (hl), a
	inc hl
	ld (hl), a
	inc hl
	ld (VARTAB), hl
	dec hl
	dec hl
1$:	push hl
	ld hl, #_zero
	ld (_tp), hl
	ld hl, #0
	ld (_ln), hl
	ld (CONTP), hl
	ld (LAST), hl
	xor a
	ld (lerr), a
	pop hl
2$:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld a, d
	or e
	jr z, 3$
	ld c, (hl)
	inc hl
	ld b, (hl)
	ld (LAST), bc
	ex de, hl
	jr 2$
3$:	call novars
	xor a
	call _finsel
4$:	ld a, (lerr)
	ld hl, #_fend
	or (hl)
	jr nz, 11$
	ld hl, #LBUF
5$:	ld a, (_fend)
	or a
	jr nz, 7$
	push hl
	call _fgetc_
	pop hl
	cp #13
	jr z, 7$
	cp #10
	jr z, 7$
	call full
	jr c, 6$
	ld (hl), a
	inc hl
	jr 5$
6$:	ld a, #23
	ld (lerr), a
	jr 5$
7$:	ld (hl), #0
	call lbuf0
	or a
	jr z, 4$
	call isdig
	jr c, 8$
	ld a, #57
	ld (lerr), a
	jr 11$
8$:	call lnum
	jp c, _syn
	call lspace
	ld a, (hl)
	or a
	jr z, 4$
	push bc
	push hl
	call novars
	pop de
	pop hl
	push hl
	call insert
	pop bc
	ld hl, (LAST)
	or a
	sbc hl, bc
	jr nc, 4$
	ld (LAST), bc
	jr 4$
11$:	call novars
	call _close0
	ld a, (lerr)
	or a
	ret z
	push af
	call _layout
	pop af
	jp _error
; void s_merge(void)
_s_merge::
	ld a, #1
	ld (_onlytext), a
	call _loadprog
	ld a, #1
	call _textload
done:	call _layout
done0:	xor a
	jp _error

; a line number or a small number -> LHI; Z = there is none
number:	call _ch
	cp #0x0E
	jr z, 1$
	cp #0x1C
	jr z, 1$
	cp #0x0D
	jr nz, 2$
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	push hl
	ex de, hl
	inc hl
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	pop hl
	jr 4$
1$:	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	jr 4$
2$:	inc hl
	ld d, #0
	cp #0x0F
	jr nz, 3$
	ld e, (hl)
	inc hl
	jr 4$
3$:	sub #0x11
	ld e, a
	cp #10
	jr nc, 5$
4$:	ld (_tp), hl
	ld (LHI), de
	or #1
	ret
5$:	xor a
	ret
; the same -> the word at HL, when there is one
numto:	push hl
	call number
	pop hl
	ret z
	ld de, (LHI)
	ld (hl), e
	inc hl
	ld (hl), d
	ret
comma:	ld a, #','
	call _have
	or a
	ret
; n, n-, -n, n-n -> LLO, LHI
range:	ld hl, #0
	ld (LLO), hl
	dec hl
	ld (LHI), hl
	ld hl, #LLO
	call numto
	ld a, #0xF2
	call _have
	or a
	jr z, 1$
	call number
	jr nz, 1$
	ld hl, #-1
	ld (LHI), hl
1$:	call _ch
	or a
	ret z
	cp #':'
	ret z
	jp _syn
; void s_list(void)
_s_list::
	call range
	ld bc, (LLO)
	call from
1$:	ld e, (hl)
	inc hl
	ld d, (hl)
	dec hl
	ld a, d
	or e
	jp z, done0
	push de
	push hl
	inc hl
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, (LHI)
	or a
	sbc hl, de
	jp c, done0
	ld hl, #INTFLG
	ld a, (hl)
	or a
	jr z, 4$
	cp #3
	jr z, 3$
	ld (hl), #0		; STOP: until it is pressed again
2$:	ld a, (hl)
	or a
	jr z, 2$
	cp #3
3$:	ld (hl), #0
	jr nz, 4$
	ld hl, #brktxt
	call _outs
	jp done0
4$:	pop hl
	call _listline
	call _nl
	pop hl
	jr 1$
brktxt:	.asciz "Break"
; void s_delete(void)
_s_delete::
	call range
	ld hl, (LHI)
	push hl
	ld de, (LLO)
	or a
	sbc hl, de
	jp c, _fc
	pop hl
	call _line		; the last line must be there, the first one need not
	ld a, d
	or e
	jp z, _fc
	call change
	ld bc, (LHI)
	inc bc
	call from
	push hl
	ld bc, (LLO)
	call from
	pop de
	call cut
	jp done
; void s_auto(void)
_s_auto::
	ld hl, #10
	ld (AUTONUM), hl
	ld (AUTOSTEP), hl
	ld hl, #AUTONUM
	call numto
	push af
	call comma
	jr z, 1$
	ld hl, #AUTOSTEP
	call numto
	jr nz, 1$
	pop af
	jp z, _fc
1$:	call _ended
	ld a, #1
	ld (AUTOMODE), a
	jp done0
; void s_renum(void): RENUM new, old, step
_s_renum::
	ld hl, #10
	ld (RN), hl
	ld (RS), hl
	ld l, h
	ld (ROLD), hl
	ld hl, #RN
	call numto
	call comma
	jr z, 1$
	ld hl, #ROLD
	call numto
	call comma
	jr z, 1$
	ld hl, #RS
	call numto
1$:	call _ended
	ld hl, (RS)
	ld a, h
	or l
	jp z, _fc
	ld bc, (ROLD)
	call from
	push hl
	ld bc, (RN)		; the lines before it keep their numbers
	call from
	pop de
	push de
	or a
	sbc hl, de
	jp c, _fc
	call change
	ld a, #1
	call links
	pop hl
2$:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld a, d
	or e
	jr z, 3$
	push de
	ld de, (RN)
	ld (hl), e
	inc hl
	ld (hl), d
	ld hl, (RS)
	add hl, de
	ld (RN), hl
	pop hl
	jr 2$
3$:	xor a
	call links
	jp done
; void direct(void): waits for lines; a direct one is started from here
_direct::
	ld hl, #0
	ld (_ln), hl
	ld hl, #_zero
	ld (_st), hl
	ld a, (AUTOMODE)
	or a
	jr z, 2$
	ld hl, (AUTONUM)
	push hl
	call _setu
	call _numstr
	ld hl, #NB + 1
	call _outs
	pop hl
	call _line
	ld a, d
	or e
	ld a, #' '
	jr z, 1$
	ld a, #'*'
1$:	call _out
2$:	xor a
	call _editline
	ld hl, #INTFLG
	ld (hl), #0
	or a
	jr nz, 4$
3$:	xor a
	ld (AUTOMODE), a
	jr _direct
4$:	call lbuf0
	call isdig
	jr nc, 8$
	call lnum
	jp c, _syn
	ld a, (AUTOMODE)
	or a
	jr z, 6$
	ld a, (hl)
	cp #'*'
	jr nz, 5$
	inc hl
5$:	call lspace
	ld a, (hl)
	or a
	jr z, _direct
	push hl
	ld hl, (AUTOSTEP)
	add hl, bc
	ld (AUTONUM), hl
	pop hl
	jr 7$
6$:	call lspace
7$:	ex de, hl
	ld h, b
	ld l, c
	call storeline
	jr _direct
8$:	or a
	jr z, 3$
	xor a
	ld (AUTOMODE), a
	call _dline
	jp _direct
