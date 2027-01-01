'use strict';
// Gives the macOS program its own UUID. Every program made with the same Electron carries the UUID of Electron's own file, and the
// "Local Network" permission of macOS tells programs apart by it: with another such program on the Mac, Commander was taken for that one,
// so macOS never asked and Commander was missing in System Settings > Privacy & Security > Local Network.
// Called by check-package.js (afterPack). The UUID comes from the app id, so it stays the same in every version.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const MH_MAGIC_64 = 0xfeedfacf, LC_UUID = 0x1b;

/** a fixed UUID (16 bytes, version 5 layout) for a name */
function uuidFor(name) {
  const id = crypto.createHash('sha256').update(name).digest().subarray(0, 16);
  id[6] = (id[6] & 0x0f) | 0x50;
  id[8] = (id[8] & 0x3f) | 0x80;
  return id;
}

/** where the 16 bytes of the UUID are in a Mach-O file for one processor */
function uuidOffset(buf) {
  if (buf.length < 32 || buf.readUInt32LE(0) !== MH_MAGIC_64) throw new Error('not a 64-bit Mach-O file for one processor');
  let at = 32;
  for (let n = buf.readUInt32LE(16); n > 0 && at + 8 <= buf.length; n--) {
    const size = buf.readUInt32LE(at + 4);
    if (buf.readUInt32LE(at) === LC_UUID && at + 24 <= buf.length) return at + 8;
    if (size < 8) break;
    at += size;
  }
  throw new Error('no UUID in the Mach-O file');
}

function setUuid(file, id) {
  const buf = fs.readFileSync(file);
  id.copy(buf, uuidOffset(buf));
  fs.writeFileSync(file, buf);
}

/** the program and its helper processes get their own UUIDs; the change breaks the signature, so the program is signed again (ad hoc) */
function apply(app, appId) {
  const frameworks = path.join(app, 'Contents', 'Frameworks');
  const apps = [app, ...fs.readdirSync(frameworks).filter((n) => n.endsWith('.app')).map((n) => path.join(frameworks, n))];
  for (const a of apps) {
    const name = path.basename(a, '.app');
    setUuid(path.join(a, 'Contents', 'MacOS', name), uuidFor(`${appId}/${name}`));
  }
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'pipe' });
  return apps.length;
}

module.exports = { uuidFor, uuidOffset, setUuid, apply };
