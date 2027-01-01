'use strict';
// The map of the faces (People, Configuration > AI): which photo holds which faces, the groups of one person each and the names the user gave.
// Everything stays in one folder of this computer: map.bin (the list, packed, and after it the prints) and thumbs.bin (the small pictures).
// A print is 128 numbers of length 1; the likeness of two faces is their product. No Electron in here: facemap-proc.js runs it in a process of its own.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const DIM = 128;
const PHOTO = /\.(jpe?g|png|webp|heic|heif)$/i;
// measured on a folder of 8000 family photos: strict limits, a wrong face in a group is worse than a person in two groups (these are joined by hand)
const LIMITS = { first: 0.55, second: 0.70, third: 0.57, size: 70, sharp: 40, side: 0.55, score: 0.85, least: 3, block: 5000 };

const key = (p) => (process.platform === 'linux' ? p : p.toLowerCase());
const inside = (file, dir) => { const f = key(file), d = key(dir).replace(/[\\/]+$/, ''); return f === d || f.startsWith(d + path.sep); };
const dot = (a, i, b, j) => { let s = 0; for (let k = 0; k < DIM; k++) s += a[i + k] * b[j + k]; return s; };

/** a cluster: the faces (numbers), the sum of their prints, their photos; who = the person it belongs to (0 = nobody yet), not = the persons it is not */
function cluster(ids, prints, face, who = 0) {
  const sum = new Float32Array(DIM), photos = new Set(), not = new Set();
  for (const i of ids) {
    for (let k = 0; k < DIM; k++) sum[k] += prints[i * DIM + k];
    photos.add(face(i).photo);
    for (const p of face(i).not || []) not.add(p);
  }
  return { ids, sum, photos, not, who };
}
function join(a, b) {
  for (let k = 0; k < DIM; k++) a.sum[k] += b.sum[k];
  for (const p of b.photos) a.photos.add(p);
  for (const p of b.not) a.not.add(p);
  a.ids = a.ids.concat(b.ids);
  a.who = a.who || b.who;
  return a;
}
/** may two clusters be one person? Two faces of one photo are two people (a mirror or a poster in a big group is forgiven) */
function mayJoin(a, b) {
  if (a.who && b.who) return false;
  if ((a.who && b.not.has(a.who)) || (b.who && a.not.has(b.who))) return false;
  const [s, l] = a.photos.size < b.photos.size ? [a.photos, b.photos] : [b.photos, a.photos];
  let n = 0;
  for (const p of s) if (l.has(p)) n++;
  return n <= 0.03 * s.size;
}

/** joins the two most alike clusters (the average of all pairs of their faces) until the likeness is below the limit */
function average(list, limit) {
  const n = list.length;
  if (n < 2) return list;
  const S = new Float32Array(n * n), size = new Float32Array(n), best = new Int32Array(n), top = new Float32Array(n).fill(-9);
  const unit = new Float32Array(n * DIM);
  list.forEach((c, i) => { size[i] = c.ids.length; for (let k = 0; k < DIM; k++) unit[i * DIM + k] = c.sum[k] / c.ids.length; });
  for (let i = 0; i < n; i++) {
    S[i * n + i] = -9;
    for (let j = 0; j < i; j++) { const v = dot(unit, i * DIM, unit, j * DIM); S[i * n + j] = S[j * n + i] = v; if (v > top[i]) { top[i] = v; best[i] = j; } if (v > top[j]) { top[j] = v; best[j] = i; } }
  }
  const look = (i) => { let b = 0, t = -9; for (let j = 0, o = i * n; j < n; j++) if (S[o + j] > t) { t = S[o + j]; b = j; } best[i] = b; top[i] = t; };
  const out = list.slice();
  for (;;) {
    let i = 0;
    for (let k = 1; k < n; k++) if (top[k] > top[i]) i = k;
    if (!(top[i] >= limit)) return out.filter(Boolean);
    const j = best[i];
    if (!mayJoin(out[i], out[j])) { S[i * n + j] = S[j * n + i] = -9; look(i); look(j); continue; }
    const a = size[i], b = size[j];
    for (let k = 0; k < n; k++) {
      const x = S[i * n + k], y = S[j * n + k], v = k === i || k === j || x < -5 || y < -5 ? -9 : (x * a + y * b) / (a + b);
      S[i * n + k] = S[k * n + i] = v;
      S[j * n + k] = S[k * n + j] = -9;
    }
    join(out[i], out[j]);
    out[j] = null; size[i] = a + b; top[j] = -9;
    for (let k = 0; k < n; k++) if (out[k] && k !== i) { if (best[k] === i || best[k] === j) look(k); else if (S[k * n + i] > top[k]) { top[k] = S[k * n + i]; best[k] = i; } }
    look(i);
  }
}

