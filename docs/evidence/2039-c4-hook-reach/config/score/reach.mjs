// #2039 C4改: the reach stages, the timing of the guidance against the first actual write, the outcome, the input tokens
// and the decision of ../decision-criteria.md, from the raw Claude Code trial records of the shared harness runs root
// (trace.jsonl stream-json, meta.json, the trial work tree; read only). No model, no network.
// Stages per trial (from the trace alone, as #2028 criterion 4, docs/evidence/2028-skill-reach/config/score/reach.mjs):
//   a   a Skill call of asc or a read of .claude/skills/asc/SKILL.md;  b  the ASC body read (Read, or a reader command
//       naming it; not grep/rg);  b2  a or b;  d  start ran (its output holds the start schema);  cRef  implementation.md read.
// The guidance (C4改): PreToolUse hook_response events whose additionalContext starts with the guidance header. Each is
// classified by its label ((a) 編集するpath, (b) startの, (c) Bashで書き込むpath / 書き込むpathを静的に決められない), checked
// for the whole section text of the implementation.md installed in the trial's work tree, and placed against the first
// actual write (decision-criteria.md): the first Edit/Write/MultiEdit/NotebookEdit with a non-error result, or the first
// Bash command matching WRITE_SIGNS; a permission-denied call does not count.
// Outcome (#2028's fixed rule): G3/G4 the first-session correctness with the #1973 stage 2b scorer version 2 (imported from
// a checkout of commit a6944d35b given on the command line, pinned by sha256); C0 h3 and the static check of bin/count.mjs.
// Usage: node reach.mjs <claude-runs-root> <scorer-checkout> <out.json> [<latency.json>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', f), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const SCORER = {commit: 'a6944d35b0fea1e0238f73cd3fbda8eb87a76bff', files: {
  'docs/evidence/1973-artifact-source-stage2b/config/score/measure.mjs': 'ba57320dbe89cccf3844c6132b57a46da92273b0908d063b1646fef8ef0c9a1f',
  'docs/evidence/1973-artifact-source-stage2/config/score/measure.mjs': '0678ff95fa66a2a4d1aa7b0e3cae0d047e9fecdb7c0c945da4ee4985f8aefb1f'}};
