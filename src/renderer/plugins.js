'use strict';
// Plugins (src/main/plugins.js): the window Configuration > Plugins, Enter on a file of an emulator plugin, Files > Run in Emulator.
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
  box.innerHTML = `<div class="dlg-title">Download the plugin</div><div class="dlg-body"><div class="dlg-text">${esc(p.name)}</div><div class="bar"><i></i></div></div>`;
  const close = openModal(box);
  const off = api.onPluginProgress((s) => { const b = box.querySelector('.bar > i'); if (b && s.total) b.style.width = Math.min(100, (s.done / s.total) * 100) + '%'; });
  let r;
  try { r = await api.pluginsInstall({ id: p.id }); } finally { off(); close(); }
  await pluginsLoad(false);
  if (r.error) { await msg('Plugins', r.error); return false; }
  return true;
}

async function pluginRun(p, file) {
  const r = await api.pluginsRun({ id: p.id, file });
  if (r && r.error) msg(p.name, r.error);
}

/** installs the plugin first when the user agrees -> true when it can be used */
async function pluginNeed(p) {
  if (p.installed && p.ready) return true;
  const d = await dialog({
    title: p.name,
    text: 'This file is opened by an emulator that is a plugin. Download it from altcom.cc now?',
    buttons: [{ label: 'Download', value: 'yes', primary: true }, { label: 'Cancel', value: 'no', cancel: true }],
  });
  return d.value === 'yes' && pluginInstall(p);
}

/**
 * Enter on a file: false when no plugin is meant for it. getFile() -> { file } or { error }: a copy of a file from an archive or a server.
 * local = the path of a file on a disk: a DOS program (.exe, .com) starts in DOSBox, a Windows program as before
 */
async function pluginOpen(name, getFile, local) {
  await pluginsReady;
  const ext = splitExt(name)[1].toLowerCase();
  let p = ext && pluginState.find((x) => !x.hidden && x.ext.includes(ext));
  if (!p && local && (ext === 'exe' || ext === 'com') && (await api.pluginsIsDos({ file: local }))) p = pluginState.find((x) => x.dosPrograms);
  if (!p) return false;
  if (!(await pluginNeed(p))) return true;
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
  if (p && (await pluginNeed(p))) await pluginRun(p, file);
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

// ---------------------------------------------------------------- Configuration > Plugins (emulators)...
async function openPlugins() {
  if (modalCount > 0) return;
  const box = document.createElement('div');
  box.className = 'dlg plg';
  box.innerHTML = '<div class="dlg-title">Plugins</div><div class="dlg-body"><div class="dlg-text">Emulators are not part of the program: each one is downloaded from altcom.cc when you need it. Games are not included.</div>' +
    '<div class="plg-list"></div><div class="plg-state dlg-text">&nbsp;</div><div class="bar" style="visibility:hidden"><i></i></div></div>' +
    '<div class="dlg-btns"><button class="plg-file">Install from file...</button><button class="plg-bios">BIOS folder</button><button class="plg-close primary">Close</button></div>';
  const q = (s) => box.querySelector(s);
  const close = openModal(box);
  let busy = false, open = true;
  const state = (t) => { if (open) q('.plg-state').textContent = t || '\u00a0'; };
  const paint = () => {
    if (!open) return;
    q('.plg-list').innerHTML = pluginState.filter((p) => !p.hidden).map((p) => {
      const act = p.installed && p.ready ? (p.update ? '<button data-do="get">Update</button>' : '') + '<button data-do="del">Remove</button>' : '<button data-do="get">Download</button>';
      const exts = p.ext.length ? p.ext : p.menuExt;
      return `<div class="plg-row${p.installed ? ' on' : ''}" data-id="${esc(p.id)}"><div class="plg-info"><b>${esc(p.name)}</b> <span class="plg-ver">${esc(p.installed || p.latest || '')} ${esc(p.installed ? '' : pluginMb(p.size))}</span>` +
        `<div class="s-hint" title="${esc((p.license || '') + '\n' + (p.source || ''))}">${esc(exts.map((x) => '.' + x).join(' '))}</div></div>${act}</div>`;
    }).join('');
    for (const b of box.querySelectorAll('.plg-list button')) b.disabled = busy;
    q('.plg-file').disabled = busy;
  };
  const work = async (fn) => {
    if (busy) return;
    busy = true;
    state('');
    paint();
    const r = await fn();
    await pluginsLoad(false);
    busy = false;
    if (open) q('.bar').style.visibility = 'hidden';
    state(r && r.error);
    paint();
  };
  const off = api.onPluginProgress((s) => {
    if (!open) return;
    q('.bar').style.visibility = '';
    q('.bar > i').style.width = s.total ? Math.min(100, (s.done / s.total) * 100) + '%' : '0';
  });
  const shut = () => { open = false; off(); close(); };
  q('.plg-list').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = b.closest('.plg-row').dataset.id;
    work(() => (b.dataset.do === 'get' ? api.pluginsInstall({ id }) : api.pluginsRemove({ id })));
  };
  q('.plg-file').onclick = () => work(async () => {
    const f = await api.openFileDialog({ title: 'Select the plugin (zip)', defaultPath: api.home });
    if (!f) return null;
    const r = await api.pluginsInstallFile({ file: f });
    return r.missing && r.missing.length ? { error: 'The plugin is installed, but it also needs: ' + r.missing.join(', ') } : r;
  });
  q('.plg-bios').onclick = async () => { const r = await api.pluginsBios(); state(r.error); };
  q('.plg-close').onclick = shut;
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); shut(); } });
  paint();
  q('.plg-close').focus();
  const r = await pluginsLoad(true);
  state(r.error);
  paint();
}
