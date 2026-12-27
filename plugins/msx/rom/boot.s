; A disk that starts with its first sector. The loader gets the machine as from the ROM of a disk drive: C000h-C1FFh is the sector, C01Eh is called twice.
; The first time (no carry) the BIOS is in page 0, the second time (carry) memory with the entries 000Ch, 0014h, 001Ch, 0024h, 0030h, 0038h; HL = F323h,
; DE = F368h, in page 1 our last bank with the entries of a disk ROM (4010h ..., see build.js). When it comes back, BASIC starts.
	.module boot
	.globl _dos, _on, _rbc, _rde, _rhl, _ra, _pbios, _prom, _pbk, bankto, start, dosgo, _bootgo, dskio, bootend, dskchg
BR	= 0xEF40		; the code below runs there
TOP	= 0xEA06		; a program of MSX-DOS has memory up to here
SBUF	= 0xEB00		; the buffer for a sector
SAVE	= 0xED00		; F41Fh-F55Eh, where our variables lie: the loader sees its own bytes there, a disk function ours
KBUF	= 0xF41F
	.area _CODE7
	.macro at op, lab
	op BR + (lab - ramc)
	.endm
	.macro in2 reg, lab
	ld reg, (BR + (lab - ramc))
	.endm
	.macro to2 lab, reg
	ld (BR + (lab - ramc)), reg
	.endm
	.macro is2 reg, lab
	ld reg, #(BR + (lab - ramc))
	.endm

_bootgo::
	di
	ex af, af'		; 1 = no loader, but the programs of MSX-DOS (r_sh)
	ld sp, #0xE000
	ld hl, (0xFFA3)		; secbuf
	ld de, #0xC000
	ld bc, #0x200
	ldir
	ld hl, #ramc
	ld de, #BR
	ld bc, #(ramend - ramc)
	ldir
	ex af, af'
	to2 isdos, a
	ld hl, #SBUF
	ld (0xFFA3), hl
	ld (0xFC4A), hl
	call 9$			; the slots of now: page 0 this ROM, page 1 this bank
	to2 scfg, de
	ld a, d
	rlca
	rlca
	and #3
	ld c, a			; the slot of page 3
	ld b, #0
	ld hl, #0xFCC1
	add hl, bc
	ld a, (hl)
	and #0x80
	to2 exp3, a
	ld a, c			; memory in pages 0 and 1, too
	add a, a
	add a, a
	or c
	ld b, a
	ld a, d
	and #0xF0
	or b
	ld h, a
	ld a, e
	rlca
	rlca
	and #3
	ld l, a
	add a, a
	add a, a
	or l
	ld b, a
	ld a, e
	and #0xF0
	or b
	ld l, a
	to2 rcfg, hl
	ld a, h
	and #3
	ld b, a
	ld a, l
	and #3
	ld c, a
	to2 cram, bc
	; the number of the slot with the memory, as the BIOS wants it
	in2 a, exp3
	or a
	ld a, b
	jr z, 1$
	ld a, c
	add a, a
	add a, a
	or b
	or #0x80
1$:	ld hl, #0xF341
	ld b, #4
2$:	ld (hl), a
	inc hl
	djnz 2$
	ld a, (_pbios)
	and #3
	ld b, a
	ld a, (_pbios + 1)
	and #3
	ld c, a
	to2 cbios, bc
	ld a, (_prom)		; the slots for the start of BASIC: page 0 the BIOS, page 1 the first part of this ROM
	and #0x0C
	or b
	ld b, a
	ld a, d
	and #0xF0
	or b
	ld h, a
	ld a, (_prom + 1)
	and #0x0C
	or c
	ld b, a
	ld a, e
	and #0xF0
	or b
	ld l, a
	to2 bcfg, hl
	ld a, (_pbk)		; the slot of our banks
	and #3
	ld c, a
	ld b, #0
	ld hl, #0xFCC1
	add hl, bc
	ld a, (hl)
	and #0x80
	jr z, 3$
	ld a, (_pbk + 1)
	and #0x0C
	or #0x80
