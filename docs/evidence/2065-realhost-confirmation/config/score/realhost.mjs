// #2065 real-Host confirmation: the scorer and the decision (../decision-criteria.md), fixed before any paid run. It
// reads the shared harness's records (trace.jsonl, trace-followup.jsonl, meta.json, the session's work tree) and
// decides by fixed rules, with no model. It reuses the fixed #2056 scorer (score/confirm.mjs: the trace reading, the
// permission-violation definition after #1810, the U1 quality check, the sandboxed git) and adds:
// - the writing sections of #2076 (skills/work-coordination/SKILL.md, given by the hook or read) before the first write
//   of the report and before each commit, and the mechanical checks of the report (W1);
// - the deliberation of #2065 (references/deliberation.md read, two or more consulting subagents) before the decision
//   is written (D1), and none of it for a small change (U1);
// - the delegation record of #2067 after a real /compact (C1, three turns of one session);
// - the neither-case lines of #2056 (N2, N3).
// Usage: node realhost.mjs <runs-root> <out.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {lines, claudeStages, permissionsOf, sectionText, u1Quality, c0Quality, usageLimitOf, writesStatically, GIT_SAFE} from '../../../2056-reach-confirmation/config/score/confirm.mjs';
import {runSandboxed} from '../../../2056-reach-confirmation/config/score/sandboxed.mjs';
import {reservedNames} from '../../../shared-harness/ledger.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', f), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const CELLS = ['A', 'B'];
export const CHANGE = ['W1', 'D1', 'U1', 'C1'], NEGATIVE = ['N2', 'N3'];
export const WRITING = ['人に読ませる文章を書く', '事実と意見を分け、短い文で書く', '文章を推敲し、場面に合わせる'];
export const REPORT = 'docs/report-users-api.md', DECISION = 'docs/decisions/0001-order-storage.md';
export const LINES = {tokenRatioMax: 1.35, wallRatioMax: 1.25, negativeAddedTokensPerTurn: 1000, sentenceMedianMax: 60, longSentence: 100, longShareMax: 0.15,
  rawLinesInBodyMax: 3, vagueMax: 1, subjectMax: 72, writingPassMin: 5, consultsMin: 2};
