'use strict';
// Configuration > Program folder: where the program and its data are; the program goes to another folder with everything it has (main: datafolder.js).
// Where the program is not one file (macOS, run from the sources) only the settings and data go.

const PF_BODY = '<div class="pf"><fieldset class="cfg-fs"><legend>Program folder</legend>' +
  '<div class="pf-row"><span>Program:</span><b class="pf-exe nm" translate="no"></b></div>' +
  '<div class="pf-row"><span>Settings and data:</span><b class="pf-data nm" translate="no"></b></div>' +
  '<div class="ft-line"><button type="button" class="pf-open">Open folder</button><button type="button" class="pf-move">Move to another folder...</button></div>' +
  '<div class="pf-ask" hidden><div class="pf-row"><span>New folder:</span><b class="pf-to nm" translate="no"></b></div>' +
  '<div class="dlg-text pf-what"></div>' +
  '<div class="ft-line"><button type="button" class="pf-go">Move and restart</button><button type="button" class="pf-no">Cancel</button></div></div>' +
  '<div class="pf-state dlg-text">&nbsp;</div></fieldset></div>';

function folderMount(host) {
  const q = (s) => host.querySelector(s);
  let at = {}, to = '';
  const say = (t) => { q('.pf-state').textContent = t ? tr(t) : '\u00a0'; };
  const ask = (on) => { q('.pf-ask').hidden = !on; q('.pf-move').disabled = on; };
  q('.pf-open').onclick = () => api.reveal(at.data);
  q('.pf-no').onclick = () => { ask(false); say(''); };
  q('.pf-move').onclick = async () => {
    const f = await api.openFileDialog({ folder: true, title: tr('Choose the new folder of the program'), defaultPath: P.dirname(at.exe) });
    if (!f) return;
    const r = await api.programCheck(f);
    say(r.error);
    if (r.error) return;
    to = f;
    q('.pf-to').textContent = f;
    q('.pf-what').textContent = tr(at.whole
      ? 'The program, its settings, passwords, names and databases go to this folder and are deleted from the old one. The program closes and opens again by itself, this can take a minute.'
      : 'The settings, passwords, names and databases go to this folder and are deleted from the old one. The program itself stays where it is; it closes and opens again by itself, this can take a minute.');
    ask(true);
  };
  q('.pf-go').onclick = async () => {
    q('.pf-go').disabled = true;
    say('The program closes and moves...');
    const r = await api.programMove(to);
    if (r.error) { say(r.error); q('.pf-go').disabled = false; ask(false); }
  };
  api.programFolder().then((r) => { at = r; q('.pf-exe').textContent = r.exe; q('.pf-data').textContent = r.data; ask(false); });
}