3$:	or c
	ld (0xF348), a
	ld (0xFFA8), a
	ld a, #0xF7		; H.PHYD
	ld (0xFFA7), a
	ld hl, #0x4010
	ld (0xFFA9), hl
	ld a, #0xC9
	ld (0xFFAB), a
	ld a, #1
	ld (0xF347), a
	ld hl, #sysj		; F365h-F37Fh
	ld de, #0xF365
	ld bc, #27
	ldir
	is2 hl, perr
	ld (0xF323), hl
	is2 hl, perr
	ld (0xF325), hl
	ld hl, #KBUF		; from here on our variables are asleep
	ld de, #SAVE
	ld bc, #320
	ldir
	; is there memory in page 0?
	in2 bc, cram
	at call, p0put
	ld hl, #0
	ld a, (hl)
	cpl
	ld (hl), a
	cp (hl)
	jp nz, BR + (r_end - ramc)
	at call, zpage
	in2 a, isdos
	or a
	jp nz, BR + (r_sh - ramc)
	in2 bc, cbios
	at call, p0put
	ld a, #3
	ld (0x6000), a
	ld sp, #0xC200
	ld bc, #0
	ld de, #0xF368
	ld hl, #0xF323
	xor a
	ei
	call 0xC01E
	di
	ld sp, #0xC200
	in2 bc, cram
	at call, p0put
	is2 hl, r_end
	push hl
	ld bc, #0
	ld de, #0xF368
	ld hl, #0xF323
	xor a
	scf
	ei
	jp 0xC01E
9$:	in a, (0xA8)
	ld d, a
	ld a, (0xFFFF)
	cpl
	ld e, a
	ret
sysj:	in a, (0xA8)		; F365
	ret
	jp BR + (r_rom - ramc)	; F368: page 1 = the disk ROM
	jp BR + (r_ram - ramc)	; F36B: page 1 = memory
	jp BR + (r_ldir - ramc)	; F36E: LDIR with memory in page 1
	ld a, #0x1A		; F371: AUX
	ret
	ret			; F374
	nop
	nop
	ret
	nop
	nop
	ret
	nop
	nop
	jp BR			; F37D

; the entries 4010h and 4019h (4022h) of this bank
dskio::	jp BR + (r_dsk - ramc)
bootend:: jp BR + (r_end - ramc)
dskchg::	ld b, #1		; the disk is the same
	or a
	ret

ramc:	jp BR + (r_bdos - ramc)
	jp BR + (r_copy - ramc)	; EF43h: dos.c
scfg:	.ds 2			; pairs of FFFFh, A8h: our own slots, memory everywhere, for the start of BASIC, for copying
rcfg:	.ds 2
bcfg:	.ds 2
ccfg:	.ds 2
cbios:	.ds 2			; page 0: subslot, slot
cram:	.ds 2
isdos:	.db 0			; programs of MSX-DOS, where the next line of AUTOEXEC.BAT begins
vpos:	.dw 0
exp3:	.ds 1			; the slot of page 3 has subslots
perr:	.dw BR + (r_ret - ramc)
vhl:	.ds 2
vaf:	.ds 2
vbc:	.ds 2
vfl:	.ds 2
vto:	.ds 2
vcfg:	.ds 2
vtmp:	.ds 2
vix:	.ds 2
vsl:	.ds 2
ssp:	.ds 2
sbc:	.ds 2
sde:	.ds 2
shl:	.ds 2
saf:	.ds 2

jumps:	.db 0x0C
	.dw BR + (r_rd - ramc)
	.db 0x14
	.dw BR + (r_wr - ramc)
	.db 0x1C
	.dw BR + (r_calslt - ramc)
	.db 0x24
	.dw BR + (r_ena - ramc)
	.db 0x30
	.dw BR + (r_callf - ramc)
	.db 0x38
	.dw BR + (r_int - ramc)
	.db 0
; page 0 is memory: 0000h-00FFh empty but for the entries of the BIOS
zpage:	ld hl, #0
	ld b, l
1$:	ld (hl), #0
	inc hl
	djnz 1$
	is2 de, jumps
2$:	ld a, (de)
	or a
	ret z
	ld l, a
	ld h, #0
	ld (hl), #0xC3
	inc hl
	inc de
	ld a, (de)
	ld (hl), a
	inc hl
	inc de
	ld a, (de)
	ld (hl), a
	inc de
	jr 2$
; the next program of AUTOEXEC.BAT at 0100h, memory everywhere, its top is in 0006h; also when one has ended
r_sh:	di
	ld sp, #TOP
	in2 a, isdos
	or a
	jp z, BR + (r_end - ramc)
	in2 de, rcfg
	at call, cfg
	ld a, #3		; the memory mapper
	out (0xFC), a
	dec a
	out (0xFD), a
	dec a
	out (0xFE), a
	at call, zpage
	ld a, #0xC3
	ld (0x0000), a
	ld (0x0005), a
	ld (TOP), a
	is2 hl, r_sh
	ld (0x0001), hl
	ld hl, #TOP
	ld (0x0006), hl
	ld hl, #BR
	ld (TOP + 1), hl
	in2 hl, vpos
	ld c, #0xF0
	call BR
	to2 vpos, hl
	or a
	jp nz, BR + (r_end - ramc)
	ld h, a
	ld l, a
	push hl
	ei
	jp 0x0100

