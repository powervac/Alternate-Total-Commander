'use strict';
// Configuration > AI: the recognition of faces is allowed here. It is off until then; its files are not part of the program.
// Uses helpers from app.js (api, A, dialog) and plugins.js (pluginMb).

const AI_BODY = '<div class="ai"><fieldset class="cfg-fs"><legend>People on photos</legend>' +
  '<label class="ft-chk"><input type="checkbox" class="ai-on"> Allow the recognition of faces</label>' +
  '<div class="dlg-text">The program finds the same person on the photos of the folders you choose, and you give the names. Photos, faces and names stay on this computer: nothing is sent anywhere, and the settings sync leaves them out.</div>' +
  '<div class="ai-more" hidden><div class="ft-line"><button type="button" class="ai-get">Download</button><button type="button" class="ai-open">Open People...</button><button type="button" class="ai-del">Delete all data...</button></div>' +
  '<div class="ai-state dlg-text">&nbsp;</div><div class="bar" style="visibility:hidden"><i></i></div></div></fieldset></div>';

/** Commands > People... */
async function openPeople() {
  const s = await api.facesState();
  if (!s.on || !s.ready) return openConfig('ai');
  const p = A();
  return api.facesOpen({ dir: p.arc || p.rem ? '' : p.realDir(), panelIdx: p.idx });
}

/** fills the page; what is ticked here counts at once */
function aiMount(host, then) {
  const q = (s) => host.querySelector(s);
  let s = {}, error = '', sure = false;
  const paint = () => {
    q('.ai-on').checked = !!s.on;
    q('.ai-more').hidden = !s.on && !s.has;
    q('.ai-get').hidden = !s.on || s.ready;
    q('.ai-get').textContent = tr(s.loading ? 'Cancel' : 'Download');
    q('.ai-open').hidden = !s.on || !s.ready;
    q('.ai-del').disabled = !!s.loading;
    q('.ai-del').textContent = tr(sure ? 'Really delete?' : 'Delete all data...');
    q('.bar').style.visibility = s.loading ? '' : 'hidden';
    q('.ai-state').textContent = error ? tr(error) : sure ? tr('The names, the map of the faces and the downloaded files will be deleted. The photos stay.')
      : !s.on ? '\u00a0' : !s.ready ? tr(`The recognition needs ${pluginMb(s.size)} from altcom.cc, once.`)
        : s.photos ? tr(`In the map: ${fmtNum(s.photos)} photos, ${fmtNum(s.people)} people, ${fmtNum(s.named)} with a name`) : tr('Ready. Open People and add a folder with photos.');
  };
  const load = async (r) => { s = r || (await api.facesState()); paint(); };
  q('.ai-on').onchange = async (e) => { error = ''; sure = false; await load(await api.facesAllow(e.target.checked)); };
  q('.ai-get').onclick = async () => {
    if (s.loading) { api.facesCancel(); return; }
    error = '';
    s.loading = true;
    paint();
    const off = api.onFaces((m) => { if (m.stage === 'download') q('.bar > i').style.width = (m.done / m.total) * 100 + '%'; });
    const r = await api.facesDownload();
    off();
    error = r.error || '';
    await load();
  };
  q('.ai-open').onclick = then(openPeople);
  q('.ai-del').onclick = async () => { if (!sure) { sure = true; paint(); return; } sure = false; const r = await api.facesForget(); error = r.error || ''; await load(r.error ? null : r); };
  load();
}
