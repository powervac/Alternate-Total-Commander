'use strict';
// Disk Usage Map (Commands > Disk Usage Map...): reads the chosen disks, keeps every file and folder with the space it takes, and lays out the map
// (a squarified treemap) for a window of a given size. Runs in a process of its own (diskmap-proc.js): a disk has millions of files.
// No Electron here. The window is src/renderer/diskmap.js, the main process side is diskmapwin.js.
const fs = require('fs');
const path = require('path');

/** the kinds of files, each one has its colour in the window. The last two have no endings: everything else, and what could not be read */
const KINDS = ['video', 'picture', 'music', 'archive', 'program', 'document', 'other', 'system'];
const EXT = new Map();
const kindWords = {
  video: 'mp4 m4v mov webm mkv ogv avi wmv flv mpg mpeg 3gp ts m2ts mts vob rmvb rm asf divx f4v mxf',
  picture: 'jpg jpeg png gif bmp webp svg ico avif heic heif tif tiff psd psb raw cr2 cr3 nef arw dng orf rw2 raf tga exr hdr dds ktx ai eps xcf kra blend',
  music: 'mp3 wav wave flac ogg oga m4a aac opus wma ape wv tta dsf dff aiff aif aifc mka ac3 dts mpc mid midi amr aup3 flp als',
  archive: 'zip 7z rar tar gz tgz bz2 tbz tbz2 xz txz zst lz4 lzma cab arj lzh lha iso img nrg mdf vhd vhdx vmdk vdi qcow2 wim esd dmg jar war apk ipa bak tib gho pak ucas rpkg vpk rpf bsa ba2 big mpq wad bundle',
  program: 'exe dll sys msi msix msixbundle appx com ocx drv cpl scr so dylib node lib a o obj pdb efi deb rpm appimage pyd wasm',
  document: 'pdf doc docx docm dot dotx xls xlsx xlsm xlsb ppt pptx pptm odt ods odp rtf txt md epub fb2 djvu mobi azw3 chm htm html csv tsv log xml json yaml yml ini pst ost eml msg one',
};
for (const [k, words] of Object.entries(kindWords)) for (const e of words.split(' ')) EXT.set(e, KINDS.indexOf(k));
const OTHER = KINDS.indexOf('other'), SYSTEM = KINDS.indexOf('system'), FOLDER = 255;
const kindOf = (name) => { const i = name.lastIndexOf('.'); const k = i > 0 ? EXT.get(name.slice(i + 1).toLowerCase()) : undefined; return k === undefined ? OTHER : k; };

const WIN = process.platform === 'win32';
const same = (p) => { const q = path.resolve(p); return WIN ? q.toLowerCase() : q; };
const inside = (p, root) => { const a = same(p), b = same(root); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); };
/** the chosen places without the ones that lie in another one (they would be counted twice) */
const topPlaces = (roots) => roots.map((r) => path.resolve(r)).filter((r, i, all) => !all.some((o, k) => k !== i && inside(r, o) && (same(r) !== same(o) || k < i)));
/** other disks and things that are no files, met on the way from "/" */
const NOT_BELOW = new Set(['/proc', '/sys', '/dev', '/run', '/Volumes', '/System/Volumes', '/net']);
const wholeDisk = (root) => path.parse(root).root === root;

class DiskMap {
  constructor(roots) {
    // a file or folder is a number; its data stand at this place of every list. 0 is the top, the places chosen by the user are below it
    this.name = ['']; this.parent = [-1]; this.size = [0]; this.length = [0]; this.time = [0]; this.kind = [FOLDER];
    this.first = [-1]; this.next = [-1]; this.files = [0];
    this.dirNo = [0]; this.dirs = 1;
    this.sums = new Float64Array(1024 * KINDS.length); // for every folder: the space of each kind in it and below it
    this.roots = topPlaces(roots).map((r) => ({ path: r, node: this.add(0, r, FOLDER), used: 0, total: 0, free: 0 }));
    this.links = new Set();
    this.busy = false; this.stopped = false; this.current = ''; this.unread = 0;
    this.started = 0; this.ms = 0;
  }

