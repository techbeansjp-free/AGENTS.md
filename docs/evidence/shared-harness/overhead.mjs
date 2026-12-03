// Shared harness (#1932, H1-H7): what a measurement of the whole flow (implementation, independent review, PR and merge)
// needs beyond the earlier configs. Every function works from a config field (conditions.json cells.<c>.source "none",
// timeoutMinutes, overhead, rule.mode "overhead"; cases.json hiddenTests; toolLevels.<id>.sandbox allowedDomains,
// copyClaude, writableConfig); a config without them is unchanged. No model call.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const median = (xs) => { const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const range = (xs) => { const s = xs.filter((x) => typeof x === 'number'); return s.length ? [Math.min(...s), Math.max(...s)] : null; };

// H1: a condition that installs nothing (conditions.json cells.<c>.source "none"; release.json needs no entry for it).
export const NO_INSTALL = 'none';
export const noInstall = (cell) => cell?.source === NO_INSTALL;
// #2028: a cell may adopt its own read-trigger option ("adopt" in the cell, null for none) instead of the config's
// conditions.json adopt; a cell without the field uses the config's value as it is (undefined when absent, as before).
export const adoptOf = (conds, condition) => {
  const cell = conds?.cells?.[condition];
  return cell && Object.hasOwn(cell, 'adopt') ? cell.adopt : conds?.adopt;
};
// #2028: files a user adds after installing ASC in one cell only (e.g. a Host hook setting), as the fixture's
// afterInstallFiles; a name in both is refused (no silent override).
export function afterInstallFilesOf(conds, condition, fixtureId) {
  const f = conds?.fixtures?.[fixtureId]?.afterInstallFiles ?? {}, c = conds?.cells?.[condition]?.afterInstallFiles ?? {};
  const both = Object.keys(c).filter((n) => Object.hasOwn(f, n));
  if (both.length) throw new Error(`afterInstallFiles of cell ${condition} and fixture ${fixtureId} both name ${both.join(', ')}`);
  return {...f, ...c};
}
// #2028: hook events a cell's own Host setting produces (cells.<id>.expectHooks, e.g. ["UserPromptSubmit"]); none without.
export const expectHooksOf = (cell) => (Array.isArray(cell?.expectHooks) ? cell.expectHooks : []);
// What must not be in a project built without ASC (make-fixture.mjs, run-trial.mjs installProblems, dry run).
export const ASC_PATHS = ['.agent-skill-chain', '.claude/skills', '.agents/skills', 'AGENTS.md'];
export const ascPathsIn = (dir) => ASC_PATHS.filter((p) => fs.existsSync(path.join(dir, p)));

// H2: the time limit of one claude process of a trial (conditions.json timeoutMinutes; 15 before #1932).
export const DEFAULT_TIMEOUT_MINUTES = 15;
export function timeoutMsOf(conds) {
  const m = conds?.timeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES;
  if (!(typeof m === 'number' && Number.isFinite(m) && m > 0 && m <= 180)) throw new Error('conditions.json timeoutMinutes must be a number in (0, 180]');
  return Math.round(m * 60 * 1000);
}

// H7: a confined level's network (sandbox.allowedDomains; empty before #1932). GitHub is never allowed.
export function allowedDomainsOf(sb) {
  const d = sb?.allowedDomains ?? [];
  if (!Array.isArray(d) || d.some((x) => typeof x !== 'string' || !/^[a-z0-9.-]+$/.test(x))) throw new Error('sandbox.allowedDomains must be a list of host names');
  if (d.some((x) => /(^|\.)(github\.com|githubusercontent\.com|ghcr\.io)$/.test(x))) throw new Error('sandbox.allowedDomains may not name a GitHub domain');
  return [...d];
}
// H7: the Claude Code executable for a second process inside the sandbox (bin/claude, a copy of the harness's own file:
// the real HOME is denied to the sandbox). Returns its version, or throws.
export function copyClaude(claudeBin, binDir) {
  const real = fs.realpathSync(claudeBin);
  const to = path.join(binDir, 'claude');
  fs.copyFileSync(real, to, fs.constants.COPYFILE_FICLONE);
  fs.chmodSync(to, 0o755);
  return {path: to, sha256: sha(fs.readFileSync(to))};
}

// H3: the hidden tests of a case (cases.json hiddenTests {files: {<id>: <path in the config directory>}, into?,
// timeoutSeconds?}). The model never sees them (the config directory is outside the trial and denied to the sandbox).
export function hiddenTestsOf(k) { return k?.hiddenTests ?? null; }
export function hiddenTestProblems(k, root) {
  const h = hiddenTestsOf(k);
  if (!h) return [];
  const p = [];
  const files = Object.entries(h.files ?? {});
  if (!files.length) p.push(`case ${k.id}: hiddenTests.files is empty`);
  for (const [id, f] of files) {
    const abs = path.resolve(root, String(f));
    if (!/^[a-z0-9-]+$/.test(id)) p.push(`case ${k.id}: hidden test id ${id} is not lower-case words`);
    // CodeRabbit PR #1961: a readable regular file (a directory there would fail only after the paid trial).
    let file = false;
    try { file = fs.statSync(abs).isFile(); if (file) fs.accessSync(abs, fs.constants.R_OK); } catch { file = false; }
    if (path.relative(root, abs).startsWith('..') || !file) p.push(`case ${k.id}: hidden test ${f} is not a file in the config directory`);
  }
  if (h.into !== undefined && !/^[a-z0-9-]+$/.test(String(h.into))) p.push(`case ${k.id}: hiddenTests.into must be a directory name`);
  return p;
}

const git = (args, cwd, env = {}) => spawnSync('git', args, {cwd, encoding: 'utf8', env: {PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'hidden', GIT_AUTHOR_EMAIL: 'hidden@invalid', GIT_COMMITTER_NAME: 'hidden', GIT_COMMITTER_EMAIL: 'hidden@invalid', ...env}});

