'use strict';
// Torrents: Enter on a .torrent file (or Net > Open Magnet Link...) shows its files like a folder that can only be read. F3 / Enter on a film plays it while it is
// fetched, F5 downloads files. The main process does the work (src/main/torrent.js).
// Uses helpers from app.js (A, api, dialog, msg, withProgress, OKCANCEL) and nas.js (liveConns).

const isTorrent = (name) => /\.torrent$/i.test(name);
/** where a torrent was opened: id -> { dir, name }; Backspace at its top goes back there */
const torrentFrom = new Map();

/** what = { file } or { magnet }; from = the folder and the name of the .torrent when it lies in a folder of this computer */
async function openTorrent(p, what, from) {
  const r = await withProgress('Opening the torrent', (jobId) => api.torrentOpen({ jobId, ...what }));
  if (r.cancelled) return;
  if (r.error) return msg('Torrent', r.error);
  if (from) torrentFrom.set(r.id, from); else torrentFrom.delete(r.id);
  liveConns.set(r.id, { id: r.id, name: r.name, type: 'torrent', home: '/' });
  await p.loadRem({ id: r.id, name: r.name, type: 'torrent' }, '/');
  // the cursor on the film: the biggest video
  const film = p.view.reduce((best, x, i) => (!x.isDir && V_VIDEO[splitExt(x.name)[1].toLowerCase()] && (best < 0 || x.size > p.view[best].size) ? i : best), -1);
  if (film >= 0) p.setCursor(film);
}

async function openMagnet() {
  const p = A();
  const r = await dialog({ title: 'Open magnet link', text: 'Magnet link:', input: '', buttons: OKCANCEL });
  if (r.value !== 'ok' || !r.input.trim()) return;
  return openTorrent(p, { magnet: r.input.trim() });
}

/** how the film comes in, asked every second until the function that is returned is called */
function torrentWatch(id, path, show) {
  let on = true;
  (async () => {
    while (on) {
      const s = await api.torrentStatus({ id, path });
      if (on && !s.n) break; // closed
      if (on) show(s);
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();
  return () => { on = false; };
}
