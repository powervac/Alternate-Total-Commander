'use strict';
// The window with the keys of an emulator, shown before a game starts (plugins.js, pluginRun). One list per plugin: [keys of the PC, what they do].
// The consoles and MAME run on EmulatorJS: x = B, z = A, s = Y, a = X, q / e = L / R, v = Select, enter = Start of its game pad.
const PAD_NOTE = 'A game pad works too. Other keys: the button with the game pad at the bottom of the window of the emulator.';
const PLUGIN_KEYS = {
  mame: () => [['V', 'Insert a coin'], ['Enter', 'Start'], ['Arrows', 'Joystick'], ['X', 'Button 1'], ['Z', 'Button 2'], ['S  A', 'Buttons 3 and 4'], ['Q  E', 'Buttons 5 and 6'], PAD_NOTE],
  nes: () => [['Arrows', 'Direction'], ['Z', 'Button A'], ['X', 'Button B'], ['Enter', 'Start'], ['V', 'Select'], PAD_NOTE],
  snes: () => [['Arrows', 'Direction'], ['Z  X', 'Buttons A and B'], ['A  S', 'Buttons X and Y'], ['Q  E', 'Buttons L and R'], ['Enter', 'Start'], ['V', 'Select'], PAD_NOTE],
  gameboy: (ext) => [['Arrows', 'Direction'], ['Z', 'Button A'], ['X', 'Button B'], ...(ext === 'gba' ? [['Q  E', 'Buttons L and R']] : []), ['Enter', 'Start'], ['V', 'Select'], PAD_NOTE],
  sega: (ext) => (/^(sms|gg|sg)$/.test(ext)
    ? [['Arrows', 'Direction'], ['X  Z', 'Buttons 1 and 2'], ['Enter', ext === 'gg' ? 'Start' : 'Pause'], PAD_NOTE]
    : [['Arrows', 'Direction'], ['S  X  Z', 'Buttons A, B and C'], ['Q  A  E', 'Buttons X, Y and Z'], ['Enter', 'Start'], PAD_NOTE]),
  atari: (ext) => (/^(a52|a78|lnx)$/.test(ext)
    ? [['Arrows', 'Joystick'], ['X  Z', 'Fire buttons'], ['Enter', 'Start'], ['V', 'Select'], PAD_NOTE]
    : [['Arrows', 'Joystick'], ['X', 'Fire'], ['Enter', 'Reset: starts the game'], ['V', 'Select: another variant of the game'], PAD_NOTE]),
  atari8: () => [['F4', 'Start'], ['F3', 'Select'], ['F2', 'Option'], ['Arrows', 'Joystick'], ['Ctrl or Alt', 'Fire'], ['F5', 'Reset'], ['F10', 'PAL / NTSC'], 'All other keys are the keyboard of the Atari. A game pad works too.'],
  c64: () => [['Arrows', 'Joystick'], ['Ctrl', 'Fire'], 'All other keys are the keyboard of the Commodore 64. Many games start with fire, some with F1 or Space.'],
  amiga: () => [['Arrows', 'Joystick'], ['Ctrl', 'Fire'], ['Alt', 'Second button'], ['Mouse', 'Mouse of the Amiga'], 'All other keys are the keyboard of the Amiga.'],
  msx: (ext) => [['Arrows', 'Direction'], ['Space', 'Fire'], ['Enter', 'Return'], ...(ext === 'cas' ? [['Ctrl+End', 'Another cassette'], ['Ctrl+Home', 'The cassette to its start']] : []), 'All other keys are the keyboard of the MSX.'],
  apple2: () => [['Arrows', 'The arrow keys of the computer'], ['Keypad 2 4 6 8', 'Joystick'], ['Left Alt, Right Alt', 'Buttons of the joystick'], ['Gamepad', 'Joystick and its buttons'], ['Ctrl+F12', 'Reset'], 'All other keys are the keyboard of the Apple II. Many games use I J K M or A Z and the arrows.'],
  bbc: (ext) => [['Z  X', 'Left and right in most games'], ["'  /", 'Up and down (the keys * and ? of the BBC)'], ['Enter', 'Return: fire in many games'], ['Space', 'Start or fire'], ...(ext === 'uef' ? [] : [['Shift+F12', 'Start the disc again']]), ['F12', 'Break'], 'All other keys are the keyboard of the BBC Micro. The games show their own keys.'],
  next: () => [['Arrows', 'Kempston joystick'], ['Right Alt', 'Fire'], ['Shift', 'Caps Shift'], ['Ctrl', 'Symbol Shift'], ['Esc', 'Break'], 'All other keys are the keyboard of the Spectrum. When a game asks for the controls, choose Kempston.'],
  dos: () => ['The keyboard and the mouse work as in DOS. The keys depend on the game: arrows, Ctrl, Alt, Space, Enter and Esc in most of them.'],
  dosbox: () => [['Alt+Enter', 'Full screen and back'], ['Ctrl+F10', 'Release the mouse'], ['Ctrl+F9', 'Quit'], 'The keyboard and the mouse work as in DOS. The keys depend on the game: arrows, Ctrl, Alt, Space, Enter and Esc in most of them. The state cannot be saved here, DOSBox Pure can do it.'],
};
// F7 and F8 are the same everywhere (plugins/state.js); a computer that has these keys itself gets them with Alt
for (const [id, list] of Object.entries(PLUGIN_KEYS)) {
  if (id === 'dosbox') continue;               // the program has no saved states
  const state = [['F7', 'Save the state'], ['F8', 'Load the state'], ...(/^(c64|amiga|bbc|dos)$/.test(id) ? [['Alt+F7  Alt+F8', 'The keys F7 and F8 of the computer']] : [])];
  PLUGIN_KEYS[id] = (ext) => { const rows = list(ext); return [...rows.filter(Array.isArray), ...state, ...rows.filter((r) => !Array.isArray(r))]; };
}

/** -> true = start. always = also when the user does not want to see it (Files > Run in Emulator) */
function pluginKeys(p, file, always) {
  const list = PLUGIN_KEYS[p.id];
  const off = store.get('pluginKeysOff', []);
  if (!list || (off.includes(p.id) && !always)) return Promise.resolve(true);
  const rows = list(splitExt(file || '')[1].toLowerCase());
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dlg plg-keys';
    box.innerHTML = `<div class="dlg-title">Keys</div><div class="dlg-body"><div class="dlg-text"><b translate="no">${esc(p.name)}</b></div><table>` +
      rows.filter(Array.isArray).map(([k, t]) => `<tr><td translate="no"><kbd>${k.split('  ').map(esc).join('</kbd> <kbd>')}</kbd></td><td>${esc(t)}</td></tr>`).join('') + '</table>' +
      rows.filter((r) => !Array.isArray(r)).map((t) => `<div class="dlg-text">${esc(t)}</div>`).join('') +
      '<label class="plg-hide"><input type="checkbox"> Do not show again for this emulator</label></div><div class="dlg-btns"><button class="primary">Start</button><button class="plg-no">Cancel</button></div>';
    const hide = box.querySelector('input');
    hide.checked = off.includes(p.id);
    const close = openModal(box);
    const done = (go) => {
      if (go) store.set('pluginKeysOff', [...off.filter((x) => x !== p.id), ...(hide.checked ? [p.id] : [])]);
      close();
      resolve(go);
    };
    box.querySelector('.primary').onclick = () => done(true);
    box.querySelector('.plg-no').onclick = () => done(false);
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Enter' && !e.target.classList.contains('plg-no')) { e.preventDefault(); done(true); }
    });
    box.querySelector('.primary').focus();
  });
}
