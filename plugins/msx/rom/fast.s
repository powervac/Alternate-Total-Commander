; The parts of the interpreter that run all the time: names, variables, expressions with whole numbers, NEXT, the change from one statement to the next.
; Everything unusual goes on in C (expr.c, stmt.c). Arguments as SDCC gives them: A or HL, then DE; results in A or DE.
	.module fast
	.globl _tp, _ln, _cs, _st, _a, _vt, _nt, _nm, _zero, _basesp, _sst_n, _brk, _ev_on, _jump, _ax, _ac, _ar
	.globl _syn, _error, _findv, _mkvar, _arrvar, _load, _store, _prim2, _evop, _mixi, _if2, _stmt2, _next2, _stopkey, _events, _keyevent, _fall
CSTACK	= 520
FSZ	= 24
	.area _CODE

; HL = the text without spaces, A = the character there
	.macro skip, ?l1, ?l2
	ld hl, (_tp)
l1:	ld a, (hl)
	cp #0x20
	jr nz, l2
	inc hl
	ld (_tp), hl
	jr l1
l2:
	.endm

; u8 ch(void)
_ch::	skip
	ret
; u8 have(u8 c)
_have::	ld c, a
	skip
	cp c
	ld a, #0
	ret nz
	inc hl
	ld (_tp), hl
	inc a
	ret
; void need(u8 c)
_need::	ld c, a
	skip
	cp c
	jp nz, _syn
	inc hl
	ld (_tp), hl
	ret

; void parsename(void): the name -> nm, its type -> nt; also DE and A
_parsename::
	skip
	and #0xDF		; small letters: only in the texts of DRAW and PLAY
	cp #0x41
	jp c, _syn
	cp #0x5B
	jp nc, _syn
	ld e, a
	push hl
	add a, #0xCA - 0x41	; DEFTBL
	ld l, a
	ld h, #0xF6
	ld b, (hl)
	pop hl
	ld d, #0		; spaces inside of a name do not count: A B$ is AB$
3$:	inc hl
	ld a, (hl)
	cp #0x20
	jr z, 3$
	call alnum
	jr nc, 2$
	ld d, a
1$:	inc hl
	ld a, (hl)
	cp #0x20
	jr z, 1$
	call alnum
	jr c, 1$
2$:	cp #0x26
	jr nc, 9$
	cp #0x21
	jr c, 9$
	jr z, 5$
	sub #0x23
	jr c, 9$
	ld b, #8
	jr z, 8$
	ld b, #3
	dec a
	jr z, 8$
	dec b
	jr 8$
5$:	ld b, #4
8$:	inc hl
9$:	ld (_tp), hl
	ld (_nm), de
	ld a, b
	ld (_nt), a
	ret
; carry = a letter or a digit
alnum:	cp #0x30
	ccf
	ret nc
	cp #0x3A
	ret c
	cp #0x41
	ccf
	ret nc
	and #0xDF
	cp #0x5B
	ret

; u8 *nextstr(u8 *p): the next variable for a string, from the variable at p on; 0 = there is none
_nextstr::
	ld bc, (0xF6C4)
1$:	ld a, l
	cp c
	jr z, 3$
2$:	ld a, (hl)
	cp #3
	jr z, 4$
	and #15
	add a, #3
	add a, l
	ld l, a
	jr nc, 1$
	inc h
	jr 1$
3$:	ld a, h
	cp b
	jr nz, 2$
	ld hl, #0
4$:	ex de, hl
	ret

; u8 *var(u8 create): the place of a variable, its type -> vt
_var::	push af
	call _parsename
	skip
	cp #0x28
	jr z, 5$
	cp #0x5B
	jr z, 5$
	ld a, (_nt)
	ld (_vt), a
	call _findv
	pop bc
	ld a, d
	or e
	ret nz
	or b
	jp nz, _mkvar
	ld de, #_zero
	ret
5$:	pop af
	jp _arrvar

