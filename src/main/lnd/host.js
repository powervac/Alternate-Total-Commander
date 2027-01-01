'use strict';
// Local Network Drive, the computer that has the files: an SSH server of its own (ssh2) that knows two things only: the files of a shared folder
// for computers that were paired with it, and the pairing itself. There is no shell, no password and no forwarding.
const { Server, utils } = require('ssh2');
const { isPrivate } = require('../ownnet');
const { serve } = require('./files');
const { fpOf } = require('./pair');
const pair = require('./pair');

const MAX_CLIENTS = 50;
const LOGIN_MS = 15000;

class Host {
  /**
   * o: key (private key, OpenSSH), name (of this computer), drives() -> [{ id, name, path, mode, peers: [{ fp, name }] }], trash(file),
   *    ask({ code, name, ip, drive, signal }) -> does the user here accept?, paired(driveId, { fp, name }), ports: [wanted, ...]
   */
  constructor(o) {
    Object.assign(this, o);
    this.clients = new Set();
    this.port = 0;
    this.server = null;
    this.asking = false; // one question at a time
    this.refused = new Map(); // address -> { until, n }: a pairing that failed, and when this address may ask again (longer every time)
  }

  async start() {
    if (this.server) return this.port;
    const server = new Server({ hostKeys: [this.key], ident: 'commander', algorithms: { serverHostKey: ['ssh-ed25519'] } }, (c, info) => this.client(c, info));
    this.server = server;
    let last;
    for (const port of [...this.ports, 0]) {
      try {
        await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, '0.0.0.0', () => { server.removeListener('error', bad); ok(); }); });
        server.on('error', () => {});
        this.port = server.address().port;
        return this.port;
      } catch (e) { last = e; if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') break; }
    }
    this.server = null;
    throw last;
  }

  stop() {
    for (const c of this.clients) c.conn.end();
    if (this.server) this.server.close();
    this.server = null;
    this.port = 0;
  }

  /** ends the connections that are not allowed any more (a drive or a computer was removed) */
  recheck() { for (const c of this.clients) if (c.drive && !this.allowed(c.drive, c.fp)) c.conn.end(); }
  drive(id) { return this.drives().find((d) => d.id === id) || null; }
  allowed(id, fp) { const d = this.drive(id); return d && d.peers.some((p) => p.fp === fp) ? d : null; }

  client(conn, info) {
    conn.on('error', () => {});
    if (!isPrivate(info.ip) || this.clients.size >= MAX_CLIENTS) return conn.end();
    const me = { conn, ip: info.ip.replace(/^::ffff:/, ''), fp: '', drive: '' };
    this.clients.add(me);
    const late = setTimeout(() => conn.end(), LOGIN_MS);
    conn.on('close', () => { clearTimeout(late); this.clients.delete(me); });
    conn.on('authentication', (ctx) => {
      if (ctx.method !== 'publickey' || ctx.key.algo !== 'ssh-ed25519') return ctx.reject(['publickey']);
      const key = utils.parseKey(ctx.key.data);
      if (key instanceof Error) return ctx.reject(['publickey']);
      const fp = fpOf(ctx.key.data);
      const id = /^drive:([\w-]{1,64})$/.exec(ctx.username);
      if (!(ctx.username === 'pair' || (id && this.allowed(id[1], fp)))) return ctx.reject(['publickey']);
      if (!ctx.signature) return ctx.accept(); // (only the question whether this key would do)
      if (key.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true) return ctx.reject(['publickey']);
      me.fp = fp;
      me.drive = id ? id[1] : '';
      ctx.accept();
    });
    conn.on('ready', () => {
      clearTimeout(late);
      if (!me.fp) return conn.end();
      conn.on('session', (accept) => {
        const s = accept();
        if (me.drive) {
          s.on('sftp', (ok) => serve(ok(), { drive: () => this.allowed(me.drive, me.fp), trash: this.trash }));
        } else s.once('exec', (ok, no, x) => { if (x.command === 'pair') this.pair(ok(), me); else no(); });
      });
    });
  }

  async pair(stream, me) {
    try {
      const before = this.refused.get(me.ip) || { until: 0, n: 0 };
      if (this.asking || before.until > Date.now()) throw new Error('The other computer is busy with another request. Try again in a minute.');
      this.asking = true;
      let asked = false, no = false;
      try {
        const r = await pair.answer(stream, { hostFp: fpOf(utils.parseKey(this.key).getPublicSSH()), peerFp: me.fp, name: this.name, drive: (id) => this.drive(id), ask: (q) => { asked = true; return this.ask({ ...q, ip: me.ip }); } });
        no = !r;
        if (r) { this.refused.delete(me.ip); this.paired(r.drive, { fp: me.fp, name: r.name }); r.done(); asked = false; }
      } finally {
        this.asking = false;
        if (this.refused.size > 1000) this.refused.clear();
        if (asked) this.refused.set(me.ip, { n: before.n + 1, until: Date.now() + Math.min(600000, (no ? 30000 : 3000) * 2 ** before.n) }); // nobody can keep a question on the screen here
      }
    } catch (e) { pair.say(stream, { error: e.message }); }
    setTimeout(() => me.conn.end(), 500);
  }
}

module.exports = { Host };
