; A line of text into the short form (tokens) and back: the same rules as in ../web/basic.js.
; The words lie in wtab (build.js makes words.inc from words.h).
	.module tok
	.globl clrdac, _a, _val, _numstr, _error, _toint, _toflt, _dsng, _setu, _out, _outs
	.globl isdig, up, radix, lnum
DAC	= 0xF7F6
NB	= 0xF7C5
CLIMIT	= 0xFF7F
TOKTO	= 0xFF81
	.area _DATA5
len:	.ds 1
best:	.ds 1
	.area _CODE
	.include "words.inc"

; A -> the short form at DE; the others stay
put:	push hl
	ld hl, (CLIMIT)
	scf
	sbc hl, de
	pop hl
	jr c, 1$
	ld (de), a
	inc de
	ret
1$:	ld a, #25
	jp _error
put3:	call put
put2:	ld a, c
	call put
	ld a, b
	jr put

; a constant from HL on; spaces inside of it do not count. E and D need no digits behind them, but 5ELSE and 5EQV stay apart. Behind an exponent % ! # are left alone
number:	ld (TOKTO), de
	push hl
	ld d, h
	ld e, l			; DE = the end
	ld bc, #0		; B = digits, C: bit 0 = a point, 1 = an exponent, 2 = it is D
1$:	ld a, (hl)
	cp #' '
	jr z, 4$
	cp #'.'
	jr nz, 2$
	bit 0, c
	jr nz, 5$
	set 0, c
	jr 3$
2$:	call isdig
	jr nc, 5$
	sub #'0'
	or b
	jr z, 3$
	inc b
3$:	ld d, h
	ld e, l
	inc de
4$:	inc hl
	jr 1$
5$:	call up
	cp #'D'
	jr z, 6$
	cp #'E'
	jr nz, 12$
	inc hl
	ld a, (hl)
	dec hl
	call up
	cp #'L'
	jr z, 13$
	cp #'Q'
	jr z, 13$
	jr 7$
6$:	set 2, c
7$:	set 1, c
	inc hl
	ld d, h
	ld e, l
8$:	ld a, (hl)
	inc hl
	cp #' '
	jr z, 8$
	cp #'+'
	jr z, 9$
	cp #'-'
	jr nz, 10$
9$:	ld d, h
	ld e, l
	ld a, (hl)
	inc hl
10$:	cp #' '
	jr z, 11$
	call isdig
	jr nc, 13$
	ld d, h
	ld e, l
11$:	ld a, (hl)
	inc hl
	jr 10$
12$:	inc hl			; % ! # belong to it
	cp #'%'
	jr z, 14$
	cp #'!'
	jr z, 14$
	cp #'#'
	jr z, 14$
13$:	ld h, d
	ld l, e
	xor a
14$:	ex (sp), hl
	push bc
	push af
	call _val
	pop af
	push af
	cp #'%'
	call z, _toint
	pop af
	pop bc
	ld e, a
	ld a, (_a)
	cp #2
	jr nz, 20$
	ld a, e
	cp #'%'
	jr z, 15$
	or a
	jr nz, 20$
	ld a, c
	and #3
	jr nz, 20$
15$:	ld bc, (_a + 3)
	ld de, (TOKTO)
	pop hl
	ld a, b
	or a
	jr nz, 17$
	ld a, c
	cp #10
	jr nc, 16$
	add a, #0x11
	jp put
16$:	ld a, #0x0F
	call put
	ld a, c
	jp put
17$:	ld a, #0x1C
	jp put3
20$:	push bc
	push de
	call _toflt
	pop de
	pop bc
	ld hl, #DAC
	ld a, (hl)
	or a
	jr nz, 22$
	push hl
	ld d, #8
21$:	ld (hl), #0
	inc hl
	dec d
	jr nz, 21$
	pop hl
22$:	ld a, e
	cp #'!'
	jr z, 23$
	cp #'#'
	jr z, 24$
	bit 2, c
	jr nz, 24$
	ld a, b
	cp #7
	jr nc, 24$
23$:	call _dsng
	ld bc, #0x041D
	jr 25$
24$:	ld bc, #0x081F
25$:	ld hl, #DAC
	ld de, (TOKTO)
	ld a, c
