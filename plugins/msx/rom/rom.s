; The frame of the ROM. Page 0 and page 1 of one slot hold the first 32 KB, the other banks are in page 1 of a second slot (16 KB each, the bank is chosen by
; a write to 6000h, as in an ASCII16 cartridge). The BIOS is switched into page 0 for every call. All slots are looked for at the start, also expanded ones.
	.module rom
	.globl _main, _ra, _raf, _rbc, _rde, _rhl, _basesp, _errentry, _run, _tp, _ptick, _preset, _pput
_a	== 0xF7F5		; struct V a: the type, then DAC
_disk	= 0xFFA5		; core.h
STK	= 0xFF48		; a stack of our own for the moments when page 2 is another memory: FEFDh-FF47h (FEE9h-FEFCh: evk), hooks that only the original BASIC calls
	.area _DATA
; where things are: the number of the slot and of the subslot, both times 55h (the same two bits for every page)
_pbios::	.ds 2		; page 0: the BIOS
_prom::	.ds 2			; pages 0, 1: this ROM
_pbk::	.ds 2			; page 1: the other banks
_pram::	.ds 2			; page 2: the memory of the program
_pown::	.ds 2			; page 2: our own memory
_cf0::	.ds 1			; page n: both things lie in the same slot, only the subslots differ
_cf1::	.ds 1
_cf2::	.ds 1
_bank::	.ds 1			; the bank in page 1: 0-3
_on::	.ds 2			; ocopy: how many bytes
spsave:	.ds 2
_spj::	.ds 1			; ON SPRITE (stmt.c)
_spw::	.ds 1
	.area _HDR (ABS)
	.org 0x0000
	jp 0x0000
	.org 0x0038
	jp isr
	.org 0x4000
	.db 0x41, 0x42
	.dw init, 0, 0, 0
	.org 0x4010
	.db 0xED, 0xFE, 0xC9	; the emulator reads and writes sectors here (PHYDIO)
	.org 0x4020
	.db 0

; ---- _FIX is in all banks at the same place ----
	.area _FIX
	.macro slotset mask, keep, ?l1
	in a, (0xA8)		; HL -> the slot and the subslot; the flags cfN say whether the subslot must be set too. Changes AF, B
	xor (hl)
	and #mask
	xor (hl)
	ld b, a
	ld a, (keep)
	or a
	ld a, b
	jr nz, l1
	out (0xA8), a
	ret
l1:	di
	push de
	ld d, (hl)
	inc hl
	ld e, (hl)
	xor d
	and #0x3F
	xor d
	out (0xA8), a		; no memory in page 3 from here on
	ld a, (0xFFFF)
	cpl
	xor e
	and #mask
	xor e
	ld (0xFFFF), a
	ld a, b
	out (0xA8), a
	pop de
	ret
	.endm
setp0:	slotset 0xFC, _cf0

isr:	push af
	push bc
	push hl
	ld hl, #_pbios
	call setp0
	pop hl
	pop bc
	call 0x0038
	di
	push bc
	push hl
	ld hl, #_prom
	call setp0
	jp isr2

jpix:	jp (ix)

_bios::	push ix
	push hl
	pop ix
	ld hl, #_pbios
	call setp0
	ei
	ld bc, (_rbc)
	ld de, (_rde)
	ld hl, (_rhl)
	xor a
	ld a, (_ra)
	call jpix
	ld (_rhl), hl
	ld (_rde), de
	ld (_rbc), bc
	push af
	pop hl
	ld (_raf), hl
	ld hl, #_prom
	call setp0
	pop ix
	ei
	ret

; u8 slot0(u16 addr): a byte of the BIOS
_slot0::
	push hl
	ld hl, #_pbios
	call setp0
	pop hl
	ld c, (hl)
	ld hl, #_prom
	call setp0
	ld a, c
	ei
	ret

; a program of the user sees the BIOS in page 0
_ucall::
	push ix
	push iy
	ld a, (_bank)
	push af
	push hl
	ld a, #4		; page 1: the entries of BASIC, see compat
	call bankto
	ld hl, #_pbios
	call setp0
	pop hl
	call 0xF420
	ld hl, #_prom
	call setp0
	pop af			; the BIOS switched to our first bank
	call bankto
	pop iy
	pop ix
	ret
