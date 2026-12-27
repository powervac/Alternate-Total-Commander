'use strict';
// Added to the page of Byte Emulator (github.com/powervac/byte01) by tools/plugins.js: starts the files Commander gives to the window.
// They go the same way as files dropped on the page, so the emulator itself is not changed.

/** .fdi (a disk image with a table of sectors) -> .trd */
function fdiToTrd(d) {
  const u16 = (o) => d[o] | (d[o + 1] << 8), u32 = (o) => (u16(o) | (u16(o + 2) << 16)) >>> 0;
  if (String.fromCharCode(d[0], d[1], d[2]) !== 'FDI') throw new Error('not an FDI file');
  const cyls = u16(4), heads = u16(6), data = u16(10);
  const out = new Uint8Array(655360);
  let p = 14 + u16(12);
  for (let t = 0; t < cyls * heads; t++) {
    const base = data + u32(p), n = d[p + 6];
    const cyl = Math.floor(t / heads), head = t % heads;
    p += 7;
    for (let i = 0; i < n; i++, p += 7) {
      const r = d[p + 2], from = base + u16(p + 5);
      if (d[p + 3] !== 1 || r < 1 || r > 16 || cyl > 79 || head > 1) continue; // TR-DOS has 16 sectors of 256 bytes
      out.set(d.subarray(from, from + 256), ((cyl * 2 + head) * 16 + r - 1) * 256);
    }
  }
  return out;
}

/** .hob (one file of a TR-DOS disk) -> .scl */
function hobToScl(d) {
  const sectors = d[14], body = d.subarray(17, 17 + sectors * 256);
  const out = new Uint8Array(9 + 14 + sectors * 256 + 4);
  out.set([...'SINCLAIR'].map((c) => c.charCodeAt(0)));
  out[8] = 1;
  out.set(d.subarray(0, 13), 9);
  out[22] = sectors;
  out.set(body, 23);
  let sum = 0;
  for (let i = 0; i < out.length - 4; i++) sum += out[i];
  new DataView(out.buffer).setUint32(out.length - 4, sum, true);
  return out;
}

/** .z80 (versions 1, 2 and 3, 48K and 128K) -> .sna of a 128K machine. A 48K program gets the 48K ROM and locked memory pages, as on a real 128K; unlike in a
 *  48K .sna its address goes into a place of its own, nothing in the memory is overwritten. { data, ay } ay = the registers of the sound chip */
function z80ToSna(d) {
  if (d.length < 30) throw new Error('the file is damaged');
  const more = !(d[6] | d[7]), extra = more ? d[30] | (d[31] << 8) : 0, flags = d[12] === 255 ? 1 : d[12], hw = d[34];
  if (more && (d.length < 35 + extra - 3 || extra < 23)) throw new Error('the file is damaged');
  const is128 = more && (extra === 23 ? hw === 3 || hw === 4 : (hw >= 4 && hw <= 10) || hw === 12 || hw === 13);
  if (more && ((extra === 23 ? hw === 2 : hw === 2 || hw === 11) || hw > 13)) throw new Error('a snapshot of another computer (SamRam, Didaktik or Timex)');
  const banks = Array.from({ length: 8 }, () => new Uint8Array(16384));
  const unpack = (from, to, size, packed) => {
    if (!packed) return d.slice(from, from + size);
    const out = new Uint8Array(size);
    for (let i = from, n = 0; i < to && n < size;) {
      if (d[i] === 0xed && d[i + 1] === 0xed && i + 3 < to) { out.fill(d[i + 3], n, n + d[i + 2]); n += d[i + 2]; i += 4; } else out[n++] = d[i++];
    }
    return out;
  };
  if (!more) {
    const all = unpack(30, d.length, 49152, flags & 32);
    [5, 2, 0].forEach((b, k) => banks[b].set(all.subarray(k * 16384, (k + 1) * 16384)));
  } else {
    for (let i = 32 + extra; i + 3 <= d.length;) {
      const len = d[i] | (d[i + 1] << 8), page = d[i + 2], raw = len === 0xffff, size = raw ? 16384 : len, bank = is128 ? page - 3 : { 8: 5, 4: 2, 5: 0 }[page];
      i += 3;
      if (bank >= 0 && bank < 8) banks[bank].set(unpack(i, i + size, 16384, !raw));
      i += size;
    }
  }
  const port = is128 ? d[35] : 0x30, top = port & 7, rest = [0, 1, 2, 3, 4, 5, 6, 7].filter((b) => b !== 5 && b !== 2 && b !== top);
  const out = new Uint8Array(49183 + rest.length * 16384);
  out.set([d[10], d[19], d[20], d[17], d[18], d[15], d[16], d[22], d[21], d[4], d[5], d[13], d[14], d[2], d[3], d[23], d[24], d[25], d[26],
    d[27] ? 4 : 0, (d[11] & 127) | ((flags & 1) << 7), d[1], d[0], d[8], d[9], d[29] & 3, (flags >> 1) & 7]);
  [5, 2, top].forEach((b, k) => out.set(banks[b], 27 + k * 16384));
  out.set(more ? [d[32], d[33], port, 0] : [d[6], d[7], port, 0], 49179);
  rest.forEach((b, k) => out.set(banks[b], 49183 + k * 16384));
  return { data: out, ay: more && is128 ? { regs: d.slice(39, 55), sel: d[38] & 15 } : null };
}

