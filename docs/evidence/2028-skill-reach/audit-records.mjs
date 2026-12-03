// #2028 criterion 1: stage-by-stage reach of the ASC guidance, from the published trial records (runs.json) only.
// No model call, no network. Reads docs/evidence/**/runs.json of the working tree and, through `git show`, the records of
// the unmerged branches named in EXTRA. Writes records-trials.csv (one row per trial) and records-summary.json.
// Stages (null = 未測定: the record has no field for it; never counted as 0):
//   a  the `asc` Skill was called (Skill tool)
//   b  the ASC body (…/skills/asc/SKILL.md, not the Claude Code entry) was read
//   b2 a or b (the body or the entry reached the session by any route)
//   c  an applicable ASC reference was read (applicability: the case's own `references`, or the judgement in IMPL below)
//   d  `start` was run (report.commands.start / overhead.steps.start)
//   d2 the read the `start` output points to was done (expectReads of the cases that expect `start`)
// Usage: node audit-records.mjs <repo-root>
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(process.argv[2] ?? '.');
const here = path.dirname(fileURLToPath(import.meta.url));
const EXTRA = [
  {branch: 'test/1973-artifact-source-stage2', commit: 'e50c1c8a9', file: 'docs/evidence/1973-artifact-source-stage2/config/results/runs.json'},
  {branch: 'test/1964-evaluator-phase2', commit: 'f3b61c54c', file: 'docs/evidence/1964-evaluator-phase2/config/results/runs.json'},
];
// Evaluations whose task changes files (implementation), so SKILL.md「実装・検証を進める場合は[実装と検証の実行](references/
// implementation.md#…)を読む」applies to every trial; the judgement and its basis are in README.md「段(c)の当てはまり」.
const IMPL = {
  '1973-artifact-source-stage2': 'implementation.md',
  '1964-evaluator-phase2': 'implementation.md',
  '1888-frontend-tool-selection': 'implementation.md',
  '1976-ui-dependencies-choice': 'implementation.md',
  '1876-motion-eval': 'implementation.md',
  '1891-graphic-eval': 'implementation.md',
  '1892-motion-video-eval': 'implementation.md',
};
// Conditions without ASC (the control of the evaluation): left out of the stage rates (README「対象外の条件」).
const NO_ASC = {'1784-skill-diet': ['A'], '1932-asc-overhead': ['O'], '1965-asc-overhead-cut': ['O']};
// Negative cases that the record marks neither with kind nor with a neg- name (README of the evaluation).
const NEGATIVE = {'1784-skill-diet': ['K5']};
// The read trigger of each evaluation (README「配置と起動の条件」): resolved conditions.json adopt, or the record's own
// description for the evaluations before the shared harness. Default: claude-md.
const NO_TRIGGER = ['1783-skill-coexistence', '1784-skill-diet', '1801-small-context-descriptions', '1817-skill-application', '1932-asc-overhead', '1965-asc-overhead-cut', '1973-artifact-source-stage2'];
const triggerOf = (ev, cond) => (ev === '1783-skill-coexistence' && cond === 'F' ? 'system-prompt' : NO_TRIGGER.includes(ev) ? 'none' : 'claude-md');
// Evaluations without an ASC expectation (they measured another Skill); their asc calls are reported apart.
const NO_EXPECT = ['1880-frontend-main-run'];
const REPORT_IMPL_KEYS = ['implementation', 'implementation-reference'];

