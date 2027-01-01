'use strict';
// The update on a Mac runs in a Terminal window (the install script may have to ask for a password there). What is typed into that window:
// the install command and, only when it ended well, a small script that ends the shell and closes this one window. After an error it stays.
const fs = require('fs');
const path = require('path');

// The closing is done by a program of the window itself: Terminal needs no permission to be told something from its own windows, and
// Commander has quit meanwhile. It waits until nothing runs in the window (else Terminal would ask whether to stop it). A window with
// more tabs is in use for something else and stays.
const SCRIPT = `#!/bin/sh
# written by Commander: closes the Terminal window of a finished update
T="$(tty)"
trap '' HUP # (the end of the shell must not end osascript; nohup alone comes too late when this script is quicker)
osascript - "$T" >/dev/null 2>&1 <<'END' &
on run a
  tell application "Terminal"
    repeat with w in windows
      if (count tabs of w) is 1 and tty of tab 1 of w is item 1 of a then
        repeat 20 times
          if (count processes of tab 1 of w) is 0 then exit repeat
          delay 0.5
        end repeat
        close w saving no
        return
      end if
    end repeat
  end tell
end run
END
`;

/** writes the script into `dir` and gives the line for the window; `cmd` is the install command. Without the script: only the command */
function windowLine(cmd, dir) {
  const file = path.join(dir, 'close-update-window.sh');
  try { fs.writeFileSync(file, SCRIPT); } catch { return cmd; }
  return `${cmd} && exec sh '${file.replace(/'/g, "'\\''")}'`; // (exec: the script takes the place of the shell, so that the shell has ended too)
}

/** arguments of osascript that open Terminal with the line */
const openArgs = (line) => ['-e', 'tell application "Terminal" to activate', '-e', `tell application "Terminal" to do script "${line.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`];

module.exports = { windowLine, openArgs };
