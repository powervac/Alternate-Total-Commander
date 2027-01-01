'use strict';
// The portable exe unpacks the program into a folder in TEMP, which is the same at every start, and electron-builder empties that folder at the start and at the end.
// So a second start of the exe took the files away from the program that was running already (ffmpeg, 7za ...: what is not open at the moment).
// This changes the script of electron-builder (portable.nsi) before the exe is built:
//  - only one starter at a time unpacks or deletes (the file <folder>.lock);
//  - every starter keeps Commander.exe open while its program runs: when somebody has it open, the files are used as they are and nobody deletes them;
//  - the last one deletes the folder.
// It runs by itself before a package for Windows is built (make-shellmenu.js, "beforePack").
const fs = require('fs');
const path = require('path');

const MARK = '# one folder for several starts';
const SCRIPT = () => path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates', 'nsis', 'portable.nsi');

const LOCK = (n) => `  StrCpy $starterTries 0
  lock${n}:
    ClearErrors
    FileOpen $starterLock "$INSTDIR.lock" w
    IfErrors 0 locked${n}
    IntOp $starterTries $starterTries + 1
    IntCmp $starterTries 600 locked${n}
    Sleep 200
    Goto lock${n}
  locked${n}:`;
/** goes to `used` when the program in the folder runs */
const USED = (n, used) => `  IfFileExists "$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" 0 free${n}
    ClearErrors
    FileOpen $starterHold "$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" a
    IfErrors ${used}
    FileClose $starterHold
  free${n}:`;

const CHANGES = [
  [/^Section\n/m, `${MARK}\nVar starterLock\nVar starterHold\nVar starterTries\n\nSection\n`],
  [/^ *RMDir \/r \$INSTDIR\n *SetOutPath \$INSTDIR\n/m, `${LOCK(1)}\n${USED(1, 'unpacked')}\n  RMDir /r $INSTDIR\n  SetOutPath $INSTDIR\n`],
  [/^(?= *System::Call 'Kernel32::SetEnvironmentVariable\(t, t\)i \("PORTABLE_EXECUTABLE_DIR")/m, `  unpacked:\n  FileOpen $starterHold "$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" r\n  FileClose $starterLock\n\n`],
  [/^ *SetOutPath \$EXEDIR\n\s*RMDir \/r \$INSTDIR\n/m, `  SetOutPath $EXEDIR\n  FileClose $starterHold\n${LOCK(2)}\n${USED(2, 'leave')}\n  RMDir /r $INSTDIR\n  leave:\n  FileClose $starterLock\n  Delete "$INSTDIR.lock"\n`],
];

/** the changed script; an unknown script (a new version of electron-builder) is an error, never an exe without the change */
function change(text) {
  if (text.includes(MARK)) return text;
  let s = text.replace(/\r\n/g, '\n');
  CHANGES.forEach(([what, by], i) => {
    if (!what.test(s)) throw new Error(`portable.nsi of electron-builder has changed: place ${i + 1} of tools/portable-starter.js was not found.`);
    s = s.replace(what, () => by);
  });
  return s;
}

function patch(file = SCRIPT()) {
  const was = fs.readFileSync(file, 'utf8'), now = change(was);
  if (now !== was) fs.writeFileSync(file, now);
}

module.exports = { change, patch };
if (require.main === module) patch();
