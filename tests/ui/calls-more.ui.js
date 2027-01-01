'use strict';
// The calls of the page to the main process: synchronize, multi-rename, search, the index of file names, the windows of the program;
// and the same program when it believes to run on a Mac or on Linux.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Commander, until, same } = require('./commander.js');
const { zip } = require('../helpers/files.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(() => c && c.end());
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const main = (fn, arg) => c.app.evaluate(fn, arg);
const names = (d) => fs.readdirSync(d).sort();

test('folders are compared and made equal', async () => {
  const d = c.dir({
    l: { same: 'x', newer: 'new', older: 'old', size: 'aaa', left: 'l', content: 'same', other: 'abcd', kind: {}, dir: { in: '1' }, only: {} },
    r: { same: 'x', newer: 'n', older: 'older', size: 'a', right: 'r', content: 'same', other: 'abce', kind: 'file', dir: { in: '1' }, ro: 'ro' },
  });
  const [left, right] = ['l', 'r'].map((x) => path.join(d, x));
  const at = (side, n, sec) => fs.utimesSync(path.join(d, side, n), sec, sec);
  for (const n of ['same', 'size', 'dir/in']) { at('l', n, 1e9); at('r', n, 1e9 + 1); }
  for (const n of ['newer', 'content', 'other']) { at('l', n, 2e9); at('r', n, 1e9); }
  at('l', 'older', 1e9); at('r', 'older', 2e9);
  const compare = async (o) => { const r = await c.call('syncCompare', { id: 's', left, right, subdirs: true, ...o }); return Object.fromEntries(r.rows.map((x) => [x.rel, x.state])); };
  assert.deepStrictEqual(await compare({ byContent: true }), { same: 'eq', newer: 'newerL', older: 'newerR', size: 'diff', left: 'left', right: 'right', content: 'eq', other: 'newerL', kind: 'diff', 'dir/in': 'eq', only: 'left', ro: 'right' });
  assert.strictEqual((await compare({ subdirs: false })).content, 'newerL');
  assert.deepStrictEqual(await compare({ left: path.join(d, 'none'), right: path.join(d, 'none') }), {});
  fs.writeFileSync(path.join(left, 'ro'), 'left ro'); fs.chmodSync(path.join(right, 'ro'), 0o444);
  const r = await c.call('syncRun', { id: 's', left, right, actions: [{ rel: 'newer', dir: 'R' }, { rel: 'right', dir: 'L' }, { rel: 'only', isDir: true, dir: 'R' }, { rel: 'ro', dir: 'R' }, { rel: '../x', dir: 'R' }, { rel: 'none', dir: 'R' }] });
  assert.match(r.errors[0], /bad path/); assert.match(r.errors[1], /none: ENOENT/); assert.strictEqual(r.errors.length, 2);
  assert.deepStrictEqual([fs.readFileSync(path.join(right, 'newer'), 'utf8'), fs.readFileSync(path.join(left, 'right'), 'utf8'), fs.readFileSync(path.join(right, 'ro'), 'utf8'), fs.existsSync(path.join(right, 'only'))], ['new', 'r', 'left ro', true]);
  assert.strictEqual(fs.statSync(path.join(right, 'newer')).mtimeMs, 2e12);
  assert.ok((await c.call('syncRun', { id: 's', left, right, actions: null })).errors[0]);
  for (const n of ['syncCompare', 'syncRun']) assert.strictEqual((await c.win.evaluate(async ([k, a]) => { const x = api[k](a); api.cancelOp('q'); return x; }, [n, { id: 'q', left, right, subdirs: true, actions: [{ rel: 'newer', dir: 'R' }] }])).cancelled, true);
});

test('many files get new names: chains, swaps, the case of letters; nothing is overwritten', async () => {
  const run = async (tree, pairs) => { const d = c.dir(tree); const r = await c.call('renameBatch', { dir: d, pairs: pairs.map(([from, to]) => ({ from, to })) }); return [r.errors.length, Object.fromEntries(names(d).map((n) => [n, fs.readFileSync(path.join(d, n), 'utf8')]))]; };
  const abc = { a: 'A', b: 'B', c: 'C' };
  assert.deepStrictEqual(await run(abc, [['a', 'x'], ['b', 'c'], ['none', 'y']]), [2, { x: 'A', b: 'B', c: 'C' }]);
  assert.deepStrictEqual(await run(abc, [['a', 'b'], ['b', 'a']]), [0, { a: 'B', b: 'A', c: 'C' }]);
  assert.deepStrictEqual(await run({ a: 'A' }, [['a', 'A']]), [0, { A: 'A' }]);
  assert.deepStrictEqual(await run(abc, [['a', 'b'], ['c', 'b'], ['b', 'd']]), [1, { b: 'A', c: 'C', d: 'B' }], 'two files want one name');
  assert.deepStrictEqual(await run({ 'a.t': 'A', 'b.t': 'B', c: 'C' }, [['a.t', 'b.t'], ['b.t', 'c'], ['none', 'n']]), [2, { 'b (2).t': 'B', 'b.t': 'A', c: 'C' }], 'its old name is taken');
});

test('search: files, archives, the index, cancelled, a bad expression', async () => {
  const z = await zip({ 'dir/in.txt': 'needle', 'dir/': null, 'top.txt': 'hay' });
  const d = c.dir({ 'n.txt': 'a needle', 'o.txt': 'x', 'a.zip': z, 'bad.zip': 'no zip' });
  const find = (params, id = 'f') => c.win.evaluate(async ([i, p]) => { const got = []; const off = api.onSearch((b) => got.push(...b.items.map((x) => x.name))); const r = await api.search({ id: i, params: p }); off(); return { ...r, got: got.sort() }; }, [id, { roots: [d], depth: -1, masks: '', ...params }]);
  assert.deepStrictEqual((await find({ masks: '*.txt' })).got, ['n.txt', 'o.txt']);
  assert.deepStrictEqual((await find({ masks: '*.txt', archives: true })).got, ['in.txt', 'n.txt', 'o.txt', 'top.txt']);
  assert.deepStrictEqual((await find({ masks: '*.txt', archives: true, text: 'needle', t: { ansi: true, utf8: true } })).got, ['in.txt', 'n.txt']);
  assert.ok((await find({ masks: '(', regexName: true })).error);
  await c.win.evaluate(() => { window.states = 0; api.onIndexState(() => states++); });
  assert.ok(await c.call('indexInit', { roots: [], auto: 'off' }));
  await c.call('indexBuild', { roots: [d], auto: 'off' });
  await until('the index is ready', async () => (await c.call('indexStatus')).total >= 4);
  const r = await find({ masks: '*.txt', useIndex: true });
  assert.deepStrictEqual([r.fromIndex, r.got], [true, ['n.txt', 'o.txt']]);
  assert.strictEqual((await c.win.evaluate(async (root) => { const x = api.search({ id: 'z', params: { roots: [root], depth: -1, masks: '' } }); api.cancelOp('z'); return x; }, d)).cancelled, true);
  await c.call('indexStop'); await c.call('indexClear'); await c.call('indexOff');
});

test('a dialog window fits its content', async () => {
  const w = await c.opens('F7');
  const size = () => main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.getParentWindow()).getContentSize());
  await w.evaluate(() => api.winFit({ w: 500, h: 300 }));
  assert.ok((await size())[0] >= 500);
  await w.evaluate(() => api.winFit({ w: 1, h: 1 }));
  assert.ok((await size())[0] >= 160);
  await main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.getParentWindow()).emit('will-resize'));
  await c.closes(w, 'Escape');
  assert.strictEqual(await c.win.evaluate(() => window.open('https://example.com') === null), true, 'other windows are not opened');
});

