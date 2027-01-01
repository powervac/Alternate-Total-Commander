'use strict';
// BIOS files (firmware) of the emulator plugins and the model of the machine that an emulator plays. The user chooses a file for every machine;
// it is copied into the folder of the emulator: <plugins>/<id>/user/bios/<name the emulator knows it by>. The folder "user" survives an update of
// the plugin (plugins.js) and goes away with it. plugin.json: bios { extension or "*": name, or [names] when it needs several files } for one machine per file type, or
// machines { option, bios option, list: [{ id, name, bios, rom }], words: { "<id>": ["aga", ...] }, first } for models of one computer.
const fs = require('fs');
const path = require('path');

const LABELS = { '5200.rom': ['Atari 5200', 'BIOS'], 'lynxboot.img': ['Atari Lynx', 'Boot ROM'], 'disksys.rom': ['Famicom Disk System', 'BIOS'], 'msx.rom': ['MSX (.cas, .dsk, .bas)', 'BIOS, 32 KB'], 'msxdisk.rom': ['MSX (.dsk)', 'Disk ROM, 16 KB'],
  'bbc-os.rom': ['BBC Micro', 'Operating system (OS 1.20), 16 KB'], 'bbc-basic.rom': ['BBC Micro', 'BASIC, 16 KB'], 'bbc-dfs.rom': ['BBC Micro (.ssd, .dsd)', 'Disc ROM (DFS), 8 or 16 KB'],
  'tos.img': ['Atari ST', 'TOS 1.0 to 2.06, 192 or 256 KB'],
  'apple2.rom': ['Apple II', 'ROM: Apple II Plus, 12 KB, or Apple IIe, 16 KB'] };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const MAX = 16e6;

/** the version of a Kickstart, "34.5", from its head; '' = not one */
const kickVersion = (b) => (b.length > 15 && b[0] === 0x11 && (b[1] === 0x11 || b[1] === 0x14) && b[2] === 0x4e && b[3] === 0xf9 ? b.readUInt16BE(12) + '.' + b.readUInt16BE(14) : '');
/** the version that a model needs, from the name of its file: kick34005.A500 -> "34.5" */
const wants = (x) => { const v = /^kick(\d\d)(\d{3})\./.exec(x.bios); return v ? +v[1] + '.' + +v[2] : ''; };
const headOf = (file) => { let h; try { h = fs.openSync(file, 'r'); const b = Buffer.alloc(16); return b.subarray(0, fs.readSync(h, b, 0, 16, 0)); } catch { return Buffer.alloc(0); } finally { if (h !== undefined) fs.closeSync(h); } };
/**
 * which model of the computer (plugin.json: machines) a Kickstart file belongs to -> { model, data } or { bad: 'unknown' | 'damaged' | 'locked' }.
 * The 3.1 of the Amiga 1200 and of the 4000 have the same number: only the 1200 has a card slot and the program for it (card.resource).
 */
function kickstart(m, bytes) {
  let b = Buffer.from(bytes);
  if (b.toString('latin1', 0, 11) === 'AMIROMTYPE1') return { bad: 'locked' };
  if (b.length === 524288 && b.subarray(0, 262144).equals(b.subarray(262144))) b = b.subarray(0, 262144); // read from a chip of twice the size
  const v = kickVersion(b), fit = ((m.machines || {}).list || []).filter((x) => v && wants(x) === v);
  if (!fit.length || (b.length !== 262144 && b.length !== 524288)) return { bad: 'unknown' };
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) { sum += b.readUInt32BE(i); if (sum > 0xffffffff) sum -= 0xffffffff; } // all longs with the carry added: FFFFFFFF
  if (sum !== 0xffffffff) return { bad: 'damaged' };
  const card = b.includes('card.resource');
  return { model: fit.length > 1 ? fit.find((x) => (x.id === 'A1200') === card) || fit[0] : fit[0], data: b };
}

