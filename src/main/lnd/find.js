'use strict';
// Local Network Drive: who in the local network has one? A question goes out on every network card (to the whole subnet and to a multicast
// address, because some routers pass only one of them on), and every computer with a shared drive answers the one who asked.
// The answer is only a hint: the connection checks the key of the computer.
const dgram = require('dgram');
const os = require('os');
const { isPrivate } = require('../ownnet');
const { cleanName } = require('./pair');

const GROUP = '239.255.76.68';
const PORT = 48623;
const ASK = 'commander-lnd?1';

/** the cards of this computer with an address of a local network: [{ address, broadcast }] */
function cards(list = os.networkInterfaces()) {
  const num = (s) => s.split('.').reduce((n, x) => n * 256 + +x, 0);
  const out = [];
  for (const all of Object.values(list)) for (const a of all || []) {
    if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || !isPrivate(a.address)) continue;
    const mask = num(a.netmask), b = (num(a.address) & mask) | ~mask;
    out.push({ address: a.address, broadcast: [24, 16, 8, 0].map((s) => (b >>> s) & 255).join('.') });
  }
  return out;
}

/** answers questions; about() -> { fp, name, port, drives: [{ id, name, mode }] } or null. -> { stop() } */
function beacon(about, port = PORT) {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let timer = null;
  const joined = new Set();
  const join = () => { // (a card can come later: Wi-Fi after the sleep)
    const now = new Set(cards().map((c) => c.address));
    for (const a of joined) if (!now.has(a)) joined.delete(a);
    for (const a of now) if (!joined.has(a)) try { s.addMembership(GROUP, a); joined.add(a); } catch { /* the subnet question still comes */ }
  };
  s.on('error', () => {});
  s.on('message', (m, from) => {
    if (m.toString('latin1', 0, 64) !== ASK || !isPrivate(from.address)) return;
    const a = about();
    if (!a) return;
    const drives = [...a.drives];
    let text;
    do { text = JSON.stringify({ commander: 1, ...a, drives }); } while (Buffer.byteLength(text) > 1200 && drives.pop()); // one packet
    s.send(text, from.port, from.address, () => {});
  });
  s.bind(port, () => { join(); timer = setInterval(join, 30000); timer.unref(); });
  return { stop() { clearInterval(timer); try { s.close(); } catch { /* not open */ } } };
}

/** one answer, checked: null when it is not one of ours */
function parse(m, address) {
  let j;
  try { j = JSON.parse(m.toString('utf8')); } catch { return null; }
  if (!j || j.commander !== 1 || !/^[0-9a-f]{64}$/.test(j.fp) || !(Number.isInteger(j.port) && j.port > 0 && j.port < 65536) || !Array.isArray(j.drives)) return null;
  return {
    fp: j.fp, name: cleanName(j.name), host: address, port: j.port,
    drives: j.drives.filter((d) => d && /^[\w-]{1,64}$/.test(d.id)).slice(0, 50).map((d) => ({ id: d.id, name: cleanName(d.name), mode: d.mode === 'rw' ? 'rw' : 'ro' })),
  };
}

/** asks for ms milliseconds -> [{ fp, name, host, port, drives }]. o: { ms, port, own (fp of this computer: left out), until(found) -> enough?, host (ask only this address) } */
function find({ ms = 2500, port = PORT, own = '', until, host } = {}) {
  return new Promise((resolve) => {
    const found = new Map(), socks = [], timers = [];
    let over = false;
    const end = () => { if (over) return; over = true; timers.forEach(clearTimeout); for (const s of socks) try { s.close(); } catch { /* closed */ } resolve([...found.values()]); };
    const got = (m, from) => {
      const a = isPrivate(from.address) && parse(m, from.address);
      if (!a || a.fp === own || found.has(a.fp)) return;
      found.set(a.fp, a);
      if (until && until(a)) end();
    };
    for (const c of host ? [{ address: undefined, to: host }] : cards()) {
      const s = dgram.createSocket('udp4');
      socks.push(s);
      s.on('error', () => {});
      s.on('message', got);
      s.bind(0, c.address, () => {
        if (!c.to) { try { s.setBroadcast(true); s.setMulticastInterface(c.address); s.setMulticastTTL(1); } catch { /* one of the ways is enough */ } }
        const ask = () => { if (!over) for (const to of c.to ? [c.to] : [c.broadcast, GROUP]) s.send(ASK, port, to, () => {}); };
        for (const t of [0, 300, 1000]) timers.push(setTimeout(ask, t)); // (a packet can get lost)
      });
    }
    timers.push(setTimeout(end, ms));
  });
}

module.exports = { find, beacon, cards, parse, PORT };
