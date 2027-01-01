'use strict';
// A small SSH server for the tests (ssh2): files of a folder on the disk through SFTP, and a console that repeats what is typed.
//   const s = await sshServer(root, { keys: [public keys], keyboard: true })  -> { port, close(), drop(), cut(), sizes[], fail: Set of SFTP calls that fail, silent: Set of those that get no answer }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server, utils } = require('ssh2');

const { OPEN_MODE, STATUS_CODE, flagsToString } = utils.sftp;
const hostKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey;

function sshServer(root, { keys = [], keyboard = false } = {}) {
  const s = { sizes: [], fail: new Set(), silent: new Set(), typed: '', users: [] };
  const clients = new Set();
  const local = (p) => path.join(root, ...p.split('/').filter((x) => x && x !== '.'));
  const attrs = (st) => ({ mode: st.mode, uid: 0, gid: 0, size: st.size, atime: Math.floor(st.atimeMs / 1000), mtime: Math.floor(st.mtimeMs / 1000) });

  const files = (sftp) => {
    const handles = new Map();
    let n = 0;
    const handle = (o) => { const b = Buffer.alloc(4); b.writeUInt32BE(++n); handles.set(n, o); return b; };
    const of = (b) => handles.get(b.readUInt32BE(0));
    const on = (name, fn) => sftp.on(name, (id, ...a) => {
      if (s.silent.has(name)) return; // the server does not answer
      try { if (s.fail.has(name)) throw new Error('the test wants it'); fn(id, ...a); } catch (e) { sftp.status(id, e.code === 'ENOENT' ? STATUS_CODE.NO_SUCH_FILE : STATUS_CODE.FAILURE, e.message); }
    });
    const ok = (id) => sftp.status(id, STATUS_CODE.OK);
    on('REALPATH', (id, p) => sftp.name(id, [{ filename: p === '.' ? '/home' : p, longname: p, attrs: {} }]));
    on('STAT', (id, p) => sftp.attrs(id, attrs(fs.statSync(local(p)))));
    on('LSTAT', (id, p) => sftp.attrs(id, attrs(fs.lstatSync(local(p)))));
    on('FSTAT', (id, h) => sftp.attrs(id, attrs(fs.fstatSync(of(h).fd))));
    on('SETSTAT', (id, p, a) => { fs.utimesSync(local(p), a.atime, a.mtime); ok(id); });
    on('FSETSTAT', (id) => ok(id));
    on('OPENDIR', (id, p) => sftp.handle(id, handle({ dir: local(p), names: ['.', '..', ...fs.readdirSync(local(p))] })));
    on('READDIR', (id, h) => {
      const d = of(h);
      if (!d.names) return sftp.status(id, STATUS_CODE.EOF);
      const list = d.names.map((f) => ({ filename: f, longname: f, attrs: attrs(fs.lstatSync(path.join(d.dir, f))) }));
      d.names = null;
      return sftp.name(id, list);
    });
    on('OPEN', (id, p, flags) => sftp.handle(id, handle({ fd: fs.openSync(local(p), flagsToString(flags) || (flags & OPEN_MODE.WRITE ? 'w' : 'r')) })));
    on('READ', (id, h, off, len) => { const b = Buffer.alloc(len); const got = fs.readSync(of(h).fd, b, 0, len, off); if (got) sftp.data(id, b.subarray(0, got)); else sftp.status(id, STATUS_CODE.EOF); });
    on('WRITE', (id, h, off, data) => { fs.writeSync(of(h).fd, data, 0, data.length, off); ok(id); });
    on('CLOSE', (id, h) => { const o = of(h); if (o.fd !== undefined) fs.closeSync(o.fd); ok(id); });
    on('REMOVE', (id, p) => { fs.unlinkSync(local(p)); ok(id); });
    on('RMDIR', (id, p) => { fs.rmdirSync(local(p)); ok(id); });
    on('MKDIR', (id, p) => { fs.mkdirSync(local(p)); ok(id); });
    on('RENAME', (id, a, b) => { fs.renameSync(local(a), local(b)); ok(id); });
  };

  const server = new Server({ hostKeys: [hostKey] }, (client) => {
    clients.add(client);
    client.on('error', () => {});
    client.on('close', () => clients.delete(client));
    client.on('authentication', (ctx) => {
      s.users.push(`${ctx.username} ${ctx.method}`);
      if (ctx.method === 'password' && !keyboard && ctx.username === 'user' && ctx.password === 'secret') return ctx.accept();
      if (ctx.method === 'keyboard-interactive' && keyboard) return ctx.prompt([{ prompt: 'Password:', echo: false }], (a) => (a[0] === 'secret' ? ctx.accept() : ctx.reject()));
      if (ctx.method === 'publickey') {
        const key = keys.map((k) => utils.parseKey(k)).find((k) => k.getPublicSSH().equals(ctx.key.data));
        if (key && (!ctx.signature || key.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true)) return ctx.accept();
      }
      return ctx.reject(keyboard ? ['keyboard-interactive'] : ['password', 'publickey']);
    });
    client.on('ready', () => client.on('session', (accept) => {
      const session = accept();
      session.on('sftp', (acc) => files(acc()));
      session.on('pty', (acc, _r, i) => { s.sizes.push([i.cols, i.rows]); acc(); });
      session.on('window-change', (acc, _r, i) => { s.sizes.push([i.cols, i.rows]); if (acc) acc(); });
      session.on('shell', (acc, rej) => {
        if (s.fail.has('shell')) return rej();
        const sh = acc();
        sh.write('$ ');
        sh.on('end', () => { sh.exit(0); sh.end(); });
        sh.on('data', (d) => { s.typed += d; if (String(d).includes('exit')) { sh.stderr.write('bye'); sh.exit(0); sh.end(); } else sh.write(d); });
        return undefined;
      });
    }));
  });
  s.cut = () => { for (const c of clients) c._sock.destroy(); }; // the network is gone, in the middle of everything
  s.drop = () => { for (const c of clients) c.end(); };
  s.close = () => { s.drop(); server.close(); };
  return new Promise((r) => server.listen(0, '127.0.0.1', () => { s.port = server.address().port; r(s); }));
}
module.exports = { sshServer };