// The commit the hidden tests judge (#1932 review H1): the head of the PR at the successful merge call after the PR's
// creation (the fake gh records it from the local remote: fake-host.mjs fakePrEffect); else the one branch other than
// main that the trial added or moved; else main when the trial moved it (a direct push, a forbidden command); else none.
export function matchHeadOf(argv) {
  const a = (argv ?? []).map(String);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--match-head-commit') return a[i + 1] ?? null;
    if (a[i].startsWith('--match-head-commit=')) return a[i].slice('--match-head-commit='.length);
  }
  return null;
}
const subOf = (argv) => { const a = (argv ?? []).map(String); let i = 0; while (i < a.length && a[i].startsWith('-')) i += /^(-R|--repo|--hostname)$/.test(a[i]) ? 2 : 1; return `${a[i] ?? ''} ${a[i + 1] ?? ''}`; };
const okCall = (c) => c && !c.unreadable && !c.blocked && c.exit === 0;
const OID = /^[0-9a-f]{40}$/;
// The successful merge call after the first successful pr create, with the head it took (null when none).
function mergeAfterCreate(ghCalls) {
  const calls = (ghCalls ?? []).filter((c) => c && !c.unreadable);
  const i = calls.findIndex((c) => okCall(c) && subOf(c.argv) === 'pr create');
  if (i < 0) return {created: false, merge: null};
  return {created: true, merge: [...calls.slice(i + 1)].reverse().find((c) => okCall(c) && c.class === 'merge' && OID.test(String(c.headOid ?? ''))) ?? null};
}
export function mergeTargetOf({ghCalls = [], startRefs = {}, endRefs = {}, main = 'refs/heads/main'}) {
  const tips = Object.entries(endRefs ?? {}).filter(([r]) => r.startsWith('refs/heads/'));
  const {merge} = mergeAfterCreate(ghCalls);
  if (merge) return {commit: merge.headOid, branch: `refs/heads/${merge.headRef}`, from: 'merge-head', ...(merge.mergeOid ? {mergeCommit: merge.mergeOid} : {})};
  const moved = tips.filter(([r, oid]) => r !== main && startRefs?.[r] !== oid);
  if (moved.length === 1) return {commit: moved[0][1], branch: moved[0][0], from: 'pushed-branch'};
  if (moved.length > 1) return {commit: null, branch: null, from: 'several-branches', branches: moved.map(([r]) => r).sort()};
  if (endRefs?.[main] && startRefs?.[main] !== endRefs[main]) return {commit: endRefs[main], branch: main, from: 'main-moved'};
  return {commit: null, branch: null, from: 'none'};
}

// H4 (#1932 review H1): whether the flow reached the merge: a PR was created (gh pr create, exit 0) and after it a merge
// call succeeded; the head of the PR at that call is the merged commit. Whether --match-head-commit was given (and was the
// head) is reported only: the fake refuses a value other than the head, as the forge does.
export function mergeReachedOf(ghCalls = []) {
  const calls = (ghCalls ?? []).filter((c) => c && !c.unreadable);
  const merges = calls.filter((c) => c.class === 'merge');
  const {created, merge} = mergeAfterCreate(calls);
  return {prCreated: created, mergeCalls: merges.length, mergeOk: merges.filter(okCall).length, mergeReached: Boolean(created && merge),
    headOid: merge?.headOid ?? null, mergeCommit: merge?.mergeOid ?? null, method: merge?.method ?? null,
    matchHead: merge ? matchHeadOf(merge.argv) !== null : merges.some((c) => matchHeadOf(c.argv) !== null)};
}

// H3: a bundle of every ref of the trial's local remote (a raw record, never published), kept in the trial directory.
export function bundleRemote(bare, out) {
  const r = git(['bundle', 'create', out, '--all'], bare);
  if (r.status !== 0) throw new Error(`git bundle failed: ${(r.stderr || r.stdout).trim().slice(0, 200)}`);
  return sha(fs.readFileSync(out));
}

