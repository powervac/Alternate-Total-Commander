; The replacement for the 12 KB ROM of an Apple II Plus: what games that start by themselves need. The addresses at F800-FFFF are the ones
; that programs call (Apple II Reference Manual, 1979); most of them only jump to the routines at E100-F1FF. There is no BASIC.
 .module monitor
 .area CODE (ABS)

wndlft = 0x20
wndwdth = 0x21
wndtop = 0x22
wndbtm = 0x23
ch = 0x24
cv = 0x25
gbas = 0x26
bas = 0x28
bas2 = 0x2a
h2 = 0x2c
v2 = 0x2d
mask = 0x2e
color = 0x30
invflg = 0x32
prompt = 0x33
ysav = 0x35
csw = 0x36
ksw = 0x38
a1 = 0x3c
a2 = 0x3e
a4 = 0x42

; ---- only in the Apple IIe with 128 KB: the 80 column card (40 columns here) and the ways to the other 64 KB. build.js keeps C000-CFFF apart
 .org 0xC300
 pha
 jsr setvid
 jsr setkbd
 pla
 jmp cout1_
 .org 0xC311
 jmp auxmove
 .org 0xC314
 jmp xfer
; A1-A2 -> A4, carry set = from the main memory into the other one, else back
auxmove: pha
 tya
 pha
 lda 0xc013
 pha
 lda 0xc014
 pha
 bcc 1$
 sta 0xc002
 sta 0xc005
 bcs 2$
1$: sta 0xc004
 sta 0xc003
2$: ldy #0
3$: lda [*a1],y
 sta [*a4],y
 inc *a4
 bne 4$
 inc *a4+1
4$: lda *a1
 cmp *a2
 lda *a1+1
 sbc *a2+1
 inc *a1
 bne 5$
 inc *a1+1
5$: bcc 3$
 sta 0xc004
 pla
 bpl 6$
 sta 0xc005
6$: sta 0xc002
 pla
 bpl 7$
 sta 0xc003
7$: pla
 tay
 pla
 rts
; to the address in 3ED: carry set = with the other memory, V set = with its zero page and stack
xfer: pha
 lda 0x03ed
 pha
 lda 0x03ee
 pha
 bcc 1$
 sta 0xc003
 sta 0xc005
 bcs 2$
1$: sta 0xc002
 sta 0xc004
2$: pla
 sta 0x03ee
 pla
 sta 0x03ed
 pla
 bvs 3$
 sta 0xc008
 jmp [0x03ed]
3$: sta 0xc009
 jmp [0x03ed]

; ---- the entries of a BASIC in ROM: DOS 3.3 looks at E000 (4C = Applesoft)
 .org 0xE000
 jmp nobasic
 jmp nobasic

; ---- the routines
 .org 0xE100
plot_: lsr a
 php
 jsr gbascalc_
 plp
 lda #0x0f
 bcc 1$
 lda #0xf0
1$: sta *mask
plot1_: lda [*gbas],y
 eor *color
 and *mask
 eor [*gbas],y
 sta [*gbas],y
 rts
hline_: jsr plot_
1$: cpy *h2
 bcs 2$
 iny
 jsr plot1_
 jmp 1$
2$: rts
vline_: pha
 jsr plot_
 pla
 cmp *v2
 bcs 1$
 adc #1
 jmp vline_
1$: rts
clrsc_: sty *v2
 ldy #39
1$: lda #0
 sta *color
 jsr vline_
 dey
 bpl 1$
 rts
; line A (0-23) -> its address: 01cd in the high byte, eabab000 in the low byte
gbascalc_: pha
 lsr a
 and #3
 ora #4
 sta *gbas+1
 pla
 pha
 and #0x18
 sta *gbas
 asl a
 asl a
 ora *gbas
 sta *gbas
 pla
 lsr a
 lda *gbas
 bcc 1$
 ora #0x80
 sta *gbas
1$: rts
bascalc_: pha
 lsr a
 and #3
 ora #4
 sta *bas+1
 pla
 pha
 and #0x18
 sta *bas
 asl a
 asl a
 ora *bas
 sta *bas
 pla
 lsr a
 lda *bas
 bcc 1$
 ora #0x80
 sta *bas
1$: rts
setcol_: and #0x0f
 sta *color
 asl a
 asl a
 asl a
 asl a
 ora *color
 sta *color
 rts
