'use strict';
// `api` is exposed as a global by preload.js (contextBridge)
const P = api.path;
const isMac = api.platform === 'darwin';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtNum = (n) => Math.floor(n).toLocaleString('en-US');
const fmtK = (b) => fmtNum(b / 1024);
const pad = (n) => String(n).padStart(2, '0');
function fmtDate(ms) {
  const d = new Date(ms);
  return `${dateText(pad(d.getDate()), pad(d.getMonth() + 1), d.getFullYear(), typeof LANG === 'string' ? LANG : 'en')} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function splitExt(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? [name.slice(0, i), name.slice(i + 1)] : [name, ''];
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} if (typeof onStoreSet === 'function') onStoreSet(k); }, // onStoreSet: settings sync (settingsync.js)
};

// ------------------------------------------------------------------ icons
const FOLDER_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe59a"/><stop offset="1" stop-color="#ffc83a"/></linearGradient></defs>' +
  '<path d="M.5 3q0-1 1-1h4.2L7.3 3.600H14.500q1 0 1 1V12.500q0 1-1 1H1.500q-1 0-1-1z" fill="#f2ae0c"/><path d="M.5 5.500h15V13q0 1-1 1H1.500q-1 0-1-1z" fill="url(#f)"/><path d="M1 13.600h14" stroke="#dd9f10" stroke-width=".8"/></svg>');
// ".." as in Total Commander: a grey arrow that comes from the right and points up
const UP_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><defs><linearGradient id="u" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d4d4d4"/><stop offset="1" stop-color="#6f6f6f"/></linearGradient></defs>' +
  '<path d="M7 1.500L12.500 7.500H9.800V10.500H14.500V14.500H8.200Q4.200 14.500 4.200 10.500V7.500H1.500Z" fill="url(#u)" stroke="#3c3c3c" stroke-width="1" stroke-linejoin="round"/></svg>');
const FILE_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><path d="M3 1h7l3 3v11H3z" fill="#fff" stroke="#7a7a7a"/><path d="M10 1v3h3" fill="none" stroke="#7a7a7a"/></svg>');
const UNIQUE_ICON_EXT = new Set(['exe', 'lnk', 'ico', 'url', 'app', 'dmg', 'icns']);
const iconCache = new Map(); // key -> dataURL | Promise
function iconKey(name, ext) {
  return UNIQUE_ICON_EXT.has(ext.toLowerCase()) ? 'f:' + name : 'e:' + ext.toLowerCase();
}
/**
 * the icon for one file of a panel. On a server and inside an archive the system cannot look at the file itself, but the kind is enough:
 * it gives the icon of "x.mkv" without such a file
 */
function iconOf(panel, it, ext, big) {
  const here = !panel.arc && !panel.rem && !it.srv, name = here ? it.name : 'x' + (/^[\p{L}\p{N}_~!#$+-]{1,20}$/u.test(ext) ? '.' + ext : '');
  if (firstPart(it.name)) { // a part of an archive looks like an archive
    const k = (big ? 'big ' : '') + 'e:7z';
    requestIcon(k, 'x.7z', { big: !!big, arc: true });
    return [k, iconCache.get(k) || FILE_ICON];
  }
  const key = (big ? 'big ' : '') + (here ? iconKey(it.name, ext) : 'e:' + (name === 'x' ? '' : ext.toLowerCase()));
  requestIcon(key, here ? P.join(panel.dir, name) : name, { big: !!big, arc: isArc(name) });
  return [key, iconCache.get(key) || FILE_ICON];
}
function requestIcon(key, fullPath, opts) {
  if (iconCache.has(key)) return;
  iconCache.set(key, null);
  api.icon(fullPath, opts).then((url) => {
    if (!url) return;
    iconCache.set(key, url);
    document.querySelectorAll('img[data-ik]').forEach((img) => {
      if (img.dataset.ik === key) img.src = url;
    });
  });
}

// ------------------------------------------------------------------ thumbnails (grid view)
const thumbCache = new Map(); // "path|mtime|size" -> dataURL | null
const thumbQueue = [];
let thumbBusy = 0;
function thumbLoad(panel, cell) {
  const it = panel.view[+cell.dataset.i];
  if (!it) return;
  const rem = it.srv ? it.srv.conn : panel.rem;
  const file = it.srv ? it.srv.path : rem ? remJoin(rem.path, it.name) : P.join(panel.dir, it.name);
  const size = thumbRequest(panel.thumbSize(), window.devicePixelRatio);
  const key = `${rem ? 'rem:' + rem.id + '|' : ''}${file}|${it.mtime}|${it.size}|${size}`;
  thumbQueue.push({ panel, cell, it, file, key, size, remId: rem ? rem.id : null });
  thumbPump();
}
function thumbPump() {
  while (thumbBusy < 3 && thumbQueue.length) {
    const job = thumbQueue.shift();
    if (!job.cell.isConnected) continue; // scrolled away / re-rendered
    thumbBusy++;
    const done = (url) => {
      thumbBusy--;
      if (url && job.cell.isConnected && job.panel.view[+job.cell.dataset.i] === job.it) {
        const img = job.cell.querySelector('img.th');
        const box = job.cell.querySelector('.th-box');
        if (img) { delete img.dataset.ik; img.src = url; if (box) box.classList.add('real'); }
      }
      thumbPump();
    };
    if (thumbCache.has(job.key)) done(thumbCache.get(job.key));
    else if (job.remId) api.thumbRemote({ id: job.remId, path: job.file, size: job.size, key: job.key, fsize: job.it.size }).then((u) => { thumbCache.set(job.key, u); done(u); }, () => done(null));
    else api.thumb({ file: job.file, size: job.size, key: job.key }).then((u) => { thumbCache.set(job.key, u); done(u); }, () => done(null));
  }
}

// ------------------------------------------------------------------ dialogs
let modalCount = 0;
function openModal(box) {
  // a dialog in a window of its own (dlgwin.js), unless that is switched off in Configuration > Display
  if (box.classList.contains('dlg') && store.get('dlgWindows', true) !== false && typeof dlgPopup === 'function') { const c = dlgPopup(box); if (c) return c; }
  const root = $('#modal-root');
  root.appendChild(box);
  root.classList.add('open');
  modalCount++;
  return () => {
    box.remove();
    modalCount--;
    if (!root.children.length) root.classList.remove('open'); // the dim layer depends on dialogs only (the editor also counts in modalCount)
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
  };
}
/** buttons: [{label, value, primary?, cancel?}] -> {value, input} */
/** letter of a key by its position on the keyboard, so shortcuts also work with a Russian (or any other) layout: Ctrl+С = Ctrl+C */
const keyLetter = (e) => (/^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : String(e.key).toLowerCase());

function dialog({ title, text, note, input, inputType, buttons }) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dlg';
    box.innerHTML =
      `<div class="dlg-title">${esc(title)}</div><div class="dlg-body"><div class="dlg-text">${esc(text || '')}</div>` +
      (note ? `<div class="dlg-text dlg-note" translate="no">${esc(note)}</div>` : '') + // data (names, sizes): never translated
      (input !== undefined ? `<input class="dlg-input" spellcheck="false"${inputType === 'password' ? ' type="password" autocomplete="off"' : ''}>` : '') +
      '</div><div class="dlg-btns"></div>';
    const inp = $('.dlg-input', box);
    if (inp) inp.value = input;
    const primary = buttons.find((b) => b.primary) || buttons[0];
    const cancel = buttons.find((b) => b.cancel) || buttons[buttons.length - 1];
    let close;
    const done = (b) => { close(); resolve({ value: b.value, input: inp ? inp.value : undefined }); };
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b === primary) el.className = 'primary';
      el.onclick = () => done(b);
      $('.dlg-btns', box).appendChild(el);
    }
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const hot = buttons.find((b) => b.key && b.key === e.key);
      if (hot) { e.preventDefault(); done(hot); }
      else if (e.key === 'Escape') { e.preventDefault(); done(cancel); }
      else if (e.key === 'Enter' && (!(e.target instanceof HTMLButtonElement))) { e.preventDefault(); done(primary); }
      else if (e.key === 'Tab') {
        const f = [...box.querySelectorAll('input,button')];
        const i = f.indexOf(document.activeElement);
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        e.preventDefault();
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target instanceof HTMLButtonElement) {
        const f = [...box.querySelectorAll('button')];
        const i = f.indexOf(document.activeElement);
        f[(i + (e.key === 'ArrowLeft' ? -1 : 1) + f.length) % f.length].focus();
      }
    });
    close = openModal(box);
    if (inp) {
      inp.focus();
      // select the name part only when the value ends with a *.* mask: select all
      inp.select();
    } else {
      $('button.primary', box).focus();
    }
  });
}
const msg = (title, text) => dialog({ title, text, buttons: [{ label: 'OK', value: 'ok', primary: true }] });

function progressDialog(title, onCancel, onBackground, onPause) {
  let box, close, timer, closed = false, paused = false;
  const t0 = Date.now();
  let lastT = t0, lastDone = 0, speed = 0; // bytes per second, smoothed
  const mb = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' G' : (n / 1048576).toFixed(1) + ' M');
  const rate = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' G/s' : (n / 1048576).toFixed(1) + ' M/s');
  const secs = (x) => { const n = Math.round(x); return n >= 3600 ? Math.floor(n / 3600) + ' h ' + Math.floor((n % 3600) / 60) + ' min' : n >= 60 ? Math.floor(n / 60) + ' min ' + (n % 60) + ' s' : n + ' s'; };
  const show = () => {
    if (closed) return;
    box = document.createElement('div');
    box.className = 'dlg pg';
    box.innerHTML =
      `<div class="dlg-title">${esc(title)}</div><div class="dlg-body"><div class="dlg-text pg-head">&nbsp;</div>` +
      '<div class="pg-paths"><div>From: <span class="pg-from"></span></div><div>To: <span class="pg-to"></span></div></div>' +
      '<div class="pg-line"><div class="bar"><i class="pg-f"></i></div><span class="pg-fp">0 %</span></div>' +
      '<div class="pg-line"><div class="bar bar2"><i class="pg-t"></i></div><span class="pg-tp">0 %</span></div>' +
      '<div class="pg-row"><span class="pg-n"></span><span class="pg-size"></span><span class="pg-speed"></span></div></div>' +
      `<div class="dlg-btns">${onPause ? '<button class="pg-pause" style="display:none">Pause</button>' : ''}<button class="primary pg-cancel">Cancel</button>${onBackground ? '<button class="pg-bg">Background</button>' : ''}</div>`;
    const btn = $('.pg-cancel', box);
    if (onBackground) $('.pg-bg', box).onclick = () => onBackground();
    if (onPause) {
      const pb = $('.pg-pause', box);
      pb.onclick = () => { paused = !paused; pb.textContent = paused ? 'Resume' : 'Pause'; onPause(paused); };
    }
    const cancel = () => { if (btn.disabled) return; onCancel(); btn.disabled = true; btn.textContent = 'Cancelling...'; };
    btn.onclick = cancel;
    box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') cancel(); });
    close = openModal(box);
    btn.focus();
  };
  timer = setTimeout(show, 250);
  return {
    update(p) {
      const now = Date.now();
      if (p.steps) { // only whole percents are known (7za): between two of them nothing seems to move, so the speed is the average since the start
        if (p.done !== lastDone) { speed = (p.done * 1000) / Math.max(1, now - t0); lastDone = p.done; }
      } else if (now - lastT >= 500) {
        const inst = ((p.done - lastDone) * 1000) / (now - lastT);
        speed = speed ? speed * 0.6 + inst * 0.4 : inst;
        lastT = now; lastDone = p.done;
      }
      if (!box) return;
      const pct = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
      const fpct = p.ftotal ? Math.min(100, Math.round((p.fdone / p.ftotal) * 100)) : pct;
      $('.pg-head', box).textContent = `${title.replace(/ .*/, '')}: ${paused ? 'paused' : speed > 0 ? (speed / 1024).toFixed(0).replace(/\B(?=(\d{3})+$)/g, ',') + ' kbytes/s' : ''}${paused ? '' : ', ' + secs((now - t0) / 1000)}`;
      $('.pg-from', box).textContent = p.from || p.current || '';
      $('.pg-to', box).textContent = p.to || '';
      $('.pg-to', box).parentElement.hidden = !p.to; // no "To:" line when the job does not tell the target
      const fl = $('.pg-f', box).closest('.pg-line');
      fl.hidden = !p.ftotal; // the bar of the current file only when its size is known; otherwise the one total bar is enough
      $('.pg-f', box).style.width = fpct + '%';
      $('.pg-fp', box).textContent = fpct + ' %';
      $('.pg-t', box).style.width = pct + '%';
      $('.pg-tp', box).textContent = pct + ' %';
      $('.pg-n', box).textContent = p.nt ? `${p.n} / ${p.nt}` : '';
      $('.pg-size', box).textContent = `${mb(p.done)} / ${mb(p.total)}` + (speed > 0 && p.total > p.done && !paused ? `   (${secs((p.total - p.done) / speed)} left)` : '');
      $('.pg-speed', box).textContent = speed > 0 && !paused ? rate(speed) : '';
      const pb = $('.pg-pause', box);
      if (pb && p.pausable) pb.style.display = '';
    },
    close() {
      closed = true;
      clearTimeout(timer);
      if (close) close();
    },
  };
}

// ------------------------------------------------------------------ panel
let panels = [];
let active = 0;
let qvIdx = null; // index of the panel that currently shows the Ctrl+Q quick view (see quickview.js)
let drives = [];
let places = []; // Home, Desktop, Documents, Downloads... (shown in the Alt+F1 / Alt+F2 list)
const A = () => panels[active];
const O = () => panels[1 - active];
// the look of the lists on Windows is the one of Total Commander: its font and the height of its rows (style.css, :root.win)
if (api.platform === 'win32') document.documentElement.classList.add('win');
// (once: the brackets around folders are on from now on, also where the old default was saved)
if (!store.get('tcLook', false)) { store.set('tcLook', true); if (store.get('dirBrackets', true) === false) store.set('dirBrackets', true); }
/** the letter of the disk is shown small, as in Total Commander (only shown: the paths themselves are not changed) */
const shownDrive = (dir) => (api.platform === 'win32' && /^[A-Z]:/.test(dir) ? dir[0].toLowerCase() + dir.slice(1) : dir);
const ROW_H = api.platform === 'win32' ? 17 : 20; // (as --row-h in style.css)

/** while a remote folder (NAS, SFTP, FTP, WebDAV, Dropbox, Google Drive) is loading: a window "connecting" and no clicks or keys for other folders; returns the function that removes it */
function remBusyOn(conn) {
  modalCount++;
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;cursor:progress;background:transparent';
  const box = document.createElement('div');
  box.style.cssText = 'display:none;padding:18px 28px;border:1px solid var(--border,#555);border-radius:8px;background:var(--bg,#2b2b2b);color:var(--fg,#ddd);box-shadow:0 8px 30px rgba(0,0,0,.5);font-size:14px';
  box.textContent = tr('Connecting and loading the folder...') + ' ' + (conn.name || '');
  ov.appendChild(box);
  ov.addEventListener('keydown', (e) => { e.preventDefault(); e.stopPropagation(); }, true);
  document.body.appendChild(ov);
  const t = setTimeout(() => { box.style.display = 'block'; }, 250);
  let done = false;
  return () => { if (done) return; done = true; clearTimeout(t); ov.remove(); modalCount--; };
}

class Panel {
  constructor(idx, el) {
    this.idx = idx;
    this.el = el;
    this.dir = '';
    this.arc = null; // {file, inner} while browsing inside a zip
    this.rem = null; // {id, name, path} while browsing a Synology NAS
    this.lastLocal = ''; // last local folder (where "up" from the NAS root goes)
    this.items = [];
    this.view = [];
    this.cursor = 0;
    this.sel = new Set();
    this.sortKey = store.get(`sortKey${idx}`, 'name');
    this.sortRev = store.get(`sortRev${idx}`, false);
    this.thumbs = store.get(`thumbs${idx}`, false);
    this.dirSizes = new Map(); // full path of a folder -> total size of its files (calculated with Space), cleared by a reread
    this.hist = [];
    this.hi = -1;
    this.lastDirOnDrive = new Map();
    el.innerHTML =
      '<div class="favbar" hidden></div>' +
      '<div class="top"><button class="drive" tabindex="-1"></button><select class="sshmode" tabindex="-1" hidden><option value="console">Console</option><option value="files">File manager</option></select><span class="space"></span><button class="otherpanel" tabindex="-1" title="Other panel (Tab)">\u21c4</button><span class="navb"><button class="nav-root" tabindex="-1" title="Root folder">\\</button><button class="nav-up" tabindex="-1" title="Parent folder (Backspace)">..</button></span></div>' +
      '<div class="tabs"></div>' +
      '<div class="pathrow"><div class="pathbar"></div><button class="nav-fav" tabindex="-1" title="Directory hotlist">*</button><button class="nav-hist" tabindex="-1" title="Folder history">\u25bc</button></div>' +
      '<div class="dupbar" hidden><button type="button" tabindex="-1" data-mark="newer" title="In every group all files except the oldest one are marked">Mark all newest duplicates</button><button type="button" tabindex="-1" data-mark="older" title="In every group all files except the newest one are marked">Mark all older duplicates</button></div>' +
      '<div class="colhead"><div data-k="name">Name</div><div data-k="ext">Ext</div><div data-k="size" class="r">Size</div><div data-k="time">Date</div><div data-k="attr">Attr</div></div>' +
      '<div class="list"></div><div class="qvbox"></div><div class="termbox"></div><div class="foot"><div class="status"></div><input type="range" class="thumbzoom" min="64" max="384" step="8" tabindex="-1" title="Thumbnail size"></div>';
    this.consoleOn = false; // SSH panel showing the console instead of the file list
    this.qv = false;
    this.$drive = $('.drive', el);
    this.$space = $('.space', el);
    $('.otherpanel', el).onclick = () => panels[1 - this.idx].focus(); // one panel mode: show the other one
    this.$mode = $('.sshmode', el);
    this.$mode.onchange = () => { const v = this.$mode.value; this.focus(); if (typeof sshSetMode === 'function') sshSetMode(this, v); };
    this.$path = $('.pathbar', el);
    this.$list = $('.list', el);
    this.$dupbar = $('.dupbar', el); // the buttons of a list of duplicates
    this.$dupbar.onmousedown = (e) => { e.preventDefault(); this.focus(); }; // the keys stay with the list
    this.$dupbar.onclick = (e) => { const b = e.target.closest('[data-mark]'); if (b) this.markDuplicates(b.dataset.mark); };
    this.$status = $('.status', el);
    this.$zoom = $('.thumbzoom', el);
    this.$zoom.oninput = () => this.setThumbSize(+this.$zoom.value);
    this.$zoom.onchange = () => this.$zoom.blur(); // the arrow keys belong to the files again
    this.$zoom.ondblclick = () => this.setThumbSize(THUMB_DEFAULT);
    // Ctrl (Cmd) + the wheel over the thumbnails changes their size too
    this.$list.addEventListener('wheel', (e) => {
      if (!this.thumbs || !(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      this.setThumbSize(this.thumbSize() + (e.deltaY < 0 ? 16 : -16));
    }, { passive: false });
    this.$head = $('.colhead', el);
    this.$tabs = $('.tabs', el);
    this.$qv = $('.qvbox', el);
    this.$term = $('.termbox', el);
    this.tabs = [null]; // saved state of every tab; the live (active) one is rebuilt by tabState()
    this.ti = 0;

    this.$tabs.addEventListener('mousedown', (e) => {
      const t = e.target.closest('.tab');
      if (!t) return;
      e.preventDefault();
      this.focus();
      const i = +t.dataset.i;
      if (e.button === 1) this.closeTab(i);
      else if (e.button === 0) this.switchTab(i);
    });
    this.$tabs.addEventListener('dblclick', (e) => {
      const t = e.target.closest('.tab');
      if (t) this.closeTab(+t.dataset.i);
    });

    this.$drive.onmousedown = (e) => e.preventDefault();
    this.$drive.onclick = () => openDrivePicker(this);
    // the width of the columns: drag the left edge of a column (the name column takes what is left); a double click puts the default width back; both panels share the widths
    for (const c of this.$head.querySelectorAll('[data-k]:not([data-k="name"])')) {
      const h = document.createElement('b');
      h.className = 'rz';
      h.dataset.c = c.dataset.k === 'time' ? 'time' : c.dataset.k;
      c.appendChild(h);
    }
    this.$head.addEventListener('mousedown', (e) => {
      const h = e.target.closest('.rz');
      if (!h) return;
      e.preventDefault();
      e.stopPropagation();
      const k = h.dataset.c;
      const startX = e.clientX;
      const start = h.parentElement.getBoundingClientRect().width;
      h.classList.add('drag');
      // the names keep their share of the panel (fitCols)
      const others = [...this.$head.querySelectorAll('[data-k]:not([data-k="name"])')].filter((c) => c.dataset.k !== k).reduce((s, c) => s + c.getBoundingClientRect().width, 0);
      const room = Math.max(COL_DEF[k], Math.floor(this.$list.clientWidth * 0.6 - others));
      const move = (ev) => { setColWidth(this, k, Math.min(start + (startX - ev.clientX), room)); };
      const up = () => { h.classList.remove('drag'); document.removeEventListener('mousemove', move, true); document.removeEventListener('mouseup', up, true); };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('mouseup', up, true);
    });
    this.$head.addEventListener('dblclick', (e) => { const h = e.target.closest('.rz'); if (h) { e.stopPropagation(); setColWidth(this, h.dataset.c, null); } });
    this.$head.addEventListener('click', (e) => { if (e.target.closest('.rz')) e.stopImmediatePropagation(); }, true);
    this.$head.onclick = (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k;
      if (k) { this.focus(); this.setSort(k, true); }
    };
    this.$list.addEventListener('mousedown', (e) => {
      const row = e.target.closest('.row');
      if (!row) return;
      this.focus();
      const i = +row.dataset.i;
      if (e.button === 2) {
        this.setCursor(i);
        this.toggleSel(i, false);
        e.preventDefault();
      } else if (e.button === 0) {
        this.setCursor(i);
        if (e.ctrlKey || (isMac && e.metaKey)) this.toggleSel(i, false);
      }
    });
    // drag out: the files go to the program under the mouse (Explorer, a browser, a mail window...); the dragged row alone when it is not selected
    this.$list.addEventListener('dragstart', (e) => {
      e.preventDefault();
      const row = e.target.closest && e.target.closest('.row');
      if (!row || this.rem || this.list) return;
      const it = this.view[+row.dataset.i];
      if (!it || it.up) return;
      const names = this.sel.has(it.name) && this.sel.size ? [...this.sel] : [it.name];
      if (this.arc) return this.dragFromArchive(names);
      api.dragOut(names.map((n) => P.join(this.dir, n)));
    });
    this.$list.addEventListener('dblclick', (e) => {
      if (e.target.closest('.row')) this.enter();
    });
    this.$list.addEventListener('contextmenu', (e) => e.preventDefault());
    this.$path.onmousedown = () => this.focus();
    for (const [cls, run] of [['.nav-root', () => this.goRoot()], ['.nav-up', () => this.goUp()], ['.nav-fav', () => openHotlist()], ['.nav-hist', () => this.openHistory()]]) {
      const b = $(cls, el);
      b.onmousedown = (e) => { e.preventDefault(); this.focus(); };
      b.onclick = () => { if (!this.consoleOn && !modalCount) run(); };
    }
    this.$status.onmousedown = () => this.focus();
  }

  /** files of an archive (a disk for a running emulator): temporary copies are dragged. Only small ones, they must be ready while the mouse button is still down */
  async dragFromArchive(names) {
    const { file, inner } = this.arc, items = names.map((n) => this.view.find((x) => x.name === n));
    if (items.some((x) => !x || x.isDir) || items.length > 20 || items.reduce((n, x) => n + x.size, 0) > 32e6) return;
    let held = true;
    const up = () => { held = false; };
    addEventListener('mouseup', up, { once: true, capture: true });
    try {
      const files = [];
      for (const n of names) { const t = await api.zipTemp({ archive: file, inner, name: n }); if (t.error) return; files.push(t.file); }
      if (held) api.dragOut(files);
    } finally { removeEventListener('mouseup', up, { capture: true }); }
  }

  /** the "\\" button of the drive line: the top folder of the disk, the server or the archive */
  goRoot() {
    if (this.list) return this.goUp();
    if (this.arc) return this.loadArc(this.arc.file, '');
    if (this.rem) return this.loadRem(this.rem, '/');
    const sep = P.sep;
    const m = /^([a-z]:)|^(\\\\[^\\]+\\[^\\]+)/i.exec(this.dir);
    return this.load(m ? m[0] + sep : sep);
  }

  /** the arrow at the end of the path line: the folders this tab has been in, the latest first */
  openHistory() {
    const seen = new Set();
    const rows = [];
    for (let i = this.hist.length - 1; i >= 0; i--) {
      const n = this.hist[i];
      const label = n.arc ? n.arc.file + (n.arc.inner ? P.sep + n.arc.inner : '') : n.rem ? `${n.rem.name}: ${n.rem.path}` : n.dir;
      if (label && !seen.has(label)) { seen.add(label); rows.push({ label, nav: n }); }
    }
    if (!rows.length) return;
    const box = document.createElement('div');
    box.className = 'drivemenu histmenu';
    const r = this.$path.getBoundingClientRect();
    box.style.left = r.left + 'px';
    box.style.top = r.bottom + 'px';
    box.style.maxWidth = r.width + 'px';
    let at = 0;
    box.innerHTML = rows.map((x, i) => `<div class="it" data-i="${i}">${esc(x.label)}</div>`).join('');
    const mark = (i) => {
      at = Math.max(0, Math.min(rows.length - 1, i));
      [...box.children].forEach((c, j) => c.classList.toggle('on', j === at));
      box.children[at].scrollIntoView({ block: 'nearest' });
    };
    let closeModal = null;
    const outside = (e) => { if (!box.contains(e.target)) close(); };
    const close = () => { document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', keys, true); box.remove(); modalCount--; };
    const go = (i) => { close(); this.focus(); this.go(rows[i].nav); };
    const keys = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') close();
      else if (e.key === 'Enter') go(at);
      else if (e.key === 'ArrowDown') mark(at + 1);
      else if (e.key === 'ArrowUp') mark(at - 1);
    };
    box.onmousemove = (e) => { const it = e.target.closest('.it'); if (it) mark(+it.dataset.i); };
    box.onclick = (e) => { const it = e.target.closest('.it'); if (it) go(+it.dataset.i); };
    modalCount++;
    document.body.appendChild(box);
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', keys, true);
    mark(0);
  }

  focus() {
    if (this.qv) return; // the quick view panel never takes the focus
    active = this.idx;
    const shown = this.el.classList.contains('active');
    panels.forEach((p) => p.el.classList.toggle('active', p === this));
    $('#cmdprompt').textContent = shownDrive(this.dir) + '>';
    if (!shown && $('#panels').classList.contains('one')) this.scrollToCursor(); // it was hidden: bring the cursor into sight
  }

  cur() { return this.view[this.cursor]; }

  /** items operated on: selection, or the item under the cursor */
  targets() {
    if (this.consoleOn) return []; // the list is hidden behind the console
    if (this.sel.size) return this.items.filter((i) => this.sel.has(i.name));
    const c = this.cur();
    return c && !c.up ? [c] : [];
  }

  /** remote folder that uploads go to: the console's current directory while the console is shown */
  uploadDir() { return this.consoleOn && typeof sshCwd === 'function' ? sshCwd(this) : this.rem.path; }

  /** real folder on disk: the panel's folder, or the folder that holds the open archive */
  realDir() { if (this.list) return (this.listFrom && this.listFrom.dir) || api.home; return this.arc ? (this.arc.remote ? this.lastLocal || api.home : P.dirname(this.arc.file)) : this.rem ? this.lastLocal || api.home : this.dir; }

  /** location snapshot: {dir}, {arc:{file,inner}} or {rem:{id,name,path}} */
  snap() { if (this.list) return this.listFrom || { dir: api.home }; return this.arc ? { arc: { ...this.arc } } : this.rem ? { rem: { ...this.rem } } : { dir: this.dir }; }
  go(nav, opts) {
    if (nav.rem) return this.loadRem(nav.rem, nav.rem.path, opts);
    return nav.arc ? this.loadArc(nav.arc.file, nav.arc.inner, { ...opts, remote: nav.arc.remote }) : this.load(nav.dir, opts);
  }

  /** key of a location (folder, archive folder, remote folder) for the remembered scroll position */
  static navKey(nav) { return nav.arc ? 'a:' + nav.arc.file + '|' + (nav.arc.inner || '') : nav.rem ? 'r:' + nav.rem.id + '|' + nav.rem.path : 'd:' + nav.dir; }

  _commit(res, dir, arc, nav, opts, rem = null) {
    // remember where the view of the folder we are leaving stood: scroll position and the file under the cursor
    if (!this.posMap) this.posMap = new Map();
    if (this.view && this.view.length) { const c = this.cur(); this.posMap.set(Panel.navKey(this.snap()), { top: this.$list.scrollTop, name: c && !c.up ? c.name : undefined }); }
    const keepSel = opts.keepSel ? new Set(this.sel) : null;
    this.list = null; // a normal folder replaces a list of search results
    this.listFrom = null;
    this.arc = arc;
    this.rem = rem;
    if (!rem && !(arc && arc.remote)) this.lastLocal = arc ? P.dirname(arc.file) : dir;
    // leaving the SSH server (another disk, a favourite folder ...): the console must not stay on top of the new list
    if (this.consoleOn && !(rem && rem.type === 'sftp')) sshShowList(this);
    this.dir = dir;
    this.items = res.items;
    this.sel = new Set();
    if (keepSel) for (const i of this.items) if (keepSel.has(i.name)) this.sel.add(i.name);
    if (opts.push !== false) {
      this.hist = this.hist.slice(0, this.hi + 1);
      this.hist.push(nav);
      this.hi = this.hist.length - 1;
    }
    this.rebuild(opts.focusName);
    // coming back to a folder (Backspace / back): the list stands where it stood, the folder we came from is at the same place on the screen
    if (opts.focusName !== undefined && opts.restoreTop !== false) {
      const saved = this.posMap.get(Panel.navKey(nav));
      if (saved) { this.$list.scrollTop = saved.top; this.scrollToCursor(); }
    }
    this.updateHeader();
    store.set(`dir${this.idx}`, this.realDir());
    if (active === this.idx) $('#cmdprompt').textContent = shownDrive(this.dir) + '>';
    this.renderTabs();
    return true;
  }

  // ---------------------------------------------------------------- tabs
  tabState() {
    const c = this.cur();
    return { nav: this.snap(), focus: c && !c.up ? c.name : undefined, sortKey: this.sortKey, sortRev: this.sortRev, hist: this.hist, hi: this.hi };
  }

  tabTitle(nav) {
    if (nav.rem) return nav.rem.path === '/' ? nav.rem.name : nav.rem.path.split('/').pop() || nav.rem.name;
    let p = nav.arc ? (nav.arc.inner ? nav.arc.inner.split('/').pop() : P.basename(nav.arc.file)) : P.basename(nav.dir);
    if (!p) p = nav.dir; // drive root
    return p;
  }

  renderTabs(fromPeer) {
    const list = this.tabs.map((t, i) => (i === this.ti ? this.snap() : t.nav));
    // when one panel has tabs, both show their tab row (a panel with one tab shows that one): the two lists of files stay on the same level
    const peers = typeof panels !== 'undefined' && Array.isArray(panels) ? panels.filter((q) => q && q !== this && q.tabs) : [];
    const any = list.length > 1 || peers.some((q) => q.tabs.length > 1);
    this.$tabs.classList.toggle('on', any);
    this.$tabs.innerHTML = list
      .map((nav, i) => `<div class="tab${i === this.ti ? ' active' : ''}" data-i="${i}" title="${esc(nav.arc ? nav.arc.file : nav.rem ? nav.rem.name + ':' + nav.rem.path : nav.dir)}">${esc(this.tabTitle(nav))}</div>`)
      .join('');
    const real = list.map((n) => (n.arc ? P.dirname(n.arc.file) : n.rem ? api.home : n.dir)); // NAS tabs are not restored
    store.set(`tabs${this.idx}`, { ti: this.ti, list: real });
    if (!fromPeer) for (const q of peers) q.renderTabs(true); // the other panel follows (it shows or hides its tab row too)
  }

  /** new tab = a copy of the current one, placed right after it, and made active */
  newTab(nav) {
    const cur = this.tabState();
    this.tabs[this.ti] = cur;
    this.tabs.splice(this.ti + 1, 0, { ...cur, hist: [...cur.hist] });
    this.ti++;
    this.renderTabs();
    if (nav) return this.go(nav);
  }

  async applyTab(n) {
    const t = this.tabs[n];
    this.ti = n;
    this.sortKey = t.sortKey;
    this.sortRev = t.sortRev;
    this.hist = t.hist;
    this.hi = t.hi;
    const ok = await this.go(t.nav, { push: t.hist.length === 0, focusName: t.focus });
    if (!ok) await this.load(api.home);
    this.renderTabs();
  }

  async switchTab(n) {
    const len = this.tabs.length;
    n = ((n % len) + len) % len;
    if (n === this.ti) return;
    this.tabs[this.ti] = this.tabState();
    await this.applyTab(n);
  }

  async closeTab(i = this.ti) {
    if (this.tabs.length < 2) return;
    if (i === this.ti) {
      this.tabs.splice(i, 1);
      await this.applyTab(Math.min(i, this.tabs.length - 1));
    } else {
      this.tabs[this.ti] = this.tabState();
      this.tabs.splice(i, 1);
      if (i < this.ti) this.ti--;
      this.renderTabs();
    }
  }

  async load(dir, opts = {}) {
    const res = await api.list(dir);
    if (res.error) { await msg('Error', res.error); return false; }
    return this._commit(res, res.dir, null, { dir: res.dir }, opts);
  }

  /** browse a zip archive like a folder (read-only). inner = path inside the archive, '/'-separated */
  async loadArc(file, inner, opts = {}) {
    let res = await api.zipList({ archive: file, inner });
    // an archive with a password: ask for it (again when it was wrong) and read the list once more
    for (let tries = 0; res.error && res.needPassword && tries < 5; tries++) {
      const c = await dialog({
        title: 'Password',
        text: res.wrong ? `Wrong password for "${P.basename(file)}". Try again:` : `"${P.basename(file)}" is protected by a password:`,
        input: '',
        inputType: 'password',
        buttons: OKCANCEL,
      });
      if (c.value !== 'ok' || !c.input) { await api.arcSetPassword({ archive: file, password: '' }); return false; }
      await api.arcSetPassword({ archive: file, password: c.input });
      res = await api.zipList({ archive: file, inner });
    }
    if (res.error) { await msg('Error', res.error); return false; }
    // an archive that was downloaded from a NAS / SSH server keeps a pointer to its origin (read-only, shown with the remote path)
    const remote = opts.remote || (this.arc && this.arc.file === file ? this.arc.remote : undefined);
    const arc = remote ? { file, inner, remote } : { file, inner };
    const shown = remote && remote.outer ? P.join(remote.path, ...inner.split('/').filter(Boolean)) : remote ? `${remote.name}:${remote.path}${inner ? '/' + inner : ''}` : inner ? P.join(file, ...inner.split('/')) : file;
    return this._commit(res, shown, arc, { arc }, opts);
  }

  /** browse a Synology NAS (File Station) or an SSH server (SFTP). conn = {id, name, type: 'nas'|'sftp'}; rpath '/' or '/dir/sub' */
  async loadRem(conn, rpath = '/', opts = {}) {
    const busy = remBusyOn(conn);
    let res;
    try { res = await api.nasList({ id: conn.id, path: rpath }); } finally { busy(); }
    if (res.error) {
      if (['dropbox', 'gdrive', 'onedrive'].includes(conn.type) && /sign in again|no longer valid/i.test(res.error)) {
        // the saved cloud login was revoked or has too few rights: forget it and offer the one-button sign-in again
        liveConns.delete(conn.id);
        api.nasDisconnect({ id: conn.id });
        const all = nasLoad();
        const rec = all.find((c) => c.id === conn.id);
        if (rec) { rec.pw = ''; nasSave(all); }
        await openConnections(conn.id, conn.type);
        return false;
      }
      await msg(remTitle(conn.type), res.error);
      return false;
    }
    const rem = { id: conn.id, name: conn.name, type: conn.type || 'nas', path: rpath };
    return this._commit(res, `${conn.name}:${rpath}`, null, { rem }, opts, rem);
  }

  /**
   * Space: select / unselect the item under the cursor and STAY on it (Insert selects and moves down).
   * A folder also gets the total size of all its files, subfolders included, shown in the Size column.
   */
  async spaceSelect() {
    const it = this.cur();
    if (!it || it.up) return;
    const wasSel = this.sel.has(it.name);
    this.toggleSel(this.cursor, false);
    if (!it.isDir || wasSel || this.arc || this.rem || this.thumbs) return;
    const dir = this.dir;
    const full = P.join(dir, it.name);
    if (this.dirSizes.has(full)) return;
    const cell = () => { const i = this.view.findIndex((v) => v.name === it.name); const r = this.dir === dir && i >= 0 ? this.rowEl(i) : null; return r && r.children[2]; };
    const c0 = cell();
    if (c0) c0.textContent = '...';
    const r = await api.ftSpace({ paths: [full], id: Date.now() + Math.floor(Math.random() * 1000) });
    if (r.error) { const c = cell(); if (c) c.innerHTML = '&lt;DIR&gt;'; return; }
    this.dirSizes.set(full, r.bytes);
    const c1 = cell();
    if (c1) c1.textContent = fmtNum(r.bytes);
    this.updateStatus();
  }

  refresh() {
    if (this.list) return this.refreshList();
    this.dirSizes.clear();
    const c = this.cur();
    return this.go(this.snap(), { push: false, focusName: c && c.name, keepSel: true });
  }

  /**
   * "Feed to listbox" of Find Files: the found files and folders as a flat list (names are full paths) in this panel, like Total Commander's search result panel.
   * Everything that works on the files under the cursor works here too (F3, F4, F5, F8, Enter ...); Backspace goes back to where the list began.
   */
  loadList(entries, label = 'Search result') {
    if (!this.list) this.listFrom = this.snap();
    // duplicates (every entry has the number of its group): the files of a group stay together, the groups go by name and size,
    // like the list of duplicates of Total Commander
    const groups = entries.length > 0 && entries.every((e) => e.group);
    if (groups) {
      const first = new Map();
      for (const e of entries) if (!first.has(e.group)) first.set(e.group, e);
      const order = [...first.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || (a.size || 0) - (b.size || 0) || a.group - b.group);
      const rank = new Map(order.map((e, i) => [e.group, i]));
      entries = entries.slice().sort((a, b) => rank.get(a.group) - rank.get(b.group)); // (a stable sort: inside a group the order of the search stays)
    }
    this.list = { label, groups };
    this.arc = null;
    this.rem = null;
    this.dir = '';
    this.dirSizes.clear();
    // a file inside a zip archive keeps where it is: arc = { file, inner }, entry = its name there (the name shown is the path through the archive)
    this.items = entries.map((e) => ({ srv: e.srv || null, name: e.srv ? e.label : P.join(e.dir, e.name), isDir: !!e.isDir, size: e.isDir ? -1 : e.size || 0, mtime: e.mtime || 0, ro: false, hidden: String(e.name).startsWith('.'), link: false, arc: e.arc || null, entry: e.arc ? e.name : null, group: groups ? e.group : 0 }));
    this.sel = new Set();
    this.hist = this.hist.slice(0, this.hi + 1);
    this.rebuild(undefined);
    this.updateHeader();
    this.renderTabs();
    this.focus();
    return true;
  }

  /** a reread of the list: what does not exist any more is dropped */
  async refreshList() {
    const keep = [];
    for (const it of this.items) {
      const group = it.group;
      if (it.srv) { keep.push({ label: it.name, dir: '', name: it.srv.path.slice(it.srv.path.lastIndexOf('/') + 1), isDir: it.isDir, size: it.size, mtime: it.mtime, srv: it.srv, group }); continue; }
      if (it.arc) { if ((await api.stat(it.arc.file)).exists) keep.push({ dir: P.dirname(it.name), name: it.entry, isDir: false, size: it.size, mtime: it.mtime, arc: it.arc, group }); continue; }
      const st = await api.stat(it.name);
      if (st.exists) keep.push({ dir: P.dirname(it.name), name: P.basename(it.name), isDir: st.isDir, size: st.size, mtime: st.mtime, group });
    }
    const c = this.cur();
    this.items = [];
    this.loadList(keep, this.list.label);
    if (c) { const i = this.view.findIndex((v) => v.name === c.name); if (i >= 0) this.setCursor(i); }
  }

  setSort(key, toggle) {
    if (toggle && this.sortKey === key) this.sortRev = !this.sortRev;
    else { this.sortKey = key; this.sortRev = false; }
    store.set(`sortKey${this.idx}`, this.sortKey);
    store.set(`sortRev${this.idx}`, this.sortRev);
    const c = this.cur();
    this.rebuild(c && c.name);
  }

  rebuild(focusName) {
    const k = this.sortKey;
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    const ext = (n) => splitExt(n)[1].toLowerCase();
    const cmp = {
      name: byName,
      ext: (a, b) => ext(a.name).localeCompare(ext(b.name)) || byName(a, b),
      time: (a, b) => a.mtime - b.mtime || byName(a, b),
      size: (a, b) => (a.isDir && b.isDir ? byName(a, b) : a.size - b.size || byName(a, b)),
      attr: byName,
    }[k] || byName;
    const rev = this.sortRev ? -1 : 1;
    const shown = store.get('showHidden', true) === false ? this.items.filter((i) => !i.hidden) : this.items; // Configuration > Display
    const dcmp = store.get('dirSort', 'like') === 'name' ? byName : cmp;
    const dirs = shown.filter((i) => i.isDir).sort((a, b) => rev * dcmp(a, b));
    const files = shown.filter((i) => !i.isDir).sort((a, b) => rev * cmp(a, b));
    // (the root of a server has no "..": it is left through the drive list; before, ".." there dropped into some local folder)
    const hasParent = this.arc || this.list ? true : this.rem ? (this.rem.path !== '/' || torrentFrom.has(this.rem.id)) : P.dirname(this.dir) !== this.dir;
    const rest = this.list && this.list.groups ? shown : dirs.concat(files); // groups of duplicates keep their own order
    this.view = (hasParent ? [{ name: '..', isDir: true, up: true, size: -1, mtime: 0 }] : []).concat(rest);
    let idx = focusName ? this.view.findIndex((i) => i.name === focusName) : -1;
    if (idx < 0) idx = Math.min(this.cursor, this.view.length - 1);
    if (focusName === undefined) idx = 0;
    this.cursor = Math.max(0, idx);
    this.render();
  }

  attrOf(it) {
    if (it.up) return '----';
    if (it.mode !== undefined) return it.mode.toString(8).padStart(3, '0'); // macOS, Linux: the rights, as chmod takes them
    return (it.ro ? 'r' : '-') + (it.isDir ? '-' : 'a') + (it.hidden ? 'h' : '-') + '-';
  }

  /** thumbnail view (Ctrl+Shift+F4): a grid of big pictures instead of the detail list */
  setThumbs(on) {
    this.thumbs = !!on;
    store.set(`thumbs${this.idx}`, this.thumbs);
    this.render();
  }
  thumbSize() { return clampThumb(store.get(`thumbSize${this.idx}`, THUMB_DEFAULT)); }
  /** the side of a thumbnail: the grid follows at once; bigger pictures are fetched when the shown ones would get blurred */
  setThumbSize(px) {
    const size = clampThumb(px);
    store.set(`thumbSize${this.idx}`, size);
    this.applyThumbSize();
    if (this.thumbs && thumbRequest(size, window.devicePixelRatio) > (this.thumbLoaded || 0)) {
      clearTimeout(this.thumbTimer);
      this.thumbTimer = setTimeout(() => { if (this.thumbs) this.render(); }, 200);
    } else this.scrollToCursor();
  }
  applyThumbSize() {
    const size = this.thumbSize();
    this.$list.style.setProperty('--thumb', size + 'px');
    this.$zoom.value = String(size);
  }
  /** number of cells in one grid row */
  thumbCols() {
    const cells = this.$list.children;
    if (!cells.length) return 1;
    const top = cells[0].offsetTop;
    let n = 0;
    while (n < cells.length && cells[n].offsetTop === top) n++;
    return Math.max(1, n);
  }

  renderThumbs() {
    const cells = [];
    this.view.forEach((it, i) => {
      const [base, ext] = it.isDir ? [it.name, ''] : splitExt(it.name);
      const [ik, src] = it.up ? ['', UP_ICON] : it.isDir ? ['', FOLDER_ICON] : iconOf(this, it, ext, true);
      const cls = `row thumb${this.sel.has(it.name) ? ' sel' : ''}${i === this.cursor ? ' cur' : ''}`;
      cells.push(
        `<div class="${cls}" data-i="${i}" title="${esc(it.name)}"><div class="th-box${it.isDir || it.up ? ' icon' : ''}"><img class="th"${ik ? ` data-ik="${esc(ik)}"` : ''} src="${src}"></div>` +
        `<div class="th-name"><span class="n">${esc(it.up ? '[..]' : it.isDir ? '[' + base + ']' : base)}</span><span class="e">${esc(ext)}</span></div></div>`
      );
    });
    this.$list.innerHTML = cells.join('');
    this.thumbLoaded = thumbRequest(this.thumbSize(), window.devicePixelRatio);
    if (this._io) this._io.disconnect();
    if (this.arc) return; // (pictures inside an archive are not previewed; folders of Dropbox, Google Drive, a NAS and SSH servers are)
    this._io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { this._io.unobserve(en.target); thumbLoad(this, en.target); }
    }, { root: this.$list, rootMargin: '240px' });
    for (const c of this.$list.children) {
      const it = this.view[+c.dataset.i];
      if (it && !it.isDir && !it.up) this._io.observe(c);
    }
  }

  render() {
    this.$dupbar.hidden = !(this.list && this.list.groups);
    this.$list.classList.toggle('thumbs', !!this.thumbs);
    this.$head.classList.toggle('thumbs', !!this.thumbs);
    this.el.classList.toggle('thumbview', !!this.thumbs); // shows the size slider
    if (this.thumbs) {
      this.applyThumbSize();
      this.renderThumbs();
      this.$head.querySelectorAll('[data-k]').forEach((h) => {
        const on = h.dataset.k === this.sortKey;
        h.classList.toggle('sorted', on);
        const label = { name: 'Name', ext: 'Ext', size: 'Size', time: 'Date', attr: 'Attr' }[h.dataset.k];
        h.firstChild.nodeValue = (on ? (this.sortRev ? '↓' : '↑') : '') + label; // (the resize handle after the text stays)
      });
      this.updateStatus();
      this.scrollToCursor();
      if (qvIdx !== null && this.idx !== qvIdx) qvSchedule();
      return;
    }
    const rows = [];
    this.view.forEach((it, i) => {
      const [base, ext] = it.isDir ? [it.name, ''] : splitExt(it.name);
      let src = FILE_ICON, ik = '';
      if (it.up) src = UP_ICON;
      else if (it.isDir) src = FOLDER_ICON;
      else {
        [ik, src] = iconOf(this, it, ext);
      }
      if (this.list && this.list.groups && !it.up) {
        const cut = Math.max(it.name.lastIndexOf('/'), it.name.lastIndexOf(P.sep)) + 1;
        const next = this.view[i + 1];
        rows.push(
          `<div class="row grouped${!next || next.group !== it.group ? ' gend' : ''}${this.sel.has(it.name) ? ' sel' : ''}${i === this.cursor ? ' cur' : ''}" data-i="${i}" title="${esc(it.name)}">` +
          `<div class="c-name"><img class="ic" data-ik="${esc(ik)}" src="${src}"><span>${esc(it.name.slice(cut))}&nbsp; - &nbsp;${esc(it.name.slice(0, cut))}</span></div></div>`
        );
        return;
      }
      rows.push(
        `<div class="row${this.sel.has(it.name) ? ' sel' : ''}${i === this.cursor ? ' cur' : ''}" data-i="${i}"${it.up || this.arc || this.rem || this.list ? '' : ' draggable="true"'}>` +
        `<div class="c-name"><img class="ic" data-ik="${esc(ik)}" src="${src}"><span>${esc(it.isDir && store.get('dirBrackets', true) ? '[' + (it.up ? '..' : base) + ']' : base)}</span></div>` +
        `<div>${esc(ext)}</div>` +
        `<div class="r">${it.isDir ? (this.dirSizes.has(P.join(this.dir, it.name)) ? fmtNum(this.dirSizes.get(P.join(this.dir, it.name))) : '&lt;DIR&gt;') : fmtNum(it.size)}</div>` +
        `<div>${it.up ? '' : fmtDate(it.mtime)}</div>` +
        `<div>${this.attrOf(it)}</div></div>`
      );
    });
    this.$list.innerHTML = rows.join('');
    this.$head.querySelectorAll('[data-k]').forEach((h) => {
      const on = h.dataset.k === this.sortKey;
      h.classList.toggle('sorted', on);
      const label = { name: 'Name', ext: 'Ext', size: 'Size', time: 'Date', attr: 'Attr' }[h.dataset.k];
      h.firstChild.nodeValue = (on ? (this.sortRev ? '↓' : '↑') : '') + label; // (the resize handle after the text stays)
    });
    this.updateStatus();
    this.scrollToCursor();
    if (qvIdx !== null && this.idx !== qvIdx) qvSchedule();
  }

  rowEl(i) { return this.$list.children[i]; }

  scrollToCursor() {
    const r = this.rowEl(this.cursor);
    if (r) r.scrollIntoView({ block: 'nearest' });
  }

  setCursor(i) {
    i = Math.max(0, Math.min(this.view.length - 1, i));
    const old = this.rowEl(this.cursor);
    if (old) old.classList.remove('cur');
    this.cursor = i;
    const r = this.rowEl(i);
    if (r) r.classList.add('cur');
    this.scrollToCursor();
    if (this.list && this.list.groups) this.updateStatus();
    if (qvIdx !== null && this.idx !== qvIdx) qvSchedule();
  }

  move(d) { this.setCursor(this.cursor + d); }
  page() {
    if (this.thumbs) {
      const c = this.$list.children[0];
      return Math.max(1, Math.floor(this.$list.clientHeight / (c ? c.offsetHeight : 120)) - 1) * this.thumbCols();
    }
    return Math.max(1, Math.floor(this.$list.clientHeight / ROW_H) - 1);
  }

  toggleSel(i, advance = true) {
    const it = this.view[i];
    if (!it || it.up) { if (advance) this.move(1); return; }
    if (this.sel.has(it.name)) this.sel.delete(it.name); else this.sel.add(it.name);
    this.rowEl(i).classList.toggle('sel', this.sel.has(it.name));
    this.updateStatus();
    if (advance) this.move(1);
  }

  selectWhere(pred, on) {
    for (const it of this.items) {
      if (!pred(it)) continue;
      if (on) this.sel.add(it.name); else this.sel.delete(it.name);
    }
    this.view.forEach((it, i) => this.rowEl(i) && this.rowEl(i).classList.toggle('sel', this.sel.has(it.name)));
    this.updateStatus();
  }

  /**
   * Marks the duplicates of every group, all files but one: 'newer' leaves the oldest file of the group unmarked, 'older' leaves the
   * newest one. One file of every group always stays unmarked, so F8 after it never removes all copies. (Files with the same date:
   * the first of them is the one that stays.) The marks made before are replaced.
   */
  markDuplicates(which) {
    if (!this.list || !this.list.groups) return;
    const files = this.view.filter((it) => !it.up);
    const keep = new Map();
    for (const it of files) {
      const k = keep.get(it.group);
      if (!k || (which === 'older' ? it.mtime > k.mtime : it.mtime < k.mtime)) keep.set(it.group, it);
    }
    this.sel = new Set(files.filter((it) => keep.get(it.group) !== it).map((it) => it.name));
    for (const it of keep.values()) this.sel.delete(it.name);
    this.view.forEach((it, i) => this.rowEl(i) && this.rowEl(i).classList.toggle('sel', this.sel.has(it.name)));
    this.updateStatus();
  }

  updateStatus() {
    if (this.qv) return; // the status bar belongs to the preview
    if (this.consoleOn) return; // ... or to the SSH console
    const files = this.items.filter((i) => !i.isDir);
    const dirs = this.items.filter((i) => i.isDir);
    const sf = files.filter((i) => this.sel.has(i.name));
    const sd = dirs.filter((i) => this.sel.has(i.name));
    const sum = (a) => a.reduce((s, i) => s + i.size, 0);
    const dsum = (a) => a.reduce((s, i) => s + (this.dirSizes.get(P.join(this.dir, i.name)) || 0), 0); // folders whose size was calculated with Space
    let t = `${fmtK(sum(sf) + dsum(sd))} k / ${fmtK(sum(files) + dsum(dirs))} k in ${sf.length} / ${files.length} file(s)`;
    if (dirs.length) t += `, ${sd.length} / ${dirs.length} dir(s)`;
    const c = this.list && this.list.groups && !this.sel.size ? this.cur() : null;
    if (c && !c.up) t = `${fmtNum(c.size)}   ${fmtDate(c.mtime)}   ${c.name}`;
    this.$status.textContent = t;
  }

  async updateHeader() {
    if (this.qv) return;
    if (typeof favRender === 'function') favRender(this); // the drive / favorites bar marks what is open
    if (this.list) {
      this.$drive.textContent = 'Search result \u25be';
      this.$path.textContent = `${this.list.label}: ${this.items.length} item(s)`;
      this.$path.title = 'The files are listed with their full paths. Backspace goes back to the folder that was open.';
      this.$space.textContent = '';
      this.$mode.hidden = true;
      return;
    }
    if (this.rem) {
      const t = this.rem.type;
      this.$drive.textContent = `${REM_ICON[t] || '☁'} ${remTitle(t)} ▾`;
      this.$path.textContent = this.dir + (this.dir.endsWith('/') ? '' : '/') + '*';
      this.$path.title = this.dir;
      this.$space.textContent = t === 'sftp' ? '' : t === 'nas' ? 'Synology NAS (File Station)' + (nasRoutes.has(this.rem.id) ? ' \u00b7 ' + NAS_ROUTE_TEXT[nasRoutes.get(this.rem.id)] : '') : remTitle(t);
      this.$mode.hidden = t !== 'sftp'; // the console is available for SSH connections: a picklist Console / File manager
      this.$mode.value = this.consoleOn ? 'console' : 'files';
      return;
    }
    this.$mode.hidden = true;
    // drive combo
    const d = driveFor(this.dir);
    const win = api.platform === 'win32';
    if (d && win) this.$drive.innerHTML = `${driveIcon(d)}<span class="dl">${esc(d.label)}</span><span class="chev">\u2304</span>`;
    else this.$drive.textContent = (d ? d.label : '?') + ' ▾';
    if (d) this.lastDirOnDrive.set(d.path, this.realDir());
    const sep = P.sep;
    const shownDir = shownDrive(this.dir);
    this.$path.textContent = (shownDir.endsWith(sep) ? shownDir : shownDir + sep) + '*.*';
    this.$path.title = this.dir;
    const sp = await api.space(this.realDir());
    const vol = win && d ? `[${d.net || d.vol || '_none_'}]\u2002` : '';
    this.$space.textContent = sp ? vol + tr(`${fmtK(sp.free)} k of ${fmtK(sp.total)} k free`) : ''; // (.space is not translated by itself)
  }

  async enter() {
    const it = this.cur();
    if (!it) return;
    if (it.up) return this.goUp();
    if (this.list && it.srv) return openServerFound(this, it);
    if (this.rem) {
      const full = remJoin(this.rem.path, it.name);
      if (it.isDir) return this.loadRem(this.rem, full);
      if (isArc(it.name)) return openRemoteArchive(this, it); // a zip on the NAS / SSH server opens like a folder
      if (isAudioFile(it.name)) return playerStart(this, it);
      let got = null;
      const fetched = () => (got = got || remTemp(this.rem.id, full, it.size));
      if (isTorrent(it.name)) { const t = await fetched(); return t.cancelled ? undefined : t.error ? msg(remTitle(this.rem.type), t.error) : openTorrent(this, { file: t.file }); }
      if (await pluginOpen(it.name, fetched)) return;
      if (got && (await got).cancelled) return;
      if (isDocFile(it.name) || opensInViewer(it.name)) return openViewer(); // our own viewer
      const t = await fetched();
      if (t.cancelled) return;
      if (t.error) return msg(remTitle(this.rem.type), t.error);
      const err = await api.open(t.file);
      if (err) msg('Error', err);
      return;
    }
    if (this.arc) {
      const { file, inner } = this.arc;
      if (it.isDir) return this.loadArc(file, inner ? inner + '/' + it.name : it.name);
      if (isAudioFile(it.name)) return playerStart(this, it);
      if (isArc(it.name)) return openInnerArchive(this, it);
      if (isTorrent(it.name)) { const t = await api.zipTemp({ archive: file, inner, name: it.name }); return t.error ? msg('Archive', t.error) : openTorrent(this, { file: t.file }); }
      if (await pluginOpen(it.name, () => api.zipTemp({ archive: file, inner, name: it.name }))) return;
      if (isZip(file) && (await cpcOpen(P.basename(file), file, true, (inner ? inner + '/' : '') + it.name))) return; // a file of a game of the Amstrad
      if (isDocFile(it.name) || opensInViewer(it.name)) return openViewer();
      const err = await api.zipOpen({ archive: file, inner, name: it.name });
      if (err) msg('Error', err);
      return;
    }
    if (this.list && it.arc) {
      if (isArc(it.entry) && !isAudioFile(it.entry)) return openInnerArchive(this, it);
      // a file inside a zip archive: a temporary copy is opened (the archive itself is not changed)
      const t = await api.zipTemp({ archive: it.arc.file, inner: it.arc.inner, name: it.entry });
      if (t.error) return msg('Archive', t.error);
      if (await pluginOpen(it.entry, () => t)) return;
      if (isDocFile(it.entry) || opensInViewer(it.entry)) return openViewer();
      const err = await api.open(t.file);
      if (err) msg('Error', err);
      return;
    }
    const full = P.join(this.dir, it.name);
    if (it.isDir) return this.load(full);
    if (isZip(it.name) && (await arcadeOpen(it.name, full))) return; // the game of an arcade machine: MAME or the archive?
    if (isArc(it.name) && (await msxOpen(it.name, full))) return; // a game of the MSX: the emulator or the archive?
    if (isZip(it.name) && (await cpcOpen(it.name, full))) return; // a game of the Amstrad CPC, likewise
    if (isArc(it.name)) return this.loadArc(P.join(this.dir, firstPart(it.name) || it.name), '');
    if (isAudioFile(it.name)) return playerStart(this, it); // music: our player (F3 = viewer, Alt+Enter-like: "Open With Default Application" in Files menu)
    if (isTorrent(it.name)) return openTorrent(this, { file: full }, { dir: this.dir, name: it.name }); // (Files > Open With Default Application for another torrent program)
    if (await pluginOpen(it.name, () => ({ file: full }), full)) return; // .nes .d64 .adf ...: the emulators that are plugins
    // pictures, video, PDF, text and office documents: the built-in viewer (Files > Open With Default Application for the system one)
    if (isDocFile(it.name) || opensInViewer(it.name)) return openViewer();
    const err = await api.open(full);
    if (err) msg('Error', err);
  }

  goUp() {
    if (this.list) return this.go(this.listFrom || { dir: api.home }, { push: false }); // out of the list of search results: back to where it began
    if (this.rem) {
      const { path } = this.rem;
      const from = path === '/' && torrentFrom.get(this.rem.id);
      if (from) return this.load(from.dir, { focusName: from.name });
      if (path === '/') return; // the top of the server: Backspace does not leave it (drive list or Net > Disconnect do)
      const i = path.lastIndexOf('/');
      return this.loadRem(this.rem, i <= 0 ? '/' : path.slice(0, i), { focusName: path.slice(i + 1) });
    }
    if (this.arc) {
      const { file, inner, remote } = this.arc;
      if (inner) {
        const i = inner.lastIndexOf('/');
        return this.loadArc(file, i < 0 ? '' : inner.slice(0, i), { focusName: inner.slice(i + 1) });
      }
      if (remote && remote.outer) return this.loadArc(remote.outer.file, remote.outer.inner, { remote: remote.outer.remote, focusName: P.basename(remote.path) });
      if (remote) {
        // out of an archive that came from the NAS / SSH server: back into its folder there
        const i = remote.path.lastIndexOf('/');
        return this.loadRem({ id: remote.id, name: remote.name, type: remote.type }, i <= 0 ? '/' : remote.path.slice(0, i), { focusName: remote.path.slice(i + 1) });
      }
      return this.load(P.dirname(file), { focusName: P.basename(file) });
    }
    const par = P.dirname(this.dir);
    if (par === this.dir) return;
    return this.load(par, { focusName: P.basename(this.dir) });
  }

  back(d) {
    const n = this.hi + d;
    if (n < 0 || n >= this.hist.length) return;
    this.hi = n;
    // back / forward: the cursor returns to the file it stood on in that folder
    if (!this.posMap) this.posMap = new Map();
    if (this.view && this.view.length) { const c = this.cur(); this.posMap.set(Panel.navKey(this.snap()), { top: this.$list.scrollTop, name: c && !c.up ? c.name : undefined }); }
    const saved = this.posMap.get(Panel.navKey(this.hist[n]));
    return this.go(this.hist[n], { push: false, focusName: saved && saved.name ? saved.name : P.basename(this.dir) });
  }
}

// kinds of remote panels (panel.rem.type) and of saved connection records (record.type)
const REM_TITLE = { nas: 'NAS', sftp: 'SSH', ftp: 'FTP', webdav: 'WebDAV', s3: 'Amazon S3', dropbox: 'Dropbox', gdrive: 'Google Drive', onedrive: 'OneDrive', phone: 'Phone', lnd: 'Local Network Drive', torrent: 'Torrent' };
const remTitle = (t) => REM_TITLE[t] || 'NAS';
const REM_ICON = { nas: '☁', sftp: '⌨', ftp: '⇅', webdav: '◎', s3: '▤', dropbox: '❖', gdrive: '▲', onedrive: '◆', phone: '▯', lnd: '⇄', torrent: '⇣' };
const RECORD_REM = { nas: 'nas', ssh: 'sftp', ftp: 'ftp', webdav: 'webdav', s3: 's3', dropbox: 'dropbox', gdrive: 'gdrive', onedrive: 'onedrive', lnd: 'lnd' }; // saved record kind -> panel type
const REC_ICON = { nas: '☁', ssh: '⌨', ftp: '⇅', webdav: '◎', s3: '▤', dropbox: '❖', gdrive: '▲', onedrive: '◆', lnd: '⇄' };

/** how a Synology connection goes (shown above its panel) */
const nasRoutes = new Map();
const NAS_ROUTE_TEXT = { lan: 'local network', direct: 'direct over the internet', relay: 'QuickConnect relay (slow)' };

/** NAS paths always use '/' */
const remJoin = (base, name) => (base === '/' ? '' : base.replace(/\/+$/, '')) + '/' + name;

function driveFor(dir) {
  const fold = (s) => (api.platform === 'win32' ? s.toLowerCase() : s);
  const d = fold(dir);
  let best = null;
  for (const x of drives) {
    const r = fold(x.path);
    if (d.startsWith(r) && (!best || r.length > fold(best.path).length)) best = x;
  }
  return best;
}

// ------------------------------------------------------------------ drive picker
/** Switch panel to a drive. If the other panel is already on that drive, open the same folder. */
function switchDrive(p, d) {
  if (d.lock === 'locked') return unlockDrive(p, d);
  const o = panels[1 - p.idx];
  const target = driveFor(o.realDir()) === d ? o.realDir() : p.lastDirOnDrive.get(d.path) || d.path;
  p.focus();
  return p.load(target);
}

/** a disk that is locked by BitLocker: Windows asks for the password, then the panel shows the disk (when the user did not go elsewhere meanwhile) */
async function unlockDrive(p, d) {
  p.focus();
  const at = JSON.stringify(p.snap());
  const r = await api.driveUnlock(d.path);
  if (r.error) return msg('BitLocker', r.error);
  if (!r.ok) return;
  drives = await api.drives();
  if (typeof favRenderAll === 'function') favRenderAll();
  if (JSON.stringify(p.snap()) === at && modalCount === 0) return p.load(d.path);
}

/** phones and cameras on a USB cable (MTP), found when the drive list opens: [{ id, name }] */
let phones = [];
async function openPhone(p, ph) {
  p.focus();
  const id = 'phone:' + ph.id;
  const busy = remBusyOn({ id, name: ph.name, type: 'phone' });
  let r;
  try { r = await api.phoneConnect({ id, device: ph.id }); } finally { busy(); }
  if (r.error) return msg(ph.name, r.error);
  return p.loadRem({ id, name: ph.name, type: 'phone' }, r.home || '/');
}

/** the icons of Computer, My Documents and Network Neighborhood in the drive list */
function menuIcon(kind) {
  const screen = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".8" fill="#35a7e8" stroke="#3b4650"/>`;
  const body =
    kind === 'computer' ? screen(1.5, 2.5, 13, 9) + '<path d="M6 13.5h4M8 11.5v2" stroke="#3b4650" fill="none"/>'
    : kind === 'phone' ? '<rect x="4.500" y="1" width="7" height="14" rx="1.400" fill="#3b4650"/><rect x="5.500" y="2.500" width="5" height="9.500" fill="#35a7e8"/><circle cx="8" cy="13.400" r=".7" fill="#d9dde3"/>'
    : kind === 'network' ? screen(1.5, 1.5, 9, 6.5) + screen(5.5, 6.5, 9, 6.5) + '<path d="M8 14.5h4M10 13v1.500" stroke="#3b4650" fill="none"/>'
    : '<rect x="3.500" y="2.500" width="10" height="12" rx="1" fill="#e9eef5" stroke="#5c6b7c"/><rect x="6" y="1" width="5" height="3" rx=".8" fill="#9aa8b8" stroke="#5c6b7c"/><path d="M5.500 7h6M5.500 9.500h6M5.500 12h4" stroke="#3d8bd9"/>';
  return `<svg class="di" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${body}</svg>`;
}