test('Find Files: a window of its own, its place is remembered', async () => {
  const wait = c.app.waitForEvent('window');
  await c.call('findOpen', { dir: c.home });
  const f = await wait;
  assert.deepStrictEqual(await f.evaluate(() => api.findContext()), { dir: c.home });
  await c.call('findOpen', { dir: 'x' });
  assert.strictEqual((await c.call('findContext')).dir, 'x');
  const height = () => main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /find\.html/.test(x.webContents.getURL())).getContentSize()[1]);
  await f.locator('.s-start').waitFor();
  // the page asks for the height of its form; the results get the height they had last time, not the one a new window starts with
  await until('the form alone', async () => (await height()) < 400);
  await c.call('findSize', { compact: false }); await until('it is high', async () => (await height()) > 600);
  await c.call('findSize', { compact: true, height: 400 }); await until('it is low', async () => (await height()) < 520);
  await c.win.evaluate(() => { window.acts = []; api.onFindAction((a) => acts.push(a.type)); });
  for (const type of ['nothing', 'view-nothing']) await c.call('findAction', { type });
  await same(() => c.win.evaluate(() => acts), ['nothing', 'view-nothing'], 'the main window gets them');
  const closed = f.waitForEvent('close');
  await main(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /find\.html/.test(x.webContents.getURL())).close());
  await closed;
  const file = path.join(c.home, 'profile', 'find-window.json');
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).tall > 600);
  assert.strictEqual(await c.call('findSize', {}), false);
  fs.writeFileSync(file, JSON.stringify({ x: 99999, y: 99999, width: 900, height: 700 }));
  const again = c.app.waitForEvent('window');
  await c.call('findOpen');
  await again;
});

