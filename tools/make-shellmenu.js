'use strict';
// Compiles the helper of the Explorer context menu (src/main/shellmenu/ShellMenu.cs) into build/helper/ShellMenu.exe with the C# compiler that
// is part of Windows, so that nothing has to be compiled on the computer of a user.
//   node tools/make-shellmenu.js
// It also runs by itself before a Windows package is built (electron-builder "beforePack") and when the program runs from the source folder.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'src', 'main', 'shellmenu', 'ShellMenu.cs');
const EXE = path.join(ROOT, 'build', 'helper', 'ShellMenu.exe');

function compiler() {
  const net = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET');
  const found = ['Framework64', 'Framework'].map((d) => path.join(net, d, 'v4.0.30319', 'csc.exe')).find((f) => fs.existsSync(f));
  if (!found) throw new Error('The C# compiler of Windows (csc.exe of .NET Framework 4) was not found.');
  return found;
}

/** -> the path of the helper; compiled only when it is missing or older than its source (force: always) */
function build({ force = false } = {}) {
  if (!force && fs.existsSync(EXE) && fs.statSync(EXE).mtimeMs >= fs.statSync(SOURCE).mtimeMs) return EXE;
  fs.mkdirSync(path.dirname(EXE), { recursive: true });
  try {
    execFileSync(compiler(), ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/utf8output', '/r:System.Windows.Forms.dll', '/out:' + EXE, SOURCE], { stdio: 'pipe', windowsHide: true });
  } catch (err) {
    throw new Error('The menu helper could not be compiled: ' + String(err.stdout || err.message).trim());
  }
  return EXE;
}

/** electron-builder hook */
async function beforePack(context) {
  if (context.electronPlatformName !== 'win32') return;
  build({ force: true });
  console.log('  • menu helper compiled: build/helper/ShellMenu.exe');
}

exports.default = beforePack;
exports.build = build;
exports.EXE = EXE;

if (require.main === module) console.log(build({ force: true }));