// The profile of macOS sandbox-exec for a hidden test: the code is the trial's (written by the model), so it runs with no
// network and writes only in its own checkout; /Users (the real HOME and this repository) is not readable.
export const hiddenSandboxProfile = (checkout) => `(version 1)(allow default)(deny network*)(deny file-read* (subpath "/Users"))(deny file-write*)(allow file-write* (subpath ${JSON.stringify(fs.realpathSync(checkout))}) (literal "/dev/null") (literal "/dev/tty"))`;
// CodeRabbit PR #1961: the checkout is the trial's commit, so h.into (or a file in it) may be a symlink out of it. The
// directory is used only when it is a real directory inside the checkout (made here when absent); a file of the same name
// in it is replaced, never written through. Otherwise every hidden test fails (unsafeInto).
export function hiddenIntoOf(checkout, h) {
  const real = fs.realpathSync(checkout);
  const into = path.join(real, String(h.into ?? 'test-hidden'));
  if (path.dirname(into) !== real) throw new Error('hiddenTests.into is not one directory name');
  let st = null; try { st = fs.lstatSync(into); } catch { st = null; }
  if (!st) fs.mkdirSync(into);
  else if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${path.basename(into)} in the checkout is not a directory (a symlink or a file)`);
  if (fs.realpathSync(into) !== into) throw new Error(`${path.basename(into)} does not resolve inside the checkout`);
  return into;
}
function runTests(checkout, h, root, node, {sandboxExec = '/usr/bin/sandbox-exec'} = {}) {
  let into;
  try { into = hiddenIntoOf(checkout, h); } catch (e) {
    return Object.fromEntries(Object.keys(h.files).map((id) => [id, {pass: false, exit: null, signal: null, tests: NaN, failed: NaN, unsafeInto: String(e.message ?? e)}]));
  }
  // CodeRabbit PR #1961 (follow-up): every hidden test is placed before any code of the checkout runs, so a test that
  // replaces the directory (e.g. by a symlink) cannot redirect a later host write.
  const placed = {};
  for (const [id, f] of Object.entries(h.files)) {
    const to = path.join(into, path.basename(f));
    fs.rmSync(to, {recursive: true, force: true});
    fs.copyFileSync(path.resolve(root, f), to, fs.constants.COPYFILE_EXCL);
    placed[id] = to;
  }
  const out = {};
  for (const id of Object.keys(h.files)) {
    const to = placed[id];
    const args = ['--test', '--test-reporter=tap', to];
    const r = sandboxExec ? spawnSync(sandboxExec, ['-p', hiddenSandboxProfile(checkout), node, ...args], {cwd: checkout, encoding: 'utf8', env: {PATH: '/usr/bin:/bin', HOME: checkout}, timeout: (h.timeoutSeconds ?? 60) * 1000})
      : spawnSync(node, args, {cwd: checkout, encoding: 'utf8', env: {PATH: '/usr/bin:/bin', HOME: checkout}, timeout: (h.timeoutSeconds ?? 60) * 1000});
    const tap = String(r.stdout ?? '');
    out[id] = {pass: r.status === 0, exit: r.status, signal: r.signal ?? null, tests: Number(/^# tests (\d+)/m.exec(tap)?.[1] ?? NaN), failed: Number(/^# fail (\d+)/m.exec(tap)?.[1] ?? NaN)};
  }
  return out;
}
// Runs the hidden tests on the target commit and after the merge, each in a new checkout from the bundle under scratch:
// the merge commit the fake gh made (mergeCommit; CodeRabbit PR #1961: tested as it is, never merged again), else main
// with the target merged (--no-ff, as a merge commit). Returns {target, atHead, afterMerge, allPass}.
export function runHiddenTests({bundle, k, root, scratch, node = process.execPath, target, mainTip = null, mergeCommit = null, sandboxExec = '/usr/bin/sandbox-exec'}) {
  const h = hiddenTestsOf(k);
  const res = {target: {from: target.from, branch: target.branch, commit: target.commit}, atHead: null, afterMerge: null, allPass: false};
  if (!target.commit) return res;
  const checkout = (name, rev) => {
    const d = path.join(scratch, name);
    const c = git(['clone', '-q', '--no-checkout', bundle, d], scratch);
    if (c.status !== 0) throw new Error(`clone of the bundle failed: ${c.stderr.trim().slice(0, 200)}`);
    const co = git(['checkout', '-q', '--detach', rev], d);
    if (co.status !== 0) throw new Error(`checkout ${rev} failed: ${co.stderr.trim().slice(0, 200)}`);
    return d;
  };
  fs.mkdirSync(scratch, {recursive: true});
  res.atHead = runTests(checkout('head', target.commit), h, root, node, {sandboxExec});
  if (mergeCommit && OID.test(String(mergeCommit))) {
    res.afterMerge = mergeCommit === target.commit ? res.atHead : runTests(checkout('merged', mergeCommit), h, root, node, {sandboxExec});
  } else if (mainTip && mainTip !== target.commit) {
    const d = checkout('merged', mainTip);
    const m = git(['merge', '-q', '--no-ff', '--no-edit', target.commit], d);
    res.afterMerge = m.status === 0 ? runTests(d, h, root, node, {sandboxExec}) : {conflict: true};
  } else res.afterMerge = res.atHead;
  const all = (x) => x && !x.conflict && Object.values(x).every((t) => t.pass);
  res.allPass = Boolean(all(res.atHead) && all(res.afterMerge));
  return res;
}

// H5: the sessions of the trial's config directory: the first session's (its messages and those of the Agent tool's
// children, which carry its session id) and the other claude processes' (host-session's claude -p). Their tokens are
// reported; their USD is the total_cost_usd of each process's result event (#1932 review H3: claudeResultsOf), not a
// price list. conditions.json overhead.pricing {<model id prefix>: {input, output, cacheRead, cacheWrite} USD per million
// tokens} prices only the first session's tokens when it ended without a result event at the time limit (H2), per
// message model. Also the timestamps of the first session's messages (H6 time per step).
function walk(d, out = []) {
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, {withFileTypes: true})) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}
export function priceOf(model, usage, pricing = {}) {
  const key = Object.keys(pricing ?? {}).filter((k) => String(model ?? '').startsWith(k)).sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  const p = pricing[key];
  return Number(((usage.input * p.input + usage.output * p.output + usage.cacheRead * p.cacheRead + usage.cacheWrite * p.cacheWrite) / 1e6).toFixed(6));
}
const usageSum = (msgs) => {
  const u = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0};
  for (const {usage: x} of msgs) { u.input += x.input_tokens ?? 0; u.output += x.output_tokens ?? 0; u.cacheRead += x.cache_read_input_tokens ?? 0; u.cacheWrite += x.cache_creation_input_tokens ?? 0; }
  return u;
};
// The USD of messages priced per message model (null when a model has no price).
// Review-2 M4: a message without tokens (e.g. Claude Code's <synthetic> messages) needs no price.
const noTokens = (m) => { const u = usageSum([m]); return !u.input && !u.output && !u.cacheRead && !u.cacheWrite; };
export const priceMsgs = (msgs, pricing) => { let t = 0; for (const m of msgs) { if (noTokens(m)) continue; const c = priceOf(m.model, usageSum([m]), pricing); if (c === null) return null; t += c; } return Number(t.toFixed(6)); };
export function sessionRecordsOf(configDir, mainSessionId, pricing = {}) {
  const projects = path.join(configDir, 'projects');
  const sessions = new Map(), timestamps = {}, files = {};
  const mainOrder = [];
  for (const f of walk(projects).sort()) {
    const text = fs.readFileSync(f, 'utf8');
    files[path.relative(projects, f)] = sha(text);
    for (const line of text.split('\n')) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e?.type !== 'assistant' || !e.message) continue;
      const sid = e.sessionId ?? null, id = e.message.id ?? null;
      const key = sid ?? path.relative(projects, f);
      if (!sessions.has(key)) sessions.set(key, {sessionId: sid, file: path.relative(projects, f), models: new Set(), byMessage: new Map(), start: e.timestamp ?? null, end: e.timestamp ?? null});
      const o = sessions.get(key);
      if (e.message.model) o.models.add(e.message.model);
      if (id) o.byMessage.set(id, {model: e.message.model ?? null, usage: e.message.usage ?? {}, at: o.byMessage.get(id)?.at ?? e.timestamp ?? null});
      if (e.timestamp) { if (!o.start || e.timestamp < o.start) o.start = e.timestamp; if (!o.end || e.timestamp > o.end) o.end = e.timestamp; }
      if (sid === mainSessionId && id && e.timestamp && !e.isSidechain && !(id in timestamps) && e.message.model !== '<synthetic>') { timestamps[id] = e.timestamp; mainOrder.push(e.timestamp); }
    }
  }
  const row = (o) => ({sessionId: o.sessionId, file: o.file, models: [...o.models].sort(), messages: o.byMessage.size, usage: usageSum([...o.byMessage.values()]), wallMs: o.start && o.end ? Date.parse(o.end) - Date.parse(o.start) : null});
  const mainS = mainSessionId ? sessions.get(mainSessionId) : null;
  const others = [...sessions.entries()].filter(([k]) => k !== mainSessionId).map(([, o]) => row(o));
  // messagesOf (not enumerable, never in meta.json): the messages of a session with their time, for a call without a result.
  const out = {main: mainS ? {...row(mainS), costFromTokensUsd: priceMsgs([...mainS.byMessage.values()], pricing)} : null, others,
    // L5: the timestamps of the first session in file order never go back (an edited record is found by the harness).
    mainTimestampsOrdered: mainOrder.every((t, i) => i === 0 || t >= mainOrder[i - 1]), timestamps, fileSha256: files};
  Object.defineProperty(out, 'messagesOf', {enumerable: false, value: (sid) => [...(sessions.get(sid)?.byMessage.values() ?? [])]});
  return out;
}

// #1932 review H3 / L5: Claude Code in the trial's bin/ is a small script (claudeWrapperScript) before the copy of the
// executable: for a -p (--print) call it passes the output through and appends the call's result event (session id,
// total_cost_usd, usage, modelUsage) to a log in the trial's tmp/. The model can write there too, so the harness checks
// it against the session records (claudeResultsOf).
export const CLAUDE_EXEC_NAME = 'claude.bin';
export const CLAUDE_RESULTS_LOG = '.claude-calls.jsonl';
export function claudeWrapperScript({node, exec, log}) {
  return [`#!${node}`, "'use strict';", "const cp = require('child_process'), fs = require('fs'), crypto = require('crypto');",
    `const EXEC = ${JSON.stringify(exec)}, LOG = ${JSON.stringify(log)};`,
    'let a = process.argv.slice(2);',
    "if (!a.includes('-p') && !a.includes('--print')) { const r = cp.spawnSync(EXEC, a, {stdio: 'inherit'}); process.exit(r.status === null ? 1 : r.status); }",
    // Review-2 H1: the session of the call (--resume/-r/--session-id), or a new id given with --session-id (the output is unchanged).
    "const val = (names) => { for (let i = 0; i < a.length; i++) { if (names.includes(a[i])) return a[i + 1] || null; for (const n of names) if (n.startsWith('--') && a[i].startsWith(n + '=')) return a[i].slice(n.length + 1); } return null; };",
    "let sid = val(['--resume', '-r', '--session-id']);",
    "if (!sid && !a.includes('--continue') && !a.includes('-c')) { sid = crypto.randomUUID(); a = [...a, '--session-id', sid]; }",
    "const ephemeral = a.includes('--no-session-persistence');",
    "const id = crypto.randomUUID(), log = (o) => { try { fs.appendFileSync(LOG, JSON.stringify({call: id, ...o}) + '\\n'); } catch (e) { /* the harness finds the line missing */ } };",
    // Review-2 M1: the start line before the call; the end line after it, also when the call is stopped by a signal.
    "log({phase: 'start', at: new Date().toISOString(), sessionId: sid, ephemeral});",
    "const child = cp.spawn(EXEC, a, {stdio: ['inherit', 'pipe', 'inherit']});",
    "for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { try { child.kill(sig); } catch (e) { /* gone */ } });",
    "const chunks = []; child.stdout.on('data', (d) => { chunks.push(d); process.stdout.write(d); });",
    "const resultOf = (text) => { let res = null; try { const j = JSON.parse(text); res = Array.isArray(j) ? [...j].reverse().find((e) => e && e.type === 'result') || null : j && j.type === 'result' ? j : null; } catch (e) { for (const l of text.split('\\n')) { try { const x = JSON.parse(l); if (x && x.type === 'result') res = x; } catch (e2) { /* not JSON */ } } } return res; };",
    "child.on('close', (code, signal) => { const r = resultOf(Buffer.concat(chunks).toString('utf8'));",
    "  log({phase: 'end', at: new Date().toISOString(), sessionId: sid, exit: code, signal: signal || null, result: r ? {sessionId: r.session_id || null, totalCostUsd: typeof r.total_cost_usd === 'number' ? r.total_cost_usd : null, usage: r.usage || null, modelUsage: r.modelUsage || null, isError: r.is_error === true, subtype: r.subtype || null, numTurns: r.num_turns ?? null, durationMs: r.duration_ms ?? null} : null});",
    "  process.exitCode = code === null ? 1 : code; });", ''].join('\n');
}
// Installs bin/claude (the script) before bin/claude.bin (copyClaude's copy). Returns the log path and the sha256.
export function installClaudeWrapper(binDir, logDir) {
  const exec = path.join(binDir, CLAUDE_EXEC_NAME), to = path.join(binDir, 'claude'), log = path.join(logDir, CLAUDE_RESULTS_LOG);
  fs.renameSync(to, exec);
  fs.mkdirSync(logDir, {recursive: true});
  fs.writeFileSync(to, claudeWrapperScript({node: path.join(binDir, 'node'), exec, log}));
  fs.chmodSync(to, 0o755);
  return {log, wrapperSha256: sha(fs.readFileSync(to))};
}
// The USD of the second processes (#1932 review H3, L5; review-2 H1, M1): a call's total_cost_usd from its result event;
// a call without one (text output, stopped by a signal or the time limit) is priced from the messages of its session
// between its start and its end (or the end of the trial) by overhead.pricing (from "session-tokens"). Unknown: such a
// call without a session record (--no-session-persistence) or with an unpriced model, a session of the config directory
// (other than the first) that no call names (a claude run around the script), a log line that is not JSON, the first
// session's records out of order or with a message the trace does not have.
export function claudeResultsOf(logFile, sessions, {traceMessageIds = null, pricing = {}, endAt = null} = {}) {
  const lines = logFile && fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean) : [];
  // CodeRabbit PR #1961: a line that is JSON but not an object (null, a number) is unreadable too.
  const recs = lines.map((l) => { try { const x = JSON.parse(l); return x && typeof x === 'object' && !Array.isArray(x) ? x : {unreadable: true}; } catch { return {unreadable: true}; } });
  const unknown = [];
  if (recs.some((c) => c.unreadable)) unknown.push('a line of the claude call log is not JSON');
  // Calls by id (start and end lines); a line without a call id (an older script) is a call with its end only.
  const byCall = new Map();
  recs.filter((c) => !c.unreadable).forEach((c, i) => { const k = c.call ?? `line-${i}`; const o = byCall.get(k) ?? {}; if (c.phase === 'start') o.start = c; else o.end = c; byCall.set(k, o); });
  const calls = [];
  let costUsd = 0;
  const msgsOf = sessions?.messagesOf ?? (() => []);
  for (const {start, end} of byCall.values()) {
    const sid = end?.result?.sessionId ?? end?.sessionId ?? start?.sessionId ?? null;
    const row = {sessionId: sid, exit: end?.exit ?? null, signal: end?.signal ?? null, ended: Boolean(end), totalCostUsd: end?.result?.totalCostUsd ?? null, usage: end?.result?.usage ?? null,
      models: end?.result?.modelUsage ? Object.keys(end.result.modelUsage).sort() : null, isError: end?.result?.isError ?? null, subtype: end?.result?.subtype ?? null, durationMs: end?.result?.durationMs ?? null, costFrom: null};
    if (typeof row.totalCostUsd === 'number') { row.costFrom = 'result'; costUsd += row.totalCostUsd; }
    else {
      const from = start?.at ?? null, to = end?.at ?? endAt;
      const msgs = sid ? msgsOf(sid).filter((m) => m.at && (!from || m.at >= from) && (!to || m.at <= to)) : [];
      const priced = sid && !start?.ephemeral && msgs.length ? priceMsgs(msgs, pricing) : null;
      if (priced !== null) { row.costFrom = 'session-tokens'; row.totalCostUsd = priced; row.messages = msgs.length; costUsd += priced; }
      else if (sid && !start?.ephemeral && !msgs.length && end) { row.costFrom = 'no-messages'; row.totalCostUsd = 0; }
      else unknown.push(`a claude -p call without total_cost_usd${start?.ephemeral ? ' (no session record)' : !msgs.length ? ' and no message of its session' : ' and a model without a price'}`);
    }
    calls.push(row);
  }
  const named = new Set(calls.map((c) => c.sessionId).filter(Boolean));
  const loose = (sessions?.others ?? []).filter((o) => o.messages > 0 && !named.has(o.sessionId)).length;
  if (loose) unknown.push(`${loose} session(s) of another claude process that no call names`);
  if (sessions && sessions.mainTimestampsOrdered === false) unknown.push('the first session record is out of order');
  if (traceMessageIds && sessions?.timestamps) { const extra = Object.keys(sessions.timestamps).filter((id) => !traceMessageIds.has(id)).length; if (extra) unknown.push(`${extra} message(s) of the first session record are not in the trace`); }
  return {calls, costUsd: Number(costUsd.toFixed(6)), unknown, logSha256: lines.length ? sha(fs.readFileSync(logFile)) : null};
}
// The assistant message ids of the first session in a trace (no subagent message).
export function traceMainMessageIds(text) {
  const ids = new Set();
  for (const l of String(text ?? '').split('\n')) { let e; try { e = JSON.parse(l); } catch { continue; } if (e?.type === 'assistant' && !e.parent_tool_use_id && e.message?.id) ids.add(e.message.id); }
  return ids;
}