/** small disk icon for the drive list (a hard disk, or a disk with a network cable for mapped shares) */
function driveIcon(d) {
  const net = d && d.net;
  const body = '<rect x="1.5" y="5" width="13" height="6.5" rx="1.2" fill="#d9dde3" stroke="#6b7480"/><rect x="3" y="8.6" width="6" height="1.4" rx=".6" fill="#7a8591"/><circle cx="12" cy="9.3" r=".9" fill="' + (net ? '#2e9e44' : '#3d8bd9') + '"/>';
  const cable = net ? '<path d="M8 11.5v2.3M4.5 13.8h7" stroke="#2e9e44" stroke-width="1.3" fill="none"/>' : '';
  // the system disk carries the Windows squares, as in Total Commander
  const flag = d && !net && d.label === 'c' ? '<path d="M2 .8h3.2V4H2zM5.9.8h3.2V4H5.9zM2 4.7h3.2v.9H2zM5.9 4.7h3.2v.9H5.9z" fill="#1b8fe6"/>' : '';
  // BitLocker: a closed yellow padlock = locked, an open grey one = unlocked
  const shut = d && d.lock === 'locked';
  const lock = d && d.lock ? `<path d="${shut ? 'M9.600 4.600V3.100a2 2 0 0 1 4 0v1.500' : 'M9.600 4.600V2.600a2 2 0 0 1 3.900-.6'}" fill="none" stroke="${shut ? '#a87400' : '#6b7480'}" stroke-width="1.200"/><rect x="8.400" y="4.300" width="6.400" height="4.900" rx=".8" fill="${shut ? '#ffc42e' : '#c3cad3'}" stroke="${shut ? '#a87400' : '#6b7480'}" stroke-width=".8"/>` : '';
  return '<svg class="di" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' + body + flag + cable + lock + '</svg>';
}

