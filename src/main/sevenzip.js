'use strict';
// Archives other than zip: 7z, tar, cab, tar.gz / tgz, tar.bz2, tar.xz, single-file gz / bz2 / xz / lzma (through the 7za binary of the 7zip-bin package) and RAR
// (through node-unrar-js, extraction only) and LZH / LHA (lzh.js, extraction only). Browsing: list the entries, extract chosen names (read-only, like zip browsing). Also: unpack a whole archive
// with progress, and pack into 7z / tar / tar.gz / tar.bz2 / tar.xz / gz / bz2 / xz.

const { spawn } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

let bin = require('7zip-bin').path7za.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
try { fs.chmodSync(bin, 0o755); } catch { /* read-only install (an AppImage): see below */ }
if (process.platform !== 'win32') {
  // the file inside a read-only image may have lost its x bit (spawn EACCES): then a copy in a folder that can be written is used
  try { fs.accessSync(bin, fs.constants.X_OK); } catch {
    try {
      const dir = path.join(os.tmpdir(), 'commander-bin-' + (process.getuid ? process.getuid() : 'u'));
      fs.mkdirSync(dir, { recursive: true });
      const copy = path.join(dir, '7za');
      if (!fs.existsSync(copy) || fs.statSync(copy).size !== fs.statSync(bin).size) fs.copyFileSync(bin, copy);
      fs.chmodSync(copy, 0o755);
      bin = copy;
    } catch { /* nothing more to try: the error of spawn is shown */ }
  }
}

const EXT = /\.(7z|tar|cab|tgz|tbz2?|txz|gz|bz2|xz|lzma|rar|lzh|lha|tar\.(gz|bz2|xz)|(7z|zip|tar|tgz|tbz2?|txz|tar\.(gz|bz2|xz))\.001)$/i;
const PARTS = /\.001$/; // an archive that is cut into parts (x.7z.001, x.7z.002 ...): 7za gets the first one and finds the others beside it
const lzh = require('./lzh');
const isRar = (f) => /\.rar$/i.test(f);
const SINGLE = /\.(gz|bz2|xz|lzma)$/i; // one compressed file (a tar inside is the .tar.* / .tgz case, handled by inner())
const WRAPPED = /\.(tgz|tbz2?|txz|tar\.(gz|bz2|xz))(\.001)?$/i; // a tar inside a compressed file: unwrapped first
const TAR = /\.(tar|tgz|tbz2?|txz|tar\.(gz|bz2|xz))(\.001)?$/i;
const isSevenArchive = (f) => EXT.test(f);

// passwords of the archives opened in this session (memory only): archive path -> password. -p with an empty password makes 7za fail at once instead of waiting for the console.
const passwords = new Map();
const setPassword = (archive, pw) => { if (pw) passwords.set(archive, pw); else passwords.delete(archive); };
const hasPassword = (archive) => passwords.has(archive);
const checked = new Map(); // archive -> the password that opened its smallest encrypted file
const pwArg = (archive) => '-p' + (passwords.get(archive) || '');
/** the error means that a password is needed (or was wrong) */
const needsPassword = (msg) => /password|encrypted|headers error|data error/i.test(String(msg));

/** the exit code of 7za; one that was stopped (Cancel) has none: that is a failure, its half-written archive must not be kept */
const exitCode = (code) => (code === null ? 255 : code);

/** exit code 1 of 7za while it packs: the archive is made, but a file could not be read (locked by another program, gone). -> what it says about it */
const leftOut = (code, err) => {
  if (code !== 1) return '';
  const lines = err.split(/[\r\n]+/).map((l) => l.trim());
  const at = lines.findIndex((l) => /^WARNING/i.test(l));
  return lines.slice(Math.max(0, at)).filter((l) => l && !/^\d+%|^-+$|^Scan WARNINGS|^WARNINGS for files/i.test(l)).slice(0, 6).join(' ') || 'some files could not be read';
};

/** Windows takes no command line over 32767 characters (spawn ENAMETOOLONG): many names go into a list file instead.
 *  work(opts, rest): opts = the switches before "--", rest = the names after the archive. The names are in quotes: 7za cuts the spaces at the ends of a line. */
