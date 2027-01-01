'use strict';
// A call of ssh2's SFTP that is made after the connection has ended is thrown away without a word: its callback never comes, and a copy job waited for
// the next file for ever. Here every call gets an answer: when the line is lost, the ones that wait and all later ones end with an error.
const { EventEmitter } = require('events');
const { Readable, Writable } = require('stream');

const LOST = 'The connection was lost';
const lostError = () => Object.assign(new Error(LOST), { code: 'CONN_LOST' });

/** -> { sftp: the same calls, lose(): the connection has ended, lost: did it?, ended: a promise that is rejected then } */
function sftpLine(raw) {
  const waiting = new Set(); // (error) => ...: calls without an answer and streams that run
  const line = { lost: false };
  line.ended = new Promise((_ok, bad) => { line.lose = () => { if (line.lost) return; line.lost = true; bad(lostError()); for (const f of [...waiting]) f(lostError()); }; });
  line.ended.catch(() => {});
  const stream = (make, Kind) => (...a) => {
    if (line.lost) { const s = new Kind({ read() {}, write(_c, _e, cb) { cb(); } }); s.destroy(lostError()); return s; }
    const s = make.apply(raw, a), end = (e) => s.destroy(e);
    waiting.add(end);
    s.once('close', () => waiting.delete(end));
    return s;
  };
  const call = (fn) => (...a) => {
    const cb = a[a.length - 1];
    if (typeof cb !== 'function') return fn.apply(raw, a);
    if (line.lost) { process.nextTick(cb, lostError()); return false; }
    const answer = (...r) => { if (waiting.delete(answer)) cb(...r); }; // one answer only
    waiting.add(answer);
    a[a.length - 1] = answer;
    try { return fn.apply(raw, a); } catch (e) { waiting.delete(answer); throw e; }
  };
  line.sftp = new Proxy(raw, {
    get(_t, name) {
      const v = raw[name];
      if (typeof v !== 'function') return v;
      if (name === 'createReadStream') return stream(v, Readable);
      if (name === 'createWriteStream') return stream(v, Writable);
      return name in EventEmitter.prototype ? v.bind(raw) : call(v);
    },
  });
  return line;
}

module.exports = { sftpLine, LOST };
