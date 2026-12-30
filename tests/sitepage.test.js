'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { stamp } = require('../tools/sitepage');

const PAGE = `<script>{"softwareVersion": "0.1.1"}</script><b data-ver="all">0.1.1</b>
<a class="btn" data-dl="win" href="https://altcom.cc/downloads/P.exe" download="old.exe">Windows <span data-ver="win">0.1.1</span>, <i data-size="win">1 MB</i></a>
<a class="btn" data-dl="linux" href="https://altcom.cc/downloads/L.AppImage?v=0.1.1" download="old.AppImage"><i data-size="linux">2 MB</i></a>
<i data-ver="mac">0.1.1</i><pre>Get-FileHash .\\<span data-file="win">old.exe</span></pre><pre data-file="linux">old</pre><a href="other.exe">Other 0.1.1</a>`;

test('a release of all systems writes every version, name and size', () => {
  const h = stamp(PAGE, { win: { version: '0.2.0', size: 106166221 }, linux: { version: '0.2.0', size: 146441970 }, mac: { version: '0.2.0' } }, '0.2.0');
  assert.ok(h.includes('"softwareVersion": "0.2.0"'));
  assert.ok(h.includes('href="https://altcom.cc/downloads/P.exe?v=0.2.0" download="Alternate-Commander-0.2.0-Windows-portable.exe">Windows <span data-ver="win">0.2.0</span>, <i data-size="win">101 MB</i>'));
  assert.ok(h.includes('href="https://altcom.cc/downloads/L.AppImage?v=0.2.0" download="Alternate-Commander-0.2.0-Linux-x86_64.AppImage"><i data-size="linux">140 MB</i>'));
  assert.ok(h.includes('<span data-file="win">Alternate-Commander-0.2.0-Windows-portable.exe</span>'));
  assert.ok(h.includes('<i data-ver="mac">0.2.0</i>'));
  assert.ok(h.includes('<a href="other.exe">Other 0.1.1</a>'), 'other links are left alone');
  assert.strictEqual(h.match(/0\.1\.1/g).length, 1);
});

test('a release of one system leaves the numbers of the others; doing it twice changes nothing', () => {
  const once = stamp(PAGE, { win: { version: '0.2.0', size: 1048576 } }, '0.2.0');
  assert.ok(once.includes('<i data-ver="mac">0.1.1</i>'));
  assert.ok(once.includes('L.AppImage?v=0.1.1" download="old.AppImage"'));
  assert.ok(once.includes('<b data-ver="all">0.2.0</b>'));
  assert.strictEqual(stamp(once, { win: { version: '0.2.0', size: 1048576 } }, '0.2.0'), once);
});

test('only a version is written into the page', () => {
  assert.throws(() => stamp(PAGE, { win: { version: '"><script>' } }, '1.0.0'), /Not a version/);
});
