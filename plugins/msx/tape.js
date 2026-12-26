'use strict';
// Cassettes (.cas) and disks (.dsk) need the BASIC of a real MSX, which C-BIOS does not have: the user gives the BIOS (32 KB), for disks also the
// ROM of a disk drive (16 KB; any MSX drive, the emulator replaces its routines for the hardware). A disk starts by itself. For a tape the key F1 gets the command
// that loads the tape, so it does not matter which keyboard layout the BIOS is made for.
const CAS = [0x1f, 0xa6, 0xde, 0xba, 0xcc, 0x13, 0x7d, 0x74];

/** the commands that start the first program of a tape, null = not a tape of the MSX */
function tapeCommands(d) {
  if (!CAS.every((x, i) => d[i] === x)) return null;
  const type = d[8];
  if (![...d.subarray(8, 18)].every((x) => x === type)) return ['BLOAD"CAS:",R\r']; // no name block
  if (type === 0xd3) return ['CLOAD\r', 'RUN\r']; // BASIC in its short form
  return [type === 0xea ? 'RUN"CAS:"\r' : 'BLOAD"CAS:",R\r']; // BASIC as text, else machine code
}

/** a BASIC program (.bas) as a tape: text in blocks of 256 bytes, or the short form (first byte FFh) in one piece */
function basicTape(d) {
  const name = [...'BASIC '].map((c) => c.charCodeAt(0));
  const out = [];
  const block = (bytes) => { while (out.length % 8) out.push(0); out.push(...CAS); for (const x of bytes) out.push(x); };
  if (d[0] === 0xff) {
    block(Array(10).fill(0xd3).concat(name));
    block([...d.subarray(1), 0, 0, 0, 0, 0, 0, 0]); // ten zeros end the program
    return new Uint8Array(out);
  }
  const text = [];
  for (let i = 0; i < d.length && d[i] !== 0x1a; i++) {
    if (d[i] === 13 || d[i] === 10) { if (d[i] === 13 && d[i + 1] === 10) i++; text.push(13, 10); } else text.push(d[i]);
  }
  if (text[text.length - 1] !== 10) text.push(13, 10);
  do text.push(0x1a); while (text.length % 256);
  block(Array(10).fill(0xea).concat(name));
  for (let i = 0; i < text.length; i += 256) block(text.slice(i, i + 256));
  return new Uint8Array(out);
}

/** the BIOS with the commands on F1, F2 ...; null when it has no BASIC (its table of the ten keys starts with "color ") */
function biosWithCommands(rom, commands) {
  if (rom.length !== 32768) return null;
  const key = [...'color '].map((c) => c.charCodeAt(0)).concat(Array(10).fill(0));
  let at = -1;
  for (let i = 0; i < rom.length - 160 && at < 0; i++) if (key.every((x, k) => rom[i + k] === x)) at = i;
  if (at < 0) return null;
  const out = rom.slice();
  commands.forEach((text, n) => { for (let k = 0; k < 16; k++) out[at + n * 16 + k] = k < text.length ? text.charCodeAt(k) : 0; });
  return out;
}

/** sectors of 512 bytes without a header; the .dsk of other computers has one */
const isMsxDisk = (d) => d.length >= 163840 && d.length % 512 === 0 && !/^(MV - CPC|EXTENDED)/.test(String.fromCharCode(...d.subarray(0, 8)));
const isDiskRom = (d) => d.length === 16384 && d[0] === 0x41 && d[1] === 0x42;

/** a European MSX with 64 KB; 66 = the BIOS with the cassette routines of the emulator: a tape loads at once; 21 = the same for a disk ROM */
const machineIni = (disk) => `[Video]
version=TMS9929A
vram size=16kB

[CMOS]
Enable CMOS=0
Battery Backed=0

[Subslotted Slots]
slot 0=0
slot 1=0
slot 2=0
slot 3=${disk ? 1 : 0}

[External Slots]
slot A=1 0
slot B=2 0

[FDC]
Count=2
[CPU]
Z80 Frequency=3579545Hz
[Board]
type=MSX
[Slots]
0 0 0 0 84 "" ""
0 0 0 4 66 "Machines/MSX/bios.rom" ""
3 0 0 8 23 "" ""
${disk ? '3 1 2 2 21 "Machines/MSX/disk.rom" ""\n' : ''}`;