/** folder(id) = where a plugin is installed; legacy = the folder of version 0.1.952, files with the right names in it still work */
function create({ folder, legacy = '' }) {
  const userDir = (id) => path.join(folder(id), 'user');
  const biosFile = (id, name) => path.join(userDir(id), 'bios', path.basename(name));
  const settingsFile = (id) => path.join(userDir(id), 'settings.json');
  const read = (id) => { try { const j = JSON.parse(fs.readFileSync(settingsFile(id), 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };
  const write = (id, s) => { fs.mkdirSync(userDir(id), { recursive: true }); fs.writeFileSync(settingsFile(id), JSON.stringify(s, null, 1)); };

  function find(id, name) {
    const own = biosFile(id, name);
    const old = legacy && (read(id).files || {})[name] !== null && path.join(legacy, path.basename(name)); // null = taken away by the user
    return isFile(own) ? own : old && isFile(old) ? old : null;
  }
  const names = (m) => (m.machines ? m.machines.list.map((x) => x.bios) : [...new Set(Object.values(m.bios || {}).flat())]);
  /** what the settings show: a line per machine, original = the name of the file the user has chosen */
  function slots(m) {
    const from = read(m.id).files || {};
    const line = (name, machine, rom, needed) => { const file = find(m.id, name); return { name, machine, rom, needed, file: file || '', original: file ? from[name] || path.basename(file) : '' }; };
    if (m.machines) return m.machines.list.map((x) => ({ ...line(x.bios, x.name, x.rom, false), id: x.id })).map((x, _i, all) => {
      const v = x.file && /^kick/.test(x.name) && kickVersion(headOf(x.file)), need = wants({ bios: x.name }); // wrong = the file is the Kickstart of another model
      return v && v !== need ? { ...x, wrong: (all.find((y) => wants({ bios: y.name }) === v) || { rom: 'Kickstart ' + v }).rom } : x;
    });
    return names(m).map((name) => {
      const [machine, rom] = LABELS[name] || [m.name, name];
      return line(name, machine, rom, Object.keys(m.bios).some((x) => [].concat(m.bios[x]).includes(name) && (m.biosNeeded || []).includes(x)));
    });
  }
  /** file = '' takes the BIOS away */
  function set(m, name, file) {
    if (!names(m).includes(name)) throw new Error('Unknown BIOS: ' + name);
    const s = read(m.id);
    s.files = { ...s.files };
    if (file) {
      if (!isFile(file)) throw new Error('The file was not found: ' + file);
      const size = fs.statSync(file).size;
      if (!size || size > MAX) throw new Error('This is not a BIOS file: ' + file);
      fs.mkdirSync(path.dirname(biosFile(m.id, name)), { recursive: true });
      if (path.resolve(file) !== path.resolve(biosFile(m.id, name))) fs.copyFileSync(file, biosFile(m.id, name));
      s.files[name] = path.basename(file);
    } else {
      fs.rmSync(biosFile(m.id, name), { force: true });
      s.files[name] = null; // a file in the old folder is the user's own: it stays there, unused
    }
    write(m.id, s);
  }
  /** a file that was dropped: it finds its model itself -> { ok, name, machine, rom } or { bad } */
  function add(m, bytes, original) {
    const k = kickstart(m, bytes);
    if (k.bad) return k;
    const file = biosFile(m.id, k.model.bios), s = read(m.id);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, k.data);
    write(m.id, { ...s, files: { ...s.files, [k.model.bios]: path.basename(String(original || '')).slice(0, 200) || k.model.bios } });
    return { ok: true, name: k.model.bios, machine: k.model.name, rom: k.model.rom };
  }
  /** the model the user has set, 'auto' = by the name of the game */
  const machine = (m) => { const x = read(m.id).machine; return m.machines && m.machines.list.some((y) => y.id === x) ? x : 'auto'; };
  function setMachine(m, id) {
    if (!m.machines || (id !== 'auto' && !m.machines.list.some((x) => x.id === id))) throw new Error('Unknown model: ' + id);
    write(m.id, { ...read(m.id), machine: id });
  }
  /** for a game: the BIOS file (null = none), the name the emulator wants, the options of the core; rom = a free ROM of the plugin instead: 'aros', or the model that has one (noBios.roms) */
  function pick(m, game, rom = '') {
    const ext = path.extname(game).slice(1).toLowerCase();
    if (!m.machines) {
      const list = [].concat((m.bios && (m.bios[ext] || m.bios['*'])) || []).map((name) => ({ name, file: find(m.id, name) }));
      const missing = list.find((x) => !x.file); // the first one that is missing is asked for
      if (missing || !list.length) return { name: missing ? missing.name : '', file: null, options: {} };
      return { ...list[0], ...(list.length > 1 ? { more: list.slice(1) } : {}), options: {} };
    }
    let id = machine(m);
    if (id === 'auto') {
      const words = path.basename(game).toLowerCase().split(/[^a-z0-9+]+/);
      id = Object.keys(m.machines.words || {}).find((x) => m.machines.words[x].some((w) => words.includes(w))) || m.machines.first;
    }
    const free = m.noBios && ((m.noBios.roms || {})[rom] || rom === 'aros') ? rom : '';
    if (free && free !== 'aros') id = free;
    const x = m.machines.list.find((y) => y.id === id) || m.machines.list[0];
    if (free) return { name: x.bios, file: null, options: { [m.machines.option]: x.id }, rom: free };
    const file = find(m.id, x.bios);
    return { name: x.bios, file, options: { [m.machines.option]: x.id, ...(file && m.machines.biosOption ? { [m.machines.biosOption]: x.bios } : {}) } };
  }
  return { find, slots, set, add, machine, setMachine, pick };
}

module.exports = { create, kickstart };
