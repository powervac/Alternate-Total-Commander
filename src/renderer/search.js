'use strict';
// Alt+F7 "Find Files": tabs General / Advanced / Load-Save, results list with sorting, the first matching line of a text hit,
// duplicate groups. The engine is main/searchengine.js. For a server (FIND_CTX.server) the same window searches the database of the
// server's files (main/remotecatalog.js) and has the buttons that build it. Uses helpers from app.js (A, P, esc, fmtNum, fmtDate, store, openModal).

const SEARCH_DEFAULTS = {
  masks: '*', regexName: false, dirs: '', depth: -1, archives: false, selectedOnly: false,
  useText: false, text: '', whole: false, caseSens: false, regex: false, hex: false, not: false,
  utf8: true, ansi: true, dos: false, utf16: true, office: true, skipBinary: true,
  useDate: false, dateFrom: '', dateTo: '', useNotOlder: false, notOlderN: 1, notOlderU: 'day', useOlder: false, olderN: 1, olderU: 'day',
  useSize: false, sizeOp: '>', sizeVal: 1, sizeUnit: 'mb', attrRo: null, attrHidden: null, attrDir: null,
  dupName: false, dupSize: false, dupContent: false,
  person: 0,
};

// The filters of the Advanced tab are not seen on the first tab: a new search window always starts without them (a size filter left
// over from an earlier search once made every search come back empty). Saved searches (Load/Save) do keep them.
const SEARCH_NO_FILTERS = { useDate: false, useNotOlder: false, useOlder: false, useSize: false, attrRo: null, attrHidden: null, attrDir: null, dupName: false, dupSize: false, dupContent: false, person: 0 };

/** the names of the Advanced filters that are on in the form */
function activeFilters(s) {
  return [s.useDate && 'date', (s.useNotOlder || s.useOlder) && 'age', s.useSize && 'file size', (s.attrRo !== null || s.attrHidden !== null || s.attrDir !== null) && 'attributes', (s.dupName || s.dupSize || s.dupContent) && 'duplicates'].filter(Boolean);
}