const MAX_NAMES = 8000;
async function withNames(names, work) {
  if (names.reduce((n, x) => n + x.length + 3, 0) <= MAX_NAMES || names.some((x) => /[\r\n]/.test(x))) return work([], names);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'commander-list-'));
  try {
    const file = path.join(dir, 'names.txt');
    await fsp.writeFile(file, names.map((x) => (x.includes('"') ? x : '"' + x + '"')).join('\n'));
    return await work(['-scsUTF-8', '-i@' + file], []);
  } finally { await fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

function run(args, cwd) {
  return new Promise((resolve, reject) => {
    if (global.devlog) global.devlog('7za', `${bin} ${args.map((a) => (/^-p/.test(a) ? '-p***' : a)).join(' ')}`);
    const p = spawn(bin, args, { cwd, windowsHide: true });
    const out = [];
    let err = '';
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => (err += c));
    p.on('error', (e) => { if (global.devlog) global.devlog('7za', 'spawn ERROR ' + e.message); reject(e); });
    p.on('close', (c) => {
      const code = exitCode(c);
      if (global.devlog) global.devlog('7za', `exit ${code}${err ? ' | stderr: ' + err.trim().slice(0, 500) : ''}`);
      if (code > 1) return reject(new Error((err || Buffer.concat(out).toString()).trim().split('\n').slice(-2).join(' ') || '7za exited with code ' + code));
      resolve(Buffer.concat(out).toString('utf8'));
    });
  });
}


/** a .tar.gz / .tgz / .tar.bz2 / .tar.xz is read through a pipe: the first 7za unpacks the compression layer to its output, the second reads the tar from its input.
 *  Nothing is written to disk (the old way wrote the whole .tar into the temp folder: gigabytes of the system disk for a big archive). */
function pipeTwo(archive, args2, onPct, hold) {
  return new Promise((resolve, reject) => {
    const p1 = spawn(bin, ['x', '-so', '-bsp2', '-bso0', '-spd', archive], { windowsHide: true });
    const p2 = spawn(bin, args2, { windowsHide: true });
    const out = [];
    let e1 = '', e2 = '', buf = '', d1 = null, d2 = null;
    if (hold) hold.kill = () => { try { p1.kill(); } catch { /* gone */ } try { p2.kill(); } catch { /* gone */ } };
    p1.stdout.pipe(p2.stdin);
    p2.stdin.on('error', () => { /* the reader ended early: its own error is reported */ });
    p1.stderr.on('data', (c) => { const x = c.toString('latin1'); e1 += x; if (onPct) { buf += x; const m = buf.match(/(\d{1,3})%/g); if (m) onPct(Math.min(100, parseInt(m[m.length - 1], 10))); if (buf.length > 4096) buf = buf.slice(-256); } });
    p2.stderr.on('data', (c) => (e2 += c));
    p2.stdout.on('data', (c) => out.push(c));
    const msg = (x, code) => new Error((x || '7za exited with code ' + code).trim().split('\n').slice(-2).join(' '));
    const finish = () => {
      if (d1 === null || d2 === null) return;
      if (d2 > 1) return reject(msg(e2, d2));
      if (d1 > 1) return reject(msg(e1, d1));
      resolve(Buffer.concat(out).toString('utf8'));
    };
    p1.on('error', reject);
    p2.on('error', reject);
    p1.on('close', (c) => { d1 = exitCode(c); finish(); });
    p2.on('close', (c) => { d2 = exitCode(c); p1.stdout.resume(); finish(); }); // (resume: what the first one still says goes nowhere; unread, it would never end)
  });
}

/** [{ name: 'dir/file', size, mtime, dir }] */
async function listRar(archive) {
  const { createExtractorFromFile } = require('node-unrar-js');
  const ex = await createExtractorFromFile({ filepath: archive, password: passwords.get(archive) });
  const { fileHeaders } = ex.getFileList();
  const out = [];
  for (const h of fileHeaders) {
    const dir = !!(h.flags && h.flags.directory);
    const t = Date.parse(h.time || '');
    out.push({ name: String(h.name).replace(/\\/g, '/'), size: dir ? -1 : h.unpSize || 0, mtime: Number.isFinite(t) ? t : 0, dir, enc: !!(h.flags && h.flags.encrypted) });
  }
  return out;
}

async function list(archive) {
  if (!PARTS.test(archive)) return listOf(archive);
  try { return await listOf(archive); } catch (err) {
    if (/wrong password/i.test(err.message)) throw err;
    throw new Error('a part of the archive is missing or damaged. All parts (.001, .002 ...) must be in the same folder.');
  }
}

