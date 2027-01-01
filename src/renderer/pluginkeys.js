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
  atarist: () => [['Arrows', 'Joystick and cursor keys'], ['Ctrl', 'Fire'], ['Mouse', 'Mouse of the Atari: a click gives it to the computer, Esc brings it back'], ['Insert  Home', 'Insert and Clr/Home'], ['PageUp  End', 'Help and Undo'], ['F12', 'Reset'], ['Shift+F12', 'Colour / monochrome monitor'], 'All other keys are the keyboard of the Atari ST. A game pad works too, a second one is the other player. A program on the desktop starts with a double click.'],
  cpc: () => [['Arrows', 'Joystick and cursor keys'], ['Ctrl', 'Fire'], ['Alt', 'Second button'], ['F1 - F6  F10', 'Keys f1 to f6 and f0 (the number block has all of them)'], ['Delete', 'Clr'], ['F12', 'Reset'], 'All other keys are the keyboard of the Amstrad. A game pad works too.'],
  c64: () => [['Arrows', 'Joystick and cursor keys'], ['Ctrl', 'Fire'], ['Alt', 'C= (the Commodore key)'], ['Esc', 'Run/Stop'], ['Tab', 'Ctrl of the C64'], ['PageUp', 'Restore'], ['Home', 'Clr/Home'], ['F12', 'All keys of the C64 on the screen'], 'All other keys are the keyboard of the Commodore 64. Many games start with fire, some with F1 or Space.'],
  amiga: () => [['Arrows', 'Joystick'], ['Ctrl', 'Fire'], ['Alt', 'Second button'], ['Mouse', 'Mouse of the Amiga'], 'All other keys are the keyboard of the Amiga.'],
  msx: (ext) => [['Arrows', 'Direction'], ['Space', 'Fire'], ['Enter', 'Return'], ...(ext === 'cas' ? [['Ctrl+End', 'Another cassette'], ['Ctrl+Home', 'The cassette to its start']] : []), 'All other keys are the keyboard of the MSX.'],
  apple2: () => [['Arrows', 'The arrow keys of the computer'], ['Keypad 2 4 6 8', 'Joystick'], ['Left Alt, Right Alt', 'Buttons of the joystick'], ['Gamepad', 'Joystick and its buttons'], ['Ctrl+F12', 'Reset'], 'All other keys are the keyboard of the Apple II. Many games use I J K M or A Z and the arrows.'],
  bbc: (ext) => [['Z  X', 'Left and right in most games'], ["'  /", 'Up and down (the keys * and ? of the BBC)'], ['Enter', 'Return: fire in many games'], ['Space', 'Start or fire'], ...(ext === 'uef' ? [] : [['Shift+F12', 'Start the disc again']]), ['F12', 'Break'], 'All other keys are the keyboard of the BBC Micro. The games show their own keys.'],
  next: () => [['Arrows', 'Kempston joystick'], ['Right Alt', 'Fire'], ['Shift', 'Caps Shift'], ['Ctrl', 'Symbol Shift'], ['Esc', 'Break'], ['F10', 'Monitor: look into the program'], 'All other keys are the keyboard of the Spectrum. When a game asks for the controls, choose Kempston.'],
  dos: () => ['The keyboard and the mouse work as in DOS. The keys depend on the game: arrows, Ctrl, Alt, Space, Enter and Esc in most of them.'],
  dosbox: () => [['Alt+Enter', 'Full screen and back'], ['Ctrl+F10', 'Release the mouse'], ['Ctrl+F9', 'Quit'], 'The keyboard and the mouse work as in DOS. The keys depend on the game: arrows, Ctrl, Alt, Space, Enter and Esc in most of them. The state cannot be saved here, DOSBox Pure can do it.'],
};
// What can be changed while the computer runs (plugins/state.js): F9 and a file that is dropped onto the window. By the extension of the opened file: a program
// or a cartridge has no drive. '' = the computer was started without a file
const PLUGIN_MEDIA = {
  c64: { disk: /^(d64|d71|d81|g64|zip)$/ },
  amiga: { disk: /^(adf|adz|dms|ipf|zip)$/ },
  atari8: { disk: /^(atr|atx|xfd)$/ },
  atarist: { disk: /./ },
  cpc: { disk: /^(dsk|zip|)$/, tape: /^cdt$/ },
  msx: { disk: /^(dsk|bas|)$/, tape: /^cas$/ },
  apple2: { disk: /./ },
  bbc: { disk: /^(ssd|dsd|)$/, tape: /^uef$/ },
  next: { disk: /^(trd|scl|fdi|hob|kdi|sna|z80)$/, tape: /^(tap|tzx|wav)$/ },
};
const MEDIA_NOTE = {
  disk: 'The program asks for another disk? Drag the file of that disk from the panel onto the window of the emulator (drag and drop): the program goes on, nothing starts again.',
  tape: 'The program asks for another cassette? Drag its file from the panel onto the window of the emulator (drag and drop): the program goes on, nothing starts again.',
};
function pluginMedia(id, ext) { const m = PLUGIN_MEDIA[id] || {}; return m.disk && m.disk.test(ext) ? 'disk' : m.tape && m.tape.test(ext) ? 'tape' : ''; }
// F7 and F8 are the same everywhere (plugins/state.js); a computer that has these keys itself gets them with Alt
for (const [id, list] of Object.entries(PLUGIN_KEYS)) {
  if (id === 'dosbox') continue;               // the program has no saved states
  PLUGIN_KEYS[id] = (ext) => {
    const rows = list(ext), media = pluginMedia(id, ext), nine = media && /^(amiga|atarist|bbc)$/.test(id);
    const state = [['F7', 'Save the state'], ['F8', 'Load the state'],
      ...(media ? [['F9', media === 'disk' ? 'Next disk of the game' : 'Next cassette of the game']] : []),
      ...(/^(c64|amiga|atarist|bbc|dos)$/.test(id) ? [['Alt+F7  Alt+F8' + (nine ? '  Alt+F9' : ''), nine ? 'The keys F7, F8 and F9 of the computer' : 'The keys F7 and F8 of the computer']] : [])];
    return [...rows.filter(Array.isArray), ...state, ...rows.filter((r) => !Array.isArray(r)), ...(media ? [{ tip: MEDIA_NOTE[media] }] : [])];
  };
}

