'use strict';
// Amazon S3 and OneDrive: the connection windows and the files in a panel. S3 = a small server on this computer, OneDrive = prepared answers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Commander, until } = require('./commander.js');
const { s3server } = require('../helpers/s3server.js');

let c, s3;
test.before(async () => { s3 = await s3server(); s3.put('photos', 'a.txt', 'from s3'); s3.put('photos', 'dir/b.txt', 'b'); s3.put('other', 'x', ''); c = await Commander.start({}); });
test.after(async () => { if (c) await c.end(); await s3.close(); });
test.afterEach(async () => { assert.deepStrictEqual(c.errors.splice(0), [], 'no errors in the page'); await c.win.evaluate(async () => { for (const p of panels) if (p.rem) await nasDisconnect(p); nasSave([]); store.set('cloudApp', {}); }); });
const net = (item) => c.opens(() => c.menu('Net', item));
const says = (d, re) => until('the state ' + re, async () => re.test(await d.locator('.nas-status').textContent()));
const rem = () => c.win.evaluate(() => panels[0].rem && panels[0].rem.type + ' ' + panels[0].rem.path);
const shows = (i, name) => until(name + ' in the panel', async () => (await c.names(i)).includes(name));

test('S3: what is missing is told, the buckets open in the panel, copy to and from it, new folder, delete', async () => {
  await c.files({}, { 'up.txt': 'to s3' });
  const d = await net('Amazon S3...');
  assert.deepStrictEqual(await d.locator('.nas-row:visible label').allTextContents().then((l) => l.map((x) => x.trim()).filter((x) => /:$/.test(x))), ['Name:', 'Address:', 'Access key ID:', 'Secret key:', 'Region:', 'Bucket:', 'Local folder:']);
  await d.locator('.n-connect').click(); await says(d, /access key ID and the secret key/); await d.locator('.n-save').click(); await says(d, /access key ID/);
  await d.locator('.n-url').fill(s3.url); await d.locator('.n-user').fill('KEY'); await d.locator('.n-pass').fill('bad'); await d.locator('.n-connect').click(); await says(d, /wrong secret key/);
  await d.locator('.n-pass').fill('se/cret+1'); await d.locator('.n-region').fill('us-east-1'); await d.locator('.n-name').fill('my s3'); await d.locator('.n-remember').check();
  await c.closes(d, () => d.locator('.n-connect').click()); await until('connected', async () => (await rem()) === 's3 /');
  await shows(0, '[photos]'); await shows(0, '[other]');
  assert.deepStrictEqual(await c.win.evaluate(() => { const r = nasLoad()[0]; return [r.type, r.region, !!r.pw, r.pw.includes('cret')]; }), ['s3', 'us-east-1', true, false]);
  await c.win.evaluate(() => panels[0].loadRem(panels[0].rem, '/photos')); await shows(0, 'a.txt'); await shows(0, '[dir]');
  // from the server
  await c.win.evaluate(() => { panels[0].focus(); panels[0].setCursor ? panels[0].setCursor(panels[0].items.findIndex((x) => x.name === 'a.txt')) : 0; });
  await c.to('a.txt'); let q = await c.opens('F5'); await c.closes(q, 'Enter');
  await until('the copy', () => fs.existsSync(path.join(c.right, 'a.txt')) && fs.readFileSync(path.join(c.right, 'a.txt'), 'utf8') === 'from s3');
  // to the server
  await c.win.evaluate(() => panels[1].focus()); await c.to('up.txt'); q = await c.opens('F5'); await c.closes(q, 'Enter');
  await until('uploaded', () => s3.buckets.get('photos').has('up.txt')); assert.strictEqual(String(s3.buckets.get('photos').get('up.txt').data), 'to s3');
  await c.win.evaluate(() => panels[0].focus()); await shows(0, 'up.txt');
  await c.to('[dir]'); q = await c.opens('F8'); assert.match(await q.locator('.dlg').textContent(), /from the server\?/); await c.closes(q, 'Enter');
  await until('deleted', () => !s3.buckets.get('photos').has('dir/b.txt'));
});

test('S3: a saved connection starts in its bucket', async () => {
  await c.files({});
  await c.win.evaluate(async (url) => nasSave([{ id: 'r1', type: 's3', name: 'one', url, user: 'KEY', pw: (await api.nasCrypt({ text: 'se/cret+1' })).text, remember: true, remoteDir: 'photos', region: '' }]), s3.url);
  const d = await net('Amazon S3...'); await c.closes(d, () => d.locator('.n-connect').click()); await until('in the bucket', async () => (await rem()) === 's3 /photos');
});

test('OneDrive: the setup, the sign-in, the new login is kept, another account', async () => {
  await c.files({});
  const asked = await c.fake({ cloudDefaults: {}, cloudOnedriveSignIn: [{ error: 'closed' }, { refreshToken: 'T' }], cloudConnect: [{ refreshToken: 'T1', account: 'me@x' }, { refreshToken: 'T2', account: 'me@x' }, { refreshToken: 'T3' }], nasList: { items: [] }, openUrl: null, nasDisconnect: null, cloudCancelSignIn: null }, async () => {
    let d = await net('OneDrive...'); assert.match(await d.locator('.n-signin').textContent(), /Sign in with Microsoft/);
    await d.locator('.n-signin').click(); await says(d, /One-time step: Microsoft/); assert.match(await d.locator('.n-help-text').textContent(), /http:\/\/localhost/); await d.locator('.n-helpbody .n-link').click();
    await d.locator('.n-appkey').fill('APP'); await d.locator('.n-signin').click(); await says(d, /closed/);
    await c.closes(d, () => d.locator('.n-signin').click()); await until('connected', async () => (await rem()) === 'onedrive /');
    const pw = () => c.win.evaluate(async () => (await api.nasCrypt({ text: nasLoad()[0].pw, decrypt: true })).text);
    assert.strictEqual(await pw(), 'T1');
    await c.win.evaluate(() => { panels[0].rem = null; }); d = await net('OneDrive...'); assert.match(await d.locator('.n-hero-sub').textContent(), /You are signed in/);
    await c.closes(d, () => d.locator('.n-connect').click()); await until('connected again', async () => (await rem()) === 'onedrive /'); assert.strictEqual(await pw(), 'T2');
    await c.win.evaluate(() => remoteConnect('onedrive', nasLoad()[0], 'T2')); assert.strictEqual(await pw(), 'T3'); // connecting by itself
    await c.win.evaluate(() => { panels[0].rem = null; });
  });
  assert.match(asked.find((x) => x[0] === 'openUrl')[1], /entra\.microsoft\.com/);
  assert.deepStrictEqual(asked.filter((x) => x[0] === 'cloudConnect').map((x) => [x[1].kind, x[1].appKey, x[1].refreshToken]), [['onedrive', 'APP', 'T'], ['onedrive', 'APP', 'T1'], ['onedrive', 'APP', 'T2']]);
});
