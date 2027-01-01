'use strict';
// Plugins (src/main/plugins.js): the page Configuration > Emulators, Enter on a file of an emulator plugin or on an arcade game (.zip), Files > Run in Emulator.
let pluginsAsked = false; // the site was asked for newer versions since the program started
const pluginsTried = new Set(); // plugins that were updated (or could not be) since then
let pluginState = []; // what api.pluginsList returned last; the built-in list is enough to know the extensions
async function pluginsLoad(online) {
  const r = await api.pluginsList({ online: !!online });
  if (r.plugins) pluginState = r.plugins;
  return r;
}
const pluginsReady = pluginsLoad(false);
const pluginMb = (n) => (n ? (n / 1e6).toFixed(1) + ' MB' : '');

/** soon after the start: installed plugins that have a newer version on the site are updated without a question and without a window */
let pluginsUpdating = null; // { id, done }
async function pluginsUpdate() {
  await pluginsReady;
  if (!pluginState.some((p) => p.installed)) return;
  pluginsAsked = true;
  await pluginsLoad(true);
  for (const p of pluginState.filter((x) => x.installed && x.update)) {
    if (pluginsTried.has(p.id) || pluginsUsed.has(p.id)) continue;
    pluginsTried.add(p.id);
    pluginsUpdating = { id: p.id, done: api.pluginsInstall({ id: p.id }).catch(() => null) };
    await pluginsUpdating.done;
    pluginsUpdating = null;
    await pluginsLoad(false);
  }
}
setTimeout(() => { pluginsUpdate().catch(() => {}); }, 5000);

/** downloads a plugin with a progress window -> true when it is installed */
async function pluginInstall(p) {
  const box = document.createElement('div');
  box.className = 'dlg';
  box.innerHTML = `<div class="dlg-title">Downloading the emulator</div><div class="dlg-body"><div class="dlg-text">${esc(p.name)}</div><div class="bar"><i></i></div></div>`;
  const close = openModal(box);
  const off = api.onPluginProgress((s) => { const b = box.querySelector('.bar > i'); if (b && s.total) b.style.width = Math.min(100, (s.done / s.total) * 100) + '%'; });
  let r;
  try { r = await api.pluginsInstall({ id: p.id }); } finally { off(); close(); }
  await pluginsLoad(false);
  if (r.error) { await msg(p.name, r.error); return false; }
  return true;
}

const pluginsUsed = new Set(); // plugins that were started: an update would close their window
/** keys: 'always' = the window with the keys is shown even when it was switched off, 'no' = it was shown already; copy = file is a temporary copy, nothing is saved into it */
async function pluginRun(p, file, keys, copy) {
  if (keys !== 'no' && !(await pluginKeys(p, file, keys === 'always'))) return;
  pluginsUsed.add(p.id);
  const r = await api.pluginsRun({ id: p.id, file, rom: romOf(p, file), words: romWords(), copy: copy || false, dir: A().dir || api.home });
  if (!r || !r.error) return;
  const slot = r.bios && ((pluginState.find((x) => x.id === p.id) || p).biosFiles || []).find((b) => b.name === r.bios);
  if (!slot) { msg(p.name, r.error); return; }
  const d = await dialog({ title: p.name, text: r.error, note: slot.machine + ': ' + slot.rom, buttons: [{ label: 'Select the file...', value: 'yes', primary: true }, { label: 'Cancel', value: 'no', cancel: true }] });
  if (d.value === 'yes' && (await biosChoose(p.id, slot))) await pluginRun(p, file, 'no', copy);
}

// a Kickstart was dropped onto the window of the emulator: the game runs with it, so an older choice of a free ROM for this game is over
api.onPluginRom(async ({ id, file, again }) => {
  const p = pluginState.find((x) => x.id === id);
  if (again && p) romKeep(p, file, '');
  await pluginsLoad(false);
});

