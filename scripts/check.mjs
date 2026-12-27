/* Static gate: syntax, wiring, asset references, and a no-network / no-secret contract.
   Runs on plain node, no dependencies — this is what CI blocks on. */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
const notes = [];
const ok = m => notes.push('  ok  ' + m);
const bad = m => fails.push('  FAIL ' + m);

const read = p => readFileSync(join(root, p), 'utf8');
const jsFiles = readdirSync(join(root, 'js')).filter(f => f.endsWith('.js')).sort();
const html = read('index.html');

/* 1. every game script parses as a classic script ------------------------------ */
for (const f of jsFiles) {
  try {
    new vm.Script(read(join('js', f)), { filename: 'js/' + f });
    ok(`js/${f} parses`);
  } catch (e) {
    bad(`js/${f} syntax error: ${e.message}`);
  }
}

/* 2. the game stays ES5-ish and module-free ------------------------------------ */
for (const f of jsFiles) {
  const src = read(join('js', f));
  if (/^\s*(import|export)\s/m.test(src)) bad(`js/${f} uses ESM — the files must stay classic scripts`);
  if (/\brequire\s*\(/.test(src)) bad(`js/${f} calls require()`);
  if (/\bfetch\s*\(|XMLHttpRequest|new\s+Audio\s*\(|\.src\s*=\s*['"]?(?:https?|\/\/)/.test(src)) {
    bad(`js/${f} performs a network request — the game must load nothing`);
  }
  if (/\beval\s*\(|new\s+Function\s*\(/.test(src)) bad(`js/${f} uses eval/new Function`);
}
ok('no ESM, no require, no network calls, no eval in js/');

/* 3. index.html references only files that exist, and nothing remote ----------- */
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
for (const r of refs) {
  if (r.startsWith('data:') || r.startsWith('#')) continue;
  if (/^https?:\/\//.test(r)) { bad(`index.html loads a remote resource: ${r}`); continue; }
  if (!existsSync(join(root, r))) bad(`index.html references a missing file: ${r}`);
}
ok(`${refs.length} document references resolve locally`);

/* 4. every id the code looks up exists in the document ------------------------- */
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const wanted = new Set();
for (const m of read('js/game.js').matchAll(/getElementById\('([^']+)'\)/g)) wanted.add(m[1]);
const bootBlock = /'screen',\s*'hud'[\s\S]*?'best-num'(?:,\s*'pausebtn')?/.exec(read('js/game.js'));
if (!bootBlock) {
  bad('could not locate the boot id list in js/game.js — update scripts/check.mjs');
} else {
  for (const m of bootBlock[0].matchAll(/'([a-z][a-z0-9-]*)'/g)) wanted.add(m[1]);
}
for (const id of wanted) if (!ids.has(id)) bad(`js/game.js expects #${id}, index.html has no such id`);
ok(`${wanted.size} element ids wired to the document`);

/* 5. css classes used by the HUD exist ---------------------------------------- */
const css = read('styles.css');
for (const cls of ['hidden', 'screen', 'frame', 'wide', 'card', 'show', 'low', 'hot', 'pop', 'off', 'win', 'record']) {
  if (!new RegExp('\\.' + cls + '\\b').test(css)) bad(`styles.css is missing .${cls}, which the code toggles`);
}
ok('HUD state classes present in styles.css');

/* 6. no committed secrets or local env files ----------------------------------- */
const secretPatterns = [
  [/AKIA[0-9A-Z]{16}/, 'AWS access key id'],
  [/gh[pousr]_[A-Za-z0-9]{20,}/, 'GitHub token'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/(?:password|passwd|secret|api[_-]?key)\s*[:=]\s*['"][^'"]{6,}['"]/i, 'hard-coded credential']
];
const SKIP = /^(node_modules|\.git|shots|test-results)(\/|$)/;
const walk = dir => readdirSync(join(root, dir)).flatMap(f => {
  const p = dir ? dir + '/' + f : f;
  if (SKIP.test(p)) return [];
  return statSync(join(root, p)).isDirectory() ? walk(p) : [p];
});
const tracked = walk('');
for (const p of tracked) {
  if (/(^|\/)\.env(\.|$)/.test(p)) { bad(`committed env file: ${p}`); continue; }
  if (/\.(png|jpg|jpeg|gif|webp)$/.test(p)) continue;
  const src = readFileSync(join(root, p), 'utf8');
  for (const [re, what] of secretPatterns) if (re.test(src)) bad(`${p} looks like it contains a ${what}`);
}
ok(`${tracked.length} files scanned for credentials`);

/* 7. the launcher scripts stay self-contained --------------------------------- */
for (const b of ['start.bat', 'start-phone.bat']) {
  if (!existsSync(join(root, b))) { bad(`${b} is missing`); continue; }
  const src = read(b);
  if (!/8080/.test(src)) bad(`${b} no longer mentions port 8080`);
  if (/-a\s+0\.0\.0\.0|--bind\s+0\.0\.0\.0/.test(src) !== (b === 'start-phone.bat')) {
    bad(`${b} bind scope looks wrong — only start-phone.bat may be reachable from the network`);
  }
}
ok('launcher scripts bind as documented');

console.log(notes.join('\n'));
if (fails.length) {
  console.error('\n' + fails.join('\n') + `\n\n${fails.length} problem(s).`);
  process.exit(1);
}
console.log('\ncheck: clean');