  add(parent, name, kind, size = 0, length = 0, time = 0) {
    const n = this.name.length;
    this.name.push(name); this.parent.push(parent); this.size.push(size); this.length.push(length); this.time.push(time); this.kind.push(kind);
    this.first.push(-1); this.next.push(this.first[parent]); this.first[parent] = n; this.files.push(0);
    if (kind === FOLDER) {
      const no = this.dirs++;
      this.dirNo.push(no);
      if (this.dirs * KINDS.length > this.sums.length) { const s = new Float64Array(this.sums.length * 2); s.set(this.sums); this.sums = s; }
    } else this.dirNo.push(-1);
    return n;
  }

  /** adds files to a folder and to all folders above it: by = space of each kind */
  grow(dir, by, files) {
    let all = 0;
    for (const x of by) all += x;
    for (let d = dir; d >= 0; d = this.parent[d]) {
      this.size[d] += all;
      this.files[d] += files;
      const at = this.dirNo[d] * KINDS.length;
      for (let k = 0; k < KINDS.length; k++) this.sums[at + k] += by[k];
    }
  }

  async run() {
    this.busy = true;
    this.started = Date.now();
    // the sizes of all disks first: they tell how much there is to read
    for (const r of this.roots) if (wholeDisk(r.path)) { try { const s = await fs.promises.statfs(r.path); r.total = s.bsize * s.blocks; r.free = s.bsize * s.bfree; r.used = r.total - r.free; } catch { /* not told: no share of the disk */ } }
    for (const r of this.roots) {
      if (this.stopped) break;
      await this.walk(r);
      const rest = r.used - this.size[r.node];
      if (!this.stopped && rest > r.used / 1000) { // what the system does not show: its own files, folders without permission
        this.add(r.node, '', SYSTEM, rest, rest);
        const by = new Array(KINDS.length).fill(0); by[SYSTEM] = rest;
        this.grow(r.node, by, 0);
      }
    }
    this.links.clear();
    this.ms = Date.now() - this.started;
    this.busy = false;
  }

  /** all folders below a place, several at a time */
  walk(r) {
    const waiting = [[r.path, r.node]];
    let running = 0;
    return new Promise((done) => {
      const more = () => {
        while (running < 16 && waiting.length && !this.stopped) { running++; const [dir, node] = waiting.pop(); this.folder(dir, node, waiting).then(() => { running--; more(); }); }
        if (!running) done();
      };
      more();
    });
  }

  async folder(dir, node, waiting) {
    let list;
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { this.unread++; return; }
    this.current = dir;
    const base = dir.endsWith(path.sep) ? dir : dir + path.sep, by = new Array(KINDS.length).fill(0);
    let files = 0;
    const look = (e) => new Promise((ok) => fs.lstat(base + e.name, (err, st) => {
      if (!err) {
        const kind = kindOf(e.name);
        // the space on the disk, not the length: a file that is only in the cloud takes nothing, a compressed one takes less
        let size = st.blocks === undefined ? st.size : st.blocks * 512;
        if (st.nlink > 1) { const k = `${st.dev}:${st.ino}:${st.size}`; if (this.links.has(k)) size = 0; else this.links.add(k); } // one file with several names takes its space once
        this.add(node, e.name, kind, size, st.size, Math.round(st.mtimeMs));
        by[kind] += size;
        files++;
      }
      ok();
    }));
    const jobs = [];
    for (const e of list) {
      if (e.isSymbolicLink()) continue; // leads somewhere else
      if (e.isDirectory()) { if (WIN || !NOT_BELOW.has(base + e.name)) waiting.push([base + e.name, this.add(node, e.name, FOLDER)]); }
      else if (e.isFile()) jobs.push(look(e));
    }
    await Promise.all(jobs);
    this.grow(node, by, files);
  }

  stop() { this.stopped = true; }

