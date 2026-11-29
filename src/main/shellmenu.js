'use strict';
// Windows: the context menu of Explorer (the shell menu: Open with, Send to, Scan with Defender, Share ... and everything that programs add) for the files of a panel.
// Electron has no call for it, so a small helper program of our own (shellmenu/ShellMenu.cs, the IContextMenu interfaces of the shell) shows it.
// It is compiled when the program is built. It stays alive between two menus, and start() is called early in the background.

const path = require('path');
const { spawn } = require('child_process');

/** the helper: part of the installed program; a run from the source folder compiles it when needed */
const helperPath = () => (__dirname.includes('app.asar') ? path.join(process.resourcesPath, 'ShellMenu.exe') : require('../../tools/make-shellmenu').build());

/** one menu as the helper reads it: x TAB y TAB file TAB file ... */
const request = (files, x, y) => [Math.round(x), Math.round(y), ...files.filter((f) => !/[\t\r\n]/.test(f))].join('\t') + '\n';

let proc = null;
let ready = null; // promise: the helper has started
let waiting = null; // resolver of the menu that is open
let buf = '';
let queue = Promise.resolve();

/** the line of the helper after a menu: rename = the user chose "Rename", which this program has to carry out */
const answer = (info) => (info.startsWith('error') ? { error: info } : { ok: true, info, rename: / verb=rename\b/i.test(info) });

function start() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  if (proc && ready) return ready;
  let exe;
  try { exe = helperPath(); } catch { return Promise.resolve(false); }
  buf = '';
  let onReady;
  ready = new Promise((r) => { onReady = r; });
  proc = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const mine = proc;
  const fail = (why) => { if (proc === mine) { proc = null; ready = null; } onReady(false); if (waiting) { const w = waiting; waiting = null; w({ error: why }); } };
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line === 'ready') onReady(true);
      else if (line.startsWith('done ') || line.startsWith('error ')) { if (waiting) { const w = waiting; waiting = null; w(line.startsWith('done ') ? answer(line.slice(5)) : { error: line.slice(6) }); } }
    }
  });
  let errText = '';
  proc.stderr.on('data', (d) => { errText += d; });
  proc.on('exit', () => fail(errText.trim().slice(0, 300) || 'The helper of the shell menu stopped'));
  proc.on('error', (e) => fail(e.message));
  return ready;
}

/** shows the shell menu of the files at the screen point (physical pixels); resolves when the menu is closed (and its command, if any, was started) */
function show(files, x, y) {
  const run = async () => {
    const ok = await start();
    if (!ok || !proc) return { error: 'The shell menu helper could not be started' };
    return new Promise((resolve) => {
      waiting = resolve;
      proc.stdin.write(request(files, x, y));
    });
  };
  queue = queue.then(run, run);
  return queue;
}

function stop() { try { if (proc) proc.kill(); } catch { /* ignore */ } proc = null; ready = null; }

module.exports = { start, show, stop, answer, request };
