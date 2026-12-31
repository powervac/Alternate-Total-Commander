'use strict';
// Small RAR archives (4 and 5) with stored files, made byte by byte: no program that is free writes them.
const zlib = require('zlib');
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { if (zlib.crc32) return zlib.crc32(b); let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b; };
const vint = (v) => { const out = []; do { const x = v % 128; v = Math.floor(v / 128); out.push(v ? x | 128 : x); } while (v); return Buffer.from(out); };

function rar5(files, { solid = false } = {}) {
  const block = (...body) => { const h = Buffer.concat(body), sized = Buffer.concat([vint(h.length), h]); return Buffer.concat([u32(crc32(sized)), sized]); };
  const out = [Buffer.from('526172211a070100', 'hex'), block(vint(1), vint(0), vint(solid ? 4 : 0))];
  for (const [name, data] of files) out.push(block(vint(2), vint(2), vint(data.length), vint(4), vint(data.length), vint(0x20), u32(crc32(data)), vint(0), vint(0), vint(Buffer.byteLength(name)), Buffer.from(name)), data);
  out.push(block(vint(5), vint(0), vint(0)));
  return Buffer.concat(out);
}
function rar4(files) {
  const block = (type, flags, body) => { const h = Buffer.concat([Buffer.from([type]), u16(flags), u16(7 + body.length), body]); return Buffer.concat([u16(crc32(h) & 0xffff), h]); };
  const out = [Buffer.from('526172211a0700', 'hex'), block(0x73, 0, Buffer.alloc(6))];
  for (const [name, data] of files) out.push(block(0x74, 0x8000, Buffer.concat([u32(data.length), u32(data.length), Buffer.from([2]), u32(crc32(data)), u32(0x5a215a21), Buffer.from([20, 0x30]), u16(name.length), u32(0x20), Buffer.from(name.replace(/\//g, '\\'), 'latin1')])), data);
  out.push(block(0x7b, 0x4000, Buffer.alloc(0)));
  return Buffer.concat(out);
}
module.exports = { rar4, rar5 };
