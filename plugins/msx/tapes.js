'use strict';
// Games on more than one cassette or side, each in a .cas file of its own: the next side is put behind the one before it, so that the tape simply goes on
// when the game asks for it. Any other cassette can be put in with Ctrl+End (index.html).

/** the place of a file in its set: "Game (Side B).cas" -> { set: "game (side ?)", at: ["b"] } */
function tapePlace(name) {
  const at = [];
  const set = name.toLowerCase().replace(/\b(side|tape|cassette|part)([ _-]*)([a-d]|\d)(?![a-z0-9])/g, (_, word, _gap, v) => { at.push(v); return word + ' ?'; });
  return { set, at };
}
/** the names of the set of a file in their order, the file itself included */
function tapeSet(name, others) {
  const me = tapePlace(name);
  if (!me.at.length) return [name];
  const list = [name, ...others.filter((n) => n !== name)].map((n) => ({ n, ...tapePlace(n) })).filter((x) => x.set === me.set && x.at.length === me.at.length);
  const first = new Map(); // the same place twice (a.cas, A.CAS on another system): one of them
  for (const x of list) if (!first.has(x.at.join())) first.set(x.at.join(), x);
  return [...first.values()].sort((a, b) => (a.at.join() < b.at.join() ? -1 : 1)).map((x) => x.n);
}
const isMsxTape = (d) => CAS.every((x, i) => d[i] === x);
/** does the tape start with the name of a program? The second side of a game often has only data */
const hasTapeName = (d) => [0xd0, 0xd3, 0xea].includes(d[8]) && d.subarray(8, 18).every((x) => x === d[8]);
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** list = [{ name, data }] in their order, opened = the name of the file that was opened -> the ones that belong into the recorder, in their order.
 * back = a side without a program needs the one before it; not when the user puts it in while the game waits for it */
function tapeParts(list, opened, back = true) {
  const good = list.filter((t) => t.name === opened || isMsxTape(t.data));
  let from = good.findIndex((t) => t.name === opened);
  while (back && from > 0 && !hasTapeName(good[from].data)) from--; // only data: the game is on a side before it
  const own = good.find((t) => t.name === opened);
  return good.slice(from).filter((t, i, all) => t === own || (!sameBytes(t.data, own.data) && !all.slice(0, i).some((x) => sameBytes(x.data, t.data))));
}
/** one tape of several; a block starts at a multiple of 8 */
function joinTapes(parts) {
  if (parts.length === 1) return parts[0].data;
  const starts = [];
  let size = 0;
  for (const p of parts) { starts.push(size); size += Math.ceil(p.data.length / 8) * 8; }
  const out = new Uint8Array(size);
  parts.forEach((p, i) => out.set(p.data, starts[i]));
  return out;
}
/** what a program wrote onto the joined tape -> [{ name, data }] of the sides that changed */
function splitTape(parts, now) {
  if (parts.length === 1) return [{ name: parts[0].name, data: now }];
  const blocks = parts.map((p) => tapeBlocks(p.data)), all = tapeBlocks(now);
  const like = (a, b) => { for (let i = 0; i < a.length || i < b.length; i++) if ((a[i] || 0) !== (b[i] || 0)) return false; return true; }; // zeros at the end do not count
  const out = [];
  let from = 0, until = all.length, last = parts.length - 1, first = 0;
  const equal = (k, at) => blocks[k].every((b, i) => all[at + i] && like(b, all[at + i]));
  while (first < last && equal(first, from)) from += blocks[first++].length;
  while (last > first && until - blocks[last].length >= from && equal(last, until - blocks[last].length)) until -= blocks[last--].length;
  // more than one side changed: they are divided where they were
  for (let k = first; k <= last; k++) {
    const end = k === last ? until : Math.min(until, from + blocks[k].length);
    const list = all.slice(from, end);
    if (list.length !== blocks[k].length || !list.every((b, i) => like(b, blocks[k][i]))) out.push({ name: parts[k].name, data: tapeOf(list) });
    from = end;
  }
  return out;
}
function tapeOf(blocks) {
  const at = [];
  let size = 0;
  for (const b of blocks) { size = Math.ceil(size / 8) * 8; at.push(size); size += 8 + b.length; }
  const out = new Uint8Array(size);
  blocks.forEach((b, i) => { out.set(CAS, at[i]); out.set(b, at[i] + 8); });
  return out;
}
