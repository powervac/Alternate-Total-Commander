'use strict';
// WebDAV: only the server was typed, the program finds the kind of connection and the folder.
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const dns = require('dns').promises;
const { Davfs } = require('../src/main/davclient');
const { MockDav } = require('./helpers/davserver');
const { makeCert } = require('./helpers/cert');

const tls = makeCert(), skip = !tls, servers = [], lookup = dns.lookup;
const server = async (o) => { const s = await new MockDav({ outside: 403, ...o }).start(); servers.push(s); s.put('/a.txt', 'abc'); return s; };
const go = async (url, o = {}) => { const c = new Davfs(); await c.connect({ url, user: 'test', pass: 'secret', timeout: 4000, ...o }); return c; };
const names = async (c) => (await c.list('/')).map((x) => x.name);
const withPassword = (s) => s.log.filter((x) => x.headers.authorization);

describe('WebDAV, the address is found out', () => {
  afterEach(async () => { dns.lookup = lookup; for (const s of servers.splice(0)) await s.stop(); });

  for (const base of ['', '/webdav/Volume_1', '/webdav', '/dav', '/remote.php/webdav', '/remote.php/dav/files/test']) for (const auth of ['basic', 'digest']) {
    it(`finds ${base || 'the root'} (${auth})`, async () => {
      const s = await server({ base, auth });
      const c = await go(`127.0.0.1:${s.port}`);
      assert.equal(c.base + '/', s.url);
      assert.deepEqual(await names(c), ['a.txt']);
      assert.ok(withPassword(s).every((x) => x.url.startsWith(base + '/')), 'the password goes only to the folder that asked for it');
    });
  }

  it('http:// and no folder: finds the folder too; a folder that was typed stays', async () => {
    const s = await server({ base: '/webdav/Volume_1', auth: 'basic' });
    assert.equal((await go(`http://127.0.0.1:${s.port}`)).base + '/', s.url);
    assert.equal((await go(`127.0.0.1:${s.port}/webdav/Volume_1`)).base + '/', s.url);
    await assert.rejects(go(`http://127.0.0.1:${s.port}/other/`), /403/);
  });

  it('HTTPS with a certificate of its own in the own network', { skip }, async () => {
    const s = await server({ base: '/dav', auth: 'basic', tls });
    const c = await go(`127.0.0.1:${s.port}`);
    assert.deepEqual([c.base + '/', c.insecure, await names(c)], [s.url, true, ['a.txt']]);
  });

  it('on the internet: nothing without encryption, and the certificate counts', { skip }, async () => {
    const s = await server({ base: '/dav', auth: 'basic', tls }), open = await server({ base: '/dav', auth: 'basic' });
    dns.lookup = async () => [{ address: '93.184.216.34' }];
    await assert.rejects(go(`localhost:${s.port}`), /certificate is not trusted/);
    await assert.rejects(go(`localhost:${open.port}`), /does not speak HTTPS/);
    assert.equal(open.log.length + s.log.length, 0);
    assert.equal((await go(`localhost:${s.port}`, { insecure: true })).u.protocol, 'https:');
  });

  it('a wrong password stops the search at once', async () => {
    const s = await server({ base: '/webdav/Volume_1', auth: 'basic' });
    await assert.rejects(go(`127.0.0.1:${s.port}`, { pass: 'no' }), /Login failed/);
    assert.ok(withPassword(s).length <= 3, 'no more than for a full address');
    assert.ok(!s.log.some((x) => x.url === '/dav/'));
  });

  it('no WebDAV there, nobody there', async () => {
    const s = await server({ base: '/somewhere/else' });
    await assert.rejects(go(`127.0.0.1:${s.port}`), /no WebDAV folder was found/);
    const t = net.createServer(); await new Promise((r) => t.listen(0, '127.0.0.1', r)); const port = t.address().port; await new Promise((r) => t.close(r));
    await assert.rejects(go(`127.0.0.1:${port}`), /Connection refused/);
    await assert.rejects(go('no-such-host.invalid'), /Host not found/);
  });
});
