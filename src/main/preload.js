const { contextBridge, ipcRenderer, webUtils } = require('electron');
const path = require('path');
const os = require('os');

const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

// the data of the program are in another folder than last time: the saved paths of files in there (keys of connections) follow
const moved = ipcRenderer.sendSync('program:moved');
if (moved) {
  const inner = (s) => JSON.stringify(s).slice(1, -1), a = inner(moved.from + path.sep), b = inner(moved.to + path.sep);
  for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k); if (v.includes(a)) localStorage.setItem(k, v.split(a).join(b)); }
  ipcRenderer.send('program:corrected');
}

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  today: process.env.COMMANDER_TODAY, // the clock of the New Year decorations in tests
  home: os.homedir(),
  path: {
    sep: path.sep,
    join: (...a) => path.join(...a),
    resolve: (...a) => path.resolve(...a),
    dirname: (p) => path.dirname(p),
    basename: (p) => path.basename(p),
  },
  list: inv('fs:list'),
  space: inv('fs:space'),
  stat: inv('fs:stat'),
  drives: inv('drives:list'),
  driveUnlock: inv('drive:unlock'),
  places: inv('places:list'),
  icon: inv('icon:get'),
  conflicts: inv('op:conflicts'),
  runOp: inv('op:run'),
  cancelOp: inv('op:cancel'),
  pauseOp: inv('op:pause'),
  appVersion: inv('app:version'),
  arcUnpack: inv('arc:unpack'),
  arcPack: inv('arc:pack'),
  rarFind: inv('rar:find'),
  winFit: inv('win:fit'),
  onWinByUser: (f) => ipcRenderer.on('win:byUser', () => f()),
  devSet: inv('dev:set'),
  debugShot: inv('debug:shot'),
  devBuffer: inv('dev:buffer'),
  devLog: (tag, text) => ipcRenderer.send('dev:log', tag, text),
  onDevLine: (cb) => { const h = (_e, l) => cb(l); ipcRenderer.on('dev:line', h); return () => ipcRenderer.removeListener('dev:line', h); },
  dragOut: (files) => ipcRenderer.send('drag:start', files),
  findOpen: inv('find:open'),
  diskmapOpen: inv('diskmap:open'),
  diskmapContext: inv('diskmap:context'),
  diskmapAsk: inv('diskmap:ask'),
  facesState: inv('faces:state'),
  facesAllow: inv('faces:allow'),
  facesDownload: inv('faces:download'),
  facesCancel: inv('faces:cancel'),
  facesFolders: inv('faces:folders'),
  facesUpdate: inv('faces:update'),
  facesStop: inv('faces:stop'),
  facesForget: inv('faces:forget'),
  facesOpen: inv('faces:open'),
  facesContext: inv('faces:context'),
  facesAsk: inv('faces:ask'),
  facesJob: inv('faces:job'),
  programFolder: inv('program:folder'),
  programCheck: inv('program:check'),
  programMove: inv('program:move'),
  onFaces: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('faces:progress', h);
    return () => ipcRenderer.removeListener('faces:progress', h);
  },
  findContext: inv('find:context'),
  findAction: inv('find:action'),
  findSize: inv('find:size'),
  onFindContext: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('find:context', h); return () => ipcRenderer.removeListener('find:context', h); },
  onFindAction: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('find:action', h); return () => ipcRenderer.removeListener('find:action', h); },
  autorunsList: inv('autoruns:list'),
  autorunsAct: inv('autoruns:act'),
  editorOpen: inv('editor:open'),
  puttyFind: inv('putty:find'),
  puttyOpen: inv('putty:open'),
  indexInit: inv('index:init'),
  indexStatus: inv('index:status'),
  indexBuild: inv('index:build'),
  indexStop: inv('index:stop'),
  indexClear: inv('index:clear'),
  indexOff: inv('index:off'),
  onIndexState: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('index:state', h);
    return () => ipcRenderer.removeListener('index:state', h);
  },
  zipPack: inv('zip:pack'),
  zipInspect: inv('zip:inspect'),
  zipUnpack: inv('zip:unpack'),
  zipList: inv('zip:list'),
  arcSetPassword: inv('arc:setPassword'),
  zipModify: inv('zip:modify'),
  zipExtract: inv('zip:extract'),
  zipOpen: inv('zip:open'),
  zipTemp: inv('zip:temp'),
  arcRemote: inv('arc:remote'),
  arcFetched: inv('arc:fetched'),
  onArcFetch: (cb) => { ipcRenderer.on('arc:fetch', (_e, p) => cb(p)); },
  viewRead: inv('view:read'),
  docRender: inv('doc:render'),
  thumb: inv('thumb:get'),
  thumbRemote: inv('thumb:remote'),
  heicView: inv('heic:view'),
  heicConvert: inv('heic:convert'),
  nasPing: inv('nas:ping'),
  catalogInfo: inv('catalog:info'),
  catalogSearch: inv('catalog:search'),
  catalogDelete: inv('catalog:delete'),
  catalogBuild: inv('catalog:build'),
  onCatalogProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('catalog:progress', h);
    return () => ipcRenderer.removeListener('catalog:progress', h);
  },
  winscpList: inv('winscp:list'),
  ftpConnect: inv('ftp:connect'),
  davConnect: inv('dav:connect'),
  s3Connect: inv('s3:connect'),
  phoneList: inv('phone:list'),
  phoneConnect: inv('phone:connect'),
  torrentOpen: inv('torrent:open'),
  torrentWarm: inv('torrent:warm'),
  torrentCool: inv('torrent:cool'),
  torrentStatus: inv('torrent:status'),
  lndInfo: inv('lnd:info'),
  lndSet: inv('lnd:set'),
  lndRemove: inv('lnd:remove'),
  lndRemovePeer: inv('lnd:removePeer'),
  lndFind: inv('lnd:find'),
  lndPair: inv('lnd:pair'),
  lndConnect: inv('lnd:connect'),
  onLndChanged: (cb) => {
    const h = () => cb();
    ipcRenderer.on('lnd:changed', h);
    return () => ipcRenderer.removeListener('lnd:changed', h);
  },
  ayRender: inv('ay:render'),
  ayExts: inv('ay:exts'),
  settingsCloud: inv('settings:cloud'),
  keysStore: inv('keys:store'),
  keysRead: inv('keys:read'),
  keysWrite: inv('keys:write'),
  keysInspect: inv('keys:inspect'),
  pluginsList: inv('plugins:list'),
  pluginsInstall: inv('plugins:install'),
  pluginsInstallFile: inv('plugins:installFile'),
  pluginsRemove: inv('plugins:remove'),
  pluginsRun: inv('plugins:run'),
  pluginsIsDos: inv('plugins:isDos'),
  pluginsByContent: inv('plugins:byContent'),
  pluginsIsArcade: inv('plugins:isArcade'),
  pluginsIsMsxBasic: inv('plugins:isMsxBasic'),
  pluginsMsxArchive: inv('plugins:msxArchive'),
  pluginsCpcArchive: inv('plugins:cpcArchive'),
  pluginsIsMsxRom: inv('plugins:isMsxRom'),
  pluginsIsSegaRom: inv('plugins:isSegaRom'),
  pluginsBios: inv('plugins:bios'),
  pluginsBiosDrop: inv('plugins:biosDrop'),
  onPluginRom: (cb) => { ipcRenderer.on('plugins:rom', (_e, x) => cb(x)); },
  pluginsMachine: inv('plugins:machine'),
  onPluginProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('plugins:progress', h);
    return () => ipcRenderer.removeListener('plugins:progress', h);
  },
  updateCheck: inv('update:check'),
  updateInstall: inv('update:install'),
  onUpdateProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('update:progress', h);
    return () => ipcRenderer.removeListener('update:progress', h);
  },
  ftAttrsGet: inv('ft:attrsGet'),
  ftAttrsSet: inv('ft:attrsSet'),
  ftProps: inv('ft:props'),
  ftSpace: inv('ft:space'),
  ftChecksumCreate: inv('ft:checksumCreate'),
  ftChecksumVerify: inv('ft:checksumVerify'),
  ftSplit: inv('ft:split'),
  ftCombine: inv('ft:combine'),
  ftCompare: inv('ft:compare'),
  ftTestArchive: inv('ft:testArchive'),
  ftEncode: inv('ft:encode'),
  ftDecode: inv('ft:decode'),
  ftCommentGet: inv('ft:commentGet'),
  ftCommentSet: inv('ft:commentSet'),
  clipRead: inv('clip:read'),
  clipWrite: inv('clip:write'),
  hotlistImportTC: inv('hotlist:importTC'),
  writeFile: inv('file:write'),
  mkTemp: inv('fs:mktemp'),
  del: inv('op:delete'),
  mkdir: inv('op:mkdir'),
  open: inv('shell:open'),
  run: inv('shell:run'),
  reveal: inv('shell:reveal'),
  expandPath: inv('path:expand'),
  themeSet: inv('theme:set'),
  shellMenu: inv('shell:menu'),
  quit: inv('app:quit'),
  nasConnect: inv('nas:connect'),
  nasDisconnect: inv('nas:disconnect'),
  nasList: inv('nas:list'),
  nasMkdir: inv('nas:mkdir'),
  nasRename: inv('nas:rename'),
  nasDelete: inv('nas:delete'),
  nasTemp: inv('nas:temp'),
  nasStreamUrl: inv('nas:streamUrl'),
  mediaPrepare: inv('media:prepare'),
  mediaFfmpeg: inv('media:ffmpeg'),
  nasPut: inv('nas:put'),
  nasDownload: inv('nas:download'),
  nasUpload: inv('nas:upload'),
  nasCrypt: inv('nas:crypt'),
  openUrl: inv('shell:openUrl'),
  cloudDropboxSignIn: inv('cloud:dropboxSignIn'),
  cloudOnedriveSignIn: inv('cloud:onedriveSignIn'),
  cloudGoogleSignIn: inv('cloud:googleSignIn'),
  cloudCancelSignIn: inv('cloud:cancelSignIn'),
  cloudDefaults: inv('cloud:defaults'),
  cloudConnect: inv('cloud:connect'),
  sshConnect: inv('ssh:connect'),
  sshShell: inv('ssh:shell'),
  sshWrite: inv('ssh:write'),
  sshResize: inv('ssh:resize'),
  openFileDialog: inv('dialog:openFile'),
  saveFileDialog: inv('dialog:saveFile'),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onSshData: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('ssh:data', h);
    return () => ipcRenderer.removeListener('ssh:data', h);
  },
  onSshClosed: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('ssh:closed', h);
    return () => ipcRenderer.removeListener('ssh:closed', h);
  },
  renameBatch: inv('fs:renameBatch'),
  syncCompare: inv('sync:compare'),
  syncRun: inv('sync:run'),
  search: inv('search:run'),
  onSearch: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('search:batch', h);
    return () => ipcRenderer.removeListener('search:batch', h);
  },
  onProgress: (cb) => {
    const h = (_e, p) => cb(p);
    ipcRenderer.on('op:progress', h);
    return () => ipcRenderer.removeListener('op:progress', h);
  },
});