/** asks for the BIOS file -> true when one was chosen */
async function biosChoose(id, slot) {
  const title = slot.machine + ': ' + slot.rom;
  const f = await api.openFileDialog({ title, defaultPath: A().dir || api.home });
  if (!f) return false;
  const r = await api.pluginsBios({ id, name: slot.name, file: f });
  await pluginsLoad(false);
  if (r.error) { await msg(title, r.error); return false; }
  return true;
}

/** the size of the download: the plugin and the parts it needs that are not here yet */
function pluginSize(p) {
  const need = [p, ...p.requires.map((id) => pluginState.find((x) => x.id === id)).filter((x) => x && !x.installed)];
  return need.reduce((n, x) => n + (x.size || 0), 0);
}

/** the emulator of a file is not here: offers to download it -> true when it can be used now */
async function pluginNeed(p, name) {
  const ext = splitExt(name)[1].toLowerCase(), old = (x) => [...(x.newExt || []), ...(x.newMenuExt || [])].includes(ext) && ![...x.ext, ...x.menuExt].includes(ext); // an older version that does not know this type yet
  if (pluginsUpdating && pluginsUpdating.id === p.id) { await pluginsUpdating.done; p = pluginState.find((x) => x.id === p.id) || p; }
  if (p.installed && p.ready && !old(p)) {
    // a newer version on the site is fetched first; without a connection, or when that fails, the installed one starts
    if (!pluginsAsked) { pluginsAsked = true; await Promise.race([pluginsLoad(true), new Promise((r) => setTimeout(r, 1500))]); }
    const now = pluginState.find((x) => x.id === p.id);
    if (now && now.update && !pluginsTried.has(p.id) && !pluginsUsed.has(p.id)) { pluginsTried.add(p.id); await pluginInstall(now); }
    return true;
  }
  // the size comes from the site; a slow or missing connection must not hold the question back
  await Promise.race([pluginsLoad(true), new Promise((r) => setTimeout(r, 1500))]);
  p = pluginState.find((x) => x.id === p.id) || p;
  const mb = pluginMb(pluginSize(p));
  const d = await dialog({
    title: name,
    text: 'This file cannot be opened: the emulator for it is not installed. You can download the emulator now and run the file right from Commander.',
    note: p.name + (mb ? ', ' + mb : ''),
    buttons: [{ label: 'Download and run', value: 'yes', primary: true }, { label: 'Cancel', value: 'no', cancel: true }],
  });
  if (d.value !== 'yes' || !(await pluginInstall(p))) return false;
  const now = pluginState.find((x) => x.id === p.id);
  if (!now || ![...now.ext, ...now.menuExt, ...(now.dosPrograms ? [ext] : [])].includes(ext)) { await msg(p.name, 'The version of the emulator on the site does not know this type of file yet.'); return false; }
  return true;
}

/** which DOSBox starts a program: the fast one (a program of its own) when it is here, else the web version; go32 programs crash in the web version */
function pluginDos(go32) {
  const all = pluginState.filter((x) => x.dosPrograms), fast = all.find((x) => x.native);
  if (fast && go32) return fast;
  return [fast, ...all].find((x) => x && x.installed && x.ready) || fast || all[0];
}

/** does the extension alone not tell whether the plugin can take a file? */
const pluginLooks = (x, ext) => !!((x.magic && x.magic[ext]) || (x.sizes && x.sizes[ext]));
/** the plugins that fit the contents of a file (src/main/pluginrun.js, byContent) */
async function pluginsFit(list, file) {
  const ids = await api.pluginsByContent({ file, list: list.map((x) => ({ id: x.id, magic: x.magic, sizes: x.sizes })) });
  return list.filter((x) => ids.includes(x.id));
}

/**
 * Enter on a file: false when no plugin is meant for it. getFile() -> { file } or { error }: a copy of a file from an archive or a server.
 * local = the path of a file on a disk: a DOS program (.exe, .com) starts in DOSBox, a Windows program as before
 */
