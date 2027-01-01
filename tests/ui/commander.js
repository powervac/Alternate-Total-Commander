'use strict';
// Starts the program for a test of its interface (Playwright, playwright-core with the Electron of the project).
// Every copy has a settings folder and files of its own in the temporary folder and never talks to the site.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert');
const { _electron } = require('playwright-core');

const looks = require('./looks.js');
const ROOT = path.join(__dirname, '..', '..');
const NOWHERE = 'http://127.0.0.1:9/'; // nothing listens there
const WAIT = 10000;
const COVER = process.env.COMMANDER_COVERAGE;

/** waits until fn() gives something true; the last value goes into the error */
async function until(what, fn, ms = WAIT) {
  const end = Date.now() + ms;
  for (;;) {
    let v, err;
    try { v = await fn(); } catch (e) { err = e; }
    if (v) return v;
    if (Date.now() > end) throw new Error('waited in vain: ' + what + (err ? ' (' + err.message + ')' : ''));
    await new Promise((r) => setTimeout(r, 40));
  }
}

/** until(), then an assert that shows both values when they differ */
async function same(read, expected, what) {
  let last;
  try { await until(what, async () => { last = await read(); try { assert.deepStrictEqual(last, expected); return true; } catch { return false; } }); } catch { /* the assert below tells more */ }
  assert.deepStrictEqual(last, expected, what);
}

/** writes { name: text | Buffer | {folder} } into a folder */
function write(dir, tree) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || Buffer.isBuffer(v)) fs.writeFileSync(path.join(dir, name), v);
    else write(path.join(dir, name), v);
  }
}

const CHANNELS = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'src', 'main', 'preload.js'), 'utf8').matchAll(/(\w+): inv\('([^']+)'\)/g)].map((m) => [m[1], m[2]]));

