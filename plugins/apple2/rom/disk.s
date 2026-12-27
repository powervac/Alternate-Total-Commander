; The ROM of the disk controller in slot 6: C600-C6FF, and C800-CFFF for the code. A disk may come back to C65C to load more sectors of
; track 41h: 26/27 = where to, 3D = sector, X = 60h; it then goes on at 0801. table = what a byte of the disk stands for (made by build.js).
 .module disk
 .area CODE (ABS)
dest = 0x26
slot = 0x2b
tmp = 0x3c
sector = 0x3d
track = 0x41
two = 0x300
q6l = 0xc08c

 .org 0xC600
 ldx #0x20 ; 20, 00, 03, 3C at C601, C603, C605, C607 = a disk that can be started
 ldy #0x00
 ldx #0x03
 stx *tmp
 jmp start
 .org 0xC65C
 jmp load
 .org 0xC6F8
go: jmp 0x0801
 .org 0xC6FF
 .byte 0 ; 16 sectors

 .org 0xC800
start: ldx #0x60
 stx *slot
 lda 0xc08e,x
 lda q6l,x
 lda 0xc08a,x
 lda 0xc089,x
 ldy #0x69 ; loaders of some games use this table
1$: lda table+0x96,y
 sta 0x36c,y
 dey
 bpl 1$
; the head to track 0: 80 half steps out
 ldy #80
2$: tya
 and #3
 asl a
 ora *slot
 tax
 lda 0xc081,x
 lda #0x56
 jsr 0xfca8
 lda 0xc080,x
 dey
 bpl 2$
 ldx *slot
 lda #0
 sta *dest
 sta *sector
 sta *track
 lda #8
 sta *dest+1

load: jsr mark
 cmp #0x96
 bne load
 jsr pair ; volume
 jsr pair
 sta *0x40 ; the track that was found: loaders move the head from here
 cmp *track
 bne load
 jsr pair
 cmp *sector
 bne load
 jsr mark
 cmp #0xad
 bne load
; 86 bytes with the two low bits, then 256 with the six high bits; each one is xored with the one before
 ldy #0x56
 sty *tmp
 lda #0
1$: ldy q6l,x
 bpl 1$
 eor table,y
 ldy *tmp
 dey
 sta two,y
 sty *tmp
 bne 1$
2$: ldy q6l,x
 bpl 2$
 eor table,y
 ldy *tmp
 sta [*dest],y
 iny
 sty *tmp
 bne 2$
3$: ldy q6l,x
 bpl 3$
 eor table,y
 bne load
 ldy #0
4$: ldx #0x55
5$: lda [*dest],y
 lsr two,x
 rol a
 lsr two,x
 rol a
 sta [*dest],y
 iny
 beq 6$
 dex
 bpl 5$
 bmi 4$
6$: ldx *slot
 inc *dest+1
 inc *sector
 lda *sector
 cmp 0x0800
 bcc load
 jmp go

; D5 AA and the byte after it in A
mark: lda q6l,x
 bpl mark
1$: cmp #0xd5
 bne mark
2$: lda q6l,x
 bpl 2$
 cmp #0xaa
 bne 1$
3$: lda q6l,x
 bpl 3$
 rts
; a byte written as two
pair: lda q6l,x
 bpl pair
 sec
 rol a
 sta *tmp
1$: lda q6l,x
 bpl 1$
 and *tmp
 rts

 .org 0xCD00
table:
