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

const CONVERT = { fdi: [fdiToTrd, 'trd'], hob: [hobToScl, 'scl'] };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const byId = (id) => document.getElementById(id);

/** a tape: the computer starts again and Enter in its menu takes the first line, the tape loader */
async function startTape() {
  byId('selTapeSpeed').value = 'max';
  byId('selTapeSpeed').dispatchEvent(new Event('change'));
  byId('bReset').click();
  await pause(2500);
  for (const type of ['keydown', 'keyup']) {
    window.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true }));
    await pause(150);
  }
}

window.openInEmulator = async function (launch) {
  const dt = new DataTransfer();
  let ext = '';
  for (const f of launch.files) {
    const r = await fetch(f.url);
    if (!r.ok) continue;
    let name = f.name, data = await r.arrayBuffer();
    if (!dt.items.length) {
      ext = name.split('.').pop().toLowerCase();
      if (CONVERT[ext]) {
        try { data = CONVERT[ext][0](new Uint8Array(data)); } catch (e) { alert(name + ': ' + e.message); return; }
        name = name.replace(/[^.]*$/, CONVERT[ext][1]);
      }
    }
    dt.items.add(new File([data], name));
  }
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  if (/^(tap|tzx|wav)$/.test(ext)) { await pause(300); await startTape(); }
  window.__emuStarted = true;
};
// the emulator fills the status line as soon as its main loop runs
const waitForStart = setInterval(() => {
  const s = byId('status');
  if (s && /fps/.test(s.textContent)) { clearInterval(waitForStart); window.__emuReady = true; }
}, 100);