/** the choice of the system ROM for an emulator that has free ones (the Amiga); the first one = by itself. id '' = by itself, 'aros', a model with a free ROM of its own, 'file' = ask for a file */
function romChoices(p, file) {
  const free = p.noBios && p.noBios.names, m = p.machines;
  if (!free || !m) return [];
  const words = String(file || '').toLowerCase().split(/[\\/]/).pop().split(/[^a-z0-9+]+/);
  const id = p.machine && p.machine !== 'auto' ? p.machine : Object.keys(m.words || {}).find((x) => m.words[x].some((w) => words.includes(w))) || m.first;
  const own = (p.biosFiles || []).find((b) => b.id === id && b.file), name = (x) => (m.list.find((y) => y.id === x) || {}).name || x;
  return [
    { id: '', model: id, text: `Automatic: ${own ? own.original + ' (your own file)' : free[id] ? free[id] + ', and AROS when the game does not run with it' : 'AROS'}` },
    ...Object.keys(free).map((x) => ({ id: x, model: x, text: `${free[x]} (free, ${name(x)})` })),
    { id: 'aros', model: id, text: 'AROS (free)' },
    { id: 'file', model: id, text: 'A Kickstart file of your own...' },
  ];
}
/** the choice for a game is kept under the name of its file */
const romKey = (p, file) => p.id + '/' + String(file || '').split(/[\\/]/).pop().toLowerCase();
const romOf = (p, file) => (romChoices(p, file).length ? store.get('pluginRoms', {})[romKey(p, file)] || '' : '');
function romKeep(p, file, id) {
  const all = store.get('pluginRoms', {}), key = romKey(p, file);
  if ((all[key] || '') === id) return;
  delete all[key];
  if (id) all[key] = id;
  store.set('pluginRoms', Object.fromEntries(Object.entries(all).slice(-500)));
}

/** the answers to a Kickstart file that was dropped (also shown by the emulator, plugins/ejs/index.html) */
const ROM_WORDS = {
  again: 'Saved: {0} ({1}). The game starts again with it.',
  kept: 'Saved: {0} ({1}). This game runs on another model: the file is used for the games of its own model.',
  unknown: 'This is not a Kickstart that the emulator can use. It needs 1.3 (Amiga 500), 2.04 (Amiga 500+) or 3.1 (Amiga 600, 1200, 4000).',
  damaged: 'This Kickstart file is damaged or was changed.',
  locked: 'This Kickstart file is encrypted: it cannot be used without its key.',
};
const romWords = () => Object.fromEntries(Object.entries(ROM_WORDS).map(([k, v]) => [k, tr(v)]));

