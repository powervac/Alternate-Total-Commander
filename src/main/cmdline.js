'use strict';
// The command line under the panels on Windows: which shell runs a command, and the arguments that open it in a console window of its own.
// "start" (of an outer cmd.exe) opens the window, so everything that means something to cmd has to be hidden from that outer one.

const VERBS = 'Add|Clear|Compare|Convert|ConvertFrom|ConvertTo|Copy|Disable|Enable|Expand|Compress|Export|ForEach|Format|Get|Import|Install|Invoke|Join|Measure|Mount|Move|New|Out|Read|Register|Remove|Rename|Resolve|Restart|Resume|Save|Select|Send|Set|Show|Sort|Split|Start|Stop|Suspend|Tee|Test|Uninstall|Unblock|Update|Wait|Where|Write';
const PS = [
  /\$env:\w/i, // $env:APPDATA
  new RegExp(`(^|[;|({=]\\s*)(${VERBS})-[A-Za-z]+(\\s|$|[;|)])`, 'i'), // Get-ChildItem ..., ... | Select-Object
  /^\s*\$[A-Za-z_]\w*\s*(=|\.|$|\|)/, // $x = 1, $x.Name
  /^\s*&\s*["']/, // & "C:\program.exe"
  /^\s*\[[A-Za-z][\w.]*\]::/, // [Math]::Pi
];
const isPowerShell = (cmd) => PS.some((re) => re.test(cmd));

/** the arguments of cmd.exe (windowsVerbatimArguments) that run the command in a new console window, which stays open */
function windowArgs(cmd) {
  const hide = (s) => s.replace(/[\^&|<>()"]/g, '^$&');
  const inner = isPowerShell(cmd)
    ? `powershell.exe -NoLogo -NoExit -EncodedCommand ${Buffer.from(cmd, 'utf16le').toString('base64')}`
    : `cmd.exe /s /k ${hide(`"${cmd}"`)}`; // /s: cmd takes away exactly the outer quotes, whatever quotes the command has
  return ['/d', '/s', '/c', `"start "" ${inner}"`];
}

module.exports = { isPowerShell, windowArgs };