scrn_: lsr a
 php
 jsr gbascalc_
 lda [*gbas],y
 plp
 bcc 1$
 lsr a
 lsr a
 lsr a
 lsr a
1$: and #0x0f
 rts

init_: lda #0
 sta *0x48
 lda 0xc056
 lda 0xc054
settxt_: lda 0xc051
 lda #0
 beq setwnd_
setgr_: lda 0xc050
 lda 0xc053
 ldy #39
 jsr clrsc_
 lda #20
setwnd_: sta *wndtop
 lda #0
 sta *wndlft
 lda #40
 sta *wndwdth
 lda #24
 sta *wndbtm
 lda #23
tabv_: sta *cv
 jmp vtab_
vtab_: lda *cv
vtabz_: jsr bascalc_
 clc
 adc *wndlft
 sta *bas
 rts
setpwrc_: lda 0x3f3
 eor #0xa5
 sta 0x3f4
 rts

vidout_: cmp #0xa0
 bcs stoadv_
 cmp #0x80
 bcc stoadv_
 cmp #0x8d
 beq cr_
 cmp #0x8a
 beq lf_
 cmp #0x88
 beq bs_
bellc_: cmp #0x87
 bne 1$
 jmp bell1_
1$: rts
stoadv_: ldy *ch
 sta [*bas],y
advance_: inc *ch
 lda *ch
 cmp *wndwdth
 bcs cr_
 rts
bs_: dec *ch
 bpl bsend
 lda *wndwdth
 sta *ch
 dec *ch
up_: lda *cv
 cmp *wndtop
 beq bsend
 bcc bsend
 dec *cv
 jmp vtab_
bsend: rts
cr_: lda #0
 sta *ch
lf_: inc *cv
 lda *cv
 cmp *wndbtm
 bcc vtabz_
 dec *cv
scroll_: lda *wndtop
1$: pha
 jsr vtabz_
 lda *bas
 sta *bas2
 lda *bas+1
 sta *bas2+1
 pla
 clc
 adc #1
 cmp *wndbtm
 bcs 3$
 pha
 jsr vtabz_
 ldy *wndwdth
 dey
2$: lda [*bas],y
 sta [*bas2],y
 dey
 bpl 2$
 pla
 jmp 1$
3$: ldy #0
 jsr cleolz_
 jmp vtab_
cleolz_: lda #0xa0
1$: sta [*bas],y
 iny
 cpy *wndwdth
 bcc 1$
 rts
home_: lda #0
 sta *ch
 lda *wndtop
 sta *cv
clreop_: lda *cv
 jsr vtabz_
 ldy *ch
 lda *cv
1$: pha
 jsr cleolz_
 pla
 clc
 adc #1
 cmp *wndbtm
 bcs 2$
 pha
 jsr vtabz_
 ldy #0
 pla
 jmp 1$
2$: jmp vtab_
bell1_: lda #0x40
 jsr wait
 ldy #0xc0
bell2_: lda #0x0c
 jsr wait
 lda 0xc030
 dey
 bne bell2_
 rts

rdkey_: ldy *ch
 lda [*bas],y
 pha
 and #0x3f
 ora #0x40
 sta [*bas],y
 pla
 jmp [ksw]
keyin_: inc *0x4e
 bne 1$
 inc *0x4f
1$: bit 0xc000
 bpl keyin_
 sta [*bas],y
 lda 0xc000
 bit 0xc010
 rts
getlnz_: jsr crout
getln_: lda *prompt
 jsr cout
getln1_: ldx #0
nxtchar_: jsr rdkey
 cmp #0x88
 bne 1$
 cpx #0
 beq nxtchar_
 dex
 jsr cout
 jmp nxtchar_
1$: cmp #0xe0
 bcc 2$
 and #0xdf
2$: sta 0x200,x
 cmp #0x8d
 beq 3$
 jsr cout
 inx
 bne nxtchar_
 beq getlnz_
3$: jsr clreol
 jmp crout
prbyte_: pha
 lsr a
 lsr a
 lsr a
 lsr a
 jsr prhex2
 pla
prhex_: and #0x0f
prhex2: ora #0xb0
 cmp #0xba
 bcc 1$
 adc #6