; in the RAM; ENASLT of the BIOS switches page 1
ustub:	push hl
	pop ix
	ld hl, #0xF7F6
	ld de, (0xF7F8)		; a string: there lie its length and address
	ld a, (0xF663)		; the type
	call 0xF420 + ujp - ustub
	ld a, (_ids + 1)
uslot:	ld h, #0x40
	call 0x0024
	ei
	ret
ujp:	jp (ix)
ustubend:

; the disk functions for machine code: F37Dh jumps to the hook at FEBCh, and that calls this here, with the BIOS in page 0. C = function, DE, HL
_bdosin::
	ld (_rhl), hl
	ld (_rde), de
	ld (_rbc), bc
	ld hl, #_prom
	call setp0
	ld a, (_bank)
	push af
	xor a
	call bankto
	call _dos
	pop af
	call bankto
	ld hl, #_pbios
	call setp0
	ei
	ld bc, (_rbc)
	ld de, (_rde)
	ld hl, (_rhl)
	ld a, (_ra)
	ret

; void hook(u16 addr): machine code of a program that adds statements to the BASIC (the hook of CMD). It gets HL = the text behind the word and drops the
; return address when the statement was its own; ra = 0 then. It sees the BIOS in page 0 and our bank 4 in page 1: there the entries lie that such code calls
_hook::	push ix
	push iy
	push hl
	ld a, #4
	call bankto
	pop ix
	jp hookgo
hookend: xor a
	call bankto
	pop iy
	pop ix
	ret

; ---- the start, in the first bank ----
	.area _DATA
_ids::	.ds 2			; the BIOS and this ROM as slot numbers of the BIOS (F000SSPP)
	.area _CODE1
; the BIOS looks for cartridges: the start waits until all of them are ready (a disk ROM may come after us)
init:	in a, (0xA8)
	ld c, a
	rrca
	rrca
	call slotno
	ld hl, #0xFEDA		; H.STKE: a call into this slot
	ld (hl), #0xF7
	inc hl
	ld (hl), a
	inc hl
	ld (hl), #<start
	inc hl
	ld (hl), #>start
	inc hl
	ld (hl), #0xC9
	ret
; A = slot, its number for page 1 -> F000SSPP
slotno:	and #3
	ld e, a
	ld d, #0
	ld hl, #0xFCC1
	add hl, de
	bit 7, (hl)
	ret z
	push de
	call secreg
	pop de
	and #0x0C
	or e
	or #0x80
	ret
; the register for the subslots of slot E (it is expanded)
secreg:	di
	in a, (0xA8)
	ld b, a
	and #0x3F
	rrc e
	rrc e
	or e
	out (0xA8), a
	ld a, (0xFFFF)
	cpl
	ld d, a
	ld a, b
	out (0xA8), a
	ld a, d
	ret
; what is in page C / 2 now -> the pair at HL
pair:	in a, (0xA8)
	call field
	ld e, a
	call x55
	ld (hl), a
	inc hl
	ld (hl), #0
	push hl
	ld d, #0
	ld hl, #0xFCC1
	add hl, de
	bit 7, (hl)
	pop hl
	ret z
	call secreg
	call field
	call x55
	ld (hl), a
	ret
field:	ld b, c
	inc b
1$:	dec b
	jr z, 2$
	rrca
	jr 1$
2$:	and #3
	ret
x55:	ld d, a
	add a, a
	add a, a
	or d
	ld d, a
	add a, a
	add a, a
	add a, a
	add a, a
	or d
	ret

; void bdosset(void): the jump at F37Dh, when no disk ROM has put its own there
_bdosset::
	ld hl, #0xFEBC
	ld (0xF37E), hl
	ld a, #0xC3
	ld (0xF37D), a
	ld (hl), #0xF7
	inc hl
	ld a, (_ids + 1)
	ld (hl), a
	inc hl
	ld (hl), #<_bdosin
	inc hl
	ld (hl), #>_bdosin
	inc hl
	ld (hl), #0xC9
	ret
