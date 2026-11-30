// #1933: re-measures newly generated screens with the fixed #1903 judgement, and compares them with the #1903 condition-A
// results. Not a copy of the #1903 tool: the in-container measurement (1903 measure.mjs) and the rules (1903 run.mjs
// measureWidth/screenStatus/aggregate, VIEWPORTS) are used unchanged, by mount and import. Only what run.mjs does not
// export is written here: building the pages from another directory, and the same docker invocation (same image check,
// flags and mounts as run.mjs `docker()`, label asc.issue=1933). No model call, no network.
//
// Usage:
//   node measure-after.mjs baseline <scratch>               -> measures the 9 #1903 condition-A screens (#1804 outputs) again
//   node measure-after.mjs check-baseline <raw.json>        -> must equal 1903 results/measurements.json for those 9 (tool check)
//   node measure-after.mjs measure <runs-root> <scratch>    -> measures <runs-root>/<case>/A-r<n>/fixture (run-gen.mjs layout)
//   node measure-after.mjs compare <raw.json> <runs-root> --source-commit <commit> --asc-copy <dir> [--write]
//                                                           -> before/after table and the plan.md rules
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CASES, EVIDENCE, pageFiles} from '../1835-design-eval-layers/harness/degrade.mjs';
import {IMAGE, IMAGE_ID, mergedCases} from '../1835-design-eval-layers/harness/run-layer1.mjs';
import {VIEWPORTS, aggregate} from '../1903-ja-typography-measure/run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T1903 = path.join(EVIDENCE, '1903-ja-typography-measure');
const H1835 = path.join(EVIDENCE, '1835-design-eval-layers/harness');
const H1815 = path.join(EVIDENCE, '1815-design-judgment/harness');
export const ITEMS = ['F', 'S', 'L', 'T', 'C', 'K1', 'K2', 'H1'];
export const TARGET = ['F', 'S', 'C'];
export const CASE_IDS = Object.keys(VIEWPORTS);
// sha256 of contracts-and-ui.md with candidate/contracts-and-ui.patch applied (candidate/README.md)
export const CANDIDATE_SHA = 'dec4570a1747186e5d618e8a4ca279eec77fcb25d95e89c379cfbf9293550d6b';
const opt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function checkImage() {
  const r = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'});
  if (!IMAGE_ID || r.stdout.trim() !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${r.stdout.trim() || 'missing'}, expected ${IMAGE_ID}`);
}
// the same arguments as 1903 run.mjs docker(); measure.mjs is mounted from the 1903 directory unchanged
function docker(pagesDir, outDir) {
  const worktree = path.resolve(EVIDENCE, '../..');
  const script = 'fc-list : family | sort -u > /out/families.txt && node /opt/t/measure.mjs /out/cases.json /out/targets.json /out/families.txt > /out/raw.json';
  const args = ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
    '--label', `asc.worktree=${worktree}`, '--label', 'asc.issue=1933',
    '-v', `${pagesDir}:/runs:ro`, '-v', `${H1835}:/opt/l:ro`, '-v', `${H1815}:/opt/fv:ro`, '-v', `${T1903}:/opt/t:ro`,
    '-v', `${outDir}:/out`, '-e', 'HOME=/tmp', IMAGE, 'sh', '-c', script];
  const r = spawnSync('docker', args, {stdio: ['ignore', 'inherit', 'inherit']});
  if (r.status !== 0) throw new Error(`docker exited ${r.status}`);
}

// Files of a newly generated page: the HTML at the case's output path in the fixture (run-gen.mjs layout), the generated
// files the case puts next to it, and the case's own files (ui08 tokens.css/components.css) from #1804 cases/, as in
// 1835 degrade.mjs pageFiles (the originals, not the fixture copies the model could have edited).
export function newPageFiles(runsRoot, caseId, trial) {
  const conf = CASES[caseId];
  const fx = path.join(runsRoot, caseId, trial, 'fixture');
  const html = fs.readFileSync(path.join(fx, conf.html.split('__').join('/')));
  const extra = {}; const notes = []; const changedCaseFiles = [];
  for (const [name, rel] of Object.entries(conf.extraFiles)) {
    if (rel.startsWith('results/outputs/')) {
      const p = path.join(fx, path.basename(rel).split('__').join('/'));
      if (fs.existsSync(p)) extra[name] = fs.readFileSync(p);
    } else {
      const orig = fs.readFileSync(path.join(EVIDENCE, '1804-design-judgment', rel));
      extra[name] = orig;
      const copy = path.join(fx, rel.replace(/^cases\/[^/]+\//, ''));
      if (fs.existsSync(copy) && sha(fs.readFileSync(copy)) !== sha(orig)) notes.push(`${name}: the fixture copy was changed by the model; the #1804 original was used`);
      if (fs.existsSync(copy) && sha(fs.readFileSync(copy)) !== sha(orig)) changedCaseFiles.push(name);
    }
  }
  // a local stylesheet/script the HTML refers to but the measurement does not get (icons etc. are not looked at) would be measured without it (plan.md 3)
  const given = new Set(['index.html', ...Object.keys(extra)]);
  const refs = [...html.toString('utf8').matchAll(/<link\b(?=[^>]*\brel\s*=\s*["']?stylesheet)[^>]*\bhref\s*=\s*["']([^"']+)["']|<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']|@import\s+(?:url\()?\s*["']?([^"')\s;]+)/gi)]
    .map((m) => m[1] ?? m[2] ?? m[3]).filter((u) => !/^(https?:|data:|#|\/\/)/i.test(u));
  // an absolute or file: reference is recorded by its last part only (no local path in the published record)
  const missingRefs = refs.filter((u) => !given.has(u.replace(/^\.\//, '').split(/[?#]/)[0])).map((u) => (/^(\/|file:|[A-Za-z]:\\)/i.test(u) ? `<absolute>/${path.basename(u.split(/[?#]/)[0])}` : u));
  // files the model made next to the page (the request asks for one HTML file; ui08 also billing.css)
  const outDir = path.dirname(path.join(fx, conf.html.split('__').join('/')));
  const caseDir = path.join(EVIDENCE, '1804-design-judgment/cases', caseId, path.relative(fx, outDir));
  const newFiles = fs.readdirSync(outDir).filter((f) => !fs.existsSync(path.join(caseDir, f)));
  // the skills the model was given (run-gen.mjs copies them into fixture/.claude/skills): the candidate file and a hash
  // of the whole tree, to be compared with the ASC copy (plan.md 3)
  const skillsDir = path.join(fx, '.claude/skills');
  const cand = path.join(skillsDir, 'project-foundation/references/contracts-and-ui.md');
  return {html, extra, notes, missingRefs, newFiles, changedCaseFiles, candidateSha: fs.existsSync(cand) ? sha(fs.readFileSync(cand)) : null, skillsHash: fs.existsSync(skillsDir) ? treeHash(skillsDir) : null};
}

// sha256 over the sorted relative paths and contents of the subdirectories of a directory (run-gen.mjs copies only the
// directories of skills/, not files such as skills/README.md, so both sides are hashed the same way)
export function treeHash(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d) => fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const top = fs.readdirSync(dir, {withFileTypes: true}).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  for (const f of top.flatMap((t) => walk(path.join(dir, t)))) { h.update(path.relative(dir, f) + '\0'); h.update(fs.readFileSync(f)); }
  return h.digest('hex');
}

// The 3 trials per case used as "after": A-r1..A-r3, a failed one replaced by the next replacement trial (plan.md 3).
// Only A-r1..A-r4 are read; A-r4 is used only when one of A-r1..A-r3 failed (one replacement per case). Other trial
// directories are reported as ignored. A failure records its exit and result subtype (error_max_budget is shown apart).
export function selectedTrials(runsRoot) {
  const sel = {}; const failed = []; const ignored = [];
  for (const c of CASE_IDS) {
    const dir = path.join(runsRoot, c);
    const trials = fs.existsSync(dir) ? fs.readdirSync(dir).filter((t) => /^A-r\d+$/.test(t)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))) : [];
    sel[c] = []; let caseFailed = 0;
    for (const t of trials) {
      const n = Number(t.slice(3));
      if (n > 4 || (n === 4 && !caseFailed)) { ignored.push(`${c}/${t}`); continue; }
      const mp = path.join(dir, t, 'meta.json');
      const meta = fs.existsSync(mp) ? JSON.parse(fs.readFileSync(mp, 'utf8')) : {exit: null, resultSubtype: 'no meta.json (stopped)'};
      const ok = meta.exit === 0 && meta.resultSubtype === 'success' && fs.existsSync(path.join(dir, t, 'fixture', CASES[c].html.split('__').join('/')));
      if (!ok) { failed.push({key: `${c}/${t}`, exit: meta.exit, subtype: meta.resultSubtype, budget: /budget/i.test(meta.resultSubtype ?? '') || (meta.costUsd != null && meta.budget != null && meta.costUsd >= meta.budget)}); caseFailed++; continue; }
      sel[c].push(t);
    }
  }
  return {sel, failed, ignored};
}

export function writePages(scratch, list) {
  // a new directory each time: pages left by an earlier run (same keys as the baseline) must not be measured again
  if (fs.existsSync(scratch)) throw new Error(`refused: ${scratch} exists; give a new directory`);
  const pagesDir = path.join(scratch, 'pages'); const outDir = path.join(scratch, 'out');
  fs.mkdirSync(pagesDir, {recursive: true}); fs.mkdirSync(outDir, {recursive: true});
  const cases = mergedCases();
  for (const [id, [[ww, wh], [nw, nh]]] of Object.entries(VIEWPORTS)) Object.assign(cases.cases[id], {wide: {width: ww, height: wh}, narrow: {width: nw, height: nh}});
  const targets = []; const files = {};
  for (const {caseId, trial, html, extra} of list) {
    const d = path.join(pagesDir, caseId, trial); fs.mkdirSync(d, {recursive: true});
    fs.writeFileSync(path.join(d, 'index.html'), html); files[`${caseId}/${trial}/index.html`] = sha(Buffer.from(html));
    for (const [name, buf] of Object.entries(extra)) { fs.writeFileSync(path.join(d, name), buf); files[`${caseId}/${trial}/${name}`] = sha(buf); }
    targets.push({key: `${caseId}/${trial}`, case: caseId, file: `/runs/${caseId}/${trial}/index.html`});
  }
  fs.writeFileSync(path.join(outDir, 'cases.json'), JSON.stringify(cases, null, 1));
  fs.writeFileSync(path.join(outDir, 'targets.json'), JSON.stringify(targets, null, 1));
  fs.writeFileSync(path.join(outDir, 'page-sha256.json'), JSON.stringify(files, null, 1));
  fs.rmSync(path.join(outDir, 'raw.json'), {force: true});
  const t0 = Date.now();
  docker(pagesDir, outDir);
  console.log(`raw ${path.join(outDir, 'raw.json')} seconds ${Math.round((Date.now() - t0) / 1000)}`);
}

export const before = () => JSON.parse(fs.readFileSync(path.join(T1903, 'results/measurements.json'), 'utf8')).screens.filter((s) => s.condition === 'A');

// A screen-level missing whose reasons are all "no occasion" (plan.md 7 of #1903) cannot hide a fail; any other missing can.
export const valueMissing = (s, i) => s.status[i] === 'missing' && !['wide', 'narrow'].every((w) => (i === 'H1' && w === 'wide') || s[w][i]?.noOpportunity);

// plan.md 4: improvement, harm and the conclusion, from the per-screen statuses of #1903's rules.
export function judge(beforeScreens, afterScreens, extra = {}) {
  const count = (screens, i, c, worst) => screens.filter((s) => (!c || s.case === c) && (s.status[i] === 'fail' || (worst && valueMissing(s, i)))).length;
  const table = {};
  for (const c of CASE_IDS) for (const i of ITEMS) {
    const b = beforeScreens.filter((s) => s.case === c); const a = afterScreens.filter((s) => s.case === c);
    table[`${c} ${i}`] = {before: {fail: count(b, i), measured: b.filter((s) => s.status[i] !== 'missing').length, missing: b.length - b.filter((s) => s.status[i] !== 'missing').length},
      after: {fail: count(a, i), measured: a.filter((s) => s.status[i] !== 'missing').length, missing: a.length - a.filter((s) => s.status[i] !== 'missing').length, valueMissing: a.filter((s) => valueMissing(s, i)).length}};
  }
  const sum = (screens, worst) => TARGET.reduce((n, i) => n + count(screens, i, null, worst), 0);
  const targetBefore = sum(beforeScreens, false);
  const improved = {measuredOnly: sum(afterScreens, false) <= 1, worstCase: sum(afterScreens, true) <= 1, targetBefore, targetAfter: sum(afterScreens, false), targetAfterWorst: sum(afterScreens, true)};
  const harmItems = (worst) => CASE_IDS.flatMap((c) => ITEMS.filter((i) => count(afterScreens, i, c, worst) > count(beforeScreens, i, c, false)).map((i) => `${c} ${i}`));
  const harm = {measuredOnly: harmItems(false), worstCase: harmItems(true), cost: extra.costHarm ?? []};
  // a target item that is measured on fewer screens than before could lose fails by not being measured (e.g. no
  // lang=ja or no body text): undetermined, whatever the kind of missing (plan.md 4)
  const measured = (screens, i, c) => screens.filter((s) => s.case === c && s.status[i] !== 'missing').length;
  const measuredDecrease = CASE_IDS.flatMap((c) => ITEMS.filter((i) => measured(afterScreens, i, c) < measured(beforeScreens, i, c)).map((i) => `${c} ${i}`));
  const blockers = [...(extra.blockers ?? []), ...measuredDecrease.filter((k) => TARGET.includes(k.split(' ')[1])).map((k) => `${k}: fewer measured screens than before`)];
  let conclusion;
  if (harm.measuredOnly.length || harm.cost.length || !improved.measuredOnly) conclusion = blockers.length ? '未判定' : '不採用';
  else if (improved.worstCase && !harm.worstCase.length && !blockers.length) conclusion = '採用';
  else conclusion = '未判定';
  return {table, improved, harm, measuredDecrease, blockers, conclusion};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a1, a2] = process.argv.slice(2);
  if (mode === 'baseline') {
    checkImage();
    writePages(path.resolve(a1), before().map((s) => { const [caseId, trial] = s.key.split('/'); const {html, extra} = pageFiles(caseId, trial); return {caseId, trial, html, extra}; }));
  } else if (mode === 'measure') {
    checkImage();
    const runsRoot = path.resolve(a1); const {sel, failed} = selectedTrials(runsRoot);
    for (const f of failed) console.log('failed generation (replaced):', f);
    const list = CASE_IDS.flatMap((c) => sel[c].map((trial) => { const p = newPageFiles(runsRoot, c, trial); for (const n of p.notes) console.log(`${c}/${trial} ${n}`); return {caseId: c, trial, ...p}; }));
    writePages(path.resolve(a2), list);
  } else if (mode === 'check-baseline') {
    // the 9 condition-A screens measured again through this adapter must give the published #1903 values
    const res = aggregate(JSON.parse(fs.readFileSync(path.resolve(a1), 'utf8')));
    const want = before(); const bad = [];
    for (const w of want) {
      const g = res.screens.find((s) => s.key === w.key);
      if (!g) { bad.push(`${w.key}: no record`); continue; }
      for (const k of ['status', 'chance', 'oneWidth', 'missingReasons', 'wide', 'narrow']) if (JSON.stringify(g[k]) !== JSON.stringify(w[k])) bad.push(`${w.key} ${k} differs`);
    }
    if (res.screens.length !== want.length) bad.push(`${res.screens.length} screens (expected ${want.length})`);
    for (const b of bad) console.log('MISMATCH', b);
    console.log(bad.length ? `baseline check: ${bad.length} mismatches` : `baseline check: the ${want.length} condition-A screens equal 1903 results/measurements.json`);
    if (bad.length) process.exitCode = 1;
  } else if (mode === 'compare') {
    const rawPath = path.resolve(a1); const runsRoot = path.resolve(a2);
    const rawBytes = fs.readFileSync(rawPath); const res = aggregate(JSON.parse(rawBytes.toString('utf8')));
    const {sel, failed, ignored} = selectedTrials(runsRoot);
    const blockers = [];
    // the raw output must be the measurement of exactly these pages: page-sha256.json next to it equals the fixtures now
    const pageSha = JSON.parse(fs.readFileSync(path.join(path.dirname(rawPath), 'page-sha256.json'), 'utf8'));
    const pages = CASE_IDS.flatMap((c) => sel[c].map((t) => ({c, t, ...newPageFiles(runsRoot, c, t)})));
    const nowSha = Object.fromEntries(pages.flatMap((p) => [[`${p.c}/${p.t}/index.html`, sha(p.html)], ...Object.entries(p.extra).map(([n, b]) => [`${p.c}/${p.t}/${n}`, sha(b)])]));
    if (JSON.stringify(Object.entries(nowSha).sort()) !== JSON.stringify(Object.entries(pageSha).sort())) { console.error('refused: raw.json was not measured from these runs (page-sha256.json differs)'); process.exit(1); }
    for (const p of pages) if (p.missingRefs.length) blockers.push(`${p.c}/${p.t}: the HTML refers to local files not measured (${p.missingRefs.join(', ')})`);
    if (opt('--source-commit') == null || opt('--asc-copy') == null) blockers.push('--source-commit and --asc-copy are required to record the ASC that generated the screens');
    const asc = opt('--asc-copy') ? {sourceCommit: opt('--source-commit'), skillsTree: spawnSync('git', ['rev-parse', `${opt('--source-commit')}:skills`], {cwd: HERE, encoding: 'utf8'}).stdout.trim() || null,
      patchedContractsAndUiSha256: sha(fs.readFileSync(path.join(path.resolve(opt('--asc-copy')), 'skills/project-foundation/references/contracts-and-ui.md'))),
      patchSha256: sha(fs.readFileSync(path.join(HERE, 'candidate/contracts-and-ui.patch')))} : null;
    // what the model was actually given: every selected trial's fixture/.claude/skills (not only the operator's argument)
    const copySkills = asc ? treeHash(path.join(path.resolve(opt('--asc-copy')), 'skills')) : null;
    if (asc) asc.copySkillsHash = copySkills;
    for (const p of pages) {
      if (p.candidateSha !== CANDIDATE_SHA) blockers.push(`${p.c}/${p.t}: the fixture's contracts-and-ui.md is not the candidate (${p.candidateSha})`);
      if (copySkills && p.skillsHash !== copySkills) blockers.push(`${p.c}/${p.t}: the fixture's .claude/skills differs from the ASC copy's skills/`);
      if (p.changedCaseFiles.length) blockers.push(`${p.c}/${p.t}: the model changed the design system files ${p.changedCaseFiles.join(', ')} (plan.md 3)`);
    }
    // plan.md 3: a generation stopped at the per-run budget may be the candidate's cost; it is not hidden by its replacement
    for (const f of failed.filter((x) => x.budget)) blockers.push(`${f.key}: stopped at the per-run budget (${f.subtype})`);
    // plan.md 5 of #1903 / 1 here: an item made undetermined for a reason of the tool, given by the operator
    for (const u of process.argv.flatMap((a, i) => (a === '--undetermined-item' ? [process.argv[i + 1]] : []))) blockers.push(`item undetermined: ${u}`);
    if (asc && asc.patchedContractsAndUiSha256 !== CANDIDATE_SHA) blockers.push(`the generating copy's contracts-and-ui.md is not the candidate (${asc.patchedContractsAndUiSha256})`);
    const want = new Set(CASE_IDS.flatMap((c) => sel[c].map((t) => `${c}/${t}`)));
    for (const c of CASE_IDS) if (sel[c].length !== 3) blockers.push(`${c}: ${sel[c].length} successful trials (3 required; a failure without its replacement, or a stop at the cost cap)`);
    if (failed.length >= 2) blockers.push(`${failed.length} failed generations (plan.md 3: 2 or more makes the result undetermined)`);
    const after = res.screens.filter((s) => want.has(s.key));
    if (after.length !== want.size) blockers.push(`${after.length} measured screens for ${want.size} selected trials`);
    // generation records (run-gen.mjs meta.json): model identity, cost against #1804 condition A (plan.md 4)
    const gen = JSON.parse(fs.readFileSync(path.join(EVIDENCE, '1804-design-judgment/results/gen-runs.json'), 'utf8')).runs.filter((r) => r.condition === 'A');
    const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
    const runs = CASE_IDS.flatMap((c) => fs.existsSync(path.join(runsRoot, c)) ? fs.readdirSync(path.join(runsRoot, c)).filter((t) => /^A-r\d+$/.test(t) && fs.existsSync(path.join(runsRoot, c, t, 'meta.json'))).map((t) => ({c, t, m: JSON.parse(fs.readFileSync(path.join(runsRoot, c, t, 'meta.json'), 'utf8'))})) : []);
    const models = [...new Set(runs.filter((r) => sel[r.c].includes(r.t)).map((r) => r.m.initModel))];
    if (models.some((m) => m !== 'claude-sonnet-5-5')) blockers.push(`generation model ${models.join(', ')} (plan.md 3 fixes claude-sonnet-5-5)`);
    const cost = {}; const costHarm = [];
    for (const c of CASE_IDS) {
      const b = median(gen.filter((r) => r.case === c).map((r) => r.costUsd)); const a = median(runs.filter((r) => r.c === c && sel[c].includes(r.t)).map((r) => r.m.costUsd));
      cost[c] = {beforeMedianUsd: b, afterMedianUsd: a};
      if (a != null && b != null && a > 1.5 * b) costHarm.push(`${c} cost median ${a.toFixed(3)} > 1.5 x ${b.toFixed(3)}`);
    }
    const totalUsd = runs.reduce((s, r) => s + (r.m.costUsd ?? 0), 0);
    const j = judge(before(), after, {blockers, costHarm});
    for (const [k, v] of Object.entries(j.table)) console.log(k.padEnd(22), `before fail ${v.before.fail}/${v.before.measured}`, `after fail ${v.after.fail}/${v.after.measured} missing ${v.after.missing} (value ${v.after.valueMissing})`);
    console.log(JSON.stringify({improved: j.improved, harm: j.harm, measuredDecrease: j.measuredDecrease, blockers: j.blockers, conclusion: j.conclusion, failed, ignored, cost, totalUsd}, null, 1));
    if (process.argv.includes('--write')) {
      const values = (s) => Object.fromEntries(ITEMS.concat(['W1', 'W2']).map((i) => [i, {status: s.status?.[i], wide: s.wide[i], narrow: s.narrow[i]}]));
      const out = {schema: 'asc-1933-comparison/v1', issue: 1933, plan: 'plan.md', image: IMAGE_ID, chromium: JSON.parse(rawBytes).chromium,
        rawSha256: sha(rawBytes), before: '1903 results/measurements.json (condition A)', selected: sel, failedGenerations: failed, ignoredTrials: ignored, asc, pageSha256: pageSha,
        pageFiles: pages.map((p) => ({key: `${p.c}/${p.t}`, newFiles: p.newFiles, missingRefs: p.missingRefs, notes: p.notes})),
        generation: runs.map((r) => ({key: `${r.c}/${r.t}`, initModel: r.m.initModel, exit: r.m.exit, subtype: r.m.resultSubtype, costUsd: r.m.costUsd, wallMs: r.m.wallMs, numTurns: r.m.numTurns,
          outputTokens: r.m.usage?.output_tokens ?? null, skillCalls: r.m.skillCalls, skillFileReads: r.m.skillFileReads})),
        cost, totalUsd, ...j, screens: after.map((s) => ({key: s.key, case: s.case, status: s.status, missingReasons: s.missingReasons, oneWidth: s.oneWidth, values: values(s)}))};
      fs.mkdirSync(path.join(HERE, 'results'), {recursive: true});
      fs.writeFileSync(path.join(HERE, 'results/comparison.json'), JSON.stringify(out, null, 1) + '\n');
      console.log('wrote results/comparison.json');
    }
  } else { console.error('usage: measure-after.mjs baseline|check-baseline|measure|compare ...'); process.exit(2); }
}