  path(n) {
    const parts = [];
    for (let i = n; i > 0; i = this.parent[i]) parts.unshift(this.name[i]);
    return parts.length ? path.join(...parts) : '';
  }

  /** what the window shows about one file or folder */
  info(n) {
    if (!(n > 0 && n < this.name.length)) return null;
    const dir = this.kind[n] === FOLDER;
    return { node: n, isDir: dir, system: this.kind[n] === SYSTEM, kind: dir ? this.mainKind(n) : this.kind[n], name: this.name[n], path: this.path(n), dir: this.path(this.parent[n]), size: this.size[n], length: this.length[n], mtime: this.time[n], files: this.files[n] };
  }

  mainKind(n) {
    const at = this.dirNo[n] * KINDS.length;
    let best = OTHER;
    for (let k = 0; k < KINDS.length; k++) if (this.sums[at + k] > this.sums[at + best]) best = k;
    return best;
  }

  /** a file was deleted */
  gone(n) {
    if (!(n > 0 && n < this.name.length) || this.kind[n] === FOLDER || this.kind[n] === SYSTEM || fs.existsSync(this.path(n))) return false;
    const p = this.parent[n], by = new Array(KINDS.length).fill(0);
    if (this.first[p] === n) this.first[p] = this.next[n];
    else { let i = this.first[p]; while (i >= 0 && this.next[i] !== n) i = this.next[i]; if (i < 0) return false; this.next[i] = this.next[n]; }
    by[this.kind[n]] = -this.size[n];
    this.grow(p, by, -1);
    return true;
  }

  /** the biggest files below a folder, of one kind when it is given */
  biggest(top, kind, limit = 200) {
    let out = [], least = 0;
    const stack = [top], cut = () => { out.sort((a, b) => this.size[b] - this.size[a]); out.length = Math.min(out.length, limit); if (out.length === limit) least = this.size[out[limit - 1]]; };
    while (stack.length) {
      for (let i = this.first[stack.pop()]; i >= 0; i = this.next[i]) {
        if (!(this.size[i] > least)) continue; // (a folder that is smaller than the last one of the list has nothing for it either)
        if (this.kind[i] === FOLDER) stack.push(i);
        else if (this.kind[i] !== SYSTEM && (kind == null || this.kind[i] === kind)) { out.push(i); if (out.length >= limit * 4) cut(); }
      }
    }
    cut();
    return out.map((i) => ({ node: i, name: this.name[i], dir: this.path(this.parent[i]), size: this.size[i], kind: this.kind[i], mtime: this.time[i] }));
  }

  /** the folder that is shown when nothing was opened: the only place, or the top with all of them */
  home() { return this.roots.length === 1 ? this.roots[0].node : 0; }

  view({ node, w, h, kind } = {}) {
    const n = node > 0 && node < this.name.length && this.kind[node] === FOLDER ? node : this.home();
    const crumbs = [];
    for (let i = n; i > 0; i = this.parent[i]) crumbs.unshift({ node: i, name: this.name[i] });
    if (this.home() === 0) crumbs.unshift({ node: 0, name: '' });
    const known = this.roots.filter((r) => r.used), used = known.reduce((s, r) => s + r.used, 0), at = this.dirNo[n] * KINDS.length;
    return {
      node: n, up: n === this.home() ? null : this.parent[n], crumbs, size: this.size[n], files: this.files[n],
      kinds: KINDS.map((k, i) => ({ kind: k, size: this.sums[at + i] })),
      tiles: w > 0 && h > 0 ? this.tiles(n, w, h) : [], top: this.biggest(n, kind),
      busy: this.busy, stopped: this.stopped, allFiles: this.files[0], current: this.current, ms: this.busy ? Date.now() - this.started : this.ms, unread: this.unread,
      pct: known.length === this.roots.length && used ? Math.min(99, Math.round((this.size[0] / used) * 100)) : null,
      disks: known.map((r) => ({ path: r.path, total: r.total, free: r.free })),
    };
  }