function openDrivePicker(p) {
  if (modalCount > 0) return;
  p.focus();
  const win = api.platform === 'win32';
  const box = document.createElement('div');
  box.className = win ? 'drivemenu tc' : 'drivemenu';
  const r = p.$drive.getBoundingClientRect();
  box.style.left = r.left + 'px';
  box.style.top = r.bottom + 'px';
  // Windows: the short list of Total Commander (the disks, Computer, My Documents, Network Neighborhood); the folders of the system
  // are behind "Computer", the servers behind "Network Neighborhood". macOS and Linux: everything in one list.
  let view = win ? 'main' : 'all';
  let rows = []; // { el, drive } for disks, { el, conn } for saved NAS connections, { el, sub } opens another list
  let sel = 0;
  let isOpen = true;

  const mark = (i) => {
    sel = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach((x, j) => x.el.classList.toggle('on', j === sel));
    rows[sel] && rows[sel].el.scrollIntoView({ block: 'nearest' });
  };

  /** (re)build the list: disks first (network drives with their \\server\share), then saved NAS connections */
  function build(keepPath) {
    box.innerHTML = '';
    rows = [];
    const add = (cls, text, data) => {
      const el = document.createElement('div');
      el.className = 'it' + (cls ? ' ' + cls : '');
      el.textContent = text;
      const i = rows.length;
      el.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); choose(i); };
      el.onmouseenter = () => mark(i);
      box.appendChild(el);
      rows.push({ el, ...data });
    };
    const sign = (cls, mark, name, data, icon = '') => {
      add(cls, '', data);
      rows[rows.length - 1].el.innerHTML = `${icon}<span class="dl">${esc(mark)}</span><span class="dn">${esc(name)}</span>`;
    };
    const shows = (...views) => views.includes(view);
    if (shows('computer', 'network')) sign('', '..', view === 'computer' ? 'Computer' : 'Network Neighborhood', { sub: 'main', from: view }, '<span class="di"></span>');
    for (const d of shows('main', 'all') ? drives : []) {
      // like Total Commander: the letter, then the name of the volume (or the network share)
      let name = win ? d.vol || d.net || '' : d.path;
      if (win && d.vol && d.net) name = d.vol + '   ' + d.net;
      if (d.off) name += (name ? '   ' : '') + tr(d.lock === 'locked' ? '(locked by BitLocker)' : d.net ? '(not connected)' : '(not ready)');
      add(d.off ? 'off' : '', '', { drive: d });
      const el = rows[rows.length - 1].el;
      el.innerHTML = `${driveIcon(d)}<span class="dl">${esc(d.label)}</span><span class="dn">${esc(name)}</span>`;
    }
    for (const ph of shows('main', 'all') ? phones : []) sign('', '', ph.name, { phone: ph }, menuIcon('phone'));
    // the paired Local Network Drives are disks here, too: name and address of the other computer
    const shared = (typeof nasLoad === 'function' ? nasLoad() : []).filter((c) => c.type === 'lnd');
    for (const c of shows('main', 'all') ? shared : []) {
      const note = typeof autoNote === 'function' && c.auto ? autoNote(c.id) : '';
      sign('', '', `${c.name}   ${String(c.url || '').replace(/:\d+$/, '')}${note ? '   \u26a0 ' + note : ''}`, { lnd: c }, driveIcon({ net: true }));
    }
    const sep = () => { const s = document.createElement('div'); s.className = 'sep'; box.appendChild(s); };
    const docs = places.find((x) => /^documents$/i.test(x.label));
    if (view === 'main') sign('', '+', 'Computer (drive overview)', { sub: 'computer' }, menuIcon('computer'));
    if (docs && shows('main', 'all')) sign('', '*', 'My Documents (directory)', { place: docs }, win ? menuIcon('documents') : '');
    if (view === 'main') sign('', '\\', 'Network Neighborhood', { sub: 'network' }, menuIcon('network'));
    if (places.length && shows('computer', 'all')) {
      sep();
      for (const pl of places) add('place', '\u2605  ' + pl.label + '   ' + pl.path, { place: pl });
    }
    const favs = shows('computer', 'all') && typeof favLoad === 'function' ? favLoad() : [];
    if (favs.length) {
      sep();
      for (const f of favs) {
        add('place', '', { fav: f });
        rows[rows.length - 1].el.innerHTML = (favIconHtml(f.icon) || '<span class="dl">\u2605</span>') + `<span class="dn">${esc([f.label, f.name, f.path].filter(Boolean).join('   '))}</span>`;
      }
    }
    // connections that are open right now: back to them without logging in again
    const live = shows('network', 'all') && typeof liveConns !== 'undefined' ? [...liveConns.values()].filter((l) => view !== 'all' || !shared.some((c) => c.id === l.id)) : [];
    if (live.length) {
      sep();
      for (const l of live) add('', `${REM_ICON[l.type] || '\u2601'}  ${l.name}${l.who ? '   ' + l.who : ''}   (connected)`, { live: l }); // with the account / user it signed in as
    }
    const conns = (shows('network', 'all') && typeof nasLoad === 'function' ? nasLoad() : []).filter((c) => !(typeof liveConns !== 'undefined' && liveConns.has(c.id)) && !(view === 'all' && c.type === 'lnd'));
    if (conns.length) {
      sep();
      for (const c of conns) add('', `${c.auto && typeof autoNote === 'function' && autoNote(c.id) ? '\u26a0 ' + autoNote(c.id) + '  |  ' : ''}${REC_ICON[c.type] || REC_ICON.nas}  ${c.name || c.url}   ${c.account || c.user || (c.url ? nasDefaultName(c.url) : remTitle(RECORD_REM[c.type] || 'nas'))}`, { conn: c });
    }
    if (view === 'network' && !live.length && !conns.length) {
      sep();
      sign('', '+', 'Synology NAS...', { connect: true }, '<span class="di"></span>'); // nothing saved yet (the other kinds: menu Net)
    }
    const cur = driveFor(p.realDir());
    const here = (x) => (p.rem && p.rem.type === 'phone' ? x.phone && 'phone:' + x.phone.id === p.rem.id : p.rem && p.rem.type === 'lnd' ? x.lnd && x.lnd.id === p.rem.id : x.drive === cur);
    let i = rows.findIndex(keepPath ? (x) => rowId(x) === keepPath : here);
    mark(i < 0 ? 0 : i);
  }

  const rowId = (x) => (!x ? null : x.drive ? x.drive.path : x.phone ? x.phone.id : x.lnd ? x.lnd.id : null);
  const chosen = () => rowId(rows[sel]);
  const close = () => {
    isOpen = false;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onOutside, true);
    box.remove();
    modalCount--;
  };
  const open = (sub, from) => {
    view = sub;
    build();
    // back in the short list the cursor stands where it left; in another list it stands on its first entry (not on "..")
    mark(from ? Math.max(0, rows.findIndex((x) => x.sub === from)) : sub === 'main' ? 0 : Math.min(1, rows.length - 1));
  };
  const choose = (i) => {
    const x = rows[i];
    if (!x) return;
    if (x.sub) return open(x.sub, x.from);
    close();
    p.focus();
    if (x.drive) switchDrive(p, x.drive);
    else if (x.phone) openPhone(p, x.phone);
    else if (x.lnd) { const l = liveConns.get(x.lnd.id); if (l) openLive(p, l); else openConnections(x.lnd.id); }
    else if (x.place) p.load(x.place.path);
    else if (x.live) openLive(p, x.live);
    else if (x.fav) favOpen(p, x.fav);
    else if (x.connect) openConnections();
    else openConnections(x.conn.id);
  };
  const onOutside = (e) => { if (!box.contains(e.target)) close(); };
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const k = e.key;
    const sub = (name) => rows.findIndex((x) => x.sub === name);
    if (k === 'Escape') close();
    else if ((k === 'Backspace' || k === 'ArrowLeft') && (view === 'computer' || view === 'network')) choose(0);
    else if (k === '+' && sub('computer') >= 0) choose(sub('computer'));
    else if (k === '\\' && sub('network') >= 0) choose(sub('network'));
    else if (k === '*' && view === 'main' && rows.some((x) => x.place)) choose(rows.findIndex((x) => x.place));
    else if (k === 'ArrowRight' && rows[sel] && rows[sel].sub && rows[sel].sub !== 'main') choose(sel);
    else if (k === 'Enter') choose(sel);
    else if (k === 'ArrowDown') mark(sel + 1);
    else if (k === 'ArrowUp') mark(sel - 1);
    else if (k.length === 1 && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const at = (l) => rows.map((x, i) => i).filter((i) => rows[i].drive && rows[i].drive.label.toLowerCase().startsWith(l));
      // the typed letter; when it is not a Latin one, the letter of the key itself: with a Russian layout the key C types "с"
      let hits = at(k.toLowerCase());
      if (!hits.length && !/[a-z]/i.test(k)) hits = at(keyLetter(e));
      if (hits.length === 1) choose(hits[0]);
      else if (hits.length) mark(hits.find((i) => i > sel) ?? hits[0]);
    }
  };
  modalCount++;
  document.body.appendChild(box);
  build();
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onOutside, true);
  // drives can appear later (a network drive mapped while the program is running): re-read them now
  Promise.all([api.drives(), api.places()]).then(([list, pl]) => {
    if (!isOpen) return;
    const keep = chosen();
    drives = list;
    places = pl;
    build(keep);
  });
  // a phone answers in its own time: the disks do not wait for it
  api.phoneList().then((r) => {
    const found = r.devices || [];
    if (JSON.stringify(found) === JSON.stringify(phones)) return;
    phones = found;
    if (isOpen && (view === 'main' || view === 'all')) build(chosen());
  });
}

