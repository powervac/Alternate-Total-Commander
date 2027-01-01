'use strict';
// Local Network Drive, pairing: both computers show the same six digits and both users confirm. The digits come from the keys of both computers and
// from a random number of each side. The asking side first sends only a hash of its number, so a computer in between that answers both with keys of
// its own cannot look for numbers that give the same digits: it has one chance in a million, and the users see different digits otherwise.
const crypto = require('crypto');

const sha = (...x) => { const h = crypto.createHash('sha256'); for (const b of x) { const v = Buffer.from(b); const n = Buffer.alloc(4); n.writeUInt32BE(v.length); h.update(n).update(v); } return h.digest(); };
const fpOf = (publicKey) => crypto.createHash('sha256').update(publicKey).digest('hex');
const commitment = (nonce) => sha('commander-lnd-commit', nonce).toString('hex');
/** six digits, the same on both computers when nobody is in between */
function codeOf({ hostFp, peerFp, drive, peerNonce, hostNonce }) {
  const n = sha('commander-lnd-code', hostFp, peerFp, drive, peerNonce, hostNonce).readUIntBE(0, 6) % 1000000;
  return String(n).padStart(6, '0').replace(/(...)/, '$1 ');
}
/** a name from the network, for showing it */
const cleanName = (s) => String(s || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 60) || '?';

const USER_MS = 120000;
const MAX_LINE = 4096;
const say = (stream, o) => { try { stream.write(JSON.stringify(o) + '\n'); } catch { /* gone */ } };

/** reads one JSON object per line: next(ms) -> object; an error of the other side, its end and silence are errors here */
function reader(stream) {
  let buf = '', over = null;
  const list = [], waiting = [];
  const push = (v) => { const w = waiting.shift(); if (w) w(v); else list.push(v); };
  const end = (text) => { if (!over) { over = new Error(text); push(over); } };
  stream.on('data', (d) => {
    buf += d;
    if (buf.length > MAX_LINE) return end('The other computer sent something strange.');
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) { let j; try { j = JSON.parse(l); } catch { return end('The other computer sent something strange.'); } push(j && j.error ? new Error(cleanName(j.error).slice(0, 200)) : j || {}); }
  });
  stream.on('close', () => end('The other computer ended the pairing.'));
  return (ms) => new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error('The other computer did not answer in time.')), ms);
    const take = (v) => { clearTimeout(t); if (v instanceof Error) bad(v); else ok(v); };
    if (list.length) take(list.shift()); else if (over) take(over); else waiting.push(take);
  });
}

const hex32 = (x) => { if (typeof x !== 'string' || !/^[0-9a-f]{64}$/.test(x)) throw new Error('The other computer sent something strange.'); return x; };

/** both users decide: { mine, theirs }. The question here goes away when the other side says no or is gone */
async function bothAgree(stream, next, ask) {
  const gone = new AbortController();
  const theirs = next(USER_MS).then((m) => { if (m.ok !== true) throw new Error('The other computer refused the pairing.'); });
  theirs.catch(() => gone.abort());
  const late = setTimeout(() => gone.abort(), USER_MS);
  try {
    const mine = await ask(gone.signal);
    if (gone.signal.aborted) { await theirs; throw new Error('Nobody confirmed the pairing in time.'); }
    if (!mine) { say(stream, { error: 'The other computer refused the pairing.' }); return false; }
    say(stream, { ok: true });
    await theirs;
    return true;
  } finally { clearTimeout(late); }
}

/** the computer that has the drive. ask({ code, name, drive, signal }) -> { drive, name, done() } or null when the user here says no */
async function answer(stream, { hostFp, peerFp, name, drive, ask }) {
  const next = reader(stream);
  const first = await next(10000);
  const d = drive(String(first.drive));
  if (!d) throw new Error('This drive is not shared any more.');
  const commit = hex32(first.commit), hostNonce = crypto.randomBytes(32).toString('hex');
  say(stream, { name, nonce: hostNonce });
  const peerNonce = hex32((await next(10000)).nonce);
  if (commitment(peerNonce) !== commit) throw new Error('The other computer sent something strange.');
  const code = codeOf({ hostFp, peerFp, drive: d.id, peerNonce, hostNonce }), who = cleanName(first.name);
  if (!(await bothAgree(stream, next, (signal) => ask({ code, name: who, drive: d.name, signal })))) return null;
  return { drive: d.id, name: who, done: () => say(stream, { done: true }) };
}

/** the computer that wants to use the drive -> was it paired? */
async function request(stream, { hostFp, peerFp, name, drive, ask }) {
  const next = reader(stream);
  const peerNonce = crypto.randomBytes(32).toString('hex');
  say(stream, { drive, name, commit: commitment(peerNonce) });
  const r = await next(10000);
  const hostNonce = hex32(r.nonce);
  say(stream, { nonce: peerNonce });
  const code = codeOf({ hostFp, peerFp, drive, peerNonce, hostNonce });
  if (!(await bothAgree(stream, next, (signal) => ask({ code, name: cleanName(r.name), signal })))) return false;
  await next(10000); // it has written it down
  return true;
}

module.exports = { fpOf, codeOf, commitment, cleanName, answer, request, say, reader };