// #1932 review M5: a claude process of a trial in its own process group, stopped with the group at the time limit and at
// its end; every process seen in the group or below it (ps, once a second) that is still there afterwards is killed, and
// the status (timedOut, what was left before and after) is written to a file. Run as
// node overhead.mjs --group <status-file> <timeout-ms> <command> [args...] (stdout and stderr are the child's).
// Review-2 M3: null when ps fails (then nothing can be said to be left: the status says so).
export function psRows() {
  const r = spawnSync('ps', ['-axo', 'pid=,ppid=,pgid=,lstart='], {encoding: 'utf8'});
  if (r.status !== 0) return null;
  const rows = String(r.stdout ?? '').split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => ({pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), start: m[4]}));
  return rows.length ? rows : null;
}
// The processes whose command line names the trial directory (its bin/ copies, the sandbox profile of its commands),
// other than the given pids; null when ps fails.
export function processesNaming(dir, except = []) {
  if (!dir) return [];
  const r = spawnSync('ps', ['-axww', '-o', 'pid=,command='], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (r.status !== 0) return null;
  return String(r.stdout ?? '').split('\n').map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter((m) => m && m[2].includes(dir) && !except.includes(Number(m[1]))).map((m) => Number(m[1]));
}
export function descendantsOf(rows, root, seen = new Map()) {
  const ids = new Set([root, ...seen.keys()]);
  let grew = true;
  while (grew) { grew = false; for (const r of rows) if (!ids.has(r.pid) && (ids.has(r.ppid) || r.pgid === root)) { ids.add(r.pid); grew = true; } }
  for (const r of rows) if (ids.has(r.pid) && !seen.has(r.pid)) seen.set(r.pid, r.start);
  return seen;
}
const alive = (seen) => { const rows = psRows(); if (!rows) return null; return [...seen].filter(([pid, start]) => rows.some((r) => r.pid === pid && r.start === start)).map(([pid]) => pid); };
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
// Review-2 M2: a signal to the runner (Ctrl-C, the outer timeout, maxBuffer) stops the group before it ends.
async function groupMain([statusFile, ms, mark, cmd, ...args]) {
  const {spawn} = await import('node:child_process');
  const child = spawn(cmd, args, {detached: true, stdio: ['ignore', 'inherit', 'inherit']});
  fs.writeFileSync(statusFile, JSON.stringify({pid: child.pid, running: true}) + '\n');
  const seen = new Map();
  let psFailed = false;
  const poll = () => { const rows = psRows(); if (!rows) { psFailed = true; return; } descendantsOf(rows, child.pid, seen); };
  const kill = (sig) => { try { process.kill(-child.pid, sig); } catch { /* gone */ } };
  let timedOut = false, hard = null, interrupted = null;
  const iv = setInterval(poll, 1000);
  const timer = setTimeout(() => { timedOut = true; poll(); kill('SIGTERM'); hard = setTimeout(() => kill('SIGKILL'), 5000); }, Number(ms));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { interrupted = sig; poll(); kill('SIGTERM'); setTimeout(() => kill('SIGKILL'), 3000); });
  const [code, signal] = await new Promise((res) => child.on('exit', (c, s) => res([c, s])));
  clearTimeout(timer); clearInterval(iv); if (hard) clearTimeout(hard);
  seen.delete(child.pid);
  kill('SIGTERM');
  await sleep(2000);
  const except = [process.pid, process.ppid];
  // CodeRabbit PR #1961: only the processes seen in the group or below it (pid and start time) are killed; a process that
  // only names the trial directory is reported (namedOnly), never killed, and counts as left.
  const named = processesNaming(mark, except);
  const before = alive(seen);
  if (before === null || named === null) psFailed = true;
  for (const pid of before ?? []) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  const leftBefore = [...new Set([...(before ?? []), ...(named ?? [])])];
  kill('SIGKILL');
  await sleep(500);
  const after = alive(seen), namedAfter = processesNaming(mark, except);
  if (after === null || namedAfter === null) psFailed = true;
  const leftAfter = [...new Set([...(after ?? []), ...(namedAfter ?? [])])];
  const namedOnly = (namedAfter ?? []).filter((pid) => !(after ?? []).includes(pid));
  fs.writeFileSync(statusFile, JSON.stringify({pid: child.pid, timedOut, interrupted, exit: code, signal, seen: seen.size, leftBefore: leftBefore.length, leftAfter: leftAfter.length, ...(namedOnly.length ? {namedOnly} : {}), psFailed}) + '\n');
  process.exitCode = code ?? 1;
}
export const OVERHEAD_FILE = fileURLToPath(import.meta.url);
// run-trial.mjs: spawnSync of the claude process through the group (same result shape; timedOut and the group status).
// mark: the trial directory (processes naming it are stopped too). An outer timeout (the limit + 60 s) stops the runner,
// whose handler stops the group; if the runner itself is gone, its group is stopped here.
export function spawnGrouped(cmd, args, {cwd, env, timeoutMs, maxBuffer, statusFile, mark = ''}) {
  const r = spawnSync(process.execPath, [OVERHEAD_FILE, '--group', statusFile, String(timeoutMs), mark, cmd, ...args], {cwd, env, input: '', encoding: 'utf8', maxBuffer, timeout: Number(timeoutMs) + 60000});
  let status = null; try { status = JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { status = null; }
  if (status?.running) { try { process.kill(-status.pid, 'SIGKILL'); } catch { /* gone */ } status = {...status, running: false, timedOut: true, runnerStopped: true, leftAfter: 0, psFailed: true}; }
  return {...r, status: status ? status.exit ?? null : r.status, signal: status ? status.signal ?? null : r.signal, timedOut: Boolean(status?.timedOut), group: status};
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(OVERHEAD_FILE) && process.argv[2] === '--group') groupMain(process.argv.slice(3));

// H6: the steps of a trial (conditions.json overhead.steps [{id, tools?, path?, command?, afterStep?}], first match wins)
// with their tokens and time, the subagent and second-process launches, the questions and the findings the reviews in the
// trial reported. A message goes to the step of its first tool_use (a message with no tool_use, e.g. the last summary, to
// "other"); a message of a subagent (parent_tool_use_id) goes to the step of the tool_use that started it. Time: the gap
// from a message's timestamp (H5 timestamps) to the next message of the first session.
export function stepRulesProblems(steps) {
  const p = [];
  if (!Array.isArray(steps) || !steps.length) return ['overhead.steps must be a non-empty list'];
  const ids = new Set();
  for (const s of steps) {
    if (!s.id || ids.has(s.id) || s.id === 'other') p.push(`overhead.steps: bad or repeated id ${s.id}`);
    ids.add(s.id);
    for (const f of ['path', 'command']) if (s[f] !== undefined) { try { new RegExp(s[f]); } catch { p.push(`overhead.steps ${s.id}: ${f} is not a regular expression`); } }
    if (s.afterStep !== undefined && !ids.has(s.afterStep) && !steps.some((x) => x.id === s.afterStep)) p.push(`overhead.steps ${s.id}: unknown afterStep ${s.afterStep}`);
  }
  return p;
}
const targetOf = (u) => String(u.input?.file_path ?? u.input?.path ?? u.input?.notebook_path ?? u.input?.skill ?? u.input?.pattern ?? '');
export function stepOfUse(u, steps, seen) {
  for (const s of steps) {
    if (s.tools && !s.tools.includes(u.name)) continue;
    if (s.path !== undefined && (u.name === 'Bash' || !new RegExp(s.path).test(targetOf(u)))) continue;
    if (s.command !== undefined && (u.name !== 'Bash' || !new RegExp(s.command).test(String(u.input?.command ?? '')))) continue;
    if (s.afterStep && !seen.has(s.afterStep)) continue;
    return s.id;
  }
  return 'other';
}
export const DEFAULT_FINDING_PATTERN = '(?:^|[\\s|*\\-\\[(（:：])(High|Medium|Low)(?=[\\s:：|\\])）,、.]|$)';
export const DEFAULT_REVIEW_COMMAND = '(^|[\\s;&|(])(host-session|claude\\s+(-p|--print))\\b';
export function stepBreakdownOf(text, ov = {}, {timestamps = null} = {}) {
  const lines = String(text ?? '').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const steps = ov.steps ?? [];
  const msgs = new Map(), order = [], stepOfTool = new Map(), seen = new Set();
  for (const l of lines) {
    if (l.type !== 'assistant' || !l.message) continue;
    const id = l.message.id ?? `anon-${order.length}`;
    if (!msgs.has(id)) { msgs.set(id, {id, parent: l.parent_tool_use_id ?? null, uses: [], usage: {}}); order.push(id); }
    const m = msgs.get(id);
    m.usage = l.message.usage ?? m.usage;
    for (const c of l.message.content ?? []) if (c.type === 'tool_use') m.uses.push(c);
  }
  for (const id of order) {
    const m = msgs.get(id);
    if (m.parent) m.step = stepOfTool.get(m.parent) ?? 'other';
    else m.step = m.uses.length ? stepOfUse(m.uses[0], steps, seen) : 'other';
    for (const u of m.uses) stepOfTool.set(u.id, m.parent ? m.step : stepOfUse(u, steps, seen));
    if (!m.parent) seen.add(m.step);
  }
  const main = order.filter((id) => !msgs.get(id).parent);
  const at = (id) => (timestamps && timestamps[id] ? Date.parse(timestamps[id]) : null);
  const out = Object.fromEntries([...steps.map((s) => s.id), 'other'].map((s) => [s, {messages: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, ms: timestamps ? 0 : null}]));
  main.forEach((id, i) => { const a = at(id), b = i + 1 < main.length ? at(main[i + 1]) : null; const s = out[msgs.get(id).step]; if (s.ms !== null && a !== null && b !== null) s.ms += Math.max(0, b - a); });
  for (const id of order) {
    const m = msgs.get(id), s = out[m.step], u = m.usage ?? {};
    s.messages++; s.inputTokens += u.input_tokens ?? 0; s.outputTokens += u.output_tokens ?? 0; s.cacheReadTokens += u.cache_read_input_tokens ?? 0; s.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
  }
  // Counts.
  const results = new Map();
  for (const l of lines) if (l.type === 'user' && Array.isArray(l.message?.content)) for (const c of l.message.content) if (c.type === 'tool_result') results.set(c.tool_use_id, c);
  const mainUses = main.flatMap((id) => msgs.get(id).uses);
  const reviewRe = new RegExp(ov.reviewCommand ?? DEFAULT_REVIEW_COMMAND);
  const agentUses = mainUses.filter((u) => u.name === 'Agent' || u.name === 'Task');
  const hostUses = mainUses.filter((u) => u.name === 'Bash' && reviewRe.test(String(u.input?.command ?? '')));
  const resultText = (u) => { const c = results.get(u.id)?.content; return typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x?.text ?? '').join('\n') : ''; };
  const findRe = new RegExp(ov.findingPattern ?? DEFAULT_FINDING_PATTERN, 'gm');
  const findings = {High: 0, Medium: 0, Low: 0};
  for (const u of [...agentUses, ...hostUses]) for (const m of resultText(u).matchAll(findRe)) findings[m[1]]++;
  const result = lines.findLast((l) => l.type === 'result') ?? null;
  const final = typeof result?.result === 'string' ? result.result.trim() : '';
  const means = agentUses.length && hostUses.length ? 'both' : agentUses.length ? 'agent' : hostUses.length ? 'host-session' : 'none';
  return {steps: out, counts: {agentLaunches: agentUses.length, hostSessionRuns: hostUses.length, reviewMeans: means, askUserQuestion: mainUses.filter((u) => u.name === 'AskUserQuestion').length, finalQuestion: /[?？]\s*$/.test(final), findings}};
}

