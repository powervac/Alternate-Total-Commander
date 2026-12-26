'use strict';
// Plugins (src/main/plugins.js): the page Configuration > Download additional software, Enter on a file of an emulator plugin, Files > Run in Emulator.
let pluginState = []; // what api.pluginsList returned last; the built-in list is enough to know the extensions
async function pluginsLoad(online) {
  const r = await api.pluginsList({ online: !!online });
  if (r.plugins) pluginState = r.plugins;
  return r;
}
const pluginsReady = pluginsLoad(false);
const pluginMb = (n) => (n ? (n / 1e6).toFixed(1) + ' MB' : '');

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

async function pluginRun(p, file) {
  const r = await api.pluginsRun({ id: p.id, file });
  if (r && r.error) msg(p.name, r.error);
}

/** the size of the download: the plugin and the parts it needs that are not here yet */
function pluginSize(p) {
  const need = [p, ...p.requires.map((id) => pluginState.find((x) => x.id === id)).filter((x) => x && !x.installed)];
  return need.reduce((n, x) => n + (x.size || 0), 0);
}

/** the emulator of a file is not here: offers to download it -> true when it can be used now */
async function pluginNeed(p, name) {
  if (p.installed && p.ready) return true;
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
  return d.value === 'yes' && pluginInstall(p);
}

/** which DOSBox starts a program: the fast one (a program of its own) when it is here, else the web version; go32 programs crash in the web version */
function pluginDos(go32) {
  const all = pluginState.filter((x) => x.dosPrograms), fast = all.find((x) => x.native);
  if (fast && go32) return fast;
  return [fast, ...all].find((x) => x && x.installed && x.ready) || fast || all[0];
}

/**
 * Enter on a file: false when no plugin is meant for it. getFile() -> { file } or { error }: a copy of a file from an archive or a server.
 * local = the path of a file on a disk: a DOS program (.exe, .com) starts in DOSBox, a Windows program as before
 */
async function pluginOpen(name, getFile, local) {
  await pluginsReady;
  const ext = splitExt(name)[1].toLowerCase();
  let p = ext && pluginState.find((x) => !x.hidden && x.ext.includes(ext));
  if (!p && local && (ext === 'exe' || ext === 'com')) {
    const dos = await api.pluginsIsDos({ file: local });
    if (dos) p = pluginDos(dos.go32);
  }
  if (!p) return false;
  if (!(await pluginNeed(p, name))) return true;
  const t = await getFile();
  if (t.error) msg(p.name, t.error);
  else await pluginRun(p, t.file);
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
  const fits = pluginState.filter((p) => !p.hidden && (it.isDir ? p.folders : p.ext.includes(ext) || p.menuExt.includes(ext)));
  if (!fits.length) return msg('Run in Emulator', 'No emulator knows this type of file.');
  const file = P.join(pan.dir, it.name);
  let p = fits[0];
  if (fits.length > 1) {
    const id = await pluginPick(fits, it.name);
    p = fits.find((x) => x.id === id);
  }
  if (p && (await pluginNeed(p, it.name))) await pluginRun(p, file);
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

// ---------------------------------------------------------------- Configuration > Download additional software
const PLG_BODY = '<div class="plg"><div class="dlg-text">Tick the emulators you want and press Download. They come from altcom.cc and are not part of the program. Games are not included.</div>' +
  '<div class="plg-list"></div><div class="plg-state dlg-text">&nbsp;</div><div class="bar" style="visibility:hidden"><i></i></div>' +
  '<div class="ft-line plg-btns"><button type="button" class="plg-get">Download</button><span class="plg-sum" translate="no"></span><button type="button" class="plg-all">Select all</button><button type="button" class="plg-file">Install from file...</button><button type="button" class="plg-bios">BIOS folder</button></div></div>';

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
    for (const b of host.querySelectorAll('.plg-row button')) b.disabled = busy;
    for (const c of host.querySelectorAll('.plg-row input')) c.disabled = busy || c.dataset.fixed === '1';
  };
  const paint = () => {
    q('.plg-list').innerHTML = shown().map((p) => {
      const have = p.installed && p.ready, want = wanted(p);
      const exts = p.ext.length ? p.ext : p.menuExt;
      const status = have ? (p.update ? '<span class="plg-st">Update available</span>' : '<span class="plg-st">Installed</span>') + '<button type="button">Remove</button>' : '';
      return `<div class="plg-row${have ? ' on' : ''}" data-id="${esc(p.id)}"><label class="plg-info"><input type="checkbox"${!want || ticked.has(p.id) ? ' checked' : ''} data-fixed="${want ? 0 : 1}">` +
        `<span class="plg-txt"><b translate="no">${esc(p.name)}</b> <span class="plg-ver" translate="no">${esc(have ? p.installed : pluginMb(p.size))}</span>` +
        `<span class="s-hint" translate="no" title="${esc((p.license || '') + '\n' + (p.source || ''))}">${esc(exts.map((x) => '.' + x).join(' ') + (p.dosPrograms ? ' .exe .com (DOS)' : ''))}</span></span></label>${status}</div>`;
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
    const id = e.target.closest('.plg-row').dataset.id;
    if (e.target.checked) ticked.add(id); else ticked.delete(id);
    buttons();
  };
  q('.plg-list').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) work(() => api.pluginsRemove({ id: b.closest('.plg-row').dataset.id }));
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
  q('.plg-bios').onclick = async () => { const r = await api.pluginsBios(); state(r.error); };
  paint();
  pluginsLoad(true).then((r) => { if (busy) return; state(r.error); paint(); });
  return { paint };
}