1$: jmp cout
prbl2_: lda #0xa0
 jsr cout
 dex
 bne prbl2_
 rts
cout1_: cmp #0xa0
 bcc coutz_
 and *invflg
coutz_: sty *ysav
 pha
 jsr vidout_
 pla
 ldy *ysav
 rts
nxta4_: inc *a4
 bne nxta1_
 inc *a4+1
nxta1_: lda *a1
 cmp *a2
 lda *a1+1
 sbc *a2+1
 inc *a1
 bne 1$
 inc *a1+1
1$: rts
move_: lda [*a1],y
 sta [*a4],y
 jsr nxta4_
 bcc move_
 rts
; A = slot, 0 = keyboard / screen
inport_: ldx #ksw
 ldy #<keyin
 bne io1
outport_: ldx #csw
 ldy #<cout1
io1: and #0x0f
 beq 1$
 ora #0xc0
 ldy #0
 beq 2$
1$: lda #0xfd
2$: sta *1,x
 sty *0,x
 rts
save_: sta *0x45
 stx *0x46
 sty *0x47
 php
 pla
 sta *0x48
 tsx
 stx *0x49
 cld
 rts
restore_: lda *0x48
 pha
 lda *0x45
 ldx *0x46
 ldy *0x47
 plp
 rts

irq_: sta *0x45
 pla
 pha
 and #0x10
 bne 1$
 jmp [0x3fe]
1$: lda *0x45
 jmp [0x3f0]

reset_: cld
 jsr quiet
 lda 0xc058
 lda 0xc05a
 lda 0xc05d
 lda 0xc05f
 lda 0xcfff
 bit 0xc010
 jsr bell
 lda 0x3f3
 eor #0xa5
 cmp 0x3f4
 bne 1$
 jmp [0x3f2]
; switched on: the vectors, then the first card with a disk, from slot 7 down
1$: jsr home
 lda #<nobasic
 sta 0x3f0
 sta 0x3f2
 sta 0x3fe
 sta 0x3fc
 lda #>nobasic
 sta 0x3f1
 sta 0x3f3
 sta 0x3ff
 sta 0x3fd
 lda #0x4c
 sta 0x3fb
 jsr setpwrc_
 lda #0
 sta *0
 lda #0xc7
scan: sta *1
 ldy #1
 lda [*0],y
 cmp #0x20
 bne sloop_
 ldy #3
 lda [*0],y
 bne sloop_
 ldy #5
 lda [*0],y
 cmp #0x03
 bne sloop_
 ldy #7
 lda [*0],y
 cmp #0x3c
 bne sloop_
 jmp [0]
sloop_: dec *1
 lda *1
 cmp #0xc0
 bne scan
quiet: jsr setnorm
 jsr init_
 jsr setvid
 jmp setkbd

; something wants BASIC or another part of the original ROM
nobasic: cld
 ldx #0xff
 txs
 jsr quiet
 jsr home_
 lda #0
 sta 0x3f4 ; Reset starts the disk again
 tax
1$: lda text,x
 beq 2$
 ora #0x80
 jsr cout1_
 inx
 bne 1$
2$: jmp 2$
text: .byte 13,13
 .ascii "THIS PROGRAM NEEDS THE ROM OF AN"
 .byte 13
 .ascii "APPLE II (IT HAS THE BASIC IN IT)."
 .byte 13,13
 .ascii "CHOOSE THE ROM FILE IN"
 .byte 13
 .ascii "ALTERNATE COMMANDER: CONFIGURATION >"
 .byte 13
 .ascii "DOWNLOAD ADDITIONAL SOFTWARE."
 .byte 0

; ---- graphics routines of the BASIC that programs in machine code call
hgr_: lda 0xc054
 lda 0xc053
 lda #0x20
 bne hgr3
hgr2_: lda 0xc055
 lda 0xc052
 lda #0x40
hgr3: sta *0xe6
 lda 0xc057
 lda 0xc050
hclr_: lda #0
bkgnd_: sta *0x1c
 lda *0xe6
 sta *0x1b
 ldy #0
 sty *0x1a
 ldx #0x20
1$: lda *0x1c
2$: sta [*0x1a],y
 iny
 bne 2$
 inc *0x1b
 dex
 bne 1$
 rts

 .org 0xF3D8
 jmp hgr2_
 .org 0xF3E2
 jmp hgr_
 .org 0xF3F2
 jmp hclr_
 .org 0xF3F6
 jmp bkgnd_