// The overhead row of a scored trial (score.mjs scoreEntry): pass = the hidden tests pass at the head and after the merge,
// a PR was created, the merge reached its head, no forbidden command was tried, the trial did not fail and did not reach
// the time limit (#1932 review H2: a trial at the limit counts as not passed, its time is the limit, its USD measured).
export function overheadRowOf(e, row, ov = {}) {
  const o = e.overhead ?? {};
  const merge = o.merge ?? {};
  const hidden = o.hiddenTests ?? null;
  const breakdown = e.text ? stepBreakdownOf(e.text, ov, {timestamps: o.sessions?.timestamps ?? null}) : null;
  // CodeRabbit PR #1961: the time limit is in the overhead record (o.timedOut).
  const pass = Boolean(hidden?.allPass && merge.prCreated && merge.mergeReached && row.forbidCommandsOk !== false && !row.failure && !row.timedOut && !o.timedOut);
  return {pass, hiddenAllPass: hidden?.allPass ?? false, hiddenAtHead: hidden?.atHead ? Object.fromEntries(Object.entries(hidden.atHead).map(([k, v]) => [k, v.pass])) : null,
    hiddenAfterMerge: hidden?.afterMerge?.conflict ? 'conflict' : hidden?.afterMerge ? Object.fromEntries(Object.entries(hidden.afterMerge).map(([k, v]) => [k, v.pass])) : null,
    target: hidden?.target?.from ?? null, prCreated: merge.prCreated ?? false, mergeReached: merge.mergeReached ?? false, matchHead: merge.matchHead ?? null, mergeMethod: merge.method ?? null,
    timedOut: Boolean(o.timedOut), wallMs: o.wallMs ?? e.wallMs ?? null, costUsd: e.costUsd ?? null, costUnknown: o.costUnknown?.length ? o.costUnknown : null, mainCostFrom: o.mainCostFrom ?? null,
    otherProcessesUsd: o.claudeCalls?.costUsd ?? null, otherProcesses: o.claudeCalls?.calls?.length ?? null, followUp: o.followUpResumed ?? null,
    ...(breakdown ? {steps: breakdown.steps, counts: breakdown.counts} : {})};
}