start::	di
	ld sp, #STK
	ld hl, #0xF41F		; the variables of this program lie in KBUF
	ld de, #0xF420
	ld bc, #0x013E
	ld (hl), #0
	ldir
	ld hl, #0xF6E6		; and where the original has the variables of DEF FN
	ld de, #0xF6E7
	ld bc, #0x00DD
	ld (hl), #0
	ldir
	ld hl, #0xFB02
	ld de, #0xFB03
	ld bc, #0x001D
	ld (hl), #0
	ldir
	ld hl, #0xFB36		; not what the ROM of a disk drive keeps before it
	ld de, #0xFB37
	ld bc, #0x0079
	ld (hl), #0
	ldir
	ld hl, #0xFF4D		; and in hooks of the original BASIC
	ld de, #0xFF4E
	ld bc, #0x0059
	ld (hl), #0
	ldir
	ld hl, #ustub
	ld de, #0xF420
	ld bc, #ustubend - #ustub
	ldir
	in a, (0xA8)
	rrca
	rrca
	call slotno
	ld (_ids + 1), a
	ld hl, #_pbios
	ld c, #0
	call pair
	ld hl, #_prom
	ld c, #2
	call pair
	ld hl, #_pram
	ld c, #4
	call pair
	ld hl, #_pown		; the slot of page 3: main() tries it for page 2, too
	ld c, #6
	call pair
	ld a, (0xFCC1)		; EXPTBL: the slot of the BIOS
	ld (_ids), a
	ld a, (_pbios)
	and #3
	jr nz, 3$
	ld a, (_ids)
	and #0x80
	jr z, 4$
3$:	ld a, (_pbios + 1)
	and #0x0C
	ld e, a
	ld a, (_pbios)
	and #3
	or e
	ld (_ids), a
	and #3
	ld e, a
	ld d, #0
	ld hl, #0xFCC1
	add hl, de
	ld a, (hl)
	and #0x80
	ld hl, #_ids
	or (hl)
	ld (hl), a
4$:	ld a, (_ids + 1)	; page 0: the first time also the subslot of this ROM
	and #0x80
	ld (_cf0), a
	ld hl, #_prom
	call setp0
	ld hl, #_pbios
	ld de, #_prom
	call same
	ld (_cf0), a
	ld a, #0xC9
	ld (0xFEDA), a
	ld hl, (0xFC4A)		; HIMEM
	ld a, h
	cp #0xC1
	jr nc, 5$
	ld hl, #0xF380
5$:	dec h			; below the buffers for sectors
	dec h
	dec h
	ld sp, hl
	ei
	jp _main
; HL, DE -> two pairs: the same slot, but not the same subslot?
same:	ld a, (de)
	cp (hl)
	ld a, #0
	ret nz
	inc hl
	inc de
	ld a, (de)
	sub (hl)
	ret

	.area _CODE
setp1:	slotset 0xF3, _cf1
setp2:	slotset 0xCF, _cf2

; the second half of the interrupt: music and function keys (music.c)
isr2:	push de
	push ix
	push iy
	ld (spsave), sp
	ld sp, #STK		; the usual stack may lie in page 2
	ld hl, #_pown
	call setp2
	call _ptick
	ld hl, #_pram
	call setp2
	ld sp, (spsave)
	pop iy
	pop ix
	pop de
	pop hl			; these three: isr
	pop bc
	pop af
	ei
	ret

; void mreset(void), u8 mput(u8 v)
_mreset::
	ld hl, #_preset
	jr own
_mput::	ld hl, #_pput
own:	di
	ld (spsave), sp
	ld sp, #STK
	push af
	push hl
	ld hl, #_pown
	call setp2
	pop hl
	pop af
	call jphl
	push af
	ld hl, #_pram
	call setp2
	pop af
	ld sp, (spsave)
	ei
	ret
jphl:	jp (hl)

; void ocopy(void *to, const void *from): _on bytes between our own memory in page 2 and memory in page 3
_ocopy::
	di
	ld (spsave), sp
	ld sp, #STK
	push hl
	push de
	ld hl, #_pown
	call setp2
	pop hl
	pop de
	ld bc, (_on)
	ldir
	ld hl, #_pram
	call setp2
	ld sp, (spsave)
	ei
	ret