/** what the user should know about the system ROM of this game: [] when the right original is there */
function romNotes(p, file) {
  const roms = romChoices(p, file);
  if (!roms.length) return [];
  const b = (p.biosFiles || []).find((x) => x.id === roms[0].model) || {};
  const drop = p.romDrop ? [`Drag the file onto this window or onto the window of the emulator: it is recognized, saved and used from then on. This game needs: ${b.rom} (${b.machine}).`] : [];
  if (b.file && !b.wrong) return [];
  if (b.wrong) return [`Attention: the file chosen for the ${b.machine} is ${b.wrong}, which belongs to another model. Many games will not run with it.`, ...drop];
  return [`Attention: free system ROMs are used: ${[...Object.values(p.noBios.names), 'AROS'].join(', ')}. As of January 2027 about 60% of the games we tested work with them.`,
    'Almost all games work with the original Kickstart. It is not part of the program, because its licence does not allow that, but you can get the file yourself.', ...drop];
}

/** -> true = start. always = also when the user does not want to see it (Files > Run in Emulator) */
function pluginKeys(p, file, always) {
  const list = PLUGIN_KEYS[p.id]; // pluginKeysOff2: the window tells more than before, so it is shown again to those who had switched it off
  const off = store.get('pluginKeysOff2', []);
  if (!list || (off.includes(p.id) && !always)) return Promise.resolve(true);
  const rows = list(splitExt(file || '')[1].toLowerCase());
  let roms = romChoices(p, file);
  const chosen = romOf(p, file);
  const romPart = () => romNotes(p, file).map((t) => `<div class="plg-tip plg-warn">${esc(t)}</div>`).join('') +
    (roms.length ? `<div class="plg-tip plg-rom"><div>System ROM (if the game does not run, try another one):</div>${roms.map((x) => `<label><input type="radio" name="plgrom" value="${esc(x.id)}"> <span>${esc(x.text)}</span></label>`).join('')}</div>` : '');
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'dlg plg-keys';
    box.innerHTML = `<div class="dlg-title">Keys</div><div class="dlg-body"><div class="dlg-text"><b translate="no">${esc(p.name)}</b></div><table>` +
      rows.filter(Array.isArray).map(([k, t]) => `<tr><td translate="no"><kbd>${k.split('  ').map(esc).join('</kbd> <kbd>')}</kbd></td><td>${esc(t)}</td></tr>`).join('') + '</table>' +
      rows.filter((r) => !Array.isArray(r)).map((t) => (t.tip ? `<div class="plg-tip">${esc(t.tip)}</div>` : `<div class="dlg-text">${esc(t)}</div>`)).join('') +
      `<div class="plg-roms">${romPart()}</div>` +
      '<label class="plg-hide"><input type="checkbox"> Do not show again for this emulator</label></div><div class="dlg-btns"><button class="primary">Start</button><button class="plg-no">Cancel</button></div>';
    const hide = box.querySelector('.plg-hide input');
    hide.checked = off.includes(p.id);
    const close = openModal(box);
    const mark = (id) => { for (const x of box.querySelectorAll('[name=plgrom]')) x.checked = x.value === id; };
    mark(chosen); // after the box has moved into its window: the move takes the mark away
    if (p.romDrop) for (const type of ['dragenter', 'dragover', 'drop']) {
      box.addEventListener(type, async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (type !== 'drop') { e.dataTransfer.dropEffect = 'copy'; return; }
        const f = e.dataTransfer.files[0];
        if (!f) return;
        const r = f.size > 1e6 ? { bad: 'unknown' } : await api.pluginsBiosDrop({ id: p.id, name: f.name, data: await f.arrayBuffer() });
        if (!r.ok) { await msg(p.name, r.error || ROM_WORDS[r.bad] || ROM_WORDS.unknown); return; }
        await pluginsLoad(false);
        p = pluginState.find((x) => x.id === p.id) || p;
        roms = romChoices(p, file);
        box.querySelector('.plg-roms').innerHTML = romPart();
        mark('');
        await msg(p.name, `Saved: ${r.rom} (${r.machine}).`);
      });
    }
    const done = async (go) => {
      const rom = go && roms.length ? box.querySelector('[name=plgrom]:checked').value : '';
      if (rom === 'file') { // the file belongs to the model and goes first from now on
        const b = (p.biosFiles || []).find((x) => x.id === roms[0].model);
        if (!b || !(await biosChoose(p.id, b))) return; // back to the window
      }
      if (go && roms.length) romKeep(p, file, rom === 'file' ? '' : rom);
      if (go) store.set('pluginKeysOff2', [...off.filter((x) => x !== p.id), ...(hide.checked ? [p.id] : [])]);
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