let sound = null; // what a .z80 says about the sound chip: a .sna has no place for it
const CONVERT = { fdi: [fdiToTrd, 'trd'], hob: [hobToScl, 'scl'], z80: [(d) => { const r = z80ToSna(d); sound = r.ay; return r.data; }, 'sna'] };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const byId = (id) => document.getElementById(id);

let stateLoaded = false;
/** a tape: the computer starts again and Enter in its menu takes the first line, the tape loader */
async function startTape() {
  byId('selTapeSpeed').value = 'max';
  byId('selTapeSpeed').dispatchEvent(new Event('change'));
  byId('bReset').click();
  await pause(2500);
  if (stateLoaded) return; // F8 was quicker: the game is there already
  for (const type of ['keydown', 'keyup']) {
    window.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true }));
    await pause(150);
  }
}

/** the state (state.js: F7, F8): a Next has a snapshot of its own, the older machines the one of the emulator (.sna) with what does not fit into it */
async function saveState() {
  const m = window.machine, model = byId('selModel').value;
  if (m.next) return { model, next: await m.next.save() };
  const chip = (c) => structuredClone({ ...c }), t = m.tape, d = m.fdc.drives[0];
  return {
    model, sna: m.saveSNA(), ay: chip(m.ay), synth: chip(m.aySynth), dac: m.dac.slice(), disk: d && d.data.slice(),
    tape: t && { playing: t.playing, held: t.held, pos: t.pos, passed: t.passed, resumeAt: t.resumeAt, since: m.totalT() - t.startT }
  };
}
async function loadState(s) {
  stateLoaded = true;
  const m = window.machine, sel = byId('selModel');
  if (sel.value !== s.model) { sel.value = s.model; await sel.onchange(); }
  if (s.next) { if (!m.next) throw new Error('the Spectrum Next did not start'); return m.next.load(s.next); }
  m.auto = null;
  m.loadSNA(s.sna);
  Object.assign(m.ay, structuredClone(s.ay));
  Object.assign(m.aySynth, structuredClone(s.synth));
  m.dac.set(s.dac);
  const d = m.fdc.drives[0];
  if (d && s.disk && d.data.length === s.disk.length) d.data.set(s.disk);
  if (m.tape && s.tape) { const { since, ...t } = s.tape; Object.assign(m.tape, t, { startT: m.totalT() - since }); }
}

/** tapes are read at full speed (see startTape), disks too: while a program takes bytes from the controller the machine runs without its brake */
function quickDisks() {
  const m = window.machine, box = byId('cTurbo');
  let on = false;
  setInterval(() => {
    const gone = m.totalT() - (m.fdc.lastXfer || -1e9), now = !m.next && !m.auto && (m.fdc.mode !== 0 || m.fdc.busyUntil > 0 || (gone >= 0 && gone < 1e6));
    if (now === on || (now && box.checked)) return; // the user has switched it on
    on = box.checked = now;
    box.onchange();
  }, 20);
}

