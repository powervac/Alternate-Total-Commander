'use strict';
// What a program wrote in an emulator (SAVE of the MSX BASIC, a changed disk or cassette) is saved when its window closes. The page tells the files:
// window.emuChanges() -> [{ name, data: Uint8Array, replaces }], replaces = the opened file in its new state. The page is not trusted: only the file that
// was opened can be replaced, every other place is chosen by the user, and nothing is written without a question.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const MAX_FILES = 200;
const MAX_BYTES = 64e6;

/** a name from the page as a file name that every system takes */
function cleanName(name) {
  // eslint-disable-next-line no-control-regex
  let n = String(name).replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '').slice(0, 120);
  if (!n || /^\.+$/.test(n)) n = 'file';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? '_' + n : n;
}

/** the answer of the page -> [{ name, data: Buffer, replaces }]; names that differ only in case get a number */
function checked(list) {
  if (!Array.isArray(list) || list.length > MAX_FILES) throw new Error('The emulator gave an answer that is not understood');
  const names = new Set();
  let bytes = 0, replaced = false;
  return list.map((f) => {
    if (!f || !ArrayBuffer.isView(f.data)) throw new Error('The emulator gave an answer that is not understood');
    const data = Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength);
    if ((bytes += data.length) > MAX_BYTES) throw new Error('The files of the emulator are too big');
    const replaces = f.replaces === true && !replaced;
    if (replaces) replaced = true;
    const clean = cleanName(f.name), ext = path.extname(clean);
    let name = clean;
    for (let i = 2; names.has(name.toLowerCase()); i++) name = path.basename(clean, ext) + ' (' + i + ')' + ext;
    names.add(name.toLowerCase());
    return { name, data, replaces };
  });
}

/** all or nothing: a full disk must not leave half of the old file */
async function writeSafe(file, data) {
  let to = file, mode;
  try { to = await fsp.realpath(file); mode = (await fsp.stat(to)).mode; await fsp.access(to, fs.constants.W_OK); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const tmp = to + '.' + process.pid + '.tmp';
  try {
    await fsp.writeFile(tmp, data, { flag: 'wx', mode });
    await fsp.rename(tmp, to);
  } catch (e) { await fsp.rm(tmp, { force: true }); throw e; }
}

const stamp = async (file) => { try { const s = await fsp.stat(file); return s.mtimeMs + ':' + s.size; } catch { return ''; } };

/**
 * asks and saves -> true = the window may close, false = Cancel. list = checked(...); from = { file: the opened file on the disk of the user, '' when it was
 * a copy (from an archive or a server) or nothing; stamp: stamp(file) when it was opened; dir: where the dialogs start }; must = there is no Cancel
 */
async function askAndSave({ list, from, dialog, window, title, must }) {
  let left = list;
  while (left.length) {
    const same = !!from.file && !!from.stamp && (await stamp(from.file)) === from.stamp;
    const over = same ? left.find((f) => f.replaces) : null, others = left.filter((f) => f !== over);
    const lines = left.slice(0, 12).map((f) => (f === over ? `${path.basename(from.file)} (the opened file, it will be replaced)` : f.name));
    if (left.length > 12) lines.push(`... ${left.length - 12} more`);
    if (others.length) lines.push('', others.length > 1 ? 'You choose the folder in the next window.' : `You choose the place${over ? ' of ' + others[0].name : ''} in the next window.`);
    if (from.file && !same && left.some((f) => f.replaces)) lines.push('The opened file was changed or moved meanwhile, so it will not be replaced.');
    const buttons = must ? ['Save', "Don't Save"] : ['Save', "Don't Save", 'Cancel'];
    const { response } = await dialog.showMessageBox(window, { type: 'question', title, message: left.length > 1 ? 'Save the files written in the emulator?' : 'Save the file written in the emulator?', detail: lines.join('\n'), buttons, defaultId: 0, cancelId: must ? 0 : 2, noLink: true });
    if (response === 1) return true;
    if (response !== 0) return false;
    try {
      const done = await place(others, from, dialog, window, title);
      left = left.filter((f) => !done.includes(f));
      if (over && !others.some((f) => left.includes(f))) { await writeSafe(from.file, over.data); left = []; }
    } catch (e) {
      await dialog.showMessageBox(window, { type: 'error', title, message: 'The file was not saved', detail: e.message, buttons: ['OK'], noLink: true });
    } // what is not saved is asked again
  }
  return true;
}

/** writes files to a place that the user chooses -> those that were written */
async function place(files, from, dialog, window, title) {
  if (!files.length) return [];
  if (files.length === 1) {
    const r = await dialog.showSaveDialog(window, { title, defaultPath: path.join(from.dir, files[0].name) }); // it asks itself before it replaces a file
    if (r.canceled || !r.filePath) return [];
    await writeSafe(r.filePath, files[0].data);
    return files;
  }
  const r = await dialog.showOpenDialog(window, { title, defaultPath: from.dir, buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths.length) return [];
  const dir = r.filePaths[0], there = files.filter((f) => fs.existsSync(path.join(dir, f.name)));
  if (there.length) {
    const a = await dialog.showMessageBox(window, { type: 'warning', title, message: 'Replace the files that are already in this folder?', detail: there.slice(0, 12).map((f) => f.name).join('\n') + (there.length > 12 ? `\n... ${there.length - 12} more` : ''), buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
    if (a.response !== 0) return [];
  }
  for (const f of files) await writeSafe(path.join(dir, f.name), f.data);
  return files;
}

module.exports = { cleanName, checked, writeSafe, stamp, askAndSave };
