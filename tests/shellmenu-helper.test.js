'use strict';
// The helper of the Explorer menu: the line the program sends to it, and (on Windows) that it compiles, starts and answers.
// No menu is shown: the only request is for a file that does not exist.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const menu = require('../src/main/shellmenu');

test('a request is one line: the point and the files, divided by tabs', () => {
  assert.strictEqual(menu.request(['C:\\a b\\Отчёт.txt', 'C:\\x.txt'], 10.4, 20.6), '10\t21\tC:\\a b\\Отчёт.txt\tC:\\x.txt\n');
  assert.strictEqual(menu.request(['bad\nname', 'good'], 0, 0), '0\t0\tgood\n');
});

test('the compiled helper starts and understands a path with other than Latin letters', { skip: process.platform !== 'win32' }, async () => {
  assert.strictEqual(await menu.start(), true);
  const missing = path.join(os.tmpdir(), 'cmdr-нет-такой-папки', 'файл.txt');
  const r = await menu.show([missing], 0, 0);
  menu.stop();
  assert.match(r.error, /SHParseDisplayName/);
  assert.ok(r.error.endsWith(missing), r.error);
});
