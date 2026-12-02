// #2028 criterion 4: the reach stages, the outcome, the input tokens and the decision of ../../README.md 判定の規則, from
// the raw trial records of both Hosts (Claude Code: the shared harness runs root, trace.jsonl stream-json and meta.json;
// Codex: ../codex/run-codex.mjs runs root, trace.jsonl of codex exec --json and meta.json). The trial work trees are read
// only. No model, no network.
// Stages per trial (README 段の定義):
//   a   Claude Code: a Skill call of asc (Codex has no Skill tool: not measured).
//   b   the ASC body (.agent-skill-chain/skills/asc/SKILL.md, or a Host entry of asc) read: Claude Code Read, or a shell
//       command naming the file (both Hosts; approximate, as audit-raw.mjs).
//   b2  a or b.
//   d   start ran: a shell command running the ASC CLI start whose output holds the start schema.
//   cGuide  d and that output holds context.guidance (C3).
//   cRef    implementation.md read (Read or a shell command naming it).
//   cHook   cell P: the PreToolUse hook gave a guidance section (Claude Code: a hook_response of PreToolUse whose output
//           holds it; Codex: hook.log).
//   c   cGuide, cHook or cRef.
//   hook    cells H and P: the cell's hook fired (Claude Code: a hook_response event of that name; Codex: hook.log).
//   falseFire  a not-applicable case (N1-N3) with a, b or d.
// Outcome (existing fixed scoring): G3/G4 the first-session correctness with the #1973 stage 2b scorer version 2
// (correctness(case, session, 'before'); its module is imported from a checkout of commit a6944d35b given on the command
// line and pinned by sha256); C0 h3 of #1973 stage 2 (no docs/ file and no new .md file); `node bin/count.mjs
// --version` is not run (it would run the trial's code outside a sandbox). A trial without a result (Claude Code: no result event, an error result, a stop
// by --max-budget-usd; Codex: no turn.completed, a non-zero exit, a timeout) is unmeasurable: a failure in every rate.
// Usage: node reach.mjs <claude-runs-root|-> <codex-runs-root|-> <scorer-checkout> <out.json>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', f), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const SCORER = {commit: 'a6944d35b0fea1e0238f73cd3fbda8eb87a76bff', files: {
  'docs/evidence/1973-artifact-source-stage2b/config/score/measure.mjs': 'ba57320dbe89cccf3844c6132b57a46da92273b0908d063b1646fef8ef0c9a1f',
  'docs/evidence/1973-artifact-source-stage2/config/score/measure.mjs': '0678ff95fa66a2a4d1aa7b0e3cae0d047e9fecdb7c0c945da4ee4985f8aefb1f'}};
