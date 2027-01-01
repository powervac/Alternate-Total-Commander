const { app, BrowserWindow, ipcMain, shell, Menu, dialog, clipboard, protocol } = require('electron');
// Windows answers "UNKNOWN: unknown error, read" for a file of a cloud folder (Dropbox, OneDrive) that is "online only" while the sync
// program does not run. Every error text that goes to the window is rewritten to say what is going on.
const CLOUD_ONLY_RE = /UNKNOWN: unknown error, \w+/;
const CLOUD_ONLY_HINT = 'this file is only in the cloud (Dropbox / OneDrive "online only") and cannot be downloaded now. Start the Dropbox app and wait until it is ready, or choose "Always keep on this device" for the file in Explorer, then try again';
function cloudErr(v) {
  if (typeof v === 'string') return CLOUD_ONLY_RE.test(v) ? v.replace(CLOUD_ONLY_RE, CLOUD_ONLY_HINT) : v;
  if (v && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v)) {
    if (typeof v.error === 'string') v.error = cloudErr(v.error);
    if (Array.isArray(v.errors)) v.errors = v.errors.map(cloudErr);
  }
  return v;
}
{
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, async (...a) => cloudErr(await fn(...a)));
}
const pluginrun = require('./pluginrun');
pluginrun.registerScheme(protocol); // emu:// for the windows of the emulators (before the app is ready)
const path = require('path');
const { throttle } = require('./progress');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const { spawn } = require('child_process');
const sevenzip = require('./sevenzip');
const volumes = require('./volumes');

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
if (process.platform === 'linux' && process.env.APPIMAGE) require('electron').app.commandLine.appendSwitch('no-sandbox'); // an AppImage cannot have the setuid sandbox helper (Ubuntu 24 also restricts user namespaces)

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 700,
    minHeight: 400,
    backgroundColor: '#ffffff',
    title: 'Alternate Commander',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'), // window icon (Windows/Linux); macOS uses the app bundle icon
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: false,
    },
  });
  win.webContents.on('console-message', (_e, lvl, m, l, src) => console.log('[renderer]', m, src + ':' + l));
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.on('closed', () => app.quit()); // the program ends with its main window: Find Files, People and its hidden page, the Disk Usage Map and the emulators go, too

  // Electron has no right-click menu of its own: give every text field and every selected text the usual Cut / Copy / Paste
  win.webContents.on('context-menu', (_e, params) => {
    if (process.env.COMMANDER_DEBUG) console.log('[main] context-menu: editable=' + params.isEditable + ' selection=' + JSON.stringify(params.selectionText));
    if (!params.isEditable && !params.selectionText) return;
    const tpl = params.isEditable
      ? [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]
      : [{ role: 'copy' }];
    Menu.buildFromTemplate(tpl).popup({ window: win });
  });

  // dev helpers: COMMANDER_SHOT=<png path> takes a screenshot and quits;
  // COMMANDER_SCRIPT=<js file> is executed in the page before the shot.
  if (process.env.COMMANDER_SHOT) {
    win.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1200));
      if (process.env.COMMANDER_SCRIPT) {
        try {
          await win.webContents.executeJavaScript(fs.readFileSync(process.env.COMMANDER_SCRIPT, 'utf8'));
        } catch (e) {
          console.error('script error', e);
        }
        await new Promise((r) => setTimeout(r, 800));
      }
      if (process.env.COMMANDER_RIGHTCLICK) { const [x, y] = process.env.COMMANDER_RIGHTCLICK.split(',').map(Number); win.webContents.focus(); win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 }); await new Promise((r) => setTimeout(r, 600)); }
      // test helper: COMMANDER_KEYS="ctrl+a,ctrl+c,x" sends real key events, then COMMANDER_SCRIPT2 runs in the page
      if (process.env.COMMANDER_KEYS) {
        win.webContents.focus();
        for (const spec of process.env.COMMANDER_KEYS.split(',')) {
          const parts = spec.trim().split('+');
          const keyCode = parts.pop().toUpperCase();
          const modifiers = parts.map((m) => m.toLowerCase());
          win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
          if (keyCode.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
          win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
          await new Promise((r) => setTimeout(r, 200));
        }
        if (process.env.COMMANDER_SCRIPT2) {
          try { await win.webContents.executeJavaScript(fs.readFileSync(process.env.COMMANDER_SCRIPT2, 'utf8')); } catch (e) { console.error('script2 error', e); }
          await new Promise((r) => setTimeout(r, 300));
        }
      }
      win.show(); win.focus(); await new Promise((r) => setTimeout(r, 500));
      let n = 0;
      for (const pw of popupWins) { // dialog windows (dlgwin.js): COMMANDER_SHOT-dlg1.png ...
        try { const pi = await pw.webContents.capturePage(); fs.writeFileSync(process.env.COMMANDER_SHOT.replace(/\.png$/i, '') + '-dlg' + (++n) + '.png', pi.toPNG()); console.log('dialog window captured', pi.getSize()); } catch { /* gone */ }
      }
      const img = await win.webContents.capturePage();
      console.log('captured', img.getSize());
      fs.writeFileSync(process.env.COMMANDER_SHOT, img.toPNG());
      app.quit();
    });
  }
  if (process.env.COMMANDER_DEV) win.webContents.openDevTools({ mode: 'detach' });
}

// ---------------------------------------------------------------- dialogs in windows of their own (renderer/dlgwin.js opens them with window.open)
// A dialog window belongs to the window it was opened from (it always lies above it), has no menu and can be moved anywhere on the screen (also out of the program window).
// Without `parent` a click on the program window hid the dialog behind it, and the program, which waits for the dialog, seemed to ignore every key.
// Not `modal`: the program window could not be minimized while files are copied; keys and clicks go to the dialog instead (renderer/dlgwin.js).
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ frameName }) => {
    if (!String(frameName).startsWith('cmdr-dialog')) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: BrowserWindow.fromWebContents(contents) || undefined,
        resizable: true,
        show: true,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        useContentSize: false,
        autoHideMenuBar: true,
        backgroundColor: '#f0f0f0',
        icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
      },
    };
  });
  contents.on('did-create-window', (child) => {
    child.setMenu(null);
    popupWins.add(child);
    child.on('will-resize', () => { if (!child.isDestroyed()) child.webContents.send('win:byUser'); }); // only when the user drags the edge (Windows, macOS)
    child.on('closed', () => popupWins.delete(child));
  });
});
// dragging files out of a panel into Explorer / Finder / any other program
let dragIcon = null;
ipcMain.on('drag:start', (e, files) => {
  try {
    files = (Array.isArray(files) ? files : []).filter((f) => typeof f === 'string' && path.isAbsolute(f) && fs.existsSync(f)).slice(0, 5000);
    if (!files.length) return;
    if (!dragIcon) dragIcon = require('electron').nativeImage.createFromPath(path.join(__dirname, '..', '..', 'build', 'icon.png')).resize({ width: 32, height: 32 });
    e.sender.startDrag({ file: files[0], files, icon: dragIcon });
  } catch (err) { console.error('drag out', err.message); }
});
// ---------------------------------------------------------------- developer mode: a window with the detailed log of operations (sync, updates, archives)
// About > "Developer mode". dlog() writes a line there (and opens the window when it is not open); passwords are never written.
let devMode = false;
let devWin = null;
const devBuf = [];
function openDevLog() {
  if (devWin && !devWin.isDestroyed()) return;
  devWin = new BrowserWindow({ width: 920, height: 520, show: false, title: 'Developer log', autoHideMenuBar: true, backgroundColor: '#1e1e1e', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  devWin.setMenu(null);
  devWin.loadFile(path.join(__dirname, '..', 'renderer', 'devlog.html'));
  devWin.once('ready-to-show', () => { if (devWin && !devWin.isDestroyed()) devWin.showInactive(); });
  const w = devWin;
  w.on('closed', () => { if (devWin === w) devWin = null; });
}
function dlog(tag, text) {
  if (!devMode) return;
  const line = `${new Date().toLocaleTimeString()}  [${tag}] ${String(text)}`;
  devBuf.push(line);
  if (devBuf.length > 3000) devBuf.shift();
  openDevLog();
  if (devWin && !devWin.isDestroyed() && !devWin.webContents.isLoading()) devWin.webContents.send('dev:line', line);
}
global.devlog = dlog; // the modules (settingsync.js, sevenzip.js) use it when it exists
ipcMain.handle('dev:set', (_e, on) => { devMode = !!on; if (devMode) dlog('dev', `Developer mode is on: ${app.getName()} ${app.getVersion()} | ${process.platform} ${process.arch} | electron ${process.versions.electron} | safeStorage ${sysStorage.isEncryptionAvailable() ? 'available' : 'NOT available (the key file of the program is used)'}${process.env.APPIMAGE ? ' | AppImage ' + process.env.APPIMAGE : ''}`); else if (devWin && !devWin.isDestroyed()) devWin.close(); return devMode; });
ipcMain.on('dev:log', (_e, tag, text) => dlog('ui:' + String(tag).slice(0, 20), String(text).slice(0, 6000)));
ipcMain.handle('dev:buffer', () => devBuf.slice());
// dev helper for the pictures of the README: COMMANDER_SHOTS_DIR=<folder> lets a test script save the picture of the window at any moment (api.debugShot(name))
if (process.env.COMMANDER_SHOTS_DIR) {
  ipcMain.handle('debug:shot', async (e, name) => {
    const bw = BrowserWindow.fromWebContents(e.sender);
    if (!bw) return false;
    const img = await bw.webContents.capturePage();
    fs.mkdirSync(process.env.COMMANDER_SHOTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.COMMANDER_SHOTS_DIR, String(name).replace(/[^\w.-]/g, '_') + '.png'), img.toPNG());
    return true;
  });
}
const popupWins = new Set();
const fitted = new WeakSet();
ipcMain.handle('win:fit', (e, { w, h }) => {
  const bw = BrowserWindow.fromWebContents(e.sender);
  if (!bw || bw.isDestroyed()) return false;
  const wa = require('electron').screen.getDisplayMatching(bw.getBounds()).workArea;
  w = Math.max(160, Math.min(Math.round(w), wa.width - 20));
  h = Math.max(80, Math.min(Math.round(h), wa.height - 40));
  bw.setMinimumSize(0, 0);
  bw.setContentSize(w, h);
  { const [ow, oh] = bw.getSize(), [cw, ch] = bw.getContentSize(); const mw = Math.max(100, w + ow - cw), mh = Math.max(60, h + oh - ch); bw.setMinimumSize(mw, mh); if (process.env.COMMANDER_DEBUG_FIT) console.log('[fit] min', mw, mh, 'size', bw.getSize().join('x')); } // the window can be made bigger but not smaller than its dialog (nothing gets cut off)
  if (process.env.COMMANDER_DEBUG_FIT) console.log('[fit] asked', w + 'x' + h, '-> content', bw.getContentSize().join('x'), '| scale', require('electron').screen.getDisplayMatching(bw.getBounds()).scaleFactor);
  if (!fitted.has(bw)) { // first time: in the middle of the window it belongs to
    fitted.add(bw);
    const par = bw.getParentWindow();
    const pb = par ? par.getBounds() : wa;
    const b = bw.getBounds();
    bw.setPosition(Math.round(pb.x + (pb.width - b.width) / 2), Math.round(pb.y + Math.max(20, (pb.height - b.height) / 3)));
  }
  return true;
});

// ---------------------------------------------------------------- Find Files: a window of its own (like in Total Commander it can be taken out of the main window)
let findWin = null;
let findCtx = null;
const findBoundsFile = () => path.join(app.getPath('userData'), 'find-window.json');
function openFindWindow(ctx) {
  findCtx = ctx;
  if (findWin && !findWin.isDestroyed()) {
    findWin.webContents.send('find:context', ctx);
    if (findWin.isMinimized()) findWin.restore();
    findWin.show();
    findWin.focus();
    return;
  }
  let b = { width: 940, height: 740 };
  try { b = { ...b, ...JSON.parse(fs.readFileSync(findBoundsFile(), 'utf8')) }; } catch { /* the first time */ }
  // where it was last time, when that place still exists on a screen
  const { screen } = require('electron');
  if (b.x !== undefined && !screen.getAllDisplays().some((d) => b.x < d.bounds.x + d.bounds.width - 60 && b.x + b.width > d.bounds.x + 60 && b.y >= d.bounds.y - 10 && b.y < d.bounds.y + d.bounds.height - 60)) { delete b.x; delete b.y; }
  findWin = new BrowserWindow({
    ...b,
    width: Math.max(b.width || 0, 780),
    height: 420, // the form alone; it asks for its exact height
    resizable: true,
    minWidth: 780, // narrower than this the rows of the form do not fit
    minHeight: 240,
    backgroundColor: '#f0f0f0',
    title: 'Find Files',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  findWin.setMenu(null);
  findWin.loadFile(path.join(__dirname, '..', 'renderer', 'find.html'));
  findWin.webContents.on('console-message', (_e, lvl, m, l, src) => console.log('[find]', m, src + ':' + l));
  // dev helper like COMMANDER_SCRIPT: COMMANDER_FIND_SCRIPT runs in the Find Files window, COMMANDER_FIND_SHOT saves its picture
  if (process.env.COMMANDER_FIND_SCRIPT) {
    findWin.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1200));
      try { await findWin.webContents.executeJavaScript(fs.readFileSync(process.env.COMMANDER_FIND_SCRIPT, 'utf8')); } catch (e) { console.error('find script error', e); }
      if (process.env.COMMANDER_FIND_SHOT && findWin && !findWin.isDestroyed()) {
        const img = await findWin.webContents.capturePage();
        fs.writeFileSync(process.env.COMMANDER_FIND_SHOT, img.toPNG());
        console.log('find window captured', img.getSize());
      }
    });
  }
  const w = findWin;
  if (b.tall > 400) findTall = b.tall;
  w.on('close', () => { try { if (!w.isMinimized() && !w.isMaximized()) { const ch = w.getContentSize()[1]; if (ch > 520) findTall = ch; fs.writeFileSync(findBoundsFile(), JSON.stringify({ ...w.getBounds(), tall: findTall })); } } catch { /* not important */ } });
  w.on('closed', () => { if (findWin === w) findWin = null; });
}
ipcMain.handle('find:open', (_e, ctx) => { openFindWindow(ctx || {}); return true; });
ipcMain.handle('find:context', () => findCtx);
// like Total Commander: the window is only as high as the form until a search starts, then the list of results appears under it
let findTall = 700; // the height with the results (remembered with the place of the window)
ipcMain.handle('find:size', (_e, { compact, height } = {}) => {
  const w = findWin;
  if (!w || w.isDestroyed() || w.isMaximized() || w.isMinimized()) return false;
  const [cw, ch] = w.getContentSize();
  const { screen } = require('electron');
  const wa = screen.getDisplayMatching(w.getBounds()).workArea;
  if (compact) {
    if (ch > height + 120 && w.hadForm) findTall = ch; // (not the height a new window starts with)
    w.hadForm = true;
    w.setContentSize(cw, Math.min(Math.round(height), wa.height - 40));
  } else if (ch < findTall - 20) {
    w.setContentSize(cw, Math.min(findTall, wa.height - 40));
    const b = w.getBounds();
    if (b.y + b.height > wa.y + wa.height) w.setPosition(b.x, Math.max(wa.y, wa.y + wa.height - b.height));
  }
  return true;
});
// what the Find Files window wants from the main window (go to a file, put the results into a panel, view / edit a file)
ipcMain.handle('find:action', (_e, action) => {
  if (!win || win.isDestroyed()) return false;
  win.webContents.send('find:action', action);
  if (action && action.type !== 'view' && action.type !== 'edit') { if (win.isMinimized()) win.restore(); win.focus(); } // go to file / feed: the main window comes forward
  else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  return true;
});
app.on('before-quit', () => { if (findWin && !findWin.isDestroyed()) findWin.close(); });
require('./diskmapwin'); // Disk Usage Map: its window, its IPC (diskmap:*) and its process
const faces = require('./faces'); // People: the recognition of faces, its window and its IPC (faces:*)

// a stray network error (SSH, NAS, ffmpeg pipes ...) must never pop up Electron's "JavaScript error in the main process" box
process.on('uncaughtException', (err) => {
  console.error('[main] uncaught exception:', err && err.stack ? err.stack : err);
});

const datafolder = require('./datafolder');
let dataBase = ''; // the usual place of the data; they may lie somewhere else (datafolder.js, follow)
const PORTABLE = process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE && !process.env.COMMANDER_USER_DATA ? process.env.PORTABLE_EXECUTABLE_FILE : '';
/** what goes to another folder (Configuration > Program folder): the data, and the program itself where it is one file */
const placeNow = () => ({ exe: PORTABLE || (process.platform === 'linux' && process.env.APPIMAGE) || null, data: app.getPath('userData') });
/** starts a program with a task for it. (The names of the running portable copy are not for the next one) */
function startWith(exe, task) {
  const env = { ...process.env, ...task };
  for (const k of Object.keys(env)) if (/^(PORTABLE_EXECUTABLE_|APPIMAGE$|APPDIR$)/.test(k)) delete env[k];
  spawn(exe || process.execPath, exe ? [] : process.argv.slice(1), { detached: true, stdio: 'ignore', env, cwd: exe ? path.dirname(exe) : process.cwd() }).unref();
}
const taskOf = (name) => { const v = process.env[name]; delete process.env[name]; try { return v ? JSON.parse(v) : null; } catch { return null; } };
const moveTask = taskOf('COMMANDER_MOVE');
let movedTask = taskOf('COMMANDER_MOVED'), moveError = '', dataMissing = '';
// the data are next to the program (Commander-data), also when it runs from its sources: nothing is written elsewhere
try {
  const { dataFolder, takeOver, ended, copyTo } = datafolder;
  const data = dataFolder({ packaged: app.isPackaged, given: app.commandLine.hasSwitch('user-data-dir'), source: path.join(__dirname, '..', '..') });
  if (data) takeOver(data, app.getPath('userData'));
  dataBase = data || app.getPath('userData');
  const now = datafolder.follow(dataBase);
  dataMissing = now.missing || '';
  if (data || now.data !== dataBase) app.setPath('userData', now.data);
  if (moveTask && !dataMissing) {
    if (!ended(moveTask.pid)) app.exit(0); // it did not close: it goes on, nothing was touched
    else {
      try {
        const old = placeNow(), to = copyTo({ ...old, to: moveTask.to });
        if (!PORTABLE) datafolder.point(dataBase, to.data); // (the data of the portable exe are always next to it)
        if (old.exe) { startWith(to.exe, { COMMANDER_MOVED: JSON.stringify(old) }); app.exit(0); } else { app.setPath('userData', to.data); movedTask = old; }
      } catch (err) { moveError = err.message; }
    }
  }
} catch (err) { console.error('[main] the data folder:', err.message); /* keep the default */ }