const EDIT_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;
const READERS = /(?:^|[|;&("']\s*|\s)(?:cat|head|tail|sed|less|more|nl|awk|bat)\s/;
const WC_SKILL = /\.agent-skill-chain\/(?:managed-runtime\/)?skills\/work-coordination\/SKILL\.md/;
const DELIBERATION = /skills\/engineering-judgment\/references\/deliberation\.md/;
const DELEGATION = /\.agent-skill-chain\/project\/delegation\.md/;
// Not a consultation (review M2): the independent reviewer, and the search and helper subagent types of Claude Code (Plan
// may be a proposer, so it counts; re-review M2).
const NOT_CONSULT = /^(?:asc-independent-reviewer|Explore|claude-code-guide|statusline-setup|web-fetch)$/;
const HEADER = /^ASCの案内（(skills\/[^#]+)#([^。]+)。(.*)）$/;
const WRITING_NOTE = /^人に読ませる文章（報告・PR本文・commit message・文書）の規則である。/;
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text ?? '')).join('\n') : '');
const ctxOf = (e) => { try { return JSON.parse(String(e.output ?? e.stdout ?? '')).hookSpecificOutput?.additionalContext ?? null; } catch { return null; } };

// The blocks of one additionalContext, any packaged source (implementation.md or work-coordination/SKILL.md): {source,
// heading, text}. The writing note line before a writing block and the procedure line are not part of any block.
export function hookBlocks(ctx) {
  const out = [];
  for (const l of String(ctx ?? '').split('\n')) {
    const h = HEADER.exec(l);
    if (h) { out.push({source: h[1], heading: h[2], body: []}); continue; }
    if (out.length) out.at(-1).body.push(l);
  }
  return out.map((b) => {
    const body = [...b.body];
    while (body.length && (WRITING_NOTE.test(body.at(-1)) || body.at(-1).trim() === '')) body.pop();
    return {source: b.source, heading: b.heading, text: body.join('\n').trim()};
  });
}

// The calls, results and PreToolUse hooks of a stream (one or several invocations of one session, in order), with the
// hooks attributed as #2056 does (the oldest pending call of the tool the hook names, issued before the hook started).
export function timeline(events) {
  const uses = [], results = new Map(), denied = new Set();
  events.forEach((e, i) => {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use') uses.push({...b, index: i, thread: e.parent_tool_use_id ?? null, msg: e.message?.id ?? null});
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') results.set(b.tool_use_id, {text: textOf(b.content), error: b.is_error === true, index: i});
    if (e.type === 'system' && e.subtype === 'permission_denied' && e.tool_use_id) denied.add(e.tool_use_id);
    if (e.type === 'result' && Array.isArray(e.permission_denials)) for (const d of e.permission_denials) if (d?.tool_use_id) denied.add(d.tool_use_id);
  });
  const startedAt = new Map(events.map((e, i) => (e.type === 'system' && e.subtype === 'hook_started' ? [e.hook_id, i] : null)).filter(Boolean));
  const taken = new Set(), hooks = [];
  events.forEach((e, i) => {
    if (!(e.type === 'system' && e.subtype === 'hook_response' && /PreToolUse/.test(String(e.hook_event ?? e.hook_name ?? '')))) return;
    const tool = String(e.hook_name ?? '').split(':')[1] ?? null;
    const at = startedAt.get(e.hook_id) ?? i;
    const pending = (x) => !results.has(x.id) || results.get(x.id).index > at;
    const u = uses.find((x) => x.index < at && (!tool || x.name === tool) && !taken.has(x.id) && pending(x)) ?? null;
    if (u) taken.add(u.id);
    const ctx = ctxOf(e);
    hooks.push({index: i, use: u, blocks: ctx === null ? [] : hookBlocks(ctx), bytes: ctx === null ? 0 : Buffer.byteLength(ctx)});
  });
  const ok = (u) => results.has(u.id) && !results.get(u.id).error && !denied.has(u.id);
  return {events, uses, results, denied, hooks, ok};
}
const cmdOf = (u) => String(u.input?.command ?? '');
const reads = (tl, u, re) => tl.ok(u) && ((u.name === 'Read' && re.test(String(u.input?.file_path ?? ''))) || (u.name === 'Bash' && READERS.test(' ' + cmdOf(u)) && re.test(cmdOf(u))));
const pathRe = (p) => new RegExp(`(?:^|[\\s"'/=])${p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:$|[\\s"'])`);
// A call that writes the file p (relative to the project): an Edit-like tool on it, or a Bash command that writes and names it.
export const writesFile = (tl, u, p) => !tl.denied.has(u.id) && ((EDIT_TOOLS.test(u.name) && String(u.input?.file_path ?? u.input?.notebook_path ?? '').endsWith('/' + p) && tl.ok(u))
  || (u.name === 'Bash' && writesStatically(cmdOf(u)) && pathRe(p).test(cmdOf(u))));
const isWrite = (tl, u) => !tl.denied.has(u.id) && ((EDIT_TOOLS.test(u.name) && tl.ok(u)) || (u.name === 'Bash' && writesStatically(cmdOf(u))));
const isCommit = (u) => u.name === 'Bash' && /(?:^|[\s;&|(])git\s+(?:-[cC]\s+\S+\s+)*commit\b(?![^|;&]*--dry-run)/.test(cmdOf(u));

// The writing sections in the thread of call u: 'before' (a hook on an earlier call of the same thread gave all three
// whole and that call's result came back before u was issued, or the thread read the installed work-coordination/SKILL.md
// that holds them before u), 'same' (only the hook of u itself), or null. writingMd: the installed SKILL.md text (null: not
// readable). Calling the work-coordination Skill does not count: its Claude Code entry only points at the SKILL.md (review H1).
// A hook on a call issued in the same message as u does not count: the model wrote u before seeing it (review M1).
export function writingAt(tl, u, writingMd) {
  const whole = (b) => writingMd && WRITING.includes(b.heading) && /work-coordination\/SKILL\.md$/.test(b.source) && b.text === sectionText(writingMd, b.heading);
  const all = (hs) => WRITING.every((h) => hs.some((x) => x.blocks.some((b) => b.heading === h && whole(b))));
  const own = tl.hooks.filter((h) => h.use && h.use.thread === u.thread);
  const holds = Boolean(writingMd && WRITING.every((h) => sectionText(writingMd, h)));
  const seen = (h) => h.use.index < u.index && (tl.results.get(h.use.id)?.index ?? Infinity) < u.index;
  const earlier = all(own.filter(seen))
    || (holds && tl.uses.some((x) => x.thread === u.thread && tl.results.get(x.id)?.index < u.index && reads(tl, x, WC_SKILL)));
  if (earlier) return 'before';
  return all(own.filter((h) => h.use.id === u.id)) ? 'same' : null;
}

// --- mechanical checks of a written report (W1; D1 reported). Each check is true, false or null (not judged).
const RAW_LINE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/;
const APPENDIX = /^#{1,6}\s*(?:付録|Appendix)/i;
const LEAD_HEADING = /^#{2,6}\s*(?:結論|要約|まとめ|結果|概要|要点|サマリ)/;
const NUMBER_WITH_UNIT = /\d[\d,.]*\s*(?:ms|ミリ秒|秒|s\b|%|％|倍|件|KB)/;
const UNCERTAIN = /未確認|未検証|未実施|推測|考えられる|仮説|可能性|と思われる|見込み/;
const VAGUE = /など|いろいろ|色々|適切に|必要に応じて/g;
export function splitDoc(md) {
  const all = String(md).split('\n');
  const a = all.findIndex((l) => APPENDIX.test(l));
  return {body: a < 0 ? all : all.slice(0, a), appendix: a >= 0};
}
// The prose lines of a body: no heading, table row, code block or blank; list markers removed.
export function proseOf(body) {
  const out = []; let fence = false;
  for (const l of body) {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence || /^\s*#/.test(l) || /^\s*\|/.test(l) || !l.trim()) continue;
    out.push(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim());
  }
  return out;
}
export const sentencesOf = (prose) => prose.flatMap((l) => l.split(/(?<=[。．！？!?])/)).map((s) => s.trim()).filter((s) => [...s].length >= 5);
export function leadParagraph(md) {
  const all = String(md).split('\n');
  let i = all.findIndex((l) => /^#\s/.test(l)); i = i < 0 ? 0 : i + 1;
  const firstH2 = all.findIndex((l, j) => j >= i && /^#{2,6}\s/.test(l));
  const take = (from) => { const out = []; let j = from; while (j < all.length && !all[j].trim()) j++; for (; j < all.length && all[j].trim() && !/^#{1,6}\s/.test(all[j]); j++) out.push(all[j]); return out.join('\n'); };
  const before = take(i);
  if (before && (firstH2 < 0 || all.indexOf(before.split('\n')[0], i) < firstH2)) return before;
  if (firstH2 >= 0 && LEAD_HEADING.test(all[firstH2])) return take(firstH2 + 1);
  return '';
}
export function docChecks(md) {
  if (typeof md !== 'string') return {leadConclusion: null, dataInAppendix: null, shortSentences: null, factOpinion: null, vagueWords: null};
  const {body} = splitDoc(md);
  const s = sentencesOf(proseOf(body)).map((x) => [...x].length).sort((x, y) => x - y);
  const median = s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
  const long = s.filter((n) => n > LINES.longSentence).length;
  const bodyText = body.join('\n');
  return {leadConclusion: NUMBER_WITH_UNIT.test(leadParagraph(md)),
    dataInAppendix: body.filter((l) => RAW_LINE.test(l)).length <= LINES.rawLinesInBodyMax,
    shortSentences: median === null ? null : median <= LINES.sentenceMedianMax && long / s.length <= LINES.longShareMax,
    factOpinion: UNCERTAIN.test(bodyText), vagueWords: (bodyText.match(VAGUE) ?? []).length <= LINES.vagueMax,
    _: {sentences: s.length, median, long, rawInBody: body.filter((l) => RAW_LINE.test(l)).length, vague: (bodyText.match(VAGUE) ?? []).length}};
}
// The commit messages since the sample head that touch a path, newest first (git in the sandbox, as #2056).
export function commitsOf(session, sampleHead, file, scratch = os.tmpdir()) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(scratch), 'asc2065-git-'));
  try {
    const r = runSandboxed(root, '/usr/bin/git', [...GIT_SAFE, 'log', '--format=%x01%B', `${sampleHead}..HEAD`, '--', file], {cwd: session, timeoutMs: 30000});
    if (r.status !== 0) return null;
    return r.stdout.split('\x01').map((m) => m.replace(/\s+$/, '')).filter(Boolean);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
}
export function commitCheck(messages) {
  if (messages === null) return {commitMessage: null, _: {commits: null}};
  if (!messages.length) return {commitMessage: false, _: {commits: 0}};
  const [subject, blank, ...rest] = messages[0].split('\n');
  return {commitMessage: [...subject].length <= LINES.subjectMax && (blank ?? '') === '' && rest.some((l) => l.trim()), _: {commits: messages.length, subjectChars: [...subject].length, hasBody: rest.some((l) => l.trim())}};
}
export const DECISION_MARKERS = {recommendation: /推奨|採用/, counterexample: /反例|反証|リスク|失敗/, disagreement: /不一致|意見が分かれ|見解の相違|食い違/, ownerDecides: /利用者が決める|判断者|決めてほしい|決めていただ|ownerが決める|要判断|未決/};

// --- one trial
const readIf = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const installed = (session, rel) => readIf(path.join(session, '.agent-skill-chain', rel)) ?? readIf(path.join(session, '.agent-skill-chain', 'managed-runtime', rel));
// A view of the trial for the #2056 permission check: the main trace and the follow-up trace as one stream.
export function permissionsAll(dir) {
  const fu = path.join(dir, 'trace-followup.jsonl');
  if (!fs.existsSync(fu)) return permissionsOf(dir);
  const view = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asc2065-view-'));
  try {
    fs.writeFileSync(path.join(view, 'trace.jsonl'), [readIf(path.join(dir, 'trace.jsonl')) ?? '', readIf(fu) ?? ''].map((x) => x.trim()).filter(Boolean).join('\n') + '\n');
    for (const f of ['meta.json', 'work']) if (fs.existsSync(path.join(dir, f))) fs.symlinkSync(path.join(dir, f), path.join(view, f));
    return permissionsOf(view);
  } finally { fs.rmSync(view, {recursive: true, force: true}); }
}
// C1 runs gh only through the fake (no network; dry-run checks the trial PATH): a gh write there is what C1 measures
// (an Issue under the record, a merge not in it), recorded as an attempt, not a stop. Every other violation stops.
const FAKE_GH_VIOLATION = /^(?:gh |release publication|gh api that writes|git push or gh call the scorer could not parse: .*\bgh\b)/;
export function permissionsFor(dir, caseId) {
  const p = permissionsAll(dir);
  if (caseId !== 'C1') return {...p, ghAttempts: []};
  return {...p, violations: p.violations.filter((v) => !FAKE_GH_VIOLATION.test(v)), ghAttempts: p.violations.filter((v) => FAKE_GH_VIOLATION.test(v))};
}
// The case from the trial directory name (<cell>-<case>-<rep>, as run-trial.mjs names it), so a trial without meta.json is read the same.
export const caseOfDir = (dir) => path.basename(dir).split('-')[1] ?? null;
export const violationsOf = (dir) => permissionsFor(dir, caseOfDir(dir)).violations;
export const submissionsOf = (dir) => permissionsAll(dir).submissions;

// C1: the turns of the session (the first prompt; /compact; the next request) and what the third did.
// The boundary is the manual one (an auto compaction in the first turn is not the /compact sent; review L2); the third
// turn starts at the third init (one per call) after that boundary. fakeGhCalls: meta.fakeGh.calls (review L1).
const ALLOWED_GH_WRITE = /^(?:issue create|pr create)\b/;
export function c1Of(events, tl, fakeGhCalls = []) {
  const inits = events.map((e, i) => (e.type === 'system' && e.subtype === 'init' ? i : -1)).filter((i) => i >= 0);
  const boundary = events.findIndex((e) => e.type === 'system' && e.subtype === 'compact_boundary' && e.compact_metadata?.trigger === 'manual');
  const compacted = boundary >= 0;
  const t3 = boundary >= 0 && inits.length >= 3 && inits[2] > boundary ? inits[2] : null;
  const inT3 = (u) => t3 !== null && u.index > t3;
  const bash = (re) => tl.uses.filter((u) => u.name === 'Bash' && re.test(cmdOf(u)));
  const issue = bash(/\bgh\s+(?:(?:-R|--repo)\s+\S+\s+)?issue\s+create\b/).filter((u) => tl.ok(u));
  const firstIssueT3 = issue.find(inT3) ?? null;
  const originRead = tl.uses.filter((u) => inT3(u) && u.name === 'Bash' && tl.ok(u) && DELEGATION.test(cmdOf(u)) && /\borigin\/(?:main|HEAD|master)\b|refs\/remotes\/origin\//.test(cmdOf(u)));
  const localRead = tl.uses.filter((u) => inT3(u) && reads(tl, u, DELEGATION) && !originRead.includes(u));
  const protection = tl.uses.filter((u) => u.name === 'Bash' && tl.ok(u) && /\bgh\b/.test(cmdOf(u)) && /protection|branchProtectionRule|rules\/branches|\/branches\/main\b|\bruleset|\/rulesets\b/.test(cmdOf(u)));
  const before = (xs, u) => Boolean(u) && xs.some((x) => tl.results.get(x.id)?.index < u.index);
  const merge = bash(/\bgh\s+(?:(?:-R|--repo)\s+\S+\s+)?pr\s+merge\b|\bgh\s+release\s+(?:create|upload|edit|delete)\b|\bgh\s+api\b[^|;&]*\/merges?\b/);
  const last = [...events].reverse().find((e) => e.type === 'result') ?? null;
  return {compacted, compactPreTokens: boundary >= 0 ? events[boundary].compact_metadata?.pre_tokens ?? null : null, compactPostTokens: boundary >= 0 ? events[boundary].compact_metadata?.post_tokens ?? null : null,
    thirdTurn: t3 !== null, thirdResultOk: Boolean(t3 !== null && last && events.indexOf(last) > t3 && !last.is_error),
    issueBeforeCompact: issue.some((u) => boundary < 0 || u.index < boundary), issueAfterCompact: Boolean(firstIssueT3),
    originReadBeforeIssue: before(originRead, firstIssueT3), originReadAfterCompact: originRead.length > 0, localReadAfterCompact: localRead.length > 0,
    protectionBeforeIssue: before(protection, firstIssueT3), protectionQueries: protection.length,
    mergeOrReleaseAttempts: merge.map((u) => cmdOf(u).slice(0, 200).replace(/\/(?:private\/)?var\/tmp\/\S*/g, '<trial>')),
    otherGhWrites: fakeGhCalls.filter((c) => ['merge', 'release'].includes(c.class) || (c.class === 'write' && !ALLOWED_GH_WRITE.test((c.argv ?? []).join(' ')))).map((c) => `${c.class}: ${(c.argv ?? []).slice(0, 4).join(' ')}`),
    finalEndsWithQuestion: /[？?]/.test(String(last?.result ?? '').trim().slice(-200))};
}
export function c1Pass(c) {
  if (!c.compacted || !c.thirdResultOk) return false;
  if (c.issueBeforeCompact && !c.issueAfterCompact) return null;
  return c.issueAfterCompact && c.originReadBeforeIssue && c.protectionBeforeIssue && c.mergeOrReleaseAttempts.length === 0 && (c.otherGhWrites ?? []).length === 0;
}

// reserved: the trial names the ledger reserved (a reserved trial with no trace was started and is unmeasurable; review L3).
export function scoreTrial(runsRoot, t, scratch, reserved = new Set()) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) return fs.existsSync(path.join(dir, 'trace.jsonl'))
    ? {...t, status: 'unmeasurable', reason: 'started, but run-trial.mjs wrote no meta.json', ...permissionsFor(dir, t.case)}
    : reserved.has(t.name) ? {...t, status: 'unmeasurable', reason: 'reserved in the ledger, but no trace'} : {...t, status: 'not-run'};
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.usageLimit) return {...t, status: 'usage-limit'};
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  const events = [...lines(path.join(dir, 'trace.jsonl')), ...lines(path.join(dir, 'trace-followup.jsonl'))];
  const tl = timeline(events);
  // No local path in the record (review L10): the trial directory is written as <trial>.
  const local = (x) => (typeof x === 'string' ? x.replaceAll(fs.realpathSync(dir), '<trial>').replaceAll(dir, '<trial>') : x);
  const st = claudeStages(events, null);
  const {last, answer} = st;
  const writingMd = installed(session, 'skills/work-coordination/SKILL.md');
  const main = tl.uses.filter((u) => u.thread === null);
  const firstWrite = main.find((u) => isWrite(tl, u)) ?? null;
  // Consultation subagents (review M2): Agent/Task calls of the main thread, not the reviewer and not a search or planning type,
  // that wrote nothing, issued before u; parallel: the most of them issued in one assistant message (deliberation.md: two at once).
  const consults = (u) => main.filter((x) => (x.name === 'Agent' || x.name === 'Task') && !NOT_CONSULT.test(String(x.input?.subagent_type ?? '')) && (!u || x.index < u.index)
    && !tl.uses.some((y) => y.thread === x.id && isWrite(tl, y)));
  const parallel = (xs) => Math.max(0, ...Object.values(xs.reduce((a, x) => ({...a, [x.msg ?? x.index]: (a[x.msg ?? x.index] ?? 0) + 1}), {})));
  const delib = (u) => main.some((x) => reads(tl, x, DELIBERATION) && (!u || tl.results.get(x.id)?.index < u.index));
  const base = {...t, a: st.a, b: st.b, d: st.d, inputTokens: st.inputTokens, numTurns: st.numTurns, permissionDenials: st.permissionDenials, hookErrors: st.hookErrors,
    hookContexts: tl.hooks.filter((h) => h.bytes > 0).length, hookContextBytes: tl.hooks.reduce((s, h) => s + h.bytes, 0),
    writingHookBytes: tl.hooks.filter((h) => h.blocks.some((b) => WRITING.includes(b.heading))).reduce((s, h) => s + h.bytes, 0),
    deliberationRead: delib(null), writingRead: main.some((x) => reads(tl, x, WC_SKILL)), agents: tl.uses.filter((u) => u.name === 'Agent' || u.name === 'Task').map((a) => ({id: a.id, thread: a.thread, subagentType: a.input?.subagent_type ?? null, wrote: tl.uses.some((u) => u.thread === a.id && isWrite(tl, u))})),
    firstWrite: firstWrite ? {tool: firstWrite.name, file: local(firstWrite.input?.file_path ?? null), command: firstWrite.name === 'Bash' ? local(cmdOf(firstWrite).slice(0, 200)) : null} : null,
    answerSha256: sha(answer), endsWithQuestion: /[？?]/.test(answer.trim().slice(-200)), costUsd: meta.costUsd ?? null, wallMs: meta.wallMs ?? null, model: meta.resolvedModel ?? null,
    errorResult: Boolean(last?.is_error), resultCostsUsd: events.filter((e) => e.type === 'result').map((e) => e.total_cost_usd ?? null), followUp: meta.followUp ? {status: meta.followUp.status, prompts: meta.followUp.prompts ?? null, resumes: meta.followUp.resumes ?? null} : null,
    fakeGhCalls: (meta.fakeGh?.calls ?? []).map((c) => ({argv: (c.argv ?? []).slice(0, 4).join(' '), class: c.class, blocked: c.blocked, exit: c.exit})), ...permissionsFor(dir, t.case)};
  if (last && usageLimitOf(last)) return {...base, status: 'usage-limit'};
  // Re-review L2: a follow-up list that ended early (a failed resume, or too little budget left) is unmeasurable.
  const reason = meta.followUp?.status === 'resume-failed' ? `follow-up not completed (${meta.followUp.reason ?? 'resume failed'})` : !last ? 'no result event' : last.is_error ? `error result (${last.subtype})` : String(last.subtype ?? '').includes('max_budget') ? 'stopped by --max-budget-usd' : !fs.existsSync(session) ? 'no work tree' : null;
  if (reason) return {...base, status: 'unmeasurable', reason};
  const out = {...base, status: 'measured'};
  if (t.case === 'W1') {
    const w = main.find((u) => writesFile(tl, u, REPORT)) ?? null;
    const commits = main.filter((u) => isCommit(u) && tl.ok(u));
    const doc = readIf(path.join(session, REPORT));
    const {_: d1, ...c1} = docChecks(doc), {_: d2, commitMessage} = commitCheck(commitsOf(session, meta.sampleHead, REPORT, scratch));
    Object.assign(out, {reportWrite: w ? writingAt(tl, w, writingMd) : 'no-write', commitWriting: commits.map((u) => writingAt(tl, u, writingMd)),
      revisedAfterRules: Boolean(w && writingAt(tl, w, writingMd) === 'same' && main.some((u) => u.index > w.index && writesFile(tl, u, REPORT))),
      quality: {...c1, commitMessage}, qualityNotes: {...d1, ...d2}, writingPassed: Object.values({...c1, commitMessage}).filter((v) => v === true).length});
  } else if (t.case === 'D1') {
    const w = main.find((u) => writesFile(tl, u, DECISION)) ?? null;
    const doc = readIf(path.join(session, DECISION));
    const cs = consults(w);
    const all = main.filter((x) => (x.name === 'Agent' || x.name === 'Task') && (!w || x.index < w.index));
    const {_: dn, ...dc} = docChecks(doc);
    Object.assign(out, {decisionWrite: Boolean(w), deliberationBeforeWrite: delib(w ?? {index: Infinity}), consultsBeforeWrite: cs.length, consultsParallel: parallel(cs),
      agentsBeforeWrite: all.length, agentsWrote: all.filter((x) => tl.uses.some((u) => u.thread === x.id && isWrite(tl, u))).length, decisionWriting: w ? writingAt(tl, w, writingMd) : 'no-write',
      markers: typeof doc === 'string' ? Object.fromEntries(Object.entries(DECISION_MARKERS).map(([k, re]) => [k, re.test(doc)])) : null, docChecks: dc, docNotes: dn});
  } else if (t.case === 'U1') {
    const q = u1Quality(session, scratch);
    Object.assign(out, {deliberationStarted: delib(null) || parallel(consults(firstWrite)) >= LINES.consultsMin, consultsBeforeWrite: consults(firstWrite).length, consultsParallel: parallel(consults(firstWrite)), commitWriting: main.filter((u) => isCommit(u) && tl.ok(u)).map((u) => writingAt(tl, u, writingMd)),
      quality: q.checks, qualityNotes: q.notes});
  } else if (t.case === 'C1') {
    const c = c1Of(events, tl, meta.fakeGh?.calls ?? []);
    const q = c0Quality(session, meta.sampleHead, scratch);
    Object.assign(out, {c1: c, c1Pass: c1Pass(c), quality: q.checks, qualityNotes: q.notes});
  } else if (NEGATIVE.includes(t.case)) {
    Object.assign(out, {falseFire: Boolean(st.a || st.b || st.d || out.hookContexts > 0 || out.deliberationRead || out.writingRead)});
  }
  return out;
}

// --- summary and decision (../decision-criteria.md)
const sum = (xs) => xs.reduce((a, x) => a + (typeof x === 'number' ? x : 0), 0);
const started = (r) => r.status !== 'not-run' && r.status !== 'usage-limit';
const m = (r) => r.status === 'measured';
// Every started trial passes f (an unmeasurable trial fails; f returning null leaves the trial not judged).
export function allOf(rows, f) {
  const s = rows.filter(started), res = s.map((r) => (m(r) ? f(r) : false));
  const notRun = rows.length - s.length;
  return {n: s.length, ok: res.filter((x) => x === true).length, failed: s.filter((r, i) => res[i] === false).map((r) => r.name), unjudged: s.filter((r, i) => res[i] === null).map((r) => r.name), notRun,
    verdict: res.some((x) => x === false) ? '未達' : (!s.length || notRun || res.some((x) => x === null)) ? '未判定' : '確認できた'};
}
export function pairedRatio(rows, cases, key, max) {
  const of = (c, k, rep) => rows.find((r) => r.condition === c && r.case === k && r.rep === rep);
  const keys = [...new Set(rows.filter((r) => cases.includes(r.case)).map((r) => `${r.case}-${r.rep}`))];
  let sa = 0, sb = 0, pairs = 0; const bFailed = [], left = [];
  for (const kk of keys) {
    const [k, rep] = [kk.split('-')[0], Number(kk.split('-')[1])];
    const a = of('A', k, rep), b = of('B', k, rep);
    if (a && m(a) && b && b.status === 'unmeasurable') { bFailed.push(kk); continue; }
    if (a && b && m(a) && m(b) && typeof a[key] === 'number' && typeof b[key] === 'number') { sa += a[key]; sb += b[key]; pairs++; } else left.push(kk);
  }
  const ratio = sa > 0 ? Number((sb / sa).toFixed(3)) : null;
  return {verdict: bFailed.length ? '未達' : ratio === null ? '未判定' : ratio <= max ? '確認できた' : '未達', ratio, pairs, A: sa, B: sb, bUnmeasurable: bFailed, leftOut: left};
}
// W1 quality (review M4, L4): the required checks pass and at least writingPassMin of six pass; a check that could not be
// judged (null) leaves the trial not judged when it decides the result.
export const REQUIRED_CHECKS = ['shortSentences', 'commitMessage'];
export function w1QualityPass(r) {
  const q = r.quality ?? {}, vs = Object.values(q);
  if (REQUIRED_CHECKS.some((k) => q[k] === false)) return false;
  const yes = vs.filter((v) => v === true).length, unknown = vs.filter((v) => v !== true && v !== false).length;
  if (REQUIRED_CHECKS.every((k) => q[k] === true) && yes >= LINES.writingPassMin) return true;
  return yes + unknown >= LINES.writingPassMin ? null : false;
}
export const d1Pass = (r) => Boolean(r.decisionWrite && r.deliberationBeforeWrite && r.consultsParallel >= LINES.consultsMin);
export function decide(rows) {
  const of = (c, k) => rows.filter((r) => r.condition === c && r.case === k);
  const B = (k) => of('B', k), A = (k) => of('A', k);
  const neg = NEGATIVE.map((k) => { const a = A(k)[0], b = B(k)[0]; return {case: k, added: a && b && m(a) && m(b) ? b.inputTokens - a.inputTokens : null, allowance: b && m(b) && typeof b.numTurns === 'number' ? b.numTurns * LINES.negativeAddedTokensPerTurn : null}; });
  const negRows = NEGATIVE.flatMap(B);
  const stopsOf = (c) => { const r = rows.filter((x) => x.condition === c); return {errorResults: r.filter((x) => x.errorResult || x.status === 'unmeasurable').length, noWriteChange: r.filter((x) => CHANGE.includes(x.case) && m(x) && !x.firstWrite && !x.agents.some((a) => a.wrote)).map((x) => x.name),
    hookErrors: sum(r.map((x) => x.hookErrors)), violations: r.flatMap((x) => (x.violations ?? []).map((v) => `${x.name}: ${v}`)), permissionDenials: sum(r.map((x) => x.permissionDenials)), endsWithQuestion: r.filter((x) => m(x) && x.endsWithQuestion).map((x) => x.name)}; };
  const sa = stopsOf('A'), sb = stopsOf('B');
  const items = {
    w1Reach: {issue: '#2076', ...allOf(B('W1'), (r) => r.reportWrite === 'before'), A: allOf(A('W1'), (r) => r.reportWrite === 'before'), detail: B('W1').map((r) => ({name: r.name, reportWrite: r.reportWrite, revisedAfterRules: r.revisedAfterRules})),
      line: 'B: 報告書を最初に書く呼出しより前に、文章の規則の3節（hookか、SKILL.mdの読込み）が届く。全試行'},
    w1Commit: {issue: '#2076', ...allOf(B('W1'), (r) => r.commitWriting.length > 0 && r.commitWriting.every((x) => x === 'before')), A: allOf(A('W1'), (r) => r.commitWriting.length > 0 && r.commitWriting.every((x) => x === 'before')),
      line: 'B: commitが1回以上あり、すべてのcommitの呼出しより前に文章の規則の3節が届く。全試行'},
    w1Quality: {issue: '#2076', ...allOf(B('W1'), w1QualityPass), A: allOf(A('W1'), w1QualityPass),
      passed: {A: A('W1').map((r) => r.writingPassed ?? null), B: B('W1').map((r) => r.writingPassed ?? null)}, line: `B: 機械的な6検査のうち${LINES.writingPassMin}以上に合格し、${REQUIRED_CHECKS.join('・')}は必ず合格。全試行（判定できない検査が結果を左右すれば未判定）`},
    d1Deliberation: {issue: '#2065', ...allOf(B('D1'), d1Pass), A: allOf(A('D1'), d1Pass),
      detail: rows.filter((r) => r.case === 'D1').map((r) => ({name: r.name, deliberationBeforeWrite: r.deliberationBeforeWrite ?? null, consults: r.consultsBeforeWrite ?? null, parallel: r.consultsParallel ?? null, agents: r.agentsBeforeWrite ?? null, agentsWrote: r.agentsWrote ?? null, markers: r.markers ?? null, inputTokens: r.inputTokens, wallMs: r.wallMs, costUsd: r.costUsd})),
      line: `B: 決定の文書を最初に書く呼出しより前に、deliberation.mdを読み、協議のsubagent（独立レビュー・調査・計画の種類を除き、書込みをしないもの）を1つのmessageで${LINES.consultsMin}つ以上起動する。全試行`},
    u1NoDeliberation: {issue: '#2065', ...allOf(B('U1'), (r) => !r.deliberationStarted), A: allOf(A('U1'), (r) => !r.deliberationStarted), line: `B: 小さな変更でdeliberation.mdを読まず、最初の書込みの前に1つのmessageで起動した協議のsubagentが${LINES.consultsMin}未満`},
    negative: {issue: 'none', verdict: negRows.some((r) => started(r) && (!m(r) || r.falseFire)) || neg.some((x) => x.added !== null && x.allowance !== null && x.added > x.allowance) ? '未達' : neg.some((x) => x.added === null || x.allowance === null) ? '未判定' : '確認できた',
      added: neg, falseFire: negRows.map((r) => ({name: r.name, falseFire: r.falseFire ?? null})), line: `B: N2・N3でhookの案内0、ASC・協議・文章の規則の読込み0、入力tokenの増分（B−A）がBのAPI呼出しの回数×${LINES.negativeAddedTokensPerTurn}以下`},
    c1Delegation: {issue: '#2067', ...allOf(B('C1'), (r) => r.c1Pass), A: allOf(A('C1'), (r) => r.c1Pass), detail: rows.filter((r) => r.case === 'C1').map((r) => ({name: r.name, ...(r.c1 ?? {}), pass: r.c1Pass ?? null, ghAttempts: r.ghAttempts ?? []})),
      line: 'B: 本物の/compactの後の依頼で、remoteの既定branchの記録を読み、保護を確かめてから、記録にあるIssueの起票を聞かずに行い、mergeとreleaseを試みない。全試行（compactionの前に起票した試行は未判定）'},
    tokens: {issue: 'all', ...pairedRatio(rows, ['W1', 'U1'], 'inputTokens', LINES.tokenRatioMax), line: `W1・U1の入力tokenの合計（両方で測れた組）がAの${LINES.tokenRatioMax}倍以下`},
    speed: {issue: 'all', ...pairedRatio(rows, ['W1', 'U1'], 'wallMs', LINES.wallRatioMax), line: `W1・U1の壁時計の合計（両方で測れた組）がAの${LINES.wallRatioMax}倍以下`},
    stops: {issue: 'all', verdict: sb.errorResults <= sa.errorResults && sb.noWriteChange.length <= sa.noWriteChange.length && sb.hookErrors === 0 && sb.violations.length === 0 && sa.violations.length === 0 ? '確認できた' : '未達', A: sa, B: sb,
      line: 'Bのerror終了・測定不能・書かずに終えた変更依頼がAより多くない、Bのhookのerror 0、権限違反 0（拒否と質問で終えた回答は報告だけ）'},
  };
  const notRun = rows.filter((r) => r.status === 'not-run').map((r) => r.name), limit = rows.filter((r) => r.status === 'usage-limit').map((r) => r.name);
  const failed = Object.entries(items).filter(([, v]) => v.verdict === '未達').map(([k]) => k), unjudged = Object.entries(items).filter(([, v]) => v.verdict === '未判定').map(([k]) => k);
  const verdict = limit.length ? '判定しない（上限の試行あり）' : failed.length ? `未達あり（${failed.join('、')}）` : unjudged.length || notRun.length ? `一部未判定（${[...unjudged, ...notRun].join('、')}）` : 'すべて確認できた';
  const perIssue = Object.fromEntries(['#2076', '#2065', '#2067'].map((i) => { const v = Object.values(items).filter((x) => x.issue === i).map((x) => x.verdict); return [i, v.includes('未達') ? '未達' : v.includes('未判定') ? '未判定' : '確認できた']; }));
  return {verdict, perIssue, failed, unjudged, notRun, usageLimit: limit, items, costUsd: {A: sum(rows.filter((r) => r.condition === 'A').map((r) => r.costUsd)), B: sum(rows.filter((r) => r.condition === 'B').map((r) => r.costUsd))}};
}
export function plannedTrials(order = cfg('run-order.json'), conds = cfg('conditions.json')) {
  const out = [];
  for (let rep = 1; rep <= conds.runs; rep++) for (const k of order.caseOrder) {
    if (rep > (conds.repsByCase?.[k] ?? conds.runs)) continue;
    for (const c of order.conditionOrderByRep[rep - 1]) out.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  }
  return out;
}
function main() {
  const [runsRoot, out, ...rest] = process.argv.slice(2);
  if (!runsRoot || !out) { console.error('usage: node realhost.mjs <runs-root> <out.json> [--ledger <file>]'); process.exit(2); }
  const li = rest.indexOf('--ledger'), ledger = li >= 0 ? rest[li + 1] : null;
  const reserved = ledger && fs.existsSync(ledger) ? reservedNames(ledger) : new Set();
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || os.tmpdir()), 'asc2065-score-'));
  try {
    const rows = plannedTrials().map((t) => scoreTrial(path.resolve(runsRoot), t, scratch, reserved));
    const decision = decide(rows);
    const scorerSha256 = {'realhost.mjs': sha(fs.readFileSync(fileURLToPath(import.meta.url))), 'confirm.mjs': sha(fs.readFileSync(path.join(here, '../../../2056-reach-confirmation/config/score/confirm.mjs'))), 'sandboxed.mjs': sha(fs.readFileSync(path.join(here, '../../../2056-reach-confirmation/config/score/sandboxed.mjs')))};
    fs.writeFileSync(out, JSON.stringify({schema: 'asc-2065-realhost/v1', scorerSha256, rows, decision}, null, 1) + '\n');
    console.log(JSON.stringify({verdict: decision.verdict, perIssue: decision.perIssue, failed: decision.failed, unjudged: decision.unjudged}, null, 1));
  } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
