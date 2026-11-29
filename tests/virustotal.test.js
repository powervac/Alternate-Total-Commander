'use strict';
// tools/virustotal.js against a pretend VirusTotal on this computer (no real service, no real key).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const state = { uploads: [], keys: new Set(), known: {}, verdict: { malicious: 0, suspicious: 0, undetected: 60, harmless: 0, timeout: 3 } };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    state.keys.add(req.headers['x-apikey']);
    const base = `http://127.0.0.1:${server.address().port}/api/v3`;
    if (req.url === '/api/v3/files/upload_url') return send(200, { data: base + '/big-upload' });
    if (req.url === '/api/v3/big-upload') { state.uploads.push(Buffer.concat(chunks).toString('latin1')); return send(200, { data: { id: 'an1' } }); }
    if (req.url === '/api/v3/analyses/an1') return send(200, { data: { attributes: { status: 'completed', stats: state.verdict, date: 1795000000 } } });
    const sha = req.url.split('/').pop();
    if (state.known[sha]) return send(200, { data: { attributes: { last_analysis_stats: state.known[sha], last_analysis_date: 1795000000 } } });
    return send(404, { error: { code: 'NotFoundError' } });
  });
});

let vt;
let mod;
test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.VT_API = `http://127.0.0.1:${server.address().port}/api/v3`;
  mod = require('../tools/virustotal');
  vt = mod.client('k'.repeat(64), { pause: 1 });
});
test.after(() => server.close());

test('engines without a verdict are not counted; no verdict at all gives nothing', () => {
  assert.deepStrictEqual(mod.summary({ malicious: 1, suspicious: 1, undetected: 5, harmless: 1, timeout: 9 }, 1795000000).engines, 8);
  assert.strictEqual(mod.summary({ timeout: 3 }), null);
});

test('a known file is not uploaded, an unknown one is, a flagged one gets no link', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdr-vt-'));
  const file = path.join(dir, 'b.bin');
  fs.writeFileSync(file, 'the unknown file');
  const local = mod.findFiles([dir], new Set([16]));
  const shaB = [...local.keys()][0];
  state.known.aaa = { malicious: 0, undetected: 70 };
  state.known.ccc = { malicious: 2, undetected: 68 };
  const checks = { files: [{ name: 'a', sha256: 'aaa' }, { name: 'b', sha256: shaB }, { name: 'c', sha256: 'ccc' }, { name: 'd', sha256: 'ddd' }] };
  let saved = 0;
  const flagged = await mod.scan(checks, local, vt, { save: () => saved++ });
  assert.strictEqual(state.uploads.length, 1);
  assert.ok(state.uploads[0].includes('the unknown file'));
  assert.deepStrictEqual(checks.files.map((f) => f.vt && [f.vt.detections, f.vt.engines]), [[0, 70], [0, 60], undefined, undefined]);
  assert.deepStrictEqual(flagged.map((f) => [f.name, f.detections]), [['c', 2]]);
  assert.strictEqual(saved, 2);
  assert.deepStrictEqual([...state.keys].filter(Boolean), ['k'.repeat(64)]);
  fs.rmSync(dir, { recursive: true, force: true });
});
