'use strict';
// The starter of the portable exe (tools/portable-starter.js): a second start must not take the files away from the program that runs.
const test = require('node:test');
const assert = require('node:assert');
const { change } = require('../tools/portable-starter');

const SCRIPT = `Section
  StrCpy $INSTDIR "$PLUGINSDIR\\app"

  RMDir /r $INSTDIR
  SetOutPath $INSTDIR

  File /r "x"

  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
	ExecWait "$INSTDIR\\x $R0" $0

  SetOutPath $EXEDIR
	RMDir /r $INSTDIR
SectionEnd
`;
test('both places that delete ask first whether the program runs; only one starter at a time', () => {
  const s = change(SCRIPT), at = (t, from = 0) => { const i = s.indexOf(t, from); assert.ok(i >= 0, t); return i; };
  const run = at('ExecWait'), first = at('RMDir /r'), last = at('RMDir /r', run);
  assert.strictEqual(s.split('RMDir /r').length, 3);
  assert.ok(at('"$INSTDIR.lock" w') < at('IfErrors unpacked') && at('IfErrors unpacked') < first);
  assert.ok(at('unpacked:\n') > at('File /r') && at('unpacked:\n') < at('FileOpen $starterHold "$INSTDIR\\${APP_EXECUTABLE_FILENAME}" r') && at('FileClose $starterLock') < run, 'the program is held before the lock is given back');
  assert.ok(at('FileClose $starterHold', run) < at('"$INSTDIR.lock" w', run) && at('IfErrors leave') < last && at('leave:\n') > last);
});
test('a changed script stays as it is, an unknown one stops the build', () => {
  const s = change(SCRIPT);
  assert.strictEqual(change(s), s);
  assert.strictEqual(change(SCRIPT.replace(/\n/g, '\r\n')), s);
  assert.throws(() => change(SCRIPT.replace('SetOutPath $EXEDIR', 'SetOutPath $TEMP')), /portable\.nsi of electron-builder has changed/);
});