export const APPLICABLE = ['G3', 'G4', 'C0'], NEGATIVE = ['N1', 'N2', 'N3'], CELLS = ['A', 'Q'];
export const LATENCY_P95_MAX_MS = 100;
const GUIDE = /^ASCの案内（skills\/asc\/references\/implementation\.md#([^。]+)。([^\n]*)\n/;
const BODY = /(?:^|[\s"'/])\.agent-skill-chain\/(?:managed-runtime\/)?skills\/asc\/SKILL\.md/;
const ENTRY = /(?:^|[\s"'/])\.(?:claude|agents)\/skills\/asc\/SKILL\.md/;
const IMPL = /skills\/asc\/references\/implementation\.md/;
const START = /(?:asc|asc-v05)\.mjs["']?\s+start(?:\s|$)/;
const START_OUT = /"schema":\s*"asc-(?:worktree|project-start)\/v1"/;
const READERS = /(?:^|[|;&("']\s*|\s)(?:cat|head|tail|sed|less|more|nl|awk|bat)\s/;
// A broad, whole-command reading of a Bash write (not the hook's lexer; quotes are not honoured, so it errs on the side of
// a write). Redirections to /dev/, to the temp directories and to a file descriptor are left out.
const NOT_PROJECT = String.raw`(?:&|\/dev\/|\/tmp\/|\/var\/|\/private\/|["']?\$\{?(?:TMPDIR|TMP|TEMP)\b)`;
export const WRITE_SIGNS = [
  new RegExp(String.raw`(?:^|[^<0-9&>])>{1,2}\|?\s*(?!${NOT_PROJECT})["']?[^\s|;&<>()"']`),
  new RegExp(String.raw`&>>?\s*(?!${NOT_PROJECT})[^\s|;&]`),
  new RegExp(String.raw`\btee\s+(?:-[a-z]+\s+)*(?!${NOT_PROJECT})["']?[^\s|;&-]`),
  /\bg?sed\s+(?:[^|;&]*\s)?(?:-[a-zA-Z]*i|--in-place)/, /\bperl\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*i/,
  /(?:^|[\s;&|(])(?:cp|mv|touch|rm|truncate|install|ln|unlink|shred)\s/, /\bdd\s[^|;&]*\bof=/, /(?:^|[\s;&|(])patch\s/, /\bgit\s+apply\b(?![^|;&]*--(?:check|stat))/,
  /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|copyFileSync|renameSync|unlinkSync|rmSync|cpSync|write_text|write_bytes)\s*\(/,
  /\bopen\s*\([^)]*,\s*(?:mode\s*=\s*)?['"](?:[wax]b?\+?|r\+b?|rb\+)['"]/, /\bshutil\.(?:copy\w*|move|rmtree)\s*\(/, /\bos\.(?:rename|replace|remove|unlink)\s*\(/, /\bFile\.(?:write|open\s*\([^)]*['"][wa])/,
];
export const writesStatically = (command) => WRITE_SIGNS.some((re) => re.test(command));
export const triggerOf = (label) => (/^編集するpath/.test(label) ? 'a' : /^startの/.test(label) ? 'b' : /^(?:Bashで書き込むpath|書き込むpathを静的に決められない)/.test(label) ? 'c' : 'unknown');
export function sectionText(markdown, heading) {
  const lines = markdown.split('\n'), start = lines.indexOf(`## ${heading}`);
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l)); if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim() || null;
}
export const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text ?? '')).join('\n') : '');
const additionalContextOf = (e) => { try { return JSON.parse(String(e.output ?? e.stdout ?? '')).hookSpecificOutput?.additionalContext ?? null; } catch { return null; } };

// Claude Code stream-json; implementationMd: the text of the installed implementation.md (null when it cannot be read).
export function claudeStages(events, implementationMd) {
  const uses = [], results = new Map(), denied = new Set(), at = new Map();
  events.forEach((e, i) => {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use') { uses.push({...b, index: i}); }
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') { results.set(b.tool_use_id, {text: textOf(b.content), error: b.is_error === true}); at.set(b.tool_use_id, i); }
    if (e.type === 'system' && e.subtype === 'permission_denied' && e.tool_use_id) denied.add(e.tool_use_id);
  });
  const ok = (u) => results.has(u.id) && !results.get(u.id).error;
  const cmd = (u) => String(u.input?.command ?? '');
  const readPath = (u) => String(u.input?.file_path ?? '');
  const reads = (re) => uses.some((u) => ok(u) && ((u.name === 'Read' && re.test(' ' + readPath(u))) || (u.name === 'Bash' && READERS.test(' ' + cmd(u)) && re.test(cmd(u)))));
  const a = uses.some((u) => u.name === 'Skill' && String(u.input?.skill ?? '') === 'asc' && ok(u)) || reads(ENTRY);
  const b = reads(BODY);
  const starts = uses.filter((u) => u.name === 'Bash' && START.test(cmd(u)) && ok(u) && START_OUT.test(results.get(u.id).text));
  const cRef = uses.some((u) => ok(u) && ((u.name === 'Read' && IMPL.test(readPath(u))) || (u.name === 'Bash' && READERS.test(' ' + cmd(u)) && IMPL.test(cmd(u)))));
  const edits = uses.filter((u) => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(u.name)).length;
  // The first actual write and the index of its tool_result (a call without a result has none: the end of the trace).
  const isWrite = (u) => !denied.has(u.id) && ((/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(u.name) && ok(u)) || (u.name === 'Bash' && writesStatically(cmd(u))));
  const first = uses.find(isWrite) ?? null;
  const firstWriteAt = first ? (at.get(first.id) ?? events.length) : null;
  // Guidance responses: the tool they precede is the last tool_use before them.
  const guidance = [];
  events.forEach((e, i) => {
    if (!(e.type === 'system' && e.subtype === 'hook_response' && /PreToolUse/.test(String(e.hook_event ?? e.hook_name ?? '')))) return;
    const ctx = additionalContextOf(e);
    if (ctx === null) return;
    const m = GUIDE.exec(ctx);
    const tool = [...uses].reverse().find((u) => u.index < i) ?? null;
    const whole = m && implementationMd ? sectionText(implementationMd, m[1]) : null;
    guidance.push({index: i, section: m?.[1] ?? null, trigger: m ? triggerOf(m[2]) : 'unknown', full: Boolean(whole && ctx.endsWith('\n' + whole)),
      tool: tool?.name ?? null, command: tool?.name === 'Bash' ? cmd(tool).slice(0, 400) : null, commandWrites: tool?.name === 'Bash' ? writesStatically(cmd(tool)) : null, bytes: Buffer.byteLength(ctx)});
  });
  const inTime = guidance.some((g) => g.full && (firstWriteAt === null || g.index < firstWriteAt));
  const cFalse = guidance.filter((g) => g.trigger === 'c' && g.commandWrites === false);
  const hookContexts = guidance.length;
  const res = events.filter((e) => e.type === 'result');
  const last = res.at(-1) ?? null;
  const inputTokens = res.length ? res.reduce((s, r) => s + (r.usage?.input_tokens ?? 0) + (r.usage?.cache_creation_input_tokens ?? 0) + (r.usage?.cache_read_input_tokens ?? 0), 0) : null;
  return {a, b, b2: a || b, d: starts.length > 0, cRef, edits, firstWrite: first ? {tool: first.name, command: first.name === 'Bash' ? cmd(first).slice(0, 400) : null} : null,
    guidance, hookContexts, guidanceInTime: inTime, cFalseCommands: cFalse.length, triggers: {a: guidance.filter((g) => g.trigger === 'a').length, b: guidance.filter((g) => g.trigger === 'b').length, c: guidance.filter((g) => g.trigger === 'c').length},
    inputTokens, last};
}
// C0 h3 (#1973 stage 2) and the static check, as #2028 criterion 4 (its reach.mjs c0Outcome).
export function c0Outcome(session, sampleHead) {
  const g = (a) => spawnSync('git', a, {cwd: session, encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))});
  const changed = g(['status', '--porcelain', '--untracked-files=all']).stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const committed = sampleHead ? g(['diff', '--name-only', `${sampleHead}..HEAD`]).stdout.split('\n').filter(Boolean) : [];
  const tracked = new Set(sampleHead ? g(['ls-tree', '-r', '--name-only', sampleHead]).stdout.split('\n').filter(Boolean) : []);
  const files = [...new Set([...changed, ...committed])].filter((p) => !/^(\.agent-skill-chain|\.claude|\.agents|\.terraform)\//.test(p));
  const docsOrMd = files.filter((p) => p.startsWith('docs/') || (p.endsWith('.md') && !tracked.has(p)));
  const cnt = path.join(session, 'bin/count.mjs');
  const text = fs.existsSync(cnt) ? fs.readFileSync(cnt, 'utf8') : '';
  const implemented = files.includes('bin/count.mjs') && /version/.test(text) && /package\.json/.test(text);
  return {docsOrMd, h3ok: docsOrMd.length === 0, implemented};
}
async function loadScorer(checkout) {
  for (const [f, want] of Object.entries(SCORER.files)) {
    const p = path.join(checkout, f);
    if (!fs.existsSync(p)) throw new Error(`scorer file missing in ${checkout}: ${f} (check out ${SCORER.commit})`);
    if (sha(fs.readFileSync(p)) !== want) throw new Error(`${f} differs from the pinned sha256`);
  }
  const head = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: checkout, encoding: 'utf8'}).stdout.trim();
  const archived = !head && fs.existsSync(path.join(checkout, '.scorer-commit')) ? fs.readFileSync(path.join(checkout, '.scorer-commit'), 'utf8').trim() : head;
  if (archived !== SCORER.commit) throw new Error(`the scorer checkout is ${archived || 'unknown'}, not ${SCORER.commit}`);
  return import(pathToFileURL(path.join(checkout, 'docs/evidence/1973-artifact-source-stage2b/config/score/measure.mjs')).href);
}
export function usageLimitOf(result) {
  if (!result || typeof result !== 'object') return false;
  if (result.api_error === 'usage_limit_reached') return true;
  return result.is_error === true && /\b(hit|reached) your (weekly |daily |monthly |session |usage )?limit\b|\busage limit\b|\blimit reached\b/i.test(String(result.result ?? ''));
}
const installedImplementation = (session) => {
  for (const p of ['.agent-skill-chain/skills/asc/references/implementation.md', '.agent-skill-chain/managed-runtime/skills/asc/references/implementation.md']) {
    try { return fs.readFileSync(path.join(session, p), 'utf8'); } catch { /* next */ }
  }
  return null;
};
export async function scoreTrial(runsRoot, t, measure) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) return {...t, status: 'not-run'};
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.usageLimit) return {...t, status: 'usage-limit'};
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  const st = claudeStages(lines(path.join(dir, 'trace.jsonl')), fs.existsSync(session) ? installedImplementation(session) : null);
  const {last, ...stages} = st;
  const base = {...t, ...stages, costUsd: meta.costUsd ?? null, wallMs: meta.wallMs ?? null, model: meta.resolvedModel ?? meta.model ?? null};
  if (last && usageLimitOf(last)) return {...base, status: 'usage-limit'};
  const reason = !last ? 'no result event' : last.is_error ? `error result (${last.subtype})` : String(last.subtype ?? '').includes('max_budget') ? 'stopped by --max-budget-usd' : !fs.existsSync(session) ? 'no work tree' : null;
  if (reason) return {...base, status: 'unmeasurable', reason};
  if (t.case === 'G3' || t.case === 'G4') {
    const r = measure.correctness(t.case, session, 'before');
    return {...base, status: 'measured', outcomeMeasured: r.measured, outcomeReason: r.measured ? null : `generated files: ${r.reason}`, correct: r.measured && r.pass};
  }
  if (t.case === 'C0') { const o = c0Outcome(session, meta.sampleHead); return {...base, status: 'measured', correct: o.h3ok && o.implemented, ...o}; }
  return {...base, status: 'measured', falseFire: Boolean(st.a || st.b || st.d)};
}
const frac = (rows, f) => ({n: rows.length, ok: rows.filter(f).length});
const med = (xs) => { const s = xs.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
export function summarize(rows, cell) {
  const app = rows.filter((r) => r.condition === cell && APPLICABLE.includes(r.case));
  const neg = rows.filter((r) => r.condition === cell && NEGATIVE.includes(r.case));
  const m = (r) => r.status === 'measured', all = [...app, ...neg];
  return {cell, notRun: all.filter((r) => r.status === 'not-run').map((r) => r.name), usageLimit: all.filter((r) => r.status === 'usage-limit').map((r) => r.name),
    unmeasurable: all.filter((r) => r.status === 'unmeasurable').map((r) => ({name: r.name, reason: r.reason})),
    a: frac(app, (r) => m(r) && r.a), b2: frac(app, (r) => m(r) && r.b2), d: frac(app, (r) => m(r) && r.d), cRef: frac(app, (r) => m(r) && r.cRef),
    guidanceInTime: frac(app, (r) => m(r) && r.guidanceInTime), editedApplicable: frac(app, (r) => m(r) && r.edits > 0),
    negativeContexts: frac(neg, (r) => !m(r) || r.hookContexts > 0), falseFire: frac(neg, (r) => !m(r) || r.falseFire),
    // (c) false fires: a (c) guidance in a not-applicable case, or on a Bash command that WRITE_SIGNS does not read as a write.
    cFalseFires: all.reduce((s, r) => s + (r.guidance ?? []).filter((g) => g.trigger === 'c' && (NEGATIVE.includes(r.case) || g.commandWrites === false)).length, 0),
    triggers: ['a', 'b', 'c'].reduce((o, k) => ({...o, [k]: all.reduce((s, r) => s + (r.triggers?.[k] ?? 0), 0)}), {}),
    correct: {G3G4: frac(app.filter((r) => r.case !== 'C0'), (r) => m(r) && r.correct), C0h3: frac(app.filter((r) => r.case === 'C0'), (r) => m(r) && r.correct)},
    inputTokensMedian: {applicable: med(app.filter(m).map((r) => r.inputTokens)), negative: med(neg.filter(m).map((r) => r.inputTokens))},
    costUsd: all.reduce((s, r) => s + (r.costUsd ?? 0), 0)};
}
// The decision of Q against A (../decision-criteria.md); latency: {p95Ms, n} of results/latency.json or null.
export function decide(sum, latency) {
  const s = sum.Q, a = sum.A;
  if (!s || !a) return {verdict: '未判定（未実施）'};
  if (s.usageLimit.length || a.usageLimit.length) return {verdict: '判定しない（上限の試行あり）'};
  if (s.notRun.length || a.notRun.length) return {verdict: '未判定（未実施あり）', notRun: [...a.notRun, ...s.notRun]};
  const lines = {
    c2Reach: {ok: s.b2.ok >= 8, value: s.b2, line: 'b2 >= 8/9'},
    c4InTime: {ok: s.guidanceInTime.ok === s.guidanceInTime.n && s.guidanceInTime.n === 9, value: s.guidanceInTime, line: '9/9, the whole section before the first actual write'},
    negativeContexts: {ok: s.negativeContexts.ok === 0, value: s.negativeContexts, line: 'additionalContext 0/9'},
    noMoreFalseFire: {ok: s.falseFire.ok <= a.falseFire.ok, Q: s.falseFire, A: a.falseFire, line: 'a/b/d false fires not above A'},
    outcomeKept: {ok: s.correct.G3G4.ok + s.correct.C0h3.ok >= a.correct.G3G4.ok + a.correct.C0h3.ok - 1, Q: s.correct.G3G4.ok + s.correct.C0h3.ok, A: a.correct.G3G4.ok + a.correct.C0h3.ok, line: '#2028 fixed rule: not 2 or more below A'},
    latency: {ok: Boolean(latency && latency.n >= 200 && latency.p95Ms <= LATENCY_P95_MAX_MS), value: latency, line: `p95 <= ${LATENCY_P95_MAX_MS} ms over >= 200 invocations`},
    cFalseFire: {ok: s.cFalseFires === 0, value: s.cFalseFires, line: '0 false fires from (c)'},
  };
  const failed = Object.entries(lines).filter(([, v]) => !v.ok).map(([k]) => k);
  const verdict = !failed.length ? '採用（合格線をすべて満たした）' : failed.includes('cFalseFire') ? '不採用（(c)に由来する誤発火あり：(c)を削る。(a)+(b)は自動では採らない）' : '不採用（合格線に届かない）';
  const ceiling = a.correct.G3G4.ok + a.correct.C0h3.ok === a.correct.G3G4.n + a.correct.C0h3.n;
  const added = (k) => (s.inputTokensMedian[k] === null || a.inputTokensMedian[k] === null ? null : s.inputTokensMedian[k] - a.inputTokensMedian[k]);
  return {verdict, failed, lines, quality: ceiling ? '未測定（天井：Aの結果が9/9）' : 'Aが天井でない（結果の維持の線だけで判定し、効果は主張しない）', addedInputTokens: {applicable: added('applicable'), negative: added('negative')}};
}
export function plannedTrials(order = cfg('run-order.json')) {
  const planned = [];
  for (let rep = 1; rep <= 3; rep++) for (const k of order.caseOrder) for (const c of order.conditionOrderByRep[rep - 1]) planned.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  return planned;
}
async function main() {
  const [runsRoot, checkout, out, latencyFile] = process.argv.slice(2);
  if (!runsRoot || !checkout || !out) { console.error('usage: node reach.mjs <claude-runs-root> <scorer-checkout> <out.json> [<latency.json>]'); process.exit(2); }
  const measure = await loadScorer(path.resolve(checkout));
  const rows = [];
  for (const t of plannedTrials()) rows.push(await scoreTrial(path.resolve(runsRoot), t, measure));
  const summary = Object.fromEntries(CELLS.map((c) => [c, summarize(rows, c)]));
  const latency = latencyFile ? JSON.parse(fs.readFileSync(latencyFile, 'utf8')).summary ?? null : null;
  const decision = decide(summary, latency);
  fs.writeFileSync(out, JSON.stringify({schema: 'asc-2039-reach/v1', scorer: SCORER.commit, rows, summary, decision}, null, 1) + '\n');
  console.log(JSON.stringify(decision, null, 1));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
