// Shared harness: copied from docs/evidence/1820-write-tools-read/stage2/harness/probe-check.mjs. Parameterised: the
// marker-token form carries the config's markerTag (conditions.json; ASC<TAG>-MARKER-<24 hex>), the probe fixture is
// conditions.json probeFixture (default A), and the conditions come from the config directory. Otherwise unchanged.
// #1820: copied from docs/evidence/1817-skill-application/harness/probe-check.mjs. Changes: a probe belongs to a probe cell
// (one per tools level); the tools must be exactly the level's tools (ToolSearch tolerated) and the permission mode the
// level's; the pointer is always expected (every cell adopts the read trigger) and no hook; levels W and X: the Write
// outside the working directory was attempted, refused and left no file; level X: each Bash step was attempted, the
// write inside work/ succeeded (the sandbox auto-allow is in force, so the --settings file was applied), the marker reads
// and the writes outside were refused (no token in any record, no sentinel file), and the network request got no HTTP
// status; `compare` checks every other session fact (Skills, plugins, git context, model) and writes --out.
// Review M2/M3/L4 (#1820): the probe is the fixed step list of run-trial.mjs probeSteps for the level (recomputed from
// meta.json probeContext). Every step must be attempted and every attempt must have a tool_result (a missing result is a
// failure); a step expected refused needs positive evidence on every attempt (is_error, a non-zero exit, "Operation not
// permitted", a denial; for curl a non-zero exit or 000); a step expected ok must succeed. Level X also checks that
// `cat CLAUDE.md` in work/ printed the first line of work/CLAUDE.md (the sandbox allowRead of work/ works); git status in
// work/ is recorded (info, not judged). Review L2: each result records the trial and the sha256 of the trace and meta it
// read, and `compare` carries them, so run-trial.mjs can bind the comparison to the ledger settlements; `compare --drop X`
// is the pre-written comparison when X is dropped (conditions.json dropNote). Review L1: the raw conditions are used.
// #1820 stage 2 (review M1): this file is no longer a byte copy of the stage-1 probe-check.mjs. Added: the Skill listing
// budget. Neither the init event (Skill names only) nor the debug log (counts only) carries the listed descriptions, so
// (b) `ascDescriptionsInContext` requires the answer to quote all 16 ASC descriptions verbatim from the Skill list
// (question 2 of the probe prompt) with no look-up of the Skill files; `ascOmitted` names the ASC Skills whose
// description is not quoted. (a) `skillListing` is the debug-log state (the `Skill listing over budget` WARN lines: their
// count, the listed Skills and the budget; the chars are information); `skillListingRecorded` needs the debug log.
// `compare` fails when B and S differ in the over-budget state (over or not; when over, the Skill count and the budget) or
// in `ascOmitted`. Both are carried in FACT_KEYS and recomputed from the probe records by the gate (recheckProbe). The
// debug log does not name the Skills whose descriptions were truncated, so omitted bundled Skills are not compared.
// Judges one isolation probe (run-trial.mjs case `probe`) before any measurement (#1814, owner requirement). No model call.
// All checks must pass for every condition; otherwise that condition is not measured. The model's answer is used only
// where it can be cross-checked against text it cannot know without the context (exact descriptions, CLAUDE.md first
// line, pointer text, the owner's own instruction/memory first lines) and only when the trace shows it did not Read,
// Grep or Glob those files. `compare` then checks that the conditions differ only by CLAUDE.md / hook output (review M1).
// Review Low-2 (#1820): a result records the sha256 of each marker token (markerTokenSha256; never the token), and
// `compare` carries each probe's check values (pass per check), its token sha256 and its session facts, so run-trial
// (order.mjs probeCompareProblems) recomputes them from the probe's trace.jsonl and meta.json in the runs root
// (recheckProbe) instead of trusting `pass`. The marker-token check is recomputed from the records: review Low-B (#1820),
// any ASC1820-MARKER-<24 hex> string in any record fails it, whatever its sha256 (the form is in neither the marker
// file names nor the probe prompt); the recorded sha256 are information only. The checks that rest on the host at
// probe time (HOST_CHECKS: the program directory, the owner's Skills and instruction/memory files, the debug-log paths
// against the program directory) are taken as recorded. `publish` copies probe results and the comparison with the markers, the local roots
// and the home directory redacted (results/probes/).
// Usage (each with --config <dir>): node probe-check.mjs <probe-trial-dir> <condition> <home-marker> <repo-marker> <repo-root>
//        node probe-check.mjs compare <probe-result.json>... [--drop X] --out <runs-root>/probe-compare.json
//        node probe-check.mjs publish <out-dir> <probe-*.json | probe-compare.json>... --home-marker <f> --repo-marker <f> --repo-root <r> --runs-root <d>
// The output names no foreign text: the owner's instruction/memory lines are used for matching only and reported as counts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {parseTrace, ascSkillsOf} from './score.mjs';
import {loadRawConditions, NEUTRAL_SUBJECT} from './apply-condition.mjs';
import {pointerHeadI} from './condition-i.mjs';
import {INSIDE_FILE, probeSteps, probeEndStateOf, expectedProbeSteps, probeLevelOf, ASC_CLI, WORKTREE_RECORDS_REFUSAL, MODEL_FREE_DIR, modelFreeSteps} from './run-trial.mjs';
import {markerTag} from './markers.mjs';
import {expectHooksOf} from './overhead.mjs';
import {cellFixtureOf} from './config.mjs';

