'use strict';
// Compiles the helpers for Windows with the C# compiler that is part of Windows, so that nothing has to be compiled on the computer of a user:
// build/helper/ShellMenu.exe (the Explorer context menu) and build/helper/PhoneHelper.exe (phones on a USB cable).
// On a Mac: build/helper/PhoneHelper with clang (of the Command Line Tools of Xcode), for Apple Silicon and Intel in one file.
//   node tools/make-shellmenu.js
// It also runs by itself before a package for Windows or macOS is built (electron-builder "beforePack") and when the program runs from the source folder.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HELPERS = {
  menu: { source: path.join(ROOT, 'src', 'main', 'shellmenu', 'ShellMenu.cs'), exe: path.join(ROOT, 'build', 'helper', 'ShellMenu.exe'), args: ['/target:winexe', '/r:System.Windows.Forms.dll'] },
  phone: { source: path.join(ROOT, 'src', 'main', 'phone', 'PhoneHelper.cs'), exe: path.join(ROOT, 'build', 'helper', 'PhoneHelper.exe'), args: ['/target:exe', '/r:System.Web.Extensions.dll'] },
  phonemac: { mac: true, source: path.join(ROOT, 'src', 'main', 'phone', 'PhoneHelper.c'), exe: path.join(ROOT, 'build', 'helper', 'PhoneHelper'), args: ['-framework', 'IOKit', '-framework', 'CoreFoundation'] },
};
const EXE = HELPERS.menu.exe;

function compiler() {
  const net = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET');
  const found = ['Framework64', 'Framework'].map((d) => path.join(net, d, 'v4.0.30319', 'csc.exe')).find((f) => fs.existsSync(f));
  if (!found) throw new Error('The C# compiler of Windows (csc.exe of .NET Framework 4) was not found.');
  return found;
}

/** -> the path of the helper; compiled only when it is missing or older than its source (force: always) */
function build(which = 'menu', { force = false } = {}) {
  const { source, exe, args, mac } = HELPERS[which];
  if (!force && fs.existsSync(exe) && fs.statSync(exe).mtimeMs >= fs.statSync(source).mtimeMs) return exe;
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  try {
    if (mac) execFileSync('clang', ['-O2', '-Wall', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-o', exe, source, ...args], { stdio: 'pipe' });
    else execFileSync(compiler(), ['/nologo', '/platform:anycpu', '/optimize+', '/utf8output', ...args, '/out:' + exe, source], { stdio: 'pipe', windowsHide: true });
  } catch (err) {
    throw new Error('The ' + which + ' helper could not be compiled: ' + String((err.stdout && err.stdout.length ? err.stdout : err.stderr) || err.message).trim());
  }
  return exe;
}

/** the helpers of a system */
const on = (platform) => Object.keys(HELPERS).filter((k) => platform === (HELPERS[k].mac ? 'darwin' : 'win32'));

/** electron-builder hook */
async function beforePack(context) {
  if (context.electronPlatformName === 'win32') require('./portable-starter').patch();
  for (const which of on(context.electronPlatformName)) console.log('  • helper compiled: ' + path.relative(ROOT, build(which, { force: true })));
}

exports.default = beforePack;
exports.build = build;
exports.EXE = EXE;

if (require.main === module) for (const which of on(process.platform)) console.log(build(which, { force: true }));
