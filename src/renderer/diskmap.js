'use strict';
// Disk Usage Map (Commands > Disk Usage Map...), a window of its own (diskmap.html): what the chosen disks are full of. Every file is a tile as big as the
// space it takes, its colour tells the kind. The files are read and the tiles are placed by src/main/diskmap.js, this page draws them.
// Uses the helpers of findshim.js (esc, fmtNum, fmtDate, store, isMac, P) and i18n.js (tr).

/** colour and name of the kinds, in the order of KINDS in src/main/diskmap.js */
const DM_KINDS = [['#e5484a', 'Videos'], ['#00b894', 'Pictures'], ['#7a5ce6', 'Music'], ['#f2a600', 'Archives and disk images'], ['#257de0', 'Programs'], ['#1c8f35', 'Documents'], ['#9aa1ab', 'Other files'], ['#5a606a', 'System and unreadable']];
const DM_ONE = ['Video', 'Picture', 'Music', 'Archive or disk image', 'Program', 'Document', 'Other file', 'System and unreadable'];
const DM_SYSTEM = 7;
const dmInk = (k) => (k === 1 || k === 3 || k === 6 ? '#101418' : '#ffffff'); // dark text on the light colours
const dmSize = (n) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1024; i++; }
  return (i && n < 100 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i];
};
const dmAsk = (cmd, q) => api.diskmapAsk({ cmd, ...q });