async function listOf(archive) {
  if (isRar(archive)) return listRar(archive);
  if (lzh.isLzh(archive)) return lzh.list(archive);
  // -sccUTF-8: print names as UTF-8. Without it 7za on Windows writes them in the console code page and every non-ASCII letter becomes "_"
  const text = WRAPPED.test(archive)
    ? await pipeTwo(archive, ['l', '-slt', '-ba', '-spd', '-sccUTF-8', '-si', '-ttar'])
    : await run(['l', '-slt', '-ba', '-spd', '-sccUTF-8', pwArg(archive), archive]);
  const entries = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const f = {};
    for (const line of block.split(/\r?\n/)) {
      const i = line.indexOf(' = ');
      if (i > 0) f[line.slice(0, i)] = line.slice(i + 3);
    }
    if (f.Path === undefined) continue;
    // "tar -czf a.tar.gz ." writes every name with ./ before it
    const name = TAR.test(archive) ? f.Path.replace(/\\/g, '/').replace(/^(\.\/+)+/, '') : f.Path.replace(/\\/g, '/');
    if (!name || name === '.' || /(^|\/)(\._[^/]*|PaxHeaders?(\.\d+)?(\/.*)?)$/.test(name)) continue; // skip macOS tar junk
    const dir = /^D/.test(f.Attributes || '') || f.Folder === '+';
    const t = Date.parse((f.Modified || '').replace(' ', 'T'));
    entries.push({ name, size: dir ? -1 : parseInt(f.Size, 10) || 0, mtime: Number.isFinite(t) ? t : 0, dir, enc: f.Encrypted === '+' });
  }
  // a bz2 / xz / lzma file holds one file without a name: it is named like the archive without the extension
  if (!entries.length && SINGLE.test(archive)) {
    const m = /^Size = (\d+)/m.exec(text);
    let mt = 0;
    try { mt = Math.round((await fsp.stat(archive)).mtimeMs); } catch { /* ignore */ }
    entries.push({ name: path.basename(archive).replace(SINGLE, ''), size: m ? parseInt(m[1], 10) : 0, mtime: mt, dir: false });
  }
  return entries;
}

/** a 7z: which file is in which block, and how long the packed blocks are (they lie one after the other) */
async function blocks(archive) {
  const text = await run(['l', '-slt', '-ba', '-spd', '-sccUTF-8', pwArg(archive), archive]), files = [], sizes = new Map();
  for (const part of text.split(/\r?\n\r?\n/)) {
    const get = (k) => { const m = new RegExp('^' + k + ' = (.*)$', 'm').exec(part); return m ? m[1].trim() : ''; };
    if (!get('Path')) continue;
    const block = get('Block') === '' ? null : +get('Block');
    files.push({ name: get('Path').replace(/\\/g, '/'), block });
    if (block !== null) sizes.set(block, (sizes.get(block) || 0) + (+get('Packed Size') || 0));
  }
  return { files, blocks: sizes };
}

/** does the password open the archive? entry = the smallest encrypted file of the listing. A list of names can be read without the
 *  password (zip, 7z without encrypted names, most rar), so without this check a wrong one was found out only while copying. */
async function checkPassword(archive, entry) {
  const pw = passwords.get(archive) || '';
  if (checked.get(archive) === pw || lzh.isLzh(archive)) return true;
  try {
    if (isRar(archive)) {
      const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'commander-zip-'));
      try { await extractRar(archive, [entry], tmp); } finally { fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    } else {
      await new Promise((resolve, reject) => {
        const p = spawn(bin, ['t', '-spd', '-p' + pw, '--', archive, entry], { windowsHide: true });
        let all = '';
        p.stdout.on('data', (c) => { if (all.length < 20000) all += c; });
        p.stderr.on('data', (c) => { if (all.length < 20000) all += c; });
        p.on('error', reject);
        p.on('close', (code) => (exitCode(code) > 1 ? reject(new Error(all || '7za exited with code ' + code)) : resolve()));
      });
    }
  } catch (err) {
    if (needsPassword(err.message) || isRar(archive)) return false;
    throw err;
  }
  checked.set(archive, pw);
  return true;
}

/** extract the given archive paths (files or folders, with everything inside) into destDir, keeping their paths */
async function extractRar(archive, paths, destDir, cancelled, skip) {
  const { createExtractorFromFile } = require('node-unrar-js');
  await fsp.mkdir(destDir, { recursive: true });
  const ex = await createExtractorFromFile({ filepath: archive, targetPath: destDir, password: passwords.get(archive) });
  const want = paths && paths.length ? paths.map((x) => String(x).replace(/\\/g, '/').replace(/\/+$/, '')) : null;
  const pick = want || skip ? (h) => { const n = String(h.name).replace(/\\/g, '/'); return (!want || want.some((w) => n === w || n.startsWith(w + '/'))) && !(skip && fs.existsSync(path.join(destDir, n))); } : undefined; // skip: what exists stays as it is
  const { files } = ex.extract(pick ? { files: pick } : {});
  for (const f of files) { void f; if (cancelled && cancelled()) break; } // the files are written to destDir while the generator runs
}

