'use strict';
// A packer for -lh5- (LHA), only for tests: the unpacker of the chip player and of the archive module are checked against it.
const NC = 510, NT = 19, NP = 14, WINDOW = 8192;

class Bits {
  constructor() { this.out = []; this.n = 0; this.v = 0; }
  put(v, n) { for (let i = n - 1; i >= 0; i--) { this.v = (this.v << 1) | (Math.floor(v / 2 ** i) & 1); if (++this.n === 8) { this.out.push(this.v); this.v = this.n = 0; } } }
  end() { while (this.n) this.put(0, 1); return Uint8Array.from(this.out); }
}
/** the lengths of the Huffman codes, at most 16 bits */
function lengths(freq) {
  let f = freq.slice();
  for (;;) {
    let nodes = f.map((w, s) => ({ w, s })).filter((x) => x.w);
    const len = new Array(freq.length).fill(0);
    if (nodes.length < 2) return { len, single: nodes.length ? nodes[0].s : 0 };
    while (nodes.length > 1) { nodes.sort((a, b) => a.w - b.w); const [a, b] = nodes; nodes = [{ w: a.w + b.w, k: [a, b] }, ...nodes.slice(2)]; }
    const walk = (x, d) => { if (x.k) x.k.forEach((y) => walk(y, d + 1)); else len[x.s] = d; };
    walk(nodes[0], 0);
    if (Math.max(...len) <= 16) return { len, single: -1 };
    f = f.map((w) => (w ? Math.ceil(w / 4) : 0));
  }
}
function codes(len) {
  const out = []; let code = 0;
  for (let l = 1; l <= 16; l++) { for (let s = 0; s < len.length; s++) if (len[s] === l) out[s] = code++; code *= 2; }
  return out;
}
function writePT(b, t, bits, special) {
  if (t.single >= 0) { b.put(0, bits); b.put(t.single, bits); return; }
  let n = t.len.length; while (!t.len[n - 1]) n--;
  b.put(n, bits);
  for (let i = 0; i < n;) {
    const l = t.len[i++];
    if (l < 7) b.put(l, 3); else { b.put(7, 3); b.put(2 ** (l - 6) - 2, l - 6); }
    if (i === special) { while (i < 6 && !t.len[i]) i++; b.put((i - 3) & 3, 2); }
  }
}
/** the code lengths of the letters as symbols: runs of zeros are shortened */
function runs(len) {
  const out = []; let n = len.length; while (n && !len[n - 1]) n--;
  for (let i = 0; i < n;) {
    if (len[i]) { out.push([len[i++] + 2]); continue; }
    let k = 0; while (i < n && !len[i]) { i++; k++; }
    while (k) { if (k < 3) { out.push([0]); k--; } else if (k < 20) { const m = Math.min(k, 18); out.push([1, m - 3, 4]); k -= m; } else { const m = Math.min(k, 531); out.push([2, m - 20, 9]); k -= m; } }
  }
  return { n, out };
}
/** copies: false = every byte for itself (then rare bytes get long codes) */
function lh5(data, { copies = true } = {}) {
  const b = new Bits(), items = [], last = new Map();
  for (let i = 0; i < data.length;) {
    const key = data[i] | data[i + 1] << 8 | data[i + 2] << 16, at = last.get(key);
    let n = 0;
    if (copies && i + 2 < data.length) { if (at !== undefined && i - at <= WINDOW) while (n < 256 && i + n < data.length && data[at + n] === data[i + n]) n++; last.set(key, i); }
    if (n >= 3) { items.push([n + 253, i - at - 1]); i += n; } else items.push([data[i++]]);
  }
  const bitsOf = (d) => (d ? Math.floor(Math.log2(d)) + 1 : 0), count = (n, list) => { const f = new Array(n).fill(0); for (const x of list) f[x]++; return f; };
  for (let s = 0; s < items.length; s += 60000) {
    const part = items.slice(s, s + 60000), c = lengths(count(NC, part.map((x) => x[0]))), p = lengths(count(NP, part.filter((x) => x.length > 1).map((x) => bitsOf(x[1]))));
    b.put(part.length, 16);
    if (c.single >= 0) { b.put(0, 5); b.put(0, 5); b.put(0, 9); b.put(c.single, 9); }
    else {
      const { n, out } = runs(c.len), t = lengths(count(NT, out.map((x) => x[0]))), tc = codes(t.len);
      writePT(b, t, 5, 3); b.put(n, 9);
      for (const [sym, v, bits] of out) { if (t.single < 0) b.put(tc[sym], t.len[sym]); if (bits) b.put(v, bits); }
    }
    writePT(b, p, 4, -1);
    const cc = codes(c.len), pc = codes(p.len);
    for (const [sym, d] of part) { if (c.single < 0) b.put(cc[sym], c.len[sym]); if (d !== undefined) { const k = bitsOf(d); if (p.single < 0) b.put(pc[k], p.len[k]); if (k > 1) b.put(d - 2 ** (k - 1), k - 1); } }
  }
  return b.end();
}
module.exports = { lh5 };