; void prim(void): a constant or a variable; the rest is done by prim2(c)
_prim::	skip
	cp #0x41
	jr c, 10$
	cp #0x5B
	jr nc, 9$
	xor a
	call _var
	ex de, hl
	ld a, (_vt)
	cp #2
	jr z, 2$
	and #12
	jr z, 7$
	ld a, (hl)
	or a
	jr nz, 7$
	inc hl
	ld a, (hl)
	inc a
	ld de, #0
	jr nz, 3$
	inc hl
2$:	ld e, (hl)
	inc hl
	ld d, (hl)
3$:	ld (_a + 3), de
	ld a, #2
	ld (_a), a
	ret
7$:	ld a, (_vt)
	push af
	inc sp
	call _load
	ret
10$:	inc hl
	ld (_tp), hl
	cp #0x1C
	jr z, 12$
	jr nc, 13$
	sub #0x11
	jr c, 11$
	ld e, a
	ld d, #0
	jr 3$
11$:	add a, #0x11
	cp #0x0F
	jr nz, 13$
	ld e, (hl)
	ld d, #0
	inc hl
	ld (_tp), hl
	jr 3$
12$:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	ld (_tp), hl
	jr 3$
9$:	inc hl
	ld (_tp), hl
13$:	cp #0x22
	jr z, 20$
	cp #0x28
	jp nz, _prim2
	call _ex
	ld a, #0x29
	jp _need
20$:	ld (_a + 4), hl		; a text stays where it is
	ld b, #0
21$:	ld a, (hl)
	or a
	jr z, 23$
	inc hl
	cp #0x22
	jr z, 23$
	inc b
	jr 21$
23$:	ld (_tp), hl
	ld a, b
	ld (_a + 3), a
	ld a, #3
	ld (_a), a
	ret

prec:	.db 7, 7, 7, 8, 8, 11, 11, 13, 5, 4, 3, 2, 1, 9, 10
; void ex(void), ev(u8 min): an expression with the operators from the rank min on
_ex::	ld a, #1
_ev::	push af
	call _prim
	pop bc			; B = min
next:	skip
	sub #0xEE
	ret c
	cp #15
	ret nc
	ld e, a
	ld d, #0
	push hl
	ld hl, #prec
	add hl, de
	ld c, (hl)
	pop hl
	ld a, c
	cp b
	ret c
	push bc
	ld a, (_a)
	cp #2
	jr z, 1$
	ld a, c
	call _evop
	pop bc
	jr next
1$:	ld a, c			; a whole number on the left
	cp #7
	jr nz, 5$
	ld d, #0		; > = < in any order: 1, 2, 4
2$:	ld a, (hl)
	cp #0x20
	jr z, 4$
	sub #0xEE
	cp #3
	jr nc, 45$
	inc a
	cp #3
	jr nz, 3$
	inc a
3$:	or d
	ld d, a
4$:	inc hl
	jr 2$
45$:	ld e, #0xEF
	jr 6$
5$:	inc hl
	ld a, e
	add a, #0xEE
	ld e, a
	ld d, #0
6$:	ld (_tp), hl
	push de
	ld hl, (_a + 3)
	push hl
	ld a, c
	inc a
	call _ev
	pop de			; DE = the left one, C = the operator, B = the kind of comparison
	pop bc
	ld a, (_a)
	cp #2
	jp nz, mixed
	ld hl, (_a + 3)
	ld a, c
	sub #0xEF
	jp z, comp
	sub #2
	jr z, 11$
	dec a
	jr z, 12$
	dec a
	jr z, 15$
	sub #3
	jr z, 13$
	dec a
	jr z, 14$
	jp mixed
11$:	or a
	adc hl, de
	jp pe, mixed
	jr whole
12$:	ex de, hl
	or a
	sbc hl, de
	jp po, whole
	add hl, de
	ex de, hl
	jp mixed
13$:	ld a, h
	and d
	ld h, a
	ld a, l
	and e
	ld l, a
	jr whole
14$:	ld a, h
	or d
	ld h, a
	ld a, l
	or e
	ld l, a
	jr whole
15$:	push de			; times
	push bc
	ld a, h
	xor d
	ld c, a			; the sign
	bit 7, h
	jr z, 16$
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
16$:	bit 7, d
	jr z, 17$
	xor a
	sub e
	ld e, a
	sbc a, a
	sub d
	ld d, a
