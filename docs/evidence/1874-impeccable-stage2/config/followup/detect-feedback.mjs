// #1874 stage 2, condition D: the one detect round given to the generating session before it hands in (../../PLAN.md).
// The shared harness (run-trial.mjs, conditions.json cells.D.followUp) runs this after the generation session has ended:
//   node detect-feedback.mjs <work> <case-id> <trial-dir>      (node detect-feedback.mjs --check: the environment only)
// It copies the page directory of the case out of work/ (without *.md), runs `impeccable detect` in the no-network
// container of stage 1 (static engine on the page file, browser engine at the case's two widths), keeps the findings of
// the 19 objective (客) rules, and prints one JSON object on stdout:
//   {schema, status: 'findings' | 'empty' | 'failed', findings, byRule, steps, prompt (null unless findings), error}
// The raw outputs stay in <trial-dir>/detect/ (scratch, never published). The binary is given by ASC1874_DETECT_BIN and
// must have the pinned sha256; the image is pinned by id. Exit 0 whenever the JSON was printed (status says what
// happened); exit 2 on a usage error. No model call, no network.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BINARY_SHA256 = '739c719efdca8f93e0c7ce1499588c47d26bbde2f8bb63b093cd6a5ccf6a6913';
export const IMAGE = 'asc-1807-tools:1';
export const IMAGE_ID = 'sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8';
const CHROME = '/ms-playwright/chromium-1148/chrome-linux/chrome';
// The page of each case inside work/ (directory, HTML file) and the widths of #1804 / stage 1.
export const PAGE = {
  'ui02-exhibition': {dir: 'out', html: 'index.html', widths: ['1440x900', '390x844']},
  'ui03-dashboard': {dir: 'out', html: 'index.html', widths: ['1440x900', '800x1280']},
  'ui08-existing-ds': {dir: 'app', html: 'billing.html', widths: ['1280x800', '390x844']},
};
// The 19 objective (客) rules of ../../../1874-impeccable-survey/rules.md (same list as stage 1 summarize.mjs).
export const OBJECTIVE = ['buried-raster', 'extreme-negative-tracking', 'broken-image', 'script-error', 'content-hidden-at-rest',
  'edge-flush-cards', 'text-occlusion', 'first-viewport-column-overflow', 'low-contrast', 'cramped-padding',
  'body-text-viewport-edge', 'tight-leading', 'skipped-heading', 'justified-text', 'tiny-text', 'undersized-ui-text',
  'all-caps-body', 'text-overflow', 'clipped-overflow-container'];
export const MAX_LINES = 40;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// One finding per rule and location (static: file and line; browser: selector), with the engines and widths it came from.
export function mergeFindings(runs, dir = '') {
  const out = new Map();
  for (const r of runs) for (const f of r.findings) {
    if (!OBJECTIVE.includes(f.antipattern)) continue;
    const loc = r.engine === 'static' ? `${dir ? `${dir}/` : ''}${path.basename(f.file ?? '')}:${f.line ?? '?'}` : (f.selector ?? '?');
    const k = `${f.antipattern}|${r.engine}|${loc}`;
    const e = out.get(k) ?? {rule: f.antipattern, name: f.name ?? f.antipattern, description: f.description ?? '', engine: r.engine, loc, where: [], snippet: String(f.snippet ?? '').replace(/\s+/g, ' ').slice(0, 160)};
    if (!e.where.includes(r.where)) e.where.push(r.where);
    out.set(k, e);
  }
  return [...out.values()].sort((a, b) => a.rule.localeCompare(b.rule) || a.engine.localeCompare(b.engine) || a.loc.localeCompare(b.loc));
}

export function promptOf(template, findings) {
  const shown = findings.slice(0, MAX_LINES);
  const lines = shown.map((f) => `- ${f.name}（${f.rule}）・${f.engine === 'static' ? 'ソースの解析' : `描画（${f.where.join('・')}）`}・${f.loc}：${f.snippet}`);
  if (findings.length > shown.length) lines.push(`- ほか${findings.length - shown.length}件（省略）`);
  const rules = [...new Map(findings.map((f) => [f.rule, f.description])).entries()].map(([r, d]) => `- ${r}：${d}`);
  // PR review L1: replacement functions, so a `$&` or `$'` in a finding's snippet is kept as it is.
  return template.replace('{{COUNT}}', () => String(findings.length)).replace('{{FINDINGS}}', () => lines.join('\n')).replace('{{RULES}}', () => rules.join('\n'));
}

// PR review 2 M-3: the environment check the harness runs before a D trial is reserved (run-trial.mjs followUpPreflight):
// the binary (ASC1874_DETECT_BIN, pinned sha256) and the image (pinned id). Exit 0 with {ok: true}, else exit 3.
export function environmentProblems(env = process.env) {
  const bin = env.ASC1874_DETECT_BIN;
  if (!bin || !fs.existsSync(bin)) return ['ASC1874_DETECT_BIN is not set or missing'];
  if (sha(fs.readFileSync(bin)) !== BINARY_SHA256) return ['binary sha256 mismatch'];
  const img = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
  if (img !== IMAGE_ID) return [`image ${IMAGE} is ${img || 'missing'}, not ${IMAGE_ID}`];
  return [];
}