/** the same for any number of faces: blocks that fit into the memory, several rounds, every time with the faces that are alike next to each other */
function averageAll(list, limit, block) {
  for (let round = 0; list.length > block && round < 5; round++) {
    const from = list[(round * 7919) % list.length], near = new Map(list.map((c) => [c, dot(from.sum, 0, c.sum, 0) / c.ids.length]));
    list.sort((a, b) => near.get(b) - near.get(a));
    const next = [];
    for (let i = 0; i < list.length; i += block) next.push(...average(list.slice(i, i + block), limit));
    list = next;
  }
  return list.length > block ? list : average(list, limit);
}

const centre = (c) => { let l = 0; for (const v of c.sum) l += v * v; l = Math.sqrt(l) || 1; return c.sum.map((v) => v / l); };

/** the centre of a cluster is steadier than a single face: clusters of one person come close to each other */
function joinCentres(list, limit) {
  for (;;) {
    const n = list.length, C = new Float32Array(n * DIM), pairs = [];
    list.forEach((c, i) => C.set(centre(c), i * DIM));
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
      const few = list[i].ids.length < 3 && list[j].ids.length < 3 && !list[i].who && !list[j].who; // two tiny ones have to be more alike
      const v = dot(C, i * DIM, C, j * DIM);
      if (v >= limit + (few ? 0.08 : 0)) pairs.push([v, i, j]);
    }
    pairs.sort((a, b) => b[0] - a[0]);
    const used = new Set();
    for (const [, i, j] of pairs) if (!used.has(i) && !used.has(j) && mayJoin(list[i], list[j])) { used.add(i); used.add(j); join(list[i], list[j]); list[j] = null; }
    if (!used.size) return list;
    list = list.filter(Boolean);
  }
}

/** prints, face(i) -> { photo, size, sharp, side, score, who, not }; -> [{ who, ids }], the biggest first */
function group(n, prints, face, limits = {}) {
  const L = { ...LIMITS, ...limits }, mine = new Map(), good = [];
  for (let i = 0; i < n; i++) {
    const f = face(i);
    if (!f) continue;
    if (f.who) { if (!mine.has(f.who)) mine.set(f.who, []); mine.get(f.who).push(i); }
    else if (f.size >= L.size && f.sharp >= L.sharp && f.side <= L.side && f.score >= L.score) good.push(cluster([i], prints, face));
  }
  let list = averageAll(good, L.first, L.block);
  list = joinCentres([...[...mine].map(([who, ids]) => cluster(ids, prints, face, who)), ...list], L.second).filter((c) => c.who || c.ids.length >= 2);
  // blurred, small or turned away faces, and the single ones: to the group that is clearly the nearest
  const taken = new Set(list.flatMap((c) => c.ids)), C = new Float32Array(list.length * DIM);
  list.forEach((c, i) => C.set(centre(c), i * DIM));
  for (let i = 0; i < n && list.length; i++) {
    if (taken.has(i) || !face(i)) continue;
    let a = -9, b = -9, at = 0;
    for (let k = 0; k < list.length; k++) { const v = dot(prints, i * DIM, C, k * DIM); if (v > a) { b = a; a = v; at = k; } else if (v > b) b = v; }
    const c = list[at], f = face(i);
    if (a < L.third || a - b < 0.05 || c.photos.has(f.photo) || (f.not || []).includes(c.who)) continue;
    c.ids.push(i);
    c.photos.add(f.photo);
  }
  return list.filter((c) => c.who || c.ids.length >= L.least).map((c) => ({ who: c.who, ids: c.ids })).sort((a, b) => b.ids.length - a.ids.length);
}