  /**
   * The map of a folder: [{ t: 'file' | 'dir' | 'head' | 'rest', x, y, w, h, n: number of the file, k: kind, name?, size?, count? }].
   * dir = a folder too small to look into, head = the line with the name of a folder (its tiles follow), rest = files too small to be seen, together
   */
  tiles(n, w, h) {
    const out = [];
    const children = (d) => { const l = []; for (let i = this.first[d]; i >= 0; i = this.next[i]) if (this.size[i] > 0) l.push(i); return l.sort((a, b) => this.size[b] - this.size[a]); };
    const label = (t, i) => { if (t.w >= 34 && t.h >= 13) { t.name = this.name[i]; t.size = this.size[i]; } return t; };
    const put = (i, x, y, tw, th) => {
      if (this.kind[i] !== FOLDER) return out.push(label({ t: 'file', x, y, w: tw, h: th, n: i, k: this.kind[i] }, i));
      if (tw < 8 || th < 8 || tw * th < 160) return out.push(label({ t: 'dir', x, y, w: tw, h: th, n: i, k: this.mainKind(i) }, i));
      const only = this.size[i] > this.size[this.parent[i]] * 0.97 && this.parent[i] !== n; // nearly all of the folder around it: no second line and no second frame
      const head = !only && tw >= 70 && th >= 60 ? 15 : 0, edge = only || Math.min(tw, th) < 24 ? 0 : 1;
      out.push({ t: 'head', x, y, w: tw, h: th, n: i, k: FOLDER, head, edge, ...(head ? { name: this.name[i], size: this.size[i] } : {}) });
      fill(i, x + edge, y + (head || edge), tw - 2 * edge, th - (head || edge) - edge);
    };
    const fill = (d, x, y, fw, fh) => {
      const total = this.size[d];
      if (fw < 2 || fh < 2 || !(total > 0)) return;
      const scale = (fw * fh) / total, all = children(d);
      let big = all.findIndex((i) => this.size[i] * scale < 20);
      if (big < 0 || big === all.length - 1) big = all.length;
      const items = all.slice(0, big).map((i) => ({ i, a: this.size[i] * scale }));
      if (big < all.length) {
        const by = new Array(KINDS.length).fill(0);
        let size = 0, count = 0;
        for (const i of all.slice(big)) { size += this.size[i]; count += this.kind[i] === FOLDER ? this.files[i] : 1; by[this.kind[i] === FOLDER ? this.mainKind(i) : this.kind[i]] += this.size[i]; }
        items.push({ rest: { n: d, size, count, k: by.indexOf(Math.max(...by)) }, a: size * scale });
        items.sort((a, b) => b.a - a.a);
      }
      squarify(items, x, y, fw, fh, (it, tx, ty, tw, th) => { if (it.rest) out.push({ t: 'rest', x: tx, y: ty, w: tw, h: th, ...it.rest }); else put(it.i, tx, ty, tw, th); });
    };
    fill(n, 0, 0, w, h);
    return out;
  }
}

/** squares as far as possible: items { a: area } from the biggest one, give(item, x, y, w, h). Bruls, Huizing, van Wijk: Squarified Treemaps */
function squarify(items, x, y, w, h, give) {
  let i = 0;
  while (i < items.length) {
    const side = Math.min(w, h);
    if (!(side > 0)) return;
    let sum = items[i].a, worst = Infinity, end = i + 1;
    const ratio = (s, max, min) => Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
    worst = ratio(sum, items[i].a, items[i].a);
    while (end < items.length) {
      const s = sum + items[end].a, r = ratio(s, items[i].a, items[end].a);
      if (r > worst) break;
      sum = s; worst = r; end++;
    }
    const thick = end === items.length ? Math.max(w, h) : Math.min(sum / side, Math.max(w, h)); // (the last row takes what is left)
    let at = 0;
    for (; i < end; i++) {
      const len = (items[i].a / sum) * side;
      if (w >= h) give(items[i], x, y + at, thick, len); else give(items[i], x + at, y, len, thick);
      at += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
}

module.exports = { DiskMap, KINDS, kindOf, topPlaces, squarify };