/** take the given names out. onPct(0..100), hold.kill() to stop, cancelled() = stopped before 7za was started */
async function extract(archive, paths, destDir, { onPct, hold, cancelled } = {}) {
  if (isRar(archive)) return extractRar(archive, paths, destDir, cancelled);
  if (lzh.isLzh(archive)) return lzh.extract(archive, paths, destDir, { onPct, cancelled });
  const go = (work) => withNames(paths, (opts, rest) => { if (cancelled && cancelled()) throw new Error('cancelled'); return work(opts, rest); });
  await fsp.mkdir(destDir, { recursive: true });
  if (TAR.test(archive)) paths = paths.flatMap((x) => [x, './' + x]); // see list()
  if (WRAPPED.test(archive)) { await go((opts, rest) => pipeTwo(archive, ['x', '-y', '-spd', '-si', '-ttar', '-o' + destDir, ...opts, '--', ...rest], onPct, hold)); return; }
  // a single compressed file has no inner names: it is unpacked whole
  if (SINGLE.test(archive)) { await runProgress(['x', '-y', '-spd', pwArg(archive), '-o' + destDir, '--', archive], undefined, onPct, hold); return; }
  await go((opts, rest) => runProgress(['x', '-y', '-spd', pwArg(archive), '-o' + destDir, ...opts, '--', archive, ...rest], undefined, onPct, hold));
}

/** 7za with the percent of the work reported: onPct(0..100); kill() stops it. -> promise */
function runProgress(args, cwd, onPct, hold) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ['-bsp1', '-bso0', ...args], { cwd, windowsHide: true });
    let err = '';
    let buf = '';
    if (hold) hold.kill = () => { try { p.kill(); } catch { /* gone */ } };
    p.stdout.on('data', (c) => { buf += c.toString('latin1'); const m = buf.match(/(\d{1,3})%/g); if (m && onPct) onPct(Math.min(100, parseInt(m[m.length - 1], 10))); if (buf.length > 4096) buf = buf.slice(-256); });
    p.stderr.on('data', (c) => (err += c));
    p.on('error', reject);
    p.on('close', (code) => (exitCode(code) > 1 ? reject(new Error((err || '7za exited with code ' + code).trim().split('\n').slice(-2).join(' '))) : resolve(leftOut(code, err))));
  });
}

/** unpack the whole archive into destDir. overwrite: 'all' | 'skip'. onPct(0..100), hold.kill() to stop */
async function unpackAll(archive, destDir, { overwrite = 'skip', onPct, hold, cancelled, password } = {}) {
  if (password) setPassword(archive, password);
  if (/\.(7z|zip|rar)(\.001)?$/i.test(archive)) {
    // a wrong password is found before anything is written: 7za leaves empty files behind, and "skip existing" would keep them the next time
    const locked = (await list(archive)).filter((en) => en.enc && !en.dir);
    if (locked.length && !(await checkPassword(archive, locked.reduce((a, b) => (b.size < a.size ? b : a)).name))) throw new Error('Wrong password');
  }
  await fsp.mkdir(destDir, { recursive: true });
  if (isRar(archive)) { await extractRar(archive, [], destDir, cancelled, overwrite !== 'all'); if (onPct) onPct(100); return; }
  if (lzh.isLzh(archive)) { await lzh.extract(archive, [], destDir, { overwrite, onPct, cancelled }); return; }
  if (WRAPPED.test(archive)) {
    const said = await pipeTwo(archive, ['x', '-y', overwrite === 'all' ? '-aoa' : '-aos', '-spd', '-si', '-ttar', '-o' + destDir], onPct, hold);
    if (/^Compressed: 0\s*$/m.test(said)) throw new Error('There is no tar in ' + path.basename(archive) + ': the archive is damaged.'); // 7za calls that "Ok" (an empty tar has 10240 bytes)
    if (onPct) onPct(100);
    return;
  }
  // no -p: 7za would wait for a password on the console; -p with an empty password makes it fail at once with "Wrong password"
  await runProgress(['x', '-y', overwrite === 'all' ? '-aoa' : '-aos', '-spd', pwArg(archive), '-o' + destDir, '--', archive], undefined, onPct, hold);
}