26$:	call put
	ld a, (hl)
	inc hl
	djnz 26$
	call put
	pop hl
	ret

; u8 *crunch_(u8 *p, u8 *t): the text at p up to its 0 -> tokens at t, with a 0; returns what follows
_crunch_::
	jr clear
text:	call put		; a text
	inc hl
	ld a, (hl)
	or a
	jr z, clear
	cp #'"'
	jr nz, text
puti0:	call put
	inc hl
clear:	ld bc, #0		; B = numbers are lines, C = this goes on with a name
	jr next
puti:	call put
skip1:	inc hl
next:	ld a, (hl)
	or a
	jp z, put
	cp #'"'
	jr z, text
	cp #' ' + 1
	jr nc, 3$
	dec a			; graphic signs and foreign letters get lost outside of texts, as in the original
	ld a, #' '		; a TAB in a file with text: raw it would be a token
	jr nz, puti
	inc hl
	ld a, (hl)
	or a
	jr z, next
	jr skip1
3$:	cp #128
	jr nc, skip1
	cp #0x27
	jr nz, 4$
	ld a, #':'
	call put
	ld bc, #0xE68F
	call put2
	inc hl
	jp rest
4$:	cp #'?'
	jr nz, 5$
	ld a, #0x91
	jr puti0
5$:	cp #'_'
	jr nz, 6$
	call put
	inc hl
	jp call_
6$:	cp #'.'
	jr z, 7$
	call isdig
	jr nc, 20$
7$:	inc c
	dec c
	jr nz, puti
	inc b
	dec b
	jr z, 12$
	cp #'.'
	jr z, words
	push bc			; the number of a line
	push de
	call lnum
	pop de
	ld a, #0x0E
105$:	call put3
	pop bc
	jr next
12$:	push bc
	call number
	pop bc
	jr next
20$:	cp #'&'
	jr nz, words
	inc hl
	ld a, (hl)
	dec hl
	call up
	push bc
	ld bc, #0x0C10
	cp #'H'
	jr z, 21$
	ld bc, #0x0B08
	cp #'O'
	jr z, 21$
	pop bc
	jr words
21$:	inc hl
	inc hl
	push bc
	push de
	ld de, #0
	call radix
	pop de
	pop af			; the token
	call put3
	pop bc
	ld c, #0
	jp next

words:	ld a, (hl)
	call up
	push bc
	cp #'G'
	jr nz, 3$
	push hl			; GO TO
	inc hl
	ld a, (hl)
	call up
	cp #'O'
	jr nz, 2$
	inc hl
	ld a, (hl)
	cp #' '
	jr nz, 2$
1$:	inc hl
	cp (hl)
	jr z, 1$
	ld a, (hl)
	call up
	cp #'T'
	jr nz, 2$
	inc hl
	ld a, (hl)
	call up
	cp #'O'
	jr nz, 2$
	inc hl
	pop af
	pop af
	ld a, #0x89
	call put
	ld bc, #0x0100
	jp next
2$:	pop hl
	ld a, #'G'
3$:	push de
	push hl
	sub #'A'
	cp #26
	jr nc, 4$
	inc hl			; the lists have the words without their letter
	jr 5$
4$:	ld a, #26
5$:	ex de, hl		; DE = the text
	add a, a
	add a, #<wtab
	ld l, a
	ld a, #0
	adc a, #>wtab
	ld h, a
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a			; HL = the list
	xor a
	ld (len), a
	push de
	jr 105$
6$:	push de
	ld b, #1
7$:	ld a, (de)		; the longest word that fits
	or a
	jp m, 9$
	call up
	xor (hl)
	jr z, 8$
	add a, a
	jr nz, 9$
	inc hl
	ld a, (len)
	cp b
	jr nc, 10$
	ld a, b
	ld (len), a
	ld a, (hl)
	ld (best), a
	jr 10$
8$:	inc hl
	inc de
	inc b
	jr 7$
9$:	bit 7, (hl)
	inc hl
	jr z, 9$