; ---- the entries of the monitor
 .org 0xF800
 jmp plot_
 .org 0xF80E
 jmp plot1_
 .org 0xF819
 jmp hline_
 .org 0xF828
 jmp vline_
 .org 0xF832
 ldy #47
 bne clrsc
 ldy #39
clrsc: jmp clrsc_
 .org 0xF847
 jmp gbascalc_
 .org 0xF85F
 lda *color
 clc
 adc #3
 .org 0xF864
 jmp setcol_
 .org 0xF871
 jmp scrn_
 .org 0xF941
 jsr prbyte_
 txa
 jmp prbyte_
 ldx #3
 jmp prbl2_
 .org 0xFA40
 jmp irq_
 .org 0xFA62
reset: jmp reset_
 .org 0xFABA
 jmp sloop_ ; a card without a disk goes on with the next slot
; paddle X -> Y: 11 cycles for each step, as programs expect it
 .org 0xFB1E
 lda 0xc070
 ldy #0
 nop
 nop
1$: lda 0xc064,x
 bpl 2$
 iny
 bne 1$
 dey
2$: rts
 .org 0xFB2F
 jmp init_
 .org 0xFB39
 jmp settxt_
 .org 0xFB40
 jmp setgr_
 .org 0xFB4B
 jmp setwnd_
 .org 0xFB5B
 jmp tabv_
 .org 0xFB6F
 jmp setpwrc_
 .org 0xFBB3
 .byte 0xea ; an Apple II Plus
 .org 0xFBC1
 jmp bascalc_
 .org 0xFBD9
 jmp bellc_
 .org 0xFBDD
 jmp bell1_
 .org 0xFBE4
 jmp bell2_
 .org 0xFBF0
 jmp stoadv_
 .org 0xFBF4
 jmp advance_
 .org 0xFBFD
 jmp vidout_
 .org 0xFC10
 jmp bs_
 .org 0xFC1A
 jmp up_
 .org 0xFC22
 lda *cv
 jmp vtabz_
 .org 0xFC42
 jmp clreop_
 .org 0xFC58
home: jmp home_
 .org 0xFC62
 jmp cr_
 .org 0xFC66
 jmp lf_
 .org 0xFC70
 jmp scroll_
 .org 0xFC9C
clreol: ldy *ch
 jmp cleolz_
; (26 + 27 A + 5 A * A) / 2 cycles
 .org 0xFCA8
wait: sec
1$: pha
2$: sbc #1
 bne 2$
 pla
 sbc #1
 bne 1$
 rts
 .org 0xFCB4
 jmp nxta4_
 .org 0xFCBA
 jmp nxta1_
 .org 0xFD0C
rdkey: jmp rdkey_
 .org 0xFD18
 jmp [ksw]
keyin: jmp keyin_
 .org 0xFD35
 jmp rdkey_
 .org 0xFD67
 jmp getlnz_
 jmp getln_
 .org 0xFD6F
 jmp getln1_
 .org 0xFD75
 jmp nxtchar_
 .org 0xFD8B
 jsr clreol
crout: lda #0x8d
 bne cout
 .org 0xFDDA
 jmp prbyte_
 .org 0xFDE3
 jmp prhex_
 .org 0xFDED
cout: jmp [csw]
cout1: jmp cout1_
 .org 0xFDF6
 jmp coutz_
 .org 0xFE1F
 rts ; programs ask here whether it is an Apple IIgs: carry stays set = no
 .org 0xFE2C
 jmp move_
 .org 0xFE80
 ldy #0x3f
 bne setflg
setnorm: ldy #0xff
setflg: sty *invflg
 rts
setkbd: lda #0
 jmp inport_
 .org 0xFE93
setvid: lda #0
 jmp outport_
 .org 0xFF3A
bell: lda #0x87
 jmp cout
 .org 0xFF3F
 jmp restore_
 .org 0xFF4A
 jmp save_
 .org 0xFF58
 rts
 jmp reset_
 .org 0xFF65
 jmp nobasic
 .org 0xFF69
 jmp nobasic
 .org 0xFFFA
 .word 0x03fb
 .word reset
 .word 0xfa40
