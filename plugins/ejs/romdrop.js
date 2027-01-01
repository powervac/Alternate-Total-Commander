'use strict';
// A system ROM of the user (plugin.json: romDrop) that is dropped onto the window: the program keeps it and starts the game again (pluginrun.js, takeRom).
// This comes before state.js, which takes everything that is dropped for a disk.
let romWords = null; // the messages, when this emulator takes such a file
function romSay(text) {
  const old = document.getElementById('rom'), box = document.createElement('div');
  if (old) old.remove();
  box.id = 'rom';
  box.textContent = text;
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 9000);
}
async function romDropped(f) {
  let r;
  try { r = await (await fetch('/system-rom', { method: 'POST', headers: { 'x-name': encodeURIComponent(f.name) }, body: await f.arrayBuffer() })).json(); } catch (e) { r = { bad: 'unknown' }; }
  romSay((romWords[r.ok ? (r.again ? 'again' : 'kept') : r.bad] || (r.ok ? 'Saved: {0} ({1}).' : 'This file cannot be used.')).replace('{0}', r.rom).replace('{1}', r.machine));
}
for (const type of ['dragenter', 'dragover', 'drop']) {
  addEventListener(type, (e) => {
    if (!romWords || !e.isTrusted) return;
    const f = e.dataTransfer.files[0];
    const is = type === 'drop' ? f && (/\.(rom|a500|a600|a1200|a4000)$/i.test(f.name) || [262144, 524288, 262155, 524299].includes(f.size)) : !drive; // while it is dragged nothing is known about the file
    if (!is) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (type === 'drop') romDropped(f); else e.dataTransfer.dropEffect = 'copy';
  }, true);
}
