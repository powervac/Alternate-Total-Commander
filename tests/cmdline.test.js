'use strict';
// The command line under the panels: the shell is recognised, and the command arrives there unchanged (Windows only).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { isPowerShell, windowArgs } = require('../src/main/cmdline');

test('PowerShell commands are told from commands of cmd', () => {
  for (const c of ['mkdir "$env:APPDATA\\Commander\\x" -Force; explorer .', 'Get-ChildItem', 'dir | Select-Object -First 3', '$x = 1; $x', '& "C:\\a b.exe"', '[Math]::Pi', 'copy-item a b']) assert.ok(isPowerShell(c), c);
  for (const c of ['dir', 'docker-compose up', 'git commit -m "a; b"', 'echo %APPDATA%', 'start-me.exe', 'apt-get update', 'cd .. & dir', 'npm run build', 'echo $5']) assert.ok(!isPowerShell(c), c);
});

test('the command arrives unchanged', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmd line-'));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); // rmSync does not wait between its tries
  fs.mkdirSync(path.join(dir, 'a b'));
  fs.writeFileSync(path.join(dir, 'a b', 'say it.cmd'), '@echo [%~1] [%~2]\r\n');
  const ended = [];
  const run = async (name, cmd) => {
    const child = spawn('cmd.exe', windowArgs(cmd), { cwd: dir, windowsHide: true, stdio: 'ignore', windowsVerbatimArguments: true });
    ended.push(new Promise((r) => { child.on('exit', r); child.on('error', r); })); // its folder can be removed only after that
    const f = path.join(dir, name);
    for (let i = 0; i < 200; i++) { try { const s = fs.readFileSync(f, 'latin1').replace(/\0/g, '').trim(); if (/END/.test(s)) return s; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 100)); }
    return 'nothing';
  };
  const [amp, quotes, ps] = await Promise.all([
    run('1.txt', 'echo one> 1.txt & echo two| findstr two>> 1.txt && echo END>> 1.txt & exit'),
    run('2.txt', '"a b\\say it.cmd" "x y" "(z)" > 2.txt & echo END>> 2.txt & exit'),
    run('3.txt', '$a = "p & q"; "$a | $env:OS END" | Out-File 3.txt; exit'),
  ]);
  await Promise.race([Promise.all(ended), new Promise((r) => setTimeout(r, 10000).unref())]);
  assert.match(amp, /^one\s+two\s+END$/);
  assert.match(quotes, /^\[x y\] \[\(z\)\]\s+END$/);
  assert.match(ps, /p & q \| Windows_NT END/);
});
