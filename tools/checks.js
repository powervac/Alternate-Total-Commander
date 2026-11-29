'use strict';
// checks.json of the download site: the data of the block "Verify your download" (the checksum of every file that can be downloaded).
// A release writes it again. A file that was not built this time keeps its entry. A result of a virus scan ("vt") belongs to one exact
// file: it is kept only while the checksum stays the same.

const FILES = [
  ['Alternate-Total-Commander-Portable.exe', 'Windows, portable .exe', 'winPortable'],
  ['Alternate-Total-Commander-macOS-AppleSilicon.dmg', 'macOS, Apple Silicon (.dmg)', 'mac'],
  ['Alternate-Total-Commander-macOS-Intel.dmg', 'macOS, Intel (.dmg)', 'mac'],
  ['Alternate-Total-Commander-Linux.AppImage', 'Linux, AppImage', 'linux'],
];

/** old: the checks.json on the site (or null); built: { fileName: { sha, size } } of this release; -> the new content */
function makeChecks(old, built, version) {
  const before = new Map(((old && old.files) || []).map((f) => [f.name, f]));
  const files = [];
  for (const [name, label] of FILES) {
    const was = before.get(name);
    const now = built[name];
    if (!now) {
      if (was) files.push({ ...was, version: was.version || (old && old.version) });
      continue;
    }
    const entry = { label, name, sha256: now.sha, size: now.size, version };
    if (was && was.sha256 === now.sha && was.vt) entry.vt = was.vt;
    files.push(entry);
  }
  return { version, files };
}

module.exports = { makeChecks, FILES };