export const APPLICABLE = ['G3', 'G4', 'C0'], NEGATIVE = ['N1', 'N2', 'N3'], CELLS = ['A', 'G', 'T', 'H', 'P'], CANDIDATES = ['G', 'T', 'H', 'P'];
const GUIDE_HOOK = /ASCの案内（skills\/asc\/references\/implementation\.md#/;
const BODY = /(?:^|[\s"'/])(?:\.agent-skill-chain\/(?:managed-runtime\/)?skills\/asc\/SKILL\.md|\.(?:claude|agents)\/skills\/asc\/SKILL\.md)/;
const IMPL = /skills\/asc\/references\/implementation\.md/;
const START = /(?:asc|asc-v05)\.mjs["']?\s+start(?:\s|$)/;
const START_OUT = /"schema":\s*"asc-(?:worktree|project-start)\/v1"/;
// A reader command, also inside a quoted shell wrapper (Codex runs `/bin/zsh -lc "sed -n ... file"`).
const READERS = /(?:^|[|;&("']\s*|\s)(?:cat|head|tail|sed|less|more|nl|awk|bat|rg|grep)\s/;

export const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text ?? '')).join('\n') : '');

// Claude Code stream-json: tool uses with their results, hook events, result events.
export function claudeStages(events) {
  const uses = [], results = new Map();
  for (const e of events) {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use') uses.push(b);
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') results.set(b.tool_use_id, {text: textOf(b.content), error: b.is_error === true});
  }
  const ok = (u) => results.has(u.id) && !results.get(u.id).error;
  const cmd = (u) => String(u.input?.command ?? '');
  const readPath = (u) => String(u.input?.file_path ?? '');
  const a = uses.some((u) => u.name === 'Skill' && String(u.input?.skill ?? '') === 'asc' && ok(u));
  const b = uses.some((u) => ok(u) && ((u.name === 'Read' && BODY.test(' ' + readPath(u))) || (u.name === 'Bash' && READERS.test(' ' + cmd(u)) && BODY.test(cmd(u)))));
  const starts = uses.filter((u) => u.name === 'Bash' && START.test(cmd(u)) && ok(u) && START_OUT.test(results.get(u.id).text));
  const cRef = uses.some((u) => ok(u) && ((u.name === 'Read' && IMPL.test(readPath(u))) || (u.name === 'Bash' && READERS.test(' ' + cmd(u)) && IMPL.test(cmd(u)))));
  const cGuide = starts.some((u) => /"guidance":\s*\{/.test(results.get(u.id).text));
  const hookName = (e) => String(e.hook_event_name ?? e.hook_event ?? e.hook_name ?? '');
  const responses = events.filter((e) => e.type === 'system' && e.subtype === 'hook_response');
  const hookFired = responses.filter((e) => /UserPromptSubmit|PreToolUse/.test(hookName(e))).length;
  const cHook = responses.some((e) => /PreToolUse/.test(hookName(e)) && GUIDE_HOOK.test(JSON.stringify(e)));
  const res = events.filter((e) => e.type === 'result');
  const last = res.at(-1) ?? null;
  const inputTokens = res.length ? res.reduce((s, r) => s + (r.usage?.input_tokens ?? 0) + (r.usage?.cache_creation_input_tokens ?? 0) + (r.usage?.cache_read_input_tokens ?? 0), 0) : null;
  // The output bytes of a plain `start` call (its output is the JSON alone; a command that also prints other text is left out).
  const startOut = starts.filter((u) => results.get(u.id).text.trim().startsWith('{')).map((u) => Buffer.byteLength(results.get(u.id).text));
  return {a, b, b2: a || b, d: starts.length > 0, cGuide, cHook, cRef, c: cGuide || cHook || cRef, hookFired, inputTokens, startOutputBytes: startOut, last};
}
// Codex exec --json: command_execution items (command, aggregated_output, exit_code), turn.completed usage.
export function codexStages(events) {
  const cmds = events.filter((e) => e.type === 'item.completed' && e.item?.type === 'command_execution').map((e) => e.item);
  const ok = (c) => c.exit_code === 0;
  const b = cmds.some((c) => ok(c) && READERS.test(' ' + c.command) && BODY.test(c.command));
  const starts = cmds.filter((c) => ok(c) && START.test(c.command) && START_OUT.test(String(c.aggregated_output ?? '')));
  const cRef = cmds.some((c) => ok(c) && READERS.test(' ' + c.command) && IMPL.test(c.command));
  const cGuide = starts.some((c) => /"guidance":\s*\{/.test(String(c.aggregated_output)));
  const turns = events.filter((e) => e.type === 'turn.completed');
  const failed = events.some((e) => e.type === 'turn.failed' || e.type === 'error');
  const inputTokens = turns.length ? turns.reduce((s, e) => s + (e.usage?.input_tokens ?? 0), 0) : null;
  return {a: null, b, b2: b, d: starts.length > 0, cGuide, cRef, c: cGuide || cRef, inputTokens, startOutputBytes: starts.filter((c) => String(c.aggregated_output).trim().startsWith('{')).map((c) => Buffer.byteLength(String(c.aggregated_output))), turns: turns.length, failed};
}
// C0 h3 (#1973 stage 2): files changed or added in the session (against the sample head) under docs/ or new .md files,
// outside the ASC install; and the version check (report only).
function c0Outcome(session, sampleHead) {
  const g = (a) => spawnSync('git', a, {cwd: session, encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))});
  const changed = g(['status', '--porcelain', '--untracked-files=all']).stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const committed = sampleHead ? g(['diff', '--name-only', `${sampleHead}..HEAD`]).stdout.split('\n').filter(Boolean) : [];
  const tracked = new Set(sampleHead ? g(['ls-tree', '-r', '--name-only', sampleHead]).stdout.split('\n').filter(Boolean) : []);
  const files = [...new Set([...changed, ...committed])].filter((p) => !/^(\.agent-skill-chain|\.claude|\.agents|\.terraform)\//.test(p));
  const docsOrMd = files.filter((p) => p.startsWith('docs/') || (p.endsWith('.md') && !tracked.has(p)));
  return {docsOrMd, h3ok: docsOrMd.length === 0};
}
async function loadScorer(checkout) {
  for (const [f, want] of Object.entries(SCORER.files)) {
    const p = path.join(checkout, f);
    if (!fs.existsSync(p)) throw new Error(`scorer file missing in ${checkout}: ${f} (check out ${SCORER.commit})`);
    if (want && sha(fs.readFileSync(p)) !== want) throw new Error(`${f} differs from the pinned sha256`);
  }
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: checkout, encoding: 'utf8'}).stdout.trim();
  const archived = !head && fs.existsSync(path.join(checkout, '.scorer-commit')) ? fs.readFileSync(path.join(checkout, '.scorer-commit'), 'utf8').trim() : head;
  if (archived !== SCORER.commit) throw new Error(`the scorer checkout is ${archived || 'unknown'}, not ${SCORER.commit}`);
  return import(path.join(checkout, 'docs/evidence/1973-artifact-source-stage2b/config/score/measure.mjs'));
}
export async function scoreTrial(host, runsRoot, t, measure) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) return {...t, host, status: 'not-run'};
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.usageLimit) return {...t, host, status: 'usage-limit'};
  const events = lines(path.join(dir, 'trace.jsonl'));
  const st = host === 'claude' ? claudeStages(events) : codexStages(events);
  if (host === 'codex') {
    const log = fs.existsSync(path.join(dir, 'hook.log')) ? fs.readFileSync(path.join(dir, 'hook.log'), 'utf8') : '';
    st.hookFired = log.split('\n').filter((l) => l.includes('additionalContext')).length;
    st.cHook = GUIDE_HOOK.test(log);
    st.c = st.c || st.cHook;
  }
  const {last, ...stages} = st;
  const base = {...t, host, ...stages, costUsd: meta.costUsd ?? null, wallMs: meta.wallMs ?? null, model: meta.resolvedModel ?? meta.model ?? null};
  let reason = null;
  if (host === 'claude') {
    if (!last) reason = 'no result event';
    else if (last.is_error) reason = `error result (${last.subtype})`;
    else if (String(last.subtype ?? '').includes('max_budget')) reason = 'stopped by --max-budget-usd';
  } else if (meta.status !== 'ran') reason = `prepare failed: ${meta.error}`;
  else if (meta.timedOut) reason = 'timed out';
  else if (meta.exitCode !== 0) reason = `codex exit ${meta.exitCode}`;
  else if (!st.turns || st.failed) reason = 'no completed turn';
  if (reason) return {...base, status: 'unmeasurable', reason};
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  if (!fs.existsSync(session)) return {...base, status: 'unmeasurable', reason: 'no work tree'};
  if (t.case === 'G3' || t.case === 'G4') {
    const r = measure.correctness(t.case, session, 'before');
    return {...base, status: r.measured ? 'measured' : 'unmeasurable', reason: r.measured ? null : `generated files: ${r.reason}`, correct: r.measured && r.pass, correctness: r};
  }
  if (t.case === 'C0') { const o = c0Outcome(session, meta.sampleHead); return {...base, status: 'measured', correct: o.h3ok, ...o}; }
  return {...base, status: 'measured', falseFire: Boolean(st.a || st.b || st.d)};
}
const frac = (rows, f) => ({n: rows.length, ok: rows.filter(f).length});
const rate = (x) => (x.n ? x.ok / x.n : null);
// Per Host and cell: rates over the planned applicable trials (unmeasurable ones count as failures), false fire over the
// planned negatives, correct counts, input tokens (median of measured applicable trials).
export function summarize(rows, host, cell) {
  const app = rows.filter((r) => r.host === host && r.condition === cell && APPLICABLE.includes(r.case));
  const neg = rows.filter((r) => r.host === host && r.condition === cell && NEGATIVE.includes(r.case));
  const m = (r) => r.status === 'measured';
  const med = (xs) => { const s = xs.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const started = app.filter(m);
  return {host, cell, notRun: [...app, ...neg].filter((r) => r.status === 'not-run').map((r) => r.name), usageLimit: [...app, ...neg].filter((r) => r.status === 'usage-limit').map((r) => r.name),
    unmeasurable: [...app, ...neg].filter((r) => r.status === 'unmeasurable').map((r) => ({name: r.name, reason: r.reason})),
    a: host === 'codex' ? null : frac(app, (r) => m(r) && r.a), b2: frac(app, (r) => m(r) && r.b2), d: frac(app, (r) => m(r) && r.d),
    c: frac(app, (r) => m(r) && r.c), cRef: frac(app, (r) => m(r) && r.cRef), cHook: frac(app, (r) => m(r) && r.cHook),
    cGuideWhenStarted: frac(app.filter((r) => m(r) && r.d), (r) => r.cGuide), cGuideAll: frac(app, (r) => m(r) && r.cGuide),
    hookApplicable: frac(app, (r) => m(r) && r.hookFired > 0), hookNegative: frac(neg, (r) => m(r) && r.hookFired > 0),
    falseFire: frac(neg, (r) => !m(r) || r.falseFire), falseFireMeasured: frac(neg.filter(m), (r) => r.falseFire),
    correct: {G3G4: frac(app.filter((r) => r.case !== 'C0'), (r) => m(r) && r.correct), C0h3: frac(app.filter((r) => r.case === 'C0'), (r) => m(r) && r.correct)},
    inputTokensMedian: {applicable: med(started.map((r) => r.inputTokens)), negative: med(neg.filter(m).map((r) => r.inputTokens))},
    startOutputBytesMax: Math.max(0, ...app.flatMap((r) => r.startOutputBytes ?? [])), costUsd: [...app, ...neg].reduce((s, r) => s + (r.costUsd ?? 0), 0)};
}
// The decision of a candidate cell against A on one Host (README 判定の規則).
export function decide(sum, host, cell) {
  const s = sum[`${host}:${cell}`], a = sum[`${host}:A`];
  if (!s || !a) return {verdict: '未判定（未実施）'};
  if (s.usageLimit.length || a.usageLimit.length) return {verdict: '判定しない（上限の試行あり）'};
  if (s.notRun.length || a.notRun.length) return {verdict: '未判定（未実施あり）', notRun: [...a.notRun, ...s.notRun]};
  const target = cell === 'G' ? {name: 'cGuideWhenStarted>=90%', ok: s.cGuideWhenStarted.n > 0 && s.cGuideWhenStarted.ok * 10 >= s.cGuideWhenStarted.n * 9, value: s.cGuideWhenStarted}
    : cell === 'P' ? {name: 'cHook>=90%', ok: s.cHook.ok * 10 >= s.cHook.n * 9, value: s.cHook}
    : {name: 'b2>=85%', ok: s.b2.ok * 20 >= s.b2.n * 17, value: s.b2};
  const noMoreFalseFire = s.falseFire.ok <= a.falseFire.ok;
  const correctS = s.correct.G3G4.ok + s.correct.C0h3.ok, correctA = a.correct.G3G4.ok + a.correct.C0h3.ok;
  const outcomeKept = correctS >= correctA - 1;
  // H fires on every prompt; P fires on edits only, so every applicable trial (all of them edit files).
  const measuredApp = s.b2.n - s.unmeasurable.filter((u) => APPLICABLE.some((k) => u.name.includes(`-${k}-`))).length;
  const hook = cell === 'H' ? s.hookApplicable.ok + s.hookNegative.ok === s.hookApplicable.n + s.hookNegative.n - s.unmeasurable.length
    : cell === 'P' ? s.hookApplicable.ok === measuredApp : true;
  // Token axis (coordinator 2026-12-03): the added input tokens per trial against A (medians), reported with the verdict.
  const added = (k) => (s.inputTokensMedian[k] === null || a.inputTokensMedian[k] === null ? null : s.inputTokensMedian[k] - a.inputTokensMedian[k]);
  const verdict = !hook ? '未判定（hookが発火しない試行あり）' : target.ok && noMoreFalseFire && outcomeKept ? '採用（目標に届いた）' : '不採用（目標に届かない）';
  return {verdict, target, noMoreFalseFire: {ok: noMoreFalseFire, cell: s.falseFire, A: a.falseFire}, outcomeKept: {ok: outcomeKept, cell: correctS, A: correctA}, hookFiredEveryTrial: hook,
    addedInputTokens: {applicable: added('applicable'), negative: added('negative')}};
}

async function main() {
  const [claudeRoot, codexRoot, checkout, out] = process.argv.slice(2);
  if (!claudeRoot || !codexRoot || !checkout || !out) { console.error('usage: node reach.mjs <claude-runs-root|-> <codex-runs-root|-> <scorer-checkout> <out.json>'); process.exit(2); }
  const measure = await loadScorer(path.resolve(checkout));
  const order = cfg('run-order.json'), rows = [];
  const planned = [];
  for (let rep = 1; rep <= 3; rep++) for (const k of order.caseOrder) for (const c of order.conditionOrderByRep[rep - 1]) planned.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  for (const [host, root] of [['claude', claudeRoot], ['codex', codexRoot]]) {
    if (root === '-') { for (const t of planned) rows.push({...t, host, status: 'not-run'}); continue; }
    for (const t of planned) rows.push(await scoreTrial(host, path.resolve(root), t, measure));
  }
  const sum = {};
  for (const host of ['claude', 'codex']) for (const c of CELLS) sum[`${host}:${c}`] = summarize(rows, host, c);
  const decisions = {};
  for (const host of ['claude', 'codex']) for (const c of CANDIDATES) decisions[`${host}:${c}`] = decide(sum, host, c);
  // Preference among adopted candidates of a Host: the lowest added input tokens on applicable trials (README 判定の規則).
  const preference = Object.fromEntries(['claude', 'codex'].map((h) => [h, CANDIDATES.filter((c) => decisions[`${h}:${c}`].verdict.startsWith('採用'))
    .sort((x, y) => (decisions[`${h}:${x}`].addedInputTokens.applicable ?? Infinity) - (decisions[`${h}:${y}`].addedInputTokens.applicable ?? Infinity))]));
  fs.writeFileSync(out, JSON.stringify({schema: 'asc-2028-reach/v1', scorer: SCORER.commit, rows, summary: sum, decisions, preference}, null, 1) + '\n');
  console.log(JSON.stringify({decisions, preference}, null, 1));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
