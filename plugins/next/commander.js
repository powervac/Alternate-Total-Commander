'use strict';
// Added to the page of Byte Emulator (github.com/powervac/byte01) by tools/plugins.js: starts the files Commander gives to the window.
// They go the same way as files dropped on the page, so the emulator itself is not changed.
window.openInEmulator = async function (launch) {
  const dt = new DataTransfer();
  for (const f of launch.files) {
    const r = await fetch(f.url);
    if (r.ok) dt.items.add(new File([await r.arrayBuffer()], f.name));
  }
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  window.__emuStarted = true;
};
// the emulator fills the status line as soon as its main loop runs
const waitForStart = setInterval(() => {
  const s = document.getElementById('status');
  if (s && /fps/.test(s.textContent)) { clearInterval(waitForStart); window.__emuReady = true; }
}, 100);