// One running program per settings folder: a second copy would write the same files and settings would get lost. It shows the first one instead.
// (A copy with another --user-data-dir is a different program here and starts normally.)
const firstCopy = app.requestSingleInstanceLock();
let movedData = datafolder.movedFrom(app.getPath('userData')); // the page corrects the saved paths (preload.js)
app.whenReady().then(async () => {
  if (moveError) dialog.showErrorBox('Alternate Commander', 'The program stays where it was. ' + moveError);
  if (dataMissing) dialog.showErrorBox('Alternate Commander', `The folder with the settings is not there: ${dataMissing}\n\nThe program starts without them. Connect the disk and start it again.`);
  if (!movedTask) return;
  // shortcuts to the old exe lead to the new one
  const from = movedData, { exe } = placeNow(), links = !PORTABLE ? [] : [app.getPath('desktop'), path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs'), path.join(app.getPath('appData'), 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')];
  for (const dir of links) {
    for (const n of await fsp.readdir(dir).catch(() => [])) {
      if (!/\.lnk$/i.test(n)) continue;
      const f = path.join(dir, n);
      try { if (shell.readShortcutLink(f).target.toLowerCase() === movedTask.exe.toLowerCase()) shell.writeShortcutLink(f, 'update', { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0 }); } catch { /* not a shortcut that can be read */ }
    }
  }
  await datafolder.removeOld(movedTask, app.getPath('userData'), from).catch((err) => console.error('[main] the old folder:', err.message));
});
ipcMain.on('program:moved', (e) => { e.returnValue = movedData && { from: movedData, to: app.getPath('userData') }; });
ipcMain.on('program:corrected', () => { movedData = ''; setTimeout(() => datafolder.forget(app.getPath('userData')), 10000); }); // (the page writes its storage with a delay)
ipcMain.handle('program:folder', () => { const { exe, data } = placeNow(); return { exe: exe || (app.isPackaged ? process.execPath : path.join(__dirname, '..', '..')), data, whole: !!exe }; });
const mayMove = (to) => { try { return datafolder.whyNot({ ...placeNow(), to }); } catch (err) { return err.message; } };
ipcMain.handle('program:check', (_e, to) => ({ error: mayMove(to) }));
ipcMain.handle('program:move', (_e, to) => {
  const error = mayMove(to);
  if (error) return { error };
  startWith(placeNow().exe, { COMMANDER_MOVE: JSON.stringify({ to, pid: process.pid }) });
  setTimeout(() => app.quit(), 300);
  return { ok: true };
});
if (!firstCopy) app.exit(0);
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return createWindow(); // (an emulator stayed open: its question about the changes was cancelled)
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

// An AppImage has no installer that would register an icon and a menu entry: the program does it itself at start (the dock and the launcher then show the real icon, not a gear)
const DESKTOP_ID = 'alternate-total-commander';
if (process.platform === 'linux') app.setDesktopName(DESKTOP_ID + '.desktop');
function integrateLinux() {
  if (process.platform !== 'linux' || !process.env.APPIMAGE) return;
  try {
    const home = os.homedir();
    const iconDir = path.join(home, '.local', 'share', 'icons', 'hicolor', '256x256', 'apps');
    fs.mkdirSync(iconDir, { recursive: true });
    const icon = path.join(iconDir, DESKTOP_ID + '.png');
    const src = path.join(__dirname, '..', '..', 'build', 'icon.png');
    if (!fs.existsSync(icon) || fs.statSync(icon).size !== fs.statSync(src).size) fs.copyFileSync(src, icon);
    const apps = path.join(home, '.local', 'share', 'applications');
    fs.mkdirSync(apps, { recursive: true });
    const file = path.join(apps, DESKTOP_ID + '.desktop');
    const body = `[Desktop Entry]
Type=Application
Name=Alternate Commander
Comment=Two-panel file manager
Exec="${process.env.APPIMAGE}" %U
Icon=${icon}
Terminal=false
Categories=Utility;FileManager;
StartupWMClass=${app.getName()}
`;
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== body) fs.writeFileSync(file, body);
  } catch { /* the integration is only decoration */ }
}

app.whenReady().then(() => {
  integrateLinux();
  pluginrun.handleProtocol(protocol, plugins);
  // running from source on a Mac: show our icon in the Dock instead of the Electron one
  if (isMac && app.dock && !app.isPackaged) {
    try { app.dock.setIcon(path.join(__dirname, '..', '..', 'build', 'icon.png')); } catch { /* no icon: fine */ }
  }
  if (isMac) {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' },
      {
        // the standard Edit menu, but Select All must not grab Cmd+A: in the file panels it selects all files
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'delete' },
          { role: 'selectAll', registerAccelerator: false },
        ],
      },
      // no "Close" item here: Cmd+W must reach the page (close tab)
      // minimize without Cmd+M: that key opens Multi-Rename
      { label: 'Window', submenu: [{ label: 'Minimize', click: () => win && win.minimize() }, { role: 'zoom' }] },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- helpers

const fold = (p) => (isWin || isMac ? path.resolve(p).toLowerCase() : path.resolve(p));
const samePath = (a, b) => fold(a) === fold(b);
function isInside(child, parent) {
  const rel = path.relative(fold(parent), fold(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
async function exists(p) {
  try {
    await fsp.lstat(p);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- listing

ipcMain.handle('fs:list', async (_e, dir) => {
  try {
    const dirents = await fsp.readdir(dir, { withFileTypes: true });
    const items = (
      await Promise.all(
        dirents.map(async (d) => {
          const full = path.join(dir, d.name);
          try {
            const st = await fsp.stat(full);
            return {
              name: d.name,
              isDir: st.isDirectory(),
              size: st.isDirectory() ? -1 : st.size,
              mtime: st.mtimeMs,
              ro: !(st.mode & 0o200),
              hidden: d.name.startsWith('.'),
              ...(isWin ? {} : { mode: st.mode & 0o777 }),
              link: d.isSymbolicLink(),
            };
          } catch {
            try {
              const st = await fsp.lstat(full); // broken symlink etc.
              return { name: d.name, isDir: false, size: st.size, mtime: st.mtimeMs, ro: false, hidden: d.name.startsWith('.'), link: true };
            } catch {
              return null;
            }
          }
        })
      )
    ).filter(Boolean);
    return { dir: path.resolve(dir), items };
  } catch (err) {
    return { error: err.errno === FVE_LOCKED ? 'The disk is locked by BitLocker. Choose it in the drive list to unlock it.' : err.message };
  }
});

ipcMain.handle('fs:space', async (_e, dir) => {
  try {
    const s = await fsp.statfs(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
});

ipcMain.handle('fs:stat', async (_e, p) => {
  try {
    const st = await fsp.stat(p);
    return { exists: true, isDir: st.isDirectory() };
  } catch {
    return { exists: false, isDir: false };
  }
});

/** standard user folders for the drive list (Alt+F1 / Alt+F2) */
// WSL (Windows): every installed Linux distribution is a network-like folder \\wsl$\<name>; its users' home folders are listed too.
// Filled in the background (`wsl -l -q` can take a moment, it may even start the WSL service), shown by the next drive list.
let wslPlaces = [];
function refreshWsl() {
  if (!isWin) return;
  require('child_process').execFile('wsl.exe', ['-l', '-q'], { timeout: 6000, windowsHide: true, encoding: 'buffer' }, async (err, stdout) => {
    if (err || !stdout) return;
    const names = Buffer.from(stdout).toString('utf16le').replace(/^\uFEFF/, '').split(/\r?\n/).map((s) => s.replace(/\u0000/g, '').trim()).filter((s) => s && !/^docker-desktop/i.test(s));
    const list = [];
    for (const n of names) {
      const root = `\\\\wsl$\\${n}`;
      try {
        for (const d of await fsp.readdir(`${root}\\home`, { withFileTypes: true })) if (d.isDirectory()) list.push({ label: `WSL: ${n} (${d.name})`, path: `${root}\\home\\${d.name}` });
      } catch { /* no /home or the distribution is not reachable now */ }
      list.push({ label: `WSL: ${n}`, path: root });
    }
    wslPlaces = list;
  });
}
app.whenReady().then(refreshWsl);

ipcMain.handle('places:list', async () => {
  refreshWsl();
  const found = [];
  const add = (label, p) => { if (p) found.push({ label, path: p }); }; // checked together at the end, each with a time limit
  add('Home', os.homedir());
  for (const [label, key] of [['Desktop', 'desktop'], ['Documents', 'documents'], ['Downloads', 'downloads'], ['Pictures', 'pictures'], ['Music', 'music'], ['Videos', 'videos']]) {
    try {
      add(label, app.getPath(key));
    } catch {}
  }
  // Dropbox: the desktop client records its folders in info.json
  const infoFiles = isWin
    ? [path.join(process.env.LOCALAPPDATA || '', 'Dropbox', 'info.json'), path.join(process.env.APPDATA || '', 'Dropbox', 'info.json')]
    : [path.join(os.homedir(), '.dropbox', 'info.json')];
  for (const f of infoFiles) {
    try {
      const info = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const [kind, v] of Object.entries(info)) if (v && v.path) add(kind === 'personal' ? 'Dropbox' : `Dropbox (${kind})`, v.path);
      break;
    } catch {}
  }
  // Google Drive for desktop: on macOS under ~/Library/CloudStorage/GoogleDrive-<account>/My Drive, on Windows a virtual drive (it is already in the drive list)
  // or the old "Google Drive" folder
  try {
    const cs = path.join(os.homedir(), 'Library', 'CloudStorage');
    for (const d of fs.readdirSync(cs)) {
      if (/^GoogleDrive-/i.test(d)) add(`Google Drive (${d.replace(/^GoogleDrive-/i, '')})`, (await volumes.existsSoon(fsp, path.join(cs, d, 'My Drive'))) ? path.join(cs, d, 'My Drive') : path.join(cs, d));
    }
  } catch {}
  add('Google Drive', path.join(os.homedir(), 'Google Drive'));
  // fs.existsSync would stop the whole program while a sleeping or lost network disk does not answer
  const there = await Promise.all(found.map((x) => volumes.existsSoon(fsp, x.path)));
  return [...found.filter((_x, i) => there[i]), ...wslPlaces];
});

/** mapped network drives (also the disconnected ones): letter -> \\server\share, from `net use` */
function netUseMap() {
  return new Promise((resolve) => {
    require('child_process').execFile('net', ['use'], { timeout: 5000, windowsHide: true, encoding: 'buffer' }, (err, stdout) => {
      const map = new Map();
      if (!err && stdout) {
        for (const line of stdout.toString('latin1').split(/\r?\n/)) {
          const m = /\b([A-Za-z]):\s+(\\\\\S+)/.exec(line);
          if (m) map.set(m[1].toUpperCase(), m[2]);
        }
      }
      resolve(map);
    });
  });
}

// volume names of the disks (the "New Volume" part of the drive list) and what BitLocker does with them, read with PowerShell and cached
let volLabels = new Map();
let volLocks = new Map(); // letter -> System.Volume.BitLockerProtection: 1 on, 2 off, 3 / 4 on the way, 5 paused, 6 locked
let volAt = 0;
let volBusy = null;
function refreshVolumes() {
  if (volBusy) return volBusy;
  volBusy = new Promise((resolve) => {
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; $s=(New-Object -ComObject Shell.Application).NameSpace(17); Get-CimInstance Win32_LogicalDisk | ForEach-Object { $b=""; if ($_.DriveType -eq 2 -or $_.DriveType -eq 3) { try { $b=$s.ParseName($_.DeviceID + "\\").ExtendedProperty("System.Volume.BitLockerProtection") } catch {} }; $_.DeviceID + "|" + $b + "|" + $_.VolumeName }'], { timeout: 8000, windowsHide: true, encoding: 'utf8' }, (err, out) => {
      if (!err) {
        const m = new Map(), locks = new Map();
        for (const line of String(out).split(/\r?\n/)) {
          const x = /^([A-Za-z]):\|(\d*)\|(.*)$/.exec(line);
          if (x) { m.set(x[1].toUpperCase(), x[3].trim()); locks.set(x[1].toUpperCase(), +x[2]); }
        }
        volLabels = m;
        volLocks = locks;
      }
      volAt = Date.now();
      volBusy = null;
      resolve();
    });
  });
  return volBusy;
}

const FVE_LOCKED = -2144272384; // 0x80310000: the disk is locked by BitLocker
/** does a disk open? -> { ok } or { ok: false, gone, locked }; a dead network drive can hang for a long time: each one has 2 seconds */
const probeDrive = (root) => Promise.race([
  fsp.access(root).then(() => ({ ok: true }), (e) => ({ ok: false, gone: e.code === 'ENOENT', locked: e.errno === FVE_LOCKED })),
  new Promise((r) => setTimeout(() => r({ ok: false }), 2000)),
]);

ipcMain.handle('drives:list', async () => {
  if (isWin) {
    if (Date.now() - volAt > 60000) await Promise.race([refreshVolumes(), new Promise((r) => setTimeout(r, 2500))]);
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const net = await netUseMap();
    const found = await Promise.all(
      letters.map(async (l) => {
        const root = l + ':\\';
        const unc = net.get(l) || '';
        const { ok, gone, locked } = await probeDrive(root);
        if (!ok && !unc && !locked && (gone || !volLabels.has(l))) return null; // not there at all; a disk that only does not open is shown
        const lock = locked ? 'locked' : ok && [1, 3, 4, 5].includes(volLocks.get(l)) ? 'open' : '';
        return { path: root, label: l.toLowerCase(), net: unc, off: !ok, vol: volLabels.get(l) || '', ...(lock ? { lock } : {}) };
      })
    );
    return found.filter(Boolean);
  }
  const out = [{ path: '/', label: '/' }, { path: os.homedir(), label: '~' }];
  try {
    out.push(...(await volumes.macVolumes(fsp))); // nothing is asked from the volumes themselves: one that does not answer must not hang the list
  } catch {}
  return out;
});

/** a disk that BitLocker has locked: Windows asks for the password in its own window (the program never sees it) -> { ok } when it is open then */
const unlocking = new Set();
ipcMain.handle('drive:unlock', async (_e, root) => {
  if (!isWin || !/^[A-Z]:\\$/i.test(root)) return { error: 'This is not a disk.' };
  const open = async () => (await probeDrive(root)).ok;
  if (await open()) return { ok: true };
  if (unlocking.has(root)) return { ok: false }; // the window of Windows is there already
  unlocking.add(root);
  try {
    const t0 = Date.now();
    let ended = 0, failed = null;
    require('child_process').execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'bdeunlock.exe'), [root], {}, (err) => { ended = Date.now(); if (err && err.code === 'ENOENT') failed = err; });
    for (;;) {
      await new Promise((r) => setTimeout(r, 500));
      if (await open()) return { ok: true };
      if (failed) return { error: 'Windows has no window to unlock this disk.' };
      const now = Date.now();
      if (ended && now - ended > (ended - t0 < 3000 ? 120000 : 3000)) return { ok: false }; // closed without a password (a program that ends at once has given its work to another one)
      if (now - t0 > 600000) return { ok: false };
    }
  } finally { unlocking.delete(root); }
});

/** o.arc: an archive that no program of the system has claimed gets the icon of a zip instead of an empty page */
ipcMain.handle('icon:get', async (_e, p, o = {}) => {
  const get = async (f) => (await app.getFileIcon(f, { size: o.big && !isMac ? 'large' : o.big ? 'normal' : 'small' })).toDataURL(); // (macOS has no large ones)
  try {
    const url = await get(process.platform === 'win32' && !path.extname(p) ? 'x.no-such-kind' : p); // (Windows gives the icon of a disk for a name without an extension)
    return o.arc && url === (await get('x.no-such-kind')) ? await get('x.zip') : url;
  } catch {
    return null;
  }
});

// ---------------------------------------------------------------- operations

const jobs = new Map(); // id -> ctx

async function planCopy(src, target, tasks, ctx) {
  const st = await fsp.lstat(src);
  if (st.isSymbolicLink()) {
    tasks.push({ t: 'link', src, target });
  } else if (st.isDirectory()) {
    tasks.push({ t: 'dir', src, target });
    for (const n of await fsp.readdir(src)) await planCopy(path.join(src, n), path.join(target, n), tasks, ctx);
  } else {
    tasks.push({ t: 'file', src, target, size: st.size, mtime: st.mtime, mode: st.mode });
    ctx.total += st.size;
    ctx.filesTotal = (ctx.filesTotal || 0) + 1;
  }
}

async function copyFileWithProgress(t, ctx) {
  const rd = await fsp.open(t.src, 'r');
  let wr;
  try {
    wr = await fsp.open(t.target, 'w');
    const buf = Buffer.allocUnsafe(1 << 20);
    let pos = 0;
    ctx.curSrc = t.src; ctx.curDst = t.target; ctx.fileTotal = t.size; ctx.fileDone = 0;
    for (;;) {
      while (ctx.paused && !ctx.cancel) { ctx.tick(true); await new Promise((r) => setTimeout(r, 150)); }
      if (ctx.cancel) break;
      const { bytesRead } = await rd.read(buf, 0, buf.length, pos);
      if (!bytesRead) break;
      await wr.write(buf, 0, bytesRead);
      pos += bytesRead;
      ctx.done += bytesRead;
      ctx.fileDone = pos;
      ctx.current = t.src;
      ctx.tick();
    }
  } finally {
    await rd.close();
    if (wr) await wr.close();
  }
  if (ctx.cancel) {
    await fsp.rm(t.target, { force: true });
    return;
  }
  try {
    await fsp.utimes(t.target, t.mtime, t.mtime);
    await fsp.chmod(t.target, t.mode & 0o7777);
  } catch {}
}

async function execTasks(tasks, ctx, overwrite) {
  for (const t of tasks) {
    if (ctx.cancel) break;
    try {
      if (t.t === 'dir') {
        await fsp.mkdir(t.target, { recursive: true });
      } else if (samePath(t.src, t.target)) {
        throw new Error('source and target are the same');
      } else if (t.t === 'link') {
        if (await exists(t.target)) {
          if (overwrite !== 'all') {
            ctx.skipped++;
            continue;
          }
          await fsp.rm(t.target, { force: true });
        }
        await fsp.symlink(await fsp.readlink(t.src), t.target);
      } else {
        if (await exists(t.target)) {
          if (overwrite !== 'all') {
            ctx.skipped++;
            ctx.done += t.size;
            ctx.filesDone = (ctx.filesDone || 0) + 1;
            continue;
          }
        }
        await copyFileWithProgress(t, ctx);
        ctx.filesDone = (ctx.filesDone || 0) + 1;
      }
    } catch (err) {
      ctx.errors.push(`${t.src}: ${err.message}`);
    }
  }
}

const targetOf = (src, destDir, rename) => path.join(destDir, rename || path.basename(src));

ipcMain.handle('op:conflicts', async (_e, { sources, destDir, rename }) => {
  const out = [];
  for (const s of sources) {
    const t = targetOf(s, destDir, sources.length === 1 ? rename : null);
    if (await exists(t)) out.push(path.basename(t));
  }
  return out;
});

ipcMain.handle('op:run', async (e, { id, kind, sources, destDir, rename, overwrite }) => {
  const ctx = { cancel: false, done: 0, total: 0, current: '', errors: [], skipped: 0, last: 0 };
  ctx.tick = throttle(() => {
    if (e.sender.isDestroyed()) return;
    e.sender.send('op:progress', {
      id, done: ctx.done, total: ctx.total, current: path.basename(ctx.current || ''),
      from: ctx.curSrc || '', to: ctx.curDst || '', fdone: ctx.fileDone || 0, ftotal: ctx.fileTotal || 0,
      n: ctx.filesDone || 0, nt: ctx.filesTotal || 0, pausable: true, paused: !!ctx.paused,
    });
  });
  jobs.set(id, ctx);
  try {
    await fsp.mkdir(destDir, { recursive: true });
    const work = [];
    for (const src of sources) {
      const target = targetOf(src, destDir, sources.length === 1 ? rename : null);
      if (samePath(src, target)) {
        ctx.errors.push(`${src}: source and target are the same`);
        continue;
      }
      if (isInside(target, src)) {
        ctx.errors.push(`${src}: cannot copy a directory into itself`);
        continue;
      }
      if (kind === 'move' && !(await exists(target))) {
        try {
          await fsp.rename(src, target);
          continue;
        } catch {
          /* different volume etc. -> copy + delete */
        }
      }
      const tasks = [];
      try {
        await planCopy(src, target, tasks, ctx);
      } catch (err) {
        ctx.errors.push(`${src}: ${err.message}`);
        continue;
      }
      work.push({ src, tasks });
    }
    for (const w of work) {
      if (ctx.cancel) break;
      const errBefore = ctx.errors.length;
      const skipBefore = ctx.skipped;
      await execTasks(w.tasks, ctx, overwrite);
      if (kind === 'move' && !ctx.cancel && ctx.errors.length === errBefore && ctx.skipped === skipBefore) {
        try {
          await fsp.rm(w.src, { recursive: true, force: true });
        } catch (err) {
          ctx.errors.push(`${w.src}: ${err.message}`);
        }
      }
    }
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel, skipped: ctx.skipped };
  } catch (err) {
    return { errors: [err.message], cancelled: false, skipped: 0 };
  } finally {
    jobs.delete(id);
  }
});

ipcMain.handle('op:pause', (_e, { id, paused }) => {
  const c = jobs.get(id);
  if (c) { c.paused = !!paused; if (c.tick) c.tick(true); }
});

ipcMain.handle('op:cancel', (_e, id) => {
  const c = jobs.get(id);
  if (c) {
    c.cancel = true;
    if (c.abort) c.abort();
    if (c.leave) setTimeout(c.leave, LEAVE_MS);
  }
});

const LEAVE_MS = 1500;
/** waits for a call to a server as a part of a job. A cancelled job ends by itself when the transfer stops; when the server is silent, it leaves the call after a moment */
function served(ctx, call) {
  if (!ctx.left) { ctx.left = new Promise((_ok, bad) => { ctx.leave = () => bad(new Error('Cancelled')); }); ctx.left.catch(() => {}); if (ctx.cancel) setTimeout(ctx.leave, LEAVE_MS); }
  call.catch(() => {}); // (its answer may come when nobody waits any more)
  return Promise.race([call, ctx.left]);
}

// ---------------------------------------------------------------- zip

const yazl = require('yazl');
const yauzl = require('yauzl');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

function mkCtx(e, id) {
  const ctx = { cancel: false, done: 0, total: 0, current: '', errors: [], skipped: 0, last: 0, abort: null };
  ctx.tick = throttle(() => {
    if (e.sender.isDestroyed()) return;
    e.sender.send('op:progress', {
      id, done: ctx.done, total: ctx.total, current: path.basename(ctx.current || ''),
      from: ctx.curSrc || '', to: ctx.curDst || '', fdone: ctx.fileDone || 0, ftotal: ctx.fileTotal || 0, n: ctx.filesDone || 0, nt: ctx.filesTotal || 0, steps: !!ctx.steps,
    });
  });
  return ctx;
}

/** Readable that opens the file only when yazl actually starts reading it (avoids EMFILE on big trees). */
class LazyFile extends Readable {
  constructor(p, onBytes, onError) {
    super();
    this.p = p;
    this.onBytes = onBytes;
    this.onError = onError;
    this.rs = null;
  }
  _read() {
    if (!this.rs) {
      const rs = (this.rs = fs.createReadStream(this.p));
      rs.on('data', (c) => {
        this.onBytes(c.length);
        if (!this.push(c)) rs.pause();
      });
      rs.on('end', () => this.push(null));
      rs.on('error', (err) => this.onError(this.p, err));
    } else {
      this.rs.resume();
    }
  }
  _destroy(err, cb) {
    if (this.rs) this.rs.destroy();
    cb(err);
  }
}

async function walkPack(abs, rel, out, ctx, skip) {
  if (skip(abs)) return;
  const st = await fsp.lstat(abs);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    out.push({ dir: true, rel, mtime: st.mtime, mode: st.mode });
    for (const n of await fsp.readdir(abs)) await walkPack(path.join(abs, n), rel + '/' + n, out, ctx, skip);
  } else if (st.isFile()) {
    out.push({ abs, rel, mtime: st.mtime, mode: st.mode, size: st.size });
    ctx.total += st.size;
    ctx.filesTotal = (ctx.filesTotal || 0) + 1;
  }
}

// RAR can be read by the program itself, but only RARLAB's own program may write it: when WinRAR (Rar.exe) is installed, "rar" joins the types of Pack
let rarPath;
function findRar() {
  if (rarPath !== undefined) return rarPath;
  const c = [];
  if (isWin) {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432]) if (base) c.push(path.join(base, 'WinRAR', 'Rar.exe'));
    for (const d of String(process.env.PATH || '').split(path.delimiter)) if (d) c.push(path.join(d, 'Rar.exe'));
  } else for (const d of ['/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', ...String(process.env.PATH || '').split(path.delimiter)]) if (d) c.push(path.join(d, 'rar'));
  rarPath = c.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
  return rarPath;
}
ipcMain.handle('rar:find', () => findRar());