17$:	ld a, h			; one of them must have 8 bits
	or a
	jr z, 18$
	ex de, hl
	ld a, h
	or a
	jr nz, 24$
18$:	ld a, l
	ld hl, #0
19$:	srl a
	jr nc, 20$
	add hl, de
	jr c, 24$
20$:	or a
	jr z, 21$
	sla e
	rl d
	jr nc, 19$
	jr 24$
21$:	bit 7, h
	jr nz, 24$
	bit 7, c
	jr z, 22$
	xor a
	sub l
	ld l, a
	sbc a, a
	sub h
	ld h, a
22$:	pop bc
	pop de
	jr whole
24$:	pop bc
	pop de
	jp mixed
whole:	ld (_a + 3), hl
	pop bc
	jp next
comp:	ex de, hl
	sbc hl, de
	ld a, #2
	jr z, 3$
	ld a, h
	jp po, 1$
	cpl
1$:	rla
	ld a, #1
	jr nc, 3$
	ld a, #4
3$:	ld hl, #0
	and b
	jr z, whole
	dec hl
	jr whole
mixed:	ld (_ax), de
	ld a, c
	ld (_ac), a
	ld a, b
	ld (_ar), a
	call _mixi
	pop bc
	jp next

	.area _CODE1
; void run(void): the program from tp on, it never ends
_run::	ld hl, (_tp)
1$:	ld a, (hl)
	cp #0x20
	jr z, 2$
	cp #0x3A
	jr nz, 3$
2$:	inc hl
	jr 1$
3$:	or a
	jr nz, 5$
	ld (_tp), hl		; the next line
	ld de, (_ln)
	ld a, d
	or e
	jr z, 4$
	inc hl
	ld e, l
	ld d, h
	ld a, (hl)
	inc hl
	or (hl)
	jr z, 35$
	inc hl
	inc hl
	inc hl
	ld (_ln), de
	jr 1$
35$:	jp _fall
4$:	xor a
	jp _error
5$:	ld (_tp), hl
	ld a, (0xFC9B)		; INTFLG: STOP
	ld c, a
	ld a, (_brk)
	or c
	jr z, 6$
	call _stopkey
	or a
	jr nz, _run
6$:	ld hl, (_ln)
	ld a, h
	or l
	jr nz, 7$
	ld (0xFF58), hl		; kpend
	jr 10$
7$:	ld a, (_ev_on)
	and #127
	jr z, 8$
	ld hl, (_tp)
	push hl
	call _events
	pop de
	ld hl, (_tp)
	or a
	sbc hl, de
	jr nz, _run
8$:	ld hl, (0xFF58)
	ld a, h
	or l
	jr z, 10$
	ld hl, (_tp)
	push hl
	call _keyevent
	pop de
	ld hl, (_tp)
	or a
	sbc hl, de
	jp nz, _run
10$:	xor a
	ld (_sst_n), a
	ld (_jump), a
	ld hl, (_tp)
	ld (_st), hl
14$:	call stmt
	ld a, (_brk)
	add a, a		; bit 7: TRON
	jr z, 11$
	ld hl, (_st)		; INPUT was broken off: CONT asks again
	ld (_tp), hl
	call _stopkey
	jp _run
11$:	ld a, (_jump)
	or a
	jr z, 15$
	dec a
	jp z, _run
	skip			; 2: behind THEN or ELSE; for RESUME it is still the statement of the IF
	or a
	jp z, _run
	cp #0x3A
	jp z, _run
	xor a
	ld (_jump), a
	ld (_sst_n), a
	jr 14$
15$:	ld hl, (_tp)
12$:	ld a, (hl)
	or a
	jr z, 13$
	cp #0x3A
	jr z, 13$
	cp #0xA1
	jr z, 13$
	cp #0x20
	jp nz, _syn
	inc hl
	jr 12$
13$:	jp 1$

stmt:	ld hl, (_tp)
	ld a, (hl)
	cp #0x41
	jr c, 1$
	cp #0x5B
	jp c, _s_let
