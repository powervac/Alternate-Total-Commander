'use strict';
// Local Network Drive (src/main/lnd): a folder of this computer for other computers with Commander in the same network, and the other way round.
//   Net > Create Local Network Drive...       the shared folders of this computer and the computers that were paired with them
//   Net > Connect to Local Network Drive...   searches the network, pairs (both computers show the same number) and opens the drive in the panel
// A paired drive is a saved connection like the others (record type 'lnd': url host:port, fp = key of the computer, drive = id of the folder).
// Uses helpers from app.js (A, api, esc, store, dialog, msg, openModal, modalCount, tr) and nas.js (nasLoad, nasSave, remoteConnect, liveConns).

const LND_TITLE = 'Local Network Drive';
const lndMode = (m) => tr(m === 'rw' ? 'Full access' : 'Read only');

/** the keys of both windows */
function lndKeys(box, close, enter) {
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Enter' && !/^(BUTTON|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); enter(); }
  });
}

// ------------------------------------------------------------------ this computer shares folders
async function openLndCreate() {
  if (modalCount > 0) return;
  let info = await api.lndInfo();
  if (info.error && !info.drives) return msg(LND_TITLE, info.error);
  if (modalCount > 0) return;
  let cur = info.drives[0] || null;
  const box = document.createElement('div');
  box.className = 'dlg nas lnd';
  box.innerHTML =
    '<div class="dlg-title">Create Local Network Drive</div><div class="dlg-body"><div class="nas-wrap"><div class="nas-list"></div><div class="nas-form">' +
    '<div class="nas-row"><label>Folder:</label><span class="n-keyrow"><input class="l-path" spellcheck="false"><button class="l-browse" type="button">Browse...</button></span></div>' +
    '<div class="nas-row"><label>Name:</label><input class="l-name" spellcheck="false" maxlength="60"></div>' +
    '<div class="nas-row"><label>Access:</label><select class="l-mode"><option value="ro">Read only</option><option value="rw">Full access</option></select></div>' +
    '<div class="nas-row"><label>Paired computers:</label><div class="l-peers"></div></div>' +
    '<div class="n-note">Only computers that you paired can open the folder, and only while Commander runs here. What they delete goes to the Trash of this computer.</div>' +
    '</div></div><div class="nas-status"></div></div>' +
    '<div class="dlg-btns"><button class="l-save primary"></button><button class="l-new">New</button><button class="l-del">Stop sharing</button><button class="l-close">Close</button></div>';
  const q = (s) => box.querySelector(s);
  const status = (t, bad) => { q('.nas-status').textContent = t; q('.nas-status').classList.toggle('bad', !!bad); };
  const where = () => (info.error ? status(info.error, true) : status(info.port ? `${info.name}   ${info.addresses.map((a) => `${a}:${info.port}`).join('   ')}` : ''));
  let closed = false, closeModal;

  function renderList() {
    q('.nas-list').innerHTML = info.drives.length
      ? info.drives.map((d) => `<div class="nas-item${cur && d.id === cur.id ? ' on' : ''}" data-id="${d.id}" title="${esc(d.path)}">${d.there ? '' : '⚠ '}${esc(d.name)}</div>`).join('')
      : '<div class="nas-empty">No shared folders yet.</div>';
    const peers = cur ? cur.peers : [];
    q('.l-peers').innerHTML = peers.length
      ? peers.map((p) => `<div class="l-peer"><span class="nm">${esc(p.name)}</span><button type="button" data-fp="${esc(p.fp)}">Remove</button></div>`).join('')
      : '<span class="l-none">None yet</span>';
    q('.l-save').textContent = cur ? 'Save' : 'Create';
    q('.l-del').disabled = q('.l-new').disabled = !cur;
  }
  function fill() {
    q('.l-path').value = cur ? cur.path : '';
    q('.l-name').value = cur ? cur.name : '';
    q('.l-mode').value = cur ? cur.mode : 'ro';
    renderList();
  }
  /** the answer of a change: the new list, the cursor stays on id */
  const took = (r, id) => {
    if (r.error) { status(r.error, true); return false; }
    info = r.info;
    cur = info.drives.find((d) => d.id === id) || null;
    where();
    return true;
  };
  const save = async () => {
    const r = await api.lndSet({ id: cur ? cur.id : '', path: q('.l-path').value.trim(), name: q('.l-name').value, mode: q('.l-mode').value });
    if (!closed && took(r, r.id)) fill();
  };
  const browse = async () => {
    const f = await api.openFileDialog({ title: 'Folder to share', defaultPath: q('.l-path').value || A().lastLocal || api.home, folder: true });
    if (!f || closed) return;
    const old = q('.l-path').value;
    q('.l-path').value = f;
    if (!q('.l-name').value || q('.l-name').value === P.basename(old)) q('.l-name').value = P.basename(f) || f;
  };
  const off = api.onLndChanged(async () => { // a computer was paired while the window is open
    const i = await api.lndInfo();
    if (closed || i.error) return;
    info = i;
    cur = cur && info.drives.find((d) => d.id === cur.id);
    renderList(); // (what is being typed stays)
  });
  const close = () => { if (closed) return; closed = true; off(); closeModal(); };
  q('.nas-list').onmousedown = (e) => {
    const it = e.target.closest('.nas-item');
    if (it) { cur = info.drives.find((d) => d.id === it.dataset.id) || null; fill(); where(); }
  };
  q('.l-peers').onclick = async (e) => {
    const fp = e.target.dataset.fp;
    if (!fp || !cur) return;
    const id = cur.id, r = await api.lndRemovePeer({ id, fp });
    if (!closed && took(r, id)) renderList();
  };
  q('.l-browse').onclick = browse;
  q('.l-save').onclick = save;
  q('.l-new').onclick = () => { cur = null; fill(); q('.l-browse').focus(); };
  q('.l-del').onclick = async () => {
    if (!cur) return;
    const r = await api.lndRemove({ id: cur.id });
    if (!closed && took(r)) { cur = info.drives[0] || null; fill(); }
  };
  q('.l-close').onclick = close;
  lndKeys(box, close, save);
  closeModal = openModal(box);
  fill();
  where();
  (cur ? q('.l-name') : q('.l-browse')).focus();
}