// ------------------------------------------------------------------ file operations
const arcPrefix = (p) => (p.arc.inner ? p.arc.inner + '/' : '');

/** a zip from a NAS / SSH server is a downloaded copy: it can be browsed and extracted from, not changed */
const remoteArcMsg = () => msg('Archive', 'This archive is read-only here (a 7z/tar archive, one inside another archive, or one downloaded from the NAS / SSH server).\nUse F5 to copy files out of it.');
const remoteArchives = new Map(); // "id|path|size|mtime" -> downloaded temp file (kept until the program exits)

/** Enter on a .zip in a NAS / SSH panel: download it (with progress) and show it as a folder */
const partsMsg = () => msg('Archive', 'This archive is cut into parts. Copy all its parts to a folder on this computer and open it there.');
async function openRemoteArchive(p, it) {
  if (firstPart(it.name)) return partsMsg();
  const rem = p.rem;
  const rpath = remJoin(rem.path, it.name);
  const key = `${rem.id}|${rpath}|${it.size}|${it.mtime}`;
  let file = remoteArchives.get(key);
  if ((!file || !(await api.stat(file)).exists) && rem.type !== 'phone' && it.size > 0) { // (a phone gives whole files only)
    // only the list of the files is fetched; what is opened or copied later is fetched then (remotearc.js)
    const r = await withProgress('Reading the archive', (id) => api.arcRemote({ id, conn: rem.id, path: rpath, name: it.name, size: it.size }));
    if (r.cancelled) return;
    if (r.error && r.holes) return msg('Archive', r.error);
    if (r.file) remoteArchives.set(key, (file = r.file));
  }
  if (!file || !(await api.stat(file)).exists) {
    const dir = await api.mkTemp();
    const res = await withProgress('Downloading archive', (jobId) =>
      api.nasDownload({ id: rem.id, jobId, base: rem.path, destDir: dir, overwrite: 'all', items: [{ name: it.name, isDir: false, size: it.size, mtime: it.mtime }] })
    );
    if (res.error) return msg('Archive', res.error);
    if (res.cancelled) return;
    if (res.errors && res.errors.length) return showErrors(res.errors);
    file = P.join(dir, it.name);
    remoteArchives.set(key, file);
  }
  return p.loadArc(file, '', { remote: { id: rem.id, name: rem.name, type: rem.type, path: rpath } });
}