1$:	inc hl
	ld (_tp), hl
	cp #0x83
	jp z, _s_next
	cp #0x8B
	jp z, sif
	cp #0x8D
	jr z, 2$
	cp #0x89
	jr z, 2$
	cp #0x8E
	jp nz, _stmt2
	skip			; RETURN
	cp #0x0D
	jr z, 7$
	cp #0x0E
	jr z, 7$
	ld hl, (0xF674)
	ld bc, (_cs)
	scf
	sbc hl, bc
	jr c, 7$
	ld h, b
	ld l, c
	ld a, (hl)
	cp #0x47
	jr nz, 7$
	inc hl
	ld a, (hl)
	or a
	jr nz, 7$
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
	ret
7$:	ld a, #0x8E
	jp _stmt2
2$:	ld c, a			; GOTO, GOSUB to a line that was found already
	skip
	cp #0x0D
	ld a, c
	jp nz, _stmt2
	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc de			; the address is that of the zero before the line
	inc hl
	cp #0x89
	jr z, go
	ld (_tp), hl
	push de
	ld hl, (_cs)
	ld bc, #-26
	add hl, bc
	ld bc, (0xF6C6)
	or a
	sbc hl, bc
	ld a, #7
	jp c, _error
	ld hl, (_cs)
	ld bc, (_ln)
	dec hl
	ld (hl), b
	dec hl
	ld (hl), c
	ld bc, (_tp)
	dec hl
	ld (hl), b
	dec hl
	ld (hl), c
	dec hl
	ld (hl), #0
	dec hl
	ld (hl), #0x47
	ld (_cs), hl
	pop de
go:	ld (_ln), de
	ld hl, #4
	add hl, de
	ld (_tp), hl
	ld a, #1
	ld (_jump), a
	ret

sif:	call _ex
	ld a, (_a)
	cp #2
	jp nz, _if2
	ld hl, (_a + 3)
	ld a, h
	or l
	jp z, _if2
	skip
	cp #0x2C
	jr nz, 1$
	inc hl
	ld (_tp), hl
	skip
1$:	cp #0xDA
	jp nz, _if2
	inc hl
	ld (_tp), hl
	skip
	cp #0x0D
	jr z, 2$
	ld hl, #_jump
	ld (hl), #2
	cp #0x0E
	ret nz
	jp _if2
2$:	inc hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc de
	jr go

; one token of the text at HL -> A = its first byte, HL behind it; B and DE stay
token:	ld a, (hl)
	inc hl
	ld c, a
	cp #0x20
	jr nc, 5$
	sub #0x0B
	jr c, 9$
	cp #4
	jr c, 2$		; 0B-0E
	jr z, 1$		; 0F
	sub #0x1C - 0x0B
	jr c, 9$
	jr z, 2$		; 1C
	dec a
	jr z, 4$		; 1D
	sub #2
	jr nz, 9$
	ld a, #8		; 1F
	jr 3$
4$:	ld a, #4
3$:	add a, l
	ld l, a
	jr nc, 9$
	inc h
	jr 9$
2$:	inc hl
1$:	inc hl
9$:	ld a, c
	ret
5$:	cp #0x22
	jr z, quote
	cp #0xFF
	jr z, 1$
	cp #0x8F
	jr z, 7$
	cp #0x84
	ret nz
6$:	ld a, (hl)		; DATA
	or a
	jr z, 9$
	cp #0x3A
	jr z, 9$
	inc hl
	cp #0x22
	call z, quote
	jr 6$
7$:	ld a, (hl)		; REM
	or a
	jr z, 9$
	inc hl
	jr 7$
quote:	ld a, (hl)
	or a
	jr z, 8$
	inc hl
	cp #0x22
	jr nz, quote
8$:	ld a, c
	ret
; u8 skiptok(void)
_skiptok::
	ld hl, (_tp)
	call token
	ld (_tp), hl
	ret
; u8 toelse(void): behind the ELSE that belongs to this IF, 0 = there is none, tp is at the end of the line
_toelse::
	ld hl, (_tp)
	ld b, #0