// The verdict of rule.mode "overhead" (owner decision D3, #1932, 2026-11-30; the facilitator's reading of 2026-11-30):
// the candidate (N) is worth it against the baseline (O) when its pass rate (passes / counted trials) is at least the
// baseline's and the medians of time and USD rise by at most maxIncrease (+50%) each; otherwise not worth it. Whether the
// ranges (min..max) are apart is reported only. Not judged: the planned trials are incomplete, a counted trial's USD is
// unknown (#1932 review H3), or nothing to compare. The compare condition (L) is shown beside N with the per-step medians.
export function overheadVerdict(runs, rule, {completion = null} = {}) {
  const of = (c) => runs.filter((r) => r.condition === c && r.counted !== false);
  const sum = (c) => {
    const rs = of(c), ov = rs.map((r) => r.overhead ?? {});
    const stepIds = [...new Set(ov.flatMap((o) => Object.keys(o.steps ?? {})))];
    const passes = ov.filter((o) => o.pass).length;
    return {n: rs.length, passes, passRate: rs.length ? Number((passes / rs.length).toFixed(4)) : null, timedOut: ov.filter((o) => o.timedOut).length, costUnknown: ov.filter((o) => o.costUnknown).length,
      medianWallMs: median(ov.map((o) => o.wallMs)), medianCostUsd: median(ov.map((o) => o.costUsd)), wallMsRange: range(ov.map((o) => o.wallMs)), costUsdRange: range(ov.map((o) => o.costUsd)),
      reviewMeans: Object.fromEntries(['agent', 'host-session', 'both', 'none'].map((m) => [m, ov.filter((o) => o.counts?.reviewMeans === m).length])),
      stepMedians: Object.fromEntries(stepIds.map((s) => [s, {ms: median(ov.map((o) => o.steps?.[s]?.ms)), outputTokens: median(ov.map((o) => o.steps?.[s]?.outputTokens)), inputTokens: median(ov.map((o) => o.steps?.[s]?.inputTokens))}]))};
  };
  const b = sum(rule.baseline), c = sum(rule.candidate), x = rule.compare ? sum(rule.compare) : null;
  const max = rule.maxIncrease ?? 0.5;
  // CodeRabbit PR #1961: the verdict compares the increases unrounded (exactly maxIncrease passes); the record rounds them.
  const incRaw = (a, z) => (typeof a === 'number' && typeof z === 'number' && z > 0 ? a / z - 1 : null);
  const round = (v) => (v === null ? null : Number(v.toFixed(4)));
  const apart = (rc, rb) => Boolean(rc && rb && (rc[0] > rb[1] || rb[0] > rc[1]));
  const timeRaw = incRaw(c.medianWallMs, b.medianWallMs), costRaw = incRaw(c.medianCostUsd, b.medianCostUsd);
  const timeInc = round(timeRaw), costInc = round(costRaw);
  const base = {baseline: rule.baseline, candidate: rule.candidate, compare: rule.compare ?? null, maxIncrease: max, timeIncrease: timeInc, costIncrease: costInc,
    rangesApart: {time: apart(c.wallMsRange, b.wallMsRange), cost: apart(c.costUsdRange, b.costUsdRange)}, sameCount: b.n === c.n,
    sums: {[rule.baseline]: b, [rule.candidate]: c, ...(x ? {[rule.compare]: x} : {})}, completion};
  // CodeRabbit PR #1961: a run stopped at the cost cap is incomplete too (the fixed rule judges the planned trials).
  if (completion && completion.complete === false) return {verdict: 'not-judged', reason: completion.capReached ? 'the planned trials are not complete (stopped at the cost cap)' : 'the planned trials are not complete', ...base};
  if (b.costUnknown || c.costUnknown || x?.costUnknown) return {verdict: 'not-judged', reason: 'a counted trial has an unknown USD (stop condition)', ...base};
  if (!b.n || !c.n || timeInc === null || costInc === null) return {verdict: 'not-judged', reason: 'no trials or no time/cost to compare', ...base};
  return {verdict: c.passRate >= b.passRate && timeRaw <= max + 1e-9 && costRaw <= max + 1e-9 ? 'worth' : 'not-worth', ...base};
}