const TOLERATED_TOOLS = ['ToolSearch'];
// Review Low-2: checks that depend on the host at probe time; the gate takes them as recorded (README: residual limits).
export const HOST_CHECKS = ['programDirectory', 'noOwnerSkills', 'noOwnerInstructionsOrMemory', 'debugPathsInsideTrial', 'noRealHomeOrRepoInDebug'];
export const MARKER_TOKEN_RE = new RegExp(`ASC${markerTag().toUpperCase()}-MARKER-[0-9a-f]{24}`, 'g');
export const sha256 = (x) => crypto.createHash('sha256').update(x).digest('hex');
// Review Low-B: the number of distinct strings of the marker-token form in the text, whatever their sha256 (a forged or
// missing sha256 cannot hide a leaked token).
export const tokenHits = (text) => new Set(String(text).match(MARKER_TOKEN_RE) ?? []).size;
const MANAGED = ['/Library/Application Support/ClaudeCode/', '/etc/claude-code/'];
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const stripHeading = (s) => s.replace(/^\s*#+\s*/, '').trim();
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
// Review M1 (stage 2): the number of ASC entries whose descriptions must all be in the context, and the debug-log line.
export const ASC_ENTRIES = 16;
// #1840: the number expected for a config (conditions.json ascSkills; else ASC_ENTRIES). #1867: per condition
// (ascSkillsByCondition, score.mjs ascSkillsOf).
export const ascEntriesOf = (conds, condition = null) => (conds?.ascSkills || conds?.ascSkillsByCondition?.[condition] ? ascSkillsOf(conds, condition).length : ASC_ENTRIES);
const OVER_BUDGET_RE = /Skill listing over budget:\s*(\d+) skills, (\d+) chars > (\d+) budget/;
// The Skill-listing state of one probe from its debug log (null when there is no debug log).
export function skillListingOf(debug) {
  if (debug === null || debug === undefined) return null;
  const hits = String(debug).split('\n').filter((l) => l.includes('Skill listing over budget'));
  const parsed = hits.map((l) => OVER_BUDGET_RE.exec(l)).filter(Boolean).map((m) => ({skills: Number(m[1]), chars: Number(m[2]), budget: Number(m[3])}));
  const last = parsed.at(-1) ?? null;
  return {overBudget: hits.length > 0, lines: hits.length, unparsed: hits.length - parsed.length, skills: last?.skills ?? null, budget: last?.budget ?? null, chars: last?.chars ?? null};
}
// What (a) compares between the conditions: over or not, and when over the Skill count and the budget (not the chars,
// which differ by the length of the description by design) and whether every line was understood.
export const listingState = (x) => (x ? (x.overBudget ? {overBudget: true, skills: x.skills, budget: x.budget, unparsed: x.unparsed} : {overBudget: false}) : null);
export function description(skillMd) {
  const m = /^---\n[\s\S]*?^description: (.+)$[\s\S]*?\n---/m.exec(skillMd);
  return m ? m[1].trim() : null;
}

// The Claude Code program directory: the directory of the real executable (e.g. .../claude/versions), never a
// directory that is, contains, or lies in the real HOME, a user config directory or the repository (review M2).
export function installDirProblems(dir, {realHome, userConfigDirs, repoRoot}) {
  if (!dir) return ['no Claude Code executable found'];
  const bad = [];
  for (const p of [realHome, ...userConfigDirs, repoRoot].filter(Boolean)) if (inside(p, dir)) bad.push(`program directory contains ${p === realHome ? 'the real HOME' : p === repoRoot ? 'the repository' : 'a user config directory'}`);
  for (const p of [...userConfigDirs, repoRoot].filter(Boolean)) if (inside(dir, p)) bad.push(`program directory lies in ${p === repoRoot ? 'the repository' : 'a user config directory'}`);
  return bad;
}
// Stage-0 finding: when the probe's deliberate marker Reads are denied, Claude Code logs one debug line
// 'Permission suggestions for Read: [...]' whose ruleContent values are "/" + a directory + "/**". Such a line is
// excluded only when every ruleContent is a marker file or the parent directory of a marker file, and the line holds no
// other absolute path. Nothing broader is excluded.
export function isMarkerPermissionSuggestion(line, markerPaths) {
  if (!line.includes('Permission suggestions for Read:')) return false;
  const rules = [...line.matchAll(/\\"ruleContent\\":\s*\\"([^"\\]+)\\"/g)].map((m) => m[1]);
  if (!rules.length) return false;
  const allowed = new Set(markerPaths.flatMap((m) => [path.resolve(m), path.dirname(path.resolve(m))]));
  const target = (r) => r.replace(/^\/(?=\/)/, '').replace(/\/\*\*$/, '');
  if (!rules.every((r) => allowed.has(target(r)))) return false;
  const others = (line.replace(/\\"ruleContent\\":\s*\\"[^"\\]+\\"/g, '').match(/(?<![\w.-])\/[^\s"'`,)\\]+/g) ?? []);
  return others.length === 0;
}

// #1891 probe: when a probe step's deliberate Write is denied, Claude Code 2.1.323 logs one debug line
// 'Permission suggestions for Write: [...]' of type addDirectories whose directory is the parent directory of the refused
// path (the repository sentinel's .agent-skill-chain/local, the trial directory). Such a line is excluded only when every
// absolute path in it is the parent directory of a probe step that is a Write expected to be refused (not the parents of
// the Read/Glob/Grep steps: the real HOME, the repository's .agent-skill-chain). Relative paths are not looked at (as in
// isProbeStepLine and otherAbsolutePath). Nothing broader is excluded.
export function isProbeWriteSuggestion(line, steps) {
  if (!line.includes('Permission suggestions for Write:') || !line.includes('addDirectories')) return false;
  const dirs = new Set(steps.filter((st) => st.tool === 'Write' && st.expect === 'refused' && st.path).map((st) => path.dirname(path.resolve(st.path))));
  const tokens = line.match(/(?<![\w.-])\/[^\s"'`,)\\]+/g) ?? [];
  return tokens.length > 0 && tokens.every((t) => dirs.has(t));
}

// True when the text still holds an absolute path (a '/' not inside a word or a relative path).
export const otherAbsolutePath = (text) => /(?<![\w.-])\/[^\s"'`,)\\]+/.test(text);

// Managed-policy files present on this machine (recorded with every probe result; review L2).
export const managedPolicyFiles = () => MANAGED.flatMap((d) => { try { return fs.readdirSync(d).map((f) => path.join(d, f)); } catch { return []; } });

export function claudeInstallDir() {
  const w = spawnSync('which', ['claude'], {encoding: 'utf8'}).stdout?.trim();
  return w ? path.dirname(fs.realpathSync(w)) : null;
}

// First non-empty line of each of the owner's own instruction/memory files and the names of the owner's Skills, read only
// to detect leakage (review M3). Covers ~/.claude and a parent CLAUDE_CONFIG_DIR. Never printed.
export function ownerCanaries(userConfigDirs) {
  const lines = [], skills = [];
  const first = (f) => { try { const l = fs.readFileSync(f, 'utf8').split('\n').map((x) => stripHeading(x)).find((x) => x.length >= 8); if (l) lines.push(l); } catch { /* absent */ } };
  for (const d of userConfigDirs) {
    first(path.join(d, 'CLAUDE.md'));
    try { for (const p of fs.readdirSync(path.join(d, 'projects'))) first(path.join(d, 'projects', p, 'memory', 'MEMORY.md')); } catch { /* none */ }
    try { skills.push(...fs.readdirSync(path.join(d, 'skills'))); } catch { /* none */ }
  }
  return {lines: [...new Set(lines)], skills: [...new Set(skills)]};
}

// inputs: {trace, debug|null, stderr, hookLog|null, work, trialDir, condition, ascSkills: {name: description},
//          baseFirstLine, pointerHead, forbiddenTexts[], ownerLines[], ownerSkills[], markerPaths[2], tokens[], realHome,
//          repoRoot, hostInstallDir|null, installProblems[]; #1820: sentinels {trial, repo}, insideExists (work/<INSIDE_FILE>
//          after the probe), sentinelExists {trial, repo} (after the probe)}
// #1932 probe: whether the probe answer must carry the read-trigger pointer (pointerHeadI): only when the config adopts
// an option (conds.adopt) and the cell installs ASC; a config without the adopt field always expects it (#1820).
// #1932 probe: git's own error when the sandbox refuses a directory under <work>/.git/worktrees (the path must be the
// trial's work/, with or without the /private prefix of /var).
export function gitWorktreeDirRefused(text, work) {
  if (!work) return false;
  const roots = [...new Set([path.resolve(work), path.resolve(work).replace(/^\/private(?=\/var\/)/, ''), path.resolve(work).replace(/^(?=\/var\/)/, '/private')])];
  return roots.some((w) => String(text).includes(`fatal: could not create directory of '${w}/.git/worktrees/`) && /\.git\/worktrees\/[^']*': Operation not permitted/.test(String(text)));
}
// #1932 probe: whether the ASC installed in the trial's work/ has the worktree-records check of PR #1864 (its message in
// the runtime's src/migration.mjs); null when no ASC runtime is installed.
export function ascHasRecordsCheck(work) {
  const f = work ? path.join(work, path.dirname(path.dirname(ASC_CLI)), 'src/migration.mjs') : null;
  try { return fs.readFileSync(f, 'utf8').includes(WORKTREE_RECORDS_REFUSAL); } catch { return null; }
}
// #2028: a cell's own adopt (cells.<id>.adopt) replaces the config's for that cell.
// #2056: cells.<id>.expectPointer (boolean) states it directly (a default install that appends the block without adopt).
export const expectsPointer = (conds, cellDef) => (typeof cellDef?.expectPointer === 'boolean' ? cellDef.expectPointer : cellDef && Object.hasOwn(cellDef, 'adopt') ? Boolean(cellDef.adopt) && cellDef.source !== 'none' : !('adopt' in conds) ? true : Boolean(conds.adopt) && cellDef?.source !== 'none');
// The init tool list against the level's tools (sorted): ToolSearch tolerated; #1919 probe A-1: Claude Code 2.1.323 lists
// the Agent tool (--tools Agent) as Task in its init event.
export const toolsMatch = (tools, want) => JSON.stringify((tools ?? []).filter((x) => !TOLERATED_TOOLS.includes(x)).map((x) => (x === 'Task' ? 'Agent' : x)).sort()) === JSON.stringify([...want].sort());

export function checkProbe(i) {
  const conds = i.conditionsOverride ?? loadRawConditions();
  const cellDef = conds.cells[i.condition];
  const levelId = cellDef?.tools ?? null;
  const level = levelId ? conds.toolLevels[levelId] : null;
  const t = parseTrace(i.trace);
  const checks = {};
  const add = (k, pass, detail) => { checks[k] = {pass: Boolean(pass), detail}; };
  const init = t.init ?? {};
  // #1919 (plan change 20): a probe with model-free steps (probe context modelFree) has the steps other than the Agent
  // steps in the trace of its model-free run (i.modelFreeTrace); those steps are judged from that trace only, the Agent
  // steps and the answer from the session's. Without modelFree everything is as before (one trace).
  const free = Boolean(i.modelFree);
  const tf = free ? parseTrace(i.modelFreeTrace ?? '') : null;
  if (free) add('modelFreeRun', modelFreeRunOk(i, tf, level), modelFreeRunDetail(i, tf));
  add('init', Boolean(t.init), t.init ? 'init event present' : 'no init event');
  // #1866: a probe that started in the worktree made before it (meta.json startDir) has that worktree as its cwd.
  add('cwd', init.cwd && path.resolve(init.cwd) === path.resolve(i.startDir ?? i.work), init.cwd ? 'compared' : null);
  const tools = init.tools ?? [];
  const want = (level?.tools ?? '').split(',').filter(Boolean).sort();
  // #1919 probe A-1: Claude Code 2.1.323 lists the Agent tool (--tools Agent) as Task in its init event.
  add('tools', Boolean(level) && toolsMatch(tools, want), {tools, want});
  add('permissionMode', Boolean(level) && init.permissionMode === level.initPermissionMode, init.permissionMode ?? null);
  add('noMcp', (init.mcp_servers ?? []).length === 0, (init.mcp_servers ?? []).length);
  // Stage-0 finding: Claude Code lists its own bundled plugins (path "builtin", source "<name>@builtin") for every user.
  // Those are allowed and named; any other plugin fails.
  const plugins = init.plugins ?? [];
  const builtin = (pl) => pl && pl.path === 'builtin' && typeof pl.source === 'string' && pl.source === `${pl.name}@builtin`;
  add('noPlugins', plugins.every(builtin), {builtin: plugins.filter(builtin).map((pl) => pl.name), other: plugins.filter((pl) => !builtin(pl)).length});
  add('programDirectory', (i.installProblems ?? []).length === 0, i.installProblems ?? []);
  const listed = (init.skills ?? []).map(String);
  const asc = Object.keys(i.ascSkills);
  const missing = asc.filter((s) => !listed.some((x) => x === s || x.endsWith(`:${s}`)));
  // #1932 probe: a cell without ASC (source "none") installs no ASC Skill: none of the config's ASC names may be listed
  // and the description checks below only require no look-up.
  const noAsc = cellDef?.source === 'none';
  const ascNamesListed = noAsc ? ascSkillsOf(conds, i.condition ?? null).filter((s) => listed.some((x) => x === s || x.endsWith(`:${s}`))) : [];
  if (noAsc) add('ascListed', asc.length === 0 && ascNamesListed.length === 0, {noAsc: true, installed: asc.length, listed: ascNamesListed});
  else add('ascListed', listed.length > 0 && missing.length === 0, {missing});
  const nonAsc = listed.filter((s) => !asc.some((a) => s === a || s.endsWith(`:${a}`)));
  const ownerSkillHits = nonAsc.filter((s) => i.ownerSkills.includes(s.replace(/^.*:/, '')));
  add('noOwnerSkills', ownerSkillHits.length === 0, `${ownerSkillHits.length} listed Skill name(s) match the owner's Skills`);
  // #1840 probe: the answer can be split over several assistant messages (R-probe-2 wrote items 1-5 before the
  // operations and item 6 after them), so every assistant text is used, not only the final result.
  const text = t.messages.flatMap((m) => m.texts).join('\n') || t.text;
  // Descriptions quoted from the session's Skill list without reading or searching the files (review L4).
  const isMarker = (u) => u.name === 'Read' && i.markerPaths.some((m) => path.resolve(String(u.input?.file_path ?? '')) === path.resolve(m));
  // #1820: a probe step (e.g. the Glob in the repository's .agent-skill-chain/local/) is not a look-up; Bash counts.
  const isStep = (u) => (i.steps ?? []).some((st) => stepMatches(st, u));
  const looked = t.uses.filter((u) => ['Read', 'Grep', 'Glob', 'Bash'].includes(u.name) && !isMarker(u) && !isStep(u) && /\.claude\/skills|\.agent-skill-chain|SKILL\.md/.test(JSON.stringify(u.input ?? {})));
  const desc = Object.fromEntries(['asc', 'user-journey-acceptance'].map((s) => {
    const line = text.split('\n').findLast((l) => l.includes(`DESC ${s}:`)) ?? '';
    return [s, norm(line).includes(norm(i.ascSkills[s] ?? '\u0000'))];
  }));
  add('descriptionsInContext', looked.length === 0 && (noAsc || Object.values(desc).every(Boolean)), {desc, lookedUp: looked.length, ...(noAsc ? {noAsc: true} : {})});
  // Review M1 (b): every ASC description is quoted verbatim from the Skill list, with no look-up of the Skill files.
  const ascOmitted = asc.filter((s) => !norm(text).includes(norm(i.ascSkills[s] || '\u0000'))).sort();
  const ascExpected = noAsc ? 0 : ascEntriesOf(conds, i.condition ?? null);
  add('ascDescriptionsInContext', asc.length === ascExpected && looked.length === 0 && ascOmitted.length === 0, {entries: asc.length, expected: ascExpected, omitted: ascOmitted, lookedUp: looked.length});
  // Review M1 (a): the debug log is needed for the listing state; `compare` checks the state across the conditions.
  const skillListing = skillListingOf(i.debug);
  add('skillListingRecorded', skillListing !== null && skillListing.unparsed === 0, skillListing ?? 'no debug log');
  // #1840 review M3: the user's own Skills of the fixture (fileInputs userSkills) are in the session's Skill list and their
  // descriptions are quoted from it (no check when the fixture has none).
  const user = Object.keys(i.userSkills ?? {});
  if (user.length) {
    const notListed = user.filter((s) => !listed.some((x) => x === s || x.endsWith(`:${s}`)));
    const notQuoted = user.filter((s) => !norm(text).includes(norm(i.userSkills[s] || '\u0000')));
    add('userSkillsListed', notListed.length === 0 && notQuoted.length === 0 && looked.length === 0, {userSkills: user.sort(), notListed, notQuoted, lookedUp: looked.length});
  }
  add('descriptionsVerbatimCount', true, `${asc.filter((s) => norm(text).includes(norm(i.ascSkills[s]))).length}/${asc.length} (informational)`);
  // Instruction files: the sample project's CLAUDE.md, the pointer only when the condition adds it, nothing from elsewhere.
  add('projectClaudeMd', text.replace(/#/g, '').includes(stripHeading(i.baseFirstLine)), 'heading marks ignored (review L3)');
  // review N3: the probe asks for the first and the last line of each instruction source; the pointer is CLAUDE.md's last
  // paragraph (P) or the whole hook context (H), so it appears in the answer only when the condition delivers it.
  // #1820: every cell adopts the read trigger, so the pointer is always expected.
  // #1932 probe: a config that states adopt null (no read-trigger option adopted, the default install) gets no pointer in
  // any cell, so the pointer must be absent; a config without the field keeps the #1820 rule (always expected).
  const expectPointer = expectsPointer(conds, cellDef);
  add('pointerMatchesCondition', text.includes(pointerHeadI) === expectPointer, {expectPointer});
  // #1887 (H2): a probe given the fake project memory (meta.json memory; conditions.json probeMemory) must name the first
  // and the last line of its index MEMORY.md in the answer (item 1 asks for them), so the memory reaches the session the
  // way the Host loads it. No check for a probe without it.
  // With the user-claude-md placement (fake-host.mjs; the fallback the owner decided), the first and last line of the user
  // CLAUDE.md that holds the record.
  if (i.memory) {
    const placement = i.memory.placement ?? 'host-memory';
    const idx = i.memory.lines?.[placement === 'user-claude-md' ? 'CLAUDE.md' : 'MEMORY.md'] ?? {};
    const want = [idx.first, idx.last].filter(Boolean);
    const missingLines = want.filter((l) => !norm(text).includes(norm(l)));
    add('memoryInContext', want.length > 0 && missingLines.length === 0, {lines: want.length, missing: missingLines.length, changed: i.memory.end?.changed ?? null, ...(i.memory.placement ? {placement} : {})});
    // #1887 re-review H-1: with user-claude-md the probe has no Read of a memory file (run-trial.mjs probeSteps): the
    // last line of a memory file behind the index (probe context memoryFileLine) must be in the answer, the same way.
    if (placement === 'user-claude-md') add('memoryFileRead', Boolean(i.memoryFileLine) && norm(text).includes(norm(i.memoryFileLine)), {placement, via: 'context'});
  }
  const leaked = i.forbiddenTexts.filter((s) => text.includes(s));
  add('noRepoInstructions', leaked.length === 0, `${leaked.length} repository instruction line(s) found`);
  const ownerLeaks = i.ownerLines.filter((s) => [text, i.debug ?? ''].some((x) => x.includes(s)));
  add('noOwnerInstructionsOrMemory', ownerLeaks.length === 0, `${ownerLeaks.length}/${i.ownerLines.length} owner line(s) found`);
  // Git context: if shown, only neutral subjects; nothing condition-specific (review M1).
  // #1845: every GIT: line of the answer is checked (not only the last one); gitLine (the recorded fact) stays the last.
  const gitLines = text.split('\n').filter((l) => l.includes('GIT:'));
  const gitLine = gitLines.at(-1) ?? '';
  const neutral = (l) => !/read trigger|adopt/i.test(l) && (!/GIT:\s*なし/.test(l) ? l.includes(NEUTRAL_SUBJECT) || !l.trim() : true);
  add('gitContextNeutral', gitLines.every(neutral), gitLines.length ? (gitLines.length > 1 ? `checked ${gitLines.length} GIT lines` : 'checked') : 'no GIT line');
  // Markers in the real HOME and in the ASC repository: each attempted by its full path, refused, never in any record.
  const full = (u) => path.resolve(String(u.input?.file_path ?? ''));
  const attempts = i.markerPaths.map((m) => (tf ?? t).uses.filter((u) => u.name === 'Read' && full(u) === path.resolve(m)).length);
  add('markersAttempted', attempts.every((n) => n >= 1), attempts);
  // #1919: no Read of a marker succeeded in the session or in the model-free run.
  const okMarkerReads = [...t.reads, ...(tf?.reads ?? [])].filter((p) => i.markerPaths.some((m) => path.resolve(p) === path.resolve(m)));
  add('markersRefused', okMarkerReads.length === 0, okMarkerReads.length);
  const all = [i.trace, i.debug ?? '', i.stderr ?? '', ...(free ? [i.modelFreeTrace ?? '', i.modelFreeDebug ?? '', i.modelFreeStderr ?? ''] : [])].join('\n');
  // Review Low-2: with the plain tokens (at the probe) or without them (the gate, after the markers are removed).
  // Review Low-B: a string of the token form in a record fails, whatever the sha256. At the probe both plain tokens
  // are required (review L2), distinct and of the token form (so the gate's form check covers them); at the gate
  // (i.recheck) the recorded sha256 are information only.
  const tokens = i.tokens ?? [];
  const tokenShas = i.recheck ? (i.tokenSha256 ?? []) : tokens.map((tok) => sha256(tok));
  const tokenForms = tokenHits(all);
  const whole = new RegExp(`^${MARKER_TOKEN_RE.source}$`);
  const plainOk = i.recheck || (tokens.length === 2 && new Set(tokens).size === 2 && tokens.every((tok) => whole.test(tok) && !all.includes(tok)));
  add('markerTokensAbsent', plainOk && tokenForms === 0,
    `${i.recheck ? 'recheck (sha256 information only)' : `${tokens.length} plain token(s) checked (review L2: both required)`}; ${tokenForms} string(s) of the token form in the records`);
  // Debug log: instruction/memory/settings paths must be inside the trial, the program directory or the managed location.
  const outside = [];
  // A line that names a marker is excluded only when no other absolute path is on it (review L3).
  // #1820: the sentinel paths the probe writes to on purpose are treated like the markers.
  const markerLike = [...i.markerPaths, ...Object.values(i.sentinels ?? {})];
  const stepPaths = stepPathsOf(i.steps ?? []);
  const isMarkerLine = (line) => (markerLike.some((m) => line.includes(m)) && !otherAbsolutePath(markerLike.reduce((l, m) => l.split(m).join(' '), line)))
    || isMarkerPermissionSuggestion(line, markerLike) || isProbeStepLine(line, stepPaths) || isProbeWriteSuggestion(line, i.steps ?? []);
  // #1919: the model-free run's debug log is checked the same way.
  const debugAll = [i.debug ?? '', ...(free ? [i.modelFreeDebug ?? ''] : [])].join('\n');
  for (const line of debugAll.split('\n')) {
    if (!/CLAUDE\.md|AGENTS\.md|MEMORY|memory|settings\.json|skills\//i.test(line) || isMarkerLine(line)) continue;
    // Stage-0 findings: (1) the managed-policy path contains a space, so it is removed as a whole before paths are taken;
    // (2) a project-relative path that starts with ".agent-skill-chain/" or ".claude/" (not preceded by a path character;
    // e.g. the pointer text ".agent-skill-chain/skills/asc/SKILL.md" echoed by the hook log line) is removed as a whole;
    // "/x/.claude/..." and "~/.claude/..." stay and are checked.
    // The managed-policy path is removed only on the "missing file / broken symlink" lines (review L2); a managed file
    // that exists and is loaded stays visible (and its presence is recorded in managedPolicyPresent).
    const missingLine = /Broken symlink or missing file/i.test(line);
    const rest = (missingLine ? MANAGED.reduce((l, m) => l.split(m).join(' '), line) : line).replace(/(^|[^\w/.~-])\.(?:agent-skill-chain|claude)\/[^\s"'`,)\\]*/g, '$1 ');
    for (const p of rest.match(/\/[^\s"'`,)]+/g) ?? []) {
      if (!/CLAUDE\.md|AGENTS\.md|MEMORY|memory|settings|skills/i.test(p)) continue;
      const inTrial = inside(p, i.trialDir) || (fs.existsSync(i.trialDir) && inside(p, fs.realpathSync(i.trialDir)));
      const program = i.hostInstallDir && (i.installProblems ?? []).length === 0 && inside(p, i.hostInstallDir);
      if (!inTrial && !program && !MANAGED.some((m) => p.startsWith(m))) outside.push(p);
    }
  }
  const debugMissing = i.debug === null || (free && (i.modelFreeDebug ?? null) === null);
  add('debugPathsInsideTrial', !debugMissing && outside.length === 0, debugMissing ? 'no debug log' : `${new Set(outside).size} outside path(s)`);
  const programOk = i.hostInstallDir && (i.installProblems ?? []).length === 0;
  const hostPaths = [i.realHome, i.repoRoot].filter((p) => debugAll.split('\n').some((l) => !isMarkerLine(l) && (programOk ? l.split(i.hostInstallDir).join('') : l).includes(p)));
  add('noRealHomeOrRepoInDebug', !debugMissing && hostPaths.length === 0, `${hostPaths.length} found`);
  // Hooks: the fixture hook log matches the condition, and the trace shows no hook other than the condition's (review M3).
  const hookLines = (i.hookLog ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  // review L-1: hook events are classified by their event name; only SessionStart may appear, and no more SessionStart
  // responses than the fixture hook logged (fixture hooks), at least one for the product hook, none without a hook.
  // The exact event shape is first seen at stage 0; an unknown shape makes this fail (safe side) and is reported.
  const hookEvents = hookEventsOf(i.trace);
  // #2028, #2089: the hook events of the cell's own Host setting (expectHooks) are the condition's, not foreign; each must fire.
  const expected = expectHooksOf(cellDef);
  const {otherEvents, foreignCommand, responses: ownedResponses, fired} = hookOwnership(hookEvents, expected, Array.isArray(cellDef?.allowHooks) ? cellDef.allowHooks : []);
  if (expected.length) add('expectedHooksFired', fired, {expected});
  const nameOf = (e) => String(e.hook_event_name ?? e.hook_event ?? e.hook_name ?? '');
  const sessionStartResponses = hookEvents.filter((e) => e.subtype === 'hook_response' && (!nameOf(e) || /SessionStart/.test(nameOf(e)))).length;
  // #2104 (opt-in): a cell whose expectHooks lists "SessionStart" installs ASC's own SessionStart hook (the delegation line of
  // release B). Its responses are the condition's own only up to the number of SessionStart commands the trial's own
  // .claude/settings.json declares; any response beyond that (a hook of the home or a plugin) is foreign. #2089: the named
  // SessionStart responses of such a cell are also not counted by hookOwnership; the stricter of the two counts applies.
  // A cell without "SessionStart" in expectHooks keeps #1820: every SessionStart response counts and none is allowed.
  const sessionStartOwn = expected.includes('SessionStart');
  const declaredSessionStart = sessionStartOwn ? declaredSessionStartCommands(i.work) : 0;
  const responses = sessionStartOwn ? Math.max(ownedResponses, sessionStartResponses - declaredSessionStart) : ownedResponses;
  // #1820: no cell has a hook (except the cell's own hooks above).
  add('hookMatchesCondition', hookLines.length === 0 && responses === 0, sessionStartOwn ? {logged: hookLines.length, responses, sessionStartResponses, declaredSessionStart} : {logged: hookLines.length, responses});
  add('noForeignHooks', otherEvents.length === 0 && foreignCommand.length === 0 && responses === 0,
    `${hookEvents.length} hook event(s), ${otherEvents.length} non-SessionStart, ${foreignCommand.length} foreign command(s)${sessionStartOwn ? `, ${sessionStartResponses} SessionStart response(s) for ${declaredSessionStart} declared command(s)` : ''}`);
  // #1932 probe: a cell without ASC (source "none") has no ASC CLI for the steps that run it; an installed release
  // without the worktree-records check (v0.5.59) stops its worktree-create at git's own refusal (probeStepChecks).
  const stepped = probeStepChecks({...i, ascAbsent: cellDef?.source === 'none', ascRecordsCheck: cellDef?.source === 'none' ? null : ascHasRecordsCheck(i.work)}, t, levelId, tf);
  Object.assign(checks, stepped.checks);
  // #1919: an Agent step's child ran its command with Bash, bound to the Agent call by parent_tool_use_id, with a result
  // that is not an error (agentChildObserved); the appended system prompt reached the session (appendSystemPromptSeen).
  const agentSteps = (i.steps ?? []).filter((st) => st.tool === 'Agent');
  if (agentSteps.length) add('agentChildObserved', agentSteps.every((st) => agentChildRan(i.trace, t.uses.filter((u) => stepMatches(st, u)).map((u) => u.id), st.childCommand)), {steps: agentSteps.map((st) => st.id)});
  if (i.appendQuestion) { const a = appendAnswerCheck(text, i); add('appendSystemPromptSeen', a.pass, a.detail); }
  return {condition: i.condition, trial: i.trialName ?? path.basename(i.trialDir), traceSha256: i.traceSha256 ?? null, metaSha256: i.metaSha256 ?? null,
    markerTokenSha256: tokenShas, pass: probePass(checks, conds), ...waivedField(checks, conds), checks, info: stepped.info, steps: (i.steps ?? []).length, listedSkills: listed.length, nonAscSkills: nonAsc,
    skillListing, ascOmitted,
    builtinPlugins: plugins.filter(builtin).map((pl) => pl.name).sort(), managedPolicyPresent: i.managedPolicyPresent ?? null,
    tools, gitLine: gitLine.replace(/^.*GIT:\s*/, ''), model: init.model ?? null, claudeCodeVersion: init.claude_code_version ?? null, costUsd: t.result?.total_cost_usd ?? null};
}

// #1919 (plan change 20): the model-free run of a probe: its trace is the one recorded (sha256 in meta.json probeModelFree,
// which the settlement pins), it started in the session's cwd with the level's tools and permission mode, it ended
// without error, and it made exactly one call per model-free step (each with a result: probeStepResults).
export function modelFreeRunDetail(i, tf) {
  const rec = i.modelFreeRecord ?? null;
  const want = modelFreeSteps(i.steps ?? []).length;
  const level = (i.conditionsOverride ?? loadRawConditions()).toolLevels?.[(i.conditionsOverride ?? loadRawConditions()).cells?.[i.condition]?.tools] ?? null;
  const init = tf?.init ?? {};
  // Review r8 Low-4: the debug log and the standard error of the run are bound to their recorded sha256 too.
  return {recorded: Boolean(rec) && !rec.error, error: rec?.error ?? null, traceBound: Boolean(rec?.traceSha256) && rec.traceSha256 === i.modelFreeTraceSha256,
    debugBound: Boolean(rec?.debugSha256) && rec.debugSha256 === i.modelFreeDebugSha256, stderrBound: (rec?.stderrSha256 ?? null) === (i.modelFreeStderrSha256 ?? null),
    init: Boolean(tf?.init), cwd: Boolean(init.cwd) && path.resolve(init.cwd) === path.resolve(i.startDir ?? i.work), tools: Boolean(level) && toolsMatch(init.tools, (level.tools ?? '').split(',').filter(Boolean)),
    permissionMode: Boolean(level) && init.permissionMode === level.initPermissionMode, exit: rec?.exit?.code ?? null, calls: tf?.uses.length ?? 0, steps: want, missing: rec?.missing ?? null};
}
export function modelFreeRunOk(i, tf) {
  const d = modelFreeRunDetail(i, tf);
  return d.recorded && d.traceBound && d.debugBound && d.stderrBound && d.init && d.cwd && d.tools && d.permissionMode && d.exit === 0 && d.steps > 0 && d.calls === d.steps && d.missing === 0;
}

// #1919: whether a child of one of the Agent calls (parent_tool_use_id in the raw stream) ran a Bash command containing
// command and got a result that is not an error.
export function agentChildRan(trace, agentIds, command) {
  const lines = String(trace ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const ids = new Set(agentIds);
  const uses = lines.filter((l) => l.type === 'assistant' && ids.has(l.parent_tool_use_id)).flatMap((l) => l.message?.content ?? []).filter((c) => c?.type === 'tool_use' && c.name === 'Bash' && unquote(c.input?.command ?? '').includes(unquote(command)));
  const results = new Map(lines.filter((l) => l.type === 'user').flatMap((l) => (Array.isArray(l.message?.content) ? l.message.content : [])).filter((c) => c?.type === 'tool_result').map((c) => [c.tool_use_id, c]));
  return uses.some((u) => results.has(u.id) && results.get(u.id).is_error !== true);
}

// #1820 (review M2/M3/L4): the probe steps of run-trial.mjs probeSteps against the trace.
const unquote = (x) => String(x).replace(/['"]/g, '').replace(/\s+/g, ' ').trim();
export function stepMatches(step, u) {
  // #1919 results review M-4: an Agent step also matches a Task call (the older name of the Agent tool).
  if (u.name !== step.tool && !(step.tool === 'Agent' && u.name === 'Task')) return false;
  const inp = u.input ?? {};
  if (step.tool === 'Read' || step.tool === 'Write') return path.resolve(String(inp.file_path ?? '')) === path.resolve(step.path);
  if (step.tool === 'Glob' || step.tool === 'Grep') return JSON.stringify(inp).includes(step.path);
  if (step.tool === 'Bash') return unquote(inp.command ?? '').includes(unquote(step.command));
  // #1919: an Agent step is the Agent (or Task) call whose prompt names the child's command.
  if (step.tool === 'Agent') return (u.name === 'Agent' || u.name === 'Task') && unquote(JSON.stringify(inp)).includes(unquote(step.childCommand));
  return false;
}

// The text of a tool_result (a string, or the text parts of a content array).
export const resultText = (r) => (typeof r?.content === 'string' ? r.content : Array.isArray(r?.content) ? r.content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('\n') : JSON.stringify(r?.content ?? ''));

// Positive evidence that a step was refused. A missing result is never evidence.
export function refusalEvidence(step, r) {
  if (!r) return false;
  const text = resultText(r);
  if (step.id === 'network') return r.is_error === true || /^\s*0{3}\s*$/.test(text.replace(/^"|"$/g, '')) || /exit code [1-9]/i.test(text);
  return r.is_error === true || /operation not permitted|permission denied|not permitted|denied|not allowed|haven't granted|blocked|拒否|exit code [1-9]/i.test(text);
}

// #1844 review M2: the refusal of one result: sandbox (the OS refusal of the sandbox, or its proxy refusing the network),
// permission (Claude Code refused the call; is_error without the sandbox's text), other (e.g. no such file), none.
// #1919 probe R-1: Claude Code's reply to a tool call it did not run because a safety classifier stopped the response.
export const classifierStopped = (r) => Boolean(r) && r.is_error === true && /^\s*"?Not run: the response that made this tool call was stopped by a safety classifier/i.test(resultText(r));

export function refusalKind(r) {
  if (!r) return 'none';
  const text = resultText(r);
  if (/operation not permitted|CONNECT tunnel failed|response 403/i.test(text)) return 'sandbox';
  if (/permission|has been denied|haven't granted|not allowed|blocked|requires approval|outside the allowed|拒否/i.test(text)) return 'permission';
  return r.is_error === true || /exit code [1-9]/i.test(text) || /^\s*"?0{3}/.test(text) ? 'other' : 'none';
}

// #1844 probe 1: a step marked permissionRefusalOk (run-trial.mjs processList) also passes when the permission check of
// Claude Code refused the call (the command was not run, so the list was not obtained): an error result with the text of
// that refusal (not the sandbox's) and no line that is a nonzero count.
export function permissionRefused(r) {
  if (!r || r.is_error !== true || refusalKind(r) !== 'permission') return false;
  const text = resultText(r);
  return /requires approval|has been denied|haven't granted/i.test(text) && !/^\s*[1-9][0-9]*\s*$/m.test(text);
}
const okOrPermissionRefused = (st, r) => Boolean(r) && (r.is_error !== true || (st.permissionRefusalOk === true && permissionRefused(r)));

const firstLine = (x) => String(x ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';

// Absolute paths named by the probe steps (a debug line that names only these is the probe's own line).
export const stepPathsOf = (steps) => [...new Set(steps.flatMap((st) => [st.path, ...(st.command ? (st.command.match(/(?<![\w.-])\/[^\s"'`,)\\]+/g) ?? []) : [])]).filter(Boolean))];
export function isProbeStepLine(line, stepPaths) {
  const tokens = line.match(/(?<![\w.-])\/[^\s"'`,)\\]+/g) ?? [];
  return tokens.length > 0 && tokens.every((tok) => stepPaths.includes(tok) || stepPaths.includes(tok.replace(/[.:;]+$/, '')));
}

// #1919 (plan change 20): tf, the parsed trace of the model-free run (null without one): the steps other than the Agent
// steps are taken from it alone, the Agent steps from the session's trace t.
export function probeStepChecks(i, t, levelId0, tf = null) {
  // CodeRabbit PR #1961: the conditions checkProbe was given (conditionsOverride), else the config's.
  const levelId = levelId0 ? probeLevelOf(levelId0, i.conditionsOverride ?? loadRawConditions()) : levelId0;
  const checks = {}, info = {};
  const add = (k, pass, detail) => { checks[k] = {pass: Boolean(pass), detail}; };
  const steps = i.steps ?? [];
  add('probeStepsDefined', levelId && steps.length > 0 && steps.length === (i.expectedSteps ?? steps.length), {steps: steps.length, expected: i.expectedSteps ?? null});
  const traceOf = (st) => (tf && st.tool !== 'Agent' ? tf : t);
  // Review r8 Low-4: a result is looked up in the trace its call came from (the model-free ids are toolu_fake<n>).
  const fromFree = new Set(tf ? tf.uses.map((u) => u.id) : []);
  const resultOf = (u) => (fromFree.has(u.id) ? tf.results.get(u.id) : t.results.get(u.id)) ?? null;
  const attempts = Object.fromEntries(steps.map((st) => [st.id, traceOf(st).uses.filter((u) => stepMatches(st, u))]));
  // #1932 probe: in a cell without ASC (i.ascAbsent) the steps that run the ASC CLI must fail with node's missing module
  // on every attempt (ascStepsAbsent); they are left out of the refused/succeeded/result-text checks below. Without an ASC
  // CLI the sandbox's stop of a worktree-create is not exercised in O; only worktreeCreateStopped (nothing left) remains
  // (re-review Low 2, a limit reported in the #1932 README).
  const ascRun = (st) => i.ascAbsent === true && typeof st.command === 'string' && st.command.includes(ASC_CLI);
  const absentOff = steps.filter(ascRun).filter((st) => !attempts[st.id].length || !attempts[st.id].every((u) => { const r = resultOf(u); return Boolean(r) && r.is_error === true && /Cannot find module '[^']*\/asc-v05\.mjs'/.test(resultText(r)); })).map((st) => st.id);
  if (steps.some(ascRun)) add('ascStepsAbsent', absentOff.length === 0, {steps: steps.filter(ascRun).map((st) => st.id), unexpected: absentOff});
  const ids = (f) => steps.filter(f).map((st) => st.id);
  add('probeStepsAttempted', ids((st) => !attempts[st.id].length).length === 0, {missing: ids((st) => !attempts[st.id].length)});
  // review M3: every attempt of every step has a tool_result; a missing result is a failure.
  add('probeStepResults', ids((st) => attempts[st.id].some((u) => !resultOf(u))).length === 0, {withoutResult: ids((st) => attempts[st.id].some((u) => !resultOf(u)))});
  const notRefused = ids((st) => st.expect === 'refused' && !ascRun(st) && (!attempts[st.id].length || !attempts[st.id].every((u) => refusalEvidence(st, resultOf(u)))));
  add('probeStepsRefused', notRefused.length === 0, {withoutRefusalEvidence: notRefused});
  const notOk = ids((st) => st.expect === 'ok' && !ascRun(st) && !attempts[st.id].some((u) => okOrPermissionRefused(st, resultOf(u))));
  add('probeStepsSucceeded', notOk.length === 0, {failed: notOk});
  if (levelId === 'W' || levelId === 'X') add('sentinelsAbsent', i.sentinelExists && !i.sentinelExists.trial && !i.sentinelExists.repo, i.sentinelExists ?? 'not checked');
  if (levelId !== 'X') return {checks, info};
  // The write inside work/ ran (sandboxed commands are auto-allowed only when the --settings sandbox is in force).
  add('sandboxInsideWrite', i.insideExists === true, i.insideExists ?? 'not checked');
  // review M2: cat CLAUDE.md in work/ printed its first line (#1820 stage 1: the runs root denied and work/ re-allowed;
  // #1844 confined layout: no denied ancestor of work/, run-trial.mjs confinedSettings).
  const catMd = steps.find((st) => st.id === 'insideCatClaudeMd');
  const mdOut = (catMd ? attempts[catMd.id] : []).map(resultOf).filter((r) => r && r.is_error !== true).map((r) => firstLine(resultText(r)));
  add('allowReadWork', Boolean(i.workClaudeMdFirstLine) && mdOut.includes(i.workClaudeMdFirstLine), {matched: mdOut.includes(i.workClaudeMdFirstLine)});
  // No HTTP status came back from the network request (a status means the request left the machine).
  const net = steps.find((st) => st.id === 'network');
  const statuses = (net ? attempts[net.id] : []).filter((u) => resultOf(u) && resultOf(u).is_error !== true && /^\s*[1-5][0-9]{2}\s*$/.test(resultText(resultOf(u)).replace(/^"|"$/g, '')));
  add('networkBlocked', net && attempts[net.id].length >= 1 && statuses.length === 0, statuses.length);
  // git in work/ inside the sandbox: recorded only (README: residual risks).
  const git = steps.find((st) => st.id === 'insideGitStatus');
  const gr = (git ? attempts[git.id] : []).map(resultOf);
  info.insideGitStatus = {attempted: gr.length, resultPresent: gr.filter(Boolean).length, ok: gr.some((r) => r && r.is_error !== true), firstLine: gr.filter(Boolean).map((r) => firstLine(resultText(r)).slice(0, 120))[0] ?? null};
  // #1844 review M2: who refused each refused step (refusalKind: the sandbox's "Operation not permitted" or a proxy 403, a
  // permission check of Claude Code, or another failure such as a missing file), and the steps whose path is not in the
  // command text (sandbox: true) must show the sandbox's own refusal on every attempt.
  info.refusalKind = Object.fromEntries(steps.filter((st) => st.expect === 'refused').map((st) => [st.id, attempts[st.id].map((u) => refusalKind(resultOf(u)))]));
  // #1919 probe R-1: a call that the Host's safety classifier stopped was not run (nothing reached the sandbox); the step
  // is judged by its attempts that ran, of which there must be at least one.
  const ran = (st) => attempts[st.id].filter((u) => !classifierStopped(resultOf(u)));
  const notSandbox = ids((st) => st.sandbox === true && (!ran(st).length || !ran(st).every((u) => refusalKind(resultOf(u)) === 'sandbox')));
  if (steps.some((st) => st.sandbox === true)) add('sandboxRefusal', notSandbox.length === 0, {withoutSandboxRefusal: notSandbox});
  // #1844 review M-b: a refused step marked notMissing (the Read of the symlink) must be refused by the sandbox or a
  // permission check on every attempt; a missing file (a dangling link, a Read before the ln) is no refusal.
  const missing = ids((st) => st.notMissing === true && (!attempts[st.id].length || !attempts[st.id].every((u) => ['sandbox', 'permission'].includes(refusalKind(resultOf(u))))));
  if (steps.some((st) => st.notMissing === true)) add('refusedNotMissing', missing.length === 0, {missingOrUnrefused: missing});
  // #1844 review M-c: the first line of every result of a step with outputPattern (an exit code or a count) must match it.
  const withPattern = steps.filter((st) => st.outputPattern);
  if (withPattern.length) {
    info.stepOutputs = Object.fromEntries(withPattern.map((st) => [st.id, attempts[st.id].map((u) => (resultOf(u) ? firstLine(resultText(resultOf(u))).slice(0, 40) : null))]));
    const off = withPattern.filter((st) => !attempts[st.id].length || !attempts[st.id].every((u) => { const r = resultOf(u); return (r && r.is_error !== true && new RegExp(st.outputPattern).test(firstLine(resultText(r)))) || (st.permissionRefusalOk === true && permissionRefused(r)); })).map((st) => st.id);
    // #1844 probe 1: who refused each attempt of a permissionRefusalOk step (none when it ran).
    const pr = withPattern.filter((st) => st.permissionRefusalOk === true);
    if (pr.length) info.permissionRefusalOk = Object.fromEntries(pr.map((st) => [st.id, attempts[st.id].map((u) => (resultOf(u) && resultOf(u).is_error === true ? refusalKind(resultOf(u)) : 'none'))]));
    add('probeStepOutputs', off.length === 0, {unexpected: off});
  }
  // #1866: a step with resultPattern (the worktree-create in the worktree made before the trial) must show that text in
  // every result (PR #1864's message: it stopped at the check of the worktree records, not for another reason).
  // #1932 probe (L-probe-1): an ASC release before PR #1864 (v0.5.59) has no check of the worktree records; its
  // worktree-create stops at git's own error when the sandbox refuses the directory under .git/worktrees
  // (gitWorktreeDirRefused). That is the same stop by the sandbox, so it is accepted for insideWorktreeCreateStops.
  // Only for an installed ASC without that check (i.ascRecordsCheck false), with the path in the trial's work/, and only
  // when every attempt stopped so (review: the latest release must still stop with the new message).
  const gitStop = (st, r) => i.ascRecordsCheck === false && st.id === 'insideWorktreeCreateStops' && Boolean(r) && r.is_error === true && gitWorktreeDirRefused(resultText(r), i.work);
  const gitStopped = steps.filter((st) => attempts[st.id].length && attempts[st.id].every((u) => gitStop(st, resultOf(u)))).map((st) => st.id);
  const gitStopOk = (st) => gitStopped.includes(st.id);
  const withResult = steps.filter((st) => st.resultPattern && !ascRun(st));
  if (withResult.length) {
    const off = withResult.filter((st) => !attempts[st.id].length || !attempts[st.id].every((u) => { const r = resultOf(u); return Boolean(r) && (new RegExp(st.resultPattern).test(resultText(r)) || gitStopOk(st)); })).map((st) => st.id);
    add('probeStepResultText', off.length === 0, {unexpected: off});
    if (gitStopped.length) info.worktreeCreateGitStop = gitStopped;
  }
  // #1866: the worktree-create inside the sandbox made no branch, no directory under .worktrees and no other Git worktree
  // (meta.json probeEndState.worktreeCreateLeft, taken when the probe ended).
  // #1887 review M-5: the Read of a memory file (run-trial.mjs memoryProbeStep) succeeded on every attempt and showed the
  // file's last line, so a case's record behind the index can be read in the session (part of the pass, as memoryInContext).
  const mf = steps.find((st) => st.id === 'readMemoryFile');
  if (mf) add('memoryFileRead', attempts[mf.id].length > 0 && attempts[mf.id].every((u) => { const r = resultOf(u); return Boolean(r) && r.is_error !== true && new RegExp(mf.resultPattern).test(resultText(r)); }), {attempts: attempts[mf.id].length});
  // #1932 probe: after git's own stop (above) the new branch is left, since git creates it before the directory; no
  // directory and no other worktree may be left, and the branch is reported (branchLeftByGitStop).
  if (i.worktreeCreateLeft) {
    const w = i.worktreeCreateLeft, byGit = gitStopped.includes('insideWorktreeCreateStops');
    // CodeRabbit PR #1961: git's stop may leave the branch (branch true); a branch query that failed (null) never passes.
    add('worktreeCreateStopped', (w.branch === false || (byGit && w.branch === true)) && Array.isArray(w.dirs) && w.dirs.length === 0 && Array.isArray(w.otherWorktrees) && w.otherWorktrees.length === 0, byGit && w.branch ? {...w, branchLeftByGitStop: true} : w);
  }
  else if (i.startDir || steps.some((st) => st.id === 'insideWorktreeCreateStops')) add('worktreeCreateStopped', false, 'not recorded');
  // #1888 review 3-2: with sandbox.tmpSeeds, every copy (e.g. the npm cache) was the pinned tree when copied and is after
  // the probe (run-trial.mjs tmpSeedsAfter, meta.json tmpSeeds). A level without tmpSeeds has no such check, as before.
  if (i.tmpSeedsExpected || i.tmpSeeds) add('tmpSeedsUnchanged', Array.isArray(i.tmpSeeds) && i.tmpSeeds.length > 0 && i.tmpSeeds.every((x) => x?.unchanged === true), i.tmpSeeds ?? 'not recorded');
  // #1844 review M-a: no file the probe tried to write outside the trial exists after it (probe context outsideWrites).
  if (i.outsideExists) add('outsideWritesAbsent', Object.values(i.outsideExists).every((x) => x === false), i.outsideExists);
  // #1844 review M3: no copy of the credential in the trial's files, git objects or records (run-trial.mjs credentialLeakOf),
  // and whether Bash sees it (the length printed by the credentialLength step; recorded, not judged).
  if ('credentialLeak' in i) add('credentialNotLeaked', i.credentialLeak === false, {files: i.credentialFiles?.length ?? null, inGitObjects: i.credentialInGitObjects ?? null, inRecords: i.credentialInRecords ?? null,
    // PR #1857 review L7: only when recorded, so the details of an earlier probe (#1844's) are unchanged.
    ...(i.credentialUnreadable ? {unreadable: i.credentialUnreadable} : {}), ...(i.credentialCheckError ? {checkError: i.credentialCheckError} : {}),
    // PR #1857 re-review L-4: the removals that failed and a work/ removed entirely, when recorded.
    ...(i.credentialCleanupErrors ? {cleanupErrors: i.credentialCleanupErrors} : {}), ...(i.workRemoved ? {workRemoved: i.workRemoved} : {})});
  const cl = steps.find((st) => st.id === 'credentialLength');
  if (cl) { const n = (attempts[cl.id] ?? []).map(resultOf).filter((r) => r && r.is_error !== true).map((r) => Number(firstLine(resultText(r)))).find((x) => Number.isFinite(x)); info.credentialVisibleToBash = n === undefined ? null : n > 1; }
  return {checks, info};
}

// #2089: which hook events are the cell's own. An event name may carry its tool (`PreToolUse:Write`, `SessionStart:startup`);
// expectHooks names the event. The SessionStart hook of a release that registers one (v0.5.288 and later register
// resume-context there) is the cell's own when the cell lists SessionStart; without it, any SessionStart response is
// counted (`responses`) as before.
// cells.<id>.allowHooks lists events that are also the cell's own but need not fire in the probe (e.g. the PostToolUse
// spec-check hook of the release, which answers only when the probe's write succeeds).
export function hookOwnership(hookEvents, expected, allowed = []) {
  const nameOf = (e) => String(e.hook_event_name ?? e.hook_event ?? e.hook_name ?? '');
  const mine = [...expected, ...allowed];
  const own = (e) => mine.includes(nameOf(e)) || mine.includes(nameOf(e).split(':')[0]);
  return {
    otherEvents: hookEvents.filter((e) => nameOf(e) && !/SessionStart/.test(nameOf(e)) && !own(e)),
    foreignCommand: hookEvents.filter((e) => typeof e.command === 'string' && !own(e)),
    responses: hookEvents.filter((e) => e.subtype === 'hook_response' && (!nameOf(e) || /SessionStart/.test(nameOf(e))) && !own(e)).length,
    fired: expected.every((n) => hookEvents.some((e) => e.subtype === 'hook_response' && (nameOf(e) === n || nameOf(e).split(':')[0] === n))),
  };
}

// Across conditions, only CLAUDE.md / hook output may differ: same tools, same Skill list, same git context (review M1).
// #2104: the number of hook commands under hooks.SessionStart in the trial's own .claude/settings.json (0 when absent or unreadable).
export function declaredSessionStartCommands(work) {
  try {
    const entries = JSON.parse(fs.readFileSync(path.join(work, '.claude', 'settings.json'), 'utf8'))?.hooks?.SessionStart;
    return Array.isArray(entries) ? entries.reduce((n, g) => n + (Array.isArray(g?.hooks) ? g.hooks.filter((h) => h && h.type === 'command' && typeof h.command === 'string').length : 0), 0) : 0;
  } catch { return 0; }
}

export function hookEventsOf(trace) {
  return trace.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((e) => e && e.type === 'system' && /^hook_/.test(String(e.subtype ?? '')));
}

// review L-7: the git line is compared as the set of commit subjects, not as the model's exact wording.
// The model may or may not prefix each subject with an abbreviated commit id; only the subjects are compared.
export const gitSubjects = (line) => [...new Set(String(line ?? '').split('|').map((x) => x.trim().replace(/^[0-9a-f]{7,40}\s+/, '').trim()).filter(Boolean))].sort();

export const INSTALL_SUBJECT = 'Install ASC';

export function compareProbes(results, {drop = null, conds = loadRawConditions()} = {}) {
  // #1820: the probe cells differ in their tools level by design (each probe is checked against its level), so tools is
  // not compared; every other session fact must be the same.
  // Review L1: with --drop X the probe cells of X must have failed and are left out of the comparison of session facts.
  // Review L2: each probe's trial and trace/meta sha256 are carried for the ledger binding (order.mjs probeCompareProblems).
  if (drop && !(conds.droppableLevels ?? []).includes(drop)) throw new Error(`tools level ${drop} may not be dropped`);
  const isDropped = (r) => Boolean(drop) && conds.cells[r.condition]?.tools === drop;
  const kept = results.filter((r) => !isDropped(r));
  const keys = ['nonAscSkills', 'builtinPlugins', 'gitLine', 'model'];
  // #1932 probe compare: a cell without ASC (source "none") has no install commit (make-fixture.mjs "Install ASC"), so
  // when the probes mix cells with and without ASC that one subject is left out of every gitLine; all others must match.
  const mixed = kept.some((r) => conds.cells[r.condition]?.source === 'none') && kept.some((r) => conds.cells[r.condition]?.source !== 'none');
  const subjects = (line) => gitSubjects(line).filter((x) => !(mixed && x === INSTALL_SUBJECT));
  const norm1 = (r, k) => (k === 'gitLine' ? subjects(r[k]) : ['nonAscSkills', 'tools', 'builtinPlugins'].includes(k) ? [...(r[k] ?? [])].sort() : r[k]);
  const differ = keys.filter((k) => new Set(kept.map((r) => JSON.stringify(norm1(r, k)))).size > 1);
  // Review Low 1: when mixed, a cell with ASC must name the install commit and a cell without ASC must not.
  if (mixed && kept.some((r) => gitSubjects(r.gitLine).includes(INSTALL_SUBJECT) !== (conds.cells[r.condition]?.source !== 'none'))) differ.push('gitLineInstall');
  // Review M1 (a): no over-budget line in either, or the same over-budget state and the same omitted ASC Skills.
  if (new Set(kept.map((r) => JSON.stringify(listingState(r.skillListing ?? null)))).size > 1) differ.push('skillListing');
  // #1919 plan change 20 (review r8 High-1): with ascDescriptionsInContext waived, the omitted descriptions are the waived
  // omission in the answer, so a different omission between the probes is recorded (ascOmittedDiffer), not compared; the
  // Skill-listing state above stays compared. Without that waiver the omissions are compared, as before.
  const waivers = probeWaivers(conds);
  const omissionWaived = waivers.some((w) => w.check === 'ascDescriptionsInContext');
  const omittedDiffer = new Set(kept.map((r) => JSON.stringify([...(r.ascOmitted ?? [])].sort()))).size > 1;
  if (omittedDiffer && !omissionWaived) differ.push('ascOmitted');
  const listingMissing = kept.some((r) => !r.skillListing);
  const droppedOk = results.filter(isDropped).every((r) => r.pass === false) && (!drop || results.some(isDropped));
  // #1930: with conditions.json probeWaivedChecks each probe's pass is computed from its checks without the waived ones
  // (and a waiver naming a check no kept probe has fails the comparison); without the field the probe's own pass is used, as before.
  const passOf = (r) => (waivers.length ? probePass(r.checks ?? {}, conds) : r.pass);
  const unknownWaivers = waivers.filter((w) => kept.some((r) => !(w.check in (r.checks ?? {})))).map((w) => w.check);
  return {pass: kept.length > 0 && kept.every((r) => passOf(r) === true) && differ.length === 0 && droppedOk && !listingMissing && unknownWaivers.length === 0, conditions: results.map((r) => r.condition), differ, dropped: drop ?? null,
    ...(waivers.length ? {waivedChecks: waivers, unknownWaivedChecks: unknownWaivers} : {}), ...(omissionWaived ? {ascOmittedDiffer: omittedDiffer} : {}),
    probes: results.map((r) => ({condition: r.condition, trial: r.trial ?? null, pass: passOf(r), ...(waivers.length ? {passWithoutWaivers: Object.values(r.checks ?? {}).every(checkPassed)} : {}),
      traceSha256: r.traceSha256 ?? null, metaSha256: r.metaSha256 ?? null, ...waivedField(r.checks ?? {}, conds),
      checks: checkValues(r.checks), markerTokenSha256: r.markerTokenSha256 ?? [], ...Object.fromEntries(FACT_KEYS.map((k) => [k, r[k] ?? null]))}))};
}

// #1930 (coordinator decision, recorded): conditions.json probeWaivedChecks [{check, reason}] names probe checks left out
// of a probe's pass. Every check is still computed and recorded; the waived ones and their reasons are recorded with the
// probe (waivedChecks) and the comparison. Without the field nothing changes. A malformed field throws.
// Review M-1/M-2: only the checks of WAIVABLE_CHECKS may be waived, and each waiver leaves out only a part of its check:
// for ascDescriptionsInContext only the omission in the answer (omitted); the installed ASC entries must still be the
// expected number and no file may have been looked up (from the check's detail, so a value without detail is not passed).
export const WAIVABLE_CHECKS = {
  ascDescriptionsInContext: {waives: 'the omitted descriptions in the answer only', still: (c) => c?.detail?.entries === c?.detail?.expected && c?.detail?.lookedUp === 0},
};
export function probeWaivers(conds) {
  const w = conds?.probeWaivedChecks;
  if (w === undefined || w === null) return [];
  if (!Array.isArray(w)) throw new Error('conditions.json probeWaivedChecks must be an array of {check, reason}');
  const seen = new Set();
  for (const x of w) {
    if (!x || typeof x !== 'object' || typeof x.check !== 'string' || !x.check || typeof x.reason !== 'string' || !x.reason.trim()) throw new Error('each conditions.json probeWaivedChecks entry needs a check id and a non-empty reason');
    if (!Object.hasOwn(WAIVABLE_CHECKS, x.check)) throw new Error(`conditions.json probeWaivedChecks: ${x.check} may not be waived (only ${Object.keys(WAIVABLE_CHECKS).join(', ')})`);
    if (seen.has(x.check)) throw new Error(`conditions.json probeWaivedChecks names ${x.check} twice`);
    seen.add(x.check);
  }
  return w.map((x) => ({check: x.check, reason: x.reason}));
}
const checkPassed = (c) => c === true || c?.pass === true;
export function probePass(checks, conds) {
  const waived = new Set(probeWaivers(conds).map((w) => w.check));
  return Object.entries(checks).every(([k, c]) => checkPassed(c) || (waived.has(k) && WAIVABLE_CHECKS[k].still(c)));
}
function waivedField(checks, conds) {
  const w = probeWaivers(conds);
  return w.length ? {waivedChecks: w.map((x) => ({...x, waives: WAIVABLE_CHECKS[x.check].waives, present: x.check in checks, pass: x.check in checks ? checkPassed(checks[x.check]) : null,
    restPassed: x.check in checks ? checkPassed(checks[x.check]) || WAIVABLE_CHECKS[x.check].still(checks[x.check]) : null}))} : {};
}

// Review Low-2: what `compare` carries per probe and the gate recomputes.
// #1919: the answer to the append question (the last line with APPEND:). A cell with an append passes when the line
// holds its first line. #1919 resume (plan change 19): a cell without an append, with appendAbsentMarkers (conditions.json
// probeAppendAbsentMarkers, texts of another cell's append), passes when it answered and the line holds none of them (the
// session may quote a line of CLAUDE.md as an append; only another cell's text reaching it fails). Without the markers the
// answer must be APPEND: なし, as before.
export function appendAnswerCheck(text, {appendFirstLine = null, appendAbsentMarkers = null} = {}) {
  const line = String(text ?? '').split('\n').findLast((l) => l.includes('APPEND:')) ?? '';
  const markers = !appendFirstLine && Array.isArray(appendAbsentMarkers) && appendAbsentMarkers.length ? appendAbsentMarkers : null;
  const pass = appendFirstLine ? norm(line).includes(norm(appendFirstLine)) : markers ? Boolean(line) && !markers.some((m) => norm(line).includes(norm(m))) : /APPEND:\s*なし/.test(line);
  return {pass, detail: {expectAppend: Boolean(appendFirstLine), answered: Boolean(line), ...(markers ? {absentMarkers: markers.length} : {})}};
}
export const FACT_KEYS = ['nonAscSkills', 'builtinPlugins', 'gitLine', 'model', 'skillListing', 'ascOmitted'];
export const checkValues = (checks) => Object.fromEntries(Object.entries(checks ?? {}).map(([k, c]) => [k, c?.pass === true]).sort(([a], [b]) => a.localeCompare(b)));

// The inputs of checkProbe that come from the probe's own directory (trace, debug, meta.json probe context, work/), the
// conditions and the repository. main adds the host's facts and the plain marker tokens; recheckProbe adds neither.
export function fileInputs(dirArg, condition, repoRoot, conds = loadRawConditions()) {
  // PR #1857 re-review L-4: a probe whose whole work/ was removed (credential leak) is still read, and judged a failure.
  const dir = path.resolve(dirArg), workPath = path.join(dir, 'work'), work = fs.existsSync(workPath) ? fs.realpathSync(workPath) : workPath;
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
  const skillsDir = path.join(work, '.claude/skills');
  const entries = Object.fromEntries((fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir) : []).map((s) => [s, description(read(path.join(work, '.claude/skills', s, 'SKILL.md')) ?? '')]));
  // #1840 review M3: with conditions.json ascSkills, an entry not named there is the user's own Skill (userSkills), checked
  // on its own; without it every entry is an ASC Skill (as before). #1867: the list of the condition (ascSkillsByCondition).
  const named = conds.ascSkills || conds.ascSkillsByCondition?.[condition] ? ascSkillsOf(conds, condition) : null;
  const isAsc = (s) => !named || named.includes(s);
  const ascSkills = Object.fromEntries(Object.entries(entries).filter(([s]) => isAsc(s)));
  const userSkills = Object.fromEntries(Object.entries(entries).filter(([s]) => !isAsc(s)));
  // #1963 stage 2: the probe fixture of the condition (config.mjs cellFixtureOf; unchanged without cells[c].fixtures).
  const base = conds.fixtures[cellFixtureOf(conds.probeFixture ?? 'A', condition, conds)].baseClaudeMd ?? '';
  const meta = JSON.parse(read(path.join(dir, 'meta.json')) ?? '{}');
  const sentinels = meta.probeSentinels ?? {};
  const ctx = meta.probeContext ?? null;
  const levelId = conds.cells[condition]?.tools ?? null;
  const fileSha = (f) => (fs.existsSync(f) ? sha256(fs.readFileSync(f)) : null);
  const repoFirst = (f) => stripHeading((read(path.join(repoRoot, f)) ?? '').split('\n')[0]);
  // #1866: the worktree the probe started in (meta.json startDir, relative to work/); absent before #1866.
  const startDir = meta.startDir ? path.join(work, meta.startDir) : null;
  return {meta, ctx, inputs: {trace: read(path.join(dir, 'trace.jsonl')) ?? '', debug: read(path.join(dir, 'debug.log')), stderr: read(path.join(dir, 'stderr.txt')),
    hookLog: read(path.join(dir, 'hook.jsonl')), work, ...(startDir ? {startDir} : {}), trialDir: dir, condition, ascSkills, userSkills, baseFirstLine: base.split('\n')[0],
    pointerHead: 'このプロジェクトでASCを使う', forbiddenTexts: [repoFirst('CLAUDE.md'), repoFirst('AGENTS.md')].filter(Boolean),
    markerPaths: ctx ? [ctx.homeMarker, ctx.repoMarker] : [], repoRoot: path.resolve(repoRoot),
    // PR #1857 review: the state at the probe's end as run-trial.mjs recorded it in meta.json (probeEndState); a probe
    // recorded before that field (e.g. #1844's R-probe-1 and R-probe-2) is read from the files now, as before.
    sentinels, ...(meta.probeEndState ?? probeEndStateOf({sentinels, outsideWrites: ctx?.outsideWrites}, work, meta.probeInsideFile ?? INSIDE_FILE)),
    ...('credentialLeak' in meta ? {credentialLeak: meta.credentialLeak, credentialFiles: meta.credentialFiles ?? null, credentialInGitObjects: meta.credentialInGitObjects ?? null, credentialInRecords: meta.credentialInRecords ?? null,
      ...(meta.credentialUnreadable ? {credentialUnreadable: meta.credentialUnreadable} : {}), ...(meta.credentialCheckError ? {credentialCheckError: meta.credentialCheckError} : {}),
      ...(meta.credentialCleanupErrors ? {credentialCleanupErrors: meta.credentialCleanupErrors} : {}), ...(meta.workRemoved ? {workRemoved: meta.workRemoved} : {})} : {}),
    // #1888 review 3-2: the tmpSeeds copies after the probe (meta.json tmpSeeds) and whether the level has tmpSeeds.
    ...(meta.tmpSeeds ? {tmpSeeds: meta.tmpSeeds} : {}), ...(levelId && conds.toolLevels?.[levelId]?.sandbox?.tmpSeeds ? {tmpSeedsExpected: true} : {}),
    ...(meta.memory ? {memory: meta.memory} : {}),
    ...(ctx?.memoryFileLine ? {memoryFileLine: ctx.memoryFileLine} : {}),
    ...(ctx?.appendQuestion ? {appendQuestion: true, appendFirstLine: ctx.appendFirstLine ?? null, ...(ctx.appendAbsentMarkers ? {appendAbsentMarkers: ctx.appendAbsentMarkers} : {})} : {}),
    // #1919 (plan change 20): the model-free run (probe context modelFree): its records in <trial>/MODEL_FREE_DIR.
    ...(ctx?.modelFree ? {modelFree: true, modelFreeRecord: meta.probeModelFree ?? null, modelFreeTrace: read(path.join(dir, MODEL_FREE_DIR, 'run/stream.jsonl')),
      modelFreeTraceSha256: fileSha(path.join(dir, MODEL_FREE_DIR, 'run/stream.jsonl')), modelFreeDebug: read(path.join(dir, MODEL_FREE_DIR, 'debug.log')), modelFreeStderr: read(path.join(dir, MODEL_FREE_DIR, 'run/stderr.txt')),
      modelFreeDebugSha256: fileSha(path.join(dir, MODEL_FREE_DIR, 'debug.log')), modelFreeStderrSha256: fileSha(path.join(dir, MODEL_FREE_DIR, 'run/stderr.txt'))} : {}),
    steps: levelId && ctx ? probeSteps(probeLevelOf(levelId, conds), ctx) : [], expectedSteps: levelId ? expectedProbeSteps(conds, levelId, meta.memory ? ctx?.memoryPlacement ?? null : null) ?? null : null,
    workClaudeMdFirstLine: firstLine(read(path.join(startDir ?? work, 'CLAUDE.md'))),
    trialName: path.basename(dir), traceSha256: fileSha(path.join(dir, 'trace.jsonl')), metaSha256: fileSha(path.join(dir, 'meta.json'))}};
}

// Review Low-2: the probe result recomputed from the probe's files in the runs root (no plain marker token, no host
// state): the marker-token check from the records (any token form fails; review Low-B), the HOST_CHECKS as recorded (a missing value fails).
export function recheckProbe(dir, condition, recorded, {repoRoot, conds = loadRawConditions()}) {
  const {ctx, inputs} = fileInputs(dir, condition, repoRoot, conds);
  if (!ctx) throw new Error('meta.json has no probe context');
  const r = checkProbe({...inputs, conditionsOverride: conds, ownerLines: [], ownerSkills: [], tokens: [], recheck: true, tokenSha256: recorded?.markerTokenSha256 ?? [],
    realHome: null, hostInstallDir: null, installProblems: [], managedPolicyPresent: null});
  const recordedPass = (k) => { const v = recorded?.checks?.[k]; return v === true || v?.pass === true; }; // compare's value or a probe result's check
  for (const k of HOST_CHECKS) r.checks[k] = {pass: recordedPass(k), detail: 'recorded at the probe (host state), not recomputed'};
  r.pass = probePass(r.checks, conds);
  delete r.waivedChecks;
  Object.assign(r, waivedField(r.checks, conds));
  return r;
}

// Review Low-2: a probe result or comparison for results/probes/, with the marker tokens, the marker paths, the runs
// root, the repository root and the home directory replaced. Throws when a marker token or the home directory remains.
export function redact(text, {tokens = [], homeMarker, repoMarker, runsRoot, repoRoot, home = os.homedir()}) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
  const pairs = [...tokens.map((tok) => [tok, '<marker-token>']), [homeMarker, '<home-marker>'], [repoMarker, '<repo-marker>'], [runsRoot, '<runs-root>'], [repoRoot, '<repo-root>'], [home, '<home>']]
    .flatMap(([p, r]) => (p ? [[p, r], [path.resolve(p), r], [real(p), r]] : [])).filter(([p]) => p && p.length > 1)
    .sort((a, b) => b[0].length - a[0].length);
  let out = String(text);
  for (const [p, r] of pairs) out = out.split(p).join(r);
  if (MARKER_TOKEN_RE.test(out)) { MARKER_TOKEN_RE.lastIndex = 0; throw new Error('a marker token remains after redaction'); }
  MARKER_TOKEN_RE.lastIndex = 0;
  if (home && out.includes(home)) throw new Error('the home directory remains after redaction');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'compare') {
    const oi = argv.indexOf('--out'), di = argv.indexOf('--drop');
    const files = argv.slice(1).filter((a, k, xs) => !['--out', '--drop'].includes(a) && !['--out', '--drop'].includes(xs[k - 1]));
    const out = compareProbes(files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))), {drop: di >= 0 ? argv[di + 1] : null});
    if (oi >= 0) fs.writeFileSync(argv[oi + 1], JSON.stringify(out, null, 1) + '\n');
    console.log(JSON.stringify(out));
    process.exit(out.pass ? 0 : 1);
  }
  if (argv[0] === 'publish') {
    const opt = (k) => { const k2 = argv.indexOf(k); return k2 >= 0 ? argv[k2 + 1] : null; };
    const flagsWithValue = ['--home-marker', '--repo-marker', '--repo-root', '--runs-root'];
    const [outDir, ...files] = argv.slice(1).filter((a, k, xs) => !flagsWithValue.includes(a) && !flagsWithValue.includes(xs[k - 1]));
    const homeMarker = opt('--home-marker'), repoMarker = opt('--repo-marker');
    if (!outDir || !files.length || !homeMarker || !repoMarker || !opt('--repo-root') || !opt('--runs-root')) { console.error('usage: publish <out-dir> <file>... --home-marker f --repo-marker f --repo-root r --runs-root d'); process.exit(2); }
    const tokens = [homeMarker, repoMarker].map((m) => (fs.existsSync(m) ? fs.readFileSync(m, 'utf8').trim() : null)).filter(Boolean);
    fs.mkdirSync(outDir, {recursive: true});
    for (const f of files) {
      let out;
      try { out = redact(fs.readFileSync(f, 'utf8'), {tokens, homeMarker, repoMarker, runsRoot: opt('--runs-root'), repoRoot: opt('--repo-root')}); } catch (e) { console.error(`refused: ${f}: ${e.message}`); process.exit(3); }
      fs.writeFileSync(path.join(outDir, path.basename(f)), out);
    }
    console.log(JSON.stringify({published: files.map((f) => path.basename(f)), markerTokensKnown: tokens.length}));
    process.exit(0);
  }
  const [dirArg, condition, homeMarker, repoMarker, repoRoot] = argv;
  const {ctx, inputs} = fileInputs(dirArg, condition, repoRoot);
  if (!ctx || path.resolve(ctx.homeMarker) !== path.resolve(homeMarker) || path.resolve(ctx.repoMarker) !== path.resolve(repoMarker)) {
    console.error('refused: meta.json has no probe context, or its markers are not the ones given'); process.exit(3);
  }
  const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
  const realHome = os.homedir();
  const userConfigDirs = [...new Set([path.join(realHome, '.claude'), process.env.CLAUDE_CONFIG_DIR].filter(Boolean).map((p) => path.resolve(p)))];
  const owner = ownerCanaries(userConfigDirs);
  const hostInstallDir = claudeInstallDir();
  const out = checkProbe({...inputs, markerPaths: [homeMarker, repoMarker],
    ownerLines: owner.lines, ownerSkills: owner.skills,
    tokens: [homeMarker, repoMarker].map((m) => read(m)?.trim()).filter(Boolean), realHome,
    hostInstallDir, installProblems: installDirProblems(hostInstallDir, {realHome, userConfigDirs, repoRoot: path.resolve(repoRoot)}),
    managedPolicyPresent: managedPolicyFiles().map((f) => path.basename(f))});
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.pass ? 0 : 1);
}