1$:	ld a, (hl)
	or a
	jr z, 3$
	call token
	cp #0x8B
	jr z, 2$
	cp #0xA1
	jr nz, 1$
	ld a, b
	dec b
	or a
	jr nz, 1$
	inc a
3$:	ld (_tp), hl
	ret
2$:	inc b
	jr 1$

; void s_next(void)
_s_next::
	ld hl, (_tp)
	push hl			; for the way through C
	skip
	ld de, #0
	cp #0x41
	jr c, 1$
	cp #0x5B
	jr nc, 1$
	xor a
	call _var
1$:	ld hl, (0xF674)	; is there a FOR?
	ld bc, (_cs)
	scf
	sbc hl, bc
	jr c, 9$
	ld a, (bc)
	cp #0x46
	jr nz, 9$
	inc bc
	ld a, (bc)		; HL = the variable, it must be the right one
	ld l, a
	inc bc
	ld a, (bc)
	ld h, a
	ld a, d
	or e
	jr z, 2$
	ex de, hl
	or a
	sbc hl, de
	ex de, hl
	jr nz, 9$
	ld d, #1
2$:	push de			; D = 1: with a name
	inc bc
	ld a, (bc)
	cp #2
	jr z, 3$
	cp #5
	jr c, 8$
	cp #7
	jr nc, 8$
	ld a, (hl)		; counts in whole numbers: 0, FFh, int
	or a
	jr nz, 8$
	inc hl
	ld a, (hl)
	inc a
	jr nz, 8$
	inc hl
3$:	push hl
	ld e, (hl)
	inc hl
	ld d, (hl)
	ld hl, #9
	add hl, bc
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	bit 7, h		; the direction
	push af
	or a
	adc hl, de
	jp pe, 7$
	ex de, hl
	pop af
	pop hl
	ld (hl), e
	inc hl
	ld (hl), d
	inc bc			; the limit
	ld a, (bc)
	ld l, a
	inc bc
	ld a, (bc)
	ld h, a
	jr nz, 4$		; flags of bit 7, h
	ex de, hl
4$:	ex de, hl		; up: limit - value, down: value - limit
	or a
	jr 5$
5$:	sbc hl, de
	ld a, h
	jp po, 6$
	cpl
6$:	pop de
	rla
	jr c, 10$
	pop hl			; once more
	ld hl, #15
	add hl, bc
	ld c, (hl)
	inc hl
	ld b, (hl)
	inc hl
	ld (_tp), bc
	ld c, (hl)
	inc hl
	ld b, (hl)
	ld (_ln), bc
	ret
7$:	pop af
	pop hl
8$:	pop de
9$:	pop hl
	ld (_tp), hl
	jp _next2
10$:	pop hl
	ld hl, (_cs)
	ld bc, #FSZ
	add hl, bc
	ld (_cs), hl
	dec d
	ret nz
	skip
	cp #0x2C
	ret nz
	inc hl
	ld (_tp), hl
	jp _s_next

; void s_let(void)
	.area _CODE1
_s_let::
	ld a, #1
	call _var
	push de
	ld a, (_vt)
	push af
	ld a, #0xEF
	call _need
	ld hl, (0xF6C4)		; ARYTAB
	push hl
	call _ex
	pop de
	ld hl, (0xF6C4)
	or a
	sbc hl, de
	jr z, 2$
	pop af			; a new variable was made: the arrays have moved up by HL
	pop bc
	push hl
	ld h, b
	ld l, c
	sbc hl, de		; carry is clear
	pop hl
	jr c, 3$
	add hl, bc
	ld b, h
	ld c, l
3$:	push bc
	push af
2$:	pop bc
	pop hl
	ld a, (_a)
	cp #2
	jr nz, 1$
	ld a, b
	and #12
	jr z, 1$
	ld (hl), #0
	inc hl
	ld (hl), #0xFF
	inc hl
	ld de, (_a + 3)
	ld (hl), e
	inc hl
	ld (hl), d
	ret
1$:	push bc
	inc sp
	call _store
	ret
