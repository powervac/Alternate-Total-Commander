'use strict';
// Local Network Drive: the files of one shared folder, answered over SFTP. The other computer sees the folder as "/" and never gets out of it:
// every path is taken apart, and what it really points to (links included) must lie inside the folder.
const path = require('path');
const { utils: { sftp: { OPEN_MODE, STATUS_CODE: S } } } = require('ssh2');
// (inside Electron the ordinary fs shows .asar files as folders)
const fs = (() => { try { return process.versions.electron ? require('original-fs') : require('fs'); } catch { return require('fs'); } })();
const fsp = fs.promises;

const PART = '.cmdr-part'; // a file that is still being sent: it takes its real name when it is complete
const MAX_READ = 256 * 1024;
const MAX_HANDLES = 256;

class Refused extends Error { constructor(text, status = S.PERMISSION_DENIED) { super(text); this.status = status; } }
const notFound = () => new Refused('No such file or folder', S.NO_SUCH_FILE);

/** the parts of a path from the network, or an error: nothing that the system here would read as another place */
function parts(p, win = process.platform === 'win32') {
  const out = [];
  for (const x of String(p).split('/')) {
    if (x === '' || x === '.') continue;
    if (x === '..') { out.pop(); continue; }
    if (x.includes('\0')) throw new Refused('This name is not allowed');
    // Windows: another drive, a second data stream, names of devices, names that Windows would cut
    if (win && (/[\\/:*?"<>|\x00-\x1f]/.test(x) || /[. ]$/.test(x) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\.|$)/i.test(x))) throw new Refused(`Windows does not allow the name "${x}"`);
    out.push(x);
  }
  return out;
}

const inside = (root, full) => { const r = path.relative(root, full); return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };

/** the place of a path on this disk. own: the entry itself is meant (delete, rename, create): only its folder is followed */
async function locate(root, p, own) {
  const list = parts(p);
  let real;
  try { real = await fsp.realpath(root); } catch { throw new Refused('The shared folder is not there now', S.FAILURE); }
  if (!list.length) { if (own) throw new Refused('The shared folder itself cannot be changed'); return real; }
  const full = path.join(real, ...list);
  const ask = own ? path.dirname(full) : full;
  let at;
  try { at = await fsp.realpath(ask); } catch (e) { throw e.code === 'ENOENT' || e.code === 'ENOTDIR' ? notFound() : e; }
  if (!inside(real, at)) throw new Refused('This link leads out of the shared folder');
  return own ? path.join(at, path.basename(full)) : at;
}

const sec = (ms) => Math.max(0, Math.floor(ms / 1000));
const attrs = (st) => ({ mode: st.mode, uid: 0, gid: 0, size: st.size, atime: sec(st.atimeMs), mtime: sec(st.mtimeMs) });

/** the status and the text for the other computer: never the paths of this one */
function answer(e) {
  if (e instanceof Refused) return [e.status, e.message];
  const c = e && e.code;
  if (c === 'ENOENT' || c === 'ENOTDIR') return [S.NO_SUCH_FILE, 'No such file or folder'];
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return [S.PERMISSION_DENIED, 'The other computer does not allow this'];
  const TEXT = { EEXIST: 'It exists already', ENOSPC: 'The disk of the other computer is full', EBUSY: 'The file is in use on the other computer', ENAMETOOLONG: 'The name is too long', EISDIR: 'This is a folder' };
  return [S.FAILURE, TEXT[c] || 'The other computer could not do this' + (c ? ` (${c})` : '')];
}

/**
 * answers the SFTP requests of one connection.
 * drive(): { path, mode: 'ro' | 'rw' } as it is now, or null when it is not shared any more; trash(file): to the Trash / Recycle Bin of this computer
 */
function serve(sftp, { drive, trash }) {
  const handles = new Map();
  let count = 0;
  const now = () => { const d = drive(); if (!d) throw new Refused('This drive is not shared any more'); return d; };
  const writable = () => { const d = now(); if (d.mode !== 'rw') throw new Refused('This drive is read only'); return d; };
  const open = (h) => {
    if (handles.size >= MAX_HANDLES) { if (h.file) h.file.close().catch(() => {}); throw new Refused('Too many open files', S.FAILURE); }
    const b = Buffer.alloc(4);
    b.writeUInt32BE(++count);
    handles.set(count, h);
    return b;
  };
  const get = (b, kind) => { const h = b.length === 4 && handles.get(b.readUInt32BE(0)); if (!h || (kind && !h[kind])) throw new Refused('Wrong file handle', S.FAILURE); return h; };
  const on = (name, fn) => sftp.on(name, (id, ...a) => {
    Promise.resolve().then(() => fn(id, ...a)).catch((e) => { const [code, text] = answer(e); try { sftp.status(id, code, text); } catch { /* gone */ } });
  });
  const ok = (id) => sftp.status(id, S.OK);

  on('REALPATH', (id, p) => { const v = '/' + parts(p).join('/'); sftp.name(id, [{ filename: v, longname: v, attrs: {} }]); });
  on('STAT', async (id, p) => sftp.attrs(id, attrs(await fsp.stat(await locate(now().path, p)))));
  on('LSTAT', async (id, p) => sftp.attrs(id, attrs(parts(p).length ? await fsp.lstat(await locate(now().path, p, true)) : await fsp.stat(await locate(now().path, p)))));

  on('OPENDIR', async (id, p) => {
    const dir = await locate(now().path, p);
    sftp.handle(id, open({ dir, names: await fsp.readdir(dir) }));
  });
  on('READDIR', async (id, b) => {
    const h = get(b, 'dir'), root = await locate(now().path, '/');
    for (;;) {
      const some = h.names.splice(0, 100);
      if (!some.length) return sftp.status(id, S.EOF);
      const list = (await Promise.all(some.map(async (filename) => {
        const full = path.join(h.dir, filename);
        try {
          let st = await fsp.lstat(full);
          if (st.isSymbolicLink()) { // a link is shown as what it points to; one that leads out of the folder (or nowhere) is not shown
            if (!inside(root, await fsp.realpath(full))) return null;
            st = await fsp.stat(full);
          }
          if (!st.isFile() && !st.isDirectory()) return null; // pipes, sockets, devices
          return { filename, longname: filename, attrs: attrs(st) };
        } catch { return null; } // gone meanwhile, or not for us
      }))).filter(Boolean);
      if (list.length) return sftp.name(id, list);
    }
  });

  on('OPEN', async (id, p, flags) => {
    const write = !!(flags & (OPEN_MODE.WRITE | OPEN_MODE.APPEND | OPEN_MODE.CREAT | OPEN_MODE.TRUNC));
    const root = (write ? writable() : now()).path;
    let full = null;
    try { full = await locate(root, p); } catch (e) { if (!write || e.status !== S.NO_SUCH_FILE) throw e; }
    if (full === null) {
      full = await locate(root, p, true);
      if (await fsp.lstat(full).then(() => true, () => false)) throw new Refused('This link leads nowhere'); // writing would go through it
      if (!(flags & OPEN_MODE.CREAT)) throw notFound();
    } else if (!(await fsp.stat(full)).isFile()) throw new Refused('This is not a file', S.FAILURE);
    else if (flags & OPEN_MODE.EXCL && flags & OPEN_MODE.CREAT) throw new Refused('It exists already', S.FAILURE);
    const C = fs.constants;
    const how = (write ? (flags & OPEN_MODE.READ ? C.O_RDWR : C.O_WRONLY) : C.O_RDONLY) | (flags & OPEN_MODE.CREAT ? C.O_CREAT : 0) | (flags & OPEN_MODE.TRUNC ? C.O_TRUNC : 0) | (C.O_NOFOLLOW || 0);
    sftp.handle(id, open({ file: await fsp.open(full, how, 0o644), full, write }));
  });
  on('READ', async (id, b, offset, length) => {
    now();
    const h = get(b, 'file');
    const buf = Buffer.allocUnsafe(Math.min(length, MAX_READ));
    const { bytesRead } = await h.file.read(buf, 0, buf.length, offset);
    if (bytesRead) sftp.data(id, buf.subarray(0, bytesRead)); else sftp.status(id, S.EOF);
  });
  on('WRITE', async (id, b, offset, data) => {
    writable();
    const h = get(b, 'write');
    for (let at = 0; at < data.length;) at += (await h.file.write(data, at, data.length - at, offset + at)).bytesWritten;
    ok(id);
  });
  on('FSTAT', async (id, b) => { now(); sftp.attrs(id, attrs(await get(b, 'file').file.stat())); });
  on('CLOSE', async (id, b) => {
    const h = get(b);
    handles.delete(b.readUInt32BE(0));
    if (h.file) await h.file.close();
    ok(id);
  });

  // only the time of a file can be set; owner and rights stay what this computer gives
  on('SETSTAT', async (id, p, a) => {
    const full = await locate(writable().path, p);
    if (a.mtime !== undefined) await fsp.utimes(full, a.atime ?? a.mtime, a.mtime);
    ok(id);
  });
  on('FSETSTAT', async (id, b, a) => {
    writable();
    const h = get(b, 'write');
    if (a.mtime !== undefined) await h.file.utimes(a.atime ?? a.mtime, a.mtime);
    ok(id);
  });
  on('MKDIR', async (id, p) => { await fsp.mkdir(await locate(writable().path, p, true)); ok(id); });

  // deleting: to the Trash of this computer, a folder with everything in it. Only the rest of a broken transfer is really deleted
  const remove = async (id, p) => {
    const full = await locate(writable().path, p, true);
    const st = await fsp.lstat(full);
    if (full.endsWith(PART) && st.isFile()) await fsp.unlink(full);
    else {
      try { await trash(full); } catch { throw new Refused('The other computer could not move it to its Trash, nothing was deleted', S.FAILURE); }
    }
    ok(id);
  };
  on('REMOVE', remove);
  on('RMDIR', remove);
  on('RENAME', async (id, from, to) => {
    const root = writable().path, a = await locate(root, from, true), b = await locate(root, to, true);
    const [sa, sb] = await Promise.all([fsp.lstat(a), fsp.lstat(b).catch(() => null)]);
    // a complete transfer may take the place of the old file; otherwise nothing is overwritten (another case of the same name is fine)
    const same = sb && sa.ino === sb.ino && sa.dev === sb.dev && a.toLowerCase() === b.toLowerCase();
    if (sb && !same && !(a.endsWith(PART) && sa.isFile() && sb.isFile())) throw new Refused('It exists already', S.FAILURE);
    await fsp.rename(a, b);
    ok(id);
  });
  for (const no of ['READLINK', 'SYMLINK', 'EXTENDED']) on(no, (id) => sftp.status(id, S.OP_UNSUPPORTED));

  const end = () => { for (const h of handles.values()) if (h.file) h.file.close().catch(() => {}); handles.clear(); };
  sftp.on('close', end);
  sftp.on('end', end);
  sftp.on('error', end);
}

module.exports = { serve, parts, inside, locate, PART };