api.onArcFetch(({ no, name }) => withProgress('Reading the archive', (id) => api.arcFetched({ id, no, name })));

/** an archive inside an archive: a temporary copy opens like a folder (read-only); up goes back into the outer one. A game in it can start in its emulator */
async function openInnerArchive(p, it) {
  const found = p.list && it.arc; // a line of the search results
  const outer = { ...(found ? it.arc : p.arc) }, { file, inner } = outer, name = found ? it.entry : it.name;
  if (firstPart(name)) return partsMsg();
  const where = found ? P.join(file, ...(inner || '').split('/').filter(Boolean), name) : P.join(p.dir, name);
  const t = await api.zipTemp({ archive: file, inner, name });
  if (t.error) return msg('Archive', t.error);
  if (isZip(name) && (await arcadeOpen(name, t.file))) return;
  if (await msxOpen(name, t.file)) return;
  if (isZip(name) && (await cpcOpen(name, t.file, true))) return;
  return p.loadArc(t.file, '', { remote: { outer, path: where } });
}

/** rewrite an archive (add / remove / rename / mkdir) with progress, then refresh both panels */
async function arcModify(title, archive, payload) {
  const res = await withProgress(title, (id) => api.zipModify({ id, archive, ...payload }));
  await Promise.all(panels.map((p) => p.refresh()));
  await showErrors(res.errors);
  return res;
}
const okRes = (r) => !r.errors.length && !r.cancelled;

async function addToArchive(kind) {
  const src = A(), dst = O();
  const dir = src.dir; // the panel can show another folder when the job has ended
  if (arcReadOnly(dst.arc)) return remoteArcMsg();
  const items = src.targets();
  if (!items.length) return;
  const label = kind === 'copy' ? 'Copy' : 'Move';
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} file(s)/dir(s)`;
  const r = await dialog({ title: label, text: `${label} ${what} to archive:\n${dst.dir}`, buttons: OKCANCEL });
  if (r.value !== 'ok') return;
  const listing = await api.zipList({ archive: dst.arc.file, inner: dst.arc.inner });
  const have = new Set((listing.items || []).map((i) => i.name));
  let chosen = items;
  const clash = items.filter((i) => have.has(i.name));
  if (clash.length) {
    const c = await dialog({
      title: 'Confirm overwrite',
      text: `Already exist in the archive:\n${clash.slice(0, 5).map((i) => i.name).join('\n')}${clash.length > 5 ? `\n... and ${clash.length - 5} more` : ''}`,
      buttons: [
        { label: 'Overwrite', value: 'all', primary: true },
        { label: 'Skip existing', value: 'skip' },
        { label: 'Cancel', value: 'cancel', cancel: true },
      ],
    });
    if (c.value === 'cancel') return;
    if (c.value === 'skip') chosen = items.filter((i) => !have.has(i.name));
    if (!chosen.length) return;
  }
  const prefix = arcPrefix(dst);
  const res = await arcModify('Adding to archive', dst.arc.file, {
    add: chosen.map((i) => ({ abs: P.join(dir, i.name), rel: prefix + i.name })),
  });
  if (kind === 'move' && okRes(res)) {
    const d = await api.del({ sources: chosen.map((i) => P.join(dir, i.name)), permanent: false });
    await Promise.all(panels.map((p) => p.refresh()));
    await showErrors(d.errors);
  }
}

async function renameInArc() {
  const p = A();
  if (arcReadOnly(p.arc)) return remoteArcMsg();
  const it = p.cur();
  if (!it || it.up) return;
  const r = await dialog({ title: 'Rename', text: `Rename "${it.name}" to:`, input: it.name, buttons: OKCANCEL });
  const nn = r.input && r.input.trim();
  if (r.value !== 'ok' || !nn || nn === it.name) return;
  if (/[\\/]/.test(nn)) return msg('Rename', 'The name must not contain slashes.');
  if (p.items.some((i) => i.name === nn)) return msg('Rename', `"${nn}" already exists.`);
  const pre = arcPrefix(p);
  await arcModify('Renaming', p.arc.file, { rename: { from: pre + it.name, to: pre + nn } });
}

async function deleteFromArc() {
  const p = A();
  if (arcReadOnly(p.arc)) return remoteArcMsg();
  const items = p.targets();
  if (!items.length) return;
  if (p.list && items.some((i) => i.arc)) return msg('Delete', 'Files inside zip archives cannot be deleted from the list of search results.\nOpen the archive (Enter on it) and delete them there.');
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} selected item(s)`;
  const r = await dialog({
    title: 'Delete',
    text: `Delete ${what} from the archive?\nThis cannot be undone.`,
    buttons: [{ label: 'Yes', value: 'yes', primary: true }, { label: 'No', value: 'no', cancel: true }],
  });
  if (r.value !== 'yes') return;
  const pre = arcPrefix(p);
  await arcModify('Deleting', p.arc.file, { remove: items.map((i) => pre + i.name) });
}

async function mkdirInArc() {
  const p = A();
  if (arcReadOnly(p.arc)) return remoteArcMsg();
  const r = await dialog({ title: 'New folder', text: 'Enter new directory name:', input: '', buttons: OKCANCEL });
  const name = r.input && r.input.trim();
  if (r.value !== 'ok' || !name) return;
  await arcModify('Creating folder', p.arc.file, { mkdirs: [arcPrefix(p) + name.replace(/\\/g, '/')] });
}

// ---------------------------------------------------------------- NAS operations
const NAS_ROOT_MSG = 'This is the list of shared folders. Open a shared folder first.';

/** F5 / F6 between two remote panels (cloud -> cloud, NAS -> Dropbox ...): into a temporary folder on this computer, from there to the target, then the folder is deleted */
async function remoteToRemote(kind) {
  const src = A(), dst = O();
  const items = src.targets();
  if (!items.length) return;
  const destPath = dst.uploadDir();
  if (destPath === '/' && dst.rem.type === 'nas') return msg('NAS', NAS_ROOT_MSG);
  const label = kind === 'copy' ? 'Copy' : 'Move';
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} file(s)/dir(s)`;
  const where = `${dst.rem.name}:${destPath}`;
  const ok = await dialog({
    title: label,
    text: `${label} ${what} from ${src.rem.name} to ${where}?\n\nThe files go through a temporary folder on this computer, which is emptied afterwards.`,
    buttons: OKCANCEL,
  });
  if (ok.value !== 'ok') return;
  const listing = await api.nasList({ id: dst.rem.id, path: destPath });
  if (listing.error) return msg(label, listing.error);
  const have = new Set(listing.items.map((i) => i.name));
  let chosen = items;
  let overwrite = 'skip';
  const clash = items.filter((i) => have.has(i.name));
  if (clash.length) {
    const c = await dialog({
      title: 'Confirm overwrite',
      text: `Already exist in ${where}:\n${clash.slice(0, 5).map((i) => i.name).join('\n')}${clash.length > 5 ? `\n... and ${clash.length - 5} more` : ''}`,
      buttons: [{ label: 'Overwrite', value: 'all', primary: true }, { label: 'Skip existing', value: 'skip' }, { label: 'Cancel', value: 'cancel', cancel: true }],
    });
    if (c.value === 'cancel') return;
    overwrite = c.value;
    if (c.value === 'skip') chosen = items.filter((i) => !have.has(i.name));
    if (!chosen.length) return;
  }
  const srcRem = src.rem, dstRem = dst.rem, base = srcRem.path;
  const title = `${kind === 'copy' ? 'Copying' : 'Moving'} ${chosen.length === 1 ? chosen[0].name : chosen.length + ' items'} (${srcRem.name} → ${dstRem.name})`;
  const res = await runJob(title, async (id) => {
    const tmp = await api.mkTemp();
    try {
      const d = await api.nasDownload({ id: srcRem.id, jobId: id, base, destDir: tmp, overwrite: 'all', items: chosen.map((i) => ({ name: i.name, isDir: i.isDir, size: i.size, mtime: i.mtime })) });
      if (d.error) return { errors: [d.error], cancelled: false, skipped: 0 };
      if (d.cancelled || (d.errors && d.errors.length)) return d;
      const u = await api.nasUpload({ id: dstRem.id, jobId: id, sources: chosen.map((i) => P.join(tmp, i.name)), destPath, overwrite });
      if (u.error) return { errors: [u.error], cancelled: false, skipped: 0 };
      if (kind === 'move' && !u.cancelled && !(u.errors && u.errors.length) && !u.skipped) {
        const r = await api.nasDelete({ id: srcRem.id, paths: chosen.map((i) => remJoin(base, i.name)) });
        if (r.error) u.errors = [...(u.errors || []), r.error];
      }
      return u;
    } finally {
      await api.del({ sources: [tmp], permanent: true }); // the temporary copy is always removed
    }
  });
  await Promise.all(panels.map((p) => p.refresh()));
  await showErrors(res.errors || []);
}

/** F5 / F6 from a local panel into a NAS / SSH panel (for an SSH panel in console mode: into the console's current directory) */
async function uploadToRemote(kind) {
  const src = A(), dst = O();
  const items = src.targets();
  if (!items.length) return;
  return doUpload(dst, items.map((i) => ({ name: i.name, abs: P.join(src.dir, i.name) })), kind, true);
}

/** items: [{name, abs}] local files/folders -> the remote folder of panel dst */
async function doUpload(dst, items, kind, askFirst = false) {
  if (!items.length || !dst.rem) return;
  const destPath = dst.uploadDir();
  if (destPath === '/' && dst.rem.type === 'nas') return msg('NAS', NAS_ROOT_MSG);
  const where = `${dst.rem.name}:${destPath}`, id = dst.rem.id; // (the panel can leave the server while the job waits in the queue)
  const label = kind === 'copy' ? 'Copy' : 'Move';
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} file(s)/dir(s)`;
  // dropping onto the console asks nothing but the overwrite question: the target is obvious
  if (askFirst) {
    const r = await dialog({ title: label, text: `${label} ${what} to ${remTitle(dst.rem.type)} folder:\n${where}`, buttons: OKCANCEL });
    if (r.value !== 'ok') return;
  }
  const listing = await api.nasList({ id, path: destPath });
  if (listing.error) return msg('Upload', listing.error);
  const have = new Set(listing.items.map((i) => i.name));
  let chosen = items;
  let overwrite = 'skip';
  const clash = items.filter((i) => have.has(i.name));
  if (clash.length) {
    const c = await dialog({
      title: 'Confirm overwrite',
      text: `Already exist in ${where}:\n${clash.slice(0, 5).map((i) => i.name).join('\n')}${clash.length > 5 ? `\n... and ${clash.length - 5} more` : ''}`,
      buttons: [
        { label: 'Overwrite', value: 'all', primary: true },
        { label: 'Skip existing', value: 'skip' },
        { label: 'Cancel', value: 'cancel', cancel: true },
      ],
    });
    if (c.value === 'cancel') return;
    overwrite = c.value;
    if (c.value === 'skip') chosen = items.filter((i) => !have.has(i.name));
    if (!chosen.length) return;
  }
  const res = await withProgress(kind === 'copy' ? 'Uploading' : 'Moving', (jobId) =>
    api.nasUpload({ id, jobId, sources: chosen.map((i) => i.abs), destPath, overwrite })
  );
  if (res.error) res.errors = [res.error];
  if (kind === 'move' && !res.error && !res.errors.length && !res.cancelled) {
    const d = await api.del({ sources: chosen.map((i) => i.abs), permanent: false });
    res.errors.push(...d.errors);
  }
  await Promise.all(panels.map((p) => p.refresh()));
  if (!res.errors.length && !res.cancelled && dst.consoleOn && typeof sshNote === 'function') {
    sshNote(id, `${chosen.length} item(s) uploaded to ${destPath}`);
  }
  await showErrors(res.errors || []);
}