async function pluginOpen(name, getFile, local) {
  await pluginsReady;
  const ext = splitExt(name)[1].toLowerCase();
  const takes = (list) => pluginState.filter((x) => !x.hidden && (x[list] || []).includes(ext));
  let all = ext ? takes('ext') : [], got = null;
  if (ext && !all.length) all = takes('newExt');
  if (all.some((x) => pluginLooks(x, ext))) { // computers with the same extension: the start of the file tells
    got = local ? { file: local } : await getFile();
    if (got.cancelled) return true;
    if (got.error) { msg(name, got.error); return true; }
    const sized = all.every((x) => x.sizes && x.sizes[ext]);
    all = await pluginsFit(all, got.file);
    if (!all.length && sized) return false; // .po, .do: another kind of file, not the disk of a computer
    if (!all.length) { msg(name, 'No emulator knows this type of file.'); return true; }
  }
  let p = all[0];
  // .com: DOS and Atari; a plugin that has it only for the menu is taken when the start of the file is right
  if (!p && local && ext === 'com') {
    const sure = pluginState.filter((x) => !x.hidden && x.menuExt.includes(ext) && x.magic && x.magic[ext]);
    if (sure.length) p = (await pluginsFit(sure, local))[0];
  }
  if (!p && local && (ext === 'exe' || ext === 'com')) {
    const dos = await api.pluginsIsDos({ file: local });
    if (dos) p = pluginDos(dos.go32);
  }
  // .bas is also the type of QBasic, Visual Basic ...: the file is looked at
  if (!p && local && ext === 'bas' && (await api.pluginsIsMsxBasic({ file: local }))) p = pluginState.find((x) => !x.hidden && (x.menuExt.includes(ext) || (x.newMenuExt || []).includes(ext)));
  // .rom is also a BIOS or a ROM of another computer: the file is looked at, in an archive or on a server, too
  if (!p && ext === 'rom') {
    const msx = pluginState.find((x) => !x.hidden && (x.menuExt.includes(ext) || (x.newMenuExt || []).includes(ext)));
    if (msx && !local) {
      got = await getFile();
      if (got.cancelled) return true;
      if (got.error) { msg(name, got.error); return true; }
    }
    if (msx && (await api.pluginsIsMsxRom({ file: local || got.file }))) p = msx;
  }
  // .md is also a text (Markdown), .bin can be anything (and is looked at only on a disk: it can be the picture of a whole disc)
  if (!p && (ext === 'md' || (ext === 'bin' && local))) {
    const sega = pluginState.find((x) => x.id === 'sega');
    if (sega && !local) {
      got = await getFile();
      if (got.cancelled) return true;
      if (got.error) { msg(name, got.error); return true; }
    }
    if (sega && (await api.pluginsIsSegaRom({ file: local || got.file }))) p = sega;
  }
  if (!p) return false;
  if (!(await pluginNeed(p, name))) return true;
  const t = got || (await getFile());
  if (t.cancelled) return true;
  if (t.error) msg(p.name, t.error);
  else await pluginRun(p, t.file, undefined, !local);
  return true;
}

/** Enter on a zip: when it looks like the game of an arcade machine, the user chooses -> false = open the archive */
async function arcadeOpen(name, file) {
  if (!(await api.pluginsIsArcade({ file }))) return false;
  await pluginsReady;
  const p = pluginState.find((x) => x.id === 'mame');
  if (!p) return false;
  const d = await dialog({ title: 'Arcade game', text: 'This archive looks like a game for MAME.', note: name, buttons: [{ label: 'Run in MAME', value: 'run', primary: true }, { label: 'Enter the archive', value: 'enter' }, { label: 'Cancel', value: 'no', cancel: true }] });
  if (d.value === 'enter') return false;
  if (d.value === 'run' && (await pluginNeed(p, name))) await pluginRun(p, file);
  return true;
}