function openSearch() {
  const panel = A();
  const srv = FIND_CTX.server || null; // { id, name, type }
  const saved = { ...SEARCH_DEFAULTS, ...(store.get('search2', {}) || {}) };
  const history = (store.get('searchHistory', []) || []).slice(0, 30);
  const hasSel = !srv && panel.sel.size > 0;

  const box = document.createElement('div');
  box.className = 'dlg search';
  const unitOpts = (sel) => ['minute', 'hour', 'day', 'week', 'month', 'year'].map((u) => `<option value="${u}"${u === sel ? ' selected' : ''}>${u}(s)</option>`).join('');
  box.innerHTML =
    '<div class="dlg-title">Find Files</div>' +
    '<div class="dlg-body">' +
    '<div class="s-top"><div class="s-main">' +
    '<div class="s-tabs"><button data-t="g" class="on">General</button><button data-t="a">Advanced</button><button data-t="l">Load/Save</button></div>' +
    // ---------------- General
    '<div class="s-pane" data-p="g">' +
    (srv
      ? '<div class="s-srv"><div class="s-srv-state">&nbsp;</div><div class="s-line"><span>Folder to scan:</span><input class="s-srv-root" spellcheck="false"><button class="s-srv-build" type="button">Scan now</button><button class="s-srv-stop" type="button" disabled>Stop</button><button class="s-srv-del" type="button" disabled>Delete the database</button></div></div>'
      : '') +
    '<div class="s-grid">' +
    '<label>Search for:</label><span class="s-line"><input class="s-mask" list="s-hist" spellcheck="false" placeholder="*.txt;*.md   exclude: *.txt|*.bak|node_modules/   (word = name contains, name.ext = exact name)"></span>' +
    '<label>Search in:</label><span class="s-line"><input class="s-dir" spellcheck="false" placeholder="folders separated by ;"><button class="s-cur" type="button" title="Folders of both panels">Panels</button><button class="s-drives" type="button" title="Choose the disks to search">Drives</button></span>' +
    '<label class="s-chk"><input type="checkbox" class="s-rxn"> RegEx</label><label class="s-chk"><input type="checkbox" class="s-selonly"> Only in selected items</label>' +
    '<span></span><label class="s-chk"><input type="checkbox" class="s-arc"> Search in zip archives (names and text)</label>' +
    '<span></span><span class="s-line s-sub"><span>Search in subdirectories:</span><select class="s-depth"></select></span>' +
    '</div>' +
    '<datalist id="s-hist">' + history.map((h) => `<option value="${esc(h)}">`).join('') + '</datalist>' +
    '<div class="s-fs">' +
    '<label class="s-chk"><input type="checkbox" class="s-usetext"> Find text</label>' +
    '<input class="s-text" spellcheck="false" placeholder="text, regular expression or hex bytes (de ad be ef)">' +
    '<span></span><div class="s-cols">' +
    '<div><label class="s-chk"><input type="checkbox" class="s-whole"> Whole words only</label><label class="s-chk"><input type="checkbox" class="s-case"> Case sensitive</label><label class="s-chk"><input type="checkbox" class="s-rx"> RegEx</label><label class="s-chk"><input type="checkbox" class="s-hex"> Hex</label><label class="s-chk"><input type="checkbox" class="s-not"> Find files NOT containing the text</label></div>' +
    '<div><label class="s-chk"><input type="checkbox" class="s-e-ansi"> ANSI (Windows-1251)</label><label class="s-chk"><input type="checkbox" class="s-e-dos"> ASCII (DOS, CP866)</label><label class="s-chk"><input type="checkbox" class="s-e-u16"> Unicode UTF-16</label><label class="s-chk"><input type="checkbox" class="s-e-u8"> UTF-8</label><label class="s-chk"><input type="checkbox" class="s-office"> Office XML (docx, xlsx, pptx, odt...)</label><label class="s-chk"><input type="checkbox" class="s-skipbin"> Skip binary files (video, images, programs)</label></div>' +
    '</div></div></div>' +
    // ---------------- Advanced
    '<div class="s-pane" data-p="a" hidden>' +
    '<div class="s-adv">' +
    '<label class="s-chk"><input type="checkbox" class="s-usedate"> Date between:</label><span class="s-line"><input type="date" class="s-df"> and <input type="date" class="s-dt"></span>' +
    '<label class="s-chk"><input type="checkbox" class="s-usenew"> Not older than:</label><span class="s-line"><input type="number" min="1" class="s-nn"><select class="s-nu">' + unitOpts(saved.notOlderU) + '</select></span>' +
    '<label class="s-chk"><input type="checkbox" class="s-useold"> Older than:</label><span class="s-line"><input type="number" min="1" class="s-on"><select class="s-ou">' + unitOpts(saved.olderU) + '</select></span>' +
    '<label class="s-chk"><input type="checkbox" class="s-usesize"> File size:</label><span class="s-line"><select class="s-sop"><option>=</option><option>&gt;</option><option>&lt;</option><option>&gt;=</option><option>&lt;=</option></select><input type="number" min="0" class="s-sv"><select class="s-su"><option value="b">bytes</option><option value="kb">kbytes</option><option value="mb">Mbytes</option><option value="gb">Gbytes</option></select></span>' +
    '<label>Attributes:</label><span class="s-line"><label class="s-chk"><input type="checkbox" class="s-a-ro"> Read only</label><label class="s-chk"><input type="checkbox" class="s-a-hid"> Hidden</label><label class="s-chk"><input type="checkbox" class="s-a-dir"> Directory</label><span class="s-hint">click: yes / no / any</span></span>' +
    '<label>Find duplicate files:</label><span class="s-line"><label class="s-chk"><input type="checkbox" class="s-d-name"> same name</label><label class="s-chk"><input type="checkbox" class="s-d-size"> same size</label><label class="s-chk"><input type="checkbox" class="s-d-cont"> same contents</label></span>' +
    '</div></div>' +
    // ---------------- Load/Save
    '<div class="s-pane" data-p="l" hidden>' +
    '<div class="s-tpl"><div class="s-tpl-list" tabindex="0"></div><div class="s-tpl-btns"><input class="s-tpl-name" placeholder="name of the search" spellcheck="false"><button class="s-tpl-save" type="button">Save current</button><button class="s-tpl-load" type="button">Load</button><button class="s-tpl-del" type="button">Delete</button></div></div></div>' +
    '</div><div class="s-side"><button class="s-start primary">Start search</button><button class="s-close">Cancel</button><button class="s-help">Help</button></div></div>' +
    // ---------------- results
    '<div class="s-head"><div data-k="name">Name</div><div data-k="dir">Folder</div><div class="r" data-k="size">Size</div><div data-k="mtime">Date</div></div>' +
    '<div class="s-list" tabindex="0"></div>' +
    '<div class="s-status">Ready.</div>' +
    '<div class="s-match"></div>' +
    '</div>' +
    '<div class="dlg-btns"><button class="s-view" title="View the file (F3)">F3 View</button><button class="s-edit" title="Edit the file (F4)">F4 Edit</button><button class="s-new" title="Clear the results and start again">New search</button><button class="s-goto">Go to file</button><button class="s-feed" title="Put the found files into the panel as one list">Feed to listbox</button></div>';

  const q = (s) => box.querySelector(s);
  const qa = (s) => [...box.querySelectorAll(s)];
  const $mask = q('.s-mask'), $dir = q('.s-dir'), $text = q('.s-text'), $list = q('.s-list'), $status = q('.s-status'), $start = q('.s-start'), $match = q('.s-match');
  const $depth = q('.s-depth');
  box.classList.add('compact'); // like Total Commander: the list of results appears with the first search
  /** the window grows when a search starts and is small again for a new one */
  const setCompact = (on) => {
    if (box.classList.contains('compact') === on) return;
    box.classList.toggle('compact', on);
    fitWindow();
  };
  const fitWindow = () => {
    const compact = box.classList.contains('compact');
    api.findSize({ compact, height: compact ? Math.ceil(q('.s-status').getBoundingClientRect().bottom) + 8 : 0 });
  };
  $depth.innerHTML = '<option value="-1">all (unlimited)</option><option value="0">current dir only</option>' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}">${n} level${n > 1 ? 's' : ''}</option>`).join('');
  q('.s-selonly').disabled = !hasSel;
  // the file index (Configuration > File index...): names, sizes and dates answered without reading the disks
  const idxOn = !srv && typeof indexUsable === 'function' && indexUsable();
  if (idxOn) {
    const row = document.createElement('label');
    row.className = 's-chk s-idxrow';
    row.innerHTML = '<input type="checkbox" class="s-useidx"> Use the file index (instant; names, size and date only)';
    q('.s-grid').appendChild(document.createElement('span'));
    q('.s-grid').appendChild(row);
    q('.s-useidx').checked = store.get('searchUseIndex', true) !== false;
    q('.s-useidx').onchange = () => store.set('searchUseIndex', q('.s-useidx').checked);
  }

  // the photos of one person (Commands > People...): only when somebody has a name there
  const personRow = async () => {
    const st = srv ? {} : await api.facesState();
    const names = st.on && st.named ? (await api.facesAsk({ cmd: 'names' })).names || [] : [];
    if (!names.length) return;
    const at = $mask.closest('.s-line');
    at.insertAdjacentHTML('afterend', '<label>Person:</label><span class="s-line"><select class="s-person"><option value="0">anybody</option>' + names.map((n) => `<option class="nm" value="${n.id}">${esc(n.name)} (${n.photos})</option>`).join('') + '</select></span>');
    const $p = q('.s-person'), here = $dir.value;
    $p.value = names.some((n) => n.id === person) ? String(person) : '0';
    person = +$p.value;
    // the photos are usually somewhere else: the folders of the map, unless another folder was typed
    $p.onchange = () => { person = +$p.value; const all = st.folders.join(';'); if (person && $dir.value === here) $dir.value = all; else if (!person && $dir.value === all) $dir.value = here; };
    fitWindow();
  };
  let person = 0;

  // tri-state attribute boxes: any (indeterminate) -> yes -> no -> any
  const tri = { ro: saved.attrRo, hid: saved.attrHidden, dir: saved.attrDir };
  const triBox = { ro: q('.s-a-ro'), hid: q('.s-a-hid'), dir: q('.s-a-dir') };
  const paintTri = () => { for (const k of Object.keys(tri)) { triBox[k].indeterminate = tri[k] == null; triBox[k].checked = tri[k] === true; } };
  for (const k of Object.keys(tri)) triBox[k].addEventListener('click', (e) => { e.preventDefault(); tri[k] = tri[k] == null ? true : tri[k] === true ? false : null; setTimeout(paintTri, 0); }); // (after the event: the browser puts the old state back when it ends)

  // what the database of a server does not have: text inside files, zip contents, the read-only attribute
  const NOT_ON_SERVER = ['.s-usetext', '.s-arc', '.s-selonly', '.s-a-ro', '.s-d-cont'];
  let kept = {}; // the saved values of those fields: a search on a server must not change them

  /** form <-> settings object */
  function readForm() {
    const form = {
      masks: $mask.value, regexName: q('.s-rxn').checked, dirs: $dir.value, depth: +$depth.value, archives: q('.s-arc').checked, selectedOnly: q('.s-selonly').checked && hasSel,
      useText: q('.s-usetext').checked, text: $text.value, whole: q('.s-whole').checked, caseSens: q('.s-case').checked, regex: q('.s-rx').checked, hex: q('.s-hex').checked, not: q('.s-not').checked,
      utf8: q('.s-e-u8').checked, ansi: q('.s-e-ansi').checked, dos: q('.s-e-dos').checked, utf16: q('.s-e-u16').checked, office: q('.s-office').checked, skipBinary: q('.s-skipbin').checked,
      useDate: q('.s-usedate').checked, dateFrom: q('.s-df').value, dateTo: q('.s-dt').value,
      useNotOlder: q('.s-usenew').checked, notOlderN: +q('.s-nn').value || 1, notOlderU: q('.s-nu').value,
      useOlder: q('.s-useold').checked, olderN: +q('.s-on').value || 1, olderU: q('.s-ou').value,
      useSize: q('.s-usesize').checked, sizeOp: q('.s-sop').value, sizeVal: q('.s-sv').value === '' ? 1 : +q('.s-sv').value, sizeUnit: q('.s-su').value,
      attrRo: tri.ro, attrHidden: tri.hid, attrDir: tri.dir,
      dupName: q('.s-d-name').checked, dupSize: q('.s-d-size').checked, dupContent: q('.s-d-cont').checked,
      person,
    };
    return srv ? { ...form, ...kept } : form;
  }
  function writeForm(s) {
    if (srv) kept = { useText: s.useText, archives: s.archives, selectedOnly: s.selectedOnly, attrRo: s.attrRo, dupContent: s.dupContent };
    $mask.value = s.masks; q('.s-rxn').checked = s.regexName; $dir.value = s.dirs || (srv ? FIND_CTX.dir || '/' : panel.realDir()); $depth.value = String(s.depth); q('.s-arc').checked = s.archives; q('.s-selonly').checked = s.selectedOnly && hasSel;
    q('.s-usetext').checked = s.useText; $text.value = s.text; q('.s-whole').checked = s.whole; q('.s-case').checked = s.caseSens; q('.s-rx').checked = s.regex; q('.s-hex').checked = s.hex; q('.s-not').checked = s.not;
    q('.s-e-u8').checked = s.utf8; q('.s-e-ansi').checked = s.ansi; q('.s-e-dos').checked = s.dos; q('.s-e-u16').checked = s.utf16; q('.s-office').checked = s.office; q('.s-skipbin').checked = s.skipBinary;
    q('.s-usedate').checked = s.useDate; q('.s-df').value = s.dateFrom; q('.s-dt').value = s.dateTo;
    q('.s-usenew').checked = s.useNotOlder; q('.s-nn').value = s.notOlderN; q('.s-nu').value = s.notOlderU;
    q('.s-useold').checked = s.useOlder; q('.s-on').value = s.olderN; q('.s-ou').value = s.olderU;
    q('.s-usesize').checked = s.useSize; q('.s-sop').value = s.sizeOp; q('.s-sv').value = s.sizeVal; q('.s-su').value = s.sizeUnit;
    tri.ro = s.attrRo; tri.hid = s.attrHidden; tri.dir = s.attrDir; paintTri();
    q('.s-d-name').checked = s.dupName; q('.s-d-size').checked = s.dupSize; q('.s-d-cont').checked = s.dupContent;
    person = s.person || 0;
    if (q('.s-person')) { q('.s-person').value = String(person); if (q('.s-person').selectedIndex < 0) { q('.s-person').value = '0'; person = 0; } }
    syncEnabled();
  }
  /** a dot on the Advanced tab while one of its filters is on */
  function markFilters() {
    const tab = q('.s-tabs button[data-t="a"]');
    if (tab) tab.classList.toggle('filters', activeFilters(readForm()).length > 0);
  }
  /** said under the results: why a search may find less than expected */
  const filterNote = (s) => { const f = activeFilters(s); return f.length ? `  -  filters on (Advanced tab): ${f.join(', ')}` : ''; };
  /** grey out what the checked boxes do not use */
  function syncEnabled() {
    const t = q('.s-usetext').checked;
    for (const c of ['.s-text', '.s-whole', '.s-case', '.s-rx', '.s-hex', '.s-not', '.s-e-ansi', '.s-e-dos', '.s-e-u16', '.s-e-u8', '.s-office', '.s-skipbin']) q(c).disabled = !t;
    if (t && q('.s-hex').checked) for (const c of ['.s-whole', '.s-case', '.s-rx', '.s-e-ansi', '.s-e-dos', '.s-e-u16', '.s-e-u8', '.s-office', '.s-skipbin']) q(c).disabled = true;
    q('.s-df').disabled = q('.s-dt').disabled = !q('.s-usedate').checked;
    q('.s-nn').disabled = q('.s-nu').disabled = !q('.s-usenew').checked;
    q('.s-on').disabled = q('.s-ou').disabled = !q('.s-useold').checked;
    q('.s-sop').disabled = q('.s-sv').disabled = q('.s-su').disabled = !q('.s-usesize').checked;
    q('.s-dir').disabled = q('.s-cur').disabled = q('.s-selonly').checked;
    markFilters();
    if (srv) {
      for (const c of NOT_ON_SERVER) {
        const el = q(c);
        el.disabled = true;
        el.checked = false;
        el.indeterminate = false;
        el.closest('label').title = 'Not available for a server: its database has names, sizes and dates only.';
      }
      for (const c of ['.s-text', '.s-whole', '.s-case', '.s-rx', '.s-hex', '.s-not', '.s-e-ansi', '.s-e-dos', '.s-e-u16', '.s-e-u8', '.s-office', '.s-skipbin']) q(c).disabled = true;
      q('.s-dir').disabled = q('.s-cur').disabled = false;
      q('.s-drives').hidden = true;
    }
  }
  writeForm({ ...saved, ...SEARCH_NO_FILTERS, dirs: '' }); // "Search in" always starts at the current folder of the active panel
  if (srv) { q('.s-fs').classList.add('off'); q('.s-cur').textContent = 'Panel'; q('.s-cur').title = 'The folder of the server panel'; }
  box.addEventListener('change', syncEnabled);
  box.addEventListener('click', () => markFilters()); // the three-state attribute boxes send no change event

  // ---------------- tabs
  const showTab = (t) => { qa('.s-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); qa('.s-pane').forEach((p) => (p.hidden = p.dataset.p !== t)); };
  qa('.s-tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.t)));

  // ---------------- results
  let results = [];
  let cursor = -1;
  let runningId = 0;
  let off = null;
  let closeModal;
  let sortKey = null, sortRev = false;
  let dupMode = false;

  const row = (r, i) =>
    `<div class="s-row${r.group ? ' g' + (r.group % 2) : ''}" data-i="${i}"><div class="s-n">${esc(r.name)}</div><div class="s-f">${esc(r.dir)}</div>` +
    `<div class="r">${r.isDir ? '&lt;DIR&gt;' : fmtNum(r.size)}</div><div>${fmtDate(r.mtime)}</div></div>`;

  function markRow(i) {
    const rows = $list.children;
    if (cursor >= 0 && rows[cursor]) rows[cursor].classList.remove('cur');
    cursor = Math.max(0, Math.min(results.length - 1, i));
    if (rows[cursor]) { rows[cursor].classList.add('cur'); rows[cursor].scrollIntoView({ block: 'nearest' }); }
    const r = results[cursor];
    $match.textContent = r && r.snippet ? (r.line ? `line ${r.line}:  ` : '') + r.snippet : '';
  }
  function append(items) {
    const start = results.length;
    results.push(...items);
    $list.insertAdjacentHTML('beforeend', items.map((r, k) => row(r, start + k)).join(''));
    if (cursor < 0 && results.length) markRow(0);
  }
  function rerender() {
    $list.innerHTML = results.map(row).join('');
    cursor = -1;
    if (results.length) markRow(0);
  }
  function sortBy(k) {
    if (dupMode) return;
    sortRev = sortKey === k ? !sortRev : false;
    sortKey = k;
    const cmp = k === 'size' || k === 'mtime' ? (a, b) => a[k] - b[k] : (a, b) => String(a[k]).localeCompare(String(b[k]), undefined, { numeric: true, sensitivity: 'base' });
    results.sort((a, b) => (sortRev ? -cmp(a, b) : cmp(a, b)));
    rerender();
    qa('.s-head > div').forEach((h) => h.classList.toggle('sorted', h.dataset.k === k));
  }
  qa('.s-head > div').forEach((h) => (h.onclick = () => sortBy(h.dataset.k)));

  const stop = () => { if (runningId) api.cancelOp(runningId); };

  /** form -> engine parameters (throws a readable message on bad input) */
  function buildParams(s) {
    const t = { whole: s.whole, caseSens: s.caseSens, regex: s.regex, hex: s.hex, not: s.not, utf8: s.utf8, ansi: s.ansi, dos: s.dos, utf16: s.utf16, office: s.office, skipBinary: s.skipBinary };
    if (!srv && s.useText && !s.hex && !(s.utf8 || s.ansi || s.dos || s.utf16 || s.office)) throw new Error('Choose at least one text encoding.');
    const day = (v, end) => (v ? new Date(v + (end ? 'T23:59:59.999' : 'T00:00:00')).getTime() : null);
    const p = {
      masks: s.masks || '*', regexName: s.regexName, depth: s.depth, archives: s.archives,
      text: s.useText ? s.text : '', t,
      dateFrom: s.useDate ? day(s.dateFrom, false) : null, dateTo: s.useDate ? day(s.dateTo, true) : null,
      notOlder: s.useNotOlder ? { n: s.notOlderN, unit: s.notOlderU } : null,
      older: s.useOlder ? { n: s.olderN, unit: s.olderU } : null,
      size: s.useSize ? { op: s.sizeOp, value: s.sizeVal, unit: s.sizeUnit } : null,
      attrs: { ro: s.attrRo, hidden: s.attrHidden, dir: s.attrDir },
      dups: s.dupName || s.dupSize || s.dupContent ? { name: s.dupName, size: s.dupSize, content: s.dupContent } : null,
    };
    if (s.person && !srv) p.person = s.person;
    p.useIndex = !p.person && !!(box.querySelector('.s-useidx') && box.querySelector('.s-useidx').checked);
    if (srv) {
      p.text = '';
      p.archives = false;
      p.attrs = { ro: null, hidden: s.attrHidden, dir: s.attrDir };
      p.dups = s.dupName || s.dupSize ? { name: s.dupName, size: s.dupSize, content: false } : null;
    }
    if (s.selectedOnly && !srv) p.selected = panel.targets().map((i) => P.join(panel.dir, i.name));
    else p.roots = s.dirs.split(';').map((x) => x.trim()).filter(Boolean);
    return p;
  }

  // ---------------- the database of a server
  let dbInfo = null;
  let building = null; // the id of the running scan
  let offScan = null;
  function paintDb() {
    if (!srv) return;
    q('.s-srv-build').disabled = !!building;
    q('.s-srv-stop').disabled = !building;
    q('.s-srv-del').disabled = !!building || !dbInfo;
    q('.s-srv-build').textContent = dbInfo ? 'Update' : 'Scan now';
    $start.disabled = !dbInfo;
    if (building) return;
    q('.s-srv-state').textContent = dbInfo
      ? `In the database: ${fmtNum(dbInfo.count)} files and folders from ${dbInfo.root}, ${fmtDate(dbInfo.built)}${dbInfo.partial ? ' (not complete)' : ''}${dbInfo.failed ? `, folders that could not be read: ${dbInfo.failed}` : ''}`
      : 'There is no database of this server yet: press Scan now. A big server takes a while; it is needed only once.';
  }
  const stopScan = () => { if (building) api.cancelOp(building); };
  async function buildDb() {
    if (building) return;
    building = 'cat-' + Date.now();
    paintDb();
    q('.s-srv-state').textContent = 'Scanning ...';
    const r = await api.catalogBuild({ jobId: building, id: srv.id, key: srv.id, name: srv.name, root: q('.s-srv-root').value.trim() || '/' });
    building = null;
    window.FIND_BUSY = false;
    if (r.info !== undefined) dbInfo = r.info;
    paintDb();
    if (r.error) q('.s-srv-state').textContent = r.error;
    else if (r.cancelled) q('.s-srv-state').textContent = 'Stopped. ' + (dbInfo ? 'The database was not changed.' : '');
  }
  async function setUpServer() {
    offScan = api.onCatalogProgress((p) => { if (p.key === srv.id && building) q('.s-srv-state').textContent = `Scanning: ${fmtNum(p.files)} files and folders   ${p.current}`; });
    window.addEventListener('beforeunload', stopScan); // the window is closed with its cross: the scan ends too
    q('.s-srv-build').onclick = () => { window.FIND_BUSY = true; buildDb(); };
    q('.s-srv-stop').onclick = stopScan;
    q('.s-srv-del').onclick = async () => {
      await api.catalogDelete({ key: srv.id });
      dbInfo = null;
      q('.s-new').click();
      paintDb();
    };
    $start.disabled = true;
    const r = await api.catalogInfo({ key: srv.id });
    dbInfo = r && r.info ? r.info : null;
    q('.s-srv-root').value = dbInfo ? dbInfo.root : FIND_CTX.dir || '/';
    paintDb();
  }
  /** a found file of the server, in the form the panels and the viewer understand */
  const onServer = (x) => {
    const full = (x.dir === '/' ? '' : x.dir.replace(/\/+$/, '')) + '/' + x.name;
    return { ...x, label: `${srv.name}:${full}`, srv: { conn: srv, path: full } };
  };
  async function searchDb(s) {
    if (!dbInfo) return;
    let params;
    try { params = buildParams(s); } catch (e) { $status.textContent = e.message; return; }
    if (!params.roots.length) params.roots = ['/'];
    const inside = (a, b) => b === '/' || a === b || a.startsWith(b + '/');
    const norm = (d) => d.replace(/\/+$/, '') || '/';
    if (!params.roots.some((r) => inside(norm(r), dbInfo.root) || inside(dbInfo.root, norm(r)))) {
      $status.textContent = `This folder is not in the database: it was scanned from ${dbInfo.root}.`;
      return;
    }
    store.set('search2', s);
    if (s.masks && s.masks !== '*') store.set('searchHistory', [s.masks, ...history.filter((x) => x !== s.masks)].slice(0, 30));
    dupMode = !!params.dups;
    sortKey = null;
    qa('.s-head > div').forEach((h) => h.classList.remove('sorted'));
    results = [];
    cursor = -1;
    $list.innerHTML = '';
    $match.textContent = '';
    $status.textContent = 'Searching ...';
    setCompact(false);
    const began = Date.now();
    const r = await api.catalogSearch({ key: srv.id, params });
    if (r.error) { $status.textContent = 'Error: ' + r.error; return; }
    append(r.items.map(onServer));
    const shown = r.total > r.items.length ? `, the first ${fmtNum(r.items.length)} are shown` : '';
    $status.textContent = `Done: ${fmtNum(r.total)} found${r.groups ? ` in ${r.groups} group(s) of duplicates` : ''}${shown} in ${((Date.now() - began) / 1000).toFixed(2)} s (from the database)` + filterNote(s);
    if (results.length) $list.focus();
  }

  async function start() {
    if (runningId) return stop();
    if (srv) return searchDb(readForm());
    const s = readForm();
    let params;
    try { params = buildParams(s); } catch (e) { $status.textContent = e.message; return; }
    if (!params.selected) {
      if (!params.roots.length) { $status.textContent = 'Enter the folder to search in.'; return; }
      for (const r of params.roots) {
        const st = await api.stat(r);
        if (!st.exists || !st.isDir) { $status.textContent = 'Folder not found: ' + r; return; }
      }
    }
    store.set('search2', s);
    if (s.masks && s.masks !== '*') { const h = [s.masks, ...history.filter((x) => x !== s.masks)].slice(0, 30); store.set('searchHistory', h); }
    dupMode = !!params.dups;
    sortKey = null;
    qa('.s-head > div').forEach((h) => h.classList.remove('sorted'));
    results = [];
    cursor = -1;
    $list.innerHTML = '';
    $match.textContent = '';
    setCompact(false);
    const id = (runningId = Date.now());
    $start.textContent = 'Stop';
    off = api.onSearch((b) => {
      if (b.id !== id) return;
      if (b.items.length) append(b.items);
      $status.textContent = (b.cur ? 'Searching: ' + b.cur + '  -  ' : '') + results.length + ' found';
      if (results.length >= 100000) stop();
    });
    const res = await api.search({ id, params });
    // The found files come as separate messages and the last ones can arrive after this answer (the duplicates are all sent at the very
    // end: the list stayed empty): wait until everything that was counted is here, at most 3 s.
    for (let i = 0; i < 150 && off && results.length < (res.count || 0) && results.length < 100000; i++) await new Promise((r) => setTimeout(r, 20));
    if (off) off();
    off = null;
    runningId = 0;
    $start.textContent = 'Start search';
    $status.textContent = res.error
      ? 'Error: ' + res.error
      : `${res.cancelled ? 'Stopped' : 'Done'}: ${results.filter((r) => !r.isDir).length} files and ${results.filter((r) => r.isDir).length} directories found${res.groups ? ` in ${res.groups} group(s) of duplicates` : ''} in ${(res.ms / 1000).toFixed(res.fromIndex ? 2 : 1)} s${res.fromIndex ? ' (from the index)' : ''}` + (res.stats ? ' (' + res.stats.files + ' files in ' + res.stats.dirs + ' folders checked' + (res.stats.binary ? ', ' + res.stats.binary + ' binary skipped' : '') + ')' : '') + filterNote(s);
    if (results.length && !res.cancelled) $list.focus();
  }

  function saveState() { store.set('search2', readForm()); }
  function close() {
    stop();
    stopScan();
    if (off) off();
    if (offScan) offScan();
    saveState();
    closeModal();
  }
  function gotoFile() {
    const r = results[cursor];
    if (!r) return;
    api.findAction({ type: 'goto', r, panelIdx: FIND_CTX.panelIdx || 0 }); // the main window shows the folder
    close();
  }

  // ---------------- Load / Save
  const tplLoad = () => { const v = store.get('searchTemplates', []); return Array.isArray(v) ? v : []; };
  let tplSel = -1;
  function tplRender() {
    const l = tplLoad();
    q('.s-tpl-list').innerHTML = l.length ? l.map((t, i) => `<div class="s-tpl-it${i === tplSel ? ' on' : ''}" data-i="${i}">${esc(t.name)}</div>`).join('') : '<div class="s-hint" style="padding:8px">No saved searches yet. Fill in the form, type a name and press "Save current".</div>';
  }
  q('.s-tpl-list').addEventListener('mousedown', (e) => { const it = e.target.closest('.s-tpl-it'); if (it && tplSel !== +it.dataset.i) { tplSel = +it.dataset.i; tplRender(); } }); // (drawn again at every click, the second one of a double click would be lost)
  q('.s-tpl-list').addEventListener('dblclick', (e) => { if (e.target.closest('.s-tpl-it')) q('.s-tpl-load').click(); });
  q('.s-tpl-save').onclick = () => {
    const name = q('.s-tpl-name').value.trim();
    if (!name) { q('.s-tpl-name').focus(); return; }
    const l = tplLoad();
    const i = l.findIndex((t) => t.name === name);
    const entry = { name, s: readForm() };
    if (i >= 0) l[i] = entry; else l.push(entry);
    store.set('searchTemplates', l);
    tplSel = i >= 0 ? i : l.length - 1;
    tplRender();
    $status.textContent = `Saved "${name}".`;
  };
  q('.s-tpl-load').onclick = () => {
    const t = tplLoad()[tplSel];
    if (!t) return;
    writeForm({ ...SEARCH_DEFAULTS, ...t.s });
    q('.s-tpl-name').value = t.name;
    showTab('g');
    $status.textContent = `Loaded "${t.name}".`;
  };
  q('.s-tpl-del').onclick = () => {
    const l = tplLoad();
    if (tplSel < 0 || !l[tplSel]) return;
    l.splice(tplSel, 1);
    store.set('searchTemplates', l);
    tplSel = -1;
    tplRender();
  };
  tplRender();

  q('.s-cur').onclick = () => {
    if (srv) { $dir.value = FIND_CTX.dir || '/'; return; }
    const dirs = [...new Set(panels.map((p) => p.realDir()).filter(Boolean))];
    if (dirs.length) $dir.value = dirs.join(';');
  };

  /** "Drives": tick the disks, they go into "Search in" */
  q('.s-drives').onclick = async () => {
    const old = box.querySelector('.s-drvbox');
    if (old) { old.remove(); return; }
    const list = (await api.drives()).filter((d) => !d.off);
    const have = $dir.value.split(';').map((x) => x.trim().toLowerCase());
    const pop = document.createElement('div');
    pop.className = 'hotmenu s-drvbox';
    pop.innerHTML = list.map((d) => `<label class="s-chk it"><input type="checkbox" value="${esc(d.path)}"${have.includes(d.path.toLowerCase()) ? ' checked' : ''}> ${esc(d.label)}  ${esc(d.vol || d.net || '')}</label>`).join('');
    const r = q('.s-drives').getBoundingClientRect();
    pop.style.top = r.bottom + 'px';
    pop.style.right = Math.max(4, window.innerWidth - r.right) + 'px';
    pop.addEventListener('change', (e) => {
      e.stopPropagation();
      const on = [...pop.querySelectorAll('input:checked')].map((c) => c.value);
      if (on.length) { $dir.value = on.join(';'); q('.s-selonly').checked = false; }
    });
    box.appendChild(pop);
    const outside = (e) => { if (pop.contains(e.target) || e.target.closest('.s-drives')) return; pop.remove(); document.removeEventListener('mousedown', outside, true); };
    document.addEventListener('mousedown', outside, true);
  };
  q('.s-help').onclick = () => api.findAction({ type: 'help' });
  $start.onclick = start;
  q('.s-goto').onclick = gotoFile;
  /** F3 / F4 on a result: the viewer / editor of the program opens above this window (the results are its file list: arrows / n p go through them) */
  function openResult(edit) {
    const r = results[cursor];
    if (!r || r.isDir) { $status.textContent = 'Select a file first.'; return; }
    const files = results.filter((x) => !x.isDir);
    api.findAction({ type: edit ? 'edit' : 'view', list: files, index: Math.max(0, files.indexOf(r)) }); // the viewer / editor of the main window shows it
  }
  q('.s-view').onclick = () => openResult(false);
  q('.s-edit').onclick = () => openResult(true);
  q('.s-new').onclick = () => {
    stop();
    results = [];
    cursor = -1;
    $list.innerHTML = '';
    $match.textContent = '';
    $status.textContent = 'Ready.';
    showTab('g');
    setCompact(true);
    $mask.focus();
    $mask.select();
  };
  q('.s-feed').onclick = () => {
    // all results go into the panel as one list (files inside zip archives too: they are opened through a temporary copy); the dialog closes
    const list = results.slice();
    if (!list.length) { $status.textContent = 'There is nothing to put into the list: start a search first.'; return; }
    api.findAction({ type: 'feed', list, label: srv ? `Found on ${srv.name}` : '', panelIdx: FIND_CTX.panelIdx || 0 });
    close();
  };
  q('.s-close').onclick = close;
  $list.addEventListener('mousedown', (e) => { const r = e.target.closest('.s-row'); if (r) { markRow(+r.dataset.i); $list.focus(); } });
  $list.addEventListener('dblclick', (e) => { if (e.target.closest('.s-row')) gotoFile(); });

  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const k = e.key;
    const inList = document.activeElement === $list;
    if (inList && (k === 'F3' || k === 'F4')) { e.preventDefault(); openResult(k === 'F4'); }
    else if (k === 'Escape') { e.preventDefault(); runningId ? stop() : close(); }
    else if (k === 'Enter') {
      const a = document.activeElement;
      if (a instanceof HTMLButtonElement || (a instanceof HTMLSelectElement) || (a && a.closest && a.closest('.s-tpl'))) return;
      e.preventDefault();
      if (inList) gotoFile(); else if (!runningId) start(); // Enter never stops a running search by accident (Esc / the Stop button do)
    } else if (inList && (k === 'ArrowDown' || k === 'ArrowUp' || k === 'PageDown' || k === 'PageUp' || k === 'Home' || k === 'End')) {
      e.preventDefault();
      const page = Math.max(1, Math.floor($list.clientHeight / 18) - 1);
      markRow(k === 'ArrowDown' ? cursor + 1 : k === 'ArrowUp' ? cursor - 1 : k === 'PageDown' ? cursor + page : k === 'PageUp' ? cursor - page : k === 'Home' ? 0 : results.length - 1);
    } else if (k === 'ArrowDown' && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text' && results.length && document.activeElement.list == null) {
      e.preventDefault();
      $list.focus();
    }
  });

  closeModal = openModal(box);
  if (srv) setUpServer();
  showTab('g');
  // every tab is as high as the first one: the window does not jump when the tabs change
  setTimeout(() => { // (not a frame callback: a window that is not painted yet gets none)
    const h = q('.s-pane[data-p="g"]').offsetHeight;
    qa('.s-pane').forEach((p) => (p.style.minHeight = h + 'px'));
    fitWindow();
  }, 30);
  personRow();
  if (srv) setTimeout(fitWindow, 500); // the line about the database arrives a little later
  $mask.focus();
  $mask.select();
}