async function renameRemote() {
  const p = A();
  const it = p.cur();
  if (!it || it.up) return;
  if (p.rem.type === 'nas' && p.rem.path === '/') return msg('NAS', 'Shared folders cannot be renamed here.');
  const r = await dialog({ title: 'Rename', text: `Rename "${it.name}" to:`, input: it.name, buttons: OKCANCEL });
  const nn = r.input && r.input.trim();
  if (r.value !== 'ok' || !nn || nn === it.name) return;
  if (/[\\/]/.test(nn)) return msg('Rename', 'The name must not contain slashes.');
  const res = await api.nasRename({ id: p.rem.id, path: remJoin(p.rem.path, it.name), name: nn });
  if (res.error) return msg(remTitle(p.rem.type), res.error);
  await p.loadRem(p.rem, p.rem.path, { push: false, focusName: nn });
}

async function mkdirRemote() {
  const p = A();
  if (p.rem.type === 'nas' && p.rem.path === '/') return msg('NAS', NAS_ROOT_MSG);
  const r = await dialog({ title: 'New folder', text: 'Enter new directory name:', input: '', buttons: OKCANCEL });
  const name = r.input && r.input.trim();
  if (r.value !== 'ok' || !name) return;
  const res = await api.nasMkdir({ id: p.rem.id, parent: p.rem.path, name });
  if (res.error) return msg(remTitle(p.rem.type), res.error);
  await p.loadRem(p.rem, p.rem.path, { push: false, focusName: name.split('/')[0] });
}

async function deleteRemote() {
  const p = A();
  if (p.rem.type === 'nas' && p.rem.path === '/') return msg('NAS', 'Shared folders cannot be deleted here.');
  const items = p.targets();
  if (!items.length) return;
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} selected item(s)`;
  const r = await dialog({
    title: 'Delete',
    text:
      p.rem.type === 'dropbox' ? `Delete ${what} from Dropbox?\nIt goes to Dropbox's deleted files (kept for 30 days).`
      : p.rem.type === 'onedrive' ? `Move ${what} to the OneDrive recycle bin?`
      : p.rem.type === 'gdrive' ? `Move ${what} to the Google Drive Trash?`
      : p.rem.type === 'lnd' ? `Move ${what} to the Trash of the other computer?`
      : `Delete ${what} from the ${p.rem.type === 'phone' ? 'phone' : ['sftp', 'ftp', 'webdav', 's3'].includes(p.rem.type) ? 'server' : 'NAS'}?\nThis cannot be undone.`,
    buttons: [{ label: 'Yes', value: 'yes', primary: true }, { label: 'No', value: 'no', cancel: true }],
  });
  if (r.value !== 'yes') return;
  const res = await api.nasDelete({ id: p.rem.id, paths: items.map((i) => remJoin(p.rem.path, i.name)) });
  await Promise.all(panels.map((x) => x.refresh()));
  if (res.error) await msg(remTitle(p.rem.type), res.error);
}

/** stop a feature that cannot work with a NAS / archive panel */
function needLocal(feature, ...ps) {
  if (ps.some((p) => p.rem)) {
    msg(feature, 'This works with local folders only. Copy the files to a local folder first.');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- a list of files found on a server (Server File Database > Feed to listbox)
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
/** a temporary copy of a file on a server, with the progress window: a big file can take minutes, and can be cancelled */
const remTemp = (id, path, size) => withProgress('Downloading', (jobId) => api.nasTemp({ id, path, size, jobId }));
async function openServerFound(panel, it) {
  const { conn, path } = it.srv;
  if (it.isDir) return panel.loadRem(conn, path);
  const name = baseOf(path);
  if (isDocFile(name) || opensInViewer(name)) return openViewer();
  const t = await remTemp(conn.id, path, it.size);
  if (t.cancelled) return;
  if (t.error) return msg('Server File Database', t.error);
  const err = await api.open(t.file);
  if (err) msg('Error', err);
}

/** names for copies into one folder: files of the same name from different folders get " (2)", " (3)" ... */
function uniqueNames(paths) {
  const used = new Set();
  return paths.map((p) => {
    const name = baseOf(p);
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let out = name;
    for (let n = 2; used.has(out.toLowerCase()); n++) out = `${stem} (${n})${ext}`;
    used.add(out.toLowerCase());
    return out;
  });
}

/** F5 in such a list: the files are downloaded into the folder of the other panel, all into one folder */
async function copyFromServerList(items, dst) {
  if (dst.rem || dst.arc || dst.list) return msg('Copy', 'Open a normal folder in the other panel first.');
  const r = await dialog({ title: 'Copy', text: `${items.length} file(s) to:`, input: dst.dir, buttons: OKCANCEL });
  if (r.value !== 'ok' || !r.input) return;
  const names = uniqueNames(items.map((i) => i.srv.path));
  const byConn = new Map();
  items.forEach((i, k) => {
    const id = i.srv.conn.id;
    if (!byConn.has(id)) byConn.set(id, []);
    const dir = i.srv.path.slice(0, i.srv.path.lastIndexOf('/')) || '/';
    byConn.get(id).push({ dir, name: baseOf(i.srv.path), as: names[k], isDir: i.isDir, size: i.size, mtime: i.mtime });
  });
  const errors = [];
  let skipped = 0;
  for (const [id, list] of byConn) {
    const res = await withProgress('Downloading', (jobId) => api.nasDownload({ id, jobId, base: '/', destDir: r.input, items: list, overwrite: 'skip' }));
    if (res.error) errors.push(res.error);
    errors.push(...(res.errors || []));
    skipped += res.skipped || 0;
    if (res.cancelled) break;
  }
  await Promise.all(panels.map((p) => p.refresh()));
  if (skipped) errors.push(`${skipped} file(s) exist already in the target folder and were not overwritten.`);
  await showErrors(errors);
}
const serverListMsg = () => msg('Server File Database', 'In this list of found files you can view, open and copy them to this computer (F5). To change them, open their folder first (Go to file in the database window).');

/** F5 / F6 in a list of search results that has files inside zip archives: those are extracted, the others copied or moved as usual */
async function copyFromList(kind, items, dst) {
  if (dst.rem || dst.arc || dst.list) return msg('Copy', 'Open a normal folder in the other panel first.');
  const arcItems = items.filter((i) => i.arc);
  const plain = items.filter((i) => !i.arc);
  const r = await dialog({
    title: kind === 'copy' ? 'Copy' : 'Move',
    text: `${items.length} file(s) to:` + (arcItems.length && kind === 'move' ? '\n(files inside archives are copied, they cannot be moved out of the archive)' : ''),
    input: P.join(dst.dir, '*.*'),
    buttons: [{ label: 'OK', value: 'ok', primary: true }, { label: 'Cancel', value: 'cancel', cancel: true }],
  });
  const val = r.input && r.input.trim();
  if (r.value !== 'ok' || !val) return;
  const destDir = P.resolve(dst.dir, val.replace(/[\\/]?\*\.\*$/, '') || '.');
  const res = await runJob((kind === 'copy' ? 'Copying ' : 'Moving ') + items.length + ' items', async (id) => {
    const errors = [];
    if (plain.length) {
      const o = await api.runOp({ id, kind, sources: plain.map((i) => i.name), destDir, rename: null, overwrite: 'skip' });
      errors.push(...(o.errors || []));
    }
    // a zip archive at a time
    const groups = new Map();
    for (const i of arcItems) { const k = i.arc.file + '|' + i.arc.inner; if (!groups.has(k)) groups.set(k, { archive: i.arc.file, inner: i.arc.inner, names: [] }); groups.get(k).names.push(i.entry); }
    for (const g of groups.values()) {
      const o = await api.zipExtract({ id, archive: g.archive, inner: g.inner, names: g.names, destDir, rename: null, overwrite: 'skip' });
      errors.push(...(o.errors || []));
    }
    return { errors, cancelled: false, skipped: 0 };
  });
  await Promise.all(panels.map((p) => p.refresh()));
  await showErrors(res.errors || []);
}

/**
 * Rename (F2, Shift+F6, the menus): only the name of the file under the cursor changes. What the other panel shows does not matter.
 * (Rename used to go through Move: with a server or an archive in the other panel the file was moved there.)
 */
async function renameItem(p) {
  if (p.consoleOn) return;
  const it = p.cur();
  if (!it || it.up) return;
  if (p.list && it.srv) return serverListMsg();
  if (p.list && it.arc) return msg('Rename', 'Files inside zip archives cannot be renamed from the list of search results.\nOpen the archive (Enter on it) and rename them there.');
  if (p.rem) return renameRemote();
  if (p.arc) return arcReadOnly(p.arc) ? remoteArcMsg() : renameInArc();
  const full = p.list ? it.name : P.join(p.dir, it.name); // a list of search results shows full paths
  const dir = P.dirname(full), old = P.basename(full);
  const r = await dialog({ title: 'Rename', text: `Rename "${old}" to:`, input: old, buttons: OKCANCEL });
  const nn = r.input && r.input.trim();
  if (r.value !== 'ok' || !nn || nn === old) return;
  if (/[\\/]/.test(nn)) return msg('Rename', 'The name must not contain slashes.');
  const res = await api.renameBatch({ dir, pairs: [{ from: old, to: nn }] }); // (a change of the letter case only works too)
  if (res.errors.length) return msg('Rename', res.errors.join('\n'));
  const shown = p.list ? P.join(dir, nn) : nn;
  if (p.list) it.name = shown; // the list is reread by these names
  await Promise.all(panels.map((x) => x.refresh()));
  const i = p.view.findIndex((x) => x.name === shown);
  if (i >= 0) p.setCursor(i);
}

async function copyMove(kind, opts = {}) {
  const src = A(), dst = O();
  if (opts.renameOnly) return renameItem(src);
  const items = src.targets();
  if (!items.length) return;
  if (src.list && items.some((i) => i.srv)) return kind === 'copy' ? copyFromServerList(items, dst) : serverListMsg();
  if (src.list && items.some((i) => i.arc)) return copyFromList(kind, items, dst);
  if (src.consoleOn) return;
  if (kind === 'move' && src.arc && arcReadOnly(src.arc)) return remoteArcMsg(); // "move" would delete from the archive
  if (src.rem && dst.rem) return remoteToRemote(kind);
  if ((src.rem && dst.arc) || (src.arc && dst.rem)) return msg('NAS', 'Copying between a NAS and an archive is not supported.\nUse a local folder in between.');
  if (dst.list) return msg(kind === 'copy' ? 'Copy' : 'Move', 'The other panel shows a list of search results: open a folder in it first (Backspace leaves the list).');
  if (dst.rem) return uploadToRemote(kind);
  if (src.arc && dst.arc) return msg('Archive', 'Copying between two archives is not supported yet.');
  if (dst.arc) return addToArchive(kind);
  const label = kind === 'copy' ? 'Copy' : 'Move';
  const names = items.map((i) => i.name);
  // where the files come from: a job can wait in the queue or run in the background, and the panel shows something else by then
  const rem = src.rem && { ...src.rem }, arc = src.arc && { ...src.arc };
  let destDir, rename = null;
  let inBackground = false; // F2 Queue: no progress window, the job waits in the queue window

  const text = names.length === 1 ? `${label} "${names[0]}" to:` : `${label} ${names.length} file(s)/dir(s) to:`;
  const r = await dialog({
    title: label,
    text,
    input: P.join(dst.dir, '*.*'),
    buttons: [{ label: 'OK', value: 'ok', primary: true }, { label: 'F2 Queue', value: 'queue', key: 'F2' }, { label: 'Cancel', value: 'cancel', cancel: true }],
  });
  const val = r.input && r.input.trim();
  if ((r.value !== 'ok' && r.value !== 'queue') || !val) return;
  inBackground = r.value === 'queue';
  if (/[\\/]?\*\.\*$/.test(val)) {
    destDir = P.resolve(src.realDir(), val.replace(/\*\.\*$/, '') || '.');
  } else {
    const p = P.resolve(src.realDir(), val);
    const st = await api.stat(p);
    if (st.exists && st.isDir) destDir = p;
    else if (names.length === 1) { destDir = P.dirname(p); rename = P.basename(p); }
    else destDir = p;
  }

  const sources = src.arc || src.rem ? names : items.map((i) => P.join(src.dir, i.name));
  let overwrite = 'skip';
  const conflicts = await api.conflicts({ sources, destDir, rename });
  if (conflicts.length) {
    const shown = conflicts.slice(0, 5).join('\n') + (conflicts.length > 5 ? `\n... and ${conflicts.length - 5} more` : '');
    const r = await dialog({
      title: 'Confirm overwrite',
      text: `Already exist in the target folder:\n${shown}`,
      buttons: [
        { label: 'Overwrite', value: 'all', primary: true },
        { label: 'Skip existing', value: 'skip' },
        { label: 'Cancel', value: 'cancel', cancel: true },
      ],
    });
    if (r.value === 'cancel') return;
    overwrite = r.value;
  }

  const label2 = (kind === 'copy' ? 'Copying' : 'Moving') + ' ' + (names.length === 1 ? names[0] : names.length + ' items');
  const res = await runJob(label2, async (id) => {
    let r;
    if (rem) {
      r = await api.nasDownload({
        id: rem.id, jobId: id, base: rem.path, destDir, rename, overwrite,
        items: items.map((i) => ({ name: i.name, isDir: i.isDir, size: i.size, mtime: i.mtime })),
      });
      if (r.error) r = { errors: [r.error], cancelled: false, skipped: 0 };
    } else {
      r = arc
        ? await api.zipExtract({ id, archive: arc.file, inner: arc.inner, names, destDir, rename, overwrite })
        : await api.runOp({ id, kind, sources, destDir, rename, overwrite });
    }
    return r;
  }, { bg: inBackground });
  await Promise.all(panels.map((p) => p.refresh()));
  if (res.errors.length) {
    await msg('Error', res.errors.slice(0, 8).join('\n') + (res.errors.length > 8 ? `\n... and ${res.errors.length - 8} more` : ''));
  } else if (kind === 'move' && rem && !res.cancelled && !res.skipped) {
    // downloaded fine: remove the originals from the NAS
    const d = await api.nasDelete({ id: rem.id, paths: names.map((n) => remJoin(rem.path, n)) });
    await Promise.all(panels.map((p) => p.refresh()));
    if (d.error) await msg('NAS', d.error);
  } else if (kind === 'move' && arc && !res.cancelled && !res.skipped) {
    // "move" out of an archive = extracted fine, now drop the entries from the archive
    const pre = arcPrefix({ arc });
    await arcModify('Removing from archive', arc.file, { remove: names.map((n) => pre + n) });
  }
}

async function makeDir() {
  const p = A();
  if (p.list) return msg('New folder', 'This panel shows a list of search results: leave it first (Backspace).');
  if (p.rem) return mkdirRemote();
  if (p.arc) return mkdirInArc();
  const r = await dialog({
    title: 'New folder',
    text: 'Enter new directory name:',
    input: '',
    buttons: [{ label: 'OK', value: 'ok', primary: true }, { label: 'Cancel', value: 'cancel', cancel: true }],
  });
  const name = r.input && r.input.trim();
  if (r.value !== 'ok' || !name) return;
  const full = P.resolve(p.dir, name);
  const res = await api.mkdir(full);
  if (res.error) return msg('Error', res.error);
  // go to the first path component created under the current dir
  const first = full.slice(p.dir.length).replace(/^[\\/]+/, '').split(/[\\/]/)[0];
  await p.load(p.dir, { push: false, focusName: first });
  if (O().dir === p.dir) O().refresh();
}

async function deleteSel(permanent) {
  const wantPermanent = !!permanent;
  if (!permanent && store.get('useTrash', true) === false) permanent = true; // Configuration > Copy/Delete: F8 deletes for good
  const p = A();
  if (p.list && p.targets().some((i) => i.srv)) return serverListMsg();
  if (p.rem) return deleteRemote();
  if (p.arc) return deleteFromArc();
  const items = p.targets();
  if (!items.length) return;
  const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} selected item(s)`;
  const ask = wantPermanent || store.get('confirmDelete', true) !== false; // Shift+F8 always asks
  const r = ask ? await dialog({
    title: 'Delete',
    text: permanent
      ? `Permanently delete ${what}?\nThis cannot be undone.`
      : `Move ${what} to the ${isMac ? 'Trash' : 'Recycle Bin'}?`,
    buttons: [{ label: 'Yes', value: 'yes', primary: true }, { label: 'No', value: 'no', cancel: true }],
  }) : { value: 'yes' };
  if (r.value !== 'yes') return;
  const res = await api.del({ sources: items.map((i) => P.join(p.dir, i.name)), permanent });
  await Promise.all(panels.map((x) => x.refresh()));
  if (res.errors.length) msg('Error', res.errors.slice(0, 8).join('\n'));
}

const OKCANCEL = [{ label: 'OK', value: 'ok', primary: true }, { label: 'Cancel', value: 'cancel', cancel: true }];
const isZip = (n) => /\.zip$/i.test(n);
/** a part of an archive that is cut into pieces (x.7z.001, x.7z.002 ...) -> the name of its first part, which opens the whole archive; '' = not one */
const firstPart = (n) => (/\.(7z|zip|tar|tgz|tbz2?|txz|tar\.(gz|bz2|xz))\.\d{3}$/i.test(n) ? n.slice(0, -3) + '001' : '');
const isSevenArc = (n) => !!firstPart(n) || /\.(7z|tar|cab|tgz|tbz2?|txz|gz|bz2|xz|lzma|rar|lzh|lha|tar\.(gz|bz2|xz))$/i.test(n); // browsed read-only through 7za / unrar / lzh.js (sevenzip.js)
const isDocFile = (n) => typeof V_DOC !== 'undefined' && !!V_DOC[splitExt(n)[1].toLowerCase()];
const isArc = (n) => isZip(n) || isSevenArc(n);
/** does Enter / a double click open this file in the built-in viewer? (Configuration > Settings can give it back to the system) */
function opensInViewer(name) {
  if (typeof V_IMG === 'undefined' || store.get('openInternal', true) === false) return false;
  const e = splitExt(name)[1].toLowerCase();
  return !!(V_IMG[e] || V_VIDEO[e] || V_TEXT_OPEN[e] || e === 'pdf');
}
const arcReadOnly = (a) => !!(a.remote || isSevenArc(a.file));

/** run a main-process job with a progress dialog */
async function withProgress(title, start) {
  return runJob(title, start);
}
const showErrors = (errors) =>
  errors.length && msg('Error', errors.slice(0, 8).join('\n') + (errors.length > 8 ? `\n... and ${errors.length - 8} more` : ''));

/** the archive kinds that can be made: key -> [label, extension] */
const PACK_KINDS = { zip: ['zip', '.zip'], '7z': ['7z', '.7z'], tar: ['tar', '.tar'], tgz: ['tar.gz', '.tar.gz'], tbz2: ['tar.bz2', '.tar.bz2'], txz: ['tar.xz', '.tar.xz'], gz: ['gz (one file)', '.gz'], bz2: ['bz2 (one file)', '.bz2'], xz: ['xz (one file)', '.xz'] };
const packKindOf = (name) => (/\.rar$/i.test(name) ? 'rar' : /\.tar\.gz$|\.tgz$/i.test(name) ? 'tgz' : /\.tar\.bz2$|\.tbz2?$/i.test(name) ? 'tbz2' : /\.tar\.xz$|\.txz$/i.test(name) ? 'txz' : /\.7z$/i.test(name) ? '7z' : /\.tar$/i.test(name) ? 'tar' : /\.gz$/i.test(name) ? 'gz' : /\.bz2$/i.test(name) ? 'bz2' : /\.xz$/i.test(name) ? 'xz' : 'zip');

async function packSel() {
  if (A().list && A().targets().some((i) => i.srv)) return serverListMsg();
  const src = A(), dst = O();
  const dir = src.dir; // the panel can show another folder when the job has ended
  if (needLocal('Pack', src, dst)) return;
  if (src.arc || dst.arc) return msg('Pack', 'Packing from or into an archive is not supported yet.');
  const items = src.targets();
  if (!items.length) return;
  const names = items.map((i) => i.name);
  const base = names.length === 1 ? (items[0].isDir ? names[0] : splitExt(names[0])[0]) : P.basename(src.dir) || 'archive';
  const lastKind = store.get('packKind', 'zip');
  const rarExe = await api.rarFind(); // WinRAR installed: .rar can be made
  const kinds = { ...PACK_KINDS, ...(rarExe ? { rar: ['rar (WinRAR)', '.rar'] } : {}) };
  const lastOpt = store.get('packOpts', { level: 6, move: false, separate: false });
  const chk = (c, label, on) => `<label class="ft-chk"><input type="checkbox" class="${c}"${on ? ' checked' : ''}> ${label}</label>`;
  const box = await ftForm('Pack files',
    `<div class="dlg-text">${names.length === 1 ? `Pack "${esc(names[0])}"` : `Pack ${names.length} file(s)/dir(s)`} into the archive:</div>` +
    '<div class="ft-line"><input class="pk-name" spellcheck="false"></div>' +
    '<div class="pk-cols"><div class="pk-opts">' +
    chk('pk-move', 'Move to archive (delete the files after packing)', lastOpt.move) +
    chk('pk-sep', 'Create separate archives, one per selected file/dir', lastOpt.separate) +
    chk('pk-enc', 'Encrypt', false) +
    '<div class="pk-pwbox" hidden><div class="ft-line"><label>Password (encrypt):</label><input type="password" class="pk-pw" spellcheck="false" autocomplete="off"></div>' +
    '<div class="ft-line"><label>Repeat password:</label><input type="password" class="pk-pw2" spellcheck="false" autocomplete="off"></div>' +
    '<div class="s-hint">Encryption (AES-256): zip, 7z (the file names are hidden too) and rar.</div></div></div>' +
    '<fieldset class="pk-packer"><legend>Packer</legend>' + Object.entries(kinds).map(([k, v]) => `<label class="ft-chk"><input type="radio" name="pk-kind" value="${k}"${k === lastKind ? ' checked' : ''}> ${v[0]}</label>`).join('') + '</fieldset></div>' +
    '<div class="ft-line"><label>Compression rate:</label><select class="pk-level">' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}"${n === lastOpt.level ? ' selected' : ''}>${n}${n === 0 ? ' (store)' : n === 9 ? ' (maximum)' : ''}</option>`).join('') + '</select></div>' +
    '<div class="s-hint">The type follows the extension of the name: .zip, .7z, .tar, .tar.gz (.tgz), .tar.bz2, .tar.xz, or a single file in .gz / .bz2 / .xz.' + (rarExe ? ' .rar is made by WinRAR.' : ' A .rar can be opened and unpacked here, but only WinRAR itself can make one: install WinRAR and "rar" appears in the packer list.') + '</div>', 'Pack',
    (b) => {
      const nm = b.querySelector('.pk-name');
      const radios = [...b.querySelectorAll('input[name="pk-kind"]')];
      const cur = () => (radios.find((r) => r.checked) || radios[0]).value;
      const strip = (n) => n.replace(/\.(tar\.(gz|bz2|xz)|tgz|tbz2?|txz|zip|7z|rar|tar|gz|bz2|xz)$/i, '');
      nm.value = P.join(dst.dir, base + (kinds[lastKind] || PACK_KINDS.zip)[1]);
      for (const r of radios) r.onchange = () => { nm.value = strip(nm.value) + kinds[cur()][1]; };
      nm.oninput = () => { const k = packKindOf(nm.value); if (cur() !== k && kinds[k] && /\.[A-Za-z0-9]+$/.test(nm.value)) radios.find((r) => r.value === k).checked = true; };
      const enc = b.querySelector('.pk-enc');
      enc.onchange = () => { b.querySelector('.pk-pwbox').hidden = !enc.checked; if (enc.checked) b.querySelector('.pk-pw').focus(); };
    });
  if (!box) return;
  let val = box.querySelector('.pk-name').value.trim();
  if (!val) return;
  const picked = box.querySelector('input[name="pk-kind"]:checked');
  let kind = packKindOf(val);
  if (!/\.(zip|7z|rar|tar|tgz|tbz2?|txz|gz|bz2|xz)$/i.test(val)) { kind = picked ? picked.value : 'zip'; val += kinds[kind][1]; }
  const level = parseInt(box.querySelector('.pk-level').value, 10);
  const move = box.querySelector('.pk-move').checked, separate = box.querySelector('.pk-sep').checked;
  const encOn = box.querySelector('.pk-enc').checked;
  const password = encOn ? box.querySelector('.pk-pw').value : '';
  if (encOn) {
    if (!password) return msg('Pack', 'Type a password or clear the Encrypt box.');
    if (password !== box.querySelector('.pk-pw2').value) return msg('Pack', 'The two passwords are different.');
  }
  if (password && !['zip', '7z', 'rar'].includes(kind)) return msg('Pack', 'Encryption works for zip, 7z and rar archives only. Choose one of them or clear the password.');
  if (kind === 'rar' && !rarExe) return msg('Pack', 'A .rar can only be made by WinRAR, which was not found on this computer. Choose zip or 7z, or install WinRAR.');
  if ((kind === 'gz' || kind === 'bz2' || kind === 'xz') && (separate ? items.some((i) => i.isDir) : items.length !== 1 || items[0].isDir)) return msg('Pack', 'A .gz / .bz2 / .xz holds one file: select one file, or use "Create separate archives".');
  store.set('packKind', kind in PACK_KINDS || kind === 'rar' ? kind : 'zip');
  store.set('packOpts', { level, move, separate });
  // one archive with everything, or (separate) one archive per item named after it, in the folder of the typed name
  const jobsList = separate
    ? items.map((i) => ({ names: [i.name], archive: P.join(P.dirname(P.resolve(src.dir, val)), (i.isDir ? i.name : splitExt(i.name)[0]) + kinds[kind][1]) }))
    : [{ names, archive: P.resolve(src.dir, val) }];
  const allErrors = [];
  for (const jb of jobsList) {
    const st = await api.stat(jb.archive);
    if (st.exists) {
      if (st.isDir) { allErrors.push(`${P.basename(jb.archive)}: a folder with this name already exists.`); continue; }
      const c = await dialog({
        title: 'Confirm overwrite',
        text: `"${P.basename(jb.archive)}" already exists.\nOverwrite?`,
        buttons: [{ label: 'Overwrite', value: 'ok', primary: true }, { label: 'Cancel', value: 'cancel', cancel: true }],
      });
      if (c.value !== 'ok') break;
    }
    // zip made by the built-in packer (fast; no password, normal rate); everything else by 7za / WinRAR
    const res = await withProgress('Packing', (id) => (kind === 'zip' && !password && level === 6
      ? api.zipPack({ id, sources: jb.names.map((n) => P.join(dir, n)), archive: jb.archive })
      : api.arcPack({ id, kind, cwd: dir, names: jb.names, archive: jb.archive, password, level })));
    allErrors.push(...res.errors);
    if (res.cancelled) break;
    if (move && !res.errors.length) {
      const d = await api.del({ sources: jb.names.map((n) => P.join(dir, n)), permanent: false });
      if (d && d.errors && d.errors.length) allErrors.push(...d.errors);
    }
  }
  await Promise.all(panels.map((p) => p.refresh()));
  await showErrors(allErrors);
}

