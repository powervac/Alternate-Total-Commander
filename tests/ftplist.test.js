'use strict';
// Lists of files from FTP servers that do not keep to the usual form.
const test = require('node:test');
const assert = require('node:assert');
const { Ftpfs, parseListing } = require('../src/main/ftpclient');

const D = 'drwxrwxrwx   3 nobody   501          4096 Jan  5 10:17 ', F = '-rw-rw-rw-   1 nobody   501           123 Mar 12  2011 ';
const short = (t) => parseListing(t).map((x) => [x.name, x.isDirectory, x.size]);

test('a last line that is no file does not spoil the list', () => {
  const want = [['Films', true, 4096], ['a b.txt', false, 123]];
  for (const end of ['', 'rest of a name', '/bin/ls: ./x: Permission denied', '226 done', ' x']) assert.deepStrictEqual(short(`total 8\r\n${D}Films\r\n${F}a b.txt\r\n${end}\r\n`), want, end);
  assert.deepStrictEqual(short(`/complete:\r\ntotal 8\r\n${D}Films\r\n${F}a b.txt\r\n`), want);
});

test('an empty folder in all its forms', () => {
  for (const t of ['', '\r\n', 'total 0\r\n', '/complete:\r\ntotal 0\r\n', `${D}.\r\n${D}..\r\n`]) assert.deepStrictEqual(short(t), [], JSON.stringify(t));
});

test('lines of ls with other signs: unknown rights, no links, no owner', () => {
  assert.deepStrictEqual(short('drwxrwx--X  2 root root 4096 Jan 5 10:17 one\nd---rwxrwz nobody 4096 Jan 5 2012 two\n-rwxrwz--- 77 5 Jan 10:17 three 3\nlrwxrwzrwx 1 a b 9 2011-02-03 10:17 four -> /x\n-rwxrwzrwx 1 a b 9 2011-02-03 10:17 ..'),
    [['one', true, 4096], ['two', true, 4096], ['three 3', false, 77], ['four', false, 9]]);
  assert.strictEqual(parseListing('lrwxrwzrwx 1 a b 9 2011-02-03 10:17 four -> /x')[0].isSymbolicLink, true);
});

test('DOS and MLSD lists still work', () => {
  assert.deepStrictEqual(short('12-05-96  05:03PM       <DIR>          myDir\n11-14-97  04:21PM                  953 a.xml'), [['myDir', true, 0], ['a.xml', false, 953]]);
  assert.deepStrictEqual(short('type=dir;modify=20260101000000; Films\ntype=file;size=5; a.txt').map((x) => x.slice(0, 2)), [['Films', true], ['a.txt', false]]);
});

test('a list that nobody understands is shown, a very long line does not block the program', () => {
  assert.throws(() => parseListing('hello there\nwhat'), /does not understand[^]*hello there/);
  const t = Date.now();
  assert.throws(() => parseListing('-rwxrwzrwx ' + 'a 1 '.repeat(100000)));
  assert.ok(Date.now() - t < 2000);
});

test('the other way to ask: into the folder, LIST without anything', async () => {
  const asked = [];
  const c = { availableListCommands: ['LIST -a', 'LIST'], cd: async (d) => { asked.push('CWD ' + d); }, list: async (d) => { asked.push(c.availableListCommands[0] + (d ? ' ' + d : '')); return parseListing(d ? 'nonsense' : D + 'Films'); } };
  const f = new Ftpfs();
  assert.deepStrictEqual((await f._list(c, '/complete')).map((x) => x.name), ['Films']);
  await f._list(c, '/P2P');
  assert.deepStrictEqual(asked, ['LIST -a /complete', 'CWD /complete', 'LIST', 'CWD /P2P', 'LIST'], 'it is remembered');
  assert.deepStrictEqual(c.availableListCommands, ['LIST -a', 'LIST']);
  const bad = { availableListCommands: ['LIST'], cd: async () => {}, list: async () => parseListing('nonsense') };
  await assert.rejects(f._list(bad, '/x'), /nonsense/);
  await assert.rejects(f._list({ list: async () => { throw new Error('550 no'); } }, '/x'), /550 no/);
});
