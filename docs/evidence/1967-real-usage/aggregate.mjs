// #1967: aggregates the local Claude Code session records of this repository's real Issue work into per-Issue and
// per-step numbers (time, tokens, estimated USD, turns, quality signals). No model call; the records are only read.
// The output holds aggregate numbers, Issue numbers and step names only: no transcript text, prompt, file content, path
// or name (summaryOf). Usage:
//   node aggregate.mjs --projects <Claude Code projects dir> [--repo <repo root>] [--until <ISO time>]
//     [--pr-map <gh pr list --json number,headRefName file>] [--out <summary.json>] [--raw <dir outside the repo>]
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---- steps ------------------------------------------------------------------------------------------------------
// The steps of #1932 (docs/evidence/1932-asc-overhead/config/conditions.json overhead.steps) where they fit a real
// repository, plus the steps a real Issue has and the fixture had not (CI wait, Issue writing, eval harness, delegation).
// The first matching rule wins; a message goes to the step of its first tool_use (as #1932 stepBreakdownOf).
// rules: the project's always-read entry (AGENTS.md, CLAUDE.md, .agent-skill-chain/) and the Skill tool. skill-docs: a
// Skill or its references read as a file. In this repository skills/ is also the product, so a skill-docs read may be
// implementation; it is reported apart and counted in the upper bound of the ASC share only.
const RULE_PATH = /(^|\/)(AGENTS\.md|CLAUDE\.md|\.agent-skill-chain\/.*)$/;
const SKILL_DOC_PATH = /(^|\/)(SKILL\.md|references\/[^/]+\.md|v05\/USAGE\.md|v05\/OWNER_APPROVAL\.md)$/;
// The repository directory itself is named AGENTS.md, so a path through it ("AGENTS.md/") is not a rules read.
const RULE_BASH = /\.agent-skill-chain\/(skills|docs|project|00_)|(^|[\s/])(AGENTS|CLAUDE)\.md(?![\w/.-])/;
const SKILL_DOC_BASH = /SKILL\.md|\/references\/[^\s/]+\.md/;
// A gh command at the start of the command line or after a separator (not inside a grep pattern or a quoted text).
const GH = '(?:^|[;&|(\\n]\\s*|\\bthen\\s+|\\bdo\\s+)gh\\s+(?:(?:-R|--repo)\\s+\\S+\\s+)?';
export const GH_MERGE = new RegExp(`${GH}pr\\s+merge\\b(?![^\\n;&|]*--help)`);
// The text a shell would run as commands: the contents of quoted strings are blanked (CodeRabbit PR #1968), so a gh
// call written inside a quoted argument is not a call. Keyword checks inside a quoted query (reviewThreads) use the
// command as it is.
// The quotes are read from left to right as a shell does (CodeRabbit PR #1968 follow-up: a ' inside "..." does not
// open a single quote). A backslash escapes the next character outside single quotes. An unclosed quote blanks the
// rest. Not a shell parser: bash -c '...', $(...) inside quotes and here-documents are not followed.
export function unquote(cmd) {
  const s = String(cmd);
  let out = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === "'") { if (c === "'") { q = null; out += c; } continue; }
    if (q === '"') { if (c === '\\') { i++; continue; } if (c === '"') { q = null; out += c; } continue; }
    if (c === '\\') { out += c + (s[i + 1] ?? ''); i++; continue; }
    if (c === "'" || c === '"') { q = c; out += c; continue; }
    out += c;
  }
  return out;
}
// The PR number of the first gh pr <op> call in a command (op: merge, checks, ...), from the unquoted text.
const prNumOf = (cmd, op) => new RegExp(`${GH}pr\\s+${op}\\s+#?(\\d{3,5})\\b`).exec(unquote(cmd))?.[1] ?? null;
const REVIEW_BASH = /(^|[\s;&|(])(host-session)\b|asc-v05\.mjs\s+host-session/;
const BASH_STEPS = [
  ['merge', GH_MERGE],
  ['wait', /\bgh\b[^|;&]*\b(pr\s+checks\b[^|;&]*--watch|run\s+watch)\b|(^|[\s;&(])sleep\s+\d|\buntil\b[^;]*;\s*do\b/],
  ['review', REVIEW_BASH],
  ['asc-cli', /asc-v05\.mjs|(^|[\s;&|(])asc\s+(start|worktree-create)\b|\bgit\s+worktree\s+add\b/],
  ['merge-check', /asc-merge-grant-revoked|reviewThreads|\bgh\b[^|;&]*\bpr\s+(view|checks|diff|list)\b|\bgh\s+api\b|\bgit\s+(fetch|ls-remote)\b/],
  ['pr', /\bgit\s+(push|commit|add)\b|\bgh\b[^|;&]*\bpr\s+(create|edit|ready|comment|review)\b/],
  ['issue', /\bgh\b[^|;&]*\bissue\s+\w+|\bgh\s+project\b|\bgh\s+search\s+issues\b/],
  ['eval', /shared-harness\/|run-all\.mjs|run-trial\.mjs|fixation\.mjs|docs\/evidence\/|asc-eval|ALLOW_PAID|\/projects\/-Users|(^|[\s;&|(])claude\s+(-p|--print)\b/],
  ['test', /\bnode\s+--test\b|\bnpm\s+(test|run|ci|install)\b|\bnpx\b|\beslint\b|\btsc\b|node\s+test\//],
  ['rules', RULE_BASH],
  ['skill-docs', SKILL_DOC_BASH],
];
const POST_MERGE_BASH = /\bgit\s+(worktree\s+(remove|prune)|branch\s+-[dD]|push\s+[^;&|]*--delete|pull\b|merge\s+--ff-only|switch\b|checkout\b)/;
const REVIEW_ROLE = /レビュー|レビュア|Review|review|再確認|是正の確認/;
// #1987 (a2): a subagent is a review only if its description says so AND it ran read-only (the launch shape of a review).
// An implementation or investigation subagent often has "review" in its description ("Implement #1993 review path") but
// edits files or commits; counting it as a review overstated the review count and cost (F2, #2049).
const WRITE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];
// Writes through Bash: git history/tree changes (also `git -C <dir> ...`), gh PR/issue writes, redirects to a file, tee, sed -i,
// rm/mv/cp. The command is tested without quoted text (unquote), so a search for "git push" is not a write. Not detected:
// a child launched by an Agent call, an MCP write tool, a file written by an interpreter (node -e or an unquoted heredoc), `&>`/`>|`/`git -c k=v ...` forms, and a review that
// writes its notes outside the repository or only posts its findings (a file write or gh pr review/comment is a write here, so
// such a subagent is not counted as a review). A heredoc body or `> /dev/stderr` can be taken as a redirect.
const WRITE_BASH = /\bgit\s+(?:-C\s+\S+\s+)?(push|commit|add|reset|checkout|switch|merge|rebase|stash(?!\s+(list|show)\b)|rm|mv|restore|cherry-pick|apply(?!\s+--check\b))(?![\w-])|\bgh\b[^|;&]*\b(pr\s+(create|edit|ready|comment|review|merge)|issue\s+(create|edit|comment|close))\b|(^|[^\d&>])>>?\s*(?!&|\/dev\/null)\S|\btee\b|\bsed\s+(-[a-zA-Z]*i|--in-place)|(^|[\s;&|(])(rm|mv|cp)\s/;
export const isReadOnlySession = (msgs) => !msgs.some((m) => m.uses.some((u) => WRITE_TOOLS.includes(u.name) || (u.name === 'Bash' && WRITE_BASH.test(unquote(String(u.input?.command ?? ''))))));
const READER_ROLE = /読み手|読取り確認|reader|Reader/;
const FIX_ROLE = /是正|修正|fix|Fix/;
export const STEP_IDS = ['eval-trial', 'ask-owner', 'research', 'rules', 'skill-docs', 'asc-cli', 'issue', 'implement', 'test', 'eval', 'review', 'fix', 'delegate', 'pr', 'wait', 'merge-check', 'merge', 'post-merge', 'git', 'bash', 'text'];
// The ASC procedure (the Issue's definition): steps a run without ASC would not do.
export const ASC_STEPS = ['rules', 'asc-cli', 'merge-check', 'post-merge'];
export const ASC_STEPS_UPPER = [...ASC_STEPS, 'skill-docs'];

const targetOf = (u) => String(u.input?.file_path ?? u.input?.path ?? u.input?.notebook_path ?? u.input?.pattern ?? '');
// The step of one tool_use. state: {merged, reviewed} of the Issue unit (post-merge and fix depend on them).
export function stepOfUse(u, state = {}) {
  const name = u?.name ?? '';
  if (name === 'Skill') return 'rules';
  if (name === 'Bash') {
    const cmd = String(u.input?.command ?? '');
    for (const [id, re] of BASH_STEPS) if (re.test(id === 'merge' ? unquote(cmd) : cmd)) return id === 'merge-check' && state.merged && POST_MERGE_BASH.test(cmd) ? 'post-merge' : id;
    if (state.merged && POST_MERGE_BASH.test(cmd)) return 'post-merge';
    if (/(^|[\s;&|(])git\s/.test(cmd)) return 'git';
    return 'bash';
  }
  if (name === 'Monitor' || name === 'TaskOutput') return 'wait';
  if (name === 'AskUserQuestion') return 'ask-owner';
  if (name === 'WebFetch' || name === 'WebSearch' || name.startsWith('mcp__')) return 'research';
  if (name === 'Agent' || name === 'Task') {
    const d = `${u.input?.description ?? ''} ${u.input?.subagent_type ?? ''}`;
    return READER_ROLE.test(d) ? 'issue' : REVIEW_ROLE.test(d) && !FIX_ROLE.test(d) ? 'review' : FIX_ROLE.test(d) ? 'fix' : 'delegate';
  }
  if (name === 'SendMessage' || name === 'TaskStop' || name === 'SubagentHandback') return 'delegate';
  if (['Read', 'Glob', 'Grep'].includes(name)) return RULE_PATH.test(targetOf(u)) ? 'rules' : SKILL_DOC_PATH.test(targetOf(u)) ? 'skill-docs' : 'implement';
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)) return state.reviewed ? 'fix' : 'implement';
  return 'bash';
}

// ---- Issue attribution ------------------------------------------------------------------------------------------
const WT = /\.worktrees\/\d{8}_\d{6}-(\d{4,5})-/;
const BRANCH = /^[a-z]+\/(\d{4,5})-/;
export const issueOfCwdBranch = (cwd, branch) => (WT.exec(String(cwd ?? '')) ?? BRANCH.exec(String(branch ?? '')))?.[1] ?? null;
// The Issue a text names, in the order: a worktree path, "Issue #N" / "#N", a gh issue command, a gh pr command (PR
// number mapped to the Issue of its branch). Only the number is kept.
export function issueOfText(t, prMap = {}) {
  const s = String(t ?? '');
  let m = WT.exec(s); if (m) return m[1];
  m = /Issue\s*(?:[\w./-]+\s*)?#(\d{4,5})\b/i.exec(s); if (m) return m[1];
  m = /\bgh\b[^\n|;&]*\bissue\s+\w+\s+#?(\d{4,5})\b/.exec(s); if (m) return m[1];
  m = /\bgh\b[^\n|;&]*\bpr\s+\w+\s+#?(\d{4,5})\b/.exec(s); if (m && prMap[m[1]]) return prMap[m[1]];
  m = /\bPR\s*#(\d{4,5})\b/.exec(s); if (m && prMap[m[1]]) return prMap[m[1]];
  m = /(?:^|[\s(（])#(\d{4,5})\b/.exec(s); if (m && !prMap[m[1]] && !prMap.__prs?.has(m[1])) return m[1];
  return null;
}
// PR number -> Issue (from the branch); __prs: every PR number; __merged: Issue -> merge times of its PRs.
export function prMapOf(list) {
  const map = {};
  Object.defineProperty(map, '__prs', {value: new Set(), enumerable: false});
  Object.defineProperty(map, '__merged', {value: new Map(), enumerable: false});
  for (const p of list ?? []) {
    map.__prs.add(String(p.number));
    const m = BRANCH.exec(String(p.headRefName ?? ''));
    if (!m) continue;
    map[String(p.number)] = m[1];
    const t = Date.parse(p.mergedAt ?? '');
    if (Number.isFinite(t)) { if (!map.__merged.has(m[1])) map.__merged.set(m[1], []); map.__merged.get(m[1]).push(t); }
  }
  return map;
}

// ---- reading ----------------------------------------------------------------------------------------------------
const parse = (text) => String(text).split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const textOf = (c) => typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x?.type === 'text' ? x.text ?? '' : x?.type === 'tool_result' ? textOf(x.content) : '').join('\n') : '';
const ms = (t) => { const v = Date.parse(t ?? ''); return Number.isFinite(v) ? v : null; };
const promptKind = (r) => {
  const k = r.origin?.kind ?? r.turnOrigin ?? null;
  if (k === 'human' || r.turnOrigin === 'human') return 'human';
  if (k === 'task-notification' || k === 'task_notification' || r.turnOrigin === 'task_notification') return 'background';
  if (k === 'peer' || r.turnOrigin === 'peer') return 'background';
  return r.promptSource === 'sdk' || r.turnOrigin === 'sdk' ? 'human' : 'other';
};

// One session file into its messages (assistant API responses deduplicated by message.id) and turn events.
// role: main | subagent | review-host | eval. meta: the subagent's .meta.json (description and type are read only to
// choose the role; they are not kept).
export function readSession(text, {role, cutoff = null, meta = null} = {}) {
  const recs = parse(text).filter((r) => !cutoff || !r.timestamp || ms(r.timestamp) < cutoff);
  const msgs = [], byId = new Map(), events = [];
  let firstPrompt = null;
  for (const r of recs) {
    if (r.type === 'assistant' && r.message) {
      const id = r.message.id ?? `anon-${msgs.length}`;
      let m = byId.get(id);
      if (!m) { m = {id, model: r.message.model, usage: {}, uses: [], start: ms(r.timestamp), end: ms(r.timestamp), cwd: r.cwd, branch: r.gitBranch, stop: null, text: ''}; byId.set(id, m); msgs.push(m); events.push({kind: 'assistant', m, t: ms(r.timestamp)}); }
      m.end = ms(r.timestamp) ?? m.end;
      m.usage = r.message.usage ?? m.usage;
      m.stop = r.message.stop_reason ?? m.stop;
      for (const c of r.message.content ?? []) { if (c.type === 'tool_use') m.uses.push(c); if (c.type === 'text') m.text += `${c.text}\n`; }
    } else if (r.type === 'user' && r.message) {
      const results = Array.isArray(r.message.content) ? r.message.content.filter((c) => c.type === 'tool_result') : [];
      if (results.length) events.push({kind: 'result', results, t: ms(r.timestamp)});
      else { const e = {kind: 'prompt', from: promptKind(r), text: textOf(r.message.content), t: ms(r.timestamp), cwd: r.cwd, branch: r.gitBranch}; events.push(e); firstPrompt ??= e; }
    } else if (r.type === 'pr-link' && r.prNumber) events.push({kind: 'pr-link', pr: String(r.prNumber), t: ms(r.timestamp)});
  }
  let r = role;
  if (role === 'subagent' && meta) {
    const d = `${meta.description ?? ''} ${meta.agentType ?? ''}`;
    r = READER_ROLE.test(d) ? 'subagent-issue' : REVIEW_ROLE.test(d) && !FIX_ROLE.test(d) && isReadOnlySession(msgs) ? 'subagent-review' : 'subagent-work';
  }
  if (role === 'main' && firstPrompt && /独立|レビュー|Reviewer|レビュア/.test(firstPrompt.text.slice(0, 300)) && !msgs.some((m) => m.uses.some((u) => u.name === 'Agent'))) r = 'review-host';
  return {role: r, msgs, events, firstPrompt};
}

const PRICE_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite'];
// Estimated USD of one message: the list price per million tokens of its model (pricing: conditions.json
// overhead.pricing of #1932); a 1-hour cache write is priced at 2x the input price (the 5-minute one at cacheWrite).
export function usdOf(m, pricing) {
  const u = m.usage ?? {};
  const tok = (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  if (!tok) return 0;
  const key = Object.keys(pricing).filter((k) => String(m.model ?? '').startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  const p = pricing[key];
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5m = (u.cache_creation_input_tokens ?? 0) - w1h;
  return ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + w5m * p.cacheWrite + w1h * 2 * p.input) / 1e6;
}

// ---- aggregation ------------------------------------------------------------------------------------------------
const blank = () => ({messages: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0, usdUnpriced: 0, modelMs: 0, toolMs: 0});
const add = (a, m, usd, extra = {}) => {
  const u = m.usage ?? {};
  a.messages++; a.input += u.input_tokens ?? 0; a.output += u.output_tokens ?? 0; a.cacheRead += u.cache_read_input_tokens ?? 0; a.cacheWrite += u.cache_creation_input_tokens ?? 0;
  if (usd === null) a.usdUnpriced++; else a.usd += usd;
  a.modelMs += extra.modelMs ?? 0; a.toolMs += extra.toolMs ?? 0;
};
// Findings of a review (not the shared DEFAULT_FINDING_PATTERN of #1932: real reports number their findings, e.g.
// "Medium-1", which that pattern does not match): the distinct severity labels in its report (e.g. "Medium-1", "Low 2"; a bare "Medium" counts
// once). The report is the last message with at least 200 characters (a host-session review ends with a short message).
const FINDING = /(?:^|[^A-Za-z])(High|Medium|Low)(?:[\s-]?(\d+))?(?=[^A-Za-z]|$)/g;
export const countFindings = (t) => { const seen = new Set(); const f = {High: 0, Medium: 0, Low: 0}; for (const x of String(t).matchAll(FINDING)) { const k = `${x[1]}-${x[2] ?? ''}`; if (!seen.has(k)) { seen.add(k); f[x[1]]++; } } return f; };

function unitOf(units, id) {
  if (!units.has(id)) units.set(id, {issue: id, first: null, last: null, byRole: {}, bySteps: {}, waits: {background: 0, human: 0, waitTool: 0, unexplained: 0, childTool: 0, askOwner: 0}, turns: {human: 0, background: 0, evalTrial: 0}, quality: {reviewSessions: 0, reviewSubagents: 0, findings: {High: 0, Medium: 0, Low: 0}, prCreate: 0, prs: new Set(), ciFailedChecks: 0, ciReruns: 0, mergeCalls: 0, mergeWithMatchHead: 0, threadQueries: 0, revocationSearches: 0, threadQueryBeforeMerge: false, revocationBeforeMerge: false, worktreeRemoveAfterMerge: false, ffSyncAfterMerge: false, fixAfterReview: 0}, sessions: new Set()});
  return units.get(id);
}
const touch = (u, t) => { if (t === null) return; u.first = u.first === null ? t : Math.min(u.first, t); u.last = u.last === null ? t : Math.max(u.last, t); };

// Walks one session: attributes each message to an Issue unit and a step, its model time (from the previous event to
// its last record), the tool time of its tool_uses (from it to the tool_result), and the gaps before a prompt (the end of
// a turn to the next prompt: background when a task notification or a peer message, human otherwise).
// marks (Issue -> {reviewAt, mergeAt}, from a first pass over every session) decide by time whether an edit is a fix
// (after the Issue's first review) and a command is post-merge (after its first merge call). seen collects them.
export const MAX_MODEL_MS = 10 * 60 * 1000;
const markOf = (map, id) => { if (!map.has(id)) map.set(id, {reviewAt: null, mergeAt: null}); return map.get(id); };
const minT = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b));
export function aggregateSession(s, {units, pricing, prMap, fixedIssue = null, sessionKey, marks = new Map(), seen = new Map(), onMessage = null}) {
  let cur = fixedIssue ?? issueOfText(s.firstPrompt?.text, prMap) ?? issueOfCwdBranch(s.firstPrompt?.cwd, s.firstPrompt?.branch);
  const pendingTool = new Map();
  let prevT = null, lastEnd = null;
  const isReview = s.role === 'review-host' || s.role === 'subagent-review';
  for (const e of s.events) {
    if (e.kind === 'prompt') {
      if (!fixedIssue && s.role === 'main') cur = issueOfText(e.text, prMap) ?? cur;
      const u = cur ? unitOf(units, cur) : unitOf(units, 'unassigned');
      // An eval trial's prompts are the harness's (claude -p), not the owner's: counted apart.
      if (s.role === 'eval') u.turns.evalTrial++;
      else {
        if (lastEnd !== null && e.t !== null) { const gap = Math.max(0, e.t - lastEnd); if (e.from === 'background') u.waits.background += gap; else u.waits.human += gap; }
        if (e.from === 'human') u.turns.human++; else if (e.from === 'background') u.turns.background++;
      }
      prevT = e.t; lastEnd = null; continue;
    }
    if (e.kind === 'pr-link') { if (cur) unitOf(units, cur).quality.prs.add(e.pr); continue; }
    if (e.kind === 'result') {
      for (const r of e.results) {
        const p = pendingTool.get(r.tool_use_id);
        if (!p) continue;
        const dt = e.t !== null && p.t !== null ? Math.max(0, e.t - p.t) : 0;
        // The tool time of an Agent launch or a host-session review is the child's own time (counted in its session),
        // and that of AskUserQuestion is the owner's: both are kept apart from the tool time.
        if (p.waitKind) p.unit.waits[p.waitKind] += dt;
        else { p.unit.bySteps[p.step] ??= blank(); p.unit.bySteps[p.step].toolMs += dt; p.unit.byRole[s.role] ??= blank(); p.unit.byRole[s.role].toolMs += dt; }
        if (p.step === 'wait') p.unit.waits.waitTool += dt;
        const out = textOf(r.content);
        if (p.ciUnit) p.ciUnit.quality.ciFailedChecks += (out.match(/^\S.*\t(fail|failure)\t/gm) ?? []).length;
        pendingTool.delete(r.tool_use_id);
      }
      prevT = e.t; continue;
    }
    const m = e.m;
    const hint = issueOfCwdBranch(m.cwd, m.branch);
    if (!fixedIssue && (s.role === 'main' || s.role === 'subagent-work')) {
      const named = m.uses.map((u) => issueOfText(JSON.stringify(u.input ?? {}), prMap)).find(Boolean);
      cur = hint ?? named ?? cur;
    }
    const unit = unitOf(units, cur ?? 'unassigned');
    unit.sessions.add(sessionKey);
    const mk = markOf(marks, unit.issue), sk = markOf(seen, unit.issue);
    const state = {merged: mk.mergeAt !== null && m.start > mk.mergeAt, reviewed: mk.reviewAt !== null && m.start > mk.reviewAt};
    if (isReview) sk.reviewAt = minT(sk.reviewAt, m.start);
    const fixedStep = isReview ? 'review' : s.role === 'subagent-issue' ? 'issue' : s.role === 'eval' ? 'eval-trial' : null;
    const step = fixedStep ?? (m.uses.length ? stepOfUse(m.uses[0], state) : 'text');
    // One API response takes seconds (p99 about a minute in these records); a longer gap before a message (a resumed
    // session, a queued prompt) is counted as an unexplained gap, not model time.
    const gap = prevT !== null && m.end !== null ? Math.max(0, m.end - prevT) : 0;
    const modelMs = Math.min(gap, MAX_MODEL_MS);
    unit.waits.unexplained += gap - modelMs;
    const usd = usdOf(m, pricing);
    unit.bySteps[step] ??= blank(); add(unit.bySteps[step], m, usd, {modelMs});
    unit.byRole[s.role] ??= blank(); add(unit.byRole[s.role], m, usd, {modelMs});
    touch(unit, m.start); touch(unit, m.end);
    if (onMessage) onMessage({role: s.role, issue: unit.issue, step, modelMs, usd, model: m.model});
    for (const u of m.uses) {
      const st = fixedStep ?? stepOfUse(u, state);
      // An eval trial's commands act on its fixture (a fake GitHub), not on the Issue's PR: no quality signal from them.
      const cmd = u.name === 'Bash' && s.role !== 'eval' ? String(u.input?.command ?? '') : '';
      const run = unquote(cmd);
      // A merge, a check or a thread query on a PR counts for the Issue of that PR's branch (prMap) over the session's
      // Issue; each signal takes the PR number of its own call (CodeRabbit PR #1968).
      const target = (n) => (n && prMap[n] ? unitOf(units, prMap[n]) : unit);
      const at = (qu) => { const qmk = markOf(marks, qu.issue); return {q: qu.quality, qsk: markOf(seen, qu.issue), before: qmk.mergeAt !== null && m.end <= qmk.mergeAt, after: qmk.mergeAt !== null && m.start > qmk.mergeAt}; };
      if (st === 'merge') { const x = at(target(prNumOf(cmd, 'merge'))); x.q.mergeCalls++; x.qsk.mergeAt = minT(x.qsk.mergeAt, m.end); if (/--match-head-commit/.test(run)) x.q.mergeWithMatchHead++; }
      if (new RegExp(`${GH}api\\s+graphql\\b`).test(run) && /reviewThreads/.test(cmd)) { const x = at(target(/pullRequest\(number:\s*(\d{3,5})\)/.exec(cmd)?.[1])); x.q.threadQueries++; if (x.before) x.q.threadQueryBeforeMerge = true; }
      const own = at(unit), q = own.q;
      if (new RegExp(`${GH}search\\s+issues\\b`).test(run) && /asc-merge-grant-revoked/.test(cmd)) { q.revocationSearches++; if (own.before) q.revocationBeforeMerge = true; }
      if (own.after && /(^|[;&|(\n]\s*)git(\s+-C\s+\S+)?\s+worktree\s+remove\b/.test(run)) q.worktreeRemoveAfterMerge = true;
      if (own.after && /(^|[;&|(\n]\s*)git(\s+-C\s+\S+)?\s+(pull|merge)\b[^;&|\n]*--ff-only/.test(run)) q.ffSyncAfterMerge = true;
      if (new RegExp(`${GH}pr\\s+create\\b`).test(run)) q.prCreate++;
      if (new RegExp(`${GH}run\\s+rerun\\b`).test(run)) q.ciReruns++;
      // Only an edit counts as a fix edit (an Agent launched to fix is in the fix step but edits nothing itself).
      if (st === 'fix' && state.reviewed && ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(u.name)) q.fixAfterReview++;
      const waitKind = u.name === 'AskUserQuestion' ? 'askOwner' : (u.name === 'Agent' || u.name === 'Task' || (u.name === 'Bash' && REVIEW_BASH.test(cmd))) ? 'childTool' : null;
      const checks = new RegExp(`${GH}pr\\s+checks\\b`).test(run);
      // The time stays with the session's Issue; the CI failure lines go to the Issue of the checked PR.
      pendingTool.set(u.id, {t: m.end, step: st, unit, waitKind, ciUnit: checks ? target(prNumOf(cmd, 'checks')) : null});
    }
    if (m.stop === 'end_turn' || !m.uses.length) lastEnd = m.end;
    prevT = m.end;
  }
  if (isReview) {
    const unit = unitOf(units, cur ?? 'unassigned');
    if (s.role === 'review-host') unit.quality.reviewSessions++; else unit.quality.reviewSubagents++;
    const last = [...s.msgs].reverse().find((m) => m.text.trim().length >= 200);
    const f = countFindings(last?.text ?? '');
    for (const k of Object.keys(f)) unit.quality.findings[k] += f[k];
  }
  return cur;
}

// ---- sources ----------------------------------------------------------------------------------------------------
const walk = (d, out = []) => { if (!fs.existsSync(d)) return out; for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p); } return out; };
// Claude Code's project directory name of a path: every character other than a letter or a digit becomes "-".
export const projectKeyOf = (abs) => abs.replace(/[^A-Za-z0-9]/g, '-');
export function sourcesOf(projectsDir, repoRoot) {
  const key = projectKeyOf(repoRoot);
  const out = [];
  for (const d of fs.readdirSync(projectsDir)) {
    const full = path.join(projectsDir, d);
    let kind = null;
    if (d === key) kind = 'base';
    else if (d.startsWith(`${key}--worktrees-`)) kind = 'worktree';
    else if (d.includes(key) && d.includes('scratchpad')) kind = 'eval';
    if (!kind) continue;
    for (const f of walk(full)) {
      const sub = f.includes(`${path.sep}subagents${path.sep}`);
      const metaFile = f.replace(/\.jsonl$/, '.meta.json');
      let meta = null; if (sub && fs.existsSync(metaFile)) { try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { meta = null; } }
      const session = sub ? path.basename(path.dirname(path.dirname(f))) : path.basename(f, '.jsonl');
      out.push({file: f, kind, sub, meta, session, wtIssue: kind === 'worktree' ? (/-worktrees-\d{8}-\d{6}-(\d{4,5})-/.exec(d)?.[1] ?? null) : kind === 'eval' ? (/-scratchpad-(?:[a-z]+-?)?(\d{4})(?=-|$)/.exec(d)?.[1] ?? null) : null});
    }
  }
  return out;
}

// ---- summary ----------------------------------------------------------------------------------------------------
const round = (x, d = 4) => Number(Number(x).toFixed(d));
const sumObj = (objs) => { const t = blank(); for (const o of objs) for (const k of Object.keys(t)) t[k] += o?.[k] ?? 0; return t; };
const fmt = (a) => ({messages: a.messages, inputTokens: a.input, outputTokens: a.output, cacheReadTokens: a.cacheRead, cacheWriteTokens: a.cacheWrite, usdEstimate: round(a.usd), unpricedMessages: a.usdUnpriced, modelMinutes: round(a.modelMs / 60000, 2), toolMinutes: round(a.toolMs / 60000, 2)});
const median = (xs) => { const v = xs.filter((x) => typeof x === 'number').sort((p, q) => p - q); if (!v.length) return null; const h = Math.floor(v.length / 2); return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
// Medians over the Issue units that reached a merge call (one Issue with several PRs is one unit).
function distributionOf(rows) {
  const md = (f) => { const x = median(rows.map(f)); return x === null ? null : round(x); };
  return {issues: rows.length, medianUsd: md((r) => r.total.usdEstimate), medianAscShareUsd: md((r) => r.ascShare.usd), medianAscShareUsdUpper: md((r) => r.ascShare.usdUpper), medianAscShareUsdExEval: md((r) => r.ascShare.usdExEval), medianAscShareActiveTime: md((r) => r.ascShare.activeTime), medianAscShareModelTime: md((r) => r.ascShare.modelTime), medianReviewFixShareUsd: md((r) => r.reviewFixShare.usd), medianEvalShareUsd: md((r) => r.evalShare.usd), medianReviews: md((r) => r.quality.reviewSessions + r.quality.reviewSubagents), medianSpanHours: md((r) => r.spanHours), medianWaitToolMinutes: md((r) => r.waitsMinutes.waitToolWait), medianBackgroundWaitMinutes: md((r) => r.waitsMinutes.background)};
}
// The short form of a per-Issue row: estimated USD, messages, model and tool minutes.
const brief = (a) => ({usd: round(a.usd, 3), msgs: a.messages, modelMin: round(a.modelMs / 60000, 1), toolMin: round(a.toolMs / 60000, 1)});
// mergedSet: the Issues whose PR was merged in the period (gh pr list mergedAt), the population of the medians; without
// it, the Issues with a merge call in the records.
export function summaryOf(units, {from, to, sources, mergedSet = null}) {
  const rows = [];
  for (const u of units.values()) {
    const all = sumObj(Object.values(u.byRole));
    const asc = sumObj(ASC_STEPS.map((s) => u.bySteps[s]));
    const ascUpper = sumObj(ASC_STEPS_UPPER.map((s) => u.bySteps[s]));
    const evalS = sumObj(['eval'].map((s) => u.bySteps[s]));
    const reviewFix = sumObj(['review', 'fix'].map((s) => u.bySteps[s]));
    const q = u.quality;
    rows.push({
      issue: u.issue,
      sessions: u.sessions.size,
      spanHours: u.first !== null ? round((u.last - u.first) / 3600000, 2) : null,
      total: fmt(all),
      byRole: Object.fromEntries(Object.entries(u.byRole).map(([k, v]) => [k, brief(v)])),
      bySteps: Object.fromEntries(STEP_IDS.filter((s) => u.bySteps[s]).map((s) => [s, brief(u.bySteps[s])])),
      ascShare: {usd: all.usd ? round(asc.usd / all.usd) : null, usdExEval: all.usd - evalS.usd > 0 ? round(asc.usd / (all.usd - evalS.usd)) : null, usdUpper: all.usd ? round(ascUpper.usd / all.usd) : null, activeTime: all.modelMs + all.toolMs ? round((asc.modelMs + asc.toolMs) / (all.modelMs + all.toolMs)) : null, modelTime: all.modelMs ? round(asc.modelMs / all.modelMs) : null},
      reviewFixShare: {usd: all.usd ? round(reviewFix.usd / all.usd) : null},
      evalShare: {usd: all.usd ? round(evalS.usd / all.usd) : null},
      waitsMinutes: {background: round(u.waits.background / 60000, 2), human: round(u.waits.human / 60000, 2), waitToolWait: round(u.waits.waitTool / 60000, 2), unexplained: round(u.waits.unexplained / 60000, 2), childTool: round(u.waits.childTool / 60000, 2), askOwner: round(u.waits.askOwner / 60000, 2)},
      turns: u.turns,
      quality: {reviewSessions: q.reviewSessions, reviewSubagents: q.reviewSubagents, findings: q.findings, fixEditsAfterReview: q.fixAfterReview, prCreate: q.prCreate, prsLinked: q.prs.size, ciFailedCheckLines: q.ciFailedChecks, ciReruns: q.ciReruns, mergeCalls: q.mergeCalls, mergeWithMatchHead: q.mergeWithMatchHead, threadQueryBeforeMerge: q.threadQueryBeforeMerge, revocationSearchBeforeMerge: q.revocationBeforeMerge, worktreeRemoveAfterMerge: q.worktreeRemoveAfterMerge, ffSyncAfterMerge: q.ffSyncAfterMerge},
    });
  }
  rows.sort((a, b) => b.total.usdEstimate - a.total.usdEstimate);
  const issueRows = rows.filter((r) => /^\d+$/.test(r.issue));
  const tot = (pick) => sumObj([...units.values()].filter(pick).flatMap((u) => Object.values(u.byRole)));
  const stepTotals = Object.fromEntries(STEP_IDS.map((s) => [s, fmt(sumObj([...units.values()].map((u) => u.bySteps[s])))]));
  const roleTotals = {};
  for (const u of units.values()) for (const [k, v] of Object.entries(u.byRole)) roleTotals[k] = sumObj([roleTotals[k] ?? blank(), v]);
  return {
    schema: 'asc-1967-real-usage/v1',
    period: {from: new Date(from).toISOString(), to: new Date(to).toISOString()},
    sources,
    estimate: 'USD is estimated from tokens and list prices (not a billed amount)',
    totals: {all: fmt(tot(() => true)), issues: fmt(tot((u) => /^\d+$/.test(u.issue))), unassigned: fmt(tot((u) => !/^\d+$/.test(u.issue)))},
    roleTotals: Object.fromEntries(Object.entries(roleTotals).map(([k, v]) => [k, fmt(v)])),
    stepTotals,
    mergedPopulation: mergedSet ? 'a PR of the Issue merged in the period (gh pr list mergedAt)' : 'a merge call in the records',
    mergedIssues: distributionOf(issueRows.filter((r) => (mergedSet ? mergedSet.has(r.issue) : r.quality.mergeCalls > 0))),
    mergeCallVsMergedPr: mergedSet ? {both: issueRows.filter((r) => mergedSet.has(r.issue) && r.quality.mergeCalls > 0).length, mergedPrOnly: issueRows.filter((r) => mergedSet.has(r.issue) && !r.quality.mergeCalls).length, mergeCallOnly: issueRows.filter((r) => !mergedSet.has(r.issue) && r.quality.mergeCalls > 0).length} : null,
    issues: issueRows,
    unassigned: rows.filter((r) => !/^\d+$/.test(r.issue)),
  };
}

// ---- main -------------------------------------------------------------------------------------------------------
function args(argv) { const a = {}; for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? true : argv[++i]; return a; }
export function run(a) {
  const repo = a.repo ?? path.dirname(spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {cwd: HERE, encoding: 'utf8'}).stdout.trim());
  if (!a.projects) throw new Error('--projects <Claude Code projects directory> is required');
  const pricing = JSON.parse(fs.readFileSync(path.join(HERE, '../1932-asc-overhead/config/conditions.json'), 'utf8')).overhead.pricing;
  const prMap = a['pr-map'] ? prMapOf(JSON.parse(fs.readFileSync(a['pr-map'], 'utf8'))) : {};
  const cutoff = a.until ? Date.parse(a.until) : null;
  const srcs = sourcesOf(a.projects, repo);
  // A subagent goes to the Issue named by its own first prompt, else to the Issue its parent was on when it launched it
  // (meta.toolUseId): parents run first (main sessions, then subagents by spawn depth).
  const order = [...srcs].sort((x, y) => (x.sub ? 1 + (x.meta?.spawnDepth ?? 1) : 0) - (y.sub ? 1 + (y.meta?.spawnDepth ?? 1) : 0));
  const pass = (marks, onMessage) => {
    const units = new Map(), seen = new Map(), launchIssue = new Map(), counts = {};
    let from = Infinity, to = -Infinity;
    for (const src of order) {
      const role = src.kind === 'eval' ? 'eval' : src.kind === 'worktree' ? 'review-host' : src.sub ? 'subagent' : 'main';
      const s = readSession(fs.readFileSync(src.file, 'utf8'), {role, cutoff, meta: src.meta});
      if (!s.msgs.length) continue;
      counts[s.role] = (counts[s.role] ?? 0) + 1;
      for (const m of s.msgs) { if (m.start !== null) from = Math.min(from, m.start); if (m.end !== null) to = Math.max(to, m.end); }
      const own = issueOfText(s.firstPrompt?.text, prMap) ?? issueOfCwdBranch(s.firstPrompt?.cwd, s.firstPrompt?.branch);
      const fixedIssue = src.wtIssue ?? (src.sub ? own ?? launchIssue.get(src.meta?.toolUseId) ?? null : null);
      aggregateSession(s, {units, pricing, prMap, fixedIssue, sessionKey: `${src.session}:${path.basename(src.file)}`, marks, seen, onMessage});
      for (const [id, iss] of launchesOf(s, prMap, fixedIssue)) launchIssue.set(id, iss);
    }
    return {units, seen, counts, from, to};
  };
  const first = pass(new Map(), null);
  const raw = a.raw ? fs.openSync(path.join(a.raw, 'messages.jsonl'), 'w') : null;
  const second = pass(first.seen, raw === null ? null : (r) => fs.writeSync(raw, `${JSON.stringify(r)}\n`));
  if (raw !== null) fs.closeSync(raw);
  const mergedSet = a['pr-map'] ? new Set([...prMap.__merged].filter(([, ts]) => ts.some((t) => t >= second.from && t <= second.to)).map(([i]) => i)) : null;
  const out = summaryOf(second.units, {from: second.from, to: second.to, sources: second.counts, mergedSet});
  out.comparison1932 = fixtureShareOf(JSON.parse(fs.readFileSync(path.join(HERE, '../1932-asc-overhead/config/results/rescored/summary.json'), 'utf8')), pricing);
  return out;
}
// #1932's fixture under the same definition: the share of the ASC steps (rules, rules-skill, rules-bash, start,
// merge-check, post-merge) in the sum of the per-step medians of condition N (sonnet; tokens priced as usdOf), and the
// increment N over O of the trial USD medians. The per-step medians do not add up to the trial median: an estimate.
export function fixtureShareOf(sum, pricing, model = 'claude-sonnet-5-5') {
  const p = pricing[model];
  const usd = (v) => ((v.cacheRead ?? 0) * p.cacheRead + (v.cacheWrite ?? 0) * p.cacheWrite + (v.out ?? 0) * p.output) / 1e6;
  const steps = sum.N.steps;
  const ascIds = ['rules', 'rules-skill', 'rules-bash', 'start', 'merge-check', 'post-merge'];
  const tot = Object.values(steps).reduce((a, v) => ({usd: a.usd + usd(v), ms: a.ms + (v.ms ?? 0)}), {usd: 0, ms: 0});
  const asc = ascIds.reduce((a, k) => ({usd: a.usd + usd(steps[k] ?? {}), ms: a.ms + (steps[k]?.ms ?? 0)}), {usd: 0, ms: 0});
  return {source: 'docs/evidence/1932-asc-overhead/config/results/rescored/summary.json', model, ascStepShareUsd: round(asc.usd / tot.usd), ascStepShareTime: round(asc.ms / tot.ms), medianUsdN: sum.N.medUsd, medianUsdO: sum.O.medUsd, incrementShareOfN: round((sum.N.medUsd - sum.O.medUsd) / sum.N.medUsd)};
}
// Agent tool_use id -> the Issue in force when the parent launched it (same walk as aggregateSession's attribution).
function launchesOf(s, prMap, fixedIssue) {
  let cur = fixedIssue ?? issueOfText(s.firstPrompt?.text, prMap) ?? issueOfCwdBranch(s.firstPrompt?.cwd, s.firstPrompt?.branch);
  const out = [];
  for (const e of s.events) {
    if (e.kind === 'prompt') { if (!fixedIssue) cur = issueOfText(e.text, prMap) ?? cur; continue; }
    if (e.kind !== 'assistant') continue;
    const m = e.m;
    if (!fixedIssue) cur = issueOfCwdBranch(m.cwd, m.branch) ?? m.uses.map((u) => issueOfText(JSON.stringify(u.input ?? {}), prMap)).find(Boolean) ?? cur;
    for (const u of m.uses) if ((u.name === 'Agent' || u.name === 'Task') && cur) out.push([u.id, issueOfText(String(u.input?.prompt ?? ''), prMap) ?? cur]);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = args(process.argv.slice(2));
  if (a.raw) fs.mkdirSync(a.raw, {recursive: true});
  const out = run(a);
  // One line per Issue row keeps the file small and diffable.
  const {issues, unassigned, ...head} = out;
  const json = `${JSON.stringify(head, null, 1).replace(/\n}$/, ',')}\n "issues": [\n${issues.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n ],\n "unassigned": [\n${unassigned.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n ]\n}\n`;
  JSON.parse(json);
  if (a.out) fs.writeFileSync(a.out, json); else process.stdout.write(json);
}