/** an unpack that failed because of a password: ask for it (again when it was wrong) and repeat; run(password) -> result of arc:unpack */
async function retryWithPassword(res, name, run) {
  for (let tries = 0; res.needPassword && tries < 5; tries++) {
    const c = await dialog({
      title: 'Password',
      text: tries ? `Wrong password for "${name}". Try again:` : `"${name}" is protected by a password:`,
      input: '',
      inputType: 'password',
      buttons: OKCANCEL,
    });
    if (c.value !== 'ok' || !c.input) return { errors: [], cancelled: true };
    res = await run(c.input);
  }
  return res;
}

async function unpackSel() {
  if (A().list && A().targets().some((i) => i.srv)) return serverListMsg();
  const src = A(), dst = O();
  if (needLocal('Unpack', src, dst)) return;
  const archives = src.arc
    ? [{ name: P.basename(src.arc.file), full: src.arc.file }]
    : [...new Set(src.targets().filter((i) => !i.isDir && isArc(i.name)).map((i) => firstPart(i.name) || i.name))].map((name) => ({ name })); // all parts of one archive: once
  if (dst.arc) return msg('Unpack', 'Unpacking into an archive is not supported.');
  if (!archives.length) return msg('Unpack', 'Select (or put the cursor on) an archive: zip, 7z, rar, tar, tar.gz, gz, bz2, xz ...');
  const r = await dialog({
    title: 'Unpack files',
    text: archives.length === 1 ? `Unpack all files from "${archives[0].name}" to:` : `Unpack all files from ${archives.length} archives to:`,
    input: P.join(dst.dir, '*.*'),
    buttons: OKCANCEL,
  });
  const val = r.input && r.input.trim();
  if (r.value !== 'ok' || !val) return;
  const destDir = P.resolve(src.realDir(), val.replace(/\*\.\*$/, '') || '.');
  const allErrors = [];
  const dir = src.dir; // the panel can show another folder while the archives are unpacked one after another
  for (const a of archives) {
    const archive = a.full || P.join(dir, a.name);
    if (!isZip(a.name)) {
      // 7z, tar, tar.gz, gz, bz2, xz, rar: the whole archive at once (7za / unrar)
      const there = await api.stat(destDir);
      let overwrite = 'skip';
      if (there.exists && there.isDir) {
        const c = await dialog({ title: 'Confirm overwrite', text: `${a.name}: files that already exist in the target folder:`, buttons: [{ label: 'Overwrite', value: 'all', primary: true }, { label: 'Skip existing', value: 'skip' }, { label: 'Cancel', value: 'cancel', cancel: true }] });
        if (c.value === 'cancel') break;
        overwrite = c.value;
      }
      let res = await withProgress('Unpacking', (id) => api.arcUnpack({ id, archive, destDir, overwrite }));
      res = await retryWithPassword(res, a.name, (password) => withProgress('Unpacking', (id) => api.arcUnpack({ id, archive, destDir, overwrite, password })));
      allErrors.push(...res.errors);
      if (res.cancelled) break;
      continue;
    }
    const info = await api.zipInspect({ archive, destDir });
    if (info.error) { allErrors.push(`${a.name}: ${info.error}`); continue; }
    let overwrite = 'skip';
    if (info.conflictCount) {
      const more = info.conflictCount > info.conflicts.length ? `\n... and ${info.conflictCount - info.conflicts.length} more` : '';
      const c = await dialog({
        title: 'Confirm overwrite',
        text: `${a.name}: already exist in the target folder:\n${info.conflicts.join('\n')}${more}`,
        buttons: [
          { label: 'Overwrite', value: 'all', primary: true },
          { label: 'Skip existing', value: 'skip' },
          { label: 'Cancel', value: 'cancel', cancel: true },
        ],
      });
      if (c.value === 'cancel') break;
      overwrite = c.value;
    }
    let res;
    if (info.encrypted) {
      // a zip with a password: 7za unpacks it (AES and the old ZipCrypto); the password is asked for when it is not known yet
      const unpack = (password) => withProgress('Unpacking', (id) => api.arcUnpack({ id, archive, destDir, overwrite, password }));
      res = await retryWithPassword(await unpack(), a.name, unpack);
    } else res = await withProgress('Unpacking', (id) => api.zipUnpack({ id, archive, destDir, overwrite }));
    allErrors.push(...res.errors);
    if (res.cancelled) break;
  }
  await Promise.all(panels.map((p) => p.refresh()));
  await showErrors(allErrors);
}

async function openCurrent() {
  const it = A().cur();
  if (!it || it.up) return;
  if (A().arc || A().rem) return A().enter();
  const err = await api.open(P.join(A().dir, it.name));
  if (err) msg('Error', err);
}