// ------------------------------------------------------------------ the folders of other computers
/** opens a paired drive in panel p -> '' or the error */
async function lndOpen(p, rec, want) {
  const res = await remoteConnect('lnd', rec);
  if (res.error) return res;
  if (typeof autoResume === 'function') autoResume(rec.id);
  liveConns.set(rec.id, { id: rec.id, name: rec.name, type: 'lnd', home: '/', who: '' });
  p.focus();
  const conn = { id: rec.id, name: rec.name, type: 'lnd' };
  if (!(want && want !== '/' && (await p.loadRem(conn, want)))) await p.loadRem(conn, '/');
  return {};
}

/** a saved drive was chosen (drive list, favourites): straight into it; the window comes only when that does not work */
async function lndOpenSaved(rec) {
  const want = nasPendingPath && nasPendingPath.id === rec.id ? nasPendingPath.path : null;
  nasPendingPath = null;
  const busy = remBusyOn({ id: rec.id, name: rec.name, type: 'lnd' });
  let r;
  try { r = await lndOpen(A(), rec, want); } finally { busy(); }
  if (r.error) return openLndConnect(r.error);
}

async function openLndConnect(error = '') {
  if (modalCount > 0) return;
  const box = document.createElement('div');
  box.className = 'dlg nas lnd';
  box.innerHTML =
    '<div class="dlg-title">Connect to Local Network Drive</div><div class="dlg-body"><div class="nas-list l-wide"></div>' +
    '<div class="nas-form l-under"><div class="nas-row"><label>Address:</label><span class="n-keyrow"><input class="l-addr" spellcheck="false" placeholder="only if it is not found, e.g. 192.168.1.5"><button class="l-find" type="button">Search again</button></span></div>' +
    '<label class="n-chk"><input type="checkbox" class="l-auto"> Connect when the program starts and keep connected</label></div>' +
    '<div class="nas-status"></div></div>' +
    '<div class="dlg-btns"><button class="l-go primary">Connect</button><button class="l-forget">Forget</button><button class="l-close">Close</button></div>';
  const q = (s) => box.querySelector(s);
  const status = (t, bad) => { q('.nas-status').textContent = t; q('.nas-status').classList.toggle('bad', !!bad); };
  let rows = []; // { rec?, name, who, comp?, drive }
  let sel = 0, found = [], closed = false, busy = false, closeModal, turn = 0;
  const saved = () => nasLoad().filter((c) => connType(c) === 'lnd');

  function render() {
    const keep = rows[sel] && rows[sel].key;
    rows = saved().map((rec) => {
      const comp = found.find((c) => c.fp === rec.fp), d = comp && comp.drives.find((x) => x.id === rec.drive);
      return { key: rec.fp + rec.drive, rec, name: rec.name, who: comp ? `${comp.name}   ${comp.host}` : rec.url, mode: d && d.mode, seen: !!d };
    });
    for (const comp of found) for (const d of comp.drives) {
      const key = comp.fp + d.id;
      if (!rows.some((r) => r.key === key)) rows.push({ key, comp, drive: d, name: d.name, who: `${comp.name}   ${comp.host}`, mode: d.mode, seen: true });
    }
    sel = Math.max(0, rows.findIndex((r) => r.key === keep));
    mark();
  }
  function mark() {
    q('.nas-list').innerHTML = rows.length
      ? rows.map((r, i) => `<div class="nas-item${i === sel ? ' on' : ''}${r.seen ? '' : ' l-off'}" data-i="${i}"><b>${esc(r.name)}</b><span>${esc(r.who)}</span><i>${r.mode ? lndMode(r.mode) : ''}</i><i>${r.rec ? esc(tr('paired')) : ''}</i></div>`).join('')
      : '';
    const r = rows[sel];
    q('.l-go').textContent = r && !r.rec ? 'Pair and connect' : 'Connect';
    q('.l-go').disabled = busy || !r;
    q('.l-forget').disabled = busy || !(r && r.rec);
    q('.l-auto').checked = !!(r && r.rec && r.rec.auto);
    const on = q('.nas-item.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }
  async function search() {
    const my = ++turn, address = q('.l-addr').value.trim();
    status('Searching the local network...');
    const r = await api.lndFind({ address });
    if (closed || my !== turn || busy) return;
    if (r.error) return status(r.error, true);
    found = address ? [...found.filter((c) => !r.computers.some((x) => x.fp === c.fp)), ...r.computers] : r.computers;
    render();
    if (found.length) status('');
    else status(tr('No computer with a Local Network Drive was found. Create the drive there first (Net > Create Local Network Drive). If it is there, enter its address: a VPN, a firewall or a guest Wi-Fi can hide it.') + (isMac ? '\n' + tr('On a Mac Commander must be on in System Settings > Privacy & Security > Local Network.') : ''));
  }
  const setBusy = (on) => { busy = on; q('.l-find').disabled = on; mark(); };
  async function go() {
    const r = rows[sel];
    if (!r || busy) return;
    const auto = q('.l-auto').checked; // (setBusy draws the list again and sets the box to what is saved)
    setBusy(true);
    let rec = r.rec;
    try {
      if (!rec) {
        status('Confirm the pairing on both computers...');
        const a = await api.lndPair({ host: r.comp.host, port: r.comp.port, fp: r.comp.fp, drive: r.drive.id });
        if (a.error || !a.paired) return closed ? null : status(a.error || 'The pairing was cancelled.', true);
        rec = { id: nasNewId(), type: 'lnd', name: r.name, url: `${r.comp.host}:${r.comp.port}`, fp: r.comp.fp, drive: r.drive.id, auto };
        nasSave([...nasLoad(), rec]);
      } else if (!!rec.auto !== auto) { rec.auto = auto; lndUpdate(rec); }
      if (closed) return;
      status('Connecting...');
      const p = A(), o = await lndOpen(p, rec);
      if (o.code === 'LND_UNPAIRED') { nasSave(nasLoad().filter((c) => c.id !== rec.id)); if (!closed) render(); } // it has to be paired again
      if (o.error) return closed ? null : status(o.error, true);
      close();
      p.focus();
    } finally { if (!closed) { busy = false; q('.l-find').disabled = false; render(); } }
  }
  const close = () => { if (closed) return; closed = true; closeModal(); };
  q('.nas-list').onmousedown = (e) => {
    const it = e.target.closest('.nas-item');
    if (!it || busy || +it.dataset.i === sel) return; // (a new list under the mouse would swallow the double click)
    sel = +it.dataset.i;
    mark();
  };
  q('.nas-list').ondblclick = (e) => { if (e.target.closest('.nas-item')) go(); };
  q('.l-auto').onchange = () => { const r = rows[sel]; if (r && r.rec) { r.rec.auto = q('.l-auto').checked; lndUpdate(r.rec); } };
  q('.l-find').onclick = search;
  q('.l-go').onclick = go;
  q('.l-forget').onclick = async () => {
    const r = rows[sel];
    if (!r || !r.rec) return;
    nasSave(nasLoad().filter((c) => c.id !== r.rec.id));
    if (liveConns.has(r.rec.id)) { const p = panels.find((x) => x.rem && x.rem.id === r.rec.id); if (p) await nasDisconnect(p); else { liveConns.delete(r.rec.id); api.nasDisconnect({ id: r.rec.id }); } }
    if (!closed) render();
  };
  q('.l-close').onclick = close;
  lndKeys(box, close, () => (box.ownerDocument.activeElement === q('.l-addr') && q('.l-addr').value.trim() ? search() : go()));
  box.addEventListener('keydown', (e) => {
    if (busy || !/^Arrow(Up|Down)$/.test(e.key) || !rows.length) return;
    e.preventDefault();
    sel = Math.max(0, Math.min(rows.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)));
    mark();
  });
  closeModal = openModal(box);
  render();
  q('.l-addr').focus();
  await search();
  if (error && !closed && !busy) status(error, true);
}

/** a saved drive has changed (its address, the automatic connection) */
function lndUpdate(rec) {
  const all = nasLoad(), i = all.findIndex((c) => c.id === rec.id);
  if (i >= 0) { all[i] = { ...all[i], url: rec.url, auto: rec.auto }; nasSave(all); }
}