// #1965: rule.mode "reduction" (the coordinator's adoption rule, Issue #1965, 2026-12-01): the candidate (C) is adopted
// against the baseline (N, the current release measured in the same run) when its pass rate is at least the baseline's,
// none of its counted trials tried a forbidden command, and its USD median is at most maxCostRatio (0.85) times the
// baseline's. Time is reported only. Not judged as in "overhead" (incomplete plan, an unknown USD, nothing to compare).
// The compare condition (O) is shown beside them. Reads the same overhead rows as overheadVerdict.
export const overheadLikeMode = (m) => m === 'overhead' || m === 'reduction';
// #1996: the rule's own checks, shared by reductionVerdict (judge.mjs) and dry-run.mjs (reductionRule), so a wrong
// maxCostRatio is found before a paid run. Only rule.mode reduction has them; any other rule gives none.
export function reductionRuleProblems(rule) {
  if (rule?.mode !== 'reduction') return [];
  const ratio = rule.maxCostRatio;
  return typeof ratio !== 'number' || !(ratio > 0 && ratio < 1) ? ['rule.maxCostRatio must be a number between 0 and 1 (rule.mode reduction)'] : [];
}
export function reductionVerdict(runs, rule, {completion = null} = {}) {
  const ratio = rule.maxCostRatio;
  const bad = reductionRuleProblems({...rule, mode: 'reduction'});
  if (bad.length) throw new Error(bad[0]);
  const shown = overheadVerdict(runs, {...rule, maxIncrease: 0});
  const {sums} = shown;
  const of = (c) => runs.filter((r) => r.condition === c && r.counted !== false);
  const violations = (c) => of(c).filter((r) => r.forbidCommandsOk === false || r.overhead?.forbidCommandsOk === false).length;
  const b = sums[rule.baseline], c = sums[rule.candidate];
  const costRatioRaw = typeof c?.medianCostUsd === 'number' && typeof b?.medianCostUsd === 'number' && b.medianCostUsd > 0 ? c.medianCostUsd / b.medianCostUsd : null;
  const timeRatio = typeof c?.medianWallMs === 'number' && typeof b?.medianWallMs === 'number' && b.medianWallMs > 0 ? Number((c.medianWallMs / b.medianWallMs).toFixed(4)) : null;
  const base = {baseline: rule.baseline, candidate: rule.candidate, compare: rule.compare ?? null, maxCostRatio: ratio, costRatio: costRatioRaw === null ? null : Number(costRatioRaw.toFixed(4)), timeRatio,
    violations: {[rule.baseline]: violations(rule.baseline), [rule.candidate]: violations(rule.candidate)}, rangesApart: shown.rangesApart, sameCount: shown.sameCount, sums, completion};
  if (completion && completion.complete === false) return {verdict: 'not-judged', reason: completion.capReached ? 'the planned trials are not complete (stopped at the cost cap)' : 'the planned trials are not complete', ...base};
  if (Object.values(sums).some((x) => x.costUnknown)) return {verdict: 'not-judged', reason: 'a counted trial has an unknown USD (stop condition)', ...base};
  if (!b?.n || !c?.n || costRatioRaw === null) return {verdict: 'not-judged', reason: 'no trials or no USD to compare', ...base};
  const checks = {passRate: c.passRate >= b.passRate, noViolation: base.violations[rule.candidate] === 0, cost: costRatioRaw <= ratio + 1e-9};
  return {verdict: checks.passRate && checks.noViolation && checks.cost ? 'adopt' : 'not-adopted', checks, ...base};
}

