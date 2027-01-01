'use strict';
// A tracker and a computer that gives a torrent away, both on 127.0.0.1: seeder({ 'film.mp4': Buffer, ... }, { name }) -> { file (the .torrent as a Buffer), magnet, uploaded(), stop() }
const fs = require('fs');
const os = require('os');
const path = require('path');

async function seeder(files, { name = 'The Films', limit = -1 } = {}) {
  const { default: WebTorrent } = await import('webtorrent');
  const { default: Server } = await import('bittorrent-tracker/server');
  const tracker = new Server({ udp: false, ws: false, stats: false, http: true });
  await new Promise((res, rej) => { tracker.on('error', rej); tracker.listen(0, '127.0.0.1', res); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commander-seed-')), root = path.join(dir, name);
  for (const [n, data] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); fs.writeFileSync(path.join(root, n), data); }
  const client = new WebTorrent({ utp: false, natUpnp: false, natPmp: false, dht: false, lsd: false, utPex: false, uploadLimit: limit });
  const announce = [`http://127.0.0.1:${tracker.http.address().port}/announce`];
  const t = await new Promise((res, rej) => { client.on('error', rej); client.seed(root, { name, announce, announceList: [announce] }, res); });
  await new Promise((res) => { if (tracker.torrents[t.infoHash]) res(); else tracker.once('start', res); });
  return {
    file: Buffer.from(t.torrentFile),
    magnet: t.magnetURI,
    hash: t.infoHash,
    uploaded: () => t.uploaded,
    limit: (n) => client.throttleUpload(n),
    async stop() {
      await new Promise((res) => client.destroy(() => res()));
      await new Promise((res) => tracker.close(() => res()));
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}
module.exports = { seeder };
