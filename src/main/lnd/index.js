'use strict';
// Local Network Drive: a folder of this computer opens in the panels of another Commander in the same network, without a server and a password.
//   host.js   the computer with the folder (SSH server, only SFTP)     files.js  the folder itself, nothing outside of it
//   client.js the computer that uses it (rem.type 'lnd')               find.js   who is in the network?     pair.js  the six digits
// userData/lnd.json: the key of this computer (protected by the system), the shared folders and the computers that were paired with each of them.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { utils } = require('ssh2');
const { Host } = require('./host');
const { Lndfs, dial } = require('./client');
const { find, beacon, PORT: UDP } = require('./find');
const pair = require('./pair');

const TCP = 48622;

class Lnd {
  /** o: { file, seal(text) -> base64, unseal(base64) -> text, trash(file), ask({ host, code, name, drive, ip, signal }), changed(), tcp, udp, name } */
  constructor(o) {
    this.o = o;
    this.tcp = o.tcp || TCP;
    this.udp = o.udp || UDP;
    this.name = pair.cleanName(o.name || os.hostname().replace(/\.(local|lan|home|fritz\.box)$/i, ''));
    this.state = null;
    this.host = null;
    this.beacon = null;
    this.error = '';
    this.pairing = null;
  }

  load() {
    if (this.state) return this.state;
    let j = null;
    try { j = JSON.parse(fs.readFileSync(this.o.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
    const s = { key: '', drives: (j && Array.isArray(j.drives) ? j.drives : []).filter((d) => d && d.id && d.path).map((d) => ({ id: d.id, name: d.name, path: d.path, mode: d.mode === 'rw' ? 'rw' : 'ro', peers: Array.isArray(d.peers) ? d.peers : [] })) };
    try { if (j && j.key) s.key = this.o.unseal(j.key); } catch { /* it belongs to another computer or user */ }
    if (utils.parseKey(s.key) instanceof Error) s.key = '';
    this.state = s;
    if (!s.key) {
      // ssh2 drops a zero byte at the start of the public key: one key of 256 cannot be read, so another one is made
      for (let i = 0; i < 20 && utils.parseKey(s.key) instanceof Error; i++) s.key = utils.generateKeyPairSync('ed25519').private;
      this.save();
    }
    this.fp = pair.fpOf(utils.parseKey(s.key).getPublicSSH());
    return s;
  }

  save() {
    const s = this.state, tmp = this.o.file + '.tmp';
    fs.mkdirSync(path.dirname(this.o.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ key: this.o.seal(s.key), drives: s.drives }, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, this.o.file);
  }

  /** the server runs only while something is shared */
  async apply() {
    const s = this.load();
    if (!s.drives.length) { this.stop(); return; }
    if (this.host) { this.host.recheck(); return; }
    const host = new Host({
      key: s.key, name: this.name, drives: () => this.state.drives, trash: this.o.trash, ports: [this.tcp],
      ask: (q) => this.o.ask({ ...q, host: true }),
      paired: (id, p) => {
        const d = this.state.drives.find((x) => x.id === id);
        if (!d) throw new Error('This drive is not shared any more.');
        d.peers = [...d.peers.filter((x) => x.fp !== p.fp), { ...p, at: Date.now() }];
        this.save();
        this.o.changed();
      },
    });
    this.host = host;
    try { await host.start(); this.error = ''; } catch (e) { this.host = null; this.error = e.message; throw e; }
    if (this.host !== host) return host.stop(); // (everything was removed meanwhile)
    this.beacon = beacon(() => (this.host ? { fp: this.fp, name: this.name, port: this.host.port, drives: this.state.drives.map(({ id, name, mode }) => ({ id, name, mode })) } : null), this.udp);
  }

  /** at the start of the program; does nothing (not even a key) when nothing was ever shared */
  async start() { if (fs.existsSync(this.o.file) && this.load().drives.length) await this.apply(); }
  stop() {
    if (this.beacon) this.beacon.stop();
    if (this.host) this.host.stop();
    this.beacon = this.host = null;
  }

  // ------------------------------------------------------------ the folders of this computer
  info() {
    const s = this.load();
    return {
      name: this.name, port: this.host ? this.host.port : 0, error: this.error, addresses: require('./find').cards().map((c) => c.address),
      drives: s.drives.map((d) => ({ ...d, there: fs.existsSync(d.path), using: this.host ? [...this.host.clients].filter((c) => c.drive === d.id).length : 0 })),
    };
  }

  /** a new folder, or a change of one (id) */
  async set({ id, name, path: dir, mode }) {
    const s = this.load();
    const st = await fs.promises.stat(String(dir || '')).catch(() => null);
    if (!st || !st.isDirectory() || !path.isAbsolute(dir)) throw new Error('Choose a folder of this computer.');
    const clean = String(name || '').trim() ? pair.cleanName(name) : path.basename(dir) || dir;
    const d = { name: clean, path: dir, mode: mode === 'rw' ? 'rw' : 'ro' };
    const old = id && s.drives.find((x) => x.id === id);
    if (old) Object.assign(old, d); else s.drives.push((id = crypto.randomBytes(8).toString('hex'), { id, ...d, peers: [] }));
    this.save();
    await this.apply();
    return id;
  }
  async remove(id) { const s = this.load(); s.drives = s.drives.filter((d) => d.id !== id); this.save(); await this.apply(); }
  async removePeer(id, fp) { const d = this.load().drives.find((x) => x.id === id); if (d) d.peers = d.peers.filter((p) => p.fp !== fp); this.save(); await this.apply(); }

  // ------------------------------------------------------------ the folders of other computers
  /** address: '' = the whole network, or "192.168.1.5" / "name" / "192.168.1.5:48622" */
  async find(address = '') {
    this.load();
    const a = String(address).trim();
    if (!a) return find({ port: this.udp, own: this.fp });
    const m = /^([\w.-]+)(?::(\d+))?$/.exec(a);
    if (!m) throw new Error('Enter an address like 192.168.1.5');
    const ip = (await require('dns').promises.lookup(m[1], { family: 4 }).catch(() => { throw new Error('This address was not found: ' + m[1]); })).address;
    if (!require('../ownnet').isPrivate(ip)) throw new Error('This address is not in the local network.');
    const list = await find({ port: this.udp, host: ip, until: () => true });
    if (!list.length) throw new Error(`Commander does not answer at ${ip}. Is the folder shared there, and does the firewall of that computer let Commander through?`);
    return list;
  }

  /** both users see the code and confirm -> { host, port, fp, drive } for the record of the connection */
  async pair({ host, port, fp, drive }) {
    if (this.pairing) throw new Error('Another pairing is running.');
    const s = this.load();
    const { client, hostFp } = await dial({ host, port, user: 'pair', key: s.key, fp });
    this.pairing = client;
    try {
      const stream = await new Promise((ok, bad) => client.exec('pair', (e, x) => (e ? bad(e) : ok(x))));
      const done = await pair.request(stream, { hostFp, peerFp: this.fp, name: this.name, drive, ask: (q) => this.o.ask({ ...q, host: false, ip: host }) });
      return done ? { paired: true } : { paired: false };
    } finally { this.pairing = null; client.end(); }
  }

  /** opens a paired drive; when its computer has a new address, it is looked for. -> { fs, host, port } */
  async connect({ host, port, fp, drive, onClose }) {
    const key = this.load().key;
    const open = async (h, p) => { const c = new Lndfs(); await c.connect({ host: h, port: p, drive, key, fp, onClose }); return { fs: c, host: h, port: p }; };
    if (!/^[0-9a-f]{64}$/.test(fp)) throw Object.assign(new Error('This computer is not paired with the drive (any more). Pair them again.'), { code: 'LND_UNPAIRED' });
    try { return await open(host, port); } catch (e) {
      if (e.code === 'LND_UNPAIRED') throw e;
      const hit = (await find({ port: this.udp, own: this.fp, until: (a) => a.fp === fp })).find((a) => a.fp === fp);
      if (!hit || (hit.host === host && hit.port === port)) throw e;
      return open(hit.host, hit.port);
    }
  }
}

module.exports = { Lnd, TCP };