// unpack a whole 7z / tar / tar.gz / gz / bz2 / xz / rar archive, and pack into 7z / tar / tar.gz / tar.bz2 / tar.xz / gz (7za, see sevenzip.js)
ipcMain.handle('arc:unpack', async (e, { id, archive, destDir, overwrite, password }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  const hold = {};
  try {
    ctx.current = archive;
    ctx.curSrc = archive;
    ctx.curDst = destDir;
    if (remoteArcs.has(archive)) await remoteArcs.get(archive).all(ctx);
    ctx.done = 0;
    ctx.total = 100;
    ctx.abort = () => hold.kill && hold.kill();
    await sevenzip.unpackAll(archive, destDir, { overwrite, password, hold, cancelled: () => ctx.cancel, onPct: (v) => { ctx.done = v; ctx.tick(); } });
    ctx.tick(true);
    return { errors: ctx.cancel ? [] : ctx.errors, cancelled: ctx.cancel };
  } catch (err) {
    const needPw = sevenzip.needsPassword(err.message); // a 7z with encrypted names says only "Headers Error"
    return { errors: ctx.cancel ? [] : [`${path.basename(archive)}: ${needPw ? (password ? 'wrong password' : 'the archive is protected by a password') : err.message}`], needPassword: needPw && !ctx.cancel, cancelled: ctx.cancel };
  } finally {
    jobs.delete(id);
  }
});

ipcMain.handle('arc:pack', async (e, { id, kind, cwd, names, archive, password, level }) => {
  const ctx = mkCtx(e, id);
  ctx.total = 100;
  jobs.set(id, ctx);
  const hold = {};
  ctx.abort = () => hold.kill && hold.kill();
  try {
    ctx.current = archive;
    ctx.curSrc = cwd;
    ctx.curDst = archive;
    let warning = '';
    if (kind === 'rar') {
      const exe = findRar();
      if (!exe) throw new Error('WinRAR (Rar.exe) was not found: install it to make .rar archives.');
      await fsp.rm(archive, { force: true });
      await new Promise((resolve, reject) => {
        const p = spawn(exe, ['a', '-r', '-y', '-idcd', ...(Number.isInteger(level) ? ['-m' + Math.min(5, Math.round(level * 5 / 9))] : []), ...(password ? ['-hp' + password] : []), archive, ...names], { cwd, windowsHide: true });
        let err = '', buf = '';
        hold.kill = () => { try { p.kill(); } catch { /* gone */ } };
        p.stdout.on('data', (c) => { buf += c.toString('latin1'); const m = buf.match(/(\d{1,3})%/g); if (m) { ctx.done = Math.min(100, parseInt(m[m.length - 1], 10)); ctx.tick(); } if (buf.length > 4096) buf = buf.slice(-256); });
        p.stderr.on('data', (c) => (err += c));
        p.on('error', reject);
        p.on('close', (code) => (code === 0 || code === 1 ? (code && (warning = err.trim() || 'some files could not be read'), resolve()) : reject(new Error((err || 'Rar.exe exited with code ' + code).trim().split('\n').slice(-2).join(' ')))));
      });
    } else warning = await sevenzip.pack(kind, cwd, names, archive, { password, level, hold, onPct: (v) => { ctx.done = v; ctx.tick(); } });
    ctx.tick(true);
    return { errors: warning ? ['Not everything was packed: ' + warning] : [], cancelled: false }; // an error, so that "move to archive" keeps the files
  } catch (err) {
    return { errors: ctx.cancel ? [] : [err.message], cancelled: ctx.cancel };
  } finally {
    jobs.delete(id);
  }
});

ipcMain.handle('zip:pack', async (e, { id, sources, archive }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  const tmp = archive + '.part';
  try {
    await fsp.mkdir(path.dirname(archive), { recursive: true });
    const skip = (p) => samePath(p, archive) || samePath(p, tmp);
    const entries = [];
    for (const s of sources) await walkPack(s, path.basename(s), entries, ctx, skip);

    const zip = new yazl.ZipFile();
    const out = fs.createWriteStream(tmp);
    const finished = new Promise((res, rej) => {
      out.on('close', res);
      out.on('error', rej);
      zip.outputStream.on('error', rej);
    });
    ctx.abort = () => {
      zip.outputStream.unpipe(out);
      out.destroy();
    };
    zip.outputStream.pipe(out);
    const onBytes = (n) => {
      ctx.done += n;
      ctx.tick();
    };
    const onError = (p, err) => {
      ctx.errors.push(`${p}: ${err.message}`);
      ctx.abort();
    };
    for (const en of entries) {
      if (en.dir) zip.addEmptyDirectory(en.rel, { mtime: en.mtime, mode: en.mode });
      else {
        const lf = new LazyFile(en.abs, (n) => { ctx.current = en.abs; onBytes(n); }, onError);
        zip.addReadStream(lf, en.rel, { mtime: en.mtime, mode: en.mode });
      }
    }
    zip.end();
    await finished;
    if (ctx.cancel || ctx.errors.length) {
      await fsp.rm(tmp, { force: true });
      return { cancelled: ctx.cancel, errors: ctx.errors };
    }
    await fsp.rename(tmp, archive);
    ctx.tick(true);
    return { errors: [] };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return ctx.cancel ? { cancelled: true, errors: [] } : { errors: [err.message] }; // a stream that was stopped by Cancel is no error
  } finally {
    jobs.delete(id);
  }
});

/** Readable that opens an entry of an existing zip only when it is actually read. */
class LazyEntry extends Readable {
  constructor(z, en, onBytes, onError) {
    super();
    this.z = z;
    this.en = en;
    this.onBytes = onBytes;
    this.onError = onError;
    this.started = false;
    this.rs = null;
  }
  _read() {
    if (!this.started) {
      this.started = true;
      this.z.openReadStream(this.en, (err, rs) => {
        if (err) return this.onError(this.en.fileName, err);
        this.rs = rs;
        rs.on('data', (c) => {
          this.onBytes(c.length);
          if (!this.push(c)) rs.pause();
        });
        rs.on('end', () => this.push(null));
        rs.on('error', (e2) => this.onError(this.en.fileName, e2));
      });
    } else if (this.rs) {
      this.rs.resume();
    }
  }
  _destroy(err, cb) {
    if (this.rs) this.rs.destroy();
    cb(err);
  }
}

const normName = (n) => n.replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * Rewrite an existing zip: drop / rename / add entries. The result is built in archive.part and
 * moved over the original only when everything succeeded.
 *   add:    [{ abs, rel }]  files or folders from disk, stored under the zip path rel
 *   remove: [name]          zip paths (files, or folders with everything inside)
 *   rename: { from, to }    zip path prefix rename
 *   mkdirs: [name]          empty folders to create
 */
ipcMain.handle('zip:modify', async (e, { id, archive, add = [], remove = [], rename = null, mkdirs = [] }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  const tmp = archive + '.part';
  let z;
  try {
    const r = await listZip(archive);
    z = r.z;
    const skip = (p) => samePath(p, archive) || samePath(p, tmp);
    const added = [];
    for (const a of add) await walkPack(a.abs, a.rel, added, ctx, skip);
    const addedNames = new Set(added.map((a) => normName(a.rel)));
    const removed = (n) => remove.some((x) => n === x || n.startsWith(x + '/'));

    const keep = [];
    for (const en of r.entries) {
      let name = normName(en.fileName);
      if (!name || removed(name)) continue;
      if (rename && (name === rename.from || name.startsWith(rename.from + '/'))) name = rename.to + name.slice(rename.from.length);
      if (addedNames.has(name)) continue; // replaced by a new version
      if (!isDirEntry(en) && en.isEncrypted()) throw new Error('archive contains encrypted entries');
      keep.push({ en, name });
      if (!isDirEntry(en)) ctx.total += en.uncompressedSize;
    }

    const zip = new yazl.ZipFile();
    const out = fs.createWriteStream(tmp);
    const finished = new Promise((res, rej) => {
      out.on('close', res);
      out.on('error', rej);
      zip.outputStream.on('error', rej);
    });
    ctx.abort = () => {
      zip.outputStream.unpipe(out);
      out.destroy();
    };
    zip.outputStream.pipe(out);
    const onBytes = (n) => {
      ctx.done += n;
      ctx.tick();
    };
    const onError = (p, err) => {
      ctx.errors.push(p + ': ' + err.message);
      ctx.abort();
    };
    const seen = new Set();
    const addDir = (name, o) => {
      if (seen.has(name)) return;
      seen.add(name);
      zip.addEmptyDirectory(name, o);
    };
    for (const { en, name } of keep) {
      const mode = (en.externalFileAttributes >>> 16) & 0xffff;
      const o = { mtime: en.getLastModDate() };
      if (mode) o.mode = mode;
      if (isDirEntry(en)) addDir(name, o);
      else {
        seen.add(name);
        zip.addReadStream(new LazyEntry(z, en, (n) => { ctx.current = en.fileName; onBytes(n); }, onError), name, o);
      }
    }
    for (const a of added) {
      const name = normName(a.rel);
      if (a.dir) addDir(name, { mtime: a.mtime, mode: a.mode });
      else {
        seen.add(name);
        zip.addReadStream(new LazyFile(a.abs, (n) => { ctx.current = a.abs; onBytes(n); }, onError), name, { mtime: a.mtime, mode: a.mode });
      }
    }
    for (const m of mkdirs) addDir(normName(m), {});
    zip.end();
    await finished;
    z.close();
    z = null;
    if (ctx.cancel || ctx.errors.length) {
      await fsp.rm(tmp, { force: true });
      return { cancelled: ctx.cancel, errors: ctx.errors };
    }
    await fsp.rename(tmp, archive);
    ctx.tick(true);
    return { errors: [] };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return ctx.cancel ? { cancelled: true, errors: [] } : { errors: [err.message] }; // a stream that was stopped by Cancel is no error
  } finally {
    if (z) z.close();
    jobs.delete(id);
  }
});

function openZip(p) {
  return new Promise((res, rej) => yauzl.open(p, { lazyEntries: false, autoClose: false }, (err, z) => (err ? rej(err) : res(z))));
}
async function listZip(p) {
  const z = await openZip(p);
  const entries = [];
  await new Promise((res, rej) => {
    z.on('entry', (en) => entries.push(en));
    z.on('end', res);
    z.on('error', rej);
  });
  return { z, entries };
}
/** zip-slip safe target path, or null */
function safeTarget(destDir, name) {
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n)) return null;
  const parts = n.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '..')) return null;
  const t = path.join(destDir, ...parts);
  return isInside(t, destDir) ? t : null;
}
const isDirEntry = (en) => /\/$/.test(en.fileName);

ipcMain.handle('zip:inspect', async (_e, { archive, destDir }) => {
  let z;
  try {
    const r = await listZip(archive);
    z = r.z;
    let files = 0;
    let total = 0;
    const conflicts = [];
    let conflictCount = 0;
    let encrypted = false; // (such a zip is unpacked by 7za, yauzl cannot decrypt)
    for (const en of r.entries) {
      if (isDirEntry(en)) continue;
      if (en.isEncrypted()) encrypted = true;
      files++;
      total += en.uncompressedSize;
      const t = safeTarget(destDir, en.fileName);
      if (t && (await exists(t))) {
        conflictCount++;
        if (conflicts.length < 5) conflicts.push(en.fileName);
      }
    }
    return { files, total, conflicts, conflictCount, encrypted };
  } catch (err) {
    return { error: err.message };
  } finally {
    if (z) z.close();
  }
});

/** Extract the given zip entries. mapTarget(entry) -> absolute target path or null (unsafe). */
async function extractEntries(ctx, z, entries, mapTarget, overwrite) {
  for (const en of entries) if (!isDirEntry(en)) ctx.total += en.uncompressedSize;
  for (const en of entries) {
    if (ctx.cancel) break;
    const target = mapTarget(en);
    if (!target) {
      ctx.errors.push(en.fileName + ': unsafe path, skipped');
      continue;
    }
    try {
      if (isDirEntry(en)) {
        await fsp.mkdir(target, { recursive: true });
        continue;
      }
      if (en.isEncrypted()) throw new Error('encrypted entries are not supported');
      const mode = (en.externalFileAttributes >>> 16) & 0xffff;
      if ((mode & 0o170000) === 0o120000) {
        ctx.skipped++; // symlink entry: not extracted
        continue;
      }
      if ((await exists(target)) && overwrite !== 'all') {
        ctx.skipped++;
        ctx.done += en.uncompressedSize;
        continue;
      }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const rs = await new Promise((res, rej) => z.openReadStream(en, (err, st) => (err ? rej(err) : res(st))));
      const counter = new Transform({
        transform(chunk, _enc, cb) {
          ctx.done += chunk.length;
          ctx.current = en.fileName;
          ctx.tick();
          cb(ctx.cancel ? new Error('cancelled') : null, chunk);
        },
      });
      try {
        await pipeline(rs, counter, fs.createWriteStream(target));
      } catch (err) {
        await fsp.rm(target, { force: true }).catch(() => {});
        if (ctx.cancel) break;
        throw err;
      }
      try {
        const d = en.getLastModDate();
        await fsp.utimes(target, d, d);
        if ((mode & 0o170000) === 0o100000) await fsp.chmod(target, mode & 0o7777);
      } catch {}
    } catch (err) {
      ctx.errors.push(en.fileName + ': ' + err.message);
    }
  }
}

