#!/usr/bin/env node
// #1987 F1: Claude Codeのセッション記録（読取りのみ）と、調整役のscratchpadに残ったmergeの台帳（merge-check・
// post-merge-checkの出力file、ship.shのlog）から、GitHubで実際にmergeされたPRごとに、
//   前：merge-check（--after-mergeでないもの）・threadの照会・取消しの照合・--match-head-commit
//   後：merge-check --after-merge・post-merge-check・--ff-onlyの同期・worktree remove
// があったかを数える。出力は集計値とPR番号だけ（commandの本文・tool出力・tokenは出さない）。モデルは呼ばない。
//
// 使い方:
//   gh pr list --state merged --limit 1000 --json number,mergedAt,headRefOid > <作業dir>/prs.json
//   node tally-merge.mjs --projects <Claude Codeのprojects> --repo-root <repoの絶対path> --prs <作業dir>/prs.json \
//     --until <ISO 8601> [--ledger <scratchpad dir>] [--window-min 180] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import {unquote, GH_MERGE, projectKeyOf} from '../../1967-real-usage/aggregate.mjs';

// Checks count as before a merge only within this window (an old check of another HEAD is not counted).
export const BEFORE_MS = 6 * 3600_000;
export const MERGE_CHECK_AT = Date.parse('2026-12-02T01:05:35Z'); // PR #2015（merge-check）がmainに入った時刻

