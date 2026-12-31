'use strict';
// Compiles the helpers for Windows with the C# compiler that is part of Windows, so that nothing has to be compiled on the computer of a user:
// build/helper/ShellMenu.exe (the Explorer context menu) and build/helper/PhoneHelper.exe (phones on a USB cable).
//   node tools/make-shellmenu.js
// It also runs by itself before a Windows package is built (electron-builder "beforePack") and when the program runs from the source folder.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HELPERS = {
  menu: { source: path.join(ROOT, 'src', 'main', 'shellmenu', 'ShellMenu.cs'), exe: path.join(ROOT, 'build', 'helper', 'ShellMenu.exe'), args: ['/target:winexe', '/r:System.Windows.Forms.dll'] },
  phone: { source: path.join(ROOT, 'src', 'main', 'phone', 'PhoneHelper.cs'), exe: path.join(ROOT, 'build', 'helper', 'PhoneHelper.exe'), args: ['/target:exe', '/r:System.Web.Extensions.dll'] },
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
  const { source, exe, args } = HELPERS[which];
  if (!force && fs.existsSync(exe) && fs.statSync(exe).mtimeMs >= fs.statSync(source).mtimeMs) return exe;
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  try {
    execFileSync(compiler(), ['/nologo', '/platform:anycpu', '/optimize+', '/utf8output', ...args, '/out:' + exe, source], { stdio: 'pipe', windowsHide: true });
  } catch (err) {
    throw new Error('The ' + which + ' helper could not be compiled: ' + String(err.stdout || err.message).trim());
  }
  return exe;
}

/** electron-builder hook */
async function beforePack(context) {
  if (context.electronPlatformName !== 'win32') return;
  for (const which of Object.keys(HELPERS)) console.log('  • helper compiled: ' + path.relative(ROOT, build(which, { force: true })));
}

exports.default = beforePack;
exports.build = build;
exports.EXE = EXE;

if (require.main === module) for (const which of Object.keys(HELPERS)) console.log(build(which, { force: true }));