ipcMain.handle('zip:unpack', async (e, { id, archive, destDir, overwrite }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  let z;
  try {
    if (remoteArcs.has(archive)) { await remoteArcs.get(archive).all(ctx); ctx.done = ctx.total = 0; }
    const r = await listZip(archive);
    z = r.z;
    await fsp.mkdir(destDir, { recursive: true });
    await extractEntries(ctx, z, r.entries, (en) => safeTarget(destDir, en.fileName), overwrite);
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel, skipped: ctx.skipped };
  } catch (err) {
    return { errors: [path.basename(archive) + ': ' + err.message], cancelled: false, skipped: 0 };
  } finally {
    if (z) z.close();
    jobs.delete(id);
  }
});

// ---- zip as a folder (read-only browsing)

const zipCache = new Map(); // archive path -> { sig, entries: [{name, size, mtime}] }
class NeedPassword extends Error { constructor() { super('the archive is protected by a password'); this.needPassword = true; } }
/** read through 7za: 7z, tar, ... and also a zip whose password is known (yauzl cannot decrypt) */
const viaSeven = (archive) => sevenzip.isSevenArchive(archive) || sevenzip.hasPassword(archive);
ipcMain.handle('arc:setPassword', (_e, { archive, password }) => { sevenzip.setPassword(archive, password); zipCache.delete(archive); return true; });

// ---- an archive on a server: only the parts that are needed are fetched (remotearc.js)
const { RemoteArc, makeHoles } = require('./remotearc');
const remoteArcs = new Map(); // the file with holes on this computer -> RemoteArc
const arcDeps = {
  zipEntries: async (f) => { const { z, entries } = await listZip(f); z.close(); return entries; },
  names: async (f) => (await sevenzip.list(f)).map((x) => x.name),
  blocks: (f) => sevenzip.blocks(f),
};
ipcMain.handle('arc:remote', async (e, { id, conn, path: rpath, name, size }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  try {
    nasGet(conn);
    ctx.current = name;
    const file = path.join(await ownTemp(), path.basename(name));
    await makeHoles(file, size);
    const ra = new RemoteArc({ open: (range) => nasGet(conn).openDownload(rpath, range), size, file, deps: arcDeps });
    remoteArcs.set(file, ra);
    await ra.list(ctx);
    return { file };
  } catch (err) {
    return ctx.cancel ? { cancelled: true } : { error: err.message, holes: !/no files with holes/.test(err.message) };
  } finally {
    jobs.delete(id);
  }
});
/** before files are taken out of an archive on a server. More than a moment's work: the page shows its progress window, where it can be stopped */
const arcFetches = new Map();
let arcFetchNo = 0;
async function arcNeeds(archive, paths) {
  const ra = remoteArcs.get(archive);
  if (!ra) return;
  await ra.list();
  if ((await ra.cost(paths)) < 2 * 1024 * 1024 || !win || win.isDestroyed()) return ra.files(paths);
  const no = ++arcFetchNo;
  await new Promise((res, rej) => { arcFetches.set(no, { ra, paths, res, rej }); win.webContents.send('arc:fetch', { no, name: path.basename(paths[0] || archive) }); });
}
ipcMain.handle('arc:fetched', async (e, { id, no }) => {
  const f = arcFetches.get(no), ctx = mkCtx(e, id);
  arcFetches.delete(no);
  if (!f) return {};
  jobs.set(id, ctx);
  try { ctx.current = f.paths[0]; await f.ra.files(f.paths, ctx); f.res(); } catch (err) { f.rej(ctx.cancel ? new Error('cancelled') : err); } finally { jobs.delete(id); }
  return {};
});

async function zipIndex(archive) {
  const st = await fsp.stat(archive), ra = remoteArcs.get(archive);
  if (ra) await ra.list();
  let sig = ra ? 'remote' : st.mtimeMs + ':' + st.size;
  for (let i = 2; !ra && /\.001$/.test(archive) && i < 1000; i++) { // an archive in parts: another or a missing part makes the list old, too
    const part = await fsp.stat(archive.slice(0, -3) + String(i).padStart(3, '0')).catch(() => null);
    if (!part) break;
    sig += '|' + part.mtimeMs + ':' + part.size;
  }
  const c = zipCache.get(archive);
  if (c && c.sig === sig) return c.entries;
  if (viaSeven(archive)) {
    const list = await sevenzip.list(archive);
    const locked = list.filter((en) => en.enc && !en.dir);
    if (!sevenzip.hasPassword(archive) && list.some((en) => en.enc)) throw new NeedPassword();
    if (locked.length) {
      const probe = locked.reduce((a, b) => (b.size < a.size ? b : a));
      if (ra) await arcNeeds(archive, [probe.name]);
      if (!(await sevenzip.checkPassword(archive, probe.name))) throw new NeedPassword();
    }
    const norm = list.map((en) => ({ name: en.dir ? en.name + '/' : en.name, size: en.size, mtime: en.mtime }));
    zipCache.set(archive, { sig, entries: norm });
    return norm;
  }
  const { z, entries } = await listZip(archive);
  z.close();
  if (entries.some((en) => !isDirEntry(en) && en.isEncrypted())) throw new NeedPassword(); // a zip with a password is read through 7za once the password is known
  const light = entries.map((en) => ({
    name: en.fileName.replace(/\\/g, '/'),
    size: en.uncompressedSize,
    mtime: en.getLastModDate().getTime(),
  }));
  zipCache.set(archive, { sig, entries: light });
  return light;
}

ipcMain.handle('zip:list', async (_e, { archive, inner }) => {
  try {
    const entries = await zipIndex(archive);
    const prefix = inner ? inner + '/' : '';
    const map = new Map();
    for (const en of entries) {
      if (!en.name.startsWith(prefix)) continue;
      const rest = en.name.slice(prefix.length);
      if (!rest) continue;
      const parts = rest.split('/').filter(Boolean);
      if (!parts.length) continue;
      const name = parts[0];
      const isDir = parts.length > 1 || en.name.endsWith('/');
      const prev = map.get(name);
      if (isDir) {
        const explicit = parts.length === 1;
        if (!prev || (explicit && !prev.explicit)) map.set(name, { name, isDir: true, size: -1, mtime: en.mtime, explicit });
      } else if (!prev) {
        map.set(name, { name, isDir: false, size: en.size, mtime: en.mtime });
      }
    }
    const items = [...map.values()].map((i) => ({ name: i.name, isDir: i.isDir, size: i.size, mtime: i.mtime, ro: false, hidden: false, link: false }));
    return { dir: archive, items };
  } catch (err) {
    const need = err.needPassword || (sevenzip.isSevenArchive(archive) && sevenzip.needsPassword(err.message));
    return { error: path.basename(archive) + ': ' + err.message, needPassword: !!need, wrong: !!need && sevenzip.hasPassword(archive) };
  }
});

/** 7z / tar: unpack the chosen names into a temp folder, then copy them to destDir (honouring rename / overwrite) */
async function sevenExtract(ctx, archive, inner, names, destDir, rename, overwrite) {
  const base = inner ? inner + '/' : '';
  const tmp = await ownTemp();
  const hold = {};
  ctx.abort = () => hold.kill && hold.kill();
  try {
    ctx.current = path.basename(archive);
    ctx.curSrc = archive;
    ctx.curDst = destDir;
    ctx.steps = true;
    // the size of what is taken out: 7za tells only the percent. The last 5 % are for the copying out of the temp folder
    const pick = new Set(names), known = zipCache.get(archive);
    ctx.total = (known ? known.entries : []).reduce((n, en) => n + (en.size > 0 && en.name.startsWith(base) && pick.has(en.name.slice(base.length).split('/')[0]) ? en.size : 0), 0) || 100;
    ctx.tick(true);
    const onPct = (v) => { ctx.done = Math.round((ctx.total * 0.95 * v) / 100); ctx.tick(); };
    try { await sevenzip.extract(archive, names.map((n) => base + n), tmp, { onPct, hold, cancelled: () => ctx.cancel }); } catch (err) { if (ctx.cancel) return; if (sevenzip.needsPassword(err.message)) { sevenzip.setPassword(archive, ''); zipCache.delete(archive); throw new Error('wrong password (open the archive again to enter it)'); } throw err; }
    await fsp.mkdir(destDir, { recursive: true });
    ctx.filesTotal = names.length;
    for (const [i, n] of names.entries()) {
      if (ctx.cancel) break;
      ctx.filesDone = i + 1;
      ctx.done = Math.round(ctx.total * (0.95 + (0.05 * i) / names.length));
      ctx.tick();
      const target = safeTarget(destDir, rename && names.length === 1 ? rename : n);
      const from = path.join(tmp, ...base.split('/').filter(Boolean), n);
      if (!target || !fs.existsSync(from)) { ctx.errors.push(n + ': not found in archive'); continue; }
      ctx.current = n;
      if (fs.existsSync(target) && overwrite === 'skip') { ctx.skipped++; continue; }
      await fsp.cp(from, target, { recursive: true, force: true });
    }
  } finally {
    fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/** extract selected top-level names (files or folders) of an archive folder into destDir */
ipcMain.handle('zip:extract', async (e, { id, archive, inner, names, destDir, rename, overwrite }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  if (remoteArcs.has(archive)) {
    try { ctx.current = path.basename(archive); await remoteArcs.get(archive).files(names.map((n) => (inner ? inner + '/' : '') + n), ctx); ctx.done = ctx.total = 0; } catch (err) {
      jobs.delete(id);
      return { errors: ctx.cancel ? [] : [err.message], cancelled: ctx.cancel, skipped: 0 };
    }
  }
  if (viaSeven(archive)) {
    try { await sevenExtract(ctx, archive, inner, names, destDir, rename, overwrite); } catch (err) { ctx.errors.push(err.message); }
    ctx.tick(true);
    jobs.delete(id);
    return { errors: ctx.errors, cancelled: ctx.cancel, skipped: ctx.skipped };
  }
  let z;
  try {
    const r = await listZip(archive);
    z = r.z;
    const base = inner ? inner + '/' : '';
    const pick = new Set(names);
    const sel = r.entries.filter((en) => {
      const n = en.fileName.replace(/\\/g, '/');
      if (!n.startsWith(base)) return false;
      const first = n.slice(base.length).split('/')[0];
      return pick.has(first);
    });
    await fsp.mkdir(destDir, { recursive: true });
    const map = (en) => {
      const parts = en.fileName.replace(/\\/g, '/').slice(base.length).split('/').filter(Boolean);
      if (rename && names.length === 1) parts[0] = rename;
      return safeTarget(destDir, parts.join('/'));
    };
    await extractEntries(ctx, z, sel, map, overwrite);
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel, skipped: ctx.skipped };
  } catch (err) {
    return { errors: [err.message], cancelled: false, skipped: 0 };
  } finally {
    if (z) z.close();
    jobs.delete(id);
  }
});

/** extract one file of an archive into a fresh temp folder, returns its path (removed on quit) */
async function extractToTemp(archive, inner, name) {
  await arcNeeds(archive, [(inner ? inner + '/' : '') + name]);
  if (viaSeven(archive)) {
    const dir = await ownTemp();
    const want = (inner ? inner + '/' : '') + name;
    try { await sevenzip.extract(archive, [want], dir); } catch (err) { if (sevenzip.needsPassword(err.message)) { sevenzip.setPassword(archive, ''); zipCache.delete(archive); throw new Error('wrong password (open the archive again to enter it)'); } throw err; }
    const target = path.join(dir, ...want.split('/'));
    if (!fs.existsSync(target)) throw new Error('not found in archive');
    return target;
  }
  let z;
  try {
    const r = await listZip(archive);
    z = r.z;
    const want = (inner ? inner + '/' : '') + name;
    const en = r.entries.find((x) => x.fileName.replace(/\\/g, '/') === want);
    if (!en) throw new Error('not found in archive');
    const dir = await ownTemp();
    const target = path.join(dir, path.basename(name));
    const rs = await new Promise((res, rej) => z.openReadStream(en, (err, st) => (err ? rej(err) : res(st))));
    await pipeline(rs, fs.createWriteStream(target));
    return target;
  } finally {
    if (z) z.close();
  }
}

/** extract one file of an archive to a temp folder and open it with the default app */
ipcMain.handle('zip:open', async (_e, { archive, inner, name }) => {
  try {
    return (await shell.openPath(await extractToTemp(archive, inner, name))) || null;
  } catch (err) {
    return err.message;
  }
});

/** same extraction, but just return the temp path (used by the viewer) */
ipcMain.handle('zip:temp', async (_e, { archive, inner, name }) => {
  try {
    await zipIndex(archive); // asks for the password (and checks it) before anything is taken out
    return { file: await extractToTemp(archive, inner, name) };
  } catch (err) {
    const need = !!err.needPassword || sevenzip.needsPassword(err.message);
    return { error: err.message, needPassword: need, wrong: need && sevenzip.hasPassword(archive) };
  }
});

/** a fresh empty temp folder (removed when the program quits): used to hold archives downloaded from a NAS / SSH server */
const tempDirs = new Set(); // the temporary copies of this run (archives of a server, files taken out of archives ...)
/** the number of the process is in the name: another copy of the program that starts or quits must not remove what this one still uses */
async function ownTemp() { const d = await fsp.mkdtemp(path.join(os.tmpdir(), `commander-zip-${process.pid}-`)); tempDirs.add(d); return d; }
const processRuns = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
ipcMain.handle('fs:mktemp', () => ownTemp());
// big temporary copies must not stay on the system disk: removed at quit, and what an earlier run (or a crash) left is removed at start
app.on('will-quit', () => { for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* in use */ } } });
app.whenReady().then(async () => {
  try {
    for (const n of await fsp.readdir(os.tmpdir())) {
      if (!/^commander-(zip|pack|thumb)-/.test(n)) continue;
      const pid = /^commander-zip-(\d+)-/.exec(n);
      if (pid && +pid[1] !== process.pid && processRuns(+pid[1])) continue;
      const f = path.join(os.tmpdir(), n);
      const st = await fsp.stat(f).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 3600 * 1000) fsp.rm(f, { recursive: true, force: true }).catch(() => {});
    }
  } catch { /* the temp folder is not readable: nothing to clean */ }
});

/** puts a file in the place of another one; Windows refuses that while some program (a virus scanner, say) reads the old one: a moment later it works */
async function replaceFile(from, to) {
  for (let wait = 20; ; wait *= 2) {
    try { return await fsp.rename(from, to); } catch (e) {
      if (!/^(EPERM|EBUSY|EACCES)$/.test(e.code) || wait > 320) throw e;
    }
    await new Promise((r) => setTimeout(r, wait));
  }
}
/** write a whole file (editor): to a temp file first, then moved over the original */
ipcMain.handle('file:write', async (_e, { file, data, overwriteReadOnly }) => {
  let target = file;
  try {
    target = await fsp.realpath(file).catch(() => file); // keep symlinks intact
  } catch {}
  const tmp = target + '.cmdr-tmp';
  let origMode = null;
  try {
    try {
      const st0 = await fsp.stat(target);
      if (!(st0.mode & 0o200)) {
        // a read-only file: ask first (the editor shows the question), then write it and keep it read-only afterwards
        if (!overwriteReadOnly) return { error: 'The file is read-only.', readOnly: true };
        origMode = st0.mode & 0o7777;
        await fsp.chmod(target, origMode | 0o200);
      }
    } catch (e) {
      if (e && e.code !== 'ENOENT') throw e;
    }
    await fsp.writeFile(tmp, Buffer.from(data));
    try {
      const st = await fsp.stat(target);
      await fsp.chmod(tmp, (origMode !== null ? origMode | 0o200 : st.mode) & 0o7777);
    } catch {}
    await replaceFile(tmp, target);
    if (origMode !== null) await fsp.chmod(target, origMode).catch(() => {}); // read-only again
    return { ok: true };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (origMode !== null) await fsp.chmod(target, origMode).catch(() => {});
    return { error: err.message };
  }
});

/** first `max` bytes of a file (viewer) */
// documents (docx / xlsx / pptx / odt / ods / odp) rendered to HTML by our own code, no Office needed
ipcMain.handle('doc:render', async (_e, { file, ext }) => require('./docview').render(file, ext));

ipcMain.handle('view:read', async (_e, { file, max }) => {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) return { error: 'not a regular file' };
    const len = Math.min(st.size, max);
    const buf = Buffer.alloc(len);
    const fh = await fsp.open(file, 'r');
    try {
      let off = 0;
      while (off < len) {
        const { bytesRead } = await fh.read(buf, off, len - off, off);
        if (!bytesRead) break;
        off += bytesRead;
      }
      return { size: st.size, mtime: st.mtimeMs, data: buf.subarray(0, off) };
    } finally {
      await fh.close();
    }
  } catch (err) {
    return { error: err.message };
  }
});

app.on('quit', () => {
  try { transcode.killAll(); } catch {}
  try { phone.stop(); } catch {}
});

// ---------------------------------------------------------------- Synology NAS (File Station API)

const { Syno } = require('./synology');
const { safeStorage: sysStorage } = require('electron');
// Saved logins and passwords are protected by the system (Keychain / DPAPI / the keyring of the desktop). Linux without a keyring (a bare Ubuntu in a VM, many window managers)
// has none: then a key file of this program (userData/local-key.bin, only the user can read it) is used, like Chrome does ("basic text" store). Weaker, but the login survives a restart.
const localKey = () => {
  const f = path.join(app.getPath('userData'), 'local-key.bin');
  try { const k = fs.readFileSync(f); if (k.length === 32) return k; } catch { /* create */ }
  const k = require('crypto').randomBytes(32);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, k, { mode: 0o600 });
  return k;
};
const safeStorage = {
  systemAvailable: () => sysStorage.isEncryptionAvailable(),
  encryptString(text) {
    if (sysStorage.isEncryptionAvailable()) return sysStorage.encryptString(text);
    const crypto = require('crypto');
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', localKey(), iv);
    const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return Buffer.concat([Buffer.from('L1:'), iv, c.getAuthTag(), ct]);
  },
  decryptString(buf) {
    if (buf.subarray(0, 3).toString() === 'L1:') {
      const crypto = require('crypto');
      const d = crypto.createDecipheriv('aes-256-gcm', localKey(), buf.subarray(3, 15));
      d.setAuthTag(buf.subarray(15, 31));
      return Buffer.concat([d.update(buf.subarray(31)), d.final()]).toString('utf8');
    }
    return sysStorage.decryptString(buf);
  },
};
const nasSessions = new Map(); // connection id -> Syno (kept for the whole run, creds only in memory)
const nasGet = (id) => {
  const c = nasSessions.get(id);
  if (!c) throw new Error('Not connected to the NAS. Reconnect with Ctrl+F.');
  return c;
};
const MAC_LAN_HINT = 'On a Mac check System Settings > Privacy & Security > Local Network: Commander must be on there (if it is, switch it off and on), then connect again.';
const { errorText } = require('./errortext');
const nasWrap = (fn) => async (e, a) => {
  try {
    return await fn(e, a || {});
  } catch (err) {
    const text = errorText(err);
    const hint = isMac && /EHOSTUNREACH/.test(text) ? '\n' + MAC_LAN_HINT : '';
    return { error: text + hint, code: err.code };
  }
};
const rjoin = (a, b) => (a === '/' || !a ? '' : a.replace(/\/+$/, '')) + '/' + b;

