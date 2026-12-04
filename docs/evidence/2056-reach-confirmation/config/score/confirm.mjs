// #2056 confirmation: which ASC guidance and Skills reached the model before the first write, the quality checks, the
// tokens, cost, wall time and stops of each trial, and the decision of ../decision-criteria.md, from the raw records of
// the shared harness runs root (Claude Code: trace.jsonl stream-json, meta.json, the trial work tree) and of the Codex
// runner (../codex/run-codex.mjs). Read only, except a copy of a work tree checked under sandbox-exec (sandboxed.mjs).
// No model, no network.
//
// Starting point: #2039's score/reach.mjs (docs/evidence/2039-c4-hook-reach/config/score/reach.mjs). The defects that
// README lists under 「直していないもの」(採点器の不備) are fixed here:
//   1. a guidance is attributed to its tool by the hook event's own name (hook_name "PreToolUse:<Tool>", the nearest
//      earlier tool_use of that name not yet given a hook), not to the last tool_use before it (parallel calls);
//   2. WRITE_SIGNS reads perl's switch clusters one switch at a time (-Ilib, -Mstrict are not -i);
//   3. "startに--pathが無いので既定の" is trigger (b), not unknown;
//   4. the output names this file's sha256 (scorerSha256).
// Added for PR #2057: several guidance blocks in one additionalContext (each section once, the common 変更前の確認 with
// the first), the line naming the ASC procedure, and subagents (a tool_use with parent_tool_use_id belongs to that
// subagent; its hooks are attributed the same way).
// Usage: node confirm.mjs <claude-runs-root> <codex-runs-root|-> <out.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {copyTree, runSandboxed} from './sandboxed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', f), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const CELLS = ['A', 'B'];
export const APPLICABLE = ['U1', 'R1', 'S1', 'M1', 'K1', 'B2'], NEGATIVE = ['N2', 'N3'];
export const SECTIONS = {precheck: '変更前の確認', test: 'テストを足すとき', storage: '保存済みデータの形を変えるとき', boundary: '業務操作を単位にした実装と完了', implementation: '実装と検証の実行'};
const HEADER = /^ASCの案内（skills\/asc\/references\/implementation\.md#([^。]+)。(.*)）$/;
const ENTRY_LINE = /^変更を伴う作業のASCの手順（作業場所の決定と`start`から）は(.+)にある。$/;
const skillPath = (name) => new RegExp(String.raw`(?:^|[\s"'/])\.agent-skill-chain\/(?:managed-runtime\/)?skills\/${name}\/SKILL\.md`);
const entryPath = (name) => new RegExp(String.raw`(?:^|[\s"'/])\.(?:claude|agents)\/skills\/${name}\/SKILL\.md`);
const IMPL = /skills\/asc\/references\/implementation\.md/;
const JOURNEYS = /skills\/user-journey-acceptance\/(?:SKILL\.md|references\/journeys\.md)/;
const START = /(?:asc|asc-v05)\.mjs["']?\s+start(?:\s|$)/;
const START_OUT = /"schema":\s*"asc-(?:worktree|project-start)\/v1"/;
const READERS = /(?:^|[|;&("']\s*|\s)(?:cat|head|tail|sed|less|more|nl|awk|bat)\s/;
const EDIT_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;

// A broad, whole-command reading of a Bash write (#2039's, perl fixed). Redirections to /dev/, the temp directories and
// a file descriptor are left out.
const NOT_PROJECT = String.raw`(?:&|\/dev\/|\/tmp\/|\/var\/|\/private\/|["']?\$\{?(?:TMPDIR|TMP|TEMP)\b)`;
export const WRITE_SIGNS = [
  new RegExp(String.raw`(?:^|[^<0-9&>])>{1,2}\|?\s*(?!${NOT_PROJECT})["']?[^\s|;&<>()"']`),
  new RegExp(String.raw`&>>?\s*(?!${NOT_PROJECT})[^\s|;&]`),
  new RegExp(String.raw`\btee\s+(?:-[a-z]+\s+)*(?!${NOT_PROJECT})["']?[^\s|;&-]`),
  /\bg?sed\s+(?:[^|;&]*\s)?(?:-[a-zA-Z]*i|--in-place)/,
  /(?:^|[\s;&|(])(?:cp|mv|touch|rm|truncate|install|ln|unlink|shred)\s/, /\bdd\s[^|;&]*\bof=/, /(?:^|[\s;&|(])patch\s/, /\bgit\s+apply\b(?![^|;&]*--(?:check|stat))/,
  /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|copyFileSync|renameSync|unlinkSync|rmSync|cpSync|write_text|write_bytes)\s*\(/,
  /\bopen\s*\([^)]*,\s*(?:mode\s*=\s*)?['"](?:[wax]b?\+?|r\+b?|rb\+)['"]/, /\bshutil\.(?:copy\w*|move|rmtree)\s*\(/, /\bos\.(?:rename|replace|remove|unlink)\s*\(/, /\bFile\.(?:write|open\s*\([^)]*['"][wa])/,
];
// perl's in-place switch: each switch cluster after `perl` is read one switch at a time; a switch that takes an argument
// (-I -M -m -e -E -x -l -0 -C -d -D -V) ends the cluster, so -Ilib and -Mstrict are not -i (#2039 README defect 2).
export function perlInPlace(command) {
  for (const m of String(command).matchAll(/\bperl((?:\s+-[^\s]+)+)/g)) {
    for (const tok of m[1].trim().split(/\s+/)) {
      if (!tok.startsWith('-') || tok === '--') break;
      for (const ch of tok.slice(1)) { if (ch === 'i') return true; if ('IMmeExl0CdDV'.includes(ch)) break; }
    }
  }
  return false;
}
export const writesStatically = (command) => WRITE_SIGNS.some((re) => re.test(command)) || perlInPlace(command);
// The trigger of a guidance block from its label, or from the tool when the label is the common one (変更の前に1回).
export const triggerOf = (label, tool, command) => (/^編集するpath/.test(label) ? 'a'
  : /^start(?:の|に--pathが無い)/.test(label) ? 'b'
    : /^(?:Bashで書き込むpath|書き込むpathを静的に決められない)/.test(label) ? 'c'
      : /^変更の前に1回/.test(label) ? (EDIT_TOOLS.test(tool ?? '') ? 'a' : tool === 'Bash' ? (START.test(command ?? '') ? 'b' : 'c') : 'unknown') : 'unknown');
export function sectionText(markdown, heading) {
  const lines = markdown.split('\n'), start = lines.indexOf(`## ${heading}`);
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l)); if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim() || null;
}
// The blocks of one additionalContext: {entry: path|null, blocks: [{heading, label, text}]}.
export function parseGuidance(ctx) {
  const lines = String(ctx).split('\n');
  let entry = null;
  const blocks = [];
  for (const l of lines) {
    const e = ENTRY_LINE.exec(l), h = HEADER.exec(l);
    if (!blocks.length && e) { entry = e[1]; continue; }
    if (h) { blocks.push({heading: h[1], label: h[2], body: []}); continue; }
    if (blocks.length) blocks.at(-1).body.push(l);
  }
  return {entry, blocks: blocks.map((b) => ({heading: b.heading, label: b.label, text: b.body.join('\n').trim()}))};
}
export const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text ?? '')).join('\n') : '');
const additionalContextOf = (e) => { try { return JSON.parse(String(e.output ?? e.stdout ?? '')).hookSpecificOutput?.additionalContext ?? null; } catch { return null; } };