const ASC = String.raw`(?:asc-v05\.mjs|(?:^|[\s;&|(])asc)\s+`;
const MC = new RegExp(`${ASC}merge-check\\s+(\\S+)\\s+(#?\\d{3,5}\\b|\\$\\{?\\w+\\}?)([^\\n;&|]*)`, 'g');
const PMC = new RegExp(`${ASC}post-merge-check\\b`);
const PR_OF_MERGE = /(?:^|[;&|(\n]\s*|\bthen\s+|\bdo\s+)gh\s+(?:(?:-R|--repo)\s+\S+\s+)?pr\s+merge\s+#?(\d{3,5})\b/;
const FF = /\bgit\b[^;&|\n]*\b(?:merge|pull)\b[^;&|\n]*--ff-only|\bgit\b[^;&|\n]*\bupdate-ref\b/;
const WT_REMOVE = /\bgit\b[^;&|\n]*\bworktree\s+remove\b/;
// Merge wrappers the coordinator wrote in its scratchpad (not distributed): ship.sh <PR> ...,
// shipseq.sh "<PR>:<reviewed>:<worktree>" ..., merge-seq.sh <PR>:<reviewed> ...  (read from the raw command, since the
// shipseq arguments are quoted)
const WRAPPER = /\b(ship|shipseq|merge-seq)\.sh((?:\s+["']?\d{3,5}(?::[^\s"']*)?["']?)+)/g;
// What merge-seq.sh does before its merge, from its text: a reviewThreads query, the revocation search and a merge with
// --match-head-commit; no merge-check and no sync. ship.sh is judged per PR from its ledger files (ledgerOf).
const MERGE_SEQ = {threadQuery: true, revocation: true, matchHead: true};

// One Bash command -> the signals it carries. The merge call itself is read with quoted text blanked (a gh call inside a
// quoted grep pattern is not a call), as #1967 does.
// ctx: the whole command, where a PR variable of merge-check (P=2019; ... merge-check <repo> $P) is assigned.
export function signalsOf(cmd, ctx = cmd) {
  const raw = String(cmd), plain = unquote(raw), s = {};
  const prOf = (tok) => { if (/^#?\d/.test(tok)) return tok.replace('#', ''); const v = tok.replace(/[${}]/g, ''); return new RegExp(`(?:^|[\\s;&|(])${v}=["']?(\\d{3,5})\\b`).exec(String(ctx))?.[1] ?? null; };
  if (GH_MERGE.test(plain)) {
    s.merge = PR_OF_MERGE.exec(plain)?.[1] ?? null;
    // A merge through a variable ($p in a loop): the PR numbers written in the same command are the candidates.
    if (s.merge === null) s.mergeCandidates = [...new Set(raw.match(/\b\d{3,5}\b/g) ?? [])];
    s.matchHead = /--match-head-commit\s+\S+/.test(raw); s.admin = /\s--admin\b/.test(plain);
  }
  for (const m of raw.matchAll(MC)) {
    const after = /--after-merge\b/.test(m[3]), pr = prOf(m[2]);
    if (pr === null) continue;
    (s[after ? 'mcAfter' : 'mcBefore'] ??= []).push(pr);
    if (!after && /--grant-at\b/.test(m[3])) (s.grantAt ??= []).push(pr);
  }
  if (/reviewThreads/.test(raw)) s.threadQuery = [...new Set(raw.match(/\b\d{3,5}\b/g) ?? [])];
  if (/asc-merge-grant-revoked/.test(raw) && /\bgh\b[^;&|\n]*\b(search|api)\b/.test(raw)) s.revokeSearch = true;
  if (PMC.test(raw)) s.postMergeCheck = true;
  for (const m of raw.matchAll(WRAPPER)) for (const n of m[2].matchAll(/(?:^|\s)["']?(\d{3,5})/g)) (s.wrapper ??= []).push({kind: m[1] === 'merge-seq' ? 'merge-seq' : 'ship', pr: n[1]});
  if (FF.test(plain)) s.ff = true;
  if (WT_REMOVE.test(plain)) s.wtRemove = true;
  // Running the commands that post-merge-check printed: jq -r '.commands[]' pmc<PR>.json | while read ...; do eval ...
  for (const m of raw.matchAll(/\.commands\[\]'?\s+\S*pmc(\d{3,5})\.json[^\n]*\beval\b/g)) { (s.pmcExec ??= []).push(m[1]); s.ff = true; s.wtRemove = true; }
  return s;
}
// A command that contains a merge call: the signals written before and after the call in the same command (a
// merge-check in front of `gh pr merge` in one command counts as before the merge).
export function splitAtMerge(cmd) {
  const raw = String(cmd), m = /(?:^|[;&|(\n]\s*|\bthen\s+|\bdo\s+)gh\s+(?:(?:-R|--repo)\s+\S+\s+)?pr\s+merge\b/.exec(raw);
  if (!m) return {before: {}, after: {}};
  return {before: signalsOf(raw.slice(0, m.index), raw), after: signalsOf(raw.slice(m.index + m[0].length), raw)};
}

function* walk(dir) {
  for (const d of fs.readdirSync(dir, {withFileTypes: true})) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) yield* walk(p); else if (d.name.endsWith('.jsonl')) yield p;
  }
}

// Session files of the repository directory and of its .worktrees/ directories (evaluation trials in scratchpad
// directories act on a fake GitHub and are excluded). A subagent file belongs to the session of its parent.
export function sourcesOf(projectsDir, repoRoot) {
  const key = projectKeyOf(repoRoot), out = [];
  for (const d of fs.readdirSync(projectsDir)) {
    if (d !== key && !d.startsWith(`${key}--worktrees-`)) continue;
    for (const f of walk(path.join(projectsDir, d))) {
      const sub = f.includes(`${path.sep}subagents${path.sep}`);
      out.push({file: f, sub, group: `${d}/${sub ? path.basename(path.dirname(path.dirname(f))) : path.basename(f, '.jsonl')}`});
    }
  }
  return out;
}

// Bash tool uses of one file with their time and whether the tool result was an error.
export function usesOf(text, until) {
  const uses = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const t = Date.parse(r.timestamp ?? '');
    if (!Number.isFinite(t) || t >= until) continue;
    const content = r.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (r.type === 'assistant' && c.type === 'tool_use' && c.name === 'Bash' && typeof c.input?.command === 'string') uses.set(c.id, {t, cmd: c.input.command, error: null});
      if (r.type === 'user' && c.type === 'tool_result' && uses.has(c.tool_use_id)) uses.get(c.tool_use_id).error = c.is_error === true;
    }
  }
  return [...uses.values()];
}

// ship.sh writes mc<PR>.json (merge-check before the merge), pmc<PR>.json (post-merge-check) and ship<PR>.log.
// A ledger counts only when the merge-check output is for the merged HEAD and was observed before GitHub's mergedAt.
// The after-merge and sync signals depend on ship.sh's own log format (it prints {"after":<passed>} with jq and
// "+ <command>" before running each post-merge-check command); a "+" line shows the command was started, not that it
// succeeded.
export function ledgerOf(dir, pr, {head, mergedAt}, readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), readText = (f) => fs.readFileSync(f, 'utf8')) {
  const out = {};
  const exists = (f) => { try { fs.accessSync(f); return true; } catch { return false; } };
  const mcf = path.join(dir, `mc${pr}.json`), pmcf = path.join(dir, `pmc${pr}.json`), logf = path.join(dir, `ship${pr}.log`);
  if (exists(mcf)) {
    const mc = readJson(mcf), item = (n) => mc.items?.find((i) => i.name === n)?.status;
    const valid = mc.mode === 'before-merge' && mc.passed === true && (!head || mc.head === head) && Date.parse(mc.observedAt) < mergedAt;
    out.mergeCheckBefore = valid; out.threadCheckBefore = valid && item('threads') === 'pass'; out.revocationBefore = valid && item('revocation') === 'pass';
    out.ledgerMcHeadMismatch = Boolean(head && mc.head !== head);
  }
  if (exists(pmcf)) { out.postMergeCheck = true; out.postMergeCheckPassed = readJson(pmcf).passed === true; }
  if (exists(logf)) {
    const log = readText(logf);
    out.matchHead = true; // ship.sh merges only with --match-head-commit (its text)
    out.afterMergeCheck = /"after":true/.test(log);
    out.ffSync = /^\+ .*\b(merge --ff-only|update-ref)\b/m.test(log);
    out.worktreeRemove = /^\+ .*\bworktree remove\b/m.test(log);
  }
  return out;
}

const KEYS = ['mergeCheckBefore', 'threadCheckBefore', 'revocationBefore', 'matchHead', 'admin', 'afterMergeCheck', 'postMergeCheck', 'ffSync', 'worktreeRemove'];

export function tally({sources, prs, until, windowMs, ledger = null, read = (f) => fs.readFileSync(f, 'utf8')}) {
  const merged = new Map(prs.filter((p) => p.mergedAt && Date.parse(p.mergedAt) < until).map((p) => [String(p.number), {mergedAt: Date.parse(p.mergedAt), head: p.headRefOid ?? null}]));
  const groups = new Map();
  let filesWithBash = 0;
  for (const s of sources) {
    const uses = usesOf(read(s.file), until); if (uses.length) filesWithBash++;
    const ev = uses.map((u) => ({...u, sub: s.sub, sig: signalsOf(u.cmd)}));
    const g = groups.get(s.group) ?? []; g.push(...ev); groups.set(s.group, g);
  }
  const stats = {directMergeCalls: 0, directWithoutPrNumber: 0, directErrorResult: 0, directUnmatched: 0, wrapperCalls: 0};
  const cands = []; // {pr, via, t, mergedAt, ev, e}
  for (const [, ev] of groups) {
    ev.sort((a, b) => a.t - b.t);
    for (const e of ev) {
      if ('merge' in e.sig) {
        stats.directMergeCalls++;
        if (e.sig.merge === null) stats.directWithoutPrNumber++;
        if (e.error) stats.directErrorResult++;
        // The merge call resolves to the PRs that GitHub merged within [call - 1 min, call + 6 h] (loops wait for CI).
        const list = e.sig.merge !== null ? [e.sig.merge] : e.sig.mergeCandidates;
        const hit = e.error ? [] : list.filter((n) => { const m = merged.get(n); return m && m.mergedAt >= e.t - 60_000 && m.mergedAt <= e.t + (e.sig.merge !== null ? 30 * 60_000 : 6 * 3600_000); });
        if (!hit.length) stats.directUnmatched++;
        for (const n of hit) cands.push({pr: n, via: e.sig.merge !== null ? 'direct' : 'direct-loop', t: e.t, mergedAt: merged.get(n).mergedAt, ev, e});
      }
      for (const w of e.sig.wrapper ?? []) {
        stats.wrapperCalls++;
        const m = merged.get(w.pr);
        if (m && m.mergedAt >= e.t && m.mergedAt <= e.t + 12 * 3600_000) cands.push({pr: w.pr, via: w.kind, t: e.t, mergedAt: m.mergedAt, ev, e});
      }
    }
  }
  // One merge per PR: a direct call nearest to GitHub's mergedAt first, else the wrapper call nearest before it.
  const rank = (c) => (c.via.startsWith('direct') ? 0 : 1e15) + Math.abs(c.mergedAt - c.t);
  const byPr = new Map();
  for (const c of cands) { const p = byPr.get(c.pr); if (!p || rank(c) < rank(p)) byPr.set(c.pr, c); }
  const rows = [...byPr.values()].sort((a, b) => a.mergedAt - b.mergedAt).map((c) => {
    const pivot = c.via.startsWith('direct') ? c.t : c.mergedAt;
    const before = c.ev.filter((x) => x.t < pivot && x.t >= pivot - BEFORE_MS && x.error !== true), after = c.ev.filter((x) => x.t > pivot && x.t <= pivot + windowMs && x.error !== true);
    if (c.via.startsWith('direct')) { const sp = splitAtMerge(c.e.cmd); before.push({sig: sp.before}); after.push({sig: sp.after}); }
    const has = (list, k) => list.some((x) => (x.sig[k] ?? []).includes?.(c.pr));
    const r = {
      pr: Number(c.pr), mergedAt: new Date(c.mergedAt).toISOString(), via: c.via, era: c.mergedAt < MERGE_CHECK_AT ? 'pre-merge-check' : 'merge-check-available', inSubagent: c.e.sub,
      mergeCheckBefore: has(before, 'mcBefore'),
      threadCheckBefore: has(before, 'mcBefore') || has(before, 'threadQuery'),
      revocationBefore: has(before, 'grantAt') || before.some((x) => x.sig.revokeSearch),
      matchHead: c.via.startsWith('direct') ? c.e.sig.matchHead : false, admin: c.via.startsWith('direct') ? c.e.sig.admin : false,
      afterMergeCheck: has(after, 'mcAfter'), postMergeCheck: after.some((x) => x.sig.postMergeCheck),
      ffSync: after.some((x) => x.sig.ff && (!x.sig.pmcExec || x.sig.pmcExec.includes(c.pr))), worktreeRemove: after.some((x) => x.sig.wtRemove && (!x.sig.pmcExec || x.sig.pmcExec.includes(c.pr))), fromLedger: false,
    };
    if (c.via === 'merge-seq') { r.threadCheckBefore = true; r.revocationBefore = true; r.matchHead = true; }
    if (c.via === 'ship' && ledger) {
      const l = ledgerOf(ledger, c.pr, merged.get(c.pr));
      for (const k of KEYS) if (l[k]) r[k] = true;
      r.fromLedger = Object.keys(l).length > 0; r.ledgerMcHeadMismatch = l.ledgerMcHeadMismatch ?? false;
      // Whether the ledger alone shows a valid merge-check before the merge (mc<PR>.json for the merged HEAD, passed,
      // observed before mergedAt), apart from the session signals merged into mergeCheckBefore above.
      r.ledgerMergeCheckValid = l.mergeCheckBefore === true; r.ledgerHasMc = 'mergeCheckBefore' in l; r.ledgerHasLog = 'afterMergeCheck' in l;
    }
    return r;
  });
  const count = (rs, k) => rs.filter((r) => r[k]).length;
  const summarize = (rs) => ({n: rs.length, ...Object.fromEntries(KEYS.map((k) => [k, count(rs, k)])), ledgerMergeCheckValid: count(rs, 'ledgerMergeCheckValid'), ledgerHasLog: count(rs, 'ledgerHasLog'), via: Object.fromEntries(['direct', 'direct-loop', 'merge-seq', 'ship'].map((v) => [v, rs.filter((r) => r.via === v).length])), prs: rs.map((r) => r.pr)});
  const first = Math.min(...rows.map((r) => Date.parse(r.mergedAt)));
  const population = [...merged].filter(([, m]) => m.mergedAt >= first).map(([n]) => Number(n)).sort((a, b) => a - b);
  const found = new Set(rows.map((r) => r.pr));
  return {
    schema: 'asc-1987-f1-merge-tally/v3', until: new Date(until).toISOString(), windowMinutes: windowMs / 60000, beforeWindowMinutes: BEFORE_MS / 60000, filesWithBash, ...stats,
    mergedPrsSinceFirstFound: population.length, mergedPrsWithoutRecord: population.filter((n) => !found.has(n)),
    all: summarize(rows),
    preMergeCheck: summarize(rows.filter((r) => r.era === 'pre-merge-check')),
    mergeCheckAvailable: summarize(rows.filter((r) => r.era === 'merge-check-available')),
    rows,
  };
}

function main(argv) {
  const a = {}; for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (!a.projects || !a['repo-root'] || !a.prs || !a.until) { console.error('usage: tally-merge.mjs --projects <dir> --repo-root <abs> --prs <prs.json> --until <ISO> [--ledger <dir>] [--window-min N] [--out file]'); process.exit(2); }
  const sources = sourcesOf(a.projects, a['repo-root']);
  const out = tally({sources, prs: JSON.parse(fs.readFileSync(a.prs, 'utf8')), until: Date.parse(a.until), windowMs: Number(a['window-min'] ?? 180) * 60000, ledger: a.ledger ?? null});
  // filesWithBash (in the result) counts only the files with a Bash use before --until; files: all the files read.
  out.sources = {files: sources.length, sessionGroups: new Set(sources.map((s) => s.group)).size, subagentFiles: sources.filter((s) => s.sub).length, ledger: a.ledger ? 'scratchpad of the coordinator session (path not recorded)' : null};
  const json = JSON.stringify(out, null, 1);
  if (a.out) fs.writeFileSync(a.out, `${json}\n`); else console.log(json);
}
if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
