'use strict';
// Plays "gio" for tests/phonelinux.test.js: mtp://Test_Phone/ is the folder COMMANDER_FAKE_PHONE, the output looks like that of gio 2.72.
// Files beside the storages: "unmounted" = must be mounted first, "unplugged" = the phone is gone. A file called slow.* is copied slowly.
const fs = require('fs');
const path = require('path');

const ROOT = process.env.COMMANDER_FAKE_PHONE, BASE = 'mtp://Test_Phone/';
const flag = (n) => path.join(ROOT, '..', n);
const here = (u) => (u.startsWith(BASE) ? path.join(ROOT, ...u.slice(BASE.length).split('/').filter(Boolean).map(decodeURIComponent)) : u);
const end = (text) => { process.stderr.write(`gio: ${text}\n`); process.exit(2); };
const [cmd, ...rest] = process.argv.slice(2);
const words = rest.filter((x, i) => !/^-/.test(x) && rest[i - 1] !== '-a');
const has = (o) => rest.includes(o);

(async () => {
  if (cmd === 'mount') {
    if (has('-l')) {
      process.stdout.write('Drive(0): Samsung SSD\n  Type: GProxyDrive (GProxyVolumeMonitorUDisks2)\n  Volume(0): System\n    Type: GProxyVolume (GProxyVolumeMonitorUDisks2)\n    activation_root=file:///\n'
        + "Volume(0): Test Phone\n  Type: GProxyVolume (GProxyVolumeMonitorMTP)\n  ids:\n   unix-device: '/dev/bus/usb/001/005'\n  activation_root=mtp://Test_Phone/\n  can_mount=1\n"
        + '  Mount(0): Test Phone -> mtp://Test_Phone/\n    Type: GProxyShadowMount (GProxyVolumeMonitorMTP)\n');
      return;
    }
    if (!fs.existsSync(flag('unmounted'))) end(`${words[0]}: Location is already mounted`);
    fs.rmSync(flag('unmounted'));
    return;
  }
  if (fs.existsSync(flag('unplugged'))) end(`${words[0]}: No such device`);
  if (fs.existsSync(flag('unmounted'))) end(`${words[0]}: The specified location is not mounted`);
  const a = words[0], p = here(a);
  if (!['copy', 'mkdir'].includes(cmd) && !fs.existsSync(p)) end(`${a}: No such file or directory`);
  if (cmd === 'list') {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const st = fs.statSync(path.join(p, e.name));
      process.stdout.write(`${a.replace(/\/?$/, '/')}${encodeURIComponent(e.name)}\t${e.isDirectory() ? 0 : st.size}\t(${e.isDirectory() ? 'directory' : 'regular'})\ttime::modified=${Math.floor(st.mtimeMs / 1000)}\n`);
    }
  } else if (cmd === 'info') {
    const st = fs.statSync(p);
    process.stdout.write(`display name: x\nname: x\ntype: ${st.isDirectory() ? 'directory' : 'regular'}\nsize:  ${st.size}\nuri: ${a}\nattributes:\n  standard::type: ${st.isDirectory() ? 2 : 1}\n  standard::size: ${st.size}\n`);
  } else if (cmd === 'mkdir') fs.mkdirSync(p);
  else if (cmd === 'move') fs.renameSync(p, here(words[1]));
  else if (cmd === 'rename') fs.renameSync(p, path.join(path.dirname(p), words[1]));
  else if (cmd === 'remove') { for (const w of words) { const f = here(w); if (fs.statSync(f).isDirectory()) fs.rmdirSync(f); else fs.unlinkSync(f); } } else if (cmd === 'copy') {
    const to = here(words[1]), data = fs.readFileSync(p);
    if (/slow\./.test(p)) {
      fs.writeFileSync(to, data.subarray(0, 1000));
      process.stdout.write(`\r\x1b[KTransferred 1.0\u00a0kB out of ${(data.length / 1000).toFixed(1)}\u00a0kB (1.0\u00a0kB/s)`);
      await new Promise((r) => setTimeout(r, 20000));
    }
    fs.writeFileSync(to, data);
    process.stdout.write(`\r\x1b[KTransferred ${data.length} bytes out of ${data.length} bytes (1 byte/s)\n`);
  }
})();