/** Enter on an archive with a game of the MSX: the user chooses -> false = open the archive */
async function msxOpen(name, file) {
  if (!/\.(zip|lzh|lha|7z|rar)$/i.test(name)) return false;
  const r = await api.pluginsMsxArchive({ file });
  if (!r) return false;
  await pluginsReady;
  const p = pluginState.find((x) => x.id === 'msx');
  if (!p) return false;
  const d = await dialog({ title: 'MSX game', text: r.list.length > 1 ? 'There are games for the MSX in this archive.' : 'This archive holds a game for the MSX.', note: name, buttons: [{ label: 'Run', value: 'run', primary: true }, { label: 'Enter the archive', value: 'enter' }, { label: 'Cancel', value: 'no', cancel: true }] });
  if (d.value === 'enter') return false;
  if (d.value !== 'run') return true;
  const at = r.list.length > 1 ? await pluginPick(r.list.map((g, i) => ({ id: String(i), name: g.label })), name) : '0';
  const g = at === null ? null : r.list[+at];
  if (g && (await pluginNeed(p, g.file))) await pluginRun(p, g.file, undefined, 'folder');
  return true;
}

/** Enter on a zip with a game of the Amstrad CPC: the user chooses -> false = open the archive. inside = this file of the archive, which is open already */
async function cpcOpen(name, file, copy, inside) {
  if (!(await api.pluginsCpcArchive({ file, name: inside }))) return false;
  await pluginsReady;
  const p = pluginState.find((x) => x.id === 'cpc');
  if (!p) return false;
  const d = await dialog({ title: 'Amstrad CPC game', text: 'This archive holds a game for the Amstrad CPC.', note: name, buttons: [{ label: 'Run', value: 'run', primary: true }, ...(inside ? [] : [{ label: 'Enter the archive', value: 'enter' }]), { label: 'Cancel', value: 'no', cancel: true }] });
  if (d.value === 'enter') return false;
  if (d.value === 'run' && (await pluginNeed(p, name))) await pluginRun(p, file, undefined, copy);
  return true;
}

/** Files > Run in Emulator...: every plugin that can take the file (or the folder: DOS programs) */
async function pluginChoose() {
  if (modalCount > 0) return;
  const pan = A(), it = pan.cur();
  if (!it || it.up) return;
  if (pan.arc || pan.rem || (pan.list && it.arc)) return msg('Run in Emulator', 'Copy the file to a local disk first.');
  await pluginsReady;
  const ext = splitExt(it.name)[1].toLowerCase();
  let fits = pluginState.filter((p) => !p.hidden && (it.isDir ? p.folders : p.ext.includes(ext) || p.menuExt.includes(ext)));
  const file = P.join(pan.dir, it.name);
  if (!it.isDir && fits.some((x) => pluginLooks(x, ext))) fits = await pluginsFit(fits, file);
  if (!fits.length) return msg('Run in Emulator', 'No emulator knows this type of file.');
  let p = fits[0];
  if (fits.length > 1) {
    const id = await pluginPick(fits, it.name);
    p = fits.find((x) => x.id === id);
  }
  if (p && (await pluginNeed(p, it.name))) await pluginRun(p, file, 'always');
}

function pluginPick(list, name) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dlg';
    box.innerHTML = `<div class="dlg-title">Run in Emulator</div><div class="dlg-body"><div class="dlg-text" translate="no">${esc(name)}</div><select class="plg-pick" size="${Math.min(10, list.length)}">` +
      list.map((p, i) => `<option value="${esc(p.id)}"${i ? '' : ' selected'}>${esc(p.name)}</option>`).join('') + '</select></div><div class="dlg-btns"><button class="primary">OK</button><button class="plg-no">Cancel</button></div>';
    const close = openModal(box);
    const sel = box.querySelector('select');
    const done = (v) => { close(); resolve(v); };
    box.querySelector('.primary').onclick = () => done(sel.value);
    box.querySelector('.plg-no').onclick = () => done(null);
    sel.ondblclick = () => done(sel.value);
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(null); } else if (e.key === 'Enter' && !e.target.classList.contains('plg-no')) { e.preventDefault(); done(sel.value); }
    });
    sel.focus();
  });
}