test('the programs that start with Windows', { skip: process.platform !== 'win32' }, async () => {
  const r = await c.call('autorunsList');
  assert.ok(Array.isArray(r.items) && r.items.some((x) => x.kind === 'winlogon'), JSON.stringify(r).slice(0, 200));
  for (const a of [null, { op: 'x', toggle: {} }, { op: 'delete' }]) assert.match((await c.call('autorunsAct', a)).error, /cannot be changed here/);
  assert.match((await c.call('autorunsAct', { op: 'enable', toggle: { type: 'other' } })).error, /cannot be switched/);
  assert.match((await c.call('autorunsAct', { op: 'delete', toggle: { type: 'task' } })).error, /Only entries of the Run keys/);
});

for (const platform of ['darwin', 'linux']) {
  test('the program on ' + platform, async (t) => {
    const mac = platform === 'darwin';
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-tc-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const m = await Commander.start({ platform, env: { USERPROFILE: home, APPIMAGE: mac ? '' : path.join(home, 'A.AppImage') } });
    try {
      const started = () => m.app.evaluate(() => global.started.splice(0));
      assert.strictEqual(await m.win.evaluate(() => api.platform), platform);
      assert.deepStrictEqual((await m.call('drives')).slice(0, 2).map((x) => x.label), ['/', '~']);
      assert.ok(Array.isArray(await m.call('places')));
      assert.ok('mode' in (await m.call('list', m.home)).items[0]);
      await started();
      assert.strictEqual(await m.call('run', 'ls "x"', "/a'b"), null);
      const [[exe, args]] = await started();
      if (mac) { assert.strictEqual(exe, 'osascript'); assert.match(args[3], /do script "cd '\/a'\\\\''b'; ls \\"x\\""/); assert.deepStrictEqual(await m.app.evaluate(() => global.appMenu.items.map((i) => i.label || i.role)).then((x) => x.slice(1)), ['Edit', 'Window']); } else {
        assert.strictEqual(exe, 'x-terminal-emulator');
        await m.app.evaluate(() => { global.cannotStart = /terminal|konsole|tilix|alacritty|kitty|xterm/; });
        assert.match(await m.call('run', 'ls', m.home), /No terminal emulator found/);
        assert.strictEqual((await started()).length, 10);
        assert.match(fs.readFileSync(path.join(home, '.local', 'share', 'applications', 'alternate-total-commander.desktop'), 'utf8'), /Exec=".*A\.AppImage" %U/);
      }
      assert.strictEqual(await m.call('puttyFind'), null);
      assert.match((await m.call('puttyOpen', { host: 'h' })).error, /not found on this computer/);
      assert.strictEqual(await m.call('rarFind'), null);
      assert.deepStrictEqual(await m.call('shellMenu', { files: [] }), { error: 'not Windows' });
      assert.ok(mac ? Array.isArray((await m.call('autorunsList')).items) : (await m.call('autorunsList')).error);
      assert.match((await m.call('autorunsAct', {})).error, /Windows only/);
      if (mac) {
        assert.deepStrictEqual(await m.call('updateInstall', { info: {} }), { ok: true, terminal: true });
        const [[exe, args]] = await started();
        assert.strictEqual(exe, 'osascript');
        assert.match(args[3], /do script "curl -fsSL https:\S+ \| bash && exec sh '.*close-update-window\.sh'"$/, 'the window closes only after a good update');
        assert.match((await m.call('updateInstall', { info: { mac: { command: 'rm -rf /' } } })).error, /Unexpected update command/);
        const app = path.join(m.home, 'Ed.app'); fs.mkdirSync(app); fs.writeFileSync(path.join(m.home, 'f'), '');
        await m.call('editorOpen', { exe: app, file: path.join(m.home, 'f') });
        assert.deepStrictEqual((await started())[0].slice(0, 2), ['open', ['-a', app, path.join(m.home, 'f')]]);
      } else assert.match((await m.call('updateInstall', { info: {} })).error, /No portable version/);
      assert.deepStrictEqual(m.errors, []);
    } finally { await m.end(); }
  });
}