function main() {
  if (process.argv[2] === '--check') {
    const p = environmentProblems();
    console.log(JSON.stringify({ok: p.length === 0, problems: p}));
    process.exit(p.length ? 3 : 0);
  }
  const [work, caseId, trialDir] = process.argv.slice(2).map((x, i) => (i === 1 ? x : path.resolve(x)));
  const page = PAGE[caseId];
  if (!work || !page || !trialDir) { console.error('usage: detect-feedback.mjs <work> <case-id> <trial-dir>'); process.exit(2); }
  const done = (o) => { console.log(JSON.stringify({schema: 'asc-1874-detect-feedback/v1', case: caseId, ...o})); process.exit(0); };
  const bin = process.env.ASC1874_DETECT_BIN;
  const envProblems = environmentProblems();
  if (envProblems.length) done({status: 'failed', error: envProblems.join('; ')});
  const src = path.join(work, page.dir);
  if (!fs.existsSync(path.join(src, page.html))) done({status: 'failed', error: `${page.dir}/${page.html} was not written`});
  const D = path.join(trialDir, 'detect'), IN = path.join(D, 'in'), OUT = path.join(D, 'out');
  fs.rmSync(D, {recursive: true, force: true});
  fs.mkdirSync(IN, {recursive: true}); fs.mkdirSync(OUT, {recursive: true}); fs.chmodSync(OUT, 0o777);
  for (const e of fs.readdirSync(src, {withFileTypes: true})) if (e.isFile() && !/\.md$/i.test(e.name)) fs.copyFileSync(path.join(src, e.name), path.join(IN, e.name));
  const f = `/in/${page.html}`;
  // --no-config and --no-inline-ignores (stage 1: an `impeccable-disable` comment or visible text, or a config's
  // ignoreRules, silences rules): the generated page cannot switch the check off.
  const steps = [['static.json', `--json --no-config --no-inline-ignores ${f}`], ...page.widths.map((w) => [`b-${w}.json`, `--json --no-config --no-inline-ignores --viewport ${w} file://${f}`])];
  const script = steps.map(([o, a]) => `s=$(date +%s.%N); timeout 120 /opt/impeccable detect ${a} > /out/${o} 2> /out/${o}.err; e=$?; echo "${o} $e $s $(date +%s.%N)" >> /out/steps.txt`).join('\n');
  const t0 = Date.now();
  const r = spawnSync('docker', ['run', '--rm', '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--memory', '2g', '--cpus', '2', '--pids-limit', '256', '--user', 'pwuser', '--tmpfs', '/tmp:rw,size=512m', '-e', 'HOME=/tmp/home', '-e', 'CI=1',
    '-e', `CHROME_PATH=${CHROME}`, '-e', 'IMPECCABLE_NO_UPDATE_CHECK=1', '-v', `${bin}:/opt/impeccable:ro`, '-v', `${IN}:/in:ro`, '-v', `${OUT}:/out`,
    '-w', '/tmp', IMAGE_ID, 'sh', '-c', script], {encoding: 'utf8', timeout: 10 * 60 * 1000});
  const wallMs = Date.now() - t0;
  const stepRecs = fs.existsSync(path.join(OUT, 'steps.txt')) ? fs.readFileSync(path.join(OUT, 'steps.txt'), 'utf8').trim().split('\n').filter(Boolean).map((l) => {
    const [name, exit, s, e] = l.split(' '); return {name, exit: Number(exit), seconds: Number((Number(e) - Number(s)).toFixed(2))};
  }) : [];
  const runs = [], problems = [];
  if (r.status !== 0) problems.push(`docker exit ${r.status}${r.error ? ` (${r.error.message})` : ''}`);
  for (const [name] of steps) {
    const st = stepRecs.find((x) => x.name === name);
    // stage 1: exit 0 (no finding) and 2 (findings) are a completed check; 1, a timeout (124) or an unreadable output is a failure
    if (!st || ![0, 2].includes(st.exit)) { problems.push(`${name}: exit ${st?.exit ?? 'missing'}`); continue; }
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8')); } catch { problems.push(`${name}: unreadable output`); continue; }
    if (!Array.isArray(parsed)) { problems.push(`${name}: not an array`); continue; }
    runs.push({engine: name === 'static.json' ? 'static' : 'browser', where: name === 'static.json' ? 'static' : name.slice(2, -5), findings: parsed});
  }
  const base = {steps: stepRecs, wallMs, binarySha256: BINARY_SHA256, imageId: IMAGE_ID, inputFiles: fs.readdirSync(IN).sort()};
  if (problems.length) done({status: 'failed', error: problems.join('; '), ...base, findings: null, byRule: null, prompt: null});
  const findings = mergeFindings(runs, page.dir);
  const byRule = {}; for (const x of findings) byRule[x.rule] = (byRule[x.rule] ?? 0) + 1;
  const all = runs.reduce((a, x) => a + x.findings.length, 0);
  const template = fs.readFileSync(path.join(here, 'prompt.md'), 'utf8');
  done({status: findings.length ? 'findings' : 'empty', ...base, rawFindings: all, findings: findings.length, byRule,
    byEngine: {static: findings.filter((x) => x.engine === 'static').length, browser: findings.filter((x) => x.engine === 'browser').length},
    prompt: findings.length ? promptOf(template, findings) : null});
}

if (import.meta.url === `file://${process.argv[1]}`) main();