(async () => {
  const ctx = (await api.diskmapContext()) || {};
  const box = document.createElement('div');
  box.className = 'dlg dm';
  box.innerHTML =
    '<div class="dm-top"><div class="dm-disks"></div><input class="dm-folder" spellcheck="false" placeholder="or a folder"><button class="dm-go primary">Scan</button></div>' +
    '<div class="dm-line"><button class="dm-up" title="Parent folder (Backspace)">&#8593;</button><div class="dm-crumbs nm"></div><div class="dm-state"></div></div><div class="bar dm-bar"><i></i></div>' +
    '<div class="dm-main"><div class="dm-map"><canvas></canvas><div class="dm-empty"></div></div>' +
    '<div class="dm-side"><div class="dm-kinds"></div><div class="dm-big">The biggest files</div><div class="dm-list nm" tabindex="0"></div></div></div>' +
    '<div class="dm-sel nm"></div>' +
    '<div class="dlg-btns"><button class="dm-goto">Go to file</button><button class="dm-view">View (F3)</button><button class="dm-del">Delete</button><button class="dm-close">Close</button></div>' +
    '<div class="dm-tip nm" hidden></div>';
  document.getElementById('find-root').appendChild(box);
  const q = (s) => box.querySelector(s);
  const $canvas = q('canvas'), $map = q('.dm-map'), $tip = q('.dm-tip'), $list = q('.dm-list');
  const g = $canvas.getContext('2d');
  let data = null;      // the last answer of "view"
  let at = 0;           // the folder that is shown (0 = the top)
  let only = null;      // the kind that is picked out
  let sel = null;       // the chosen file: what "info" tells
  let hover = null, busy = false, turn = 0, timer = null, asking = false;

  // ---- the disks
  const drives = (await api.drives()).filter((d) => !d.off);
  const saved = store.get('diskmapDisks', null), win = api.platform === 'win32';
  const start = saved || drives.filter((d) => ctx.dir && ctx.dir.toLowerCase().startsWith(d.path.toLowerCase())).sort((a, b) => b.path.length - a.path.length).slice(0, 1).map((d) => d.path);
  q('.dm-disks').innerHTML = drives.map((d) => `<label><input type="checkbox" value="${esc(d.path)}"${start.includes(d.path) ? ' checked' : ''}> <span class="nm">${esc([win ? d.label.toUpperCase() + ':' : d.label, d.vol || d.net || ''].join(' ').trim())}</span></label>`).join('');
  const chosen = () => [...[...box.querySelectorAll('.dm-disks input:checked')].map((x) => x.value), ...[q('.dm-folder').value.trim()].filter(Boolean)];

  // ---- the picture
  const dark = matchMedia('(prefers-color-scheme: dark)');
  function paint() {
    const dpr = window.devicePixelRatio || 1, w = $map.clientWidth, h = $map.clientHeight;
    if ($canvas.width !== Math.round(w * dpr) || $canvas.height !== Math.round(h * dpr)) { $canvas.width = Math.round(w * dpr); $canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const back = dark.matches ? '#17181b' : '#ffffff', frame = dark.matches ? '#3a3d44' : '#d3d7dd', ink = dark.matches ? '#e4e5e8' : '#22262c';
    g.fillStyle = back;
    g.fillRect(0, 0, w, h);
    g.textBaseline = 'middle';
    const font = getComputedStyle(document.body).fontFamily;
    const text = (s, x, y, room, size, bold) => {
      g.font = `${bold ? '600 ' : ''}${size}px ${font}`;
      if (g.measureText(s).width > room) { let a = 0, b = s.length; while (a < b) { const m = (a + b + 1) >> 1; if (g.measureText(s.slice(0, m) + '…').width <= room) a = m; else b = m - 1; } if (a < 3) return; s = s.slice(0, a) + '…'; }
      g.fillText(s, x, y);
    };
    for (const t of data ? data.tiles : []) {
      if (t.t === 'head') {
        g.globalAlpha = 1;
        if (t.edge) { g.fillStyle = frame; g.fillRect(t.x, t.y, t.w, t.h); }
        if (t.head) { g.fillStyle = ink; text(`${t.name}   ${dmSize(t.size)}`, t.x + 4, t.y + t.head / 2 + 0.5, t.w - 8, 11, true); }
        continue;
      }
      const gap = Math.min(t.w, t.h) > 4 ? 1 : 0;
      g.globalAlpha = only !== null && t.k !== only ? 0.14 : t.t === 'rest' ? 0.7 : 1;
      g.fillStyle = DM_KINDS[t.k][0];
      g.fillRect(t.x, t.y, Math.max(0.5, t.w - gap), Math.max(0.5, t.h - gap));
      if (t.name !== undefined && (only === null || t.k === only)) {
        g.fillStyle = dmInk(t.k);
        const s = Math.max(10, Math.min(20, t.w / 9, t.h / 3.2)), two = t.h >= s * 2.5 && t.w >= 46, name = t.name || tr('System and unreadable');
        text(name, t.x + 4, t.y + (two ? s * 0.85 : t.h / 2), t.w - 9, s, t.h > 40);
        if (two) { g.globalAlpha *= 0.85; text(dmSize(t.size), t.x + 4, t.y + s * 2, t.w - 9, Math.max(10, s * 0.8)); }
      }
    }
    g.globalAlpha = 1;
    const line = (t, c, lw) => { g.strokeStyle = c; g.lineWidth = lw; g.strokeRect(t.x + lw / 2, t.y + lw / 2, Math.max(1, t.w - lw), Math.max(1, t.h - lw)); };
    const mark = sel && data && data.tiles.find((t) => t.n === sel.node && t.t !== 'rest');
    if (mark) { line(mark, dark.matches ? '#000' : '#fff', 5); line(mark, dark.matches ? '#fff' : '#000', 2.5); }
    if (hover) line(hover, ink, 1.5);
  }

  const tileAt = (e) => {
    if (!data) return null;
    const r = $canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    for (let i = data.tiles.length - 1; i >= 0; i--) { const t = data.tiles[i]; if (x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h) return t; }
    return null;
  };

  // ---- everything beside the picture
  function show() {
    const d = data || {}, none = !data;
    q('.dm-up').disabled = none || d.up === null;
    q('.dm-crumbs').innerHTML = none ? '' : d.crumbs.map((c, i) => `<a data-n="${c.node}"${i === d.crumbs.length - 1 ? ' class="on"' : ''}>${esc(c.node ? c.name : tr('All chosen disks'))}</a>`).join('<i>›</i>');
    q('.dm-go').textContent = busy ? 'Stop' : 'Scan';
    const time = d.ms >= 60000 ? `${Math.floor(d.ms / 60000)}:${pad(Math.floor(d.ms / 1000) % 60)}` : `${Math.round((d.ms || 0) / 1000)} s`;
    const free = (d.disks || []).length ? [d.disks.reduce((s, x) => s + x.free, 0), d.disks.reduce((s, x) => s + x.total, 0)] : null;
    q('.dm-state').textContent = none ? '' : busy ? `Scanning: ${fmtNum(d.allFiles)} files, ${time}${d.pct === null ? '' : `, ${d.pct} %`}`
      : d.stopped ? `Stopped after ${fmtNum(d.allFiles)} files: the map is not complete` : free ? `${fmtNum(d.files)} files, ${dmSize(d.size)}. Free: ${dmSize(free[0])} of ${dmSize(free[1])}` : `${fmtNum(d.files)} files, ${dmSize(d.size)}`;
    const bar = q('.dm-bar'), fill = bar.firstElementChild;
    bar.style.visibility = busy ? 'visible' : 'hidden';
    fill.className = d.pct == null ? 'ix-run' : '';
    fill.style.width = d.pct == null ? '' : d.pct + '%';
    q('.dm-kinds').innerHTML = DM_KINDS.map(([c, name], i) => {
      const s = none ? 0 : d.kinds[i].size;
      return `<div class="dm-kind${only === i ? ' on' : ''}${s ? '' : ' no'}" data-k="${i}" title="Show only this kind"><b style="background:${c}"></b><span>${name}</span><em class="nm">${none ? '' : dmSize(s)}</em><em class="nm">${!d.size ? '' : s && s / d.size < 0.005 ? '< 1 %' : Math.round((s / d.size) * 100) + ' %'}</em></div>`;
    }).join('');
    const old = $list.scrollTop;
    $list.innerHTML = none ? '' : d.top.map((x) => `<div class="dm-row${sel && sel.node === x.node ? ' cur' : ''}" data-n="${x.node}"><b style="background:${DM_KINDS[x.kind][0]}"></b><span>${esc(x.name)}</span><em>${dmSize(x.size)}</em></div>`).join('');
    $list.scrollTop = old;
    const e = q('.dm-empty');
    e.textContent = none ? 'Choose one or several disks and press Scan.' : !d.tiles.length && !busy ? 'There are no files here.' : '';
    e.hidden = !e.textContent;
    showSel();
  }
  function showSel() {
    const file = !!sel && !sel.isDir && !sel.system;
    q('.dm-sel').textContent = sel ? `${sel.path}   ${dmSize(sel.size)}` : '';
    q('.dm-goto').disabled = !sel || sel.system;
    q('.dm-view').disabled = q('.dm-del').disabled = !file;
    for (const r of $list.children) r.classList.toggle('cur', !!sel && +r.dataset.n === sel.node);
  }

  /** asks for the map of the folder that is shown, in the size of the window; an answer that comes after a newer question is not used */
  async function refresh() {
    const my = ++turn;
    asking = true;
    const r = await dmAsk('view', { node: at, w: $map.clientWidth, h: $map.clientHeight, kind: only });
    if (my !== turn) return;
    asking = false;
    data = r.none || r.error ? null : r;
    if (data) at = data.node;
    busy = !!data && data.busy;
    hover = null;
    show();
    paint();
    clearTimeout(timer);
    if (busy) timer = setTimeout(refresh, 800); // the map grows while the disks are read
  }
  async function scan() {
    if (busy) { await dmAsk('stop'); return refresh(); }
    const roots = chosen();
    if (!roots.length) return say('Choose at least one disk or folder.');
    const r = await dmAsk('start', { roots });
    if (r.missing) return say(`Not found: ${r.missing}`);
    store.set('diskmapDisks', [...box.querySelectorAll('.dm-disks input:checked')].map((x) => x.value));
    at = 0; sel = null; only = null;
    await refresh();
    $list.focus();
  }
  async function open(node) { at = node; $tip.hidden = true; await refresh(); }
  async function pick(node) { const r = await dmAsk('info', { node }); sel = r.info || null; showSel(); paint(); }

  /** a small question in the window -> true / false */
  function question(text, yes) {
    return new Promise((ok) => {
      const o = document.createElement('div');
      o.className = 'dm-ask';
      o.innerHTML = `<div class="dlg"><div class="dlg-body"><div class="dlg-text"></div></div><div class="dlg-btns">${yes ? `<button class="primary">${yes}</button><button>Cancel</button>` : '<button class="primary">OK</button>'}</div></div>`;
      o.querySelector('.dlg-text').textContent = text;
      box.appendChild(o);
      const b = [...o.querySelectorAll('button')], done = (v) => { o.remove(); $list.focus(); ok(v); };
      b.forEach((x, i) => { x.onclick = () => done(!!yes && i === 0); });
      o.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') done(false);
        else if (/^(Tab|ArrowLeft|ArrowRight)$/.test(e.key)) { e.preventDefault(); b[(b.indexOf(document.activeElement) + 1) % b.length].focus(); }
      });
      b[0].focus();
    });
  }
  const say = (text) => question(text);

  async function goTo() {
    if (!sel || sel.system) return;
    if (sel.isDir) return api.findAction({ type: 'goto', panelIdx: ctx.panelIdx, r: { dir: sel.path, name: '' } });
    await api.findAction({ type: 'goto', panelIdx: ctx.panelIdx, r: { dir: sel.dir, name: sel.name } });
  }
  async function view() {
    if (!sel || sel.isDir || sel.system) return;
    await api.findAction({ type: 'view', panelIdx: ctx.panelIdx, index: 0, list: [{ dir: sel.dir, name: sel.name, size: sel.length, mtime: sel.mtime }] });
  }
  async function remove(forGood) {
    if (!sel || sel.isDir || sel.system) return;
    const f = sel, permanent = forGood || store.get('useTrash', true) === false;
    const text = permanent ? `Permanently delete "${f.name}"?\nThis cannot be undone.` : isMac ? `Move "${f.name}" to the Trash?` : `Move "${f.name}" to the Recycle Bin?`;
    if (!(await question(permanent ? text : tr(text) + '\n\n' + tr('The space becomes free when the bin is emptied.'), 'Delete'))) return;
    const r = await api.del({ sources: [f.path], permanent });
    const done = await dmAsk('gone', { node: f.node });
    if (!done.ok) await say(r.errors[0] || 'The file could not be deleted.');
    else sel = null;
    await refresh();
  }

  // ---- mouse
  let tipFor = -1;
  $canvas.addEventListener('mousemove', async (e) => {
    const t = tileAt(e);
    if (t !== hover) { hover = t; paint(); }
    const place = () => { const w = $tip.offsetWidth, h = $tip.offsetHeight; $tip.style.left = Math.max(4, Math.min(e.clientX + 14, innerWidth - w - 6)) + 'px'; $tip.style.top = (e.clientY + 18 + h > innerHeight ? Math.max(4, e.clientY - h - 10) : e.clientY + 18) + 'px'; };
    if (!t) { $tip.hidden = true; tipFor = -1; return; }
    const key = t.t + t.n;
    if (tipFor !== key) {
      tipFor = key;
      const { info: i } = await dmAsk('info', { node: t.n });
      if (tipFor !== key || !i) return;
      const share = data && data.size ? ((t.t === 'rest' ? t.size : i.size) / data.size) * 100 : 0, part = ` (${share < 0.1 ? '< 0.1' : share.toFixed(1)} %)`;
      const rows = t.t === 'rest' ? [[tr('Small files'), fmtNum(t.count)], [tr('Size'), dmSize(t.size) + part], [tr('Path'), i.path || tr('All chosen disks')]]
        : i.system ? [['', tr('System and unreadable')], [tr('Size'), dmSize(i.size) + part]]
          : [['', i.name], [tr('Size'), dmSize(i.size) + part], ...(!i.isDir && Math.abs(i.length - i.size) > Math.max(65536, i.length / 10) ? [[tr('File length'), dmSize(i.length)]] : []),
            [tr('Type'), i.isDir ? tr('Folder') : tr(DM_ONE[i.kind])], i.isDir ? [tr('Files'), fmtNum(i.files)] : [tr('Date'), fmtDate(i.mtime)], [tr('Path'), i.path]];
      $tip.innerHTML = rows.map(([a, b]) => (a ? `<div><i>${esc(a)}</i><span>${esc(b)}</span></div>` : `<b>${esc(b)}</b>`)).join('');
      $tip.hidden = false;
    }
    place();
  });
  $canvas.addEventListener('mouseleave', () => { $tip.hidden = true; tipFor = -1; if (hover) { hover = null; paint(); } });
  $canvas.addEventListener('mousedown', (e) => { const t = tileAt(e); if (t && e.button === 0) pick(t.n); $list.focus(); e.preventDefault(); });
  // a double click goes one folder deeper, towards the tile under the mouse; on a file that lies in this very folder it goes to the file in the panel
  $canvas.addEventListener('dblclick', async (e) => {
    const t = tileAt(e);
    if (!t) return;
    const way = data.tiles.filter((x) => x.t === 'head' && x.n !== at && t.x >= x.x && t.y >= x.y && t.x + t.w <= x.x + x.w + 0.01 && t.y + t.h <= x.y + x.h + 0.01);
    if (way.length) return open(way[0].n);
    if (t.t === 'dir') return open(t.n);
    if (t.t === 'file') { await pick(t.n); goTo(); }
  });
  q('.dm-crumbs').onclick = (e) => { const a = e.target.closest('a'); if (a) open(+a.dataset.n); };
  q('.dm-kinds').onclick = (e) => { const k = e.target.closest('.dm-kind'); if (!k) return; only = only === +k.dataset.k ? null : +k.dataset.k; refresh(); };
  $list.addEventListener('mousedown', (e) => { const r = e.target.closest('.dm-row'); if (r) pick(+r.dataset.n); });
  $list.addEventListener('dblclick', (e) => { if (e.target.closest('.dm-row')) goTo(); });
  const up = () => { if (data && data.up !== null) open(data.up); };
  q('.dm-up').onclick = up;
  q('.dm-go').onclick = scan;
  q('.dm-goto').onclick = goTo;
  q('.dm-view').onclick = view;
  q('.dm-del').onclick = () => remove(false);
  q('.dm-close').onclick = () => window.close();

  // ---- keys
  function step(by) {
    if (!data || !data.top.length) return;
    const i = data.top.findIndex((x) => sel && x.node === sel.node), k = Math.max(0, Math.min(data.top.length - 1, i < 0 ? 0 : i + by));
    pick(data.top[k].node);
    $list.children[k].scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('keydown', (e) => {
    const field = e.target.matches('input:not([type=checkbox])'), button = e.target.matches('button');
    const moves = { ArrowDown: 1, ArrowUp: -1, PageDown: 15, PageUp: -15, Home: -1e9, End: 1e9 };
    if (e.key === 'Escape') window.close();
    else if (e.key === 'F1') api.findAction({ type: 'help', topic: 'tools' });
    else if (field) { if (e.key === 'Enter') scan(); else return; }
    else if (moves[e.key]) step(moves[e.key]);
    else if (e.key === 'Enter') { if (button) return; if (e.target.matches('input')) scan(); else goTo(); }
    else if (e.key === 'Backspace') up();
    else if (e.key === 'F3') view();
    else if (e.key === 'Delete' || e.key === 'F8') remove(e.shiftKey);
    else return;
    e.preventDefault();
  });

  new ResizeObserver(() => { if (data && !asking) refresh(); else paint(); }).observe($map);
  dark.addEventListener('change', paint);
  document.title = tr('Disk Usage Map');
  await refresh(); // the map of the last time, when it is still there
  (data ? $list : q('.dm-go')).focus();
})();
