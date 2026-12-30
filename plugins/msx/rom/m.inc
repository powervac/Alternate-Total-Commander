; Short calls (rom.s, page 0). A character that the text must have, that it may have (NZ = it was there), a function of the BIOS below 100h,
; the next character that is no space (Z = the end), a byte, a whole number (DE)
	.macro NEED c
	rst 0x08
	.db c
	.endm
	.macro HAVE c
	rst 0x10
	.db c
	.endm
	.macro BIO n
	rst 0x18
	.db n
	.endm
	.macro CH
	rst 0x20
	.endm
	.macro EVB
	rst 0x28
	.endm
	.macro EVI
	rst 0x30
	.endm
LP	= 0x28
RP	= 0x29
COMMA	= 0x2C
EQ	= 0xEF
MINUS	= 0xF2
SCRMOD	= 0xFCAF
ATRBYT	= 0xF3F2
FORCLR	= 0xF3E9
BAKCLR	= 0xF3EA
STREND	= 0xF6C6
GX	= 0xFCB7
GY	= 0xFCB9
ACPAGE	= 0xFAF6
LOGOPR	= 0xFB02
DAC	= 0xF7F6
