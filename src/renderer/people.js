'use strict';
// People (Commands > People...), a window of its own (people.html): the persons that were found on the photos, their names and their faces.
// The map of the faces is in src/main/facemap.js. Uses the helpers of findshim.js (esc, fmtNum, isMac, P) and i18n.js (tr).

(async () => {
  const ctx = (await api.facesContext()) || {}, ask = (cmd, q) => api.facesAsk({ cmd, ...q });
  const box = document.createElement('div');
  box.className = 'dlg pp';
  box.tabIndex = -1;
  box.innerHTML =
    '<div class="pp-top"><button class="pp-update primary">Update now</button><button class="pp-add">Add folder...</button><div class="pp-folders nm" translate="no"></div></div>' +
    '<div class="pp-state">&nbsp;</div><div class="bar pp-bar"><i></i></div>' +
    '<div class="pp-main"><div class="pp-list" tabindex="0"></div><div class="pp-side"><div class="pp-one" hidden>' +
    '<div class="pp-line"><label>Name:</label><input class="pp-name" spellcheck="false" maxlength="100" list="pp-names"><datalist id="pp-names"></datalist><button class="pp-save">Save</button></div>' +
    '<div class="pp-sum"></div><div class="pp-like"></div><div class="pp-head">Faces (a click selects the wrong ones)</div><div class="pp-faces"></div>' +
    '<div class="pp-line"><button class="pp-not" disabled>Not this person</button><button class="pp-move" disabled>This is...</button></div></div><div class="pp-none"></div></div></div>' +
    '<div class="dlg-btns"><button class="pp-show">Show photos (Enter)</button><button class="pp-merge" disabled>Same person</button><button class="pp-undo" disabled>Undo</button><button class="pp-close">Close</button></div>' +
    '<div class="pp-ask" hidden></div>';
  document.getElementById('find-root').appendChild(box);
  const q = (s) => box.querySelector(s), $list = q('.pp-list');
  let state = await api.facesState(), list = [], cur = '', marked = new Set(), one = null, wrong = new Set(), shown = 0, busy = state.busy;

  // ---- small things
  const pics = new Map(); // (the pictures come as bytes; a data: address of each)
  const src = (b) => { if (!b) return ''; let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return 'data:image/jpeg;base64,' + btoa(s); };
  const say = (t) => { q('.pp-state').textContent = t || '\u00a0'; };
  const title = (p) => p.name || tr('No name yet');
  /** a question in the window; -> the text (or true) or null */
  function question(text, { input = false, ok = 'OK' } = {}) {
    return new Promise((done) => {
      const a = q('.pp-ask'), back = document.activeElement;
      a.innerHTML = `<div class="dlg"><div class="dlg-text">${esc(text)}</div>${input ? '<input class="pp-in" spellcheck="false" maxlength="100" list="pp-names">' : ''}<div class="dlg-btns"><button class="primary">${ok}</button><button class="no">Cancel</button></div></div>`;
      a.hidden = false;
      const end = (v) => { a.hidden = true; a.innerHTML = ''; a.onkeydown = null; (back || box).focus(); done(v); }, i = a.querySelector('.pp-in');
      const yes = () => { if (!input) end(true); else if (i.value.trim()) end(i.value.trim()); else i.focus(); };
      a.querySelector('.primary').onclick = yes;
      a.querySelector('.no').onclick = () => end(null);
      a.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); end(null); } else if (e.key === 'Enter' && !e.target.classList.contains('no')) { e.preventDefault(); yes(); } };
      (i || a.querySelector('.primary')).focus();
    });
  }

  // ---- the folders
  function folders() {
    q('.pp-folders').innerHTML = state.folders.map((f, i) => `<span title="${esc(f)}">${esc(f)}<button data-i="${i}">&#215;</button></span>`).join('');
    for (const b of q('.pp-folders').querySelectorAll('button')) b.disabled = busy;
  }
  async function setFolders(l) { state = await api.facesFolders(l); folders(); if (!busy) say(tr('Press Update now to look through the folders.')); }
  q('.pp-add').onclick = async () => { const f = await api.openFileDialog({ folder: true, title: tr('Choose a folder with photos'), defaultPath: ctx.dir || api.home }); if (f) setFolders([...state.folders, f]); };
  q('.pp-folders').onclick = (e) => { const b = e.target.closest('button'); if (b) setFolders(state.folders.filter((_f, i) => i !== +b.dataset.i)); };

  // ---- the people
  function paint() {
    $list.innerHTML = list.map((p) => `<div class="pp-card${p.name ? ' named' : ''}" data-k="${p.key}"><img alt="" src="${pics.get(p.key)}"><b class="nm"${p.name ? ' translate="no"' : ''}>${esc(title(p))}</b><span translate="no">${fmtNum(p.photos)}</span></div>`).join('');
    marks();
  }
  function marks() {
    for (const c of $list.children) { c.classList.toggle('cur', c.dataset.k === cur); c.classList.toggle('on', marked.has(c.dataset.k)); }
    q('.pp-merge').disabled = busy || marked.size < 2;
    q('.pp-show').disabled = !cur;
    q('.pp-undo').disabled = busy || !state.undo;
    for (const s of ['.pp-save', '.pp-name']) q(s).disabled = busy;
    for (const s of ['.pp-not', '.pp-move']) q(s).disabled = busy || !wrong.size;
  }
  function empty() {
    const e = q('.pp-none');
    q('.pp-one').hidden = !one;
    e.hidden = !!one;
    e.textContent = tr(list.length ? 'Choose a person on the left.' : state.folders.length ? 'Nobody was found yet: press Update now.' : 'Add a folder with photos, then press Update now. The photos are looked at on this computer only.');
  }
  async function load(want) {
    const r = await ask('list');
    if (r.none || r.error) { say(r.error); return; }
    list = r.list;
    state = { ...state, ...r, list: undefined };
    pics.clear();
    for (const p of list) pics.set(p.key, src(p.jpg));
    marked = new Set([...marked].filter((k) => pics.has(k)));
    q('#pp-names').innerHTML = [...new Set(list.map((p) => p.name).filter(Boolean))].map((n) => `<option value="${esc(n)}">`).join('');
    paint();
    if (!busy) say(list.length ? tr(`${fmtNum(r.people)} people (${fmtNum(r.named)} with a name), ${fmtNum(r.faces)} faces on ${fmtNum(r.photos)} photos`) : '');
    await choose(pics.has(want) ? want : pics.has(cur) ? cur : list.length ? list[0].key : '');
  }
  async function choose(k) {
    cur = k;
    wrong = new Set();
    const r = k ? await ask('one', { key: k }) : { none: true };
    if (cur !== k) return; // (another one was chosen meanwhile)
    one = r.none || r.error ? null : r;
    shown = one ? one.faces.length : 0;
    if (one) {
      q('.pp-name').value = one.name;
      q('.pp-sum').textContent = tr(`${fmtNum(one.photos)} photos, ${fmtNum(one.total)} faces`);
      q('.pp-like').innerHTML = one.like.length ? '<div class="pp-head">Is this the same person?</div>' + one.like.map((l) => `<button data-k="${l.key}"><img alt="" src="${src(l.jpg)}"><span class="nm"${l.name ? ' translate="no"' : ''}>${esc(title(l))}</span></button>`).join('') : '';
      q('.pp-faces').innerHTML = '';
      faces(one.faces);
    }
    empty();
    marks();
    const c = [...$list.children].find((x) => x.dataset.k === k);
    if (c) c.scrollIntoView({ block: 'nearest' });
  }
  function faces(l) {
    const old = q('.pp-more');
    if (old) old.remove();
    q('.pp-faces').insertAdjacentHTML('beforeend', l.map((f) => `<img alt="" translate="no" title="${esc(f.photo)}" data-id="${f.id}" src="${src(f.jpg)}">`).join('') + (shown < one.total ? '<button class="pp-more">More...</button>' : ''));
  }
  async function change(cmd, p) {
    if (busy) return;
    const r = await ask(cmd, p);
    if (r.error) { say(r.error); return; }
    marked.clear();
    await load(r.key);
    if (!box.contains(document.activeElement) || document.activeElement === box || document.activeElement.disabled) $list.focus(); // (the button that was pressed may be gone: the keys go on)
  }
  const save = () => { const n = q('.pp-name').value.trim(); if (one && n !== one.name) return change('name', { key: cur, name: n }); return null; };
  const show = async () => { const r = cur && (await ask('photos', { key: cur })); if (!r || !r.list) return; const l = []; for (const f of r.list) { const s = await api.stat(f); if (s && s.exists) l.push({ dir: P.dirname(f), name: P.basename(f), isDir: false, size: s.size, mtime: s.mtime }); } if (!l.length) { say(tr('The photos are not there any more: press Update now.')); return; } api.findAction({ type: 'feed', list: l, label: r.name || tr('No name yet'), panelIdx: ctx.panelIdx || 0 }); };
  const merge = () => change('merge', { keys: list.map((p) => p.key).filter((k) => marked.has(k)) });
  const undo = () => change('undo');
  async function move(named) {
    if (!wrong.size || busy) return;
    const ids = [...wrong], key = cur, name = named ? await question(tr('Who is this?'), { input: true }) : '';
    if (name !== null) await change('move', { key, ids, name });
  }

  q('.pp-save').onclick = save;
  q('.pp-show').onclick = show;
  q('.pp-merge').onclick = merge;
  q('.pp-undo').onclick = undo;
  q('.pp-not').onclick = () => move(false);
  q('.pp-move').onclick = () => move(true);
  q('.pp-close').onclick = () => window.close();
  q('.pp-like').onclick = (e) => { const b = e.target.closest('button'); if (b) change('merge', { keys: [cur, b.dataset.k] }); };
  q('.pp-faces').onclick = async (e) => {
    if (e.target.classList.contains('pp-more')) { const k = cur, r = await ask('one', { key: k, from: shown }); if (cur === k && r.faces) { shown += r.faces.length; faces(r.faces); } return; }
    const i = e.target.closest('img');
    if (!i) return;
    const id = +i.dataset.id;
    if (wrong.has(id)) wrong.delete(id); else wrong.add(id);
    i.classList.toggle('on', wrong.has(id));
    marks();
  };
  q('.pp-faces').ondblclick = (e) => { const i = e.target.closest('img'); if (i) api.findAction({ type: 'goto', r: { dir: P.dirname(i.title), name: P.basename(i.title) }, panelIdx: ctx.panelIdx || 0 }); };
  $list.onclick = (e) => {
    const c = e.target.closest('.pp-card');
    if (!c) return;
    const k = c.dataset.k;
    if (e.ctrlKey || e.metaKey) { if (!marked.size && cur) marked.add(cur); if (marked.has(k) && k !== cur) marked.delete(k); else marked.add(k); marks(); return; }
    marked.clear();
    choose(k);
  };
  $list.ondblclick = (e) => { if (e.target.closest('.pp-card')) show(); };

  // ---- the keys
  box.onkeydown = (e) => {
    const field = e.target.classList.contains('pp-name');
    if (e.key === 'Escape') { e.preventDefault(); if (field && one && e.target.value.trim() !== one.name) { e.target.value = one.name; $list.focus(); } else window.close(); return; }
    if (field) { if (e.key === 'Enter') { e.preventDefault(); save(); $list.focus(); } return; }
    if (e.key === 'F2') { e.preventDefault(); if (one) { q('.pp-name').focus(); q('.pp-name').select(); } return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); if (state.undo) undo(); return; }
    if (e.key === 'Delete') { e.preventDefault(); move(false); return; }
    if (e.target !== $list || !list.length) return;
    if (e.key === 'Enter') { e.preventDefault(); show(); return; }
    if (e.key === 'Insert' || e.key === ' ') { e.preventDefault(); if (marked.has(cur)) marked.delete(cur); else marked.add(cur); marks(); return; }
    const at = list.findIndex((p) => p.key === cur), cols = Math.max(1, [...$list.children].filter((c) => c.offsetTop === $list.children[0].offsetTop).length);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + cols, ArrowUp: at - cols, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (list[to] && to !== at) choose(list[to].key);
  };

  // ---- the update
  function work(on) {
    busy = on;
    q('.pp-update').textContent = tr(on ? 'Stop' : 'Update now');
    q('.pp-update').disabled = false;
    q('.pp-add').disabled = on;
    q('.pp-bar').style.visibility = on ? '' : 'hidden';
    q('.pp-bar > i').style.width = '0';
    folders();
    marks();
  }
  api.onFaces(async (m) => {
    if (m.stage === 'end') { if (busy) { work(false); await load(); } return; }
    if (m.stage === 'download') return;
    if (!busy) work(true);
    if (m.stage === 'look') say(tr('Looking for photos...'));
    else if (m.stage === 'group') say(tr('Finding out who is who...'));
    else {
      q('.pp-bar > i').style.width = (m.total ? (m.done / m.total) * 100 : 0) + '%';
      say(tr(`Photo ${fmtNum(m.done)} of ${fmtNum(m.total)}, faces: ${fmtNum(m.faces)}`) + (m.left ? ', ' + tr(m.left < 90 ? 'about a minute left' : `about ${fmtNum(Math.round(m.left / 60))} minutes left`) : ''));
    }
  });
  q('.pp-update').onclick = async () => {
    if (busy) { q('.pp-update').disabled = true; api.facesStop(); return; }
    if (!state.folders.length) { await q('.pp-add').onclick(); if (!state.folders.length) return; }
    work(true);
    const r = await api.facesUpdate();
    if (busy) { work(false); await load(); }
    if (r.error) say(tr(r.error));
    else if (r.unread && r.unread.length) say(tr(`This folder cannot be read: ${r.unread[0]}`));
    else if (r.bad) say(tr(`${fmtNum(r.bad)} photos could not be read`));
  };

  document.title = tr('People');
  work(busy);
  empty();
  await load();
  if (!list.length) say(state.folders.length ? tr('Press Update now to look through the folders.') : '');
  $list.focus();
  box.dataset.ready = '1';
})();