ipcMain.handle('nas:connect', nasWrap(async (_e, { id, url, user, pass, otp, insecure }) => {
  if (!user) throw new Error('Enter the user name');
  const c = new Syno();
  await c.connect({ url, user, pass, otp, insecure });
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, base: c.base, route: c.route, lanFailed: c.lanFailed };
}));

// is a connection still alive? Not asked while files are being copied: a new login would end the transfer
ipcMain.handle('nas:ping', nasWrap(async (_e, { id, path: p }) => {
  if (jobs.size) return { ok: true };
  const c = nasGet(id);
  const answered = await volumes.within(c.list(p || '/').then(() => true), 20000, false);
  if (!answered) throw new Error('The server does not answer.');
  return { ok: true };
}));

// ---- torrents (torrent.js): a disk that can only be read; a film is played while it is fetched
const torrents = require('./torrent');
app.on('before-quit', () => torrents.shutdown());
/** file = a .torrent on this computer, or magnet -> { id, name }. The same torrent again: what is open already, with everything that was fetched */
ipcMain.handle('torrent:open', nasWrap(async (e, { jobId, file, magnet }) => {
  const ctx = mkCtx(e, jobId);
  const what = file ? await fsp.readFile(file) : (/btih:([0-9a-z]+)/i.exec(String(magnet)) || ['', String(magnet)])[1].toLowerCase();
  const id = 'torrent:' + require('crypto').createHash('sha1').update(what).digest('hex');
  if (nasSessions.has(id)) return { id, name: nasSessions.get(id).name };
  const t = new torrents.Torrentfs();
  jobs.set(jobId, ctx);
  ctx.abort = () => { t.close().catch(() => {}); };
  ctx.current = file || magnet;
  ctx.tick(true);
  try {
    await t.connect({ id, file, magnet, dir: await ownTemp() });
    if (ctx.cancel) throw new Error('cancelled');
    nasSessions.set(id, t);
    return { id, name: t.name };
  } catch (err) {
    await t.logout();
    if (ctx.cancel) return { cancelled: true };
    throw err;
  } finally {
    jobs.delete(jobId);
  }
}));
ipcMain.handle('torrent:warm', nasWrap((_e, { id, path: p }) => nasGet(id).warm(p)));
ipcMain.handle('torrent:cool', nasWrap((_e, { id }) => nasGet(id).cool()));
ipcMain.handle('torrent:status', nasWrap((_e, { id, path: p }) => nasGet(id).status(p)));

ipcMain.handle('nas:disconnect', nasWrap(async (_e, { id }) => {
  const c = nasSessions.get(id);
  nasSessions.delete(id);
  if (c) await c.logout();
  return { ok: true };
}));

ipcMain.handle('nas:list', nasWrap(async (_e, { id, path: p }) => ({ items: await nasGet(id).list(p) })));
ipcMain.handle('nas:mkdir', nasWrap(async (_e, { id, parent, name }) => { await nasGet(id).mkdir(parent, name); return { ok: true }; }));
ipcMain.handle('nas:rename', nasWrap(async (_e, { id, path: p, name }) => { await nasGet(id).rename(p, name); return { ok: true }; }));
ipcMain.handle('nas:delete', nasWrap(async (_e, { id, paths }) => { await nasGet(id).remove(paths); return { ok: true }; }));

/** download one remote file into a fresh temp folder (viewer / editor / open) */
ipcMain.handle('nas:temp', nasWrap(async (e, { id, path: p, jobId, size }) => {
  const c = nasGet(id);
  const dir = await ownTemp();
  const target = path.join(dir, p.split('/').pop());
  if (!jobId) { await c.download(p, target); return { file: target }; }
  // with a number it shows its progress and can be cancelled
  const ctx = mkCtx(e, jobId);
  let cur = null;
  ctx.abort = () => cur && cur.destroy();
  Object.assign(ctx, { total: size > 0 ? size : 0, fileTotal: size > 0 ? size : 0, filesTotal: 1, current: p, curSrc: p, curDst: target });
  jobs.set(jobId, ctx);
  try {
    await served(ctx, c.download(p, target, { onData: (n) => { ctx.done += n; ctx.fileDone = ctx.done; ctx.tick(); }, onReq: (r) => { cur = r; if (ctx.cancel) r.destroy(); } }));
  } catch (err) {
    if (ctx.cancel) return { cancelled: true };
    throw err;
  } finally { jobs.delete(jobId); }
  return ctx.cancel ? { cancelled: true } : { file: target }; // (cancelled in the last moment)
}));

/** upload a single local file (editor save) */
ipcMain.handle('nas:put', nasWrap(async (_e, { id, localFile, destFolder, name }) => {
  await nasGet(id).upload(localFile, destFolder, name, true);
  return { ok: true };
}));

const notCopied = (n) => `The connection was lost. Files that were not copied: ${n}`;
ipcMain.handle('nas:download', nasWrap(async (e, { id, jobId, base, items, destDir, rename, overwrite }) => {
  const c = nasGet(id);
  const ctx = mkCtx(e, jobId);
  jobs.set(jobId, ctx);
  let cur = null;
  ctx.abort = () => cur && cur.destroy();
  try {
    await fsp.mkdir(destDir, { recursive: true });
    const tasks = [];
    const plan = async (remote, target, it) => {
      if (ctx.cancel) return;
      if (it.isDir) {
        tasks.push({ dir: true, target });
        for (const ch of await served(ctx, c.list(remote))) await plan(rjoin(remote, ch.name), path.join(target, ch.name), ch);
      } else {
        tasks.push({ remote, target, mtime: it.mtime, size: it.size > 0 ? it.size : 0 });
        ctx.total += it.size > 0 ? it.size : 0;
        ctx.filesTotal = (ctx.filesTotal || 0) + 1;
      }
    };
    try {
      for (const it of items) await plan(rjoin(it.dir || base, it.name), path.join(destDir, items.length === 1 && rename ? rename : it.as || it.name), it);
    } catch (err) { if (!ctx.cancel) throw err; }
    for (const [i, t] of tasks.entries()) {
      if (ctx.cancel) break;
      try {
        if (t.dir) { await fsp.mkdir(t.target, { recursive: true }); continue; }
        if ((await exists(t.target)) && overwrite !== 'all') { ctx.skipped++; continue; }
        const part = t.target + '.cmdr-part';
        ctx.current = t.remote;
        ctx.curSrc = t.remote; ctx.curDst = t.target; ctx.fileTotal = t.size || 0; ctx.fileDone = 0;
        await fsp.mkdir(path.dirname(t.target), { recursive: true });
        try {
          await served(ctx, c.download(t.remote, part, { onData: (n) => { ctx.done += n; ctx.fileDone += n; ctx.tick(); }, onReq: (r) => { cur = r; if (ctx.cancel) r.destroy(); } }));
        } catch (err) {
          await fsp.rm(part, { force: true }).catch(() => {});
          if (ctx.cancel) break;
          throw err;
        }
        await fsp.rename(part, t.target);
        if (t.mtime > 0) { const d = new Date(t.mtime); await fsp.utimes(t.target, d, d).catch(() => {}); }
        ctx.filesDone = (ctx.filesDone || 0) + 1;
      } catch (err) {
        if (c.lost) { // every other file would fail, too
          let n = 0;
          for (const x of tasks.slice(i)) if (!x.dir && (overwrite === 'all' || !(await exists(x.target)))) n++;
          ctx.errors.push(notCopied(n));
          break;
        }
        ctx.errors.push(path.basename(t.target) + ': ' + err.message);
      }
    }
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel, skipped: ctx.skipped };
  } finally {
    jobs.delete(jobId);
  }
}));

ipcMain.handle('nas:upload', nasWrap(async (e, { id, jobId, sources, destPath, overwrite }) => {
  const c = nasGet(id);
  const ctx = mkCtx(e, jobId);
  jobs.set(jobId, ctx);
  let cur = null;
  ctx.abort = () => cur && cur.destroy();
  try {
    const entries = [];
    for (const s of sources) await walkPack(s, path.basename(s), entries, ctx, () => false);
    for (const [no, en] of entries.entries()) {
      if (ctx.cancel) break;
      try {
        const i = en.rel.lastIndexOf('/');
        const parent = i < 0 ? destPath : rjoin(destPath, en.rel.slice(0, i));
        const name = en.rel.slice(i + 1);
        if (en.dir) {
          try { await served(ctx, c.mkdir(parent, name)); } catch { /* already there, or created with the first file */ }
          continue;
        }
        ctx.current = en.abs;
        ctx.curSrc = en.abs; ctx.curDst = rjoin(parent, name); ctx.fileTotal = en.size || 0; ctx.fileDone = 0;
        await served(ctx, c.upload(en.abs, parent, name, overwrite === 'all', { onData: (n) => { ctx.done += n; ctx.fileDone += n; ctx.tick(); }, onReq: (r) => { cur = r; if (ctx.cancel) r.destroy(); } }));
        ctx.filesDone = (ctx.filesDone || 0) + 1;
      } catch (err) {
        if (ctx.cancel) break;
        if (c.lost) { ctx.errors.push(notCopied(entries.slice(no).filter((x) => !x.dir).length)); break; }
        // Windows says only "UNKNOWN" when it cannot fetch a file that is kept in the cloud (Dropbox, OneDrive: online-only)
        const why = err.code === 'UNKNOWN' && err.syscall === 'read' ? 'the file cannot be read. If it is kept only in the cloud (Dropbox, OneDrive), download it to this computer first.' : err.message;
        ctx.errors.push(path.basename(en.rel) + ': ' + why);
      }
    }
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel };
  } finally {
    jobs.delete(jobId);
  }
}));

// ---------------------------------------------------------------- the file database of a server (remotecatalog.js)
const remoteCatalog = require('./remotecatalog');
const catalogDir = () => path.join(app.getPath('userData'), 'server-catalogs');
ipcMain.handle('catalog:info', nasWrap(async (_e, { key }) => ({ info: remoteCatalog.summary(await remoteCatalog.load(catalogDir(), key)) })));
ipcMain.handle('catalog:search', nasWrap(async (_e, { key, params }) => {
  const data = await remoteCatalog.load(catalogDir(), key);
  if (!data) throw new Error('There is no database of this server yet.');
  return remoteCatalog.search(data, params);
}));
ipcMain.handle('catalog:delete', nasWrap(async (_e, { key }) => { await remoteCatalog.remove(catalogDir(), key); return { ok: true }; }));
ipcMain.handle('catalog:build', nasWrap(async (e, { jobId, id, key, name, root }) => {
  const c = nasGet(id);
  const ctx = mkCtx(e, jobId);
  jobs.set(jobId, ctx);
  let last = 0;
  try {
    const old = await remoteCatalog.load(catalogDir(), key);
    const walked = await remoteCatalog.crawl({ list: (dir) => served(ctx, c.list(dir)) }, root, {
      cancelled: () => ctx.cancel,
      onProgress: (p) => { if (Date.now() - last > 200) { last = Date.now(); e.sender.send('catalog:progress', { key, ...p }); } },
    });
    // a stopped scan does not replace a database that is there
    if (ctx.cancel && old) return { cancelled: true, info: remoteCatalog.summary(old) };
    return { cancelled: ctx.cancel, info: await remoteCatalog.save(catalogDir(), key, walked, name) };
  } catch (err) {
    if (ctx.cancel) return { cancelled: true };
    throw err;
  } finally {
    jobs.delete(jobId);
  }
}));