class FaceMap {
  constructor(dir) { this.dir = dir; this.empty(); }

  empty() {
    this.files = new Map(); // key of the path -> { path, size, mtime, faces: [number] }
    this.faces = [];        // number -> { photo, size, sharp, side, score, t: [offset, length], who, not } or null (the photo is gone)
    this.prints = new Float32Array(0);
    this.people = [];       // { id, name }: what the user joined or named; the other groups are found again at every update
    this.groups = [];       // { who, ids }
    this.next = 1;
    this.thumbs = 0;        // the length of thumbs.bin
    this.last = null;
    this.stale = false;
    this.dirty = false;
  }

  async load() {
    this.empty();
    let b;
    try { b = await fsp.readFile(path.join(this.dir, 'map.bin')); } catch { return this; }
    try {
      if (b.toString('latin1', 0, 4) !== 'ACF1') throw new Error('another kind');
      const n = b.readUInt32LE(4), d = JSON.parse(zlib.gunzipSync(b.subarray(8, 8 + n)).toString('utf8'));
      const raw = b.subarray(8 + n);
      if (raw.length !== d.faces.length * DIM * 4) throw new Error('not complete');
      this.prints = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      this.faces = d.faces; this.people = d.people; this.groups = d.groups; this.next = d.next; this.thumbs = d.thumbs; this.stale = !!d.stale;
      for (const f of d.files) this.files.set(key(f.path), f);
    } catch (e) {
      // the names were work of the user: a damaged file is put aside, never overwritten
      await fsp.rename(path.join(this.dir, 'map.bin'), path.join(this.dir, `map-damaged-${Date.now()}.bin`)).catch(() => {});
      this.empty();
      this.damaged = e.message;
    }
    return this;
  }

  /** one after the other: a save that begins while another one writes waits for it */
  save() { return (this.saving = (this.saving || Promise.resolve()).catch(() => {}).then(() => this.write())); }
  async write() {
    if (!this.dirty) return;
    this.dirty = false;
    const d = { files: [...this.files.values()], faces: this.faces, people: this.people, groups: this.groups, next: this.next, thumbs: this.thumbs, stale: this.stale };
    const prints = Buffer.from(this.prints.slice(0, this.faces.length * DIM).buffer), file = path.join(this.dir, 'map.bin');
    const head = await promisify(zlib.gzip)(JSON.stringify(d), { level: 3 }), n = Buffer.alloc(8);
    n.write('ACF1', 'latin1');
    n.writeUInt32LE(head.length, 4);
    try {
      await fsp.mkdir(this.dir, { recursive: true });
      await fsp.writeFile(file + '.part', Buffer.concat([n, head, prints]));
      await fsp.rename(file + '.part', file);
    } catch (e) { this.dirty = true; throw e; }
  }