/** another disk or tape into the running computer; nothing starts again */
function putMedia(d) {
  const m = window.machine;
  if (m.next) throw new Error('the Spectrum Next has no disk drive here');
  let ext = d.name.split('.').pop().toLowerCase();
  if (/^(tap|tzx|wav)$/.test(ext)) {
    const dt = new DataTransfer();
    dt.items.add(new File([d.data], d.name));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return;
  }
  if (!d.disk) {                                 // it stays the same one, with everything written on it
    let data = d.data.slice();
    if (ext === 'fdi' || ext === 'hob') [data, ext] = [CONVERT[ext][0](data), CONVERT[ext][1]];
    if (ext === 'scl') [data, ext] = [window.Disk.sclToTrd(data), 'trd'];
    d.disk = new window.Disk(data, d.name.replace(/[^.]*$/, ext));
  }
  m.fdc.drives[0] = d.disk;
}
const MEDIA = ['trd', 'scl', 'fdi', 'hob', 'kdi', 'img', 'tap', 'tzx', 'wav'];

window.openInEmulator = async function (launch) {
  let id = 'basic';
  const dt = new DataTransfer();
  let ext = '', opened = null;
  for (const f of launch.files) {
    const r = await fetch(f.url);
    if (!r.ok) continue;
    let name = f.name, data = await r.arrayBuffer();
    if (!dt.items.length) {
      id = emuStates.sum(new Uint8Array(data));
      ext = name.split('.').pop().toLowerCase();
      opened = new Uint8Array(data);
      if (CONVERT[ext]) {
        try { data = CONVERT[ext][0](new Uint8Array(data)); } catch (e) { alert(name + ': ' + e.message); return; }
        name = name.replace(/[^.]*$/, CONVERT[ext][1]);
      }
    }
    dt.items.add(new File([data], name));
  }
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  const near = launch.near || [], first = launch.files[0];
  emuStates({ id, save: saveState, load: loadState, disks: { ext: MEDIA, where: /^(tap|tzx|wav)$/.test(ext) ? 'recorder' : 'drive', pass: true, name: first ? first.name : '', data: opened, near, put: putMedia, out: (d) => { if (d && !d.disk && window.machine.fdc && !/\.(tap|tzx|wav|sna|z80|nex|nxs)$/i.test(d.name)) d.disk = window.machine.fdc.drives[0]; } }, busy: () => (window.machine.auto ? 'The state is saved as soon as the disk has started' : '') });
  if (/^(tap|tzx|wav)$/.test(ext)) { await pause(300); await startTape(); }
  if (sound) {
    const m = window.machine;
    await pause(300);
    sound.regs.forEach((v, r) => { m.ay.write(r, v); m.aySynth.write(r, v); });
    m.ay.sel = sound.sel;
    sound = null;
  }
  quickDisks();
  window.__emuStarted = true;
};
// The window shows only the screen; the settings of the emulator (its title and the column on the right) open with the button in the corner
if (byId('scr')) {
  const style = document.createElement('style');
  style.textContent = `body:not(.panel) header, body:not(.panel) aside { display:none !important; }
body:not(.panel) { overflow:hidden; background:#000; }
body:not(.panel) main { padding:0; justify-content:center; align-items:center; height:100vh; }
body:not(.panel) #screenWrap { flex:0 1 auto; width:min(100vw, calc(100vh * var(--ratio, 1.25))); max-width:none; border-radius:0; box-shadow:none; }
#scr, #scr:focus, #scr:focus-visible { outline:none; }
#panelButton { position:fixed; left:8px; top:8px; z-index:10000; width:36px; height:32px; padding:0; font-size:18px; line-height:1; opacity:.35; }
#panelButton:hover, .panel #panelButton { opacity:1; }
.panel header { padding-left:54px; }
:fullscreen #panelButton { display:none; }`;
  document.head.append(style);
  const b = document.createElement('button');
  b.id = 'panelButton';
  b.textContent = '\u2699';
  b.title = 'Settings of the emulator';
  b.tabIndex = -1;
  b.addEventListener('mousedown', (e) => e.preventDefault()); // the keyboard stays with the computer
  b.addEventListener('click', () => { document.body.classList.toggle('panel'); byId('scr').focus(); });
  document.body.append(b);
}
// the emulator fills the status line as soon as its main loop runs
const waitForStart = setInterval(() => {
  const s = byId('status');
  if (s && /fps/.test(s.textContent)) { clearInterval(waitForStart); window.__emuReady = true; }
}, 100);
