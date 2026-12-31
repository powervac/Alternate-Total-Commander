'use strict';
// Loaded into the main process of the program before main.js (electron -r): the windows of a test open far outside the screen, take no focus,
// have no button in the task bar and make no sound. Deleted files go to COMMANDER_TEST_TRASH, not to the Recycle Bin of the user.
// COMMANDER_UI_SHOW=1 leaves the windows visible, to watch a test.
const Module = require('module');
const fs = require('fs');
const path = require('path');

// tools/coverage.js: which parts of the program run, in the main process and in every window with a page of its own
const COVER = process.env.COMMANDER_COVERAGE;
if (COVER) {
  const session = new (require('inspector').Session)();
  session.connect();
  session.post('Profiler.enable');
  session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  let n = 0;
  const pages = new Set();
  const save = (r) => {
    const result = r.result.filter((s) => /[\\/]src[\\/](main|renderer)[\\/]/.test(s.url));
    if (result.length) fs.writeFileSync(path.join(COVER, `ui-${process.pid}-${++n}.json`), JSON.stringify({ result }));
  };
  const take = async (c) => { if (pages.has(c) && !c.isDestroyed()) save(await c.debugger.sendCommand('Profiler.takePreciseCoverage')); };
  global.countPage = (win) => {
    const c = win.webContents;
    c.debugger.attach('1.3');
    pages.add(c);
    c.debugger.sendCommand('Profiler.enable');
    c.debugger.sendCommand('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
    c.on('did-start-navigation', () => { take(c).catch((e) => console.error('coverage:', e.message)); }); // the page is loaded again: what ran until now is not lost
    win.on('close', (e) => { // counted before it goes
      if (!pages.has(c)) return;
      e.preventDefault();
      take(c).catch(() => {}).finally(() => { pages.delete(c); win.close(); });
    });
  };
  process.on('exit', () => session.post('Profiler.takePreciseCoverage', (_e, r) => save(r))); // what ran while the program ended
  global.takeCoverage = async () => {
    for (const c of pages) await take(c);
    session.post('Profiler.takePreciseCoverage', (_e, r) => save(r));
  };
}

// COMMANDER_TEST_PLATFORM: the program believes that it runs on another system (its own branches for it, not the real system)
const PLATFORM = process.env.COMMANDER_TEST_PLATFORM;
// COMMANDER_TEST_NO_NET: nothing is asked from the real network; global.net = (address, options) => the answer of the test
if (process.env.COMMANDER_TEST_NO_NET) global.fetch = async (url, o) => { if (global.net) return global.net(String(url), o || {}); throw new TypeError('fetch failed'); };
if (PLATFORM) Object.defineProperty(process, 'platform', { value: PLATFORM });

// Programs that the tested one would start for the user (a console, an editor, an update) are only written down: global.started = [[program, arguments, options]].
// global.cannotStart (a regular expression) = programs that "are not there".
// global.programs = { 'net': (args) => ({ err, out }) }: answers instead of a small program that the tested one asks (execFile);
// global.fakeSpawn = (program, arguments, options) => a child process of the test, or nothing.
global.started = [];
global.programs = {};
global.need = (file) => require(file[0] === '.' ? path.join(__dirname, '..', '..', 'src', 'main', file) : file); // need('./heic') = a module of the program, for tests that work inside of it
{
  const cp = require('child_process');
  const { spawn, execFile } = cp;
  cp.execFile = (exe, args, o, cb) => {
    const answer = global.programs[path.basename(exe)];
    if (!answer) return execFile(exe, args, o, cb);
    const { err = null, out = '' } = answer(args);
    setImmediate(() => cb(err, out, ''));
    return { kill() {}, on() {} };
  };
  cp.spawn = (exe, args, o = {}) => {
    const mine = global.fakeSpawn && global.fakeSpawn(exe, args, o);
    if (mine) return mine;
    if (!o.detached) return spawn(exe, args, o);
    global.started.push([exe, args, { cwd: o.cwd, shell: !!o.shell }]);
    const p = new (require('events').EventEmitter)();
    p.unref = () => {};
    p.kill = () => { setImmediate(() => p.emit('exit', 0)); };
    setImmediate(() => (global.cannotStart && global.cannotStart.test(exe) ? p.emit('error', new Error('not there')) : p.emit('spawn')));
    return p;
  };
}

const show = !!process.env.COMMANDER_UI_SHOW;
const FAR = -30000;
const load = Module._load;
let wrapped;

function wrap(e) {
  e.app.commandLine.appendSwitch('mute-audio');
  e.shell.trashItem = async (file) => {
    const dir = process.env.COMMANDER_TEST_TRASH;
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(file, path.join(dir, path.basename(file)));
  };
  // what the system would open is only written down: global.opened = [[kind, what]]
  global.opened = [];
  for (const [k, answer] of [['openPath', Promise.resolve('')], ['openExternal', Promise.resolve()], ['showItemInFolder', undefined]]) e.shell[k] = (what) => { global.opened.push([k, what]); return answer; };
  if (PLATFORM === 'darwin') e.app.dock = { setIcon: (file) => { global.dockIcon = file; } };
  if (PLATFORM) e.Menu.setApplicationMenu = (m) => { global.appMenu = m; };
  if (show) return e;
  class Hidden extends e.BrowserWindow {
    constructor(o = {}) {
      super({ ...o, ...(PLATFORM ? { webPreferences: { ...o.webPreferences, preload: path.join(__dirname, 'preload-platform.js') } } : {}), show: false, x: FAR, y: FAR, center: false, focusable: false, skipTaskbar: true });
      super.setPosition(FAR, FAR);
      super.showInactive();
      if (COVER) global.countPage(this);
    }
    show() {}
    focus() {}
    maximize() {}
    center() {}
    restore() {}
    moveTop() {}
    setPosition() {}
    setFullScreen() {}
    setBounds(b) { super.setBounds({ ...b, x: FAR, y: FAR }); }
  }
  // the windows of the dialogs are made by window.open, not with the class above
  e.app.on('web-contents-created', (_e, contents) => {
    const set = contents.setWindowOpenHandler.bind(contents);
    contents.setWindowOpenHandler = (handler) => set((details) => {
      const r = handler(details);
      if (r.action === 'allow') Object.assign(r.overrideBrowserWindowOptions, { show: false, focusable: false, skipTaskbar: true, x: FAR, y: FAR });
      return r;
    });
    contents.on('did-create-window', (w) => {
      w.setPosition(FAR, FAR);
      w.setPosition = () => {};
      w.focus = () => {};
      w.showInactive();
    });
  });
  Object.defineProperty(Hidden, 'name', { value: 'BrowserWindow' }); // BrowserWindow.getAllWindows() goes by this name
  return new Proxy(e, { get: (t, k) => (k === 'BrowserWindow' ? Hidden : k === 'net' && process.env.COMMANDER_TEST_NO_NET ? { fetch: (...a) => (global.systemNet || global.fetch)(...a) } : t[k]) });
}

Module._load = function (id, ...rest) {
  const e = load.call(this, id, ...rest);
  if (id !== 'electron' || !e || !e.BrowserWindow) return e;
  if (!wrapped) wrapped = wrap(e);
  return wrapped;
};

// global.arcFetched() = how many bytes of the last archive opened on a server were fetched
{
  const { RemoteArc } = require('../../src/main/remotearc');
  const list = RemoteArc.prototype.list;
  let last = null;
  RemoteArc.prototype.list = function (...a) { last = this; return list.apply(this, a); };
  global.arcFetched = () => (last ? last.fetched : -1);
}