/** pack sources (all of them in the same folder `cwd`, given by name) into archive. kind: 7z | tar | tgz | tbz2 | txz | gz | bz2 | xz
 *  -> '' or the warning that some files are not in the archive */
async function pack(kind, cwd, names, archive, { onPct, hold, password, level } = {}) {
  const mx = '-mx=' + (Number.isInteger(level) && level >= 0 && level <= 9 ? level : 5);
  await fsp.mkdir(path.dirname(archive), { recursive: true });
  const tmp = archive + '.part';
  await fsp.rm(tmp, { force: true });
  const type = { '7z': '7z', zip: 'zip', tar: 'tar', gz: 'gzip', bz2: 'bzip2', xz: 'xz' };
  let warning = '';
  try {
    if (password && kind !== '7z' && kind !== 'zip') throw new Error('Encryption works for zip and 7z archives only.');
    if (kind === '7z' || kind === 'tar' || kind === 'zip') {
      // password: 7z gets AES-256 and encrypted file names (-mhe), zip gets AES-256 (the old ZipCrypto is weak)
      const enc = !password ? [] : kind === '7z' ? ['-p' + password, '-mhe=on'] : ['-p' + password, '-mem=AES256'];
      warning = await withNames(names, (opts, rest) => runProgress(['a', '-t' + type[kind], '-y', '-spd', ...(kind === '7z' || kind === 'zip' ? [mx] : []), ...enc, ...opts, tmp, '--', ...rest], cwd, onPct, hold));
    } else if (kind === 'gz' || kind === 'bz2' || kind === 'xz') {
      if (names.length !== 1) throw new Error('A .' + kind + ' holds one file: select one file (or pack several into a .tar.' + kind + ').');
      warning = await runProgress(['a', '-t' + type[kind], '-y', mx, tmp, '--', names[0]], cwd, onPct, hold);
    } else {
      // tgz / tbz2 / txz: the tar is made and compressed at the same time through a pipe (no big temporary tar on the system disk)
      const wrap = { tgz: 'gzip', tbz2: 'bzip2', txz: 'xz' }[kind];
      if (!wrap) throw new Error('Unknown archive type ' + kind);
      const tarName = path.basename(archive).replace(/\.(tgz|tbz2?|txz|tar\.(gz|bz2|xz))$/i, '') + '.tar';
      await withNames(names, (opts, rest) => new Promise((resolve, reject) => {
        const p1 = spawn(bin, ['a', '-ttar', '-so', '-bsp2', '-bso0', '-spd', ...opts, 'x.tar', '--', ...rest], { cwd, windowsHide: true });
        const p2 = spawn(bin, ['a', '-t' + wrap, '-y', mx, '-bso0', '-bsp0', '-si' + tarName, tmp], { windowsHide: true });
        let e1 = '', e2 = '', buf = '', done1 = null, done2 = null, failure = null;
        if (hold) hold.kill = () => { try { p1.kill(); } catch { /* gone */ } try { p2.kill(); } catch { /* gone */ } };
        p1.stdout.pipe(p2.stdin);
        p2.stdin.on('error', () => { /* the second one ended early: its error is reported below */ });
        p1.stderr.on('data', (c) => { const x = c.toString('latin1'); e1 += x; buf += x; const m = buf.match(/(\d{1,3})%/g); if (m && onPct) onPct(Math.min(100, parseInt(m[m.length - 1], 10))); if (buf.length > 4096) buf = buf.slice(-256); });
        p2.stderr.on('data', (c) => (e2 += c));
        p2.stdout.on('data', () => {});
        const last2 = (x, code) => new Error((x || '7za exited with code ' + code).trim().split('\n').slice(-2).join(' '));
        const finish = () => {
          if (failure && done2 !== null) return reject(failure);
          if (done1 === null || done2 === null) return;
          if (done1 > 1) return reject(last2(e1, done1));
          if (done2 > 1) return reject(last2(e2, done2));
          warning = leftOut(done1, e1);
          resolve();
        };
        p1.on('error', (e) => { failure = e; p2.kill(); }); // it holds the unfinished archive open
        p2.on('error', reject);
        p1.on('close', (c) => { done1 = exitCode(c); finish(); });
        p2.on('close', (c) => { done2 = exitCode(c); p1.stdout.resume(); finish(); }); // (resume: see pipeTwo)
      }));
    }
    await fsp.rename(tmp, archive);
    return warning;
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

module.exports = { blocks, checkPassword, isSevenArchive, isRar, list, extract, run, unpackAll, pack, setPassword, hasPassword, needsPassword };