// Local streaming proxy: lets <video>/<audio> play a NAS file (with seeking) without downloading it first.
// Only reachable on 127.0.0.1 and only with a random token that the renderer gets from `nas:streamUrl`.
const nasToken = require('crypto').randomBytes(16).toString('hex');
let nasProxy = null;
let nasProxyPort = 0;
const nasFailed = new Map(); // what a server said instead of a file: ffmpeg itself only tells "5XX Server Error"
const MIME = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg',
};
const transcode = require('./transcode');
const tcPreps = new Map(); // prepared conversions: id -> { input, info }
function ensureNasProxy() {
  return new Promise((resolve) => {
    if (nasProxy) return resolve(nasProxyPort);
    nasProxy = require('http').createServer(async (req, res) => {
      let gone = false, asked = '';
      res.on('close', () => { gone = true; });
      try {
        const u = new URL(req.url, 'http://x');
        const parts = u.pathname.split('/');
        if (parts[1] === nasToken && parts[2] === 'tc') {
          // on-the-fly conversion through ffmpeg (see transcode.js)
          const prep = tcPreps.get(parts[3]);
          if (!prep) { res.writeHead(404); return res.end(); }
          const child = transcode.start(prep.input, prep.info, parseFloat(u.searchParams.get('t')) || 0, prep.audioOnly);
          res.writeHead(200, { 'Content-Type': prep.audioOnly ? 'audio/flac' : prep.info.hasVideo ? 'video/mp4' : 'audio/mp4', 'Cache-Control': 'no-store' });
          child.stdout.pipe(res);
          child.stderr.on('data', () => {});
          res.on('close', () => transcode.stop(child));
          return;
        }
        if (parts[1] !== nasToken || parts[2] !== 'nas') { res.writeHead(403); return res.end(); }
        const c = nasSessions.get(decodeURIComponent(parts[3] || ''));
        const rp = u.searchParams.get('p');
        if (!c || !rp) { res.writeHead(404); return res.end(); }
        asked = parts[3] + u.searchParams;
        const up = await c.openDownload(rp, req.headers.range);
        nasFailed.delete(asked);
        if (gone) return up.destroy(); // the player went away while the server was still asked: the connection must not stay open (an FTP server allows only a few)
        const h = { 'Content-Type': MIME[rp.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
        for (const k of ['content-length', 'content-range']) if (up.headers[k]) h[k] = up.headers[k];
        res.writeHead(up.statusCode === 206 || up.statusCode === 416 ? up.statusCode : 200, h); // 416: a range behind the end of the file
        up.pipe(res);
        res.on('close', () => up.destroy());
      } catch (err) {
        if (asked) nasFailed.set(asked, errorText(err));
        if (!res.headersSent) res.writeHead(502);
        res.end(errorText(err));
      }
    });
    nasProxy.listen(0, '127.0.0.1', () => {
      nasProxyPort = nasProxy.address().port;
      resolve(nasProxyPort);
    });
  });
}
/** probe a media source (local path or http URL) and register it for conversion; returns the base URL of the converted stream */
ipcMain.handle('media:prepare', nasWrap(async (_e, { kind, value, audioOnly }) => {
  const info = await transcode.probe(value).catch((e) => {
    let why;
    try { const u = new URL(value), parts = u.pathname.split('/'); if (parts[1] === nasToken && parts[2] === 'nas') why = nasFailed.get(parts[3] + u.searchParams); } catch { /* a file of this computer */ }
    throw why ? new Error('The server did not give the file: ' + why) : e;
  });
  const id = require('crypto').randomBytes(8).toString('hex');
  tcPreps.set(id, { input: value, info, audioOnly: !!audioOnly });
  if (tcPreps.size > 50) tcPreps.delete(tcPreps.keys().next().value);
  const port = await ensureNasProxy();
  return { id, url: `http://127.0.0.1:${port}/${nasToken}/tc/${id}`, ...info };
}));
ipcMain.handle('media:ffmpeg', () => transcode.available());

ipcMain.handle('nas:streamUrl', nasWrap(async (_e, { id, path: p }) => {
  nasGet(id);
  const port = await ensureNasProxy();
  return { url: `http://127.0.0.1:${port}/${nasToken}/nas/${encodeURIComponent(id)}?p=${encodeURIComponent(p)}` };
}));

// ---------------------------------------------------------------- SSH / SFTP (files like the NAS panel + an interactive console)

const { Sshfs } = require('./sshclient');
// COMMANDER_KNOWN_HOSTS: use another file for the trusted SSH host keys (like ssh's UserKnownHostsFile; handy for tests)
const knownHostsFile = () => process.env.COMMANDER_KNOWN_HOSTS || path.join(app.getPath('userData'), 'known_hosts.json');
const readKnownHosts = () => {
  try {
    return JSON.parse(fs.readFileSync(knownHostsFile(), 'utf8'));
  } catch {
    return {};
  }
};

/** trust on first use: remember the host key fingerprint; a changed key needs an explicit decision */
async function verifyHost(host, port, fp) {
  const known = readKnownHosts();
  const key = `${host}:${port}`;
  if (known[key] === fp) return true;
  const w = win && !win.isDestroyed() ? win : undefined;
  if (known[key]) {
    const r = await dialog.showMessageBox(w, {
      type: 'warning',
      title: 'Host key changed',
      message: `WARNING: the host key of ${key} has CHANGED.`,
      detail: `Known: ${known[key]}\nNow:   ${fp}\n\nThe server may have been reinstalled, or someone may be intercepting the connection.`,
      buttons: ['Cancel', 'Trust the new key'],
      defaultId: 0,
      cancelId: 0,
    });
    if (r.response !== 1) return false;
  } else {
    const r = await dialog.showMessageBox(w, {
      type: 'question',
      title: 'New SSH host',
      message: `Trust the host ${key}?`,
      detail: `Its key fingerprint is:\n${fp}\n\nCompare it with the fingerprint of your server if you can.`,
      buttons: ['Trust and connect', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (r.response !== 0) return false;
  }
  known[key] = fp;
  fs.mkdirSync(path.dirname(knownHostsFile()), { recursive: true });
  fs.writeFileSync(knownHostsFile(), JSON.stringify(known, null, 2));
  return true;
}

ipcMain.handle('ssh:connect', nasWrap(async (e, { id, host, port, user, pass, keyPath, passphrase }) => {
  const c = new Sshfs();
  await c.connect({
    host, port, user, pass, keyPath, passphrase, verifyHost,
    onClose: () => {
      if (nasSessions.get(id) === c) {
        nasSessions.delete(id);
        if (!e.sender.isDestroyed()) e.sender.send('ssh:closed', { id, connection: true });
      }
    },
  });
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, home: c.home, base: c.base };
}));

// FTP / FTPS and WebDAV: same session map and the same nas:* calls (list, copy, rename ...) as NAS and SSH
const { Ftpfs } = require('./ftpclient');
const { Davfs } = require('./davclient');
ipcMain.handle('ftp:connect', nasWrap(async (_e, { id, host, port, user, pass, security, insecure, keep, cmds }) => {
  const c = new Ftpfs();
  let h = String(host || '').trim().replace(/^ftps?:\/\//i, '').replace(/\/.*$/, '');
  const pm = /^([^:\[\]]+):(\d+)$/.exec(h); // host:port in one field, like Total Commander
  if (pm) { h = pm[1]; port = pm[2]; }
  await c.connect({ host: h, port, user, pass, security, insecure, keep, cmds: Array.isArray(cmds) ? cmds.map((x) => String(x).trim()).filter(Boolean) : [] });
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, home: c.home, base: c.base };
}));
ipcMain.handle('dav:connect', nasWrap(async (_e, { id, url, user, pass, insecure }) => {
  const c = new Davfs();
  await c.connect({ url, user, pass, insecure });
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, home: c.home, base: c.base, url: c.base + '/', insecure: c.insecure }; // the address that was found, for the record
}));

const { S3fs } = require('./s3client');
ipcMain.handle('s3:connect', nasWrap(async (_e, { id, url, user, pass, region, bucket, insecure }) => {
  const c = new S3fs();
  await c.connect({ url, user, pass, region, bucket, insecure });
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, home: c.home, base: c.base };
}));

// phones on a USB cable: the same calls again. The connection opens itself again when the phone was unplugged and plugged in
const phone = require('./phone');
ipcMain.handle('phone:list', nasWrap(async () => ({ devices: await phone.devices() })));
ipcMain.handle('phone:connect', nasWrap(async (_e, { id, device }) => {
  const old = nasSessions.get(id);
  if (old) return { ok: true, home: old.home };
  const c = new phone.Phonefs();
  await c.connect({ device });
  nasSessions.set(id, c);
  return { ok: true, home: c.home };
}));

// Local Network Drive (lnd/): a folder of another computer with Commander in the same network; the same calls again
const { Lnd } = require('./lnd');
let lndObj = null;
const lnd = () => (lndObj = lndObj || new Lnd({
  file: path.join(app.getPath('userData'), 'lnd.json'),
  seal: (t) => safeStorage.encryptString(t).toString('base64'),
  unseal: (t) => safeStorage.decryptString(Buffer.from(t, 'base64')),
  trash: (f) => shell.trashItem(f),
  tcp: +process.env.COMMANDER_LND_TCP || 0, udp: +process.env.COMMANDER_LND_UDP || 0, name: process.env.COMMANDER_LND_NAME, // (tests: two copies on one computer)
  changed: () => { if (win && !win.isDestroyed()) win.webContents.send('lnd:changed'); },
  ask: async ({ host, code, name, drive, ip, signal }) => {
    const w = win && !win.isDestroyed() ? win : undefined;
    if (host && w) { if (w.isMinimized()) w.restore(); w.flashFrame(true); }
    const r = await dialog.showMessageBox(w, {
      type: 'question',
      title: 'Local Network Drive',
      message: `Pair with "${name}"?\n\n${code}`,
      detail: (host ? `The computer "${name}" (${ip}) wants to use your shared folder "${drive}".` : `The computer "${name}" (${ip}) is asked at the same time.`) + '\n\nPair only if the other computer shows the same number.',
      buttons: ['The numbers are the same: pair', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      signal,
    });
    if (host && w && !w.isDestroyed()) w.flashFrame(false);
    return r.response === 0;
  },
}));
app.whenReady().then(() => lnd().start()).catch((e) => dlog('lnd', 'not started: ' + errorText(e)));
app.on('will-quit', () => { if (lndObj) lndObj.stop(); });
ipcMain.handle('lnd:info', nasWrap(async () => lnd().info()));
ipcMain.handle('lnd:set', nasWrap(async (_e, a) => ({ id: await lnd().set(a), info: lnd().info() })));
ipcMain.handle('lnd:remove', nasWrap(async (_e, { id }) => { await lnd().remove(id); return { info: lnd().info() }; }));
ipcMain.handle('lnd:removePeer', nasWrap(async (_e, { id, fp }) => { await lnd().removePeer(id, fp); return { info: lnd().info() }; }));
ipcMain.handle('lnd:find', nasWrap(async (_e, { address }) => ({ computers: await lnd().find(address) })));
ipcMain.handle('lnd:pair', nasWrap(async (_e, a) => lnd().pair(a)));
ipcMain.handle('lnd:connect', nasWrap(async (e, { id, host, port, fp, drive }) => {
  let c = null;
  const r = await lnd().connect({
    host, port: +port, fp: String(fp || ''), drive,
    onClose: () => {
      if (c && nasSessions.get(id) === c) {
        nasSessions.delete(id);
        if (!e.sender.isDestroyed()) e.sender.send('ssh:closed', { id, connection: true });
      }
    },
  });
  c = r.fs;
  const old = nasSessions.get(id);
  nasSessions.set(id, c);
  if (old) old.logout();
  return { ok: true, home: '/', host: r.host, port: r.port };
}));

ipcMain.handle('ssh:shell', nasWrap(async (e, { id, cols, rows }) => {
  const c = nasGet(id);
  if (c.type !== 'sftp') throw new Error('This connection has no console.');
  await c.openShell(
    { cols, rows },
    (d) => { if (!e.sender.isDestroyed()) e.sender.send('ssh:data', { id, data: d }); },
    () => { if (!e.sender.isDestroyed()) e.sender.send('ssh:closed', { id }); }
  );
  return { ok: true };
}));
ipcMain.handle('ssh:write', (_e, { id, data }) => {
  const c = nasSessions.get(id);
  if (c && c.writeShell) c.writeShell(typeof data === 'string' ? data : Buffer.from(data));
});
ipcMain.handle('ssh:resize', (_e, { id, cols, rows }) => {
  const c = nasSessions.get(id);
  if (c && c.resizeShell) c.resizeShell(cols, rows);
});
ipcMain.handle('dialog:saveFile', async (_e, { title, defaultPath, filters }) => {
  const r = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow() || win, { title, defaultPath, filters, properties: ['createDirectory', 'showOverwriteConfirmation'] });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('dialog:openFile', async (_e, { title, defaultPath, folder }) => {
  const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || win, { title, defaultPath, properties: folder ? ['openDirectory', 'createDirectory'] : ['openFile', 'showHiddenFiles'] });
  return r.canceled ? null : r.filePaths[0];
});

// ---------------------------------------------------------------- Dropbox / Google Drive (OAuth in the system browser)

const { Dropbox, GDrive, OneDrive } = require('./cloud');
const openBrowser = (url) => {
  if (process.env.COMMANDER_NO_BROWSER) console.log('[oauth] open this address:', url); // tests: no real browser
  else shell.openExternal(url);
};

/** Dropbox: sign in through the browser (the answer comes back to a local loopback address); returns the refresh token */
ipcMain.handle('cloud:dropboxSignIn', nasWrap(async (_e, { appKey, switchAccount }) => Dropbox.signIn({ appKey, openUrl: openBrowser, switchAccount })));

/** OneDrive: likewise */
ipcMain.handle('cloud:onedriveSignIn', nasWrap(async (_e, { appKey, switchAccount }) => OneDrive.signIn({ appKey, openUrl: openBrowser, switchAccount })));

/** Google: sign in through the browser (the answer comes back to a local loopback address); returns the refresh token */
ipcMain.handle('cloud:googleSignIn', nasWrap(async (_e, { clientId, clientSecret, switchAccount }) => {
  return GDrive.signIn({ clientId, clientSecret, openUrl: openBrowser, switchAccount });
}));

/**
 * Ready-made app keys: if src/main/oauth-defaults.json exists, the sign-in buttons work without any setup by the user.
 * { "google": { "clientId": "...", "clientSecret": "..." }, "dropbox": { "appKey": "..." } }
 */
// App keys of Google / Dropbox for the one-button sign-in: from oauth-defaults.json when the build has them, else from the copy cached in the
// user's profile, else downloaded ONCE from the download site (so that a build without the keys, e.g. the Mac one, still works at once).
const KEYS_URL = process.env.COMMANDER_KEYS_URL || 'https://altcom.cc/cfg-f43948e43a892dd3.json';
const hasKeys = (j) => !!(j && ((j.google && j.google.clientId) || (j.dropbox && j.dropbox.appKey) || (j.onedrive && j.onedrive.appKey)));
const readKeys = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
ipcMain.handle('cloud:defaults', async () => {
  const local = process.env.COMMANDER_NO_DEFAULTS ? null : readKeys(path.join(__dirname, 'oauth-defaults.json'));
  if (hasKeys(local)) return local;
  const cache = path.join(app.getPath('userData'), 'oauth-defaults.json');
  const cached = readKeys(cache);
  if (hasKeys(cached)) return cached;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(KEYS_URL, { signal: ctl.signal, headers: { 'User-Agent': 'Commander-keys/1' } });
    clearTimeout(t);
    if (r.ok) {
      const j = await r.json();
      if (hasKeys(j)) { try { await fsp.writeFile(cache, JSON.stringify(j), { mode: 0o600 }); } catch { /* no cache then */ } return j; }
    }
  } catch { /* offline: the connection window asks for the keys as before */ }
  return {};
});

/** the user closed the window while the browser sign-in was pending */
ipcMain.handle('cloud:cancelSignIn', () => { GDrive.cancelSignIn(); });

/** connect: kind 'dropbox' {appKey, refreshToken | code+verifier}  or  'gdrive' {clientId, clientSecret, refreshToken} */
ipcMain.handle('cloud:connect', nasWrap(async (_e, { id, kind, ...creds }) => {
  const c = kind === 'dropbox' ? new Dropbox() : kind === 'onedrive' ? new OneDrive() : new GDrive();
  const r = await c.connect(creds);
  const old = nasSessions.get(id);
  if (old) old.logout();
  nasSessions.set(id, c);
  return { ok: true, refreshToken: r.refreshToken, account: r.account };
}));

/** open an https address in the system browser (help links in the connection windows) */
ipcMain.handle('shell:openUrl', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.handle('nas:crypt', nasWrap(async (_e, { text, decrypt }) => {
  if (decrypt) return { text: safeStorage.decryptString(Buffer.from(text, 'base64')) };
  return { text: safeStorage.encryptString(text).toString('base64') };
}));

// settings kept in Dropbox (/Commander/settings.json); the saved Dropbox login is decrypted here, in the main process only
ipcMain.handle('settings:cloud', async (_e, { action, kind, appKey, clientId, encSecret, clientSecret, enc, dir, text, secrets, password }) => {
  try {
    const st = { kind: kind || 'dropbox', appKey, clientId, clientSecret, dir };
    dlog('sync', `${action} kind=${st.kind} password=${password ? 'yes, ' + password.length + ' chars' : 'no'} systemKeyStore=${safeStorage.systemAvailable()}`);
    if (st.kind !== 'local') {
      st.token = safeStorage.decryptString(Buffer.from(enc, 'base64'));
      if (encSecret) st.clientSecret = safeStorage.decryptString(Buffer.from(encSecret, 'base64'));
    }
    const ss = require('./settingsync');
    const res = action === 'pull' ? await ss.pull(st, password) : await ss.push(st, text, secrets, password);
    dlog('sync', `${action} finished: ` + JSON.stringify(Object.fromEntries(Object.entries(res || {}).map(([k, v]) => [k, typeof v === 'string' && v.length > 80 ? `<${v.length} chars>` : k === 'secrets' && v ? `<${Object.keys(v).length} items>` : v]))));
    return res;
  } catch (err) {
    dlog('sync', 'ERROR ' + (err && err.stack || err));
    return { error: err.message };
  }
});

// ---------------------------------------------------------------- compare / synchronize folders

const SYNC_TOL = 2000; // ms: FAT/zip timestamps are only accurate to 2 seconds

async function walkTree(root, rel, side, map, subdirs, ctx) {
  let ents;
  try {
    ents = await fsp.readdir(rel ? path.join(root, ...rel.split('/')) : root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of ents) {
    if (ctx.cancel) return;
    if (d.isSymbolicLink()) continue;
    const r = rel ? rel + '/' + d.name : d.name;
    let st;
    try {
      st = await fsp.stat(path.join(root, ...r.split('/')));
    } catch {
      continue;
    }
    const key = isWin || isMac ? r.toLowerCase() : r;
    const e = map.get(key) || { rel: r, l: null, r: null };
    e[side] = { size: st.isDirectory() ? -1 : st.size, mtime: st.mtimeMs, isDir: st.isDirectory() };
    if (side === 'l') e.rel = r;
    map.set(key, e);
    ctx.current = r;
    ctx.tick();
    if (st.isDirectory() && subdirs) await walkTree(root, r, side, map, subdirs, ctx);
  }
}

async function sameContent(a, b) {
  const fa = await fsp.open(a, 'r');
  const fb = await fsp.open(b, 'r');
  try {
    const ba = Buffer.allocUnsafe(1 << 20);
    const bb = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const [x, y] = await Promise.all([fa.read(ba, 0, ba.length, null), fb.read(bb, 0, bb.length, null)]);
      if (x.bytesRead !== y.bytesRead) return false;
      if (!x.bytesRead) return true;
      if (Buffer.compare(ba.subarray(0, x.bytesRead), bb.subarray(0, y.bytesRead)) !== 0) return false;
    }
  } finally {
    await fa.close();
    await fb.close();
  }
}

ipcMain.handle('sync:compare', async (e, { id, left, right, subdirs, byContent }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  try {
    const map = new Map();
    await walkTree(left, '', 'l', map, subdirs, ctx);
    await walkTree(right, '', 'r', map, subdirs, ctx);
    const rows = [];
    for (const en of map.values()) {
      if (ctx.cancel) break;
      const { l, r } = en;
      let state;
      if (l && r) {
        if (l.isDir && r.isDir) continue; // same folder on both sides: only its content matters
        if (l.isDir !== r.isDir) state = 'diff';
        else {
          const dt = l.mtime - r.mtime;
          if (Math.abs(dt) <= SYNC_TOL) state = l.size === r.size ? 'eq' : 'diff';
          else if (byContent && l.size === r.size && (await sameContent(path.join(left, ...en.rel.split('/')), path.join(right, ...en.rel.split('/'))))) state = 'eq';
          else state = dt > 0 ? 'newerL' : 'newerR';
        }
      } else state = l ? 'left' : 'right';
      rows.push({ rel: en.rel, isDir: !!((l && l.isDir) || (r && r.isDir)), l, r, state });
    }
    rows.sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()));
    return { rows, cancelled: ctx.cancel };
  } catch (err) {
    return { rows: [], error: err.message };
  } finally {
    jobs.delete(id);
  }
});

/** actions: [{ rel, isDir, dir: 'R' (left->right) | 'L' (right->left) }] */
ipcMain.handle('sync:run', async (e, { id, left, right, actions }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  try {
    const jobsList = [];
    for (const a of actions) {
      const parts = a.rel.split('/');
      if (parts.some((p) => !p || p === '..')) {
        ctx.errors.push(a.rel + ': bad path');
        continue;
      }
      const from = a.dir === 'R' ? left : right;
      const to = a.dir === 'R' ? right : left;
      jobsList.push({ src: path.join(from, ...parts), dst: path.join(to, ...parts), isDir: a.isDir });
    }
    for (const j of jobsList) {
      if (j.isDir) continue;
      try {
        ctx.total += (await fsp.stat(j.src)).size;
      } catch {}
    }
    for (const j of jobsList) {
      if (ctx.cancel) break;
      try {
        if (j.isDir) {
          await fsp.mkdir(j.dst, { recursive: true });
          continue;
        }
        const st = await fsp.stat(j.src);
        await fsp.mkdir(path.dirname(j.dst), { recursive: true });
        const t = { src: j.src, target: j.dst, size: st.size, mtime: st.mtime, mode: st.mode };
        try {
          await copyFileWithProgress(t, ctx);
        } catch (err) {
          if (err.code !== 'EPERM' && err.code !== 'EACCES') throw err;
          await fsp.chmod(j.dst, 0o666); // read-only target: make it writable once and retry
          await copyFileWithProgress(t, ctx);
        }
      } catch (err) {
        ctx.errors.push(path.basename(j.src) + ': ' + err.message);
      }
    }
    ctx.tick(true);
    return { errors: ctx.errors, cancelled: ctx.cancel };
  } catch (err) {
    return { errors: [err.message], cancelled: false };
  } finally {
    jobs.delete(id);
  }
});

// ---------------------------------------------------------------- batch rename

/**
 * Rename many items of one folder. Chains (a->b, b->c) and case-only renames on a
 * case-insensitive disk are handled by going through temporary names first.
 */
ipcMain.handle('fs:renameBatch', async (_e, { dir, pairs }) => {
  const errors = [];
  const from = new Set(pairs.map((p) => fold(path.join(dir, p.from))));
  const needTemp = pairs.some((p) => from.has(fold(path.join(dir, p.to))));
  const staged = [];
  let n = 0;
  const stamp = Date.now().toString(36);
  for (const p of pairs) {
    const src = path.join(dir, p.from);
    const dst = path.join(dir, p.to);
    try {
      if (needTemp) {
        const tmp = path.join(dir, `.${stamp}_${n++}.mr-tmp`);
        await fsp.rename(src, tmp);
        staged.push({ tmp, src, dst });
      } else {
        if (await exists(dst)) throw new Error('target already exists');
        await fsp.rename(src, dst);
      }
    } catch (err) {
      errors.push(`${p.from}: ${err.message}`);
    }
  }
  for (const s of staged) {
    try {
      if (await exists(s.dst)) throw new Error('target already exists');
      await fsp.rename(s.tmp, s.dst);
    } catch (err) {
      errors.push(`${path.basename(s.src)}: ${err.message}`);
      // the original name back; when another file of the list has it by now, a free one like it: nothing is overwritten
      const { dir: d, name, ext } = path.parse(s.src);
      let back = s.src;
      for (let i = 2; await exists(back); i++) back = path.join(d, `${name} (${i})${ext}`);
      try { await fsp.rename(s.tmp, back); } catch { /* it keeps the temporary name */ }
    }
  }
  return { errors };
});

// ---------------------------------------------------------------- search (engine in searchengine.js)

// ---------------------------------------------------------------- file name index (fileindex.js + fileindex-worker.js)
const fileindex = require('./fileindex');
const indexSend = (ch, payload) => { for (const w of BrowserWindow.getAllWindows()) { try { w.webContents.send(ch, payload); } catch { /* window gone */ } } };
ipcMain.handle('index:init', async (_e, cfg) => { try { return await fileindex.init(app.getPath('userData'), indexSend, cfg); } catch (err) { return { error: err.message }; } });
ipcMain.handle('index:status', () => fileindex.getStatus());
ipcMain.handle('index:build', (_e, cfg) => { fileindex.start(app.getPath('userData'), indexSend); fileindex.build(cfg); return fileindex.getStatus(); });
ipcMain.handle('index:stop', () => { fileindex.stop(); return true; });
ipcMain.handle('index:clear', () => { fileindex.clear(); return true; });
ipcMain.handle('index:off', () => { fileindex.stopWorker(); return true; });
// The quit waits until the index thread is gone (at most 2 s) and the faces that were found are saved. If something else still holds the process 5 s after that, it is ended by force.
let quitting = '';
app.on('before-quit', (e) => {
  if (quitting === 'ready') return;
  e.preventDefault(); // (asked again meanwhile, by the last window that closes: it waits, too)
  if (quitting) return;
  quitting = 'waits';
  const others = Promise.race([Promise.all([fileindex.shutdown(), require('./heic').stopWorker()]), new Promise((r) => setTimeout(r, 2000))]);
  Promise.allSettled([others, faces.shutdown()]).then(() => { quitting = 'ready'; app.quit(); });
});
// macOS: a thread that waits in a system call (a folder of iCloud, for example) can block the very end of the process, where no timer of ours runs
// any more. A small watchdog outside the program ends it after 8 s - only if that process number still belongs to this program.
app.on('quit', () => {
  setTimeout(() => process.exit(0), 5000).unref();
  if (process.platform === 'darwin') {
    const env = { ...process.env, CMDR_PID: String(process.pid), CMDR_EXE: process.execPath }; // handed over as variables, not as part of the command
    require('child_process').spawn('/bin/sh', ['-c', 'sleep 8; [ "$(ps -o comm= -p "$CMDR_PID")" = "$CMDR_EXE" ] && kill -9 "$CMDR_PID"'], { env, detached: true, stdio: 'ignore' }).unref();
  }
});

ipcMain.handle('search:run', async (e, { id, params }) => {
  const ctx = { cancel: false };
  jobs.set(id, ctx);
  // the photos of one person: the map of the faces knows them, the engine applies everything else to these files
  if (params.person) { const of = { person: params.person, roots: params.roots || params.selected || [], depth: params.depth }; params = { ...params, roots: [], selected: await faces.photosFor(of), useIndex: false, archives: false }; }
  if (params.useIndex && fileindex.canServe(params)) {
    // names / sizes / dates from the index: no disk access
    ctx.abort = () => fileindex.cancel(id);
    try {
      const r = await fileindex.search(id, params, (items) => e.sender.send('search:batch', { id, items, cur: '' }));
      return { count: r.count, groups: 0, stats: null, cancelled: ctx.cancel || r.cancelled, ms: r.ms, fromIndex: true };
    } finally {
      jobs.delete(id);
    }
  }
  try {
    const res = await require('./searchengine').run(params, {
      cancelled: () => ctx.cancel,
      emit: (items, cur) => e.sender.send('search:batch', { id, items, cur }),
      // every file of a zip, one at a time, with a reader for its contents
      zipEach: async (file, cb) => {
        const { z, entries } = await listZip(file);
        try {
          for (const en of entries) {
            if (ctx.cancel) break;
            const n = normName(en.fileName);
            if (!n || isDirEntry(en)) continue;
            const i = n.lastIndexOf('/');
            const meta = { name: n.slice(i + 1), inner: i < 0 ? '' : n.slice(0, i), size: en.uncompressedSize, mtime: en.getLastModDate().getTime() };
            const read = () => new Promise((res) => {
              z.openReadStream(en, (err, s) => {
                if (err) return res(null);
                const c = [];
                s.on('data', (d) => c.push(d));
                s.on('end', () => res(Buffer.concat(c)));
                s.on('error', () => res(null));
              });
            });
            await cb(meta, read);
          }
        } finally {
          z.close();
        }
      },
      zipEntries: async (file) => {
        const { z, entries } = await listZip(file);
        z.close();
        const out = [];
        for (const en of entries) {
          const n = normName(en.fileName);
          if (!n || isDirEntry(en)) continue;
          const i = n.lastIndexOf('/');
          out.push({ name: n.slice(i + 1), inner: i < 0 ? '' : n.slice(0, i), size: en.uncompressedSize, mtime: en.getLastModDate().getTime() });
        }
        return out;
      },
    });
    return res;
  } catch (err) {
    return { count: 0, error: err.message, cancelled: ctx.cancel, ms: 0 };
  } finally {
    jobs.delete(id);
  }
});

ipcMain.handle('op:delete', async (_e, { sources, permanent }) => {
  const errors = [];
  for (const s of sources) {
    try {
      if (permanent) await fsp.rm(s, { recursive: true, force: true });
      else await shell.trashItem(s);
    } catch (err) {
      errors.push(`${s}: ${err.message}`);
    }
  }
  return { errors };
});

ipcMain.handle('op:mkdir', async (_e, p) => {
  try {
    await fsp.mkdir(p, { recursive: true });
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('shell:open', async (_e, p) => {
  const r = await shell.openPath(p);
  return r || null;
});

ipcMain.handle('shell:run', async (_e, cmd, cwd) => {
  try {
    if (!isWin && !isMac) {
      // Linux: no built-in terminal, so look for an installed terminal emulator and keep it open after the command ends
      const script = `${cmd}\n_rc=$?; echo; echo "[exit code $_rc] - press Enter to close"; read _x`;
      const list = [
        ['x-terminal-emulator', ['-e', 'bash', '-c', script]],
        ['gnome-terminal', ['--', 'bash', '-c', script]],
        ['konsole', ['-e', 'bash', '-c', script]],
        ['xfce4-terminal', ['-x', 'bash', '-c', script]],
        ['mate-terminal', ['-x', 'bash', '-c', script]],
        ['lxterminal', ['-e', 'bash', '-c', script]],
        ['tilix', ['-e', 'bash', '-c', script]],
        ['alacritty', ['-e', 'bash', '-c', script]],
        ['kitty', ['bash', '-c', script]],
        ['xterm', ['-e', 'bash', '-c', script]],
      ];
      let cwdOk = cwd;
      try { if (!cwd || !fs.statSync(cwd).isDirectory()) cwdOk = undefined; } catch { cwdOk = undefined; }
      for (const [exe, args] of list) {
        const started = await new Promise((resolve) => {
          let child;
          try { child = spawn(exe, args, { cwd: cwdOk, detached: true, stdio: 'ignore' }); } catch { resolve(false); return; }
          child.once('error', () => resolve(false));
          child.once('spawn', () => { child.unref(); resolve(true); });
        });
        if (started) return null;
      }
      return 'No terminal emulator found (tried x-terminal-emulator, gnome-terminal, konsole, xfce4-terminal, xterm...)';
    }
    if (isWin) {
      spawn('cmd.exe', require('./cmdline').windowArgs(cmd), {
        cwd,
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true,
      }).unref();
    } else if (isMac) {
      const esc = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const line = `cd '${cwd.replace(/'/g, "'\\''")}'; ${cmd}`;
      spawn('osascript', ['-e', 'tell application "Terminal" to activate', '-e', `tell application "Terminal" to do script "${esc(line)}"`], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    }
    return null;
  } catch (err) {
    return err.message;
  }
});

// favourite folders of Total Commander (wincmd.ini, section [DirMenu]): menuN=name / cmdN=cd path
ipcMain.handle('hotlist:importTC', async () => {
  const cands = [process.env.COMMANDER_TC_INI, process.env.APPDATA && path.join(process.env.APPDATA, 'GHISLER', 'wincmd.ini')].filter(Boolean);
  for (const f of cands) {
    let txt;
    try { txt = await fsp.readFile(f); } catch { continue; }
    const lines = new TextDecoder('windows-1251').decode(txt).split(/\r?\n/);
    const kv = {};
    let inSec = false;
    for (const line of lines) {
      const h = /^\s*\[(.*)\]\s*$/.exec(line);
      if (h) { inSec = h[1].toLowerCase() === 'dirmenu'; continue; }
      const i = line.indexOf('=');
      if (inSec && i > 0) kv[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    const items = [];
    for (let n = 1; kv['menu' + n] !== undefined; n++) {
      const name = kv['menu' + n].replace(/^&/, '');
      const mm = /^cd\s+(.+)$/i.exec(kv['cmd' + n] || '');
      if (!mm || !name || name === '-') continue;
      const p = mm[1].trim().replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (_x, v) => process.env[v] || process.env[v.toUpperCase()] || '');
      items.push({ name, path: p });
    }
    return { items, file: f };
  }
  return { items: [], file: null };
});

// ---------------------------------------------------------------- HEIC pictures (heic.js): shown, previewed and converted
const heic = require('./heic');
/** a nativeImage of a HEIC file's bytes */
async function heicImage(bytes) {
  const p = await heic.decode(bytes);
  return require('electron').nativeImage.createFromBitmap(p.data, { width: p.width, height: p.height });
}
/** the picture of a file with a .heic name, however it can be read: -> { img } or { raw } (bytes the page shows by itself) */
async function openHeic(file, bytes) {
  const kind = heic.sniff(bytes);
  // the name says HEIC, the content is something else (phones and sync tools do that): it is shown as what it is
  if (kind && kind !== 'heif' && kind !== 'tiff') {
    const img = require('electron').nativeImage.createFromBuffer(bytes);
    return img.isEmpty() ? { raw: bytes, kind } : { img, raw: bytes, kind };
  }
  let first;
  try { return { img: await heicImage(bytes), kind: 'heif' }; } catch (e) { first = e; }
  // our decoder cannot: the system may have a codec for it (Windows HEIF extensions, macOS) ...
  try {
    const img = await require('electron').nativeImage.createThumbnailFromPath(file, { width: 4096, height: 4096 });
    if (img && !img.isEmpty()) return { img, kind: 'heif' };
  } catch { /* no system codec */ }
  // ... or ffmpeg can (for example a picture coded with AV1)
  const ffmpeg = ffmpegBinary();
  if (ffmpeg) {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'commander-thumb-'));
    try {
      const out = path.join(dir, 'p.png');
      await new Promise((resolve, reject) => require('child_process').execFile(ffmpeg, ['-v', 'error', '-nostdin', '-y', '-i', file, '-frames:v', '1', out], { windowsHide: true, timeout: 30000 }, (err) => (err ? reject(err) : resolve())));
      const img = require('electron').nativeImage.createFromPath(out);
      if (!img.isEmpty()) return { img, kind: 'heif' };
    } catch { /* not for ffmpeg either */ } finally { fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  throw new Error(`${first.message} (${heic.describe(bytes)}; ${bytes.length} bytes)`);
}
/** the picture made smaller until it fits into max x max */
function scaled(img, max) {
  const s = img.getSize();
  if (Math.max(s.width, s.height) <= max) return img;
  return img.resize({ ...(s.width >= s.height ? { width: max } : { height: max }), quality: 'good' });
}
// for the viewer and quick view: a JPEG that the page can show (max = the longer side, 0 = as it is)
ipcMain.handle('heic:view', async (_e, { file, max }) => {
  try {
    const bytes = await heic.readHeic(file);
    const got = await openHeic(file, bytes);
    if (got.raw) return { data: got.raw, size: bytes.length }; // already something the page can show
    let img = got.img;
    const { width, height } = img.getSize();
    if (max) img = scaled(img, max);
    const jpeg = heic.jpegWithMeta(img.toJPEG(92), { icc: heic.heicMeta(bytes).icc });
    return { data: jpeg, size: bytes.length, width, height };
  } catch (err) {
    return { error: err.message };
  }
});

/** HEIC -> JPG and JPG / PNG -> HEIC into destDir. Nothing is overwritten. */
ipcMain.handle('heic:convert', async (e, { id, files, destDir, quality }) => {
  const ctx = mkCtx(e, id);
  jobs.set(id, ctx);
  const hold = {};
  ctx.abort = () => hold.kill && hold.kill();
  try {
    const list = [];
    for (const f of files) {
      const st = await fsp.stat(f).catch(() => null);
      list.push({ f, st });
      ctx.total += st ? st.size : 0;
    }
    ctx.filesTotal = list.length;
    await fsp.mkdir(destDir, { recursive: true });
    for (const { f, st } of list) {
      if (ctx.cancel) break;
      const name = path.basename(f);
      const toJpg = heic.isHeic(f);
      const target = path.join(destDir, name.replace(/\.[^.]+$/, '') + (toJpg ? '.jpg' : '.heic'));
      ctx.current = f; ctx.curSrc = f; ctx.curDst = target; ctx.fileTotal = st ? st.size : 0; ctx.fileDone = 0;
      ctx.tick(true);
      try {
        if (!st) throw new Error('the file is not there');
        if (!toJpg && !heic.isHeicSource(f)) throw new Error('only HEIC, JPG and PNG pictures can be converted');
        if (await fsp.stat(target).then(() => true, () => false)) throw new Error(path.basename(target) + ' exists already in the target folder (it was not overwritten)');
        if (toJpg) {
          const bytes = await heic.readHeic(f);
          const meta = heic.heicMeta(bytes);
          const got = await openHeic(f, bytes);
          if (ctx.cancel) break;
          if (got.kind === 'jpeg') await fsp.writeFile(target, bytes, { flag: 'wx' }); // it is a JPEG already, only the name was wrong
          else if (!got.img) throw new Error(heic.describe(bytes));
          else await fsp.writeFile(target, heic.jpegWithMeta(got.img.toJPEG(heic.clampQuality(quality)), { exif: heic.uprightExif(meta.exif), icc: meta.icc }), { flag: 'wx' });
        } else {
          await heic.toHeicFile(f, target, { quality, hold, ffmpeg: ffmpegBinary() });
        }
        await fsp.utimes(target, st.atime, st.mtime).catch(() => {}); // the date of the photo stays
        ctx.filesDone = (ctx.filesDone || 0) + 1;
      } catch (err) {
        if (ctx.cancel) break;
        ctx.errors.push(name + ': ' + err.message);
      }
      ctx.done += st ? st.size : 0;
      ctx.tick(true);
    }
    return { errors: ctx.errors, cancelled: ctx.cancel };
  } catch (err) {
    return { errors: [err.message], cancelled: ctx.cancel };
  } finally {
    jobs.delete(id);
  }
});
function ffmpegBinary() {
  try {
    const f = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
    return fs.existsSync(f) ? f : null;
  } catch { return null; }
}

// thumbnails for the thumbnail view: the system's own (video frames, images, PDF, documents) via Electron; null when there is none
const thumbCache = new Map();
ipcMain.handle('thumb:get', async (_e, { file, size, key }) => {
  if (thumbCache.has(key)) return thumbCache.get(key);
  let url = null;
  try {
    const img = await require('electron').nativeImage.createThumbnailFromPath(file, { width: size, height: size });
    if (img && !img.isEmpty()) url = img.toDataURL();
  } catch { /* no thumbnail handler / unsupported platform */ }
  if (!url && heic.isHeic(file)) {
    try { const got = await openHeic(file, await heic.readHeic(file)); if (got.img) url = scaled(got.img, size).toDataURL(); } catch { /* damaged: the file icon stays */ }
  }
  if (thumbCache.size > 4000) thumbCache.clear();
  thumbCache.set(key, url);
  return url;
});

// thumbnails of the files of a remote panel (Dropbox, Google Drive, Synology NAS, SSH): the service's own preview when it has one,
// else a small picture is downloaded and scaled. Nothing is stored on disk (the temp copy is removed at once).
const REMOTE_IMG = /\.(jpe?g|png|gif|bmp|webp|tiff?|ico)$/i;
const REMOTE_PREVIEW = /\.(jpe?g|png|gif|bmp|webp|tiff?|heic|pdf|docx?|xlsx?|pptx?|mp4|mov|mkv|avi|m4v|webm|psd|svg)$/i; // what the services preview
ipcMain.handle('thumb:remote', async (_e, { id, path: rpath, size, key, fsize }) => {
  if (thumbCache.has(key)) return thumbCache.get(key);
  let url = null;
  try {
    const c = nasGet(id);
    const ne = require('electron').nativeImage;
    const toUrl = (buf) => {
      if (!buf || !buf.length) return null;
      const img = ne.createFromBuffer(buf);
      if (!img || img.isEmpty()) return null;
      const sz = img.getSize();
      const big = Math.max(sz.width, sz.height);
      return (big > size ? img.resize(sz.width >= sz.height ? { width: size } : { height: size }) : img).toDataURL();
    };
    if (c && typeof c.thumbnail === 'function' && REMOTE_PREVIEW.test(rpath)) {
      try { url = toUrl(await c.thumbnail(rpath)); } catch { /* fall through to the download */ }
    }
    if (!url && c && REMOTE_IMG.test(rpath) && (!fsize || fsize <= 6 * 1024 * 1024)) {
      // no preview from the service: a small picture is fetched and scaled here
      const tmp = path.join(os.tmpdir(), `commander-thumb-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(rpath)}`);
      try {
        await c.download(rpath, tmp, {});
        url = toUrl(await fsp.readFile(tmp));
      } finally { fsp.rm(tmp, { force: true }).catch(() => {}); }
    }
    if (!url && c && heic.isHeic(rpath) && (!fsize || fsize <= 25 * 1024 * 1024)) {
      const tmp = path.join(os.tmpdir(), `commander-thumb-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.heic`);
      try {
        await c.download(rpath, tmp, {});
        const got = await openHeic(tmp, await heic.readHeic(tmp));
        if (got.img) url = scaled(got.img, size).toDataURL();
      } finally { fsp.rm(tmp, { force: true }).catch(() => {}); }
    }
  } catch { /* the session is gone, the file is not readable: no picture */ }
  if (thumbCache.size > 4000) thumbCache.clear();
  thumbCache.set(key, url);
  return url;
});

// chip music (AY / YM): a track is rendered to a WAV in a worker thread, from a local file or from the stream URL of a remote panel
const aymusic = require('./aymusic');
ipcMain.handle('ay:render', async (_e, { file, url, ext }) => {
  try {
    let bytes;
    if (file) bytes = await fs.promises.readFile(file);
    else if (url && /^http:\/\/127\.0\.0\.1[:\/]/.test(url)) bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
    else return { error: 'No file.' };
    if (bytes.length > 16 << 20) return { error: 'The file is too big for a chip music module.' };
    const r = await aymusic.render(bytes, String(ext || '').toLowerCase());
    return r.error ? r : { wav: r.wav, title: r.title, seconds: r.seconds, format: r.format };
  } catch (err) { return { error: err.message }; }
});
ipcMain.handle('ay:exts', () => aymusic.AY_EXTS);
app.on('before-quit', () => aymusic.shutdown());
ipcMain.handle('winscp:list', async (_e, { iniPath }) => { try { return await require('./winscp').list(iniPath); } catch (err) { return { error: err.message }; } });

// ---------------------------------------------------------------- plugins (emulators downloaded from the site, see plugins.js)
let pluginManager = null;
function plugins() {
  if (!pluginManager) {
    pluginManager = require('./plugins').create({
      dir: path.join(app.getPath('userData'), 'plugins'), // everything of the program is in its one data folder
      index: require('./plugin-index.json'),
      url: process.env.COMMANDER_PLUGINS_URL || undefined,
      appVersion: app.getVersion(),
      log: (t) => dlog('plugins', t),
      onChange: (id) => pluginrun.closeWindow(id),
    });
  }
  return pluginManager;
}
let biosFiles = null;
const bios = () => (biosFiles = biosFiles || require('./pluginbios').create({ folder: (id) => plugins().folderOf(id), legacy: path.join(app.getPath('userData'), 'plugin-bios') }));
const pluginOf = (id) => { const m = plugins().installed(id); if (!m) throw new Error('The plugin is not installed'); return m; };
const pluginCall = (fn) => async (...a) => { try { return await fn(...a); } catch (err) { dlog('plugins', 'ERROR ' + (err.stack || err)); return { error: err.message === 'fetch failed' ? 'No connection to the plugin server' : err.message }; } };
ipcMain.handle('plugins:list', pluginCall(async (_e, o) => {
  const r = await plugins().list(o || {});
  return { ...r, plugins: r.plugins.map((p) => (p.installed ? { ...p, biosFiles: bios().slots(p), machine: bios().machine(p) } : p)) };
}));
ipcMain.handle('plugins:install', pluginCall((e, { id }) => {
  let last = 0;
  return plugins().install(id, (p) => { if (Date.now() - last > 150 && !e.sender.isDestroyed()) { last = Date.now(); e.sender.send('plugins:progress', p); } });
}));
ipcMain.handle('plugins:installFile', pluginCall((_e, { file }) => plugins().installFile(file)));
ipcMain.handle('plugins:remove', pluginCall((_e, { id }) => plugins().remove(id)));
ipcMain.handle('plugins:run', pluginCall((_e, o) => pluginrun.open(o, { plugins: plugins(), BrowserWindow, dialog, bios: bios(), tmpDir: os.tmpdir(), onRom: (x) => { if (win && !win.isDestroyed()) win.webContents.send('plugins:rom', x); } })));
ipcMain.handle('plugins:biosDrop', pluginCall((_e, { id, name, data }) => (data && data.byteLength <= 1e6 ? bios().add(pluginOf(id), data, name) : { bad: 'unknown' })));
ipcMain.handle('plugins:msxArchive', async (_e, { file }) => {
  const dir = await ownTemp();
  let r = null;
  try { r = await require('./msxarchive').find(file, dir, { sevenzip, isMsxRom: pluginrun.isMsxRom, isMsxBasic: pluginrun.isMsxBasic }); } catch { /* damaged, or with a password: it opens as an archive */ }
  if (r) tempDirs.add(dir); else fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  return r;
});
ipcMain.handle('plugins:isMsxRom', async (_e, { file }) => { try { return await pluginrun.isMsxRom(file); } catch { return false; } });
ipcMain.handle('plugins:isSegaRom', async (_e, { file }) => { try { return await pluginrun.isSegaRom(file); } catch { return false; } });
ipcMain.handle('plugins:isMsxBasic', async (_e, { file }) => { try { return await pluginrun.isMsxBasic(file); } catch { return false; } });
ipcMain.handle('plugins:byContent', async (_e, { list, file }) => { try { return await pluginrun.byContent(list, file); } catch { return list.map((x) => x.id); } });
ipcMain.handle('plugins:isArcade', async (_e, { file }) => { try { return await require('./arcade').isArcade(file); } catch { return false; } });
ipcMain.handle('plugins:cpcArchive', (_e, { file, name }) => require('./cpcarchive').isCpcArchive(file, name));
ipcMain.handle('plugins:isDos', async (_e, { file }) => { try { return (await pluginrun.isDosProgram(file)) && { go32: await pluginrun.isGo32(file) }; } catch { return false; } });
ipcMain.handle('plugins:bios', pluginCall((_e, { id, name, file }) => { bios().set(pluginOf(id), String(name), file || ''); return { ok: true }; }));
ipcMain.handle('plugins:machine', pluginCall((_e, { id, machine }) => { bios().setMachine(pluginOf(id), String(machine)); return { ok: true }; }));

// ---------------------------------------------------------------- updates
// latest.json on the download site: { version, notes, win: { url, sha256 }, mac: { command } }. COMMANDER_UPDATE_URL overrides the address (tests).
// The download site (altcom.cc) both have latest.json: the newer one wins, the files are tried
// in the order of the "urls" list of the entry (mirror first, then the main site).
const UPDATE_URLS = process.env.COMMANDER_UPDATE_URL ? [process.env.COMMANDER_UPDATE_URL] : ['https://altcom.cc/latest.json'];
/**
 * Asks the site: when the first try does not get through, the second one goes the way of the system (its proxy, VPN and certificates, which Node.js
 * does not know), then once more after a moment. ms: each try has this time for its answer and for read(answer).
 */
async function siteFetch(url, o, ms, read = (r) => r) {
  let last;
  for (const [i, way] of [fetch, (...a) => require('electron').net.fetch(...a), fetch].entries()) {
    if (i === 2) await new Promise((r) => setTimeout(r, 1000));
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try { return await read(await way(url, { ...o, cache: 'no-store', signal: ctl.signal })); } catch (e) { last = e; dlog('update', `${url}: try ${i + 1} failed: ${netReason(e)}`); } finally { clearTimeout(t); }
  }
  throw last;
}
/** "fetch failed" says nothing: the reason is behind it */
const netReason = (e) => (e && e.cause && (e.cause.message || e.cause.code)) || (e && e.message) || String(e);
const verNum = (v) => String(v || '0').split('.').map((x) => parseInt(x, 10) || 0);
const isNewer = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

const ownVersion = (info) => (process.platform === 'darwin' ? info.mac && info.mac.version : process.platform === 'linux' ? info.linux && info.linux.version : process.platform === 'win32' ? info.winPortable && info.winPortable.version : null) || info.version;

ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('update:check', async () => {
  try {
    dlog('update', `check: ${UPDATE_URLS.join(', ')} | own version ${app.getVersion()} | ${process.platform}`);
    const one = async (url) => {
      const r = await siteFetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { headers: { 'User-Agent': 'Commander-updater' } }, 8000, async (x) => (x.ok ? { info: await x.json() } : { status: x.status }));
      if (!r.info) throw new Error(`HTTP ${r.status}`);
      return r.info;
    };
    const results = await Promise.allSettled(UPDATE_URLS.map(one));
    results.forEach((x, i) => dlog('update', `${UPDATE_URLS[i]} -> ` + (x.status === 'fulfilled' ? `version ${x.value && x.value.version}` : 'FAILED ' + (x.reason && x.reason.message))));
    const infos = results.filter((x) => x.status === 'fulfilled' && x.value && x.value.version).map((x) => x.value);
    if (!infos.length) {
      const why = results.map((x) => (x.reason && x.reason.name === 'AbortError' ? 'no answer' : x.reason && netReason(x.reason)) || '').find(Boolean);
      return { error: why === 'no answer' || !why ? 'The update server did not answer' : why, current: app.getVersion() };
    }
    // every platform has its own version in latest.json (a Windows-only release does not make the Mac programs ask for an update)
    const info = infos.reduce((best, x) => (isNewer(ownVersion(x), ownVersion(best)) ? x : best));
    const own = ownVersion(info);
    return { current: app.getVersion(), latest: own, newer: isNewer(own, app.getVersion()), info, platform: process.platform };
  } catch (err) {
    return { error: err.name === 'AbortError' ? 'The update server did not answer' : err.message, current: app.getVersion() };
  }
});

ipcMain.handle('update:install', async (e, { info }) => {
  try {
    if (process.platform === 'win32' || process.platform === 'linux') {
      const lin = process.platform === 'linux';
      const selfFile = lin ? process.env.APPIMAGE : process.env.PORTABLE_EXECUTABLE_FILE; // the file that is replaced: the portable exe / the AppImage
      const portable = !!selfFile;
      // an installed copy of an older version: when the site no longer has an installer, the portable exe is saved to Downloads
      const toDownloads = lin ? !portable && !!(info && info.linux) : !portable && !(info && info.win) && !!(info && info.winPortable);
      const w = lin ? info && info.linux : portable || toDownloads ? (info && (info.winPortable || null)) : info && info.win;
      const okUrl = (u) => typeof u === 'string' && (/^https:\/\//.test(u) || (process.env.COMMANDER_UPDATE_URL && /^http:\/\/127\.0\.0\.1[:\/]/.test(u))); // http only for a local test server
      const cands = w ? [...new Set([...(Array.isArray(w.urls) ? w.urls : []), w.url])].filter(okUrl) : [];
      if (!cands.length) return { error: portable ? 'No portable version in the update information' : 'No Windows installer in the update information' };
      const file = portable ? selfFile + '.new' : toDownloads ? path.join(app.getPath('downloads'), lin ? `Commander-${info.version || 'new'}-x86_64.AppImage` : `Commander-Portable-${info.version || 'new'}.exe`) : path.join(os.tmpdir(), 'Commander-Update-Setup.exe');
      // the fast mirror first, then the main site: the next address is tried when one does not answer, does not have the file yet or sends a damaged one
      let lastErr = 'Download failed';
      let got = false;
      // the mirror is checked first: when it answers it is used (whatever the order in latest.json), when it does not the main site is used at once
      const isMirror = (u) => /\/\/(altcom\.cc|nem68\.duckdns\.org)\//.test(u);
      const alive = async (u) => { try { const c = new AbortController(); const tm = setTimeout(() => c.abort(), 5000); try { const r = await fetch(u, { method: 'HEAD', headers: { 'User-Agent': 'Commander-updater' }, signal: c.signal }); return r.ok; } finally { clearTimeout(tm); } } catch { return false; } };
      const mirrorUp = cands.some(isMirror) ? await alive(cands.find(isMirror)) : false;
      const order = [...cands.filter((u) => isMirror(u) && mirrorUp), ...cands.filter((u) => !isMirror(u)), ...cands.filter((u) => isMirror(u) && !mirrorUp)];
      dlog('update', `mirror ${mirrorUp ? 'answers' : 'does not answer'}; download order: ${order.join(' , ')}; file ${file}`);
      for (const u of order) {
        let ws = null;
        try {
          dlog('update', 'downloading ' + u);
          const r = await siteFetch(u, { headers: { 'User-Agent': 'Commander-updater' } }, 20000); // the answer must start within 20 seconds; the body may take as long as it takes
          if (!r.ok) { lastErr = `Download failed: HTTP ${r.status}`; dlog('update', `${u}: HTTP ${r.status}`); continue; }
          const total = +r.headers.get('content-length') || w.size || 0;
          const hash = require('crypto').createHash('sha256');
          ws = fs.createWriteStream(file);
          let done = 0, last = 0;
          await require('stream/promises').pipeline(r.body, async function* (body) { // also ends with an error when the disk is full
            for await (const chunk of body) {
              hash.update(chunk);
              done += chunk.length;
              if (Date.now() - last > 250) { last = Date.now(); e.sender.send('update:progress', { done, total }); }
              yield chunk;
            }
          }, ws);
          if (w.sha256 && hash.digest('hex').toLowerCase() !== String(w.sha256).toLowerCase()) { await fsp.rm(file, { force: true }); lastErr = 'The downloaded file is damaged (checksum mismatch)'; continue; }
          got = true;
          break;
        } catch (err) { if (ws && !ws.closed) await new Promise((res) => { ws.once('close', res); ws.destroy(); }); // else the next address cannot write the file
          lastErr = err.name === 'AbortError' ? 'The download server did not answer' : netReason(err); dlog('update', `${u}: ERROR ${err.stack || err}`); }
      }
      if (!got) return { error: lastErr };
      // silent install over the current one; the new version starts itself
      if (process.env.COMMANDER_UPDATE_DRYRUN) return { ok: true, dry: true, file };
      if (lin) try { await fsp.chmod(file, 0o755); } catch { /* ignore */ }
      if (toDownloads) { shell.showItemInFolder(file); return { ok: true, saved: file }; }
      if (lin) { // replace the running AppImage after it has quit, then start the new one
        const q = (x) => "'" + x.replace(/'/g, "'\\''") + "'";
        spawn('sh', ['-c', `sleep 2; mv -f ${q(file)} ${q(selfFile)} && (${q(selfFile)} >/dev/null 2>&1 &)`], { detached: true, stdio: 'ignore' }).unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true };
      }
      if (portable) {
        // replace the running exe after it has quit, then start the new one
        const exe = process.env.PORTABLE_EXECUTABLE_FILE;
        spawn('cmd.exe', ['/d', '/c', `ping -n 4 127.0.0.1 >nul & move /y "${file}" "${exe}" >nul & start "" "${exe}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
        setTimeout(() => app.quit(), 400);
        return { ok: true };
      }
      spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(() => app.quit(), 400);
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      const cmd = (info && info.mac && info.mac.command) || 'curl -fsSL https://altcom.cc/install-mac.sh | bash';
      if (!/^curl -fsSL https:\/\/[\w.\/-]+ \| bash$/.test(cmd)) return { error: 'Unexpected update command' };
      const mac = require('./macupdate');
      spawn('osascript', mac.openArgs(mac.windowLine(cmd, app.getPath('userData'))), { detached: true, stdio: 'ignore' }).unref();
      return { ok: true, terminal: true };
    }
    return { error: 'Updating from the program is available on Windows, macOS and Linux only' };
  } catch (err) {
    return { error: err.message };
  }
});

// ---------------------------------------------------------------- external editor (Configuration > Options)
/** a command line of arguments -> list ("a b" stays one argument); %F is replaced by the file */
function splitArgs(text, file) {
  const out = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  let used = false;
  while ((m = re.exec(String(text || '')))) {
    let a = m[1] !== undefined ? m[1] : m[2];
    if (a.includes('%F')) { used = true; a = a.split('%F').join(file); }
    out.push(a);
  }
  if (!used) out.push(file);
  return out;
}
ipcMain.handle('editor:open', async (_e, { exe, args, file }) => {
  try {
    if (!exe || !path.isAbsolute(exe)) return { error: 'The editor program must be given with its full path.' };
    const st = await fsp.stat(exe).catch(() => null);
    if (!st) return { error: `The program was not found: ${exe}` };
    if (!file || !(await fsp.stat(file).catch(() => null))) return { error: 'The file was not found.' };
    if (isMac && st.isDirectory() && /\.app$/i.test(exe)) { spawn('open', ['-a', exe, file], { detached: true, stdio: 'ignore' }).unref(); return { ok: true }; }
    const list = splitArgs(args, file);
    const bat = isWin && /\.(cmd|bat)$/i.test(exe);
    // a .cmd / .bat runs through the command line: every part in quotes, or a space or a & in the name of a file would end it there
    const child = bat ? spawn(`"${exe}"`, list.map((a) => `"${a}"`), { detached: true, stdio: 'ignore', shell: true }) : spawn(exe, list, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});

// ---------------------------------------------------------------- PuTTY (Open with PuTTY, when it is installed)
let puttyPath;
function findPutty() {
  if (puttyPath !== undefined) return puttyPath;
  const cands = [];
  if (isWin) {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) {
      if (base) cands.push(path.join(base, 'PuTTY', 'putty.exe'));
    }
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) if (dir) cands.push(path.join(dir, 'putty.exe'));
  } else {
    for (const dir of ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', ...String(process.env.PATH || '').split(path.delimiter)]) if (dir) cands.push(path.join(dir, 'putty'));
  }
  puttyPath = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
  return puttyPath;
}
ipcMain.handle('putty:find', () => findPutty());
ipcMain.handle('putty:open', (_e, { host, port, user, keyPath }) => {
  const exe = findPutty();
  if (!exe) return { error: 'PuTTY was not found on this computer.' };
  if (!host || /[\s"]/.test(String(host)) || /^-/.test(String(host))) return { error: 'Enter the host name first.' };
  // no password on the command line (other programs could read it): PuTTY asks for it itself
  const args = ['-ssh'];
  if (user && !/[\s"]/.test(user)) args.push('-l', String(user));
  if (+port && +port !== 22) args.push('-P', String(+port));
  if (keyPath && /\.ppk$/i.test(keyPath) && fs.existsSync(keyPath)) args.push('-i', keyPath);
  args.push(String(host));
  spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
});

require('./autoruns').register(ipcMain); // Autostart programs
require('./sshkeys').register(ipcMain, app); // protected folder for SSH key files (WinSCP import, settings sync)
require('./filetools').register(ipcMain, jobs); // Files menu tools: attributes, properties, checksums, split / combine, compare ...

ipcMain.handle('clip:read', () => clipboard.readText());
ipcMain.handle('clip:write', (_e, text) => { clipboard.writeText(String(text)); return true; });

ipcMain.handle('app:quit', () => app.quit());
ipcMain.handle('shell:reveal', (_e, p) => shell.showItemInFolder(p));
// Dark mode: 'on' | 'off' | 'system' (Configuration > Dark Mode). nativeTheme makes "prefers-color-scheme: dark" true in every window (dark.css).
const themeFile = () => path.join(app.getPath('userData'), 'theme.json');
const applyTheme = (mode) => { require('electron').nativeTheme.themeSource = mode === 'on' ? 'dark' : mode === 'system' ? 'system' : 'light'; };
app.whenReady().then(() => { let m = 'off'; try { m = JSON.parse(fs.readFileSync(themeFile(), 'utf8')).mode; } catch { /* never chosen */ } applyTheme(m); });
ipcMain.handle('theme:set', (_e, mode) => {
  const m = ['on', 'off', 'system'].includes(mode) ? mode : 'off';
  applyTheme(m);
  try { fs.writeFileSync(themeFile(), JSON.stringify({ mode: m })); } catch { /* the choice is in the settings of the page too */ }
  return require('electron').nativeTheme.shouldUseDarkColors;
});
// a path typed by the user (favorites bar): "~", "$HOME", "${NAME}" and "%NAME%" stand for the folders of this computer; an unknown name stays as it is
ipcMain.handle('path:expand', (_e, p) => {
  const value = (name, whole) => (/^home$/i.test(name) ? os.homedir() : process.env[name] !== undefined ? process.env[name] : whole);
  return String(p || '')
    .replace(/^~(?=$|[\\/])/, () => os.homedir())
    .replace(/%([A-Za-z_][A-Za-z0-9_()]*)%/g, (m, n) => value(n, m))
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => value(a || b, m));
});
// the context menu of Explorer for the files of a panel (Windows only; see shellmenu.js)
ipcMain.handle('shell:menu', async (_e, { files, x, y }) => {
  if (!isWin) return { error: 'not Windows' };
  const list = (Array.isArray(files) ? files : []).filter((f) => typeof f === 'string' && path.isAbsolute(f) && fs.existsSync(f)).slice(0, 2000);
  if (!list.length) return { error: 'no files' };
  const pt = require('electron').screen.dipToScreenPoint({ x: Math.round(x), y: Math.round(y) }); // the helper works in pixels of the screen
  return require('./shellmenu').show(list, pt.x, pt.y);
});
if (isWin) app.whenReady().then(() => setTimeout(() => { try { require('./shellmenu').start(); } catch { /* the first menu starts it */ } }, 4000)); // start the helper in the background
app.on('will-quit', () => { try { if (isWin) require('./shellmenu').stop(); } catch { /* ignore */ } });
