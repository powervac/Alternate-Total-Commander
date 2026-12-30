'use strict';
// The version numbers on the front page of the site (index.html). A release calls stamp() with what it has just published.
//
// The files keep one address for ever (old versions of the program, install scripts and links on other sites use it), but the browser
// saves them under a name with the version: <a data-dl="win" href=".../Portable.exe?v=0.1.960" download="Alternate-Commander-0.1.960-...">.
// In the page:  data-ver="win|mac|linux|all"  text = the version;  data-file="win|linux"  text = the name of the saved file;
// data-size="win|linux"  text = the size in MB;  data-dl="win|linux"  the download button.
// The script of the page does the same from latest.json, so that the numbers are right even when a page was not written again.

const FILES = {
  win: (v) => `Alternate-Commander-${v}-Windows-portable.exe`,
  linux: (v) => `Alternate-Commander-${v}-Linux-x86_64.AppImage`,
};

/** built: { win|mac|linux: { version, size? } }, only what this release has built; -> the new html */
function stamp(html, built, version) {
  const text = (kind, key, value) => {
    html = html.replace(new RegExp(`(data-${kind}="${key}"[^>]*>)[^<]*`, 'g'), (_m, before) => before + value);
  };
  for (const [key, b] of Object.entries(built)) {
    if (!/^\d+\.\d+\.\d+$/.test(b.version)) throw new Error('Not a version: ' + b.version);
    text('ver', key, b.version);
    if (b.size) text('size', key, Math.round(b.size / 1048576) + ' MB');
    if (!FILES[key]) continue;
    text('file', key, FILES[key](b.version));
    html = html.replace(new RegExp(`(<a [^>]*data-dl="${key}" href="[^"?]*)[^"]*" download="[^"]*"`, 'g'), (_m, before) => `${before}?v=${b.version}" download="${FILES[key](b.version)}"`);
  }
  text('ver', 'all', version);
  return html.replace(/("softwareVersion": ")[^"]*/, (_m, before) => before + version);
}

module.exports = { stamp, FILES };
