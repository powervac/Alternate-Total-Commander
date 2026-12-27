'use strict';
// F7 saves the state of the computer, F8 brings it back, also after the window was closed: one state for each game. The same in every emulator: this file goes
// into each plugin that has "share": ["state.js"] in its plugin.json. The page says how: emuStates({ id, save, load, busy }).
//   id     the game: emuStates.sum(its bytes)
//   save   -> an object with everything that is needed (or a promise of it)
//   load   gets this object back
//   busy   -> a text while saving has to wait (a disk is being read), '' = go
// A computer that has the keys F7 and F8 itself gets them with Alt.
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
      await db('readwrite', (o) => o.put({ ...s, time: Date.now() }, own.id));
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
      await own.load(s);
      say('The state of ' + new Date(s.time).toLocaleString() + ' is back');
    } catch (e) { console.error(e); say('The state was not loaded: ' + words(e)); } finally { working = false; }
  }
  // this file comes before the scripts of the emulator, so its keys come first, too
  for (const type of ['keydown', 'keyup', 'keypress']) {
    addEventListener(type, (e) => {
      if (!own || e.emuKey || (e.code !== 'F7' && e.code !== 'F8') || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.altKey) {
        const k = new KeyboardEvent(type, { key: e.key, code: e.code, keyCode: e.keyCode, which: e.keyCode, bubbles: true, cancelable: true, repeat: e.repeat });
        k.emuKey = true;
        e.target.dispatchEvent(k);
      } else if (type === 'keydown' && !e.repeat) (e.code === 'F7' ? save : load)();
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
    if (box.isConnected) return;
    for (const [text, work] of [['Save state (F7)', save], ['Load state (F8)', load]]) {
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
  return start;
})();