10$:	inc hl
105$:	pop de
	ld a, (hl)
	or a
	jr nz, 6$
	pop hl
	pop de
	pop bc
	ld a, (len)
	or a
	jr nz, 13$
	ld a, (hl)		; no word
	call up
	ld c, a
	sub #'A'
	cp #26
	ld a, c
	jr c, 11$
	ld c, #0
	cp #':'
	jr nz, 12$
11$:	ld b, #0
12$:	jp puti
13$:	push de
	ld e, a
	ld a, (hl)
	call up
	sub #'A'
	cp #26
	jr nc, 14$
	inc e			; the first letter
14$:	ld d, #0
	add hl, de
	pop de
	ld a, (best)
	ld c, a
	or a
	jp p, 30$
	cp #0xA1
	ld a, #':'
	call z, put
	ld a, c
	call put
	cp #0x8F
	jr z, rest
	cp #0xCA
	jr z, call_
	cp #0x84
	jr z, 25$
	ld c, #0
	cp #0xFC		; signs change nothing: LIST 10-20, ERL=10
	jr z, 22$
	cp #0xF6
	jr nc, 24$
	cp #0xEE
	jr nc, 22$
24$:	ld bc, #15		; B = 0
	push hl
	ld hl, #lintok
	cpir
	pop hl
	jr nz, 21$
	inc b
21$:	ld c, #0
22$:	jp next
25$:	ld bc, #0		; DATA. C = in a text
26$:	ld a, (hl)
	or a
	jr z, 22$
	cp #'"'
	jr nz, 27$
	inc c
27$:	cp #':'
	jr nz, 28$
	bit 0, c
	jr z, 21$
28$:	call put
	inc hl
	jr 26$
30$:	ld a, #0xFF
	call put
	ld a, c
	or #0x80
	call put
	jp clear
