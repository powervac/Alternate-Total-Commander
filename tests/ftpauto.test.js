'use strict';
// FTP, Security "Automatic": the program finds out what the server can do.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const dns = require('dns').promises;
const { Ftpfs, isPrivate } = require('../src/main/ftpclient');
const { MockFtp } = require('./helpers/ftpserver');
const { makeCert } = require('./helpers/cert');

const tls = makeCert(), skip = !tls, open = [];
let ex, im, plain, lookup;
const go = async (s, o = {}) => { const c = new Ftpfs(); await c.connect({ host: '127.0.0.1', port: s.port, user: 'test', pass: 'secret', security: 'auto', timeout: 3000, ...o }); open.push(c); return c; };
/** the same computer, but its name leads to an address on the internet */
const outside = async (fn) => { lookup = dns.lookup; dns.lookup = async () => [{ address: '93.184.216.34' }]; try { await fn(); } finally { dns.lookup = lookup; } };

describe('FTP, the security is found out', () => {
  before(async () => { plain = await new MockFtp().start(); if (tls) { ex = await new MockFtp({ tls }).start(); im = await new MockFtp({ tls, implicit: true }).start(); } });
  after(async () => { for (const c of open) await c.logout(); for (const s of [plain, ex, im]) if (s) await s.stop(); });

  it('takes TLS when the server has it; in the own network without a question about the certificate', { skip }, async () => {
    ex.put('a.txt', 'abc');
    const c = await go(ex);
    assert.equal(c.base, `ftps://test@127.0.0.1:${ex.port}`);
    assert.deepEqual((await c.list('/')).map((x) => x.name), ['a.txt']);
    assert.ok(ex.commands.filter((x) => x === 'AUTH TLS').length === 2 && ex.passes.length === 1, 'the password was sent once, after TLS');
  });

  it('takes implicit TLS', { skip }, async () => { im.put('b.txt', 'b'); const c = await go(im); assert.deepEqual([c.opts.security, (await c.list('/')).length], ['implicit', 1]); });

  it('takes plain FTP in the own network and keeps to it when it connects again', async () => {
    plain.put('c.txt', 'c');
    const c = await go(plain);
    assert.deepEqual([c.base, (await c.list('/')).map((x) => x.name)], [`ftp://test@127.0.0.1:${plain.port}`, ['c.txt']]);
    const n = plain.commands.filter((x) => x === 'AUTH TLS').length;
    c._drop();
    assert.equal((await c.list('/')).length, 1);
    assert.equal(plain.commands.filter((x) => x === 'AUTH TLS').length, n);
  });

  it('a server with TLS that is too old, or broken: plain FTP at home', async () => {
    const s = net.createServer((k) => { k.on('error', () => {}); k.write('220 old\r\n'); k.on('data', (d) => { if (/^AUTH/.test(d)) k.write('234 go\r\n'); else k.end(Buffer.from([21, 3, 1, 0, 2, 2, 70])); }); });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    const c = new Ftpfs();
    c.opts = { host: '127.0.0.1', port: s.address().port, timeout: 2000 };
    assert.deepEqual(await c._detect(), { security: 'none', insecure: true });
    s.close();
  });

  it('on the internet the password is never sent without encryption, and the certificate counts', async () => {
    await outside(async () => {
      const n = plain.passes.length;
      await assert.rejects(go(plain, { host: 'localhost' }), /no encryption.*Plain FTP/s);
      assert.equal(plain.passes.length, n);
      if (!tls) return;
      const m = ex.passes.length;
      await assert.rejects(go(ex, { host: 'localhost' }), /certificate is not trusted/);
      await assert.rejects(go(im, { host: 'localhost' }), /certificate is not trusted/);
      assert.equal(ex.passes.length, m);
      assert.equal((await go(ex, { host: 'localhost', insecure: true })).opts.security, 'explicit');
    });
  });

  it('nobody there, an unknown name, a wrong password: the usual messages', async () => {
    const t = net.createServer(); await new Promise((r) => t.listen(0, '127.0.0.1', r)); const port = t.address().port; await new Promise((r) => t.close(r));
    await assert.rejects(go({ port }), /Connection refused/);
    await assert.rejects(go(plain, { host: 'no-such-host.invalid' }), /Host not found/);
    await assert.rejects(go(plain, { pass: 'no' }), /Login failed/);
  });

  it('addresses of the own network', () => {
    for (const a of ['10.1.2.3', '127.0.0.1', '192.168.2.32', '172.16.0.1', '172.31.9.9', '169.254.1.1', '::1', 'fe80::1', 'fd00::5', '::ffff:192.168.1.1']) assert.ok(isPrivate(a), a);
    for (const a of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.1.1', '100.1.1.1', '2001:db8::1', '::ffff:8.8.8.8', 'nas', '']) assert.ok(!isPrivate(a), a);
  });
});