class Commander {
  /** o.env: more variables; o.platform: the system that the program believes to run on; o.prepare(home): called before the program starts */
  static async start(o = {}) {
    const c = new Commander();
    c.options = o;
    c.home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'commander-ui-')));
    c.trash = path.join(c.home, 'trash');
    c.rounds = 0;
    if (o.prepare) await o.prepare(c.home);
    try { await c.launch(); } catch (e) { await c.end(); throw e; }
    return c;
  }

  /** the arguments and the variables of a copy of the program */
  how() {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^COMMANDER_/.test(k) && !/_(UI_SHOW|COVERAGE)$/.test(k)) delete env[k];
    delete env.ELECTRON_RUN_AS_NODE;
    Object.assign(env, {
      COMMANDER_TEST_TRASH: this.trash,
      COMMANDER_UPDATE_URL: NOWHERE,
      COMMANDER_PLUGINS_URL: NOWHERE,
      COMMANDER_KEYS_URL: NOWHERE,
      COMMANDER_NO_BROWSER: '1',
      COMMANDER_TODAY: '2026-06-01T12:00', // no garland, whatever the day of the test is
      COMMANDER_TC_INI: path.join(this.home, 'no.ini'),
      COMMANDER_KNOWN_HOSTS: path.join(this.home, 'known_hosts.json'),
      ...(this.options.platform ? { COMMANDER_TEST_PLATFORM: this.options.platform } : {}),
      ...this.options.env,
    });
    return { executablePath: require('electron'), args: ['-r', path.join(__dirname, 'hidden.js'), ROOT, '--user-data-dir=' + path.join(this.home, 'profile')], env };
  }

  async launch() {
    this.app = await _electron.launch({ ...this.how(), timeout: 30000 });
    this.errors = [];
    this.win = await this.app.firstWindow();
    this.win.setDefaultTimeout(WAIT);
    this.win.on('pageerror', (e) => { if (!/after context was released/.test(e.message)) this.errors.push(e.message); });
    await this.ready();
    // the texts of the tests are English, whatever the language of the computer is
    await this.saveCoverage();
    if (await this.win.evaluate(() => { store.set('updateAuto', false); if (LANG === 'en') return false; store.set('lang', 'en'); location.reload(); return true; })) await this.ready();
  }

  ready() { return this.win.waitForFunction(() => window.__commander && document.querySelectorAll('.panel .row').length > 1 && LANG); }

  /** tools/coverage.js: what ran until now is written down (a reload forgets it) */
  async saveCoverage() { if (COVER) await this.app.evaluate(() => global.takeCoverage()); }

  /** closes the program, its files stay */
  async quit() {
    await this.saveCoverage().catch((e) => console.error('coverage:', e.message));
    await this.app.close();
  }

  /** the end of the program and of its files */
  async end() {
    if (this.app) await this.quit().catch(() => {});
    if (this.home && path.basename(this.home).startsWith('commander-ui-')) fs.rmSync(this.home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }

  /** new folders for a test, shown in the panels; the left one is active */
  async files(left, right = {}) {
    if (await this.win.evaluate(() => modalCount > 0)) { // a test before this one failed and left a dialog or the editor open
      for (const w of this.app.windows()) if (w !== this.win) await w.close();
      await this.saveCoverage();
      await this.win.reload();
      await this.ready();
    }
    const dir = path.join(this.home, 'files' + ++this.rounds);
    this.left = path.join(dir, 'left');
    this.right = path.join(dir, 'right');
    write(this.left, left);
    write(this.right, right);
    await this.win.evaluate(async ([l, r]) => {
      const { panels } = window.__commander;
      await panels[1].load(r);
      await panels[0].load(l);
      panels[0].focus();
    }, [this.left, this.right]);
  }

  /** the names shown in a panel, as the user sees them: [folder], name.ext */
  names(i) {
    return this.win.locator(`#p${i} .list .row`).evaluateAll((rows) => rows.map((r) => {
      const name = r.children[0].textContent.trim(), ext = r.children[1] ? r.children[1].textContent.trim() : '';
      return ext ? name + '.' + ext : name;
    }));
  }

  /** the name under the cursor of the active panel */
  async cursor() {
    return this.win.evaluate(() => {
      const r = window.__commander.A().el.querySelector('.row.cur');
      const ext = r.children[1].textContent.trim();
      return r.children[0].textContent.trim() + (ext ? '.' + ext : '');
    });
  }

  /** a call of the page to the main process: call('list', folder) = api.list(folder) */
  call(name, ...args) { return this.win.evaluate(([n, a]) => window.api[n](...a), [name, args]); }

  /** the main process gives these answers while fn runs: { ftProps: { error: 'x' } }; a list = one after the other, the last one stays. -> what was asked */
  async fake(answers, fn) {
    const list = Object.entries(answers).map(([k, v]) => { if (!CHANNELS[k]) throw new Error('no such call: ' + k); return [CHANNELS[k], Array.isArray(v) ? v : [v], k]; });
    const set = (no) => this.app.evaluate(({ ipcMain }, [l, n]) => {
      if (global.faked && global.faked.no === n) return;
      global.faked = { no: n, asked: [], old: new Map() };
      for (const [ch, a, name] of l) {
        global.faked.old.set(ch, ipcMain._invokeHandlers.get(ch));
        ipcMain._invokeHandlers.set(ch, (_e, ...x) => { global.faked.asked.push([name, ...x]); const r = a.length > 1 ? a.shift() : a[0]; if (r && r.throws) throw new Error(r.throws); if (r && r.held !== undefined) return new Promise((ok) => { (global.held = global.held || []).push(() => ok(r.held)); }); return r && r.never ? new Promise((ok) => { (global.never = global.never || []).push(ok); }) : r; });
      }
    }, [list, no]);
    const no = Math.random(); // (Electron sometimes loses the answer of such a call: it is made once more)
    try { await set(no); } catch (e) { if (!/garbage collected/.test(e.message)) throw e; await set(no); }
    let asked;
    try { await fn(); } finally { asked = await this.app.evaluate(({ ipcMain }) => { for (const [k, f] of global.faked.old) ipcMain._invokeHandlers.set(k, f); return global.faked.asked; }); }
    return asked;
  }

  /** the answers { held: answer } wait: n of them are asked for, then they are given (what is done meanwhile is up to the test) */
  async heldBack(n = 1) { await until(n + ' slow answers', () => this.app.evaluate((_e, k) => (global.held || []).length >= k, n)); }
  async letGo() { await this.app.evaluate(() => { for (const f of (global.held || []).splice(0)) f(); }); await this.win.evaluate(() => new Promise((r) => setTimeout(r, 30))); }

  /** a dialog that only tells something: checks the text and closes it */
  async told(re) { const w = await this.sees(re); await this.closes(w, 'Enter'); }

  /** the panel shows the inside of an archive of its folder */
  async archive(name, i = 0) {
    await this.win.evaluate(([k, n]) => { panels[k].loadArc(P.join(panels[k].dir, n), ''); }, [i, name]);
    await until('the archive', () => this.win.evaluate((k) => !!panels[k].arc, i));
  }

  /** a free folder of the test with files in it */
  dir(tree = {}) {
    const d = path.join(this.home, 'work' + ++this.rounds);
    write(d, tree);
    return d;
  }

  active() { return this.win.evaluate(() => window.__commander.A().idx); }
  path(i) { return this.win.locator(`#p${i} .pathbar`).textContent(); }
  text(i) { return this.win.locator(`#p${i} .status`).textContent(); }

  /** keys in the program window */
  async keys(...list) { for (const k of list) await this.win.keyboard.press(k); }

  /** moves the cursor to a file with the keyboard */
  async to(name) {
    await this.keys('Home');
    const n = await this.win.locator('.panel .row').count();
    for (let i = 0; i <= n; i++) {
      if ((await this.cursor()) === name) return;
      await this.keys('ArrowDown');
    }
    throw new Error('not in the panel: ' + name);
  }

  /** does something that opens a dialog -> the window of the dialog */
  async opens(act) {
    const [w] = await Promise.all([this.app.waitForEvent('window', { timeout: WAIT }), typeof act === 'string' ? this.keys(act) : act()]);
    w.setDefaultTimeout(WAIT);
    w.on('pageerror', (e) => { if (!/after context was released/.test(e.message)) this.errors.push(e.message); });
    await w.locator('.dlg').waitFor();
    this.errors.push(...(await w.evaluate(looks).catch(() => [])).map((x) => 'does not look right: ' + x)); // (gone already: nothing to see)
    return w;
  }

  /** waits for the dialog that shows this text (others may come and go before it) */
  async sees(re) {
    let seen;
    const look = async () => {
      seen = [];
      for (const w of this.app.windows()) {
        if (w === this.win || w.isClosed()) continue;
        const t = await w.locator('.dlg').first().textContent({ timeout: 300 }).catch(() => '');
        if (re.test(t)) { w.setDefaultTimeout(WAIT); return w; }
        seen.push(t.slice(0, 300));
      }
      return null;
    };
    try { return await until('a dialog with ' + re, look); } catch (e) { throw new Error(e.message + ', there is: ' + JSON.stringify(seen)); }
  }

  /** a key that closes the dialog: the window may be gone before the key is let go */
  async closes(w, act) {
    const gone = w.isClosed() ? null : w.waitForEvent('close', { timeout: WAIT });
    try { await (typeof act === 'string' ? w.keyboard.press(act) : act()); } catch (e) { if (!/closed/i.test(e.message)) throw e; }
    try { await gone; } catch (e) { throw new Error('the dialog is still open: ' + (await w.evaluate(() => document.body.innerText.slice(0, 300) + ' | the focus: ' + document.activeElement.outerHTML.slice(0, 200)).catch((x) => x.message))); }
  }

  /** the menu of the program: menu('Configuration', 'Emulators...') */
  async menu(top, item) {
    await this.win.locator('#menubar .mi', { hasText: new RegExp('^' + top + '$') }).click();
    await this.win.locator('.dropdown .it', { has: this.win.locator('span', { hasText: new RegExp('^' + item.replace(/[.()]/g, '\\$&') + '$') }) }).click();
  }
}

module.exports = { Commander, until, same, write };
