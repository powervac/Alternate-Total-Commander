'use strict';
// How much of the program the tests run:  npm run coverage [-- --no-run] [-- --file=app.js] [-- --unit | --ui]
// Runs `npm test` and `npm run test:ui` with the coverage of V8 switched on, adds up every process and every window, and counts the statements,
// functions and branches of src/ that ran at least once. --file shows the places of one file that did not run. --no-run only counts again.
// Places that no test can reach are listed with the reason in tests/coverage-ignore.json: { "file": [{ "text": "part of the line", "reason": "..." }] }.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { fileURLToPath } = require('url');
const acorn = require('acorn');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(os.tmpdir(), 'commander-coverage');
const IGNORE = path.join(ROOT, 'tests', 'coverage-ignore.json');
const SKIP = /^src\/renderer\/help\/|^src\/renderer\/i18n-it\.js$/; // texts only

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');

/** marks[i] = 1 when the character i of the source ran in this process: the innermost range decides */
function paint(functions, length) {
  const marks = new Uint8Array(length);
  const ranges = functions.flatMap((f) => f.ranges).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  for (const r of ranges) marks.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
  return marks;
}

/** the places of a source that can run: [{ type, start, end }] */
function places(source) {
  const out = [];
  const add = (type, node) => { if (node) out.push({ type, start: node.start, end: node.end }); };
  const visit = (n) => {
    if (!n || typeof n.type !== 'string') return;
    if (/Statement$|^VariableDeclaration$/.test(n.type) && n.type !== 'BlockStatement' && n.type !== 'EmptyStatement') add('statement', n);
    if (/Function/.test(n.type) && (n.body.type !== 'BlockStatement' || n.body.body.length)) add('function', n.body); // ("() => {}" has nothing to run)
    if (n.type === 'IfStatement') { add('branch', n.consequent); add('branch', n.alternate); }
    if (n.type === 'ConditionalExpression') { add('branch', n.consequent); add('branch', n.alternate); }
    if (n.type === 'LogicalExpression') add('branch', n.right);
    if (n.type === 'SwitchCase') add('branch', n.consequent[0]);
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v === 'object') visit(v);
    }
  };
  visit(acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }));
  return out;
}

function collect() {
  const files = new Map(walk(path.join(ROOT, 'src')).map((f) => [rel(f), f]).filter(([r]) => !SKIP.test(r)).map(([r, f]) => [r, { source: fs.readFileSync(f, 'utf8'), marks: null }]));
  for (const name of fs.existsSync(DATA) ? fs.readdirSync(DATA) : []) {
    let list;
    try { list = JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')).result; } catch { continue; } // a process that was killed while it wrote
    for (const s of list) {
      let r;
      try { r = rel(/^file:/.test(s.url) ? fileURLToPath(s.url.split(/[?#]/)[0]) : s.url); } catch { continue; } // the preload script has a plain path
      const f = files.get(r);
      if (!f) continue;
      const marks = paint(s.functions, f.source.length);
      if (!f.marks) f.marks = marks; else for (let i = 0; i < marks.length; i++) f.marks[i] |= marks[i];
    }
  }
  return files;
}

function count(files) {
  const ignore = fs.existsSync(IGNORE) ? JSON.parse(fs.readFileSync(IGNORE, 'utf8')) : {};
  return [...files].map(([file, { source, marks }]) => {
    const lines = source.split('\n');
    const starts = []; lines.reduce((at, l) => (starts.push(at), at + l.length + 1), 0);
    const lineOf = (pos) => { let a = 0, b = starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= pos) a = m; else b = m - 1; } return a; };
    const rules = (ignore[file] || []).map((r) => ({ ...r, used: false }));
    const row = { file, total: 0, done: 0, ignored: 0, missing: [] };
    for (const p of places(source)) {
      const at = lineOf(p.start);
      if (marks && marks[p.start]) { row.total++; row.done++; continue; }
      // a rule holds for the line and for everything inside the block that starts on it
      const rule = rules.find((r) => { const i = source.indexOf(r.text); if (i < 0) return false; const end = r.until ? source.indexOf(r.until, i) + r.until.length : source.indexOf('\n', i); return p.start >= starts[lineOf(i)] && p.start < end; });
      if (rule) { rule.used = true; row.ignored++; continue; }
      row.total++;
      row.missing.push({ line: at + 1, type: p.type, text: source.slice(p.start, Math.min(p.end, p.start + 110)).replace(/\s+/g, ' ') });
    }
    row.stale = rules.filter((r) => !source.includes(r.text)).map((r) => r.text);
    return row;
  });
}

/** the tests of the plugins alone (an MSX, an Apple II ...) are slow and run nothing of src/ */
const unitTests = () => fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.js') && f !== 'msxbasic.test.js').map((f) => 'tests/' + f).filter((f) => /src['"/]|helpers[/]engine/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));

function run(kind) {
  const env = { ...process.env, COMMANDER_COVERAGE: DATA, ...(kind === 'unit' ? { NODE_V8_COVERAGE: DATA } : {}) };
  const args = ['--test', '--test-timeout=240000', '--test-reporter=tap', ...(kind === 'ui' ? ['--test-concurrency=5', 'tests/ui/*.ui.js'] : unitTests())];
  return new Promise((done) => {
    let out = '';
    const p = spawn(process.execPath, args, { cwd: ROOT, env });
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { out += d; });
    p.on('exit', () => { const bad = out.match(/^ *not ok .*(?:\n(?! *(?:not )?ok |# ).*){0,25}/gm) || []; console.log(`${kind}: ${bad.length ? bad.length + ' failed\n' + bad.join('\n') : 'passed'}`); done(); });
  });
}

async function main(argv) {
  if (!argv.includes('--no-run')) {
    fs.rmSync(DATA, { recursive: true, force: true });
    fs.mkdirSync(DATA, { recursive: true });
    await Promise.all(['unit', 'ui'].filter((k) => !argv.includes(k === 'unit' ? '--ui' : '--unit')).map(run));
  }
  const rows = count(collect()).sort((a, b) => b.missing.length - a.missing.length);
  const want = (argv.find((a) => a.startsWith('--file=')) || '').slice(7);
  if (want) {
    for (const r of rows.filter((x) => x.file.includes(want))) {
      let last = '';
      for (const m of r.missing.sort((a, b) => a.line - b.line)) { const t = `${r.file}:${m.line} ${m.type} ${m.text}`; if (m.line + m.text !== last) console.log(t); last = m.line + m.text; }
    }
    return;
  }
  const sum = { total: 0, done: 0, ignored: 0 };
  for (const r of rows) {
    for (const k of Object.keys(sum)) sum[k] += r[k];
    console.log(`${(r.total ? (100 * r.done) / r.total : 100).toFixed(1).padStart(6)} %  ${String(r.missing.length).padStart(5)} missing of ${String(r.total).padStart(5)}  ${r.file}${r.ignored ? `  (${r.ignored} cannot be reached)` : ''}`);
    for (const t of r.stale) console.log('         the rule does not fit any more: ' + t);
  }
  console.log(`${((100 * sum.done) / sum.total).toFixed(2)} % of ${sum.total} places, ${sum.ignored} left out with a reason`);
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { paint, places, count };