; what follows CALL is no text of the program, up to ( or the end of the statement: _TURBO ON. The signs from ! to / get lost there
call_:	ld a, (hl)
	call up
	or a
	jr z, 3$
	cp #'('
	jr z, 3$
	cp #':'
	jr z, 3$
	inc hl
	cp #0x21
	jr c, 2$
	cp #0x30
	jr c, call_
2$:	call put
	jr call_
3$:	jp clear
rest:	ld a, (hl)
	call put
	inc hl
	or a
	jr nz, rest
	ret
lintok:	.db 0x89, 0x8D, 0xDA, 0xA1, 0x8C, 0xA7, 0x8A, 0x8E, 0x93, 0x9E, 0xE1, 0xA8, 0xA9, 0xAA, 0xA8

; out(A); HL, BC, DE stay
pr:	push hl
	push de
	push bc
	call _out
	pop bc
	pop de
	pop hl
	ret
; the number HL as text
prnum:	call _setu
	call _numstr
	ld hl, #NB + 1
	jp _outs
; the word with the token A as it stands in wtab
word:	ld hl, #w0
	ld b, #'A'
	ld c, a
1$:	ld a, (hl)
	or a
	jr nz, 2$
	inc hl
	inc b
	jr 1$
2$:	push hl
3$:	bit 7, (hl)
	inc hl
	jr z, 3$
	ld a, (hl)
	inc hl
	cp c
	jr z, 4$
	pop af
	jr 1$
4$:	pop hl
	ld a, b
	cp #'Z' + 1
	call c, pr
5$:	ld a, (hl)
	and #0x7F
	call pr
	bit 7, (hl)
	inc hl
	jr z, 5$
	ret
; void listline_(u8 *p): one line of the program as text
_listline_::
	inc hl
	inc hl
	call prw
	ld a, #' '
1$:	call pr
2$:	ld a, (hl)
	or a
	ret z
	inc hl
	cp #':'
	jr nz, 4$
	ld a, (hl)
	cp #0xA1
	jr z, 2$
	cp #0x8F
	jr nz, 3$
	inc hl
	ld a, (hl)
	dec hl
	cp #0xE6
	jr nz, 3$
	inc hl
	inc hl
	ld a, #0x27
	call pr
	jp prest
3$:	ld a, #':'
	jr 1$
4$:	cp #'"'
	jr nz, 6$
5$:	call pr
	ld a, (hl)
	or a
	ret z
	inc hl
	cp #'"'
	jr nz, 5$
	jr 1$
6$:	cp #0x20
	jp nc, 20$
	cp #0x0B
	jr c, 1$
	cp #0x11
	jr c, 7$
	cp #0x1B
	jr nc, 7$
	add a, #'0' - 0x11
	jr 1$
7$:	cp #0x0D
	jr z, 9$
	jr nc, 12$
	ld bc, #0x030F		; &H, &O
	ld e, #'H'
	cp #0x0C
	jr z, 8$
	ld bc, #0x0207
	ld e, #'O'
8$:	ld a, #'&'
	call pr
	ld a, e
	call pr
	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
	push hl
	ex de, hl
	inc b
	call radout
	pop hl
	jr 2$
9$:	push hl			; the address of a line
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	inc hl
	inc hl
	inc hl
	call prw
	pop hl
	inc hl
	inc hl
	jp 2$
12$:	cp #0x0F
	jr nz, 13$
	ld e, (hl)
	ld d, #0
	inc hl
	call prw2
	jr 11$
13$:	cp #0x0E
	jr z, 14$
	cp #0x1C
	jr nz, 15$
14$:	call prw
11$:	jp 2$
15$:	ld b, #4
	cp #0x1D
	jr z, 16$
	ld b, #8
	cp #0x1F
	jp nz, 1$
16$:	ld a, b
	ld (_a), a
	push hl
	call clrdac
	pop hl
	ld de, #DAC
	ld c, b
	ld b, #0
	ldir
	push hl
	call real
	pop hl
	jr 11$
20$:	cp #0x80
	jp c, 1$
	inc a
	jr nz, 21$
	ld a, (hl)
	inc hl
	and #0x7F
	jr 22$
21$:	dec a
22$:	push af
	push hl
	call word
	pop hl
	pop af
	cp #0x8F
	jr z, prest
	cp #0x84
	jr nz, 11$
	ld c, #0
23$:	ld a, (hl)
	or a
	ret z
	cp #'"'
	jr nz, 24$
	inc c
24$:	cp #':'
	jr nz, 25$
	bit 0, c
	jr z, 11$
25$:	call pr
	inc hl
	jr 23$
prest:	ld a, (hl)
	or a
	ret z
	call pr
	inc hl
	jr prest
; the word at HL as a number; HL behind it
prw:	ld e, (hl)
	inc hl
	ld d, (hl)
	inc hl
prw2:	push hl
	ex de, hl
	call prnum
	pop hl
	ret
; HL in digits of B bits, C = 2^B - 1
radout:	xor a
1$:	push af
	ld a, l
	and c
	add a, #'0'
	cp #'9' + 1
	jr c, 2$
	add a, #7
2$:	push bc
3$:	srl h
	rr l
	djnz 3$
	pop bc
	ld e, a
	ld a, h
	or l
	ld a, e
	jr nz, 1$
4$:	call pr
	pop af
	or a
	jr nz, 4$
	ret
; a constant with a point: written so that it becomes the same again
real:	call _numstr
	ld hl, #NB + 1
	ld bc, #0		; B = digits, C = a point
1$:	ld a, (hl)
	or a
	jr z, 5$
	cp #'E'
	jr z, 4$
	cp #'.'
	jr nz, 2$
	ld c, a
	jr 3$
2$:	sub #'0'
	or b
	jr z, 3$
	inc b
3$:	inc hl
	jr 1$
4$:	ld a, (_a)
	cp #8
	jr nz, 45$
	ld (hl), #'D'
45$:	ld hl, #NB + 1
	jp _outs
5$:	push bc
	call 45$
	pop bc
	ld a, (_a)
	cp #8
	ld a, b
	jr nz, 6$
	cp #7
	ret nc
	ld a, #'#'
	jr 8$
6$:	cp #7
	jr nc, 7$
	inc c
	dec c
	ret nz
	cp #5
	jr c, 7$
	ret nz
	ld hl, #DAC + 3		; 5 digits: below 32768 it would be a whole number
	ld a, (hl)
	sub #0x80
	dec hl
	ld a, (hl)
	sbc a, #0x76
	dec hl
	ld a, (hl)
	sbc a, #0x32
	ret nc
7$:	ld a, #'!'
8$:	jp _out