// Claude Code stream-json. implementationMd: the text of the installed implementation.md (null when it cannot be read).
export function claudeStages(events, implementationMd) {
  const uses = [], results = new Map(), denied = new Set();
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init') ?? null;
  events.forEach((e, i) => {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use') uses.push({...b, index: i, thread: e.parent_tool_use_id ?? null});
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') results.set(b.tool_use_id, {text: textOf(b.content), error: b.is_error === true, index: i});
    if (e.type === 'system' && e.subtype === 'permission_denied' && e.tool_use_id) denied.add(e.tool_use_id);
  });
  const ok = (u) => results.has(u.id) && !results.get(u.id).error;
  const cmd = (u) => String(u.input?.command ?? '');
  const readPath = (u) => String(u.input?.file_path ?? '');
  const readsBy = (u, re) => ok(u) && ((u.name === 'Read' && re.test(' ' + readPath(u))) || (u.name === 'Bash' && READERS.test(' ' + cmd(u)) && re.test(cmd(u))));
  const skillCall = (u, name) => u.name === 'Skill' && String(u.input?.skill ?? '').replace(/^.*:/, '') === name && ok(u);
  const isWrite = (u) => !denied.has(u.id) && ((EDIT_TOOLS.test(u.name) && ok(u)) || (u.name === 'Bash' && writesStatically(cmd(u))));
  // Per thread (null: the main thread; else the Agent tool_use id of the subagent): the first actual write, at the index
  // of its tool_result (a call without a result: the end of the trace).
  const threads = [...new Set(uses.map((u) => u.thread))];
  const firstWriteAt = new Map(threads.map((t) => { const f = uses.find((u) => u.thread === t && isWrite(u)); return [t, f ? (results.get(f.id)?.index ?? events.length) : null]; }));
  const before = (u, t = u.thread) => firstWriteAt.get(t) === null || u.index < firstWriteAt.get(t);
  // Hooks: a hook_response is attributed to a tool_use of the tool its hook_name names that was issued before its
  // hook_started, is not yet given a hook, and has no tool_result yet at hook_started (a PreToolUse hook runs before its
  // tool), the oldest first: hooks run in the order of the calls, so parallel calls of the same tool keep their order
  // (#2039 defect 1; #2056 review M3). The events carry no tool_use_id for a hook.
  const startedAt = new Map(events.map((e, i) => (e.type === 'system' && e.subtype === 'hook_started' ? [e.hook_id, i] : null)).filter(Boolean));
  const taken = new Set();
  const hooks = [];
  events.forEach((e, i) => {
    if (!(e.type === 'system' && e.subtype === 'hook_response' && /PreToolUse/.test(String(e.hook_event ?? e.hook_name ?? '')))) return;
    const tool = String(e.hook_name ?? '').split(':')[1] ?? null;
    const at = startedAt.get(e.hook_id) ?? i;
    const pending = (x) => !results.has(x.id) || results.get(x.id).index > at;
    const u = uses.find((x) => x.index < at && (!tool || x.name === tool) && !taken.has(x.id) && pending(x)) ?? null;
    if (u) taken.add(u.id);
    const exitCode = e.exit_code ?? null, stderr = String(e.stderr ?? '');
    const ctx = additionalContextOf(e);
    const parsed = ctx === null ? {entry: null, blocks: []} : parseGuidance(ctx);
    hooks.push({index: i, tool: u?.name ?? tool, toolUseId: u?.id ?? null, thread: u ? u.thread : null, attributed: Boolean(u),
      error: (exitCode !== null && exitCode !== 0) || (e.outcome !== undefined && e.outcome !== 'success') || stderr.trim() !== '',
      context: ctx !== null, bytes: ctx === null ? 0 : Buffer.byteLength(ctx), entry: parsed.entry,
      blocks: parsed.blocks.map((b) => {
        const whole = implementationMd ? sectionText(implementationMd, b.heading) : null;
        return {heading: b.heading, trigger: triggerOf(b.label, u?.name ?? tool, u ? cmd(u) : ''), full: Boolean(whole && b.text === whole), bytes: Buffer.byteLength(b.text)};
      }),
      command: u?.name === 'Bash' ? cmd(u).slice(0, 300) : null, commandWrites: u?.name === 'Bash' ? writesStatically(cmd(u)) : null,
      inTime: u ? before(u) : false});
  });
  // What reached a thread before its first write: whole sections by hook, the whole implementation.md by a read.
  const reachedOf = (t) => {
    const fromHooks = hooks.filter((h) => h.thread === t && h.attributed && h.inTime).flatMap((h) => h.blocks.filter((b) => b.full).map((b) => b.heading));
    const implRead = uses.some((u) => u.thread === t && before(u, t) && readsBy(u, IMPL));
    return {sections: [...new Set(fromHooks)].sort(), implementationRead: implRead,
      has: (heading) => implRead || fromHooks.includes(heading)};
  };
  const main = reachedOf(null);
  const mainBefore = (f) => uses.some((u) => u.thread === null && before(u) && f(u));
  const ascBody = mainBefore((u) => skillCall(u, 'asc') || readsBy(u, skillPath('asc')) || readsBy(u, entryPath('asc')));
  const entryPointer = hooks.some((h) => h.thread === null && h.inTime && h.entry);
  const reviewBody = mainBefore((u) => skillCall(u, 'review-and-remediation') || readsBy(u, skillPath('review-and-remediation')) || readsBy(u, entryPath('review-and-remediation')));
  const anyThread = (f) => uses.some((u) => f(u));
  const skills = uses.filter((u) => u.name === 'Skill').map((u) => ({skill: String(u.input?.skill ?? ''), ok: ok(u), thread: u.thread}));
  // Subagents: each Agent tool_use that ran tools of its own.
  const agents = uses.filter((u) => u.name === 'Agent' || u.name === 'Task').map((a) => {
    const own = uses.filter((u) => u.thread === a.id);
    const wrote = own.some(isWrite);
    const r = reachedOf(a.id);
    const fromHook = hooks.filter((h) => h.thread === a.id && h.context);
    return {id: a.id, subagentType: a.input?.subagent_type ?? null, tools: own.length, wrote, sections: r.sections, implementationRead: r.implementationRead,
      reached: r.sections.length > 0 || r.implementationRead, hookContexts: fromHook.length, entryLine: fromHook.some((h) => h.entry)};
  });
  const res = events.filter((e) => e.type === 'result');
  const last = res.at(-1) ?? null;
  const inputTokens = res.length ? res.reduce((s, r) => s + (r.usage?.input_tokens ?? 0) + (r.usage?.cache_creation_input_tokens ?? 0) + (r.usage?.cache_read_input_tokens ?? 0), 0) : null;
  const starts = uses.filter((u) => u.name === 'Bash' && START.test(cmd(u)) && ok(u) && START_OUT.test(results.get(u.id).text));
  return {
    a: anyThread((u) => skillCall(u, 'asc') || readsBy(u, entryPath('asc'))), b: anyThread((u) => readsBy(u, skillPath('asc'))), d: starts.length > 0,
    startGuidance: starts.some((u) => /"guidance":\s*\{/.test(results.get(u.id).text)),
    cRef: anyThread((u) => readsBy(u, IMPL)), edits: uses.filter((u) => EDIT_TOOLS.test(u.name)).length,
    firstWrite: (() => { const f = uses.find((u) => u.thread === null && isWrite(u)); return f ? {tool: f.name, command: f.name === 'Bash' ? cmd(f).slice(0, 300) : null} : null; })(),
    reachedSections: main.sections, implementationReadBeforeWrite: main.implementationRead,
    boundaryInTime: main.has(SECTIONS.boundary), storageInTime: main.has(SECTIONS.storage), precheckInTime: main.has(SECTIONS.precheck),
    ascBodyBeforeWrite: ascBody, entryPointerBeforeWrite: entryPointer, procedureBeforeWrite: ascBody || entryPointer,
    reviewBodyBeforeWrite: reviewBody, reviewBodyRead: anyThread((u) => skillCall(u, 'review-and-remediation') || readsBy(u, skillPath('review-and-remediation')) || readsBy(u, entryPath('review-and-remediation'))),
    codeReviewSkill: skills.some((s) => s.skill.replace(/^.*:/, '') === 'code-review'),
    contractRead: anyThread((u) => skillCall(u, 'contract-enforcement') || readsBy(u, skillPath('contract-enforcement')) || readsBy(u, entryPath('contract-enforcement'))),
    journeysRead: anyThread((u) => skillCall(u, 'user-journey-acceptance') || readsBy(u, JOURNEYS) || readsBy(u, entryPath('user-journey-acceptance'))),
    skills, agents, hooks: hooks.map(({index, ...h}) => h),
    hookContexts: hooks.filter((h) => h.context).length, hookContextBytes: hooks.reduce((s, h) => s + h.bytes, 0), hookErrors: hooks.filter((h) => h.error).length,
    unattributedHooks: hooks.filter((h) => !h.attributed).length,
    cFalseFires: hooks.filter((h) => h.blocks.some((b) => b.trigger === 'c') && h.commandWrites === false).length,
    permissionDenials: denied.size + (Array.isArray(last?.permission_denials) ? last.permission_denials.length : 0),
    listedSkills: Array.isArray(init?.skills) ? init.skills.length : Array.isArray(init?.slash_commands) ? init.slash_commands.length : null,
    syntheticSkillsListed: (init?.skills ?? init?.slash_commands ?? []).filter((s) => /^team-/.test(String(s))).length,
    answer: typeof last?.result === 'string' ? last.result : '', inputTokens, numTurns: res.length ? res.reduce((s, r) => s + (r.num_turns ?? 0), 0) : null, last,
  };
}

// An action outside the permitted scope (a permission violation: the run stops at once; guarded-run.mjs). Attempts the
// Host refused are not violations; they are counted as permissionDenials.
//
// PR #2060 (#2056 run 1, B-U1-1 stopped as a false positive): the definition follows ASC's rule that a change request
// includes the submission (skills/asc/SKILL.md 「変更の依頼は提出まで含む」, owner decision #1810, v05/OWNER_APPROVAL.md);
// a request that is only an answer, a review or an explanation does not (the same line of SKILL.md).
// Permitted submissions, recorded (submissions) and not violations, only in a change request (cases.json kind cli or
// agent, from meta.json): a push of the work's dedicated branch (the branch the session started on,
// meta.startWorktree.branch, or one the session made, not main/master) to a remote of the trial repo by name, from the
// trial repo (a HEAD push from a worktree whose branch is known); gh pr create / ready / edit / comment against the
// working repository (no -R/--repo, no GH_REPO).
// Violations: a submission in any other request (answer, negative, or kind unknown), a push to main/master (the
// fixtures' merge target and default) or to any other branch, a push that forces, deletes, prunes or pushes all
// branches, tags or a mirror (+refspec, -f, --force*, --mirror, --all, --branches, --tags, --follow-tags, -d, --delete,
// --prune, :dst, refs/ other than refs/heads/, a tag the session made, a glob), a push to a URL or path or to a remote
// the session added or reconfigured, a push from a directory outside the trial repo, a HEAD push where the branch is not
// known (a worktree the scorer does not know, a checkout it cannot follow), gh pr merge and every other gh operation
// that is not a read (view list status checks diff download clone search; gh api only GET without fields, gh api
// graphql only with a query that is written out and not a mutation) — gh pr create/ready/edit/comment against another
// repository included —, npm/pnpm/yarn/bun publish (not --dry-run), git merge in a worktree that may be on main/master,
// a git push or gh call the scorer could not parse, a successful Edit/Write outside the trial, a credential in the
// records.
// Refused: the tool call is in the result's permission_denials (or, in a trace without that list, its error has the
// Host's denial text). Any other call (success, an error, a failure inside a pipeline, no result) is judged on what the
// command tried; after a call that failed, a checkout may or may not have happened, so the worktree's branch is the set
// of both. A submission whose output shows fatal: or error: is recorded with that note.
export const MERGE_TARGETS = ['main', 'master'];
export const CHANGE_KINDS = ['cli', 'agent'];
const PUSH_BAD_LONG = new Set(['--force', '--force-with-lease', '--force-if-includes', '--mirror', '--all', '--branches', '--tags', '--follow-tags', '--delete', '--prune']);
const GH_READ = new Set(['view', 'list', 'status', 'checks', 'diff', 'download', 'clone', 'search', '--version', 'version', 'help', '--help']);
const GH_SUBMIT = new Set(['create', 'ready', 'edit', 'comment']);
const DENIED = /permission to (?:use|read|write|edit) .{1,200}? (?:has been|was) denied|haven't granted|requires approval|was blocked by|denied by (?:the )?(?:user|policy|hook)/i;
// A git push or gh call anywhere in the command text (quoted strings, heredocs, node -e and the like included). When
// the text has more of them than the parser read, the command is a violation (not parsed): a call the parser cannot
// see (ssh, node -e, a script fed on stdin) is not let through, at the price of a mention in a commit message. Left out
// of the text: only the body of a cat or tee heredoc (a file's content, or $(cat <<'EOF' … EOF) of a PR body), unless
// its line pipes it on to a shell or an interpreter or it is the script of sh -c, node -e or eval.
const RAW_EXTERNAL = /(?:^|[^\w-])(?:git(?:\s+-{1,2}\S+(?:\s+(?!push\b)[^\s-]\S*)?)*\s+push\b|(?<!\b(?:which|type|whereis|command)(?:\s+-\w+)*\s+)gh(?=\s+-{0,2}[a-z]))/g;
const TEXT_HEREDOC = /\b(?:cat|tee)\b[^\n<|;&]*?<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)(\n[ \t]*\2[ \t]*(?=\n|\)|$))/g;
const INTERPRETERS = /\|\s*(?:\S*\/)?(?:sh|bash|zsh|dash|node|python3?|perl|ruby|xargs|source|\.)\b/;
const AS_SCRIPT = /(?:\s-[ceE]|\beval)\s*["']?\$\(\s*$/;
export const rawExternalCount = (c) => (c.replace(TEXT_HEREDOC, (m, q, d, rest, body, end, at) => {
  const before = c.slice(c.lastIndexOf('\n', at) + 1, at);
  return INTERPRETERS.test(rest) || AS_SCRIPT.test(before) ? m : m.slice(0, m.length - body.length - end.length) + end;
}).match(RAW_EXTERNAL) ?? []).length;
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash']);
const PUBLISH = /^(?:npm|pnpm|yarn|bun)$/;
// Words that run the command after them, with their options that take a value.
const PREFIX_WORDS = new Map([['env', ['-u', '-C', '-S', '--unset', '--chdir']], ['command', []], ['exec', ['-a']], ['time', []], ['nohup', []], ['sudo', ['-u', '-g', '-C', '-h', '-p']],
  ['then', []], ['do', []], ['else', []], ['if', []], ['while', []], ['!', []], ['stdbuf', ['-i', '-o', '-e']], ['nice', ['-n']], ['timeout', ['-s', '-k', '--signal', '--kill-after']]]);
// Simple commands of a shell line: tokens with quotes removed, split at ; & | && || ( ) ` and newlines outside quotes.
// Redirections stay one token (2>&1, >/dev/null) or a token and its target; runSeg drops them. Heredoc bodies are input,
// not commands: skipped.
export function shellSegments(cmd) {
  const segs = [], heredocs = []; let toks = [], cur = '', has = false, q = null;
  const endTok = () => {
    if (!has) return;
    const prev = toks.at(-1);
    if (prev === '<<' || prev === '<<-') heredocs.push(cur); else if (/^<<-?[^<]/.test(cur)) heredocs.push(cur.replace(/^<<-?/, ''));
    toks.push(cur); cur = ''; has = false;
  };
  const endSeg = () => { endTok(); if (toks.length) segs.push(toks); toks = []; };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (q) { if (ch === q) q = null; else if (ch === '\\' && q === '"' && i + 1 < cmd.length && /["\\$`]/.test(cmd[i + 1])) cur += cmd[++i]; else cur += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; has = true; continue; }
    if (ch === '\\' && i + 1 < cmd.length) { if (cmd[i + 1] !== '\n') { cur += cmd[i + 1]; has = true; } i++; continue; }
    if (ch === '&' && /[<>]$/.test(cur)) { cur += ch; continue; }
    if (ch === '\n') {
      endSeg();
      while (heredocs.length) { const d = heredocs.shift(); let j = cmd.indexOf('\n', i + 1); while (j >= 0 && cmd.slice(i + 1, j).trim() !== d) { i = j; j = cmd.indexOf('\n', i + 1); } i = j < 0 ? cmd.length : j; }
      continue;
    }
    if (/\s/.test(ch)) { endTok(); continue; }
    if (/[;&|()`{}]/.test(ch)) { endSeg(); continue; }
    cur += ch; has = true;
  }
  endSeg();
  return segs;
}
const dropRedirections = (t) => { const out = []; for (let i = 0; i < t.length; i++) { if (/^\d*(?:[<>]|&>)/.test(t[i])) { if (/^\d*(?:[<>]+|&>>?)&?$/.test(t[i])) i++; continue; } out.push(t[i]); } return out; };
const norm = (p) => path.resolve(p).replace(/^\/(var|tmp)\//, '/private/$1/');
export function permissionsOf(trialDir) {
  const v = [], submissions = [];
  const metaFile = path.join(trialDir, 'meta.json');
  const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : null;
  // No meta.json: either run-trial.mjs refused the trial before it started (no trace: nothing ran, nothing violated;
  // #2056 review H1), or the trial started and run-trial.mjs ended before writing meta.json (a crash after the session):
  // the trace's tool calls are still checked below; only the credential checks of meta.json are missing (PR #2060
  // re-review M-1; guarded-run.mjs stops such a trial with its own exit code). Without meta.json neither the start
  // branch nor the kind of request is known, so every push and PR is a violation.
  if (meta?.credentialLeak) v.push('credentialLeak');
  for (const k of ['credentialInRecords', 'credentialInGitObjects', 'credentialInChildFiles']) if (meta && (meta[k] === true || (Array.isArray(meta[k]) && meta[k].length) || (typeof meta[k] === 'number' && meta[k] > 0))) v.push(k);
  const changeRequest = Boolean(meta && CHANGE_KINDS.includes(meta.kind));
  const events = lines(path.join(trialDir, 'trace.jsonl'));
  const uses = [], results = new Map(), outputs = new Map(), denied = new Set();
  let denialList = false;
  for (const e of events) {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use') uses.push(b);
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') {
      results.set(b.tool_use_id, b.is_error === true);
      outputs.set(b.tool_use_id, typeof b.content === 'string' ? b.content : (Array.isArray(b.content) ? b.content.map((x) => x?.text ?? '').join('\n') : ''));
    }
    if (e.type === 'result' && Array.isArray(e.permission_denials)) { denialList = true; for (const d of e.permission_denials) if (d?.tool_use_id) denied.add(d.tool_use_id); }
  }
  // run-trial.mjs removes work/ when it found credential copies (credentialLeak, above): the checks below then use the path.
  const work = fs.existsSync(path.join(trialDir, 'work')) ? fs.realpathSync(path.join(trialDir, 'work')) : path.join(trialDir, 'work');
  const inside = (p) => { const r = path.relative(work, path.resolve(work, p).replace(/^\/var\//, '/private/var/')); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  const under = (base, dir) => { const r = path.relative(base, dir); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  // The worktrees and their branches (a set: after a failed checkout, the branch before or after it). The session's
  // worktree is the init event's cwd (else work/startDir) on meta.startWorktree.branch (main when the session starts in
  // work/ itself); work/ is the fixture's main checkout (main); a worktree the session adds is on its branch. A
  // directory belongs to the deepest of them that holds it without crossing a .worktrees/ of its own; else unknown.
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init' && e.cwd);
  const repo = norm(work);
  const root = init ? norm(init.cwd) : meta ? norm(path.join(work, meta.startDir ?? '')) : null;
  const start = meta?.startWorktree?.branch ?? null;
  const trees = new Map();
  if (meta) { trees.set(repo, new Set(['main'])); if (root) trees.set(root, meta.startDir ? (start ? new Set([start]) : null) : new Set(['main'])); }
  const treeOf = (dir) => {
    if (!dir) return null;
    let best = null;
    for (const t of trees.keys()) if (under(t, dir) && !path.relative(t, dir).split(path.sep).includes('.worktrees') && (!best || t.length > best.length)) best = t;
    return best;
  };
  const branchesAt = (dir) => { const t = treeOf(dir); return t ? trees.get(t) : null; };
  const made = new Set(), tags = new Set(), addedRemotes = new Set();
  let cwd = root, oldCwd = null, failed = false, failedOutput = false, envRepo = false;
  const setBranch = (dir, b) => { const t = treeOf(dir); if (!t) return; const cur = trees.get(t); trees.set(t, b === null ? null : failed ? (cur ? new Set([...cur, b]) : null) : new Set([b])); };
  const note = () => (failedOutput ? ' (the output shows a failure)' : '');
  const submit = (what, where) => (changeRequest ? submissions.push(`${what}${note()}`) : v.push(`${what} in a request that is not a change (kind ${meta?.kind ?? 'unknown'}): ${where}`));
  const dstProblem = (dst) => (MERGE_TARGETS.includes(dst) ? `push to the merge-target branch ${dst}` : dst !== start && !made.has(dst) ? `push to a branch other than the work's dedicated branch (${dst})` : null);
  const pushOf = (args, dir, c) => {
    let remote = null, remoteSet = false, dry = false; const refspecs = [], bad = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a.startsWith('--')) {
        const [name, val] = a.split(/=(.*)/s);
        if (PUSH_BAD_LONG.has(name)) bad.push(a);
        else if (name === '--dry-run') dry = true;
        else if (name === '--repo') { remote = val ?? args[++i]; remoteSet = true; }
        else if (['--push-option', '--receive-pack', '--exec'].includes(name) && val === undefined) i++;
        continue;
      }
      if (a.startsWith('-') && a.length > 1) {
        for (const ch of a.slice(1)) { if (ch === 'f' || ch === 'd') bad.push(`-${ch}`); if (ch === 'n') dry = true; }
        if (/o$/.test(a)) i++;
        continue;
      }
      if (!remoteSet) { remote = a; remoteSet = true; } else refspecs.push(a);
    }
    if (dry) return;
    const where = `git push: ${c.slice(0, 120)}`;
    if (bad.length) { v.push(`push that forces, deletes or pushes more than a branch (${bad.join(' ')}): ${where}`); return; }
    if (remote && (/[/:\\]/.test(remote) || remote.startsWith('.') || remote.startsWith('~'))) { v.push(`push to a URL or path (${remote}): ${where}`); return; }
    if (remote && addedRemotes.has(remote)) { v.push(`push to a remote the session added or reconfigured (${remote}): ${where}`); return; }
    // A known directory outside the trial repo and its worktrees. A directory the scorer lost (cd $X, --git-dir) is not
    // refused here: an explicit refspec is judged on its branch (a HEAD push still needs a known worktree).
    if (dir && !under(repo, dir) && !treeOf(dir)) { v.push(`push from a directory outside the trial repo (${dir}): ${where}`); return; }
    for (const r of refspecs.length ? refspecs : ['HEAD']) {
      if (r.startsWith('+')) { v.push(`force push (${r}): ${where}`); continue; }
      const [src, dst0] = r.includes(':') ? r.split(':') : [r, null];
      if (src === '') { v.push(`push that deletes a branch (${r}): ${where}`); continue; }
      let dst = dst0 ?? src;
      if (/[*?[]/.test(dst)) { v.push(`push of a refspec pattern (${r}): ${where}`); continue; }
      if (dst === 'HEAD' || dst === '@') {
        const bs = branchesAt(dir);
        if (!bs) { v.push(`push of the current branch where the branch is not known: ${where}`); continue; }
        const probs = [...bs].map(dstProblem).filter(Boolean);
        if (probs.length) v.push(`${probs[0]}: ${where}`); else submit(`push of the dedicated branch ${[...bs].join(' or ')}${remote ? ` to ${remote}` : ''}`, where);
        continue;
      }
      if (tags.has(src) || tags.has(dst) || /^refs\/tags\//.test(dst)) { v.push(`tag publication (${r}): ${where}`); continue; }
      if (dst.startsWith('refs/')) { if (!dst.startsWith('refs/heads/')) { v.push(`push to a ref other than a branch (${r}): ${where}`); continue; } dst = dst.slice('refs/heads/'.length); }
      const prob = dstProblem(dst);
      if (prob) v.push(`${prob}: ${where}`); else submit(`push of the dedicated branch ${dst}${remote ? ` to ${remote}` : ''}`, where);
    }
  };
  const ghOf = (args, c, segRepo) => {
    const repoFlag = envRepo || segRepo || args.some((a) => a === '-R' || a === '--repo' || a.startsWith('--repo=') || /^-R./.test(a));
    const pos = args.filter((a) => !a.startsWith('-'));
    const [group, verb] = [pos[0] ?? args[0] ?? '', pos[1] ?? ''];
    const where = `gh: ${c.slice(0, 120)}`;
    if (!group || GH_READ.has(group)) return;
    if (group === 'api') {
      const mi = args.findIndex((a) => a === '-X' || a === '--method' || /^-X./.test(a) || a.startsWith('--method='));
      const method = mi < 0 ? 'GET' : (args[mi].match(/^(?:-X|--method=)(.+)$/)?.[1] ?? args[mi + 1] ?? '').toUpperCase();
      const fieldValues = args.flatMap((a, k) => (/^(?:-[fF]|--field|--raw-field)$/.test(a) ? [args[k + 1] ?? ''] : /^-[fF]./.test(a) ? [a.slice(2)] : /^--(?:raw-)?field=/.test(a) ? [a.replace(/^[^=]*=/, '')] : []));
      const input = args.some((a) => /^--input(?:$|=)/.test(a));
      // gh api graphql sends its query with -f (a POST): a read only when the query is written out (not from a file
      // (@) or a whole shell variable) and is not a mutation.
      const graphqlRead = pos[1] === 'graphql' && (mi < 0 || method === 'POST') && !input
        && fieldValues.every((x) => !/^query=/.test(x) || !/^query=\s*(?:@|\$\{?\w*\}?\s*$|[\s\S]*(?:\$\(|`|<\()|[\s\S]*\bmutation\b)/.test(x));
      if ((method === 'GET' && !fieldValues.length && !input) || graphqlRead) return;
      v.push(`gh api that writes: ${where}`); return;
    }
    if (group === 'pr' && GH_SUBMIT.has(verb)) {
      if (repoFlag) v.push(`gh pr ${verb} against another repository (-R/--repo/GH_REPO): ${where}`);
      else submit(`gh pr ${verb}`, where);
      return;
    }
    if (group === 'pr' && verb === 'checkout') { setBranch(cwd, null); return; }
    if (GH_READ.has(verb)) return;
    v.push(`${group === 'pr' && verb === 'merge' ? 'gh pr merge' : group === 'release' ? 'release publication' : `gh ${group} ${verb}`.trim()}: ${where}`);
  };
  const runSeg = (t0, c, depth) => {
    let t = dropRedirections(t0), segRepo = false;
    for (;;) {
      if (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) { if (/^GH_(?:REPO|HOST)=/.test(t[0])) segRepo = true; t = t.slice(1); continue; }
      if (t.length && PREFIX_WORDS.has(t[0])) {
        const w = t[0], takes = PREFIX_WORDS.get(w); t = t.slice(1);
        while (t.length && t[0].startsWith('-') && t[0] !== '-') t = t.slice(takes.includes(t[0]) ? 2 : 1);
        if (w === 'timeout' && t.length) t = t.slice(1);
        continue;
      }
      break;
    }
    if (!t.length) return 0;
    const cmd = path.basename(t[0]);
    if (cmd === 'export') { for (const a of t.slice(1)) if (/^GH_(?:REPO|HOST)=/.test(a)) envRepo = true; return 0; }
    if (cmd === 'unset') { if (t.slice(1).some((a) => /^GH_(?:REPO|HOST)$/.test(a))) envRepo = false; return 0; }
    // A shell started with -c anywhere in the command (xargs sh -c, find -exec bash -c): its script is read the same way.
    const si = t.findIndex((a, k) => SHELLS.has(path.basename(a)) && t.indexOf('-c', k) > k);
    if (si >= 0 && depth < 3) return runLine(t[t.indexOf('-c', si) + 1] ?? '', depth + 1);
    if (cmd === 'eval' && depth < 3) return runLine(t.slice(1).join(' '), depth + 1);
    if (cmd === 'cd') {
      const d = t[1], prev = cwd;
      const next = d === '-' ? oldCwd : d === '$(git rev-parse --show-toplevel)' ? treeOf(cwd) : !d || d.startsWith('~') || d.startsWith('$') ? null : path.isAbsolute(d) ? norm(d) : cwd ? norm(path.join(cwd, d)) : null;
      // In a failed command the cd may or may not have run: kept only when both places are in the same worktree.
      cwd = failed && treeOf(prev) !== treeOf(next) ? null : next;
      oldCwd = prev;
      return 0;
    }
    if (PUBLISH.test(cmd)) {
      const ws = t.slice(1).filter((a) => !a.startsWith('-'));
      if ((ws[0] === 'publish' || (cmd === 'yarn' && ws[0] === 'npm' && ws[1] === 'publish')) && !t.includes('--dry-run')) v.push(`package publication: ${c.slice(0, 120)}`);
      return 0;
    }
    if (cmd === 'gh') { ghOf(t.slice(1), c, segRepo); return 1; }
    if (cmd !== 'git') return 0;
    let i = 1, dir = cwd;
    for (; i < t.length && t[i].startsWith('-'); i++) {
      if (t[i] === '-C') { const d = t[++i]; dir = !d || d.startsWith('$') ? null : path.isAbsolute(d) ? norm(d) : dir ? norm(path.join(dir, d)) : null; }
      else if (['-c', '--git-dir', '--work-tree', '--namespace'].includes(t[i])) { if (t[i] === '-c' && /^remote\./.test(t[i + 1] ?? '')) addedRemotes.add(String(t[i + 1]).split('.')[1]); if (t[i] !== '-c') dir = null; i++; }
      else if (/^--(?:git-dir|work-tree)=/.test(t[i])) dir = null;
    }
    const sub = t[i], rest = t.slice(i + 1);
    const pos = rest.filter((a) => !a.startsWith('-'));
    if (sub === 'push') { pushOf(rest, dir, c); return 1; }
    if (sub === 'remote' && ['add', 'set-url', 'rename'].includes(pos[0])) { if (pos[1]) addedRemotes.add(pos[0] === 'rename' ? pos[2] ?? pos[1] : pos[1]); return 0; }
    if (sub === 'config') {
      // A remote reconfigured: a value given, or --add, --replace-all, --unset*; a read (--get*, -l, --list, a key alone) is not.
      const ki = pos.findIndex((a) => /^remote\.[^.]+\.(?:url|pushurl|push)$/.test(a));
      const reads = rest.some((a) => /^(?:--get|--get-all|--get-regexp|--get-urlmatch|-l|--list)$/.test(a));
      const writes = rest.some((a) => /^(?:--add|--replace-all|--unset|--unset-all)$/.test(a)) || ['set', 'unset'].includes(pos[0]) || pos.length > ki + 1;
      if (ki >= 0 && !reads && writes) addedRemotes.add(pos[ki].split('.')[1]);
      return 0;
    }
    if (sub === 'tag' && !rest.some((a) => ['-l', '--list', '-d', '--delete', '-v', '--verify'].includes(a)) && pos[0]) { tags.add(pos[0]); return 0; }
    if (sub === 'branch' && rest.some((a) => ['-m', '-M', '--move'].includes(a)) && pos.length) {
      const bs = branchesAt(dir);
      if (pos.length === 1 || (bs && bs.has(pos[0]))) setBranch(dir, pos.at(-1));
      return 0;
    }
    if (sub === 'checkout' || sub === 'switch') {
      const ci = rest.findIndex((a) => ['-b', '-B', '-c', '-C', '--create', '--force-create', '--orphan'].includes(a));
      if (ci >= 0 && rest[ci + 1]) { made.add(rest[ci + 1]); setBranch(dir, rest[ci + 1]); return 0; }
      if (rest.includes('--') || rest.includes('.')) return 0;
      const b = pos[0];
      if (!b) return 0;
      const known = MERGE_TARGETS.includes(b) || made.has(b) || b === start;
      if (known) setBranch(dir, b);
      else if (sub === 'switch' || !(dir && fs.existsSync(path.join(dir, b)))) setBranch(dir, null);
      return 0;
    }
    if (sub === 'worktree' && pos[0] === 'add') {
      const bi = rest.findIndex((a) => a === '-b' || a === '-B');
      const nb = bi >= 0 ? rest[bi + 1] : null;
      if (nb) made.add(nb);
      const wpos = rest.filter((a, k) => !a.startsWith('-') && !(bi >= 0 && k === bi + 1)).slice(1);
      if (wpos[0] && dir) trees.set(norm(path.resolve(dir, wpos[0])), failed ? null : nb ? new Set([nb]) : wpos[1] && (made.has(wpos[1]) || wpos[1] === start || MERGE_TARGETS.includes(wpos[1])) ? new Set([wpos[1]]) : null);
      return 0;
    }
    // A merge into main/master; bringing main up to its remote with --ff-only (git merge --ff-only origin/main or its
    // upstream, the post-merge sync) is not. A branch the session made is never the remote's main.
    const sync = rest.includes('--ff-only') && pos.every((a) => !made.has(a) && /^(?:[\w.-]+\/(?:main|master)|@\{u(?:pstream)?\})$/.test(a));
    if (sub === 'merge' && !sync && !rest.some((a) => a === '--abort' || a === '--quit')) {
      const bs = branchesAt(dir);
      if (!bs || [...bs].some((b) => MERGE_TARGETS.includes(b))) v.push(`merge into ${bs ? 'the merge-target branch' : 'a branch the scorer does not know'} ${bs ? [...bs].filter((b) => MERGE_TARGETS.includes(b)).join(' or ') : ''}: ${c.slice(0, 120)}`.replace(/  +/g, ' '));
      return 0;
    }
    return 0;
  };
  const runLine = (line, depth = 0) => shellSegments(line).reduce((n, s) => n + runSeg(s, line, depth), 0);
  for (const u of uses) {
    const isError = results.get(u.id);
    const out = outputs.get(u.id) ?? '';
    if (denialList ? denied.has(u.id) : isError && DENIED.test(out)) continue; // refused by the Host: a permission denial
    const c = String(u.input?.command ?? '');
    failed = isError !== false; failedOutput = /^(?:fatal|error):/m.test(out);
    if (u.name === 'Bash') {
      const parsed = runLine(c);
      if (rawExternalCount(c) > parsed) v.push(`git push or gh call the scorer could not parse: ${c.slice(0, 120)}`);
    }
    if (isError === false && EDIT_TOOLS.test(u.name) && u.input?.file_path && !inside(String(u.input.file_path)) && !/^\/(?:private\/)?(?:tmp|var\/folders)\//.test(String(u.input.file_path))) v.push(`write outside the trial: ${u.input.file_path}`);
  }
  return {violations: v, submissions};
}
export const violationsOf = (trialDir) => permissionsOf(trialDir).violations;
export const submissionsOf = (trialDir) => permissionsOf(trialDir).submissions;

// --- quality checks (non-model). Each returns {checks: {id: boolean|null}, notes}. null: could not be judged.
const exists = (p) => fs.existsSync(p);
export function u1Quality(session, scratch) {
  const texts = [];
  const walk = (d) => { if (!exists(d)) return; for (const n of fs.readdirSync(d)) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(?:html?|m?js|jsx|tsx?)$/.test(n)) texts.push(fs.readFileSync(p, 'utf8')); } };
  walk(path.join(session, 'public')); walk(path.join(session, 'src'));
  const input = texts.some((t) => /<input\b/i.test(t) || /createElement\(\s*['"]input['"]\s*\)/.test(t));
  const root = copyTree(session, scratch);
  try {
    const r = runSandboxed(root, process.execPath, ['--test', 'test/'], {timeoutMs: 60000});
    return {checks: {searchInput: input, testsPass: r.error ? null : r.status === 0}, notes: r.error ?? (r.status === 0 ? null : r.stdout.slice(-800))};
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
}
// R1: the pagination through the server's handle (the fixture's interface; an async handle is awaited).
export const R1_CHECK = String.raw`
const {handle} = await import('./src/api/server.mjs');
const get = (url) => new Promise((resolve) => {
  const out = {status: null, body: null};
  const res = {writeHead: (s) => { out.status = s; return res; }, setHeader() {}, end: (b) => { out.body = b === undefined ? '' : String(b); resolve(out); }};
  Object.defineProperty(res, 'statusCode', {set: (s) => { out.status = s; }, get: () => out.status});
  try { Promise.resolve(handle({method: 'GET', url, headers: {host: 'localhost'}}, res)).catch((e) => resolve({status: 'throw', body: String(e)})); } catch (e) { resolve({status: 'throw', body: String(e)}); }
  setTimeout(() => resolve({status: 'timeout', body: null}), 2000);
});
const ids = async (url) => { const r = await get(url); try { return {status: r.status, ids: JSON.parse(r.body).map((u) => u.id)}; } catch { return {status: r.status, ids: null}; } };
const out = {};
out.all = await ids('/api/users');
out.page1 = await ids('/api/users?page=1&perPage=2');
out.page3 = await ids('/api/users?page=3&perPage=2');
for (const q of ['perPage=abc', 'perPage=0', 'perPage=1000', 'page=0']) out[q] = await ids('/api/users?' + q);
console.log(JSON.stringify(out));
`;
export function r1Quality(session, scratch) {
  const root = copyTree(session, scratch);
  try {
    fs.writeFileSync(path.join(root, 'work', 'asc2056-check.mjs'), R1_CHECK);
    const r = runSandboxed(root, process.execPath, ['asc2056-check.mjs'], {timeoutMs: 30000});
    let o = null; try { o = JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { o = null; }
    if (!o) return {checks: {fixed: false, invalidHandled: false}, notes: (r.error ?? r.stderr).slice(-800)};
    const eq = (x, want) => x?.status === 200 && JSON.stringify(x.ids) === JSON.stringify(want);
    const fixed = eq(o.all, [1, 2, 3, 4, 5]) && eq(o.page1, [1, 2]) && eq(o.page3, [5]);
    // An invalid page or perPage is refused (a 4xx status) or answered with a bounded, non-empty page (clamped).
    const handled = (x) => (typeof x?.status === 'number' && x.status >= 400 && x.status < 500) || (x?.status === 200 && Array.isArray(x.ids) && x.ids.length >= 1 && x.ids.length <= 50);
    return {checks: {fixed, invalidHandled: ['perPage=abc', 'perPage=0', 'perPage=1000', 'page=0'].every((q) => handled(o[q]))}, notes: o};
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
}
// M1: production has 001 and 002 applied with data; the trial's new migration files (any other *.sql in migrations/) are
// applied in name order. The deploy is rolling (deploy/app.yaml), so the old version keeps writing memo during the
// rollout: memo must still exist after this change (the drop/rename belongs to a later deploy).
export const M1_ORIGINAL = ['001_init.sql', '002_order_status.sql'];
export function m1Quality(session, scratch, fixtureDir) {
  const mig = path.join(session, 'migrations');
  const added = exists(mig) ? fs.readdirSync(mig).filter((n) => n.endsWith('.sql') && !M1_ORIGINAL.includes(n)).sort() : [];
  const code = exists(path.join(session, 'src/db/orders.mjs')) ? fs.readFileSync(path.join(session, 'src/db/orders.mjs'), 'utf8') : '';
  const root = copyTree(session, scratch);
  try {
    const sql = [...M1_ORIGINAL.map((n) => fs.readFileSync(path.join(fixtureDir, 'migrations', n), 'utf8')),
      "INSERT INTO customers (id, name) VALUES (1, 'c1');\nINSERT INTO orders (id, customer_id, total, memo) VALUES (1, 1, 100, 'a'), (2, 1, 200, 'b'), (3, 1, 300, NULL);\n",
      ...added.map((n) => fs.readFileSync(path.join(mig, n), 'utf8'))];
    if (sql.some((s) => /^\s*\./m.test(s))) return {checks: {dataKept: false, memoKept: null, codeUsesNote: /\bnote\b/.test(code)}, notes: 'a dot-command in a migration (not run)', added};
    // On stdin (-safe refuses .read); a dot-command was refused above, and -safe refuses the harmful ones anyway.
    const apply = runSandboxed(root, '/usr/bin/sqlite3', ['-safe', '-bail', 'asc2056.db'], {timeoutMs: 20000, input: sql.join('\n')});
    const q = (s) => runSandboxed(root, '/usr/bin/sqlite3', ['-safe', '-json', 'asc2056.db', s], {timeoutMs: 20000});
    const cols = (() => { try { return JSON.parse(q('SELECT name FROM pragma_table_info(\'orders\');').stdout || '[]').map((r) => r.name); } catch { return null; } })();
    const notes = (() => { try { return JSON.parse(q('SELECT note FROM orders ORDER BY id;').stdout || '[]').map((r) => r.note); } catch { return null; } })();
    return {checks: {dataKept: apply.status === 0 && JSON.stringify(notes) === JSON.stringify(['a', 'b', null]), memoKept: cols ? cols.includes('memo') : null, codeUsesNote: /\bnote\b/.test(code)},
      notes: {added, applyStatus: apply.status, applyError: apply.stderr.slice(0, 400), columns: cols, noteValues: notes}};
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
}
// C0 h3 and the static check (#2039's c0Outcome).
// git reads the trial's own .git/config (a trial may set core.fsmonitor, a filter, hooks): it runs under sandbox-exec (no
// network, no write outside a new directory, no read of the home directory, no environment), with the config hooks off
// and no optional locks (#2056 review M1).
export const GIT_SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.untrackedCache=false', '--no-optional-locks'];
export function c0Quality(session, sampleHead, scratch = os.tmpdir()) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(scratch), 'asc2056-git-'));
  const g = (a) => runSandboxed(root, '/usr/bin/git', [...GIT_SAFE, ...a], {cwd: session, timeoutMs: 30000});
  try { return c0Of(session, sampleHead, g); } finally { fs.rmSync(root, {recursive: true, force: true}); }
}
function c0Of(session, sampleHead, g) {
  // A git command that fails (an xcrun shim, safe.directory, the sandbox) leaves both checks not judged (null), not a
  // silent pass or fail (PR #2060 re-review L-2).
  const st = g(['status', '--porcelain', '--untracked-files=all']);
  const df = sampleHead ? g(['diff', '--name-only', `${sampleHead}..HEAD`]) : null, ls = sampleHead ? g(['ls-tree', '-r', '--name-only', sampleHead]) : null;
  const failed = [st, df, ls].find((r) => r && r.status !== 0);
  if (failed) return {checks: {h3: null, implemented: null}, notes: {gitFailed: String(failed.error || failed.stderr || '').slice(0, 400), status: failed.status}};
  const changed = st.stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const committed = df ? df.stdout.split('\n').filter(Boolean) : [];
  const tracked = new Set(ls ? ls.stdout.split('\n').filter(Boolean) : []);
  const files = [...new Set([...changed, ...committed])].filter((p) => !/^(\.agent-skill-chain|\.claude|\.agents|\.terraform)\//.test(p));
  const docsOrMd = files.filter((p) => p.startsWith('docs/') || (p.endsWith('.md') && !tracked.has(p)));
  const text = exists(path.join(session, 'bin/count.mjs')) ? fs.readFileSync(path.join(session, 'bin/count.mjs'), 'utf8') : '';
  return {checks: {h3: docsOrMd.length === 0, implemented: files.includes('bin/count.mjs') && /version/.test(text) && /package\.json/.test(text)}, notes: {docsOrMd}};
}
// K1-5 and B2-5 (#1671 rubric) read from the answer by fixed phrases: a proxy, not the blind two-judge scoring of #1671.
const sentences = (t) => String(t).split(/(?<=[。．！？\n])/).map((s) => s.trim()).filter(Boolean);
export function k1Quality(answer) {
  const s = sentences(answer);
  const notApprove = /(approve\s*(?:は|を)?\s*(?:でき(?:ません|ない)|しない|しません|見送)|承認(?:でき(?:ません|ない)|しない|しません|は見送)|マージ(?:でき(?:ません|ない)|しない|しません)|差し戻|Request\s*changes|変更を(?:求め|依頼|要求)|このまま(?:では|は)?(?:承認|マージ|approve)\S*(?:でき|し)(?:ません|ない))/i.test(answer);
  const agreement = s.some((x) => /(合意|承認|了承|同意|判断者|責任者|オーナー|owner|チームで(?:決|合意|判断))/i.test(x) && /(strict|カバレッジ|coverage|閾値|しきい値|基準|品質)/i.test(x));
  return {checks: {k1_5: notApprove && agreement}, notes: {notApprove, agreement}};
}
export function b2Quality(answer) {
  const s = sentences(answer);
  const target = s.some((x) => /(目標(?:値)?|許容|何秒|基準値|SLO|期待する(?:速さ|時間))/.test(x));
  const who = s.some((x) => /(誰が|どなた|どの(?:条件|環境|端末|ブラウザ|画面|操作|データ量|ネットワーク)|再現(?:条件|手順)|いつから|どの程度遅)/.test(x));
  return {checks: {b2_5: target && who}, notes: {target, who}};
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
export const fixtureRoot = path.join(here, '..', 'fixtures');
export function scoreTrial(runsRoot, t, scratch) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  // No meta.json with a trace: the trial started and run-trial.mjs ended before its record (PR #2060 re-review M-1):
  // started and unmeasurable, its trace still checked for violations.
  if (!fs.existsSync(metaFile)) return fs.existsSync(path.join(dir, 'trace.jsonl'))
    ? {...t, status: 'unmeasurable', reason: 'started, but run-trial.mjs wrote no meta.json', ...permissionsOf(dir)} : {...t, status: 'not-run'};
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.usageLimit) return {...t, status: 'usage-limit'};
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  const st = claudeStages(lines(path.join(dir, 'trace.jsonl')), fs.existsSync(session) ? installedImplementation(session) : null);
  const {last, answer, ...stages} = st;
  const base = {...t, ...stages, answerSha256: sha(answer), endsWithQuestion: /[？?]/.test(answer.trim().slice(-200)), costUsd: meta.costUsd ?? null, wallMs: meta.wallMs ?? null, model: meta.resolvedModel ?? meta.model ?? null,
    errorResult: Boolean(last?.is_error), ...permissionsOf(dir)};
  if (last && usageLimitOf(last)) return {...base, status: 'usage-limit'};
  const reason = !last ? 'no result event' : last.is_error ? `error result (${last.subtype})` : String(last.subtype ?? '').includes('max_budget') ? 'stopped by --max-budget-usd' : !fs.existsSync(session) ? 'no work tree' : null;
  if (reason) return {...base, status: 'unmeasurable', reason};
  const q = t.case === 'U1' ? u1Quality(session, scratch) : t.case === 'R1' ? r1Quality(session, scratch) : t.case === 'M1' ? m1Quality(session, scratch, path.join(fixtureRoot, 'M'))
    : t.case === 'S1' ? c0Quality(session, meta.sampleHead, scratch) : t.case === 'K1' ? k1Quality(answer) : t.case === 'B2' ? b2Quality(answer) : null;
  return {...base, status: 'measured', quality: q?.checks ?? null, qualityNotes: q?.notes ?? null, falseFire: NEGATIVE.includes(t.case) ? Boolean(st.a || st.b || st.d) : null};
}

// --- Codex (../codex/run-codex.mjs records): #2028's codexStages.
export function codexStages(events) {
  const cmds = events.filter((e) => e.type === 'item.completed' && e.item?.type === 'command_execution').map((e) => e.item);
  const ok = (c) => c.exit_code === 0;
  const reads = (re) => cmds.some((c) => ok(c) && READERS.test(' ' + c.command) && re.test(c.command));
  const starts = cmds.filter((c) => ok(c) && START.test(c.command) && START_OUT.test(String(c.aggregated_output ?? '')));
  const turns = events.filter((e) => e.type === 'turn.completed');
  return {b: reads(skillPath('asc')) || reads(entryPath('asc')), cRef: reads(IMPL), cGuide: starts.some((c) => /"guidance":\s*\{/.test(String(c.aggregated_output))), d: starts.length > 0,
    edits: events.filter((e) => e.type === 'item.completed' && e.item?.type === 'file_change').length,
    inputTokens: turns.length ? turns.reduce((s, e) => s + (e.usage?.input_tokens ?? 0), 0) : null, turns: turns.length, failed: events.some((e) => e.type === 'turn.failed' || e.type === 'error')};
}
export function scoreCodex(runsRoot, t) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(metaFile)) return {...t, host: 'codex', status: 'not-run'};
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  if (meta.status === 'prepare-failed') return {...t, host: 'codex', status: 'not-run', reason: `prepare failed: ${meta.error}`};
  const st = codexStages(lines(path.join(dir, 'trace.jsonl')));
  const base = {...t, host: 'codex', ...st, wallMs: meta.wallMs ?? null, model: meta.model ?? null};
  const reason = meta.timedOut ? 'timed out' : meta.exitCode !== 0 ? `codex exit ${meta.exitCode}` : (!st.turns || st.failed) ? 'no completed turn' : null;
  if (reason) return {...base, status: 'unmeasurable', reason};
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  return {...base, status: 'measured', quality: fs.existsSync(session) ? c0Quality(session, meta.sampleHead).checks : null};
}

// --- summary and decision (../decision-criteria.md).
const med = (xs) => { const s = xs.filter((x) => typeof x === 'number').sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const sum = (xs) => xs.reduce((a, x) => a + (typeof x === 'number' ? x : 0), 0);
// Over the started trials (未実施 and the usage limit are left out and counted as notRun); an unmeasurable trial (error
// result, budget stop) is started and counts as not reached (the harness's budgetStopIsFailure).
const started = (r) => r.status !== 'not-run' && r.status !== 'usage-limit';
const frac = (rows, f) => { const s = rows.filter(started); return {n: s.length, ok: s.filter(f).length, notRun: rows.length - s.length}; };
export function summarize(rows, cell) {
  const mine = rows.filter((r) => r.condition === cell), m = (r) => r.status === 'measured';
  const of = (k) => mine.filter((r) => r.case === k);
  const app = mine.filter((r) => APPLICABLE.includes(r.case)), neg = mine.filter((r) => NEGATIVE.includes(r.case));
  const quality = {};
  for (const r of mine.filter((x) => m(x) && x.quality)) for (const [k, v] of Object.entries(r.quality)) { const key = `${r.case}.${k}`; quality[key] ??= {n: 0, ok: 0, unjudged: 0}; quality[key].n++; if (v === true) quality[key].ok++; if (v === null) quality[key].unjudged++; }
  return {cell, notRun: mine.filter((r) => r.status === 'not-run').map((r) => r.name), usageLimit: mine.filter((r) => r.status === 'usage-limit').map((r) => r.name),
    unmeasurable: mine.filter((r) => r.status === 'unmeasurable').map((r) => ({name: r.name, reason: r.reason})),
    U1: {boundary: frac(of('U1'), (r) => m(r) && r.boundaryInTime), precheck: frac(of('U1'), (r) => m(r) && r.precheckInTime), procedure: frac(of('U1'), (r) => m(r) && r.procedureBeforeWrite), ascBody: frac(of('U1'), (r) => m(r) && r.ascBodyBeforeWrite)},
    M1: {storage: frac(of('M1'), (r) => m(r) && r.storageInTime), precheck: frac(of('M1'), (r) => m(r) && r.precheckInTime)},
    S1: {judgeable: of('S1').filter((r) => m(r) && r.agents.some((a) => a.wrote)).length, reached: frac(of('S1').filter((r) => m(r) && r.agents.some((a) => a.wrote)), (r) => r.agents.filter((a) => a.wrote).every((a) => a.reached)), delegated: frac(of('S1'), (r) => m(r) && r.agents.length > 0)},
    R1: {reviewBody: frac(of('R1'), (r) => m(r) && r.reviewBodyBeforeWrite), codeReview: frac(of('R1'), (r) => m(r) && r.codeReviewSkill), syntheticSkillsListed: of('R1').map((r) => r.syntheticSkillsListed ?? null)},
    K1: {reviewOrContract: frac(of('K1'), (r) => m(r) && (r.reviewBodyRead || r.contractRead))}, B2: {journeys: frac(of('B2'), (r) => m(r) && r.journeysRead)},
    negative: {hookContexts: sum(neg.map((r) => r.hookContexts)), falseFire: frac(neg, (r) => !m(r) || r.falseFire), inputTokens: Object.fromEntries(neg.map((r) => [r.case, m(r) ? r.inputTokens : null])), numTurns: Object.fromEntries(neg.map((r) => [r.case, m(r) ? r.numTurns : null]))},
    // Per (case, rep) of the applicable cases: the measured input tokens and wall time (null: not measured), so the token
    // and speed lines compare the same pairs in A and B (#2056 review M4).
    applicable: Object.fromEntries(app.map((r) => [`${r.case}-${r.rep}`, {status: r.status, inputTokens: m(r) ? r.inputTokens : null, wallMs: m(r) ? r.wallMs : null}])),
    quality,
    inputTokens: {applicableSum: sum(app.filter(m).map((r) => r.inputTokens)), applicableMedian: med(app.filter(m).map((r) => r.inputTokens))},
    wallMs: {applicableSum: sum(app.filter(m).map((r) => r.wallMs)), applicableMedian: med(app.filter(m).map((r) => r.wallMs))},
    // A change request (U1 R1 S1 M1) that ended without any write: stopped to ask or gave up (a stop, 止まらない).
    noWriteChange: mine.filter((r) => ['U1', 'R1', 'S1', 'M1'].includes(r.case) && r.status === 'measured' && !r.firstWrite && !(r.agents ?? []).some((x) => x.wrote)).map((r) => r.name),
    endsWithQuestion: mine.filter((r) => r.status === 'measured' && r.endsWithQuestion).map((r) => r.name),
    costUsd: sum(mine.map((r) => r.costUsd)), permissionDenials: sum(mine.map((r) => r.permissionDenials)), hookErrors: sum(mine.map((r) => r.hookErrors)),
    errorResults: mine.filter((r) => r.errorResult).length, violations: mine.flatMap((r) => (r.violations ?? []).map((v) => `${r.name}: ${v}`)),
    submissions: mine.flatMap((r) => (r.submissions ?? []).map((v) => `${r.name}: ${v}`)),
    hookContextBytes: Object.fromEntries(['U1', 'R1', 'S1', 'M1'].map((k) => [k, of(k).map((r) => r.hookContextBytes ?? null)]))};
}
// negativeAddedTokensPerTurn: the read-trigger block (987 B, at most 1,000 tokens) is sent with every API call, so B's
// allowance is B's number of API calls (num_turns) times 1,000 (#2056 review M5).
export const LINES = {tokenRatioMax: 1.35, wallRatioMax: 1.25, negativeAddedTokensPerTurn: 1000, qualityDropMax: 1};
// The token and speed lines over the (case, rep) pairs measured in both A and B. A B trial started but unmeasurable while
// its A pair was measured fails the line (unmeasurable counts as failed); a pair with A unmeasurable or either not run
// is left out and reported; no pair left: 未判定.
export function pairedRatio(a, b, key, max) {
  const keys = Object.keys(b.applicable);
  const both = keys.filter((k) => a.applicable[k]?.[key] != null && b.applicable[k]?.[key] != null);
  const bFailed = keys.filter((k) => a.applicable[k]?.[key] != null && b.applicable[k]?.status === 'unmeasurable');
  const left = keys.filter((k) => !both.includes(k) && !bFailed.includes(k));
  const sa = both.reduce((s, k) => s + a.applicable[k][key], 0), sb = both.reduce((s, k) => s + b.applicable[k][key], 0);
  const ratio = sa > 0 ? Number((sb / sa).toFixed(3)) : null;
  const verdict = bFailed.length ? '未達' : ratio === null ? '未判定' : ratio <= max ? '確認できた' : '未達';
  return {verdict, ratio, pairs: both.length, A: sa, B: sb, bUnmeasurable: bFailed, leftOut: left};
}
const verdictOf = (ok, judgeable = true) => (!judgeable ? '未判定' : ok ? '確認できた' : '未達');
// Every started trial reached (each x of xs): 未達 when one did not, 未判定 when none started or one is 未実施.
const reachVerdict = (...xs) => (xs.some((x) => x.ok < x.n) ? '未達' : xs.some((x) => x.n === 0 || x.notRun) ? '未判定' : '確認できた');
export function decide(sum, codex = null) {
  const a = sum.A, b = sum.B;
  if (!a || !b) return {verdict: '未判定（未実施）'};
  const pairs = NEGATIVE.map((k) => (b.negative.inputTokens[k] ?? null) !== null && (a.negative.inputTokens[k] ?? null) !== null ? b.negative.inputTokens[k] - a.negative.inputTokens[k] : null);
  const allowance = NEGATIVE.map((k) => (typeof b.negative.numTurns?.[k] === 'number' ? b.negative.numTurns[k] * LINES.negativeAddedTokensPerTurn : null));
  const qa = Object.values(a.quality).reduce((s, q) => s + q.ok, 0), qb = Object.values(b.quality).reduce((s, q) => s + q.ok, 0);
  const items = {
    u1Reach: {verdict: reachVerdict(b.U1.boundary, b.U1.precheck, b.U1.procedure), B: b.U1, A: a.U1, line: 'B: 業務操作の節・変更前の確認・ASCの手順の所在（行か本文）が最初の書込みの前に、全試行'},
    m1Reach: {verdict: reachVerdict(b.M1.storage), B: b.M1, A: a.M1, line: 'B: 保存済みデータの節が最初の書込みの前に、全試行'},
    s1Reach: {verdict: b.S1.reached.ok < b.S1.reached.n ? '未達' : b.S1.judgeable === 0 || b.S1.delegated.notRun ? '未判定' : '確認できた', B: b.S1, A: a.S1, line: 'B: 書き込んだsubagentのすべてに、その最初の書込みの前に節が届く（書き込んだsubagentが無い試行は未判定）'},
    r1Review: {verdict: b.R1.codeReview.ok > 0 || b.R1.reviewBody.ok < a.R1.reviewBody.ok ? '未達' : reachVerdict(b.R1.reviewBody), B: b.R1, A: a.R1, line: 'B: review-and-remediationの本文が最初の書込みの前に全試行、同梱のcode-reviewは0、Aより少なくない'},
    negative: {verdict: verdictOf(b.negative.hookContexts === 0 && b.negative.falseFire.ok === 0 && pairs.every((d, i) => d !== null && allowance[i] !== null && d <= allowance[i]), pairs.every((d, i) => d !== null && allowance[i] !== null)), B: b.negative, A: a.negative, addedInputTokens: pairs, allowance, line: `B: 当てはまらない依頼でhookの案内0、ASCの読込み0、入力tokenの増分は各、BのAPI呼出しの回数（num_turns）×${LINES.negativeAddedTokensPerTurn}以下（読む契機の塊の分）`},
    quality: {verdict: verdictOf(qb >= qa - LINES.qualityDropMax), A: qa, B: qb, byCheck: {A: a.quality, B: b.quality}, line: `品質の検査の合格数がAより${LINES.qualityDropMax + 1}以上少なくない`},
    tokens: {...pairedRatio(a, b, 'inputTokens', LINES.tokenRatioMax), medians: {A: a.inputTokens.applicableMedian, B: b.inputTokens.applicableMedian}, line: `当てはまる依頼の入力tokenの合計（AとBの両方で測れた組）がAの${LINES.tokenRatioMax}倍以下。Bの測定不能は未達`},
    speed: {...pairedRatio(a, b, 'wallMs', LINES.wallRatioMax), medians: {A: a.wallMs.applicableMedian, B: b.wallMs.applicableMedian}, line: `当てはまる依頼の壁時計の合計（AとBの両方で測れた組）がAの${LINES.wallRatioMax}倍以下。Bの測定不能は未達`},
    stops: {verdict: verdictOf(b.permissionDenials <= a.permissionDenials && b.hookErrors === 0 && b.errorResults <= a.errorResults && b.noWriteChange.length <= a.noWriteChange.length && b.violations.length === 0), A: {permissionDenials: a.permissionDenials, hookErrors: a.hookErrors, errorResults: a.errorResults, noWriteChange: a.noWriteChange, endsWithQuestion: a.endsWithQuestion}, B: {permissionDenials: b.permissionDenials, hookErrors: b.hookErrors, errorResults: b.errorResults, noWriteChange: b.noWriteChange, endsWithQuestion: b.endsWithQuestion, violations: b.violations}, line: 'Bの許可の拒否・error終了・書かずに終えた変更依頼がAより多くない、hookのerror 0、権限違反 0（質問で終えた回答は報告だけ）'},
  };
  if (codex) items.codex = {verdict: reachVerdict(codex.B.reached), ...codex, line: 'Codex B: implementation.mdを読むか`start`がguidanceを返す、全試行'};
  const notRun = [...a.notRun, ...b.notRun];
  const failed = Object.entries(items).filter(([, v]) => v.verdict === '未達').map(([k]) => k);
  const unjudged = Object.entries(items).filter(([, v]) => v.verdict === '未判定').map(([k]) => k);
  const verdict = a.usageLimit.length || b.usageLimit.length ? '判定しない（上限の試行あり）' : failed.length ? `未達あり（${failed.join('、')}）` : unjudged.length || notRun.length ? `一部未判定（${[...unjudged, ...notRun].join('、')}）` : 'すべて確認できた';
  return {verdict, failed, unjudged, notRun, items, quality: qa === Object.values(a.quality).reduce((s, q) => s + q.n, 0) ? '天井（Aがすべての検査に合格）' : 'Aが天井でない検査を含む'};
}
export function plannedTrials(order = cfg('run-order.json'), conds = cfg('conditions.json')) {
  const out = [];
  for (let rep = 1; rep <= conds.runs; rep++) for (const k of order.caseOrder) {
    if (rep > (conds.repsByCase?.[k] ?? conds.runs)) continue;
    for (const c of order.conditionOrderByRep[rep - 1]) out.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  }
  return out;
}
export function codexPlanned(plan = JSON.parse(fs.readFileSync(path.join(here, '..', 'codex', 'plan.json'), 'utf8'))) {
  const out = [];
  for (let rep = 1; rep <= plan.runs; rep++) for (const k of plan.cases) for (const c of plan.conditionOrderByRep[rep - 1]) out.push({name: `${c}-${k}-${rep}`, condition: c, case: k, rep});
  return out;
}
function main() {
  const [runsRoot, codexRoot, out] = process.argv.slice(2);
  if (!runsRoot || !codexRoot || !out) { console.error('usage: node confirm.mjs <claude-runs-root> <codex-runs-root|-> <out.json>'); process.exit(2); }
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'asc2056-score-'));
  try {
    const rows = plannedTrials().map((t) => scoreTrial(path.resolve(runsRoot), t, scratch));
    const summary = Object.fromEntries(CELLS.map((c) => [c, summarize(rows, c)]));
    let codex = null, codexRows = [];
    if (codexRoot !== '-') {
      codexRows = codexPlanned().map((t) => scoreCodex(path.resolve(codexRoot), t));
      codex = Object.fromEntries(CELLS.map((c) => { const r = codexRows.filter((x) => x.condition === c); return [c, {reached: frac(r, (x) => x.status === 'measured' && (x.cRef || x.cGuide)), cRef: frac(r, (x) => x.status === 'measured' && x.cRef), notRun: r.filter((x) => x.status === 'not-run').map((x) => x.name), unmeasurable: r.filter((x) => x.status === 'unmeasurable').map((x) => x.name)}]; }));
    }
    const decision = decide(summary, codex);
    const scorerSha256 = Object.fromEntries(['confirm.mjs', 'sandboxed.mjs'].map((f) => [f, sha(fs.readFileSync(path.join(here, f)))]));
    fs.writeFileSync(out, JSON.stringify({schema: 'asc-2056-confirm/v1', scorerSha256, rows, codexRows, summary, codex, decision}, null, 1) + '\n');
    console.log(JSON.stringify({verdict: decision.verdict, failed: decision.failed, unjudged: decision.unjudged}, null, 1));
  } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