  // ---------------------------------------------------------------- the photos
  /** the photos of the folders that are not in the map yet or have changed; what is gone leaves the map. A folder that cannot be read (a disk that is not connected) changes nothing */
  async look(folders, stopped = () => false) {
    const todo = [], seen = new Set(), unread = [];
    let all = 0;
    for (const root of folders) {
      const queue = [root];
      while (queue.length && !stopped()) {
        const dir = queue.pop();
        let list;
        try { list = await fsp.readdir(dir, { withFileTypes: true }); } catch { unread.push(dir); continue; }
        for (const e of list) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) { queue.push(full); continue; } // (links are not followed: no loops, no photo twice)
          if (!e.isFile() || !PHOTO.test(e.name) || e.name.startsWith('._') || seen.has(key(full))) continue;
          let st;
          try { st = await fsp.stat(full); } catch { continue; }
          seen.add(key(full));
          all++;
          const have = this.files.get(key(full));
          if (!have || have.size !== st.size || have.mtime !== Math.round(st.mtimeMs)) todo.push({ path: full, size: st.size, mtime: Math.round(st.mtimeMs) });
        }
      }
    }
    if (stopped()) return { todo: [], all, stopped: true };
    for (const [k, f] of this.files) if (!seen.has(k) && !unread.some((d) => inside(f.path, d))) this.drop(k);
    return { todo, all, unread };
  }
  drop(k) {
    const f = this.files.get(k);
    if (!f) return;
    const gone = new Set(f.faces);
    for (const i of f.faces) this.faces[i] = null;
    if (gone.size) this.groups = this.groups.map((g) => ({ ...g, ids: g.ids.filter((i) => !gone.has(i)) })).filter((g) => g.who || g.ids.length);
    this.files.delete(k);
    this.last = null;
    this.dirty = true;
  }

  /** the faces that were found on a photo; the same face again (the photo was changed or turned) keeps its person */
  add({ path: file, size, mtime, faces }) {
    const k = key(file), was = this.files.get(k), old = was ? was.faces.map((i) => ({ f: this.faces[i], v: this.prints.slice(i * DIM, i * DIM + DIM) })) : [];
    this.drop(k);
    const ids = [], parts = [];
    for (const x of faces) {
      const i = this.faces.length, v = Float32Array.from(x.print), thumb = Buffer.from(x.jpg);
      if (v.length !== DIM || v.some((n) => !Number.isFinite(n))) continue;
      if ((i + 1) * DIM > this.prints.length) { const more = new Float32Array(Math.max(1024 * DIM, this.prints.length * 2)); more.set(this.prints); this.prints = more; }
      this.prints.set(v, i * DIM);
      const same = old.filter((o) => o.f && dot(o.v, 0, v, 0) > 0.8)[0];
      this.faces.push({ photo: file, size: Math.round(x.size), sharp: Math.round(x.sharp), side: +x.side.toFixed(2), score: +x.score.toFixed(3), t: [this.thumbs, thumb.length], who: same ? same.f.who : 0, ...(same && same.f.not ? { not: same.f.not } : {}) });
      this.thumbs += thumb.length;
      parts.push(thumb);
      ids.push(i);
    }
    if (parts.length) { fs.mkdirSync(this.dir, { recursive: true }); this.append(Buffer.concat(parts)); }
    this.files.set(k, { path: file, size, mtime, faces: ids });
    this.stale = true; // not grouped yet: the program may end before the update does
    this.dirty = true;
  }
  /** (written at the place the map knows, not at the end: what a crash left behind is overwritten) */
  append(b) {
    const fd = fs.openSync(path.join(this.dir, 'thumbs.bin'), fs.constants.O_RDWR | fs.constants.O_CREAT, 0o600);
    try { fs.writeSync(fd, b, 0, b.length, this.thumbs - b.length); } finally { fs.closeSync(fd); }
  }

  /** the numbers of photos that are gone are given up, and their small pictures */
  async tidy() {
    const gone = this.faces.filter((f) => !f).length;
    if (!gone) return;
    const file = path.join(this.dir, 'thumbs.bin'), to = new Map(), faces = [], prints = new Float32Array((this.faces.length - gone) * DIM), from = await fsp.open(file, 'r'), into = await fsp.open(file + '.part', 'w');
    let at = 0;
    try {
      for (const [i, f] of this.faces.entries()) {
        if (!f) continue;
        const b = Buffer.alloc(f.t[1]);
        await from.read(b, 0, b.length, f.t[0]);
        await into.write(b);
        prints.set(this.prints.subarray(i * DIM, i * DIM + DIM), faces.length * DIM);
        to.set(i, faces.length);
        faces.push({ ...f, t: [at, b.length] });
        at += b.length;
      }
    } finally { await from.close(); await into.close(); }
    await fsp.rename(file + '.part', file);
    this.faces = faces; this.prints = prints; this.thumbs = at;
    for (const f of this.files.values()) f.faces = f.faces.map((i) => to.get(i));
    this.groups = this.groups.map((g) => ({ who: g.who, ids: g.ids.map((i) => to.get(i)) }));
    this.last = null;
    this.dirty = true;
    await this.save();
  }

  regroup(limits) {
    this.stale = false;
    this.groups = group(this.faces.length, this.prints, (i) => this.faces[i], limits);
    const have = new Set(this.groups.map((g) => g.who));
    this.people = this.people.filter((p) => p.name || have.has(p.id));
    this.last = null;
    this.dirty = true;
  }

  // ---------------------------------------------------------------- the people
  // a group is asked for by 'p<person>' or, when it belongs to nobody yet, by 'g<its smallest face>'
  keyOf(g) { return g.who ? 'p' + g.who : 'g' + g.ids.reduce((a, b) => (b < a ? b : a), Infinity); }
  find(k) { return this.groups.find((g) => this.keyOf(g) === k); }
  nameOf(g) { const p = g.who && this.people.find((x) => x.id === g.who); return p ? p.name : ''; }
  photosOf(g) { return [...new Set(g.ids.map((i) => this.faces[i].photo))]; }
  /** the face that stands for a group: a clear one near its centre */
  cover(g) {
    const c = centre(cluster(g.ids, this.prints, (i) => this.faces[i]));
    let best = g.ids[0], top = -9;
    for (const i of g.ids) { const f = this.faces[i], v = dot(this.prints, i * DIM, c, 0) + Math.min(0.12, f.size / 2000) + Math.min(0.08, f.sharp / 2000); if (v > top) { top = v; best = i; } }
    return best;
  }
  async jpg(ids) {
    const out = [];
    let fd;
    try { fd = await fsp.open(path.join(this.dir, 'thumbs.bin'), 'r'); } catch { return ids.map(() => null); }
    try { for (const i of ids) { const [at, n] = this.faces[i].t, b = Buffer.alloc(n); await fd.read(b, 0, n, at); out.push(b); } } finally { await fd.close(); }
    return out;
  }
  counts() {
    let faces = 0;
    for (const f of this.faces) if (f) faces++;
    return { photos: this.files.size, faces, people: this.groups.length, named: this.groups.filter((g) => this.nameOf(g)).length, undo: !!this.last };
  }
  async list() {
    const covers = this.groups.map((g) => this.cover(g)), pics = await this.jpg(covers);
    const list = this.groups.map((g, i) => ({ key: this.keyOf(g), name: this.nameOf(g), faces: g.ids.length, photos: this.photosOf(g).length, jpg: pics[i] }));
    list.sort((a, b) => (!!b.name - !!a.name) || (a.name && b.name ? a.name.localeCompare(b.name) : 0) || b.faces - a.faces);
    return { list, ...this.counts() };
  }
  /** the faces of one group, the doubtful ones last, and the groups that may be the same person */
  async one(k, from = 0, n = 200) {
    const g = this.find(k);
    if (!g) return { none: true };
    const c = centre(cluster(g.ids, this.prints, (i) => this.faces[i])), v = new Map(g.ids.map((i) => [i, dot(this.prints, i * DIM, c, 0)]));
    const ids = [...g.ids].sort((a, b) => v.get(b) - v.get(a)).slice(from, from + n), pics = await this.jpg(ids);
    return { key: k, name: this.nameOf(g), total: g.ids.length, photos: this.photosOf(g).length, faces: ids.map((i, x) => ({ id: i, photo: this.faces[i].photo, jpg: pics[x] })), like: from ? [] : await this.like(g, c) };
  }
  async like(g, c) {
    const me = cluster(g.ids, this.prints, (i) => this.faces[i], g.who), out = [];
    for (const o of this.groups) {
      if (o === g) continue;
      const x = cluster(o.ids, this.prints, (i) => this.faces[i], o.who), v = dot(c, 0, centre(x), 0);
      if (v >= 0.45) out.push([v, o, x]);
    }
    const top = out.sort((a, b) => b[0] - a[0]).filter(([, o, x]) => mayJoin({ ...me, who: 0 }, { ...x, who: 0 }) && !(o.who && me.not.has(o.who)) && !(g.who && x.not.has(g.who))).slice(0, 4), pics = await this.jpg(top.map(([, o]) => this.cover(o)));
    return top.map(([, o], i) => ({ key: this.keyOf(o), name: this.nameOf(o), faces: o.ids.length, jpg: pics[i] }));
  }
  names() { return this.groups.filter((g) => this.nameOf(g)).map((g) => ({ id: g.who, name: this.nameOf(g), photos: this.photosOf(g).length })).sort((a, b) => a.name.localeCompare(b.name)); }
  photos(k) { const g = this.find(k); return g ? { name: this.nameOf(g), list: this.photosOf(g).sort() } : { none: true }; }

  // what the user decides; the last step can be taken back
  keep() { this.last = JSON.stringify({ people: this.people, groups: this.groups, who: this.faces.map((f) => (f ? [f.who, f.not] : 0)) }); this.dirty = true; }
  undo() {
    if (!this.last) return false;
    const l = JSON.parse(this.last);
    this.people = l.people; this.groups = l.groups;
    l.who.forEach((w, i) => { const f = this.faces[i]; if (f && w) { f.who = w[0]; if (w[1]) f.not = w[1]; else delete f.not; } });
    this.last = null;
    this.dirty = true;
    return true;
  }
  /** the group belongs to a person from now on, with all its faces */
  own(g, who) {
    if (!who) { who = this.next++; this.people.push({ id: who, name: '' }); }
    g.who = who;
    for (const i of g.ids) { const f = this.faces[i]; f.who = who; if (f.not) { f.not = f.not.filter((x) => x !== who); if (!f.not.length) delete f.not; } }
    return who;
  }
  byName(name) { const n = name.trim().toLowerCase(), p = n && this.people.find((x) => x.name.toLowerCase() === n); return p || null; }
  unite(into, g) { into.ids = [...new Set(into.ids.concat(g.ids))]; this.groups = this.groups.filter((x) => x !== g); this.own(into, into.who); }
  /** a name that exists already: the two are one person */
  name(k, name) {
    const g = this.find(k);
    if (!g) return { none: true };
    const n = String(name).trim().slice(0, 100), same = this.byName(n);
    if (n === this.nameOf(g)) return { key: k };
    this.keep();
    if (same && same.id !== g.who) {
      const o = this.groups.find((x) => x.who === same.id);
      if (o) { this.unite(o, g); return { key: this.keyOf(o), joined: true }; }
      this.own(g, same.id);
      return { key: this.keyOf(g) };
    }
    this.own(g, g.who);
    this.people.find((p) => p.id === g.who).name = n;
    return { key: this.keyOf(g) };
  }
  merge(keys) {
    const l = keys.map((k) => this.find(k)).filter(Boolean);
    if (l.length < 2) return { none: true };
    this.keep();
    const into = l.find((g) => this.nameOf(g)) || l.find((g) => g.who) || l[0];
    this.own(into, into.who);
    for (const g of l) if (g !== into) this.unite(into, g);
    return { key: this.keyOf(into) };
  }
  /** these faces are not this person; with a name: they are that one */
  move(k, ids, name = '') {
    const g = this.find(k), out = new Set(ids.filter((i) => g && g.ids.includes(i)));
    if (!out.size) return { none: true };
    const n = String(name).trim().slice(0, 100), to = this.byName(n);
    if (to && to.id === g.who) return { key: k };
    this.keep();
    g.ids = g.ids.filter((i) => !out.has(i));
    const who = g.ids.length ? this.own(g, g.who) : g.who;
    if (!g.ids.length) this.groups = this.groups.filter((x) => x !== g);
    for (const i of out) { const f = this.faces[i]; f.who = 0; if (who) f.not = [...new Set([...(f.not || []), who])]; }
    if (n) {
      let into = to && this.groups.find((x) => x.who === to.id);
      if (into) into.ids = into.ids.concat([...out]); else { into = { who: 0, ids: [...out] }; this.groups.push(into); }
      this.own(into, to ? to.id : 0);
      if (!to) this.people.find((p) => p.id === into.who).name = n;
    }
    return { key: g.ids.length ? this.keyOf(g) : '' };
  }
}

module.exports = { FaceMap, group, LIMITS, DIM, inside };
