'use strict';
// Disk Usage Map, the side of the main process: the window (src/renderer/diskmap.html) and the process that reads the disks (diskmap-proc.js).
// The process stays for a while after the window was closed: opened again, the window shows the last map at once.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, ipcMain, utilityProcess, screen, app } = require('electron');

const KEEP = 10 * 60000;
const COMMANDS = ['start', 'stop', 'view', 'info', 'gone'];
let win = null, context = {}, child = null, count = 0, leave = null;
const waiting = new Map(); // number of the question -> resolve

function ask(q) {
  if (!child) {
    if (q.cmd !== 'start') return Promise.resolve({ none: true });
    // threads of its own: a scan must not hold up the file operations of the program
    const c = child = utilityProcess.fork(path.join(__dirname, 'diskmap-proc.js'), [], { serviceName: 'Disk Usage Map', env: { ...process.env, UV_THREADPOOL_SIZE: '16' } });
    c.on('message', ({ n, ...m }) => { const ok = waiting.get(n); waiting.delete(n); if (ok) ok(m); });
    c.on('exit', () => { if (child !== c) return; child = null; for (const ok of waiting.values()) ok({ none: true }); waiting.clear(); });
  }
  return new Promise((ok) => { waiting.set(++count, ok); child.postMessage({ ...q, n: count }); });
}
function end() { clearTimeout(leave); if (child) child.kill(); }

const boundsFile = () => path.join(app.getPath('userData'), 'diskmap-window.json');
function open(ctx) {
  context = ctx || {};
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  clearTimeout(leave);
  let b = { width: 1240, height: 800 };
  try { b = { ...b, ...JSON.parse(fs.readFileSync(boundsFile(), 'utf8')) }; } catch { /* the first time */ }
  const { max, ...at } = b;
  if (at.x !== undefined && !screen.getAllDisplays().some(({ workArea: a }) => at.x < a.x + a.width - 60 && at.x + at.width > a.x + 60 && at.y >= a.y - 10 && at.y < a.y + a.height - 60)) { delete at.x; delete at.y; }
  const w = win = new BrowserWindow({
    ...at, minWidth: 820, minHeight: 480, backgroundColor: '#f0f0f0', title: 'Disk Usage Map', icon: path.join(__dirname, '..', '..', 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  w.setMenu(null);
  if (max) w.maximize();
  w.loadFile(path.join(__dirname, '..', 'renderer', 'diskmap.html'));
  w.webContents.on('console-message', (_e, _l, m, l, src) => console.log('[diskmap]', m, src + ':' + l));
  w.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...w.getNormalBounds(), max: w.isMaximized() })); } catch { /* not important */ } });
  w.on('closed', () => { win = null; if (child) ask({ cmd: 'stop' }); leave = setTimeout(end, KEEP); });
}

ipcMain.handle('diskmap:open', (_e, ctx) => { open(ctx); return true; });
ipcMain.handle('diskmap:context', () => context);
ipcMain.handle('diskmap:ask', (_e, q) => (q && COMMANDS.includes(q.cmd) ? ask(q) : { error: 'unknown' }));
app.on('before-quit', () => { if (win && !win.isDestroyed()) win.close(); end(); });
