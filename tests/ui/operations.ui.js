'use strict';
// Copy, move, rename, delete, pack: the questions, the errors and the places where it does not work - folders, archives, servers, lists of found files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');

let c;
test.before(async () => { c = await Commander.start(); });
test.after(async () => { if (c) await c.end(); });
test.afterEach(() => assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'));
const get = (f, x) => c.win.evaluate(f, x);
const file = (name, size = 1) => ({ name, isDir: false, size, mtime: 1e12, ro: false, hidden: false });
const folder = (name) => ({ name, isDir: true, size: -1, mtime: 1e12, ro: false, hidden: false });
const none = { errors: [], cancelled: false, skipped: 0 };
/** starts something that opens dialogs, without waiting for its end; idle() waits for it */
const run = (code) => get((x) => { window.job = Promise.resolve(new Function('return ' + x)()).then(() => 'end', (e) => 'failed: ' + e.message); }, code);
const idle = async () => assert.strictEqual(await get(() => window.job), 'end');
/** the panel shows a folder of a server (the answers of nasList are faked by the caller) */
const server = (i, type = 'sftp', p = '/dir', name = 'srv' + i) => get(async ([k, t, x, n]) => { await panels[k].loadRem({ id: n, name: n, type: t }, x); panels[0].focus(); }, [i, type, p, name]);
const mark = (...n) => get((x) => { panels[0].selectWhere(() => true, false); panels[0].selectWhere((i) => x.includes(i.name), true); }, n);
/** answers a dialog: a text for its input, a button (its label) or a key */
const reply = async (re, how = 'Enter', text) => { const w = await c.sees(re); if (text !== undefined) await w.locator('.dlg-input').fill(text); await c.closes(w, /^(Enter|Escape|F2)$/.test(how) ? how : () => w.getByRole('button', { name: how, exact: true }).click()); };
const SEVEN = (f) => { const o = {}; for (let i = 0; i < 7; i++) o[`f${i}.txt`] = f || ''; return o; };

test('copy and move: many conflicts, many errors, other targets', async () => {
  await c.files(SEVEN('new'), { ...SEVEN('old'), sub: {} });
  await mark(...Object.keys(SEVEN())); await run("copyMove('copy')"); await reply(/Copy 7 file/); await reply(/and 2 more/, 'Escape'); await idle();
  await run("copyMove('copy')"); await reply(/Copy 7/, 'Escape'); await idle(); await run("copyMove('copy')"); await reply(/Copy 7/, 'Enter', ' '); await idle();
  await c.fake({ runOp: [{ ...none, errors: Array.from({ length: 10 }, (_, i) => 'bad ' + i) }, { ...none, errors: ['one'] }] }, async () => {
    await run("copyMove('copy')"); await reply(/Copy 7/); await reply(/more/, 'Skip existing'); await c.told(/bad 7\n?.*and 2 more/s); await idle();
    await run("copyMove('move')"); await reply(/Move 7/, 'Enter', '..\\nowhere'); await c.told(/one/); await idle(); });
  const asked = await c.fake({ runOp: none }, async () => { await run("copyMove('copy')"); await reply(/Copy 7/, 'Enter', path.join(c.right, 'sub')); await idle(); await mark(); await get(() => panels[0].setCursor(1)); await run("copyMove('move')"); await reply(/Move "f0/, 'Enter', 'other.txt'); await idle(); });
  assert.deepStrictEqual(asked.map((a) => [a[1].destDir, a[1].rename]), [[path.join(c.right, 'sub'), null], [c.left, 'other.txt']]);
  await get(() => panels[0].setCursor(0)); await run("copyMove('copy')"); await idle(); await run('packSel()'); await idle(); await run('deleteSel()'); await idle(); await run('renameItem(A())'); await idle();
  await get(() => panels[0].setCursor(1)); await run('renameItem(A())'); await reply(/Rename "f0/, 'Enter', 'a/b'); await c.told(/slashes/); await idle(); await run('renameItem(A())'); await reply(/Rename "f0/, 'Enter', 'f1.txt'); await c.told(/already exists/); await idle(); await run('renameItem(A())'); await reply(/Rename/, 'Escape'); await idle();
  await run('makeDir()'); await reply(/new directory/, 'Escape'); await idle(); await run('makeDir()'); await reply(/new directory/, 'Enter', 'f1.txt\\x'); await c.told(/Error/); await idle();
  await get(async () => { await panels[1].load(panels[0].dir); panels[0].focus(); }); await run('makeDir()'); await reply(/new directory/, 'Enter', 'both'); await idle(); await until('in both panels', async () => (await c.names(1)).includes('[both]'));
  await c.fake({ del: { errors: Array.from({ length: 9 }, () => 'held') } }, async () => { await get(() => { store.set('useTrash', false); store.set('confirmDelete', false); panels[0].setCursor(2); }); await run('deleteSel()'); await c.told(/held/); await run('deleteSel(true)'); await reply(/Permanently/, 'Escape'); await idle(); await get(() => { store.set('useTrash', true); store.set('confirmDelete', true); }); });
});

test('a zip as a target and as a source', async () => {
  const { execFileSync } = require('child_process'); void execFileSync;
  await c.files({ 'a.txt': 'new', 'b.txt': 'b', d: { 'x.txt': 'x' }, one: SEVEN('1') });
  await c.call('zipPack', { id: 1, sources: ['a.txt', 'd'].map((n) => path.join(c.left, n)), archive: path.join(c.right, 'z.zip') });
  await c.call('zipPack', { id: 2, sources: Object.keys(SEVEN()).map((n) => path.join(c.left, 'one', n)), archive: path.join(c.right, 'many.zip') });
  const inZip = () => c.names(1); await get(() => panels[1].refresh()); await c.archive('z.zip', 1); await get(() => panels[0].focus());
  await run("copyMove('copy')"); await idle(); // on ".."
  await mark('a.txt', 'b.txt'); await run("copyMove('copy')"); await reply(/Copy 2 file.*to archive/s, 'Escape'); await idle(); await run("copyMove('copy')"); await reply(/to archive/); await reply(/Already exist in the archive/, 'Escape'); await idle();
  await run("copyMove('copy')"); await reply(/to archive/); await reply(/Already/, 'Skip existing'); await idle(); assert.ok((await inZip()).includes('b.txt'));
  await mark('a.txt'); await run("copyMove('copy')"); await reply(/Copy "a.txt" to archive/); await reply(/Already/, 'Skip existing'); await idle(); await run("copyMove('move')"); await reply(/Move "a/); await reply(/Already/, 'Overwrite'); await idle(); assert.ok(!fs.existsSync(path.join(c.left, 'a.txt')));
  await get(async () => { await panels[1].loadArc(P.join(P.dirname(panels[1].arc.file), 'many.zip'), ''); await panels[0].load(P.join(panels[0].dir, 'one')); panels[0].focus(); }); await mark(...Object.keys(SEVEN())); await run("copyMove('copy')"); await reply(/7 file/); await reply(/and 2 more/, 'Escape'); await idle();
  // inside the archive
  await get(async () => { await panels[1].loadArc(P.join(P.dirname(panels[1].arc.file), 'z.zip'), 'd'); panels[1].focus(); panels[1].setCursor(1); });
  await run('renameItem(A())'); await reply(/Rename "x/, 'Escape'); await idle(); await run('renameItem(A())'); await reply(/Rename "x/, 'Enter', 'a\\b'); await c.told(/slashes/); await idle(); await run('renameItem(A())'); await reply(/Rename "x/, 'Enter', 'y.txt'); await idle(); assert.ok((await inZip()).includes('y.txt'));
  await run('makeDir()'); await reply(/directory/, 'Escape'); await idle(); await run('makeDir()'); await reply(/directory/, 'Enter', 'n\\m'); await idle(); assert.ok((await inZip()).includes('[n]'));
  await get(() => { const p = panels[1]; p.setCursor(p.view.findIndex((i) => i.name === 'n')); }); await run('renameItem(A())'); await reply(/Rename "n/, 'Enter', 'y.txt'); await c.told(/already exists/); await idle(); await get(() => panels[1].setCursor(0)); await run('renameInArc()'); await idle(); await run('deleteSel()'); await idle();
  await get(() => panels[1].selectWhere(() => true, true)); await run('deleteSel()'); await reply(/2 selected item.*from the archive/s, 'Escape'); await idle(); await run('deleteSel()'); await reply(/from the archive/); await idle();
  await get(async () => { await panels[1].loadArc(panels[1].arc.file, ''); await panels[0].load(P.dirname(panels[0].dir)); panels[1].focus(); panels[1].selectWhere((i) => i.name === 'b.txt', true); }); await run("copyMove('move')"); await reply(/Move "b/, 'Enter'); await reply(/Already exist/, 'Overwrite'); await idle(); assert.ok(!(await inZip()).includes('b.txt'));
  // where it does not work
  await get(() => { window.was = panels[1].arc; panels[1].arc = { file: 'x.7z', inner: '' }; }); for (const x of ["copyMove('move')", 'renameItem(A())', 'deleteFromArc()', 'renameInArc()', 'mkdirInArc()']) { await get(() => { panels[1].setCursor(1); }); await run(x); await c.told(/read-only here/); await idle(); }
  await get(() => { panels[0].focus(); panels[0].setCursor(1); }); await run("copyMove('copy')"); await c.told(/read-only here/); await idle();
  await get(() => { panels[1].arc = was; panels[0].arc = was; }); await run("copyMove('copy')"); await c.told(/two archives/); await idle(); await run('packSel()'); await c.told(/not supported yet/); await idle(); await run('unpackSel()'); await c.told(/into an archive is not supported/); await idle();
  await get(() => { panels[0].arc = null; panels[0].rem = { id: 'q', name: 'q', type: 'nas', path: '/a' }; }); await run("copyMove('copy')"); await c.told(/between a NAS and an archive/); await idle(); for (const x of ['packSel()', 'unpackSel()']) { await run(x); await c.told(/local folders only/); await idle(); } await get(() => { panels[0].rem = null; });
});

test('pack: every question of the window', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b', d: { x: '1' } }); const there = (n) => fs.existsSync(path.join(c.right, n));
  const pack = async (o = {}) => { await run('packSel()'); const w = await c.sees(/Pack files/); if (o.kind) await w.locator(`input[name=pk-kind][value="${o.kind}"]`).check(); for (const k of ['move', 'sep', 'enc']) if (o[k] !== undefined) await w.locator('.pk-' + k).setChecked(o[k]); if (o.level !== undefined) await w.locator('.pk-level').selectOption(String(o.level)); if (o.pw) await w.locator('.pk-pw').fill(o.pw); if (o.pw2) await w.locator('.pk-pw2').fill(o.pw2); if (o.name !== undefined) await w.locator('.pk-name').fill(o.name); if (o.look) await o.look(w); await c.closes(w, o.end || (() => w.locator('.ft-ok').click())); };
  await c.fake({ rarFind: '' }, async () => {
    await mark('a.txt', 'b.txt'); await pack({ end: 'Escape', look: async (w) => { await w.locator('.pk-name').fill('q.7z'); assert.ok(await w.locator('input[value="7z"]').isChecked()); await w.locator('input[value=tgz]').check(); assert.strictEqual(await w.locator('.pk-name').inputValue(), 'q.tar.gz'); await w.locator('.pk-enc').check(); await w.locator('.pk-enc').uncheck(); } }); await idle();
    await pack({ name: '' }); await idle(); await pack({ enc: true }); await c.told(/Type a password/); await pack({ enc: true, pw: 'a', pw2: 'b' }); await c.told(/two passwords are different/); await pack({ enc: true, pw: 'a', pw2: 'a', name: 'x.tar' }); await c.told(/zip, 7z and rar archives only/); await pack({ enc: false, name: 'x.rar' }); await c.told(/only be made by WinRAR/); await pack({ kind: 'gz' }); await c.told(/holds one file/);
    await pack({ kind: '7z', name: path.join(c.right, 'noext'), level: 9 }); await idle(); assert.ok(there('noext.7z')); await pack({ kind: '7z', name: path.join(c.right, 'noext.7z') }); await reply(/already exists/, 'Escape'); await idle(); await pack({ kind: '7z', name: path.join(c.right, 'noext.7z') }); await reply(/already exists/, 'Overwrite'); await idle();
    fs.mkdirSync(path.join(c.right, 'b.zip')); await mark('a.txt', 'b.txt', 'd'); await pack({ kind: 'zip', sep: true, level: 6, name: path.join(c.right, 'x.zip') }); await c.told(/b\.zip: a folder with this name/); await idle(); assert.ok(there('a.zip') && there('d.zip')); await pack({ kind: 'gz', sep: true }); await c.told(/holds one file/);
    await mark('d'); await pack({ kind: 'zip', sep: false, enc: true, pw: 'p', pw2: 'p', name: path.join(c.right, 'enc.zip') }); await idle(); assert.ok(there('enc.zip'));
    await mark('b.txt'); await pack({ kind: 'gz', move: true, name: path.join(c.right, 'b.gz') }); await idle(); assert.ok(there('b.gz') && !fs.existsSync(path.join(c.left, 'b.txt')));
    await c.fake({ arcPack: { errors: [], cancelled: true }, del: { errors: ['held'] } }, async () => { await mark('a.txt'); await pack({ kind: 'xz', name: path.join(c.right, 'n.xz') }); await idle(); });
    await c.fake({ arcPack: none, del: { errors: ['held'] } }, async () => { await pack({ kind: 'xz', move: true, name: path.join(c.right, 'n.xz') }); await c.told(/held/); await idle(); }); await get(() => store.set('packOpts', { level: 6, move: false, separate: false }));
  });
  const asked = await c.fake({ rarFind: 'rar.exe', arcPack: none }, async () => { await mark('a.txt', 'd'); await get(() => store.set('packKind', 'rar')); await pack({}); await idle(); }); assert.strictEqual(asked.find((a) => a[0] === 'arcPack')[1].kind, 'rar');
  await get(() => store.set('packKind', 'zip')); assert.deepStrictEqual(await get(() => ['a.tbz', 'a.tar.bz2', 'a.txz', 'a.tar', 'a.bz2', 'a.xz', 'a.zip'].map(packKindOf)), ['tbz2', 'tbz2', 'txz', 'tar', 'bz2', 'xz', 'zip']);
});

test('unpack: passwords, what exists, broken archives', async () => {
  await c.files({ 'a.txt': 'aaa', 'no.txt': '', ...{} }); const src = path.join(c.left, 'a.txt'); const mk = (kind, name, password) => c.call('arcPack', { id: 1, kind, cwd: c.left, names: ['a.txt'], archive: path.join(c.left, name), password: password || '', level: 5 }); void src;
  await mk('7z', 'p.7z', 'pw'); await mk('zip', 'p.zip', 'pw'); await mk('zip', 'n.zip'); await mk('tar', 't.tar'); fs.writeFileSync(path.join(c.left, 'bad.zip'), 'bad'); await get(() => panels[0].refresh());
  const go = async (n, how = 'Enter', text) => { await mark(...[].concat(n)); await run('unpackSel()'); await reply(/Unpack all files/, how, text); };
  await mark('no.txt'); await run('unpackSel()'); await c.told(/Select .* an archive/); await go('n.zip', 'Escape'); await idle(); await go('n.zip'); await idle(); assert.strictEqual(fs.readFileSync(path.join(c.right, 'a.txt'), 'utf8'), 'aaa');
  for (const x of ['Escape', 'Skip existing', 'Overwrite']) { await go('n.zip'); await reply(/already exist/, x); await idle(); } await go(['bad.zip', 't.tar']); await reply(/t\.tar: files that already exist/, 'Overwrite'); await c.told(/bad\.zip/); await idle();
  await go('t.tar'); await reply(/already exist/, 'Escape'); await idle(); await go('p.7z', 'Enter', 'fresh'); await reply(/p\.7z" is protected/, 'Enter', 'no'); await reply(/Wrong password/, 'Enter', 'pw'); await idle(); assert.ok(fs.existsSync(path.join(c.left, 'fresh', 'a.txt')));
  const forget = (n) => c.call('arcSetPassword', { archive: path.join(c.left, n), password: '' }); await forget('p.7z'); // (a password that was right is remembered)
  await go('p.7z', 'Enter', 'fresh2'); await reply(/protected/, 'Escape'); await idle(); fs.rmSync(path.join(c.right, 'a.txt')); await go('p.zip'); await reply(/protected/, 'Escape'); await idle(); await go('p.zip'); await reply(/protected/, 'Enter', 'bad'); await reply(/Wrong password/, 'Enter', 'pw'); await idle(); assert.strictEqual(fs.readFileSync(path.join(c.right, 'a.txt'), 'utf8'), 'aaa');
  await c.fake({ zipInspect: { conflictCount: 9, conflicts: ['a', 'b'] }, zipUnpack: { errors: ['e'], cancelled: true } }, async () => { await go('n.zip'); await reply(/and 7 more/, 'Overwrite'); await c.told(/e/); await idle(); });
  // an archive that is open: its password, then all of it is unpacked
  await forget('p.7z'); await get(() => { panels[0].loadArc(P.join(panels[0].dir, 'p.7z'), ''); }); await reply(/protected/, 'Enter', 'x'); await reply(/Wrong/, 'Enter', 'pw'); await until('open', () => get(() => !!panels[0].arc)); await run('unpackSel()'); await reply(/Unpack all files from "p.7z"/, 'Enter', path.join(c.right, 'deep')); await idle(); assert.ok(fs.existsSync(path.join(c.right, 'deep', 'a.txt')));
  await get(() => { panels[0].load(P.dirname(panels[0].arc.file)); }); await until('out', () => get(() => !panels[0].arc)); assert.strictEqual(await get(() => Promise.all([api.arcSetPassword({ archive: P.join(panels[0].dir, 'p.7z'), password: '' })]).then(() => 1)), 1); await get(() => { panels[0].loadArc(P.join(panels[0].dir, 'p.7z'), ''); }); await reply(/protected/, 'Escape'); await get(() => { panels[0].loadArc(P.join(panels[0].dir, 'bad.zip'), ''); }); await c.told(/Error/);
});

test('servers: copying there, back and between them', async () => {
  await c.files({ ...SEVEN('x'), 'n.txt': 'n' }, {}); const seven = Object.keys(SEVEN()).map((n) => file(n)), L = (items) => ({ items });
  const asked = await c.fake({ nasList: L(seven), nasUpload: none, nasDownload: none, nasDelete: {}, nasRename: {}, nasMkdir: {} }, async () => {
    await server(1); await get(() => panels[0].setCursor(0)); await run("copyMove('copy')"); await idle(); await mark(...seven.map((i) => i.name)); await run("copyMove('copy')"); await reply(/SSH folder/, 'Escape'); await idle();
    await run("copyMove('copy')"); await reply(/7 file/); await reply(/and 2 more/, 'Escape'); await idle(); await run("copyMove('copy')"); await reply(/7 file/); await reply(/Already/, 'Skip existing'); await idle(); await run("copyMove('copy')"); await reply(/7 file/); await reply(/Already/, 'Overwrite'); await idle(); await mark('f0.txt', 'n.txt'); await run("copyMove('copy')"); await reply(/2 file/); await reply(/Already/, 'Skip existing'); await idle();
    // from server to server
    await server(0, 'dropbox'); await get(() => panels[0].setCursor(0)); await run("copyMove('copy')"); await idle(); await mark(...seven.map((i) => i.name)); await run("copyMove('copy')"); await reply(/temporary folder/, 'Escape'); await idle();
    for (const x of ['Escape', 'Skip existing', 'Overwrite']) { await run("copyMove('move')"); await reply(/temporary folder/); await reply(/and 2 more/, x); await idle(); }
    await get(() => { panels[1].rem = { ...panels[1].rem, type: 'nas', path: '/' }; }); await run("copyMove('copy')"); await c.told(/shared folders/); await idle(); await run("doUpload(panels[1], [{ name: 'a', abs: 'a' }], 'copy')"); await c.told(/shared folders/); await idle(); await run("doUpload(panels[1], [], 'copy')"); await idle();
    // a server: rename, folder, delete
    for (const [type, re] of [['dropbox', /deleted files/], ['gdrive', /Google Drive Trash/], ['ftp', /from the server/], ['nas', /from the NAS/]]) { await server(0, type); await mark('f1.txt'); await run('deleteSel()'); await reply(re, type === 'nas' ? 'Enter' : 'Escape'); await idle(); }
    await mark(); await get(() => { panels[0].setCursor(0); }); await run('deleteSel()'); await idle(); await run('renameItem(A())'); await idle(); await run('renameRemote()'); await idle(); await get(() => panels[0].setCursor(1)); for (const [how, t, m] of [['Escape'], ['Enter', 'a/b', /slashes/], ['Enter', 'new.txt']]) { await run('renameItem(A())'); await reply(/Rename "f0/, how, t); if (m) await c.told(m); await idle(); }
    await run('makeDir()'); await reply(/directory/, 'Escape'); await idle(); await run('makeDir()'); await reply(/directory/, 'Enter', 'a/b'); await idle();
    await server(0, 'nas', '/'); await get(() => panels[0].setCursor(1)); for (const [x, re] of [['deleteSel()', /cannot be deleted here/], ['renameItem(A())', /cannot be renamed here/], ['makeDir()', /Open a shared folder/]]) { await run(x); await c.told(re); await idle(); }
  });
  assert.ok(asked.filter((a) => a[0] === 'nasDelete').length >= 2); assert.strictEqual(asked.find((a) => a[0] === 'nasRename')[1].name, 'new.txt'); assert.strictEqual(asked.filter((a) => a[0] === 'nasUpload').at(-1)[1].overwrite, 'all');
  const bad = { error: 'no way' };
  await c.fake({ nasList: L(seven), nasDelete: bad, nasRename: bad, nasMkdir: bad, nasDownload: [bad, { ...none, cancelled: true }, none], nasUpload: [bad, none] }, async () => {
    await server(0, 'sftp'); await server(1, 'ftp', '/o'); await get(() => panels[0].setCursor(1)); for (let i = 0; i < 2; i++) { await run("copyMove('move')"); await reply(/temporary/); await reply(/Already/, 'Overwrite'); if (!i) await c.told(/no way/); await idle(); }
    for (let i = 0; i < 2; i++) { await run("copyMove('move')"); await reply(/temporary/); await reply(/Already/, 'Overwrite'); await c.told(/no way/); await idle(); } await run('deleteSel()'); await reply(/from the server/); await c.told(/no way/); await idle(); await run('renameItem(A())'); await reply(/Rename/, 'Enter', 'z'); await c.told(/no way/); await idle(); await run('makeDir()'); await reply(/directory/, 'Enter', 'z'); await c.told(/no way/); await idle();
    await get(async (d) => { await panels[1].load(d); panels[0].focus(); }, c.right); await run("copyMove('move')"); await reply(/Move "f0/); await c.told(/no way/); await idle();
  });
  await get(() => { for (const p of panels) { p.rem = null; } }); await get(async (d) => { await panels[0].load(d); await panels[1].load(d); panels[0].focus(); }, c.left);
  await c.fake({ nasList: [L(seven), bad], nasDownload: bad }, async () => { await server(1); await mark('n.txt'); await run("copyMove('copy')"); await reply(/Copy "n/); await c.told(/no way/); await idle(); });
  await c.fake({ nasList: [L(seven), L(seven), bad, L(seven)] }, async () => { await server(1); await server(0, 'ftp'); await get(() => panels[0].setCursor(1)); await run("copyMove('copy')"); await reply(/temporary/); await c.told(/no way/); await idle(); });
  await c.fake({ nasList: L([]), nasUpload: none, del: { errors: ['held'] } }, async () => { await get(async (d) => { await panels[0].load(d); }, c.left); await server(1); await mark('n.txt'); await run("copyMove('move')"); await reply(/Move "n/); await c.told(/held/); await idle(); });
  await c.fake({ nasList: L(seven), nasUpload: bad, nasDownload: bad }, async () => { await server(1); await mark('n.txt'); await run("copyMove('copy')"); await reply(/Copy "n/); await c.told(/no way/); await idle(); await server(0, 'ftp'); await get(async (d) => { await panels[1].load(d); panels[0].focus(); panels[0].setCursor(1); }, c.right); await run("copyMove('copy')"); await reply(/Copy "f0/); await c.told(/no way/); await idle(); });
});

test('files and archives of a server are opened', async () => {
  await c.files({ 'in.txt': 'inner', 'q.xyz': 'q' }); await c.call('zipPack', { id: 1, sources: [path.join(c.left, 'in.txt')], archive: path.join(c.left, 'in.zip') }); await c.call('zipPack', { id: 1, sources: ['in.zip', 'q.xyz'].map((n) => path.join(c.left, n)), archive: path.join(c.left, 'out.zip') });
  const at = (n) => get((x) => { const p = panels[0]; p.setCursor(p.view.findIndex((i) => i.name === x)); }, n), items = [folder('sub'), file('out.zip', 9), file('q.xyz'), file('t.txt')];
  const down = [{ error: 'lost' }, { ...none, cancelled: true }, { ...none, errors: ['half'] }, none];
  await c.fake({ arcRemote: { error: 'no files with holes here', holes: false }, nasList: { items }, nasDownload: down, nasTemp: [{ error: 'gone' }, { file: path.join(c.left, 'q.xyz') }], open: 'no program', mkTemp: c.left }, async () => {
    await server(0, 'ftp'); for (const re of [/lost/, null, /half/]) { await at('out.zip'); await run('A().enter()'); if (re) await c.told(re); await idle(); }
    await run('A().enter()'); await idle(); assert.match(await c.path(0), /srv0:\/dir\/out\.zip/); await at('in.zip'); await run('A().enter()'); await idle(); assert.match(await c.path(0), /in\.zip/); assert.ok((await c.names(0)).includes('in.txt')); await c.keys('Backspace'); await until('the outer archive', async () => (await c.cursor()) === 'in.zip'); await c.keys('Backspace'); await until('the server again', () => get(() => !!panels[0].rem)); assert.strictEqual(await c.cursor(), 'out.zip');
    await run('A().enter()'); await idle(); assert.ok(await get(() => !!panels[0].arc)); await run('A().goRoot()'); await idle(); await c.keys('Backspace'); await until('the server', () => get(() => !!panels[0].rem));
    await at('q.xyz'); await run('A().enter()'); await c.told(/gone/); await idle(); await run('A().enter()'); await c.told(/no program/); await idle(); await at('sub'); await run('A().enter()'); await idle(); assert.strictEqual(await get(() => panels[0].rem.path), '/dir/sub'); await c.keys('Backspace'); await until('up', () => get(() => panels[0].rem.path === '/dir')); await c.keys('Backspace'); await until('the root', () => get(() => panels[0].rem.path === '/')); await run('A().goUp()'); await idle(); await run('A().goRoot()'); await idle();
    await get(() => { cmdEl.value = 'cd /a/./b/../c'; return runCommand(); }); assert.strictEqual(await get(() => panels[0].rem.path), '/a/c'); await get(() => commandCd('..')); assert.strictEqual(await get(() => panels[0].rem.path), '/a'); await get(() => { panels[0].setCursor(1); cmdInsert(true); }); assert.strictEqual(await get(() => cmdEl.value), '/a/sub '); await c.keys('Escape');
  });
  // what the program does not open itself
  await get((d) => panels[0].load(d), c.left); await c.fake({ open: 'no program', zipOpen: 'no program either', zipTemp: [{ error: 'no temp' }] }, async () => {
    await at('q.xyz'); await run('A().enter()'); await c.told(/no program/); await idle(); await run('openCurrent()'); await c.told(/no program/); await idle(); await get(() => panels[0].setCursor(0)); await run('openCurrent()'); await idle(); await c.archive('out.zip'); await at('q.xyz'); await run('openCurrent()'); await c.told(/either/); await idle(); await at('in.zip'); await run('A().enter()'); await c.told(/no temp/); await idle();
    await run("commandCd('x')"); await c.told(/Inside an archive/); await idle(); await get(() => { cmdInsert(true); cmdInsert(false); }); assert.match(await get(() => cmdEl.value), /^in\.zip in\.zip $/); await c.keys('Escape');
  });
  // a login that is no longer valid
  await get(() => nasSave([{ id: 'srv0', name: 'srv0', type: 'dropbox', pw: 'x' }])); await get((d) => panels[0].load(d), c.left);
  await c.fake({ nasList: [{ error: 'Please sign in again' }, { error: 'broken' }], nasDisconnect: {}, cloudDefaults: null }, async () => { await run("panels[0].loadRem({ id: 'srv0', name: 'srv0', type: 'dropbox' }, '/')"); const w = await c.sees(/Dropbox/); await c.closes(w, 'Escape'); await idle(); assert.strictEqual(await get(() => nasLoad()[0].pw), ''); await run("panels[0].loadRem({ id: 'srv0', name: 'srv0', type: 'dropbox' }, '/')"); await c.told(/broken/); await idle(); }); await get(() => nasSave([]));
});

test('a list of found files: copying, opening, renaming, deleting', async () => {
  await c.files({ 'a.txt': 'a', 'b.txt': 'b', 'q.xyz': 'q', 'z.zip': '' }, {}); await c.call('zipPack', { id: 1, sources: [path.join(c.left, 'q.xyz')], archive: path.join(c.left, 'z.zip') });
  const list = (more = [], i = 0) => get(([d, m, k]) => { panels[k].loadList([{ dir: d, name: 'a.txt', size: 1, mtime: 1 }, { dir: d, name: 'b.txt', size: 1, mtime: 2 }, ...m]); panels[0].focus(); }, [c.left, more, i]);
  const inArc = { dir: path.join(c.left, 'z.zip'), name: 'q.xyz', size: 1, mtime: 3, arc: { file: path.join(c.left, 'z.zip'), inner: '' } }, srv = (p, isDir = false) => ({ srv: { conn: { id: 's', name: 's', type: 'ftp' }, path: p }, label: 's:' + p, name: p, dir: '', isDir, size: 1, mtime: 1 });
  const at = (re) => get((x) => { const p = panels[0]; p.setCursor(p.view.findIndex((i) => new RegExp(x).test(i.name))); }, re);
  await list([inArc]); await at('a.txt'); await run('renameItem(A())'); await reply(/Rename "a/, 'Enter', 'c.txt'); await idle(); assert.ok(fs.existsSync(path.join(c.left, 'c.txt'))); assert.match(await c.cursor(), /c\.txt$/); await run('renameItem(A())'); await reply(/Rename "c/, 'Enter', 'a.txt'); await idle();
  await at('q.xyz'); await run('renameItem(A())'); await c.told(/cannot be renamed from the list/); await idle(); await run('makeDir()'); await c.told(/leave it first/); await idle();
  await get(() => panels[0].selectWhere(() => true, true)); await run("copyMove('move')"); await reply(/files inside archives are copied/, 'Escape'); await idle(); await run("copyMove('copy')"); await reply(/3 file/); await idle(); assert.deepStrictEqual(fs.readdirSync(c.right).sort(), ['a.txt', 'b.txt', 'q.xyz']);
  await c.fake({ zipTemp: [{ error: 'no temp' }, { file: 'x.xyz' }], open: 'no program' }, async () => { await at('q.xyz'); await run('A().enter()'); await c.told(/no temp/); await idle(); await run('A().enter()'); await c.told(/no program/); await idle(); });
  await get(() => { panels[1].list = {}; }); await run("copyMove('copy')"); await c.told(/normal folder in the other/); await idle(); await at('a.txt'); await get(() => { panels[0].selectWhere(() => true, false); }); await run("copyMove('copy')"); await c.told(/shows a list of search results/); await idle(); await get(() => { panels[1].list = null; });
  await get(() => { panels[0].arc = { file: 'x.zip', inner: '' }; panels[0].selectWhere(() => true, true); }); await run('deleteFromArc()'); await c.told(/cannot be deleted from the list/); await idle(); await get(() => { panels[0].arc = null; });
  fs.rmSync(path.join(c.left, 'b.txt')); await run('A().refresh()'); await idle(); assert.strictEqual(await get(() => panels[0].items.length), 2); await c.keys('Backspace'); await until('the folder', () => get(() => !panels[0].list));
  // found on a server
  await list([srv('/x/one.txt'), srv('/y/one.txt'), srv('/y/one'), srv('/y/d', true), srv('/y/q.xyz')]); await run('A().refresh()'); await idle(); assert.deepStrictEqual(await get(() => uniqueNames(['/x/one.txt', '/y/ONE.txt', '/z/one.txt', '/a/n', '/b/n'])), ['one.txt', 'ONE (2).txt', 'one (3).txt', 'n', 'n (2)']); await at('x/one');
  for (const x of ["copyMove('move')", 'packSel()', 'unpackSel()', 'deleteSel()', 'renameItem(A())']) { await run(x); await c.told(/In this list of found files/); await idle(); }
  await c.fake({ nasDownload: [{ error: 'lost' }, { ...none, skipped: 2, cancelled: true }], nasTemp: [{ error: 'gone' }, { file: 'x' }], open: 'no program', nasList: { items: [] } }, async () => {
    await run("copyMove('copy')"); await reply(/1 file/, 'Escape'); await idle(); await run("copyMove('copy')"); await reply(/1 file/); await c.told(/lost/); await idle(); await run("copyMove('copy')"); await reply(/1 file/); await c.told(/2 file\(s\) exist already/); await idle(); await get(() => { panels[1].list = {}; }); await run("copyMove('copy')"); await c.told(/normal folder/); await idle(); await get(() => { panels[1].list = null; });
    await at('y/q.xyz'); await run('A().enter()'); await c.told(/gone/); await idle(); await run('A().enter()'); await c.told(/no program/); await idle(); await at('y/d'); await run('A().enter()'); await idle(); assert.strictEqual(await get(() => panels[0].rem.path), '/y/d'); });
  await get((d) => panels[0].load(d), c.left);
});