const globToRe = (g) =>
  new RegExp('^' + g.split(';').map((s) => s.trim()).filter(Boolean)
    .map((s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')).join('|') + '$', 'i');

async function selectGroup(on) {
  const r = await dialog({
    title: on ? 'Select group' : 'Unselect group',
    text: 'Mask (e.g. *.jpg;*.png):',
    input: '*.*',
    buttons: [{ label: 'OK', value: 'ok', primary: true }, { label: 'Cancel', value: 'cancel', cancel: true }],
  });
  if (r.value !== 'ok' || !r.input.trim()) return;
  const mask = r.input.trim() === '*.*' ? '*' : r.input.trim();
  const re = globToRe(mask);
  A().selectWhere((i) => !i.isDir && re.test(i.name), on);
}

function copyNames(withPath) {
  const p = A();
  const t = p.targets().map((i) => (withPath ? P.join(p.dir, i.name) : i.name));
  navigator.clipboard.writeText(t.join('\n')).catch(() => {});
}

function swapPanels() {
  const [a, b] = panels;
  const sa = a.snap(), sb = b.snap();
  a.go(sb);
  b.go(sa);
}

const soon = () => msg('Commander', 'Not implemented yet.');

// ------------------------------------------------------------------ menu
const M = isMac ? 'Cmd' : 'Ctrl';
const MENUS = [
  ['Files', [
    { l: 'View', k: 'F3', f: () => openViewer() },
    { l: 'Edit', k: 'F4', f: () => openEditor() },
    { l: 'Edit New File...', k: 'Shift+F4', f: () => newFileEdit() },
    { l: 'Open With Default Application', f: () => openCurrent() },
    { l: 'Run in Emulator...', f: () => pluginChoose() },
    { l: 'Change Attributes...', f: () => ftAttributes() },
    { l: 'Pack...', k: 'Alt+F5', f: () => packSel() },
    { l: 'Unpack Specific Files...', k: 'Alt+F9', f: () => unpackSel() },
    { l: 'Test Archive(s)', k: 'Alt+Shift+F9', f: () => ftTestArchives() },
    { l: 'Compare By Content...', f: () => ftCompare() },
    { l: 'Convert HEIC / JPG...', f: () => ftConvertHeic() },
    '-',
    { l: 'Properties...', k: 'Alt+Enter', f: () => ftProperties() },
    { l: 'Calculate Occupied Space...', k: M + '+L', f: () => ftCalcSpace() },
    { l: 'Multi-Rename Tool...', k: M + '+M', f: () => openMultiRename() },
    { l: 'Rename (Shift+F6)', k: 'Shift+F6', f: () => copyMove('move', { renameOnly: true }) },
    { l: 'Edit Comment...', k: 'Ctrl+Z', f: () => ftComment() },
    '-',
    { l: 'Split File...', f: () => ftSplit() },
    { l: 'Combine Files...', f: () => ftCombine() },
    { l: 'Encode File (MIME, UUE)...', f: () => ftEncode() },
    { l: 'Decode File (MIME, UUE)...', f: () => ftDecode() },
    { l: 'Create Checksum File(s)...', f: () => ftChecksumCreate() },
    { l: 'Verify Checksums...', f: () => ftChecksumVerify() },
    '-',
    { l: 'Quit', k: 'Alt+F4', f: () => api.quit() },
  ]],
  ['Mark', [
    { l: 'Select Group...', k: 'Num +', f: () => selectGroup(true) },
    { l: 'Unselect Group...', k: 'Num -', f: () => selectGroup(false) },
    { l: 'Select All', k: M + '+A', f: () => A().selectWhere(() => true, true) },
    { l: 'Unselect All', k: M + '+Num -', f: () => A().selectWhere(() => true, false) },
    { l: 'Invert Selection', k: 'Num *', f: () => A().items.forEach((i) => A().sel.has(i.name) ? A().sel.delete(i.name) : A().sel.add(i.name)) || A().render() },
    { l: 'Select All With Same Extension', k: 'Alt+Num +', f: () => selectSameExt() },
    '-',
    { l: 'Compare Directories', k: 'Shift+F2', f: () => compareDirectories() },
    '-',
    { l: 'Copy Selected Names To Clipboard', f: () => copyNames(false) },
    { l: 'Copy Names With Path To Clipboard', f: () => copyNames(true) },
  ]],
  ['Commands', [
    { l: 'Search...', k: 'Alt+F7', f: () => openSearch() },
    { l: 'Synchronize Dirs...', f: () => openSync() },
    { l: 'Disk Usage Map...', f: () => openDiskMap() },
    { l: 'People...', f: () => openPeople() },
    { l: 'Autostart Programs...', f: () => openAutoruns() },
    { l: 'Directory Hotlist', k: M + '+D', f: () => openHotlist() },
    { l: 'Music Player: Play / Pause', k: isMac ? 'Option+Space' : 'Ctrl+Space', f: () => playerToggle() },
    { l: 'Music Player: Next Track', k: M + '+Shift+Right', f: () => playerStep(1) },
    { l: 'Music Player: Previous Track', k: M + '+Shift+Left', f: () => playerStep(-1) },
    { l: 'Music Player: Stop', f: () => playerStop() },
    '-',
    { l: 'Go Back', k: 'Alt+Left', f: () => A().back(-1) },
    { l: 'Go Forward', k: 'Alt+Right', f: () => A().back(1) },
    '-',
    { l: 'Source<->Target', k: M + '+U', f: swapPanels },
    { l: 'Target=Source', f: () => O().go(A().snap()) },
  ]],
  ['Net', [
    { l: 'Synology NAS...', k: M + '+F', f: () => openConnections(undefined, 'nas') },
    { l: 'SSH server...', k: M + '+Shift+F', f: () => openConnections(undefined, 'ssh') },
    { l: 'FTP / FTPS server...', f: () => openConnections(undefined, 'ftp') },
    { l: 'WebDAV server...', f: () => openConnections(undefined, 'webdav') },
    { l: 'QNAP NAS...', f: () => openConnections(undefined, 'webdav', 'qnap') },
    { l: 'UGREEN NAS...', f: () => openConnections(undefined, 'webdav', 'ugreen') },
    { l: 'Create Local Network Drive...', f: () => openLndCreate() },
    { l: 'Connect to Local Network Drive...', f: () => openLndConnect() },
    { l: 'Import from WinSCP...', f: () => openWinscpImport() },
    { l: 'Server File Database...', f: () => openCatalog() },
    { l: 'Dropbox...', f: () => openConnections(undefined, 'dropbox') },
    { l: 'Google Drive...', f: () => openConnections(undefined, 'gdrive') },
    { l: 'OneDrive...', f: () => openConnections(undefined, 'onedrive') },
    { l: 'Amazon S3...', f: () => openConnections(undefined, 's3') },
    { l: 'Open Magnet Link...', f: () => openMagnet() },
    { l: 'SSH: Console / File List', k: M + '+O', f: () => sshToggleConsole(A()) },
    { l: 'Open in PuTTY', f: () => openInPutty() },
    { l: 'Disconnect (NAS / SSH)', f: () => nasDisconnect() },
    '-',
    { l: 'Left drive list', k: 'Alt+F1', f: () => openDrivePicker(panels[0]) },
    { l: 'Right drive list', k: 'Alt+F2', f: () => openDrivePicker(panels[1]) },
    '-',{ l: 'FTP Connect...', k: M + '+F', f: soon, dis: true }]],
  ['Show', [
    { l: 'Quick View Panel', k: 'Ctrl+Q', f: () => qvToggle() },
    { l: 'One Panel (Full Width)', k: M + '+Shift+P', f: () => toggleOnePanel() },
    { l: 'Thumbnails', k: M + '+Shift+F4', f: () => A().setThumbs(!A().thumbs) },
    { l: 'Drive / Favorites Bar', f: () => favToggle() },
    '-',
    { l: 'New Folder Tab', k: M + '+T', f: () => A().newTab() },
    { l: 'Close Tab', k: M + '+W', f: () => A().closeTab() },
    { l: 'Next Tab', k: 'Ctrl+Tab', f: () => A().switchTab(A().ti + 1) },
    { l: 'Previous Tab', k: 'Ctrl+Shift+Tab', f: () => A().switchTab(A().ti - 1) },
    '-',
    { l: 'Name', k: M + '+F3', f: () => A().setSort('name') },
    { l: 'Extension', k: M + '+F4', f: () => A().setSort('ext') },
    { l: 'Time', k: M + '+F5', f: () => A().setSort('time') },
    { l: 'Size', k: M + '+F6', f: () => A().setSort('size') },
    '-',
    { l: 'Reread Source', k: M + '+R', f: () => A().refresh() },
  ]],
  ['Configuration', [
    { l: () => (document.body.classList.contains('no-toolbar') ? '    Show toolbar' : '✓  Show toolbar'), f: () => toggleToolbar() },
    '-',
    { l: 'Check for Updates...', f: () => checkForUpdates(false) },
    { l: 'File index (fast search)...', f: () => openIndexDialog() },
    { l: 'Emulators...', f: () => openConfig('software') },
    { l: 'AI...', f: () => openConfig('ai') },
    { l: 'Language...', f: () => openLanguageDialog() },
    '-',
    { l: () => (themeMode() === 'on' ? '✓  ' : '    ') + 'Dark mode: On', f: () => setThemeMode('on') },
    { l: () => (themeMode() === 'off' ? '✓  ' : '    ') + 'Dark mode: Off', f: () => setThemeMode('off') },
    { l: () => (themeMode() === 'system' ? '✓  ' : '    ') + 'Dark mode: System', f: () => setThemeMode('system') },
    '-',
    { l: 'Settings sync (Dropbox, Google Drive, folder)...', f: () => openSyncDialog() },
    { l: 'Configuration...', f: () => openConfig() },
    { l: 'Hotkeys...', f: () => openConfig('hotkeys') },
    { l: 'Editor...', f: () => openConfig('editor') },
  ]],
  ['About', [
    { l: 'Help', k: 'F1', f: () => openHelp() },
    { l: 'About Alternate Commander...', f: () => openAbout() },
  ]],
];

/** Ctrl+Up: open the folder (or archive) under the cursor in a new tab */
async function openInNewTab(p) {
  const it = p.cur();
  if (!it || it.up || p.arc || p.rem) return p.newTab();
  const full = P.join(p.dir, it.name);
  if (it.isDir) return p.newTab({ dir: full });
  if (isArc(it.name)) return p.newTab({ arc: { file: P.join(p.dir, firstPart(it.name) || it.name), inner: '' } });
  return p.newTab();
}

function selectSameExt() {
  const c = A().cur();
  if (!c || c.up || c.isDir) return;
  const e = splitExt(c.name)[1].toLowerCase();
  A().selectWhere((i) => !i.isDir && splitExt(i.name)[1].toLowerCase() === e, true);
}

let menuOpen = -1, dropdownEl = null;
function closeMenu() {
  if (dropdownEl) dropdownEl.remove();
  dropdownEl = null;
  menuOpen = -1;
  document.querySelectorAll('#menubar .mi').forEach((m) => m.classList.remove('open'));
}
function openMenu(i) {
  closeMenu();
  if (typeof MENUS[i][1] === 'function') return;
  menuOpen = i;
  const mi = $('#menubar').children[i];
  mi.classList.add('open');
  const dd = document.createElement('div');
  dd.className = 'dropdown';
  dd.style.left = mi.offsetLeft + 'px';
  for (const it of MENUS[i][1]) {
    if (it === '-') { dd.insertAdjacentHTML('beforeend', '<div class="sep"></div>'); continue; }
    const el = document.createElement('div');
    el.className = 'it' + (it.dis ? ' dis' : '');
    const hkId = typeof it.l === 'string' ? HK_MENU_IDS[it.l] : null; // a command: show the keys it has now
    el.innerHTML = `<span>${esc(typeof it.l === 'function' ? it.l() : it.l)}</span><span class="k">${esc(hkId ? hkLabel(hkId) : it.k || '')}</span>`;
    el.onclick = (e) => {
      e.stopPropagation();
      if (it.dis) return;
      closeMenu();
      it.f();
    };
    dd.appendChild(el);
  }
  $('#menubar').appendChild(dd);
  dropdownEl = dd;
}
function buildMenu() {
  const bar = $('#menubar');
  MENUS.forEach(([label], i) => {
    const el = document.createElement('div');
    el.className = 'mi';
    el.textContent = label;
    const direct = typeof MENUS[i][1] === 'function';
    el.onclick = (e) => { e.stopPropagation(); if (direct) { closeMenu(); MENUS[i][1](); } else menuOpen === i ? closeMenu() : openMenu(i); };
    el.onmouseenter = () => { if (menuOpen >= 0 && menuOpen !== i) { if (direct) closeMenu(); else openMenu(i); } };
    bar.appendChild(el);
  });
  document.addEventListener('mousedown', (e) => { if (menuOpen >= 0 && !e.target.closest('#menubar')) closeMenu(); });
}

// ------------------------------------------------------------------ F-keys bar
const FKEYS = [
  ['F3 View', () => openViewer()],
  ['F4 Edit', () => openEditor()],
  ['F5 Copy', () => copyMove('copy')],
  ['F6 Move', () => copyMove('move')],
  ['F7 NewFolder', () => makeDir()],
  ['F8 Delete', () => deleteSel(false)],
  [isMac ? 'Cmd+Q Exit' : 'Alt+F4 Exit', () => api.quit()],
];
function buildFkeys() {
  for (const [label, fn] of FKEYS) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = fn;
    $('#fkeys').appendChild(b);
  }
}

// ------------------------------------------------------------------ keyboard
const cmdEl = $('#cmd');
/** cd folder in the command line: the active panel goes there (relative to its folder, ~ = home, "cd .." = up, "cd /d D:\x" is accepted) */
async function commandCd(arg) {
  const p = A();
  let a = String(arg || '').trim().replace(/^\/d\s+/i, '');
  if (a.length > 1 && /^(["']).*\1$/.test(a)) a = a.slice(1, -1);
  if (!a || a === '~') return p.load(api.home);
  if (a.startsWith('~/') || a.startsWith('~\\')) a = P.join(api.home, a.slice(2));
  if (p.arc) return msg('cd', 'Inside an archive use Enter on the folders and Backspace to go up.');
  if (p.rem) {
    // a folder of the server: "/" starts at the root, ".." goes up
    const parts = (a.startsWith('/') ? [] : p.rem.path.split('/').filter(Boolean));
    for (const seg of a.split(/[\\/]/).filter(Boolean)) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
    return p.loadRem(p.rem, '/' + parts.join('/'));
  }
  if (/^[A-Za-z]:$/.test(a)) a += '\\';
  const target = P.resolve(p.dir, a);
  const st = await api.stat(target);
  if (!st.exists) return msg('cd', `The folder was not found:\n${target}`);
  if (!st.isDir) return p.load(P.dirname(target), { focusName: P.basename(target) });
  return p.load(target);
}

/** Ctrl+Enter / Ctrl+Shift+Enter: the name (or the full path) of the file under the cursor goes into the command line */
function cmdInsert(full) {
  const p = A();
  const it = p.cur();
  if (!it || it.up) return;
  let text = it.name;
  if (full) text = p.rem ? remJoin(p.rem.path, it.name) : p.arc ? it.name : P.join(p.dir, it.name);
  if (/\s/.test(text)) text = '"' + text + '"';
  const v = cmdEl.value;
  cmdEl.value = (v && !/\s$/.test(v) ? v + ' ' : v) + text + ' ';
  cmdEl.focus();
  cmdEl.setSelectionRange(cmdEl.value.length, cmdEl.value.length);
}

async function runCommand() {
  const c = cmdEl.value.trim();
  if (!c) return;
  cmdEl.value = '';
  cmdEl.blur();
  const cd = /^cd(?:\s+(.*))?$/i.exec(c); // cd, cd folder, cd /d D:\folder: the panel goes there (like Total Commander)
  if (cd) return commandCd(cd[1]);
  const err = await api.run(c, A().realDir());
  if (err) msg('Error', err);
}

document.addEventListener('keydown', async (e) => {
  if (modalCount > 0) return;
  const k = e.key;
  if (menuOpen >= 0) {
    if (k === 'Escape') { closeMenu(); e.preventDefault(); }
    return;
  }
  // focus inside the SSH console: every key belongs to the remote shell, except Ctrl+O (back to the file list)
  if (e.target instanceof Element && e.target.closest('.termbox')) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && keyLetter(e) === 'o') { e.preventDefault(); sshToggleConsole(A()); }
    return;
  }
  const mod = e.ctrlKey || (isMac && e.metaKey);
  const p = A();
  const typing = cmdEl.value !== '';

  // every operation is a command with keys that can be changed (hotkeys.js, Configuration > Hotkeys...)
  if (hkDispatch(e, typing)) return;
  if (/^F\d+$/.test(k)) { e.preventDefault(); return; } // a function key without a command: nothing happens

  switch (k) {
    case 'Escape': cmdEl.value = ''; return;
    case 'ArrowUp':
    case 'ArrowDown':
      e.preventDefault();
      if (e.altKey) return;
      if (e.shiftKey) p.toggleSel(p.cursor, false);
      p.move((k === 'ArrowUp' ? -1 : 1) * (p.thumbs ? p.thumbCols() : 1)); // in the thumbnail grid up / down jump a whole row
      return;
    case 'ArrowLeft':
    case 'ArrowRight':
      if (e.altKey) { e.preventDefault(); p.back(k === 'ArrowLeft' ? -1 : 1); }
      else if (p.thumbs && !typing && !mod) { e.preventDefault(); if (e.shiftKey) p.toggleSel(p.cursor, false); p.move(k === 'ArrowLeft' ? -1 : 1); }
      return;
    case 'PageUp': e.preventDefault(); p.move(-p.page()); return;
    case 'PageDown': e.preventDefault(); p.move(p.page()); return;
    case 'Home': if (!typing) { e.preventDefault(); p.setCursor(0); } return;
    case 'End': if (!typing) { e.preventDefault(); p.setCursor(p.view.length - 1); } return;
    case 'Enter':
      e.preventDefault();
      if (e.altKey && !typing) ftProperties(); // Alt+Enter: properties
      else if (typing) runCommand(); else p.enter();
      return;
  }
  if (mod) return; // Ctrl combinations without a command are not typed into the command line
  // printable character -> command line
  if (k.length === 1 && !e.altKey && document.activeElement !== cmdEl) cmdEl.focus();
});

// ------------------------------------------------------------------ init
(async function init() {
  buildMenu();
  buildFkeys();
  // the panels need what the scripts after this one define (the language, tr, the hotkeys ...): wait until the whole page is read.
  // Without this it was a race: empty panels in 0.1.936 / 0.1.937, English dates at the first drawing in 0.1.938.
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
  drives = await api.drives();
  places = await api.places();
  panels = [new Panel(0, $('#p0')), new Panel(1, $('#p1'))];
  buildSplitter();
  applyLayout();
  applyColWidths();
  const widths = new ResizeObserver((l) => { for (const x of l) applyColWidths(panels.find((p) => p.$list === x.target)); });
  for (const p of panels) widths.observe(p.$list);
  // a saved folder that does not exist any more (deleted, a stick taken out): its nearest folder that does, else home - without an error box
  const nearest = async (d) => {
    for (let p = d; p; p = P.dirname(p)) {
      if ((await api.stat(p)).isDir) return p;
      if (P.dirname(p) === p) break;
    }
    return api.home;
  };
  const startDir = (i) => nearest(store.get(`dir${i}`, null) || api.home);
  // both are read before anything is loaded: a panel that shows its folder also draws (and saves) the tabs of the other one
  const savedTabs = [store.get('tabs0', null), store.get('tabs1', null)];
  for (const i of [1, 0]) {
    const p = panels[i];
    const saved = savedTabs[i];
    if (saved && Array.isArray(saved.list) && saved.list.length > 1) {
      // restore the tabs of the previous session
      const dirs = await Promise.all(saved.list.map(nearest));
      p.tabs = dirs.map((d) => ({ nav: { dir: d }, focus: undefined, sortKey: p.sortKey, sortRev: p.sortRev, hist: [], hi: -1 }));
      await p.applyTab(Math.min(Math.max(0, saved.ti | 0), p.tabs.length - 1));
    } else {
      const ok = await p.load(await startDir(i));
      if (!ok) await p.load(api.home);
    }
  }
  panels[0].focus();
  window.__commander = { panels, A, O };
  // a quiet check for a newer version a few seconds after start (not while a test script drives the window)
  if (typeof checkForUpdates === 'function' && store.get('updateAuto', true) !== false) setTimeout(() => checkForUpdates(true), 6000);
})();

/** Net > Open in PuTTY: the SSH server of the active panel (or of the other panel) in a PuTTY window */
async function openInPutty() {
  const exe = await api.puttyFind();
  if (!exe) return msg('PuTTY', 'PuTTY was not found on this computer. Install it from putty.org and try again.');
  const p = A().rem && A().rem.type === 'sftp' ? A() : panels.find((x) => x.rem && x.rem.type === 'sftp');
  if (!p) return msg('PuTTY', 'Connect to an SSH server first (Net > SSH server...): this opens that server in PuTTY.');
  const c = nasLoad().find((x) => x.id === p.rem.id);
  if (!c) return msg('PuTTY', 'The connection is not saved, so its address is not known. Save it in Net > SSH server... first.');
  const r = await api.puttyOpen({ host: String(c.url || '').replace(/^ssh:\/\//i, ''), port: c.port, user: c.user, keyPath: c.keyPath });
  if (r && r.error) msg('PuTTY', r.error);
}

// ---------------------------------------------------------------- column widths of the file lists (each panel has its own, kept in the settings)
const COL_MIN = { ext: 40, size: 40, time: 70, attr: 30 }; // (ext: "mp4" must fit)
const COL_DEF = api.platform === 'win32' ? { ext: 44, size: 98, time: 104, attr: 32 } : { ext: 50, size: 104, time: 136, attr: 52 }; // as in style.css
/**
 * The widths for a panel of this width. A column that was widened in a big window gives the space back in a small one, so that the names
 * keep 40 % of the panel; the saved width stays and returns with the big window.
 */
function fitCols(saved, width) {
  const w = {};
  for (const k of Object.keys(COL_MIN)) w[k] = saved[k] ? Math.max(COL_MIN[k], saved[k]) : COL_DEF[k];
  const extra = (k) => Math.max(0, w[k] - COL_DEF[k]), sum = (f) => Object.keys(w).reduce((a, k) => a + f(k), 0);
  const over = width > 0 ? sum((k) => w[k]) - width * 0.6 : 0, spare = sum(extra);
  if (over > 0 && spare > 0) { const part = Math.min(1, over / spare); for (const k of Object.keys(w)) w[k] = Math.floor(w[k] - extra(k) * part); }
  return w;
}
function applyColWidths(p) {
  if (!p) { panels.forEach((q) => applyColWidths(q)); return; }
  const w = store.get('colw' + p.idx, {}) || {};
  const fit = fitCols(w, p.$list.clientWidth);
  for (const k of Object.keys(COL_MIN)) {
    if (w[k]) p.el.style.setProperty('--cw-' + k, fit[k] + 'px');
    else p.el.style.removeProperty('--cw-' + k);
  }
}
function setColWidth(p, k, px) {
  const w = { ...(store.get('colw' + p.idx, {}) || {}) };
  if (px === null) delete w[k];
  else w[k] = Math.max(COL_MIN[k] || 30, Math.round(px));
  store.set('colw' + p.idx, w);
  applyColWidths(p);
}

// ---------------------------------------------------------------- dark mode: on, off, or as the system has it
const themeMode = () => { const m = store.get('darkMode', 'off'); return m === 'on' || m === 'system' ? m : 'off'; };
function setThemeMode(mode) {
  store.set('darkMode', mode);
  api.themeSet(mode);
}
setTimeout(() => api.themeSet(themeMode()), 0); // (the settings of the page win over the file of the main process, for example after a settings sync)
