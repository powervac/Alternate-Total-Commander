'use strict';
// Local Network Drive, the computer that uses it: the SFTP client with the key of this computer instead of a password, the pinned key of the other
// one, and transfers that ask for many parts of a file at once (one after the other is slow over Wi-Fi).
const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
const { Sshfs } = require('../sshclient');
const { PART } = require('./files');

const posix = path.posix;
const wrap = (fn) => new Promise((resolve, reject) => fn((err, res) => (err ? reject(err) : resolve(res))));
const CHUNK = 32 * 1024; // what one SFTP packet of ssh2 holds
const AT_ONCE = 64;
const CIPHERS = ['aes128-gcm@openssh.com', 'aes256-gcm@openssh.com', 'aes128-ctr'];

const coded = (text, code) => Object.assign(new Error(text), { code });
const strange = (name) => !name || name === '.' || name === '..' || /[/\0]/.test(name) || (process.platform === 'win32' && /[\\:]/.test(name));

/** an SSH connection to the computer with this key (fp: SHA-256 of its key, hex; '' = not known yet, then it is told in .hostFp) */
function dial({ host, port, user, key, fp, timeout = 8000 }) {
  const client = new Client();
  let wrong = false, hostFp = '';
  return new Promise((resolve, reject) => {
    const fail = (e) => {
      client.end();
      if (wrong) return reject(coded('Another computer answers at this address.', 'LND_OTHER'));
      if (e && e.level === 'client-authentication') return reject(coded('This computer is not paired with the drive (any more). Pair them again.', 'LND_UNPAIRED'));
      reject(coded(`${host}:${port} does not answer. Is the other computer on, in the same network, and does Commander run there?${e && e.code === 'EHOSTUNREACH' ? ' (EHOSTUNREACH)' : ''}`, e && e.code === 'EHOSTUNREACH' ? 'EHOSTUNREACH' : 'LND_OFF'));
    };
    client.on('error', fail); // (stays: later errors of the connection end in 'close')
    client.once('close', () => fail(null));
    client.once('ready', () => resolve({ client, hostFp }));
    client.connect({
      host, port, username: user, privateKey: key, agentForward: false, readyTimeout: timeout, keepaliveInterval: 5000, keepaliveCountMax: 3, hostHash: 'sha256',
      algorithms: { serverHostKey: ['ssh-ed25519'], cipher: CIPHERS },
      hostVerifier: (hex) => { hostFp = hex; wrong = !!fp && hex !== fp; return !wrong; },
    });
  });
}

class Lndfs extends Sshfs {
  /** o: { host, port, drive, key, fp, onClose } */
  async connect(o) {
    this.type = 'lnd';
    const { client } = await dial({ ...o, user: 'drive:' + o.drive });
    this.client = client;
    client.on('close', () => { if (o.onClose) o.onClose(); });
    this.sftp = await wrap((cb) => client.sftp(cb));
    this.home = '/';
    this.base = `${o.host}:${o.port}`;
    return { home: '/' };
  }

  /** names that would lead somewhere else on this computer are not taken from the other one */
  async list(folder) { return (await super.list(folder)).filter((x) => !strange(x.name)); }

  /** the other computer moves a folder to its Trash in one piece */
  async removeOne(p) {
    const st = await wrap((cb) => this.sftp.lstat(p, cb));
    await wrap((cb) => (st.isDirectory() ? this.sftp.rmdir(p, cb) : this.sftp.unlink(p, cb)));
  }

  /** runs job(offset, length) for all parts of a file, many at once; stop() ends it */
  async parts(size, job, onReq) {
    let at = 0, error = null;
    const stop = (e) => { error = error || e || new Error('Transfer was interrupted'); };
    if (onReq) onReq({ destroy: stop });
    const lost = () => stop(new Error('The connection was lost'));
    this.client.once('close', lost);
    const gone = new Promise((_ok, bad) => { this.client.once('close', () => bad(new Error('The connection was lost'))); });
    gone.catch(() => {});
    const worker = async () => {
      while (!error && at < size) {
        const from = at, n = Math.min(CHUNK, size - from);
        at += n;
        try { await job(from, n); } catch (e) { stop(e); }
      }
    };
    try { await Promise.race([Promise.all(Array.from({ length: AT_ONCE }, worker)), gone]); } finally { this.client.removeListener('close', lost); }
    if (error) throw error;
  }

  async download(remotePath, dest, { onData, onReq } = {}) {
    const h = await wrap((cb) => this.sftp.open(remotePath, 'r', cb));
    let out = null;
    try {
      const { size } = await wrap((cb) => this.sftp.fstat(h, cb));
      out = await fs.promises.open(dest, 'w');
      await this.parts(size, async (from, n) => {
        const buf = Buffer.allocUnsafe(n);
        for (let got = 0; got < n;) {
          const k = await new Promise((ok, bad) => this.sftp.read(h, buf, got, n - got, from + got, (e, len) => (e ? bad(e) : ok(len))));
          if (!k) throw new Error('The file became shorter while it was copied');
          got += k;
        }
        for (let put = 0; put < n;) put += (await out.write(buf, put, n - put, from + put)).bytesWritten;
        if (onData) onData(n);
      }, onReq);
    } finally {
      if (out) await out.close().catch(() => {});
      this.sftp && this.sftp.close(h, () => {});
    }
  }

  async upload(localFile, destFolder, name, overwrite, { onData, onReq } = {}) {
    await this.mkdirp(destFolder);
    const target = posix.join(destFolder, name);
    if (!overwrite && (await this.exists(target))) throw new Error('already exists');
    const part = target + PART;
    const inp = await fs.promises.open(localFile, 'r');
    let h = null;
    try {
      const st = await inp.stat();
      h = await wrap((cb) => this.sftp.open(part, 'w', cb));
      await this.parts(st.size, async (from, n) => {
        const buf = Buffer.allocUnsafe(n);
        for (let got = 0; got < n;) {
          const { bytesRead } = await inp.read(buf, got, n - got, from + got);
          if (!bytesRead) throw new Error('The file became shorter while it was copied');
          got += bytesRead;
        }
        await wrap((cb) => this.sftp.write(h, buf, 0, n, from, cb));
        if (onData) onData(n);
      }, onReq);
      await wrap((cb) => this.sftp.fsetstat(h, { mtime: Math.floor(st.mtimeMs / 1000), atime: Math.floor(st.atimeMs / 1000) }, cb)).catch(() => {});
      await wrap((cb) => this.sftp.close(h, cb));
      h = null;
      await wrap((cb) => this.sftp.rename(part, target, cb));
    } catch (e) {
      // the unfinished part does not stay there (when the connection is lost it does: the next try writes over it)
      if (this.sftp) { if (h) this.sftp.close(h, () => {}); this.sftp.unlink(part, () => {}); }
      throw e;
    } finally { await inp.close(); }
  }
}

module.exports = { Lndfs, dial };
