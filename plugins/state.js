'use strict';
// F7 saves the state of the computer, F8 brings it back, also after the window was closed: one state for each game. The same in every emulator: this file goes
// into each plugin that has "share": ["state.js"] in its plugin.json. The page says how: emuStates({ id, save, load, busy }).
//   id     the game: emuStates.sum(its bytes)
//   save   -> an object with everything that is needed (or a promise of it)
//   load   gets this object back
//   disks  a computer with a drive (or a recorder): other disks go into it while it runs. F9 takes the next one of the game (they lie beside the opened one and
//          their names differ only in the number or letter), and a file that is dropped onto the window goes in, too, also one in a .zip:
//          { ext, name, data, near: [{ name, url | data }], put(disk), out(disk), read(), where, unpack(name, zip), made }. name, data = the opened file; put = into the drive,
//          made = the opened file is an archive, a written disk cannot take its place; out = before it is taken out; disk = { name, data } and what the page adds to it. With read() (-> the file as it is now, null = cannot be one)
//          emuStates.changes() is what window.emuChanges needs: every disk that was written to
//   busy   -> a text while saving has to wait (a disk is being read), '' = go
// A computer that has the keys F7 and F8 itself gets them with Alt.
/** the names of all disks of a game in their order, the opened one first: TESTDR1A, TESTDR1B; Game (Disk 1 of 2)[cr X], Game (Disk 2 of 2)[cr X][more] */
function diskSet(name, others) {
  const parts = (n) => { const tags = []; const base = n.toLowerCase().replace(/\[[^\]]*\]/g, (t) => { tags.push(t); return ''; }); return { base, tags }; };
  const me = parts(name), low = me.base, digit = (c) => c >= '0' && c <= '9', letter = (c) => c >= 'a' && c <= 'h';
  const alone = (s, i) => !/[a-z]/.test(s[i + 1] || '') && (!/[a-z]/.test(s[i - 1] || '') || s[i + 1] === '.'); // a letter that stands alone or ends the name
  const fits = (o) => {
    if (o.length !== low.length || o === low) return false;
    let n = 0;
    for (let i = 0; i < low.length; i++) if (o[i] !== low[i] && (++n > 2 || !((digit(o[i]) && digit(low[i])) || (letter(o[i]) && letter(low[i]) && alone(low, i))))) return false;
    return true;
  };
  const best = new Map([[low, { n: name, more: -1 }]]);
  for (const n of others) {
    const o = parts(n), more = Math.abs(o.tags.length - me.tags.length);
    const [few, many] = o.tags.length < me.tags.length ? [o.tags, me.tags] : [me.tags, o.tags];
    if (n === name || !fits(o.base) || !few.every((t) => many.includes(t))) continue;
    if (!best.has(o.base) || best.get(o.base).more > more) best.set(o.base, { n, more });
  }
  const all = [...best.keys()].sort(), at = all.indexOf(low);
  return [...all.slice(at), ...all.slice(0, at)].slice(0, 20).map((k) => best.get(k).n);
}
window.emuStates = (() => {
  let own = null, asked = false, working = false, hide = 0, fade = 0;
  const box = document.createElement('div'), note = document.createElement('div');
  const style = document.createElement('style');
  style.textContent = `#emu-state{position:fixed;top:8px;right:8px;z-index:10000;display:flex;gap:6px;opacity:0;pointer-events:none;transition:opacity .3s}
#emu-state.on{opacity:1;pointer-events:auto}
#emu-state button{padding:5px 10px;border:1px solid #666;border-radius:5px;background:#222d;color:#eee;font:13px/1.3 system-ui,sans-serif;cursor:pointer}
#emu-state button:hover{background:#3a7bd5;border-color:#3a7bd5}
#emu-state-note{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:10000;padding:5px 14px;border-radius:5px;background:#000c;color:#ddd;font:13px/1.4 system-ui,sans-serif;opacity:0;pointer-events:none;transition:opacity .5s}`;
  box.id = 'emu-state';
  note.id = 'emu-state-note';
  const say = (text) => { note.textContent = text; note.style.opacity = 1; clearTimeout(fade); fade = setTimeout(() => { note.style.opacity = 0; }, 4000); };
  const db = (mode, work) => new Promise((ok, no) => {
    const o = indexedDB.open('states', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('states');
    o.onerror = () => no(o.error);
    o.onsuccess = () => {
      const t = o.result.transaction('states', mode), r = work(t.objectStore('states'));
      t.oncomplete = () => { o.result.close(); ok(r.result); };
      t.onerror = t.onabort = () => { o.result.close(); no(t.error); };
    };
  });
  const words = (e) => (e && e.message ? e.message : String(e));
  async function save() {
    if (!own || asked || working) return;
    asked = true;
    try {
      for (let last = ''; asked;) {
        const wait = own.busy ? own.busy() : '';
        if (!wait) break;
        if (wait !== last) say(last = wait);
        await new Promise((r) => setTimeout(r, 5));
      }
      if (!asked) return;                        // another state was loaded meanwhile
      working = true;
      const s = await own.save();
      if (!s) throw new Error('the emulator cannot do it right now');
      const d = own.disks && rack[at], is = d && !d.own ? { name: d.name, slot: d.slot, data: d.data } : null; // another disk than the opened one is in the drive
      await db('readwrite', (o) => o.put({ ...s, inDrive: is, time: Date.now() }, own.id));
      say('The state is saved. F8 brings it back');
    } catch (e) { console.error(e); say('The state was not saved: ' + words(e)); } finally { asked = working = false; }
  }
  async function load() {
    if (!own || working) return;
    asked = false;
    working = true;
    try {
      const s = await db('readonly', (o) => o.get(own.id));
      if (!s) { say('There is no saved state of this game yet. F7 saves it'); return; }
      if (own.disks) {
        const is = s.inDrive;
        let d = is ? rack.find((r) => r.name === is.name) : rack.find((r) => r.own);
        if (!d) d = is;
        if (is) d.want = is.slot;
        await change(d);
      }
      await own.load(s);
      say('The state of ' + new Date(s.time).toLocaleString() + ' is back');
    } catch (e) { console.error(e); say('The state was not loaded: ' + words(e)); } finally { working = false; }
  }
  // ---- the disks of the game ----
  let rack = [], at = 0;
  const bytesOf = async (d) => { if (!d.data) { const r = await fetch(d.url); if (!r.ok) throw new Error('the file cannot be read'); d.data = new Uint8Array(await r.arrayBuffer()); } return d.data; };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  async function change(d) {
    const k = own.disks;
    if (d === rack[at]) return;
    await bytesOf(d);
    for (let i = 0; own.busy && own.busy() && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
    const was = rack[at];
    if (k.read && was && was.first) { const now = await k.read(); if (now) was.now = now; }
    if (k.out) await k.out(was);
    await k.put(d);
    if (!rack.includes(d)) rack.push(d);
    at = rack.indexOf(d);
    if (k.read && !d.first) d.first = await k.read();
  }
  /** changes the disk and says it; one after another */
  async function turn(d) {
    if (working) return;
    working = true;
    const where = own.disks.where || 'drive';
    try {
      await change(d);
      say(`In the ${where}: ${d.name}` + (rack.length > 1 ? ` (${at + 1} of ${rack.length})` : ''));
    } catch (e) { console.error(e); say(`${d.name} cannot be used: ` + words(e)); } finally { working = false; }
  }
  function next() {
    if (rack.length > 1) turn(rack[(at + 1) % rack.length]);
    else say('No other disk of this game lies beside it. Drag one from Commander onto this window');
  }
  const extOf = (n) => (/\.([a-z0-9]+)$/i.exec(n) || ['', ''])[1].toLowerCase();
  async function dropped(files) {
    const k = own.disks, list = [];
    try {
      for (const f of files) {
        const data = new Uint8Array(await f.arrayBuffer());
        list.push(...(extOf(f.name) !== 'zip' ? [{ name: f.name, data }] : await disksIn(f.name, data, 3)));
      }
    } catch (e) { say('The file cannot be used: ' + words(e)); return; }
    const good = list.filter((d) => k.ext.includes(extOf(d.name))).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!good.length) { say('This does not fit here. The computer takes ' + k.ext.map((x) => '.' + x).join(', ')); return; }
    // a disk that is known already is the same one, with everything that was written on it
    for (const r of rack) if (!r.data && good.some((d) => d.name === r.name)) await bytesOf(r).catch(() => {});
    const mine = good.map((d) => rack.find((r) => r.name === d.name && r.data && same(r.data, d.data)) || d);
    if (mine[0] === rack[at]) say(mine[0].name + ' is in the ' + (k.where || 'drive') + ' already'); else await turn(mine[0]);
    if (rack[at] === mine[0]) for (const d of mine) if (!rack.includes(d)) rack.push(d); // the others wait for F9
  }
  /** the disks of a .zip, also those in archives inside it (each disk of a game is often packed for itself). disks.unpack: the page makes a disk of what is in it */
  async function disksIn(name, data, deep) {
    const k = own.disks, out = [];
    for (const z of await unzip(data, (n) => k.ext.includes(extOf(n)) || (deep > 1 && extOf(n) === 'zip'))) {
      if (extOf(z.name) === 'zip') out.push(...(await disksIn(z.name, z.data, deep - 1))); else out.push(z);
    }
    return out.length || !k.unpack ? out : (await k.unpack(name, data)) || [];
  }
  /** the files of a .zip that are wanted -> [{ name, data }] */
  async function unzip(d, wanted) {
    const v = new DataView(d.buffer, d.byteOffset, d.length), out = [];
    let end = d.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('the archive is damaged');
    for (let p = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0; n--) {
      if (p + 46 > d.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('the archive is damaged');
      const len = v.getUint16(p + 28, true), name = new TextDecoder().decode(d.subarray(p + 46, p + 46 + len)).split('/').pop();
      if (name && wanted(name)) {
        const how = v.getUint16(p + 10, true), at = v.getUint32(p + 42, true), size = v.getUint32(p + 24, true);
        if (v.getUint16(p + 8, true) & 1) throw new Error('the archive has a password');
        if (size > 64e6 || (how !== 0 && how !== 8)) throw new Error('the archive cannot be read');
        const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = d.slice(from, from + v.getUint32(p + 20, true));
        out.push({ name, data: how ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw });
      }
      p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return out;
  }
  // only a real drop of the user: the page of the Spectrum makes some itself
  for (const type of ['dragenter', 'dragover', 'drop']) {
    addEventListener(type, (e) => {
      if (!e.isTrusted || !own) return;
      if (own.disks && own.disks.pass && type === 'drop' && ![...e.dataTransfer.files].some((f) => [...own.disks.ext, 'zip'].includes(extOf(f.name)))) return; // the page has a way of its own
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type !== 'drop') { e.dataTransfer.dropEffect = own.disks ? 'copy' : 'none'; say(!own.disks ? 'This game runs without disks: nothing can be put in here. Another game is opened in Commander' : `Drop it: it goes into the ${own.disks.where || 'drive'}, the computer goes on`); return; }
      if (own.disks && e.dataTransfer.files.length) dropped([...e.dataTransfer.files]);
    }, true);
  }
  const extra = (code) => (own && own.disks && code === 'F9' ? next : null);
  // this file comes before the scripts of the emulator, so its keys come first, too
  for (const type of ['keydown', 'keyup', 'keypress']) {
    addEventListener(type, (e) => {
      if (!own || e.emuKey || (e.code !== 'F7' && e.code !== 'F8' && !extra(e.code)) || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.altKey) {
        const k = new KeyboardEvent(type, { key: e.key, code: e.code, keyCode: e.keyCode, which: e.keyCode, bubbles: true, cancelable: true, repeat: e.repeat });
        k.emuKey = true;
        e.target.dispatchEvent(k);
      } else if (type === 'keydown' && !e.repeat) (extra(e.code) ? next : e.code === 'F7' ? save : load)();
    }, true);
  }
  addEventListener('mousemove', () => {
    if (!own) return;
    box.classList.add('on');
    clearTimeout(hide);
    hide = setTimeout(() => box.classList.remove('on'), 2500);
  }, true);
  const start = (o) => {
    own = o;
    rack = []; at = 0;
    if (o.disks) {
      const near = o.disks.near || [];
      rack = diskSet(o.disks.name, near.map((f) => f.name)).map((n, i) => (i ? { ...near.find((f) => f.name === n) } : { name: n, data: o.disks.data, own: true }));
      if (o.disks.read) Promise.resolve(o.disks.read()).then((d) => { if (rack[0]) rack[0].first = d; });
    }
    if (box.isConnected) return;
    for (const [text, work] of [...(o.disks ? [['Next disk (F9)', next]] : []), ['Save state (F7)', save], ['Load state (F8)', load]]) {
      const b = document.createElement('button');
      b.textContent = text;
      b.tabIndex = -1;
      for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick']) b.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); }); // the emulator keeps the keyboard
      b.addEventListener('click', (e) => { e.stopPropagation(); work(); });
      box.append(b);
    }
    document.head.append(style);
    document.body.append(box, note);
  };
  /** a name for the contents of a game; of a very large one only parts are read */
  start.sum = (d) => {
    let a = 2166136261, b = 5381;
    const step = Math.max(1, Math.floor(d.length / 8e6));
    for (let i = 0; i < d.length; i += step) { a = Math.imul(a ^ d[i], 16777619); b = (Math.imul(b, 33) + d[i]) | 0; }
    return d.length + '-' + (a >>> 0).toString(16) + (b >>> 0).toString(16);
  };
  start.say = say;
  start.disks = () => rack.map((d, i) => ({ disk: d, inside: i === at }));
  /** every disk that was written to, for window.emuChanges */
  start.changes = async () => {
    const out = [];
    for (const [i, d] of rack.entries()) {
      if (!d.first) continue;
      const now = i === at ? await own.disks.read() : d.now;
      if (i === at && !now) throw new Error('The disk cannot be saved as a file.');
      if (now && !same(now, d.first)) out.push({ name: d.name, data: now, replaces: !!d.own && !own.disks.made });
    }
    return out;
  };
  start.diskSet = diskSet;
  return start;
})();