const isAsc = (s) => s === 'asc' || String(s).endsWith(':asc');
const evalOf = (f) => f.replace(/^docs\/evidence\//, '').split('/')[0];
const subOf = (f) => f.replace(/^docs\/evidence\//, '').replace(/\/(config\/)?results\/(rescored\/)?runs\.json$|\/runs\.json$/, '').replace(/\/config$/, '');
const rowsOf = (j) => Array.isArray(j) ? j : Array.isArray(j.runs) ? j.runs : Array.isArray(j.rows) ? j.rows : null;

function stage(r, ev) {
  const o = {a: null, b: null, b2: null, c: null, cRefs: null, cImpl: null, d: null, d2: null};
  // a
  if (Array.isArray(r.skills)) o.a = r.skills.some(isAsc);
  else if (Array.isArray(r.skillCalls)) o.a = r.skillCalls.some(isAsc);
  else if (Array.isArray(r.trace)) o.a = r.trace.some((t) => t.name === 'Skill' && isAsc(t.target));
  else if ('skillAsc1' in r) o.a = Boolean(r.skillAsc1 || r.skillAsc2);
  // b
  if (Array.isArray(r.ascBodies)) o.b = r.ascBodies.includes('asc');
  else if (Array.isArray(r.trace)) o.b = r.trace.some((t) => t.name === 'Read' && /(^|\/)\.agent-skill-chain\/(managed-runtime\/)?skills\/asc\/SKILL\.md$/.test(String(t.target)));
  else if ('bodyRead1' in r) o.b = Boolean(r.bodyRead1 || r.bodyRead2 || r.bodyReadBash1 || r.bodyReadBash2);
  if (o.a !== null || o.b !== null) o.b2 = Boolean(o.a || o.b || (Array.isArray(r.ascEntries) && r.ascEntries.includes('asc')));
  // c
  const own = Array.isArray(r.references) && r.references.length ? r.references : null;
  const impl = IMPL[ev] ?? null;
  const readRefs = Array.isArray(r.ascReferencesRead) ? r.ascReferencesRead : null;
  // c: the case's own ASC references (the evaluation's definition of the applicable reference)
  if (own && r.expect === 'asc' && readRefs) { o.cRefs = own; o.c = own.some((x) => readRefs.includes(x)); }
  // cImpl: implementation.md in an implementation task (the judgement of README)
  if (impl) {
    const rep = r.report?.reads ?? {};
    const key = REPORT_IMPL_KEYS.find((k) => k in rep);
    if (readRefs) o.cImpl = readRefs.includes(impl) || (key ? Boolean(rep[key]) : false);
    else if (key) o.cImpl = Boolean(rep[key]);
  }
  // d
  const st = r.report?.commands?.start;
  if (st) o.d = Boolean(st.attempted);
  else if (r.overhead?.steps && 'start' in r.overhead.steps) o.d = Boolean(r.overhead.steps.start && (r.overhead.steps.start.messages ?? 0) > 0);
  if (r.expectCommands?.start !== undefined && r.expectReadsAll !== undefined) o.d2 = Boolean(r.expectReadsAll);
  return o;
}

const files = execFileSync('git', ['ls-files', 'docs/evidence'], {cwd: root, encoding: 'utf8'}).split('\n').filter((f) => /(^|\/)runs\.json$/.test(f));
// The records on main are read from the working tree; the source commit is the merge base with origin/main (the base of
// the branch), so a re-run on the branch names the same commit as long as no record under docs/evidence/ changed.
const mainCommit = execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], {cwd: root, encoding: 'utf8'}).trim().slice(0, 9);
const sources = [
  ...files.map((f) => ({file: f, branch: 'main', commit: mainCommit, text: () => fs.readFileSync(path.join(root, f), 'utf8')})),
  ...EXTRA.map((e) => ({...e, text: () => execFileSync('git', ['show', `${e.commit}:${e.file}`], {cwd: root, encoding: 'utf8', maxBuffer: 1 << 28})})),
];
const trials = [];
const summary = [];
for (const s of sources) {
  const j = JSON.parse(s.text());
  const rows = rowsOf(j);
  const ev = evalOf(s.file);
  if (!rows) { summary.push({eval: subOf(s.file), source: `${s.branch}@${s.commit}:${s.file}`, n: Object.keys(j).length, note: 'no per-trial rows with stage fields (keyed object)'}); continue; }
  const counted = rows.filter((r) => r.counted !== false && !r.failure && !(NO_ASC[ev] ?? []).includes(r.condition ?? r.cond));
  const out = counted.map((r) => ({eval: subOf(s.file), condition: r.condition ?? r.cond ?? null, case: r.case ?? r.caseId ?? null, run: r.run ?? r.rep ?? null,
    expect: r.expect ?? null, kind: r.kind ?? (/^neg-/.test(String(r.case ?? r.caseId ?? '')) || (NEGATIVE[ev] ?? []).includes(r.case ?? r.caseId) ? 'negative' : null), model: r.model ?? r.initModel ?? null, toolSearchInInit: Array.isArray(r.initTools) ? r.initTools.includes('ToolSearch') : null,
    skillInInit: Array.isArray(r.initTools) ? r.initTools.includes('Skill') : null, ...stage(r, ev)}));
  trials.push(...out.map((t) => ({...t, source: `${s.branch}@${s.commit}:${s.file}`})));
  const agg = (rs, k) => { const m = rs.filter((t) => t[k] !== null); return m.length ? {yes: m.filter((t) => t[k]).length, n: m.length} : '未測定'; };
  const should = out.filter((t) => t.kind !== 'negative' && (t.expect === 'asc' || (t.expect === null && !NO_EXPECT.includes(ev))));
  const other = out.filter((t) => t.kind === 'negative' || (t.expect !== null && t.expect !== 'asc'));
  summary.push({eval: subOf(s.file), source: `${s.branch}@${s.commit}:${s.file}`, n: rows.length, counted: counted.length,
    models: [...new Set(out.map((t) => t.model).filter(Boolean))], toolSearchInInit: agg(out, 'toolSearchInInit'),
    expectAsc: {n: should.length, a: agg(should, 'a'), b: agg(should, 'b'), b2: agg(should, 'b2'), c: agg(should, 'c'), cImpl: agg(should, 'cImpl'), d: agg(should, 'd'), d2: agg(should, 'd2')},
    expectOther: {n: other.length, a: agg(other, 'a'), b: agg(other, 'b'), b2: agg(other, 'b2')},
    byCondition: Object.fromEntries([...new Set(should.map((t) => t.condition))].map((c) => { const rs = should.filter((t) => t.condition === c); return [c, Object.fromEntries(['a', 'b', 'b2', 'c', 'cImpl', 'd', 'd2'].map((k) => [k, agg(rs, k)]).concat([['n', rs.length]]))]; }))});
}
// One line per trial: 1 = yes, 0 = no, - = 未測定 (sources: records-summary.json).
const v = (x) => (x === null || x === undefined ? '-' : x ? '1' : '0');
fs.writeFileSync(path.join(here, 'records-trials.csv'), ['eval,condition,case,run,expect,a,b,b2,c,cImpl,d,d2',
  ...trials.map((t) => [t.eval, t.condition, t.case, t.run, t.expect ?? (t.kind === 'negative' ? 'negative' : ''), v(t.a), v(t.b), v(t.b2), v(t.c), v(t.cImpl), v(t.d), v(t.d2)].join(','))].join('\n') + '\n');
// Totals by read trigger over the trials that should use ASC (the README table「読む契機ごとの合計」).
const byTrigger = {};
for (const t of trials) {
  const ev = t.eval.split('/')[0];
  if (t.kind === 'negative' || NO_EXPECT.includes(ev) || !(t.expect === 'asc' || t.expect === null)) continue;
  const g = (byTrigger[triggerOf(ev, t.condition)] ??= {});
  for (const k of ['a', 'b2', 'c', 'cImpl', 'd', 'd2']) { if (t[k] === null) continue; g[k] ??= {yes: 0, n: 0}; g[k].n++; if (t[k]) g[k].yes++; }
}
fs.writeFileSync(path.join(here, 'records-summary.json'), JSON.stringify({byTrigger, evaluations: summary}, null, 1) + '\n');
console.log(JSON.stringify(summary.map((x) => [x.eval, x.counted ?? x.n, x.expectAsc ? Object.fromEntries(Object.entries(x.expectAsc).map(([k, v]) => [k, typeof v === 'object' ? `${v.yes}/${v.n}` : v])) : x.note, x.expectOther ? `other n=${x.expectOther.n} a=${JSON.stringify(x.expectOther.a)}` : '', `TS=${JSON.stringify(x.toolSearchInInit)}`])));