// ---------------------------------------------------------------- Configuration > Emulators
const PLG_BODY = '<div class="plg"><div class="dlg-text">Tick the emulators you want and press Download. They come from altcom.cc and are not part of the program. Games are not included.</div>' +
  '<div class="plg-list"></div><div class="plg-state dlg-text">&nbsp;</div><div class="bar" style="visibility:hidden"><i></i></div>' +
  '<div class="ft-line plg-btns"><button type="button" class="plg-get">Download</button><span class="plg-sum" translate="no"></span><button type="button" class="plg-all">Select all</button><button type="button" class="plg-file">Install from file...</button></div></div>';

/** fills the page; a download goes on when the window is closed meanwhile */
function pluginsMount(host) {
  const q = (s) => host.querySelector(s);
  const ticked = new Set();
  let busy = false;
  const shown = () => pluginState.filter((p) => !p.hidden);
  const wanted = (p) => !(p.installed && p.ready) || p.update; // there is something to download
  const chosen = () => shown().filter((p) => ticked.has(p.id) && wanted(p));
  const state = (t) => { q('.plg-state').textContent = t || '\u00a0'; };
  const buttons = () => {
    const list = chosen();
    const parts = new Map();
    for (const p of list) {
      parts.set(p.id, p.size || 0);
      for (const id of p.requires) { const r = pluginState.find((x) => x.id === id); if (r && !r.installed) parts.set(id, r.size || 0); }
    }
    const mb = pluginMb([...parts.values()].reduce((a, b) => a + b, 0));
    q('.plg-sum').textContent = list.length ? list.length + (mb ? ' / ' + mb : '') : '';
    q('.plg-get').disabled = busy || !list.length;
    q('.plg-all').disabled = busy || !shown().some(wanted);
    q('.plg-file').disabled = busy;
    for (const b of host.querySelectorAll('.plg-list button')) b.disabled = busy;
    for (const c of host.querySelectorAll('.plg-row input')) c.disabled = busy || c.dataset.fixed === '1';
  };
  // the firmware of the emulator: every one has its own file, chosen by the user
  const biosRow = (p) => (b) => `<div class="plg-bios" data-id="${esc(p.id)}" data-bios="${esc(b.name)}"><span class="plg-bm" translate="no">${esc(b.machine)}</span><span class="plg-br" translate="no">${esc(b.rom)}</span>` +
    `<span class="plg-bf"${b.file ? ` translate="no" title="${esc(b.file)}"` : ''}>${b.file ? '\u2713 ' + esc(b.original) : p.machines ? `free ${p.noBios && p.noBios.names && p.noBios.names[b.id] || 'AROS'} instead` : b.needed ? 'not selected: some games need it' : 'not selected'}</span>` +
    `<button type="button" class="plg-bsel">Select...</button><button type="button" class="plg-bclr"${b.file ? '' : ' style="visibility:hidden"'}>Clear</button></div>`;
  const biosPart = (p) => {
    const model = p.machines ? `<div class="plg-bios" data-id="${esc(p.id)}"><span class="plg-bm">Model</span><select class="plg-model"><option value="auto">Automatic (by the name of the game)</option>` +
      p.machines.list.map((x) => `<option translate="no" value="${esc(x.id)}"${p.machine === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('') + '</select></div>' : '';
    return model + (p.biosFiles || []).map(biosRow(p)).join('');
  };
  const paint = () => {
    q('.plg-list').innerHTML = shown().map((p) => {
      const have = p.installed && p.ready, want = wanted(p);
      const exts = [...p.ext, ...p.menuExt.filter((x) => !p.ext.includes(x))];
      const status = have ? (p.update ? '<span class="plg-st">Update available</span>' : '<span class="plg-st">Installed</span>') + (p.startLabel ? `<button type="button" class="plg-run">${esc(p.startLabel)}</button>` : '') + '<button type="button">Remove</button>' : '';
      return `<div class="plg-item"><div class="plg-row${have ? ' on' : ''}" data-id="${esc(p.id)}"><label class="plg-info"><input type="checkbox"${!want || ticked.has(p.id) ? ' checked' : ''} data-fixed="${want ? 0 : 1}">` +
        `<span class="plg-txt"><b translate="no">${esc(p.name)}</b> <span class="plg-ver" translate="no">${esc(have ? p.installed : pluginMb(p.size))}</span>` +
        `<span class="s-hint" translate="no" title="${esc((p.license || '') + '\n' + (p.source || ''))}">${esc(exts.map((x) => '.' + x).join(' ') + (p.dosPrograms ? ' .exe .com (DOS)' : ''))}</span></span></label>${status}</div>${have ? biosPart(p) : ''}</div>`;
    }).join('');
    buttons();
  };
  const work = async (fn) => {
    if (busy) return;
    busy = true;
    state('');
    buttons();
    const off = api.onPluginProgress((s) => {
      q('.bar').style.visibility = '';
      q('.bar > i').style.width = s.total ? Math.min(100, (s.done / s.total) * 100) + '%' : '0';
      const p = pluginState.find((x) => x.id === s.id);
      if (p) state(p.name);
    });
    let r;
    try { r = await fn(); } catch (e) { r = { error: e.message }; } finally { off(); }
    await pluginsLoad(false);
    busy = false;
    q('.bar').style.visibility = 'hidden';
    state(r && r.error);
    paint();
  };
  q('.plg-list').onchange = (e) => {
    if (e.target.classList.contains('plg-model')) { api.pluginsMachine({ id: e.target.closest('.plg-bios').dataset.id, machine: e.target.value }).then((r) => { state(r.error); return pluginsLoad(false); }); return; }
    const id = e.target.closest('.plg-row').dataset.id;
    if (e.target.checked) ticked.add(id); else ticked.delete(id);
    buttons();
  };
  q('.plg-list').onclick = (e) => {
    const b = e.target.closest('button'), line = b && b.closest('.plg-bios');
    if (line) {
      const id = line.dataset.id, slot = pluginState.find((p) => p.id === id).biosFiles.find((x) => x.name === line.dataset.bios);
      const next = b.classList.contains('plg-bclr') ? api.pluginsBios({ id, name: slot.name, file: '' }).then(() => pluginsLoad(false)) : biosChoose(id, slot);
      next.then(paint);
    } else if (b && b.classList.contains('plg-run')) pluginRun(pluginState.find((p) => p.id === b.closest('.plg-row').dataset.id), '');
    else if (b) work(() => api.pluginsRemove({ id: b.closest('.plg-row').dataset.id }));
  };
  q('.plg-all').onclick = () => {
    const all = shown().filter(wanted), on = all.some((p) => !ticked.has(p.id));
    for (const p of all) if (on) ticked.add(p.id); else ticked.delete(p.id);
    paint();
  };
  q('.plg-get').onclick = () => work(async () => {
    const errors = [];
    for (const p of chosen()) { // one failure does not stop the others; what failed stays ticked
      const r = await api.pluginsInstall({ id: p.id });
      if (r.error) errors.push(p.name + ': ' + r.error); else ticked.delete(p.id);
    }
    return { error: errors.join('\n') };
  });
  q('.plg-file').onclick = () => work(async () => {
    const f = await api.openFileDialog({ title: 'Select the plugin (zip)', defaultPath: api.home });
    if (!f) return null;
    const r = await api.pluginsInstallFile({ file: f });
    return r.missing && r.missing.length ? { error: 'The plugin is installed, but it also needs: ' + r.missing.join(', ') } : r;
  });
  paint();
  pluginsLoad(true).then((r) => { if (busy) return; state(r.error); paint(); });
  return { paint };
}