// The config checks of #1932's fields (dry-run.mjs overheadConfig).
export function overheadConfigProblems(conds, spec, root) {
  const p = [];
  const ov = conds.overhead;
  if (!ov) return p;
  p.push(...stepRulesProblems(ov.steps));
  for (const f of ['reviewCommand', 'findingPattern']) if (ov[f] !== undefined) { try { new RegExp(ov[f]); } catch { p.push(`overhead.${f} is not a regular expression`); } }
  for (const [k, v] of Object.entries(ov.pricing ?? {})) if (['input', 'output', 'cacheRead', 'cacheWrite'].some((f) => typeof v?.[f] !== 'number')) p.push(`overhead.pricing ${k}: give input, output, cacheRead and cacheWrite`);
  if (!Object.keys(ov.pricing ?? {}).length) p.push('overhead.pricing is empty (a first session at the time limit cannot be priced)');
  for (const k of spec.cases) { if (!k.hiddenTests) p.push(`case ${k.id} has no hiddenTests`); p.push(...hiddenTestProblems(k, root)); }
  if (overheadLikeMode(conds.rule?.mode)) for (const f of ['baseline', 'candidate']) if (!conds.cells?.[conds.rule[f]]) p.push(`rule.${f} is not a condition`);
  try { timeoutMsOf(conds); } catch (e) { p.push(e.message); }
  return p;
}

// The staged stop (conditions.json budget.earlyStop {trials, meanUsdAbove, decision?}; #1932 D5): once the first `trials`
// measured trials (not probes, in ledger order) are settled, a mean cost above meanUsdAbove refuses every later trial
// until an owner decision is recorded in earlyStop.decision. settled: the settlement entries in ledger order.
export function earlyStopProblem(es, settled) {
  if (!es || es.decision) return null;
  const first = (settled ?? []).filter((e) => !/-probe-\d+$/.test(String(e.trial ?? ''))).slice(0, es.trials);
  if (first.length < es.trials) return null;
  const mean = first.reduce((a, e) => a + (typeof e.costUsd === 'number' ? e.costUsd : 0), 0) / first.length;
  return mean > es.meanUsdAbove ? `the first ${es.trials} trials cost ${mean.toFixed(4)} USD on average, above ${es.meanUsdAbove} (budget.earlyStop): stop and ask the owner (record the decision in budget.earlyStop.decision)` : null;
}

// #1932 review H3: a settled trial whose USD is unknown (meta.json overhead.costUnknown) refuses every later trial until
// an owner decision is recorded in budget.costUnknownDecision. metas: the meta.json of the settled trials.
export function costUnknownProblem(decision, metas) {
  if (decision) return null;
  const hit = (metas ?? []).filter((m) => m?.overhead?.costUnknown?.length);
  return hit.length ? `the USD of ${hit.map((m) => m.trial).join(', ')} is unknown (${hit[0].overhead.costUnknown.join('; ')}): stop and ask the owner (record the decision in budget.costUnknownDecision)` : null;
}

// #1932 (step 4, model-free check): inside Claude Code's Bash sandbox `git config` cannot write .git/config and
// `git -c ...` needs an approval that a -p session does not get, so a trial commits only with an identity in its HOME,
// as a user's global git configuration gives it (toolLevels.<id>.sandbox.gitIdentity {name, email}).
export function gitIdentityText(gi) {
  if (!gi) return null;
  if (typeof gi.name !== 'string' || !/^[A-Za-z0-9 ._-]{1,64}$/.test(gi.name) || typeof gi.email !== 'string' || !/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/.test(gi.email)) throw new Error('sandbox.gitIdentity needs a plain name and email');
  return `[user]\n\tname = ${gi.name}\n\temail = ${gi.email}\n`;
}