gcfg:	in a, (0xA8)
	ld d, a
	ld a, (0xFFFF)
	cpl
	ld e, a
	ret
cfg:	di
	ld a, d
	out (0xA8), a
	in2 a, exp3
	or a
	ret z
	ld a, e
	ld (0xFFFF), a
	ret
p0get:	in a, (0xA8)
	and #3
	ld b, a
	ld a, (0xFFFF)
	cpl
	and #3
	ld c, a
	ret
p0put:	di
	in a, (0xA8)
	and #0xFC
	or b
	out (0xA8), a
	in2 a, exp3
	or a
	ret z
	ld a, (0xFFFF)
	cpl
	and #0xFC
	or c
	ld (0xFFFF), a
	ret
; A = a slot number -> BC for p0put
pslot:	ld c, a
	and #3
	ld b, a
	ld a, c
	rrca
	rrca
	and #3
	ld c, a
	ret

; RDSLT, WRSLT, ENASLT: page 0 by ourselves, the others by the BIOS
r_rd:	ld c, a
	ld a, h
	cp #0x40
	ld a, c
	jr c, 1$
	at call, via
	.dw 0x000C
1$:	push af
	at call, p0get
	pop af
	push bc
	at call, pslot
	at call, p0put
	ld e, (hl)
	pop bc
	at call, p0put
	ld a, e
	ret
r_wr:	ld c, a
	ld a, h
	cp #0x40
	ld a, c
	jr c, 1$
	at call, via
	.dw 0x0014
1$:	push af
	at call, p0get
	pop af
	push bc
	at call, pslot
	at call, p0put
	ld (hl), e
	pop bc
	at jp, p0put
r_ena:	ld c, a
	ld a, h
	cp #0x40
	ld a, c
	jr c, 1$
	at call, via
	.dw 0x0024
1$:	at call, pslot
	at jp, p0put

; the routine of the BIOS whose address follows, with all registers
via:	di
	to2 vhl, hl
	push af
	pop hl
	to2 vaf, hl
	pop hl
	ld a, (hl)
	inc hl
	ld h, (hl)
	ld l, a
	to2 vto, hl
	to2 vbc, bc
	in2 bc, cbios
	to2 vcfg, bc
vgo:	at call, p0get
	push bc
	in2 bc, vcfg
	at call, p0put
	is2 hl, vback
	push hl
	in2 hl, vto
	push hl
	in2 hl, vaf
	push hl
	in2 bc, vbc
	in2 hl, vhl
	pop af
	ret
vback:	push af
	ld a, i			; P/V = interrupts are allowed
	di
	to2 vhl, hl
	push af
	pop hl
	to2 vfl, hl
	pop hl
	to2 vaf, hl
	to2 vbc, bc
	pop bc
	at call, p0put
	in2 bc, vbc
	in2 hl, vaf
	push hl
	in2 a, vfl
	in2 hl, vhl
	bit 2, a
	jr z, 1$
	pop af
	ei
	ret
1$:	pop af
	ret
r_callf: di
	to2 vtmp, hl
	pop hl
	push af
	ld a, (hl)
	ld (BR + (vsl + 1 - ramc)), a
	inc hl
	ld a, (hl)
	to2 vix, a
	inc hl
	ld a, (hl)
	ld (BR + (vix + 1 - ramc)), a
	inc hl
	pop af
	push hl
	in2 ix, vix
	in2 iy, vsl
	in2 hl, vtmp
r_calslt: di
	to2 vhl, hl
	to2 vbc, bc
	push af
	pop hl
	to2 vaf, hl
	push ix
	pop hl
	ld a, h
	cp #0x40
	jr c, 1$
	ld hl, #0x001C
	in2 bc, cbios
	jr 2$
1$:	push iy
	pop af
	at call, pslot
2$:	to2 vto, hl
	to2 vcfg, bc
	at jp, vgo
r_int:	push af
	push bc
	at call, p0get
	push bc
	in2 bc, cbios
	at call, p0put
	call 0x0038
	di
	pop bc
	at call, p0put
	pop bc
	pop af
	ei
r_ret:	ret

; page 1 = our bank / memory
r_rom:	push hl
	in2 hl, scfg
	at call, p1put
	ld a, #3
	ld (0x6000), a
	pop hl
	ret