; the search of main(): u16 try1(void): the first two bytes of page 1 in slot pbk. u8 try2(void): is there memory in page 2 of slot pown?
_try1::	di			; an interrupt would find another slot in page 1
	ld hl, #_pbk
	call setp1
	xor a
	ld (0x6000), a
	ld de, (0x4000)
	push de
	ld hl, #_prom
	call setp1
	pop de
	ei
	ret
_try2::
	di
	ld (spsave), sp
	ld sp, #STK
	ld hl, #_pown
	call setp2
	ld hl, #0x8000
	ld a, (hl)
	ld b, a
	cpl
	ld (hl), a
	cp (hl)
	ld (hl), b
	ld c, #0
	jr nz, 1$
	inc c
1$:	push bc
	ld hl, #_pram
	call setp2
	pop bc
	ld sp, (spsave)
	ld a, c
	ei
	ret

_throw_::
	ld sp, (_basesp)
	xor a			; the first bank
	call bankto
	jp _errentry
_restart::
	ld sp, (_basesp)
	jp _run

	.area _CODE9		; free room between the entries 4C64h and 521Ch (build.js)
	.globl _entry, _tp
	.area _CODE5
; build.js puts "call 41A0h" at the places that the technical books on the MSX give for the entries of its BASIC
compat:	ld (_tp), hl
	ld hl, #_prom
	call setp0
; HL = the address of the entry + 3
	pop hl
	push ix
	push iy
	call _entry
	pop iy
	pop ix
	ld hl, #_pbios
	call setp0
	ei
	ld de, (_rde)
	ld hl, (_rhl)
	ld a, (_ra)
	dec a
	jr z, 1$		; ra = 1: the byte E is the result
	ld a, (hl)
	cp #0x3A		; Z = the end of the statement, C = a digit
	ret nc
	cp #0x30
	ccf
	inc a
	dec a
	ret
1$:	ld a, e
	or a
	ret
hookgo:	ld hl, #_pbios
	call setp0
	ei
	ld hl, #hookok
	push hl
	ld hl, #hookno
	push hl
	ld hl, (_tp)
	ld a, (hl)
	jp (ix)
hookno:	ld a, #1
	jr hookx
hookok:	ld (_tp), hl
	xor a
hookx:	ld (_ra), a
	ld hl, #_prom
	call setp0
	jp hookend
	.area _CODE

; void vouts(const u8 *p, u16 n)
_vouts::
	ld c, #0x98
1$:	outi
	dec de
	ld a, d
	or e
	jr nz, 1$
	ret

; page 1 gets the bank A. Keeps BC, DE
bankto::	push bc
	ld (_bank), a
	ld hl, #_prom
	or a
	jr z, 1$
	ld hl, #_pbk
1$:	ld c, a
	call setp1
	ld a, c
	dec a
	jp m, 2$
	ld (0x6000), a
2$:	pop bc
	ei
	ret

; a function of another bank; its arguments and its result are in registers
far5:	push af
	ld a, #4
	jr far
far4:	push af
	ld a, #3
	jr far
far3:	push af
	ld a, #2
	jr far
far2:	push af
	ld a, #1
far:	push hl
	ld hl, #_bank
	ld c, (hl)
	call bankto
	pop hl
	pop af
	push bc
	call 9$
	pop bc
	push af
	push hl
	ld a, c
	call bankto
	pop hl
	pop af
	ret
9$:	jp (iy)
	.macro bank2 name
	.globl name'_
name::	ld iy, #name'_
	jp far2
	.endm
	.macro bank5 name
	.globl name'_
name::	ld iy, #name'_
	jp far5
	.endm
	.macro bank4 name
	.globl name'_
name::	ld iy, #name'_
	jp far4
	.endm
	.macro bank3 name
	.globl name'_
name::	ld iy, #name'_
	jp far3
	.endm
	bank4 _point
	bank4 _xy
	bank4 _grpout
	bank4 _s_pset
	bank4 _s_line
	bank4 _s_circle
	bank4 _s_paint
	bank2 _s_draw
	bank4 _mask
	bank4 _drawto
	bank2 _s_play
	bank2 _openrow
	bank2 _plinit
	bank2 _getsprite
	bank2 _s_screen
	bank2 _s_color
	bank2 _s_put
	bank2 _s_sprite
	bank2 _s_vpoke
	bank2 _s_sound
	bank2 _numstr
	bank2 _dsin
	bank2 _dcos
	bank2 _dtan
	bank2 _datn
	bank2 _dexp
	bank2 _dlog
	bank2 _dsqr
	bank2 _dpow
	bank2 _drnd
	bank2 _val
	bank2 _vdpset
	bank2 _vdpget
	bank2 _base
	bank2 _baseset
	bank2 _set2
	bank2 _get2
	bank2 _color2
	bank4 _copy2
	bank4 _picrow
	bank4 _arrayof
	bank4 _pictarget
	bank4 _cls2
	bank2 _page
	bank3 _instr
	bank3 _inputs
	bank5 _crunch
	bank5 _listline
	bank3 _s_open
	bank3 _errtext
	bank3 _keytexts
	bank3 _s_midlet
	bank3 _s_width
	bank3 _s_locate
	bank3 _s_key
	.area _FIX
	bank5 _dos
	bank5 _macro
	bank5 _varptr
	bank5 _boot
	bank3 _dski
	bank2 _stamp
	bank2 _prompt
	bank2 _beep
	bank4 _unmark
	.area _CODE1
	bank2 _s_kanji
	.area _CODE2
	bank4 _kdots
	bank4 _logopf
	.area _FIX
	bank2 _turbo
; void chge(void), for bios(): H.CHGE with what the original has on the stack. Machine code that has a letter takes it all away and returns with the letter
_chge::	push hl
	push de
	push bc
	call 0xFDC2
	pop bc
	pop de
	pop hl
	xor a
	ret
; under a loader (boot.s)
dosgo::	ld a, #4
	call bankto
	jp _dos
	.area _CODE5		; only dos.c calls these
	bank3 _dossync
	bank3 _dphy
	.area _CODE
	bank2 _entry
	bank3 _s_close
	bank3 _s_field
	bank3 _s_get
	bank3 _s_putrec
	bank3 _s_lset
	bank3 _s_save
	bank3 _s_csave
	bank3 _s_bsave
	bank3 _s_bload
	bank3 _loadprog
	bank3 _s_files
	bank3 _s_kill
	bank3 _s_name
	bank3 _s_copy
	bank3 _picsave
	bank3 _picarr
	bank3 _s_call
	bank3 _closeall
	bank3 _close0
	bank3 _finsel
	bank3 _fgetc_
	bank3 _fchan
	bank3 _fput
	bank3 _fnum
	bank3 _s_maxfiles
	bank3 _finit

; ---- the third bank: tape and sectors ----
	.area _CODE3
; u16 tapeblk(u8 *to, u16 n): bytes from the tape -> how many are missing
_tapeblk::
	ld a, #0xE4
	jr tape
; u16 tapewr(u8 *from, u16 n): bytes to the tape
_tapewr::
	ld a, #0xED
tape:	push ix
	push hl
	push de
	ld ix, #0
	ld (_ra), a
	ld hl, #_pbios
	call setp0
	pop de
	pop hl
	ei
1$:	ld a, d
	or e
	jr z, 2$
	push hl
	push de
	ld a, (_ra)
	cp #0xE4
	jr z, 3$
	ld a, (hl)
	call 0x00ED
	jr 4$
3$:	call 0x00E4
4$:	pop de
	pop hl
	jr c, 2$
	ld c, a
	ld a, (_ra)
	cp #0xE4
	jr nz, 5$
	ld (hl), c
5$:	inc hl
	dec de
	jr 1$
2$:	push de
	ld hl, #_prom
	call setp0
	pop de
	pop ix
	ei
	ret

; u8 phydio(u16 sector, u8 *to): 0 = done, else the number of the error + 1. rbc: drive, 1 = write; disk = 2: through the BIOS
_dphy_::
_phydio::
	push ix
	push iy
	push hl
	push de
	ld a, (_disk)
	cp #2
	jr nz, 1$
	ld hl, #_pbios
	call setp0
	ei
1$:	pop hl
	pop de
	ld a, (_rbc + 1)
	rrca			; carry = write
	ld bc, #0x01F9
	ld a, (_disk)
	push af
	cp #2
	jr z, 2$
	pop af
	ld a, (_rbc + 1)
	rrca
	ld a, (_rbc)
	call 0x4010
	jr 3$
2$:	pop af
	ld a, (_rbc + 1)
	rrca
	ld a, (_rbc)
	call 0x0144
3$:	inc a
	jr c, 4$
	xor a
4$:	push af
	ld hl, #_prom
	call setp0
	pop af
	pop iy
	pop ix
	ei
	ret

; u8 callext(u8 slot, u16 addr): the CALL statement of a cartridge; HL = the text after the name, no carry = it was known
_callext::
	push ix
	push iy
	push de
	pop ix
	push af
	inc sp
	push af
	inc sp
	pop iy
	ld hl, #_pbios
	call setp0
	ei
	ld hl, (_tp)
	call 0x001C
	ld (_rhl), hl
	ld a, #0
	jr c, 1$
	ld hl, (_rhl)
	ld (_tp), hl
	inc a
1$:	push af
	ld hl, #_prom
	call setp0
	pop af
	pop iy
	pop ix
	ei
	ret

	.globl _mp, _me, _basesp, _cs, _vt, _var, _error, _tp
; ---- X name; in the texts of DRAW and PLAY: the text of that variable stands there ----
	.area _CODE6
; u8 *macro(u8 *to): _mp and _me = the text in a. When it has an X, that is a copy with all of them, written to the free memory from to on -> its end
_macro_::
	ex de, hl
	ld hl, (_a + 4)
	ld (_mp), hl
	ld a, (_a + 3)
	ld c, a
	ld b, a
	or a
	jr z, 2$
1$:	ld a, (hl)
	and #0xDF
	cp #0x58
	jr z, 3$
	inc hl
	djnz 1$
2$:	ld (_me), hl
	ret
3$:	ld hl, (_mp)
	ld b, c
	ld (_mp), de
	call inside
	ld (_me), de
	ret
; B bytes from HL to DE
inside:	push hl
	push de
	ld hl, #360		; a text that has itself inside: the stack is only 520 bytes
	add hl, sp
	ld de, (_basesp)
	or a
	sbc hl, de
	pop de
	pop hl
	jr c, 7$
1$:	ld a, b
	or a
	ret z
	ld a, (_cs + 1)
	dec a
	cp d
	jr c, 7$
	jr z, 7$
	ld a, (hl)
	inc hl
	dec b
	cp #0x3D		; =name; is a number
	jr nz, 3$
2$:	ld (de), a
	inc de
	ld a, b
	or a
	ret z
	ld a, (hl)
	cp #0x3B
	jr z, 1$
	inc hl
	dec b
	jr 2$
3$:	ld c, a
	and #0xDF
	cp #0x58
	ld a, c
	jr nz, 5$
	ld a, b
	or a
	jr z, 6$
	ld a, (hl)
	cp #0x3B
	jr z, 6$
	ld a, #1		; a number before it ends here
	ld (de), a
	inc de
	push de
	push bc
	ex de, hl
	ld hl, (_tp)
	push hl
	ld (_tp), de
	push de
	ld a, #1
	call _var
	pop hl
	pop bc
	ld (_tp), bc
	ld a, (_vt)
	cp #3
	ld a, #13
	jr nz, 8$
	pop bc
4$:	ld a, b
	or a
	ld a, #5
	jr z, 8$
	ld a, (hl)
	inc hl
	dec b
	cp #0x3B
	jr nz, 4$
	ex (sp), hl
	push bc
	ex de, hl
	ld b, (hl)
	inc hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	call inside
	pop bc
	pop hl
	ld a, #1
5$:	ld (de), a
	inc de
	jr 1$
6$:	ld a, #5
	jr 8$
7$:	ld a, #7
8$:	jp _error