r_ram:	push hl
	in2 hl, rcfg
	at call, p1put
	pop hl
	ret
p1put:	push de
	at call, gcfg
	ld a, d
	xor h
	and #0xF3
	xor h
	ld d, a
	ld a, e
	xor l
	and #0xF3
	xor l
	ld e, a
	at call, cfg
	pop de
	ret
r_ldir:	at call, r_ram
	ldir
	at jp, r_rom
; for dos.c: _on bytes from DE to HL; one side is the memory of the loader
r_copy:	push hl
	ld bc, (_on)
	push de
	at call, gcfg
	pop hl
	ex (sp), hl
	push de
	in2 de, ccfg
	at call, cfg
	pop de
	ex de, hl		; DE = to, HL = the slots of now
	ex (sp), hl		; HL = from
	ldir
	pop de
	at call, cfg
	ei
	ret
; F37Dh
r_bdos:	di
	ld a, c			; the program ends
	or a
	jp z, BR + (r_sh - ramc)
	cp #0x62
	jp z, BR + (r_sh - ramc)
	to2 ssp, sp
	ld sp, #BR
	push ix
	push iy
	to2 sbc, bc
	to2 sde, de
	to2 shl, hl
	at call, gcfg
	push de
	in2 hl, rcfg
	ld a, h
	xor d
	and #0xCF
	xor d
	ld b, a
	ld a, l
	xor e
	and #0xCF
	xor e
	ld c, a
	to2 ccfg, bc
	at call, xch
	in2 de, scfg
	at call, cfg
	in2 hl, sbc
	ld (_rbc), hl
	in2 hl, sde
	ld (_rde), hl
	in2 hl, shl
	ld (_rhl), hl
	ei
	call dosgo
	di
	ld hl, (_rbc)
	to2 sbc, hl
	ld hl, (_rde)
	to2 sde, hl
	ld hl, (_rhl)
	to2 shl, hl
	ld a, (_ra)
	to2 saf, a
	at call, xch
	pop de
	at call, cfg
	pop iy
	pop ix
	in2 bc, sbc
	in2 de, sde
	in2 hl, shl
	in2 a, saf
	in2 sp, ssp
	or a
	ei
	ret
xch:	ld hl, #KBUF
	ld de, #SAVE
	ld b, #160
1$:	ld a, (de)
	ld c, (hl)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc de
	ld a, (de)
	ld c, (hl)
	ld (hl), a
	ld a, c
	ld (de), a
	inc hl
	inc de
	djnz 1$
	ret
; sectors as at 4010h; one after the other, through the buffer when they belong into page 1: there the ROM is
r_dsk:	push af
	ld a, #1		; a bank with the place where the emulator does it
	ld (0x6000), a
	ld a, b
	or a
	jr z, 9$
	ld a, h
	add a, #2
	cp #0x40
	jr c, 1$
	ld a, h
	cp #0x80
	jr c, 2$
1$:	pop af
	push af
	push bc
	push de
	push hl
	ld b, #1
	call 0x4010
	jr 5$
2$:	pop af
	push af
	push bc
	push de
	push hl
	jr nc, 3$
	push af			; write
	push bc
	push de
	ld de, #SBUF
	ld bc, #512
	at call, r_ldir
	pop de
	pop bc
	pop af
	at call, r_d1
	jr 5$
3$:	at call, r_d1
	jr c, 5$
	pop de
	push de
	push af
	ld hl, #SBUF
	ld bc, #512
	at call, r_ldir
	pop af
5$:	pop hl
	pop de
	pop bc
	jr c, 8$
	inc de
	inc h
	inc h
	dec b
	pop af
	jr r_dsk
8$:	inc sp			; an error: A = its number, B = the sectors that are left
	inc sp
	push af
	ld a, #3
	ld (0x6000), a
	pop af
	ei
	ret
9$:	pop af
	ld a, #3
	ld (0x6000), a
	xor a
	ei
	ret
; the loader gave up: BASIC
r_end:	di
	ld sp, #BR
	ld a, #0xC9
	ld (0xFD9A), a
	ld (0xFD9F), a
	ld (0xFFA7), a
	in2 de, bcfg
	at call, cfg
	ld hl, #0x5AA5
	ld (0xF31E), hl
	ld hl, #0xF380
	ld (0xFC4A), hl
	jp start
r_d1:	push af
	ld a, #1
	ld (0x6000), a
	pop af
	ld hl, #SBUF
	ld b, #1
	jp 0x4010
ramend:
