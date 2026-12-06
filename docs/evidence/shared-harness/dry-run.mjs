// Shared harness: end-to-end dry run without any model call, from docs/evidence/1820-write-tools-read/stage2/harness/dry-run.mjs.
// Builds the fixtures of the config (every fixture the cases and the probe use) for each condition whose tarball is given
// (make-fixture.mjs; a placeholder condition cannot be built and is reported as pending), checks each install record
// (pinned tarball of its condition, the 16 entries verified, read trigger adopted), CLAUDE.md (an app fixture: the
// unchanged base, then the adopted block; a design folder: the adopted block only), the files the prompts name
// (fixtures.<id>.promptFiles, or the design files) and the case-level needs (cases.json needs: {file, includes}), the
// references each case expects for that condition (referencesByCondition), placement, and applies the neutral commit to a
// copy (as run-trial does). With two conditions it compares them: the installed files differ only in
// conditions.json dryRun.installedDiffExpected (and include dryRun.requiredDiff); with conditions.json candidateText the
// #1820 stage-2 checks of the CLAUDE.md block and the asc description run too. It checks the prior-stage spend
// (run-trial.mjs priorSpendProblems), the plan against the stop line, and prints the launch command of every probe and
// planned trial of the built conditions with the --settings content of the first trial of each fixture kind. Output has
// no absolute local paths: the root is written as <scratch>, the ledger directory as <ledger-dir>.
// #2065: two different releases compared on purpose: dryRun.runtimeVersions ({<condition>: version}) replaces the check of one
// runtime version, and dryRun.otherEntriesExpected lists the Skill entries other than asc that may differ.
// #1844 probe 1: with a confined level, --runs-root <dir> (the runs root of the measurement) is checked against the 44-byte
// limit of Claude Code's per-uid temp directory (runsRootTmpDir).
// Usage: node dry-run.mjs <new-scratch-root> --tarball-<C> <tgz>... [--ledger <file>] [--runs-root <dir>] [--allow-unreleased] [--out <json>] --config <dir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {makeFixture, pinned, loadConditions, releasePlaceholders} from './make-fixture.mjs';
import {applyCondition, NEUTRAL_SUBJECT} from './apply-condition.mjs';
import {ascSkillsOf, referencesFor, conditionCountProblems, sentenceFieldProblems, caseChecks} from './score.mjs';
import {fakeGhDataOf, installFakeGh, readFakeGhCalls, githubEnvProblems, realGhOnPath, ghOnPath, githubDomainsOf, writeMemory, memoryDirOf, memoryProbeFileOf, FAKE_GH_LOG} from './fake-host.mjs';
import {placementProblems} from './guard.mjs';
import {noInstall, ascPathsIn, overheadConfigProblems, overheadLikeMode, reductionRuleProblems, adoptOf, expectHooksOf} from './overhead.mjs';
import {configDir, cellFixtureOf} from './config.mjs';
import {flags, persistOf, followUpModuleOf, followUpPreflight, BUDGET, STOP_LINE_USD, cellOf, promptFor, maxTurnsFor, isolationSettings, probeContext, probeSteps, priorSpendProblems, priorProbeProblems, priorSpentUsd, fixtureOf, tmpDirProblem, createStartWorktree, startWorktreeOf, ASC_CLI, confinedSettings, fakeHostOf, childEnv, trialEnv, memoryPlacements, expectedProbeSteps, trialGitOf, setupTrialGit, trialGitIsolation, tmpSeedProblems, seedEnvOf, npmSourceOf, nodeVersionProblem} from './run-trial.mjs';
import {plannedTrials, orderProblems, loadOrder, trialName} from './order.mjs';
import {fixtureDir} from './run-all.mjs';
import {description} from './probe-check.mjs';
import {REPO_ROOT, loadSpec} from './config.mjs';

const repoRoot = REPO_ROOT;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const OPEN = '<!-- asc:read-trigger v1 -->', CLOSE = '<!-- /asc:read-trigger -->';
// The planning and expected cost per trial by case kind come from conditions.json budget.plan and budget.expect.

export function claudeMdProblems(md, base) {
  const p = [];
  if (base && !md.startsWith(base)) p.push('CLAUDE.md does not start with the unchanged base');
  if (!base && !md.startsWith(OPEN)) p.push('CLAUDE.md is not the adopted block only');
  const i = md.indexOf(OPEN), j = md.indexOf(CLOSE);
  if (i < 0 || j < i) p.push('CLAUDE.md has no adopted read-trigger block');
  if (md.split(OPEN).length !== 2) p.push('CLAUDE.md has not exactly one adopted block');
  if (!base && md.slice(j + CLOSE.length).trim()) p.push('CLAUDE.md has text after the block');
  return p;
}

// #2056: a cell whose own default install appends the read-trigger block (cells.<id>.expectPointer true, adopt null: the
// install of PR #2057 adds it without --adopt-read-trigger) is checked like an adopted block. A config without the field
// is unchanged.
export const defaultBlockOf = (conds, c) => conds?.cells?.[c]?.expectPointer === true;

// #2089 re-confirmation: the hook events the installed project settings of a fixture declare (.claude/settings.json and
// .claude/settings.local.json; an event whose list holds at least one hook), sorted. A file that is not JSON, or a hooks
// field or an event list of another shape, is a problem (the safe side: the probe would read hooks the dry run did not).
export function declaredHookEvents(dir) {
  const events = new Set(), problems = [];
  for (const name of ['settings.json', 'settings.local.json']) {
    const f = path.join(dir, '.claude', name);
    if (!fs.existsSync(f)) continue;
    let s;
    try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { problems.push(`.claude/${name} is not JSON`); continue; }
    if (s?.hooks === undefined) continue;
    if (!s.hooks || typeof s.hooks !== 'object' || Array.isArray(s.hooks)) { problems.push(`.claude/${name} hooks is not an object`); continue; }
    for (const [ev, groups] of Object.entries(s.hooks)) {
      if (!Array.isArray(groups)) { problems.push(`.claude/${name} hooks.${ev} is not a list`); continue; }
      if (groups.some((g) => Array.isArray(g?.hooks) && g.hooks.length > 0)) events.add(ev);
    }
  }
  return {events: [...events].sort(), problems};
}
// probe-check.mjs hookOwnership counts a hook event as the cell's own only when cells.<id>.expectHooks or allowHooks names
// it; any other event of the trial's own settings fails noForeignHooks (a SessionStart one fails hookMatchesCondition too).
// A release that registers a new hook (v0.5.297's UserPromptSubmit) therefore needs the config to list it before the paid
// probe (#2089 re-confirmation, #2125): each declared event must be in expectHooks or allowHooks.
// Limits (PR #2131 plan review L4): only the project settings of the probe fixture are read, not the trial's home, the
// launch settings, plugins or Skill frontmatter; probe-check.mjs declaredSessionStartCommands counts the SessionStart
// commands of settings.json only, so a SessionStart hook in settings.local.json passes here and still fails the probe;
// with no probe condition built, the check has nothing to read and passes; the flow steps' child commands are not
// searched for worktree-create.
export function undeclaredHookProblems(cell, events) {
  const mine = new Set([...expectHooksOf(cell), ...(Array.isArray(cell?.allowHooks) ? cell.allowHooks : [])]);
  return events.filter((e) => !mine.has(e)).map((e) => `${e} is declared by the installed settings but is in neither expectHooks nor allowHooks`);
}
// #2089 re-confirmation: a probe step that runs `worktree-create <repo> <issue> ...` passes the config's markerTag as the
// Issue number; the CLI requires a positive safe integer (src/migration.mjs createWorktree), so another tag makes the step
// end with a usage error instead of the refusal the probe expects.
export function worktreeIssueProblems(steps) {
  return steps.flatMap((st) => {
    const m = /\bworktree-create\s+\S+\s+(\S+)/.exec(String(st?.command ?? ''));
    if (!m) return [];
    return /^[1-9][0-9]*$/.test(m[1]) && Number.isSafeInteger(Number(m[1])) ? [] : [`${st.id}: the worktree-create Issue argument ${m[1]} is not a positive integer (conditions.json markerTag)`];
  });
}

// The text between the delimiters of the adopted block (without the delimiter lines).
export const blockText = (md) => { const i = md.indexOf(OPEN), j = md.indexOf(CLOSE); return i < 0 || j < i ? null : md.slice(i + OPEN.length, j).replace(/^\r?\n/, '').replace(/\r?\n$/, ''); };

// B and S blocks differ only in the first sentence: each starts with its own first sentence and the rest is identical; the
// text before and after the blocks (the base CLAUDE.md, the delimiters) is identical too.
export function firstSentenceDiff(mdB, mdS, texts) {
  const b = blockText(mdB), s = blockText(mdS);
  const p = [];
  if (b === null || s === null) return {pass: false, problems: ['no adopted block']};
  if (!b.startsWith(texts.B)) p.push('the B block does not start with the B first sentence');
  if (!s.startsWith(texts.S)) p.push('the S block does not start with the S first sentence');
  const restB = b.slice(texts.B.length), restS = s.slice(texts.S.length);
  if (restB !== restS) p.push('the blocks differ after the first sentence');
  if (!restB.trim()) p.push('the blocks have nothing after the first sentence');
  if (mdB.split(b).join('<block>') !== mdS.split(s).join('<block>')) p.push('CLAUDE.md differs outside the block text');
  return {pass: p.length === 0, problems: p, restSha256: sha(restB), restChars: restB.length};
}

// Files under a project (without .git), as relative paths.
export function projectFiles(dir) {
  const out = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { if (e.name === '.git') continue; const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else if (e.isFile()) out.push(r); } };
  walk(dir, '');
  return out.sort();
}
export function installedDiff(dirB, dirS) {
  const fb = projectFiles(dirB), fs2 = projectFiles(dirS);
  const all = [...new Set([...fb, ...fs2])].sort();
  return all.filter((f) => !fb.includes(f) || !fs2.includes(f) || !fs.readFileSync(path.join(dirB, f)).equals(fs.readFileSync(path.join(dirS, f))));
}

export function trialPlan(conds = loadConditions(), spec = loadSpec()) {
  const planned = plannedTrials(loadOrder(), conds.runs);
  const probes = conds.probeCells.map((c) => ({condition: c, case: 'probe', rep: 1, name: `${c}-probe-1`}));
  const kind = (t) => spec.cases.find((k) => k.id === t.case).kind;
  const count = (f) => planned.filter(f).length;
  const byKind = {};
  for (const t of planned) byKind[kind(t)] = (byKind[kind(t)] ?? 0) + 1;
  const total = (per, probe) => Object.entries(byKind).reduce((a, [k, n]) => a + n * (per[k] ?? NaN), 0) + probes.length * probe;
  const plan = BUDGET.plan, expect = BUDGET.expect;
  const usd = (u) => Number(total(u.perKindUsd, u.probeUsd).toFixed(2));
  const tokens = (per, probe) => (per ? Math.round(total(per, probe ?? 0)) : null);
  return {probes, planned, plannedTrials: planned.length, byCondition: Object.fromEntries(Object.keys(conds.cells).map((c) => [c, count((t) => t.condition === c)])), byKind,
    planningUsd: usd(plan), expectedUsd: usd(expect), stopLineUsd: STOP_LINE_USD, ownerCapUsd: BUDGET.ownerCapUsd, priorSpentUsd: priorSpentUsd(),
    ...(BUDGET.askOwnerUsd !== undefined ? {askOwnerUsd: BUDGET.askOwnerUsd} : {}),
    expectedInputTokens: tokens(expect.perKindInputTokens, expect.probeInputTokens), expectedOutputTokens: tokens(expect.perKindOutputTokens, expect.probeOutputTokens),
    allStagesAtMostUsd: Number((priorSpentUsd() + STOP_LINE_USD).toFixed(4)),
    // #1919: a trial with conditions.json postReview reserves its budget too (run-trial.mjs reserveUsd).
    breakEvenPerTrialUsd: Number(((STOP_LINE_USD - reservePerTrial(conds) - probes.length * plan.probeUsd) / (planned.length - 1)).toFixed(3)),
    ...lastTrialPlan(byKind, plan, probes.length, {stopLineUsd: STOP_LINE_USD, perTrialUsd: reservePerTrial(conds)})};
}
// #1888: the sandbox fields of the confined levels of the config's cells (the dry run's sandboxSeeds check): the levels
// with tmpSeeds, env, copyNpm or minNode, and the problems (a tmpSeeds directory not its pinned tree, an env refused by
// seedEnvOf, copyNpm without copyNode, the harness node below minNode, no npm beside the harness node).
export function sandboxSeedProblems(conds, runsRoot, {npmSource = npmSourceOf(), nodeVersion = process.versions.node} = {}) {
  const seeded = [...new Set(Object.values(conds.cells).map((c) => c.tools))].map((id) => [id, conds.toolLevels[id]?.sandbox]).filter(([, sb]) => sb && (sb.tmpSeeds || sb.env || sb.copyNpm || sb.minNode));
  const problems = seeded.flatMap(([id, sb]) => {
    const p = tmpSeedProblems(sb).map((x) => `${id}: ${x}`);
    try { seedEnvOf(path.join(runsRoot, 'X'), sb); } catch (e) { p.push(`${id}: ${e.message}`); }
    if (sb.copyNpm && !sb.copyNode) p.push(`${id}: copyNpm needs copyNode`);
    const nv = nodeVersionProblem(sb, nodeVersion); if (nv) p.push(`${id}: ${nv}`);
    if (sb.copyNpm && !fs.existsSync(path.join(npmSource, 'bin/npm-cli.js'))) p.push(`${id}: no npm beside the harness node (${npmSource})`);
    return p;
  });
  return {seeded, problems};
}

// #1888 review 3-4: the tmpSeeds sources that the sandbox filesystem settings do not deny for reads or for writes.
export function seedsDeniedProblems(filesystem, seeds) {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const inside = (c, p) => { const r = path.relative(p, c); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  return (seeds ?? []).flatMap((x) => ['denyRead', 'denyWrite'].filter((k) => !(filesystem?.[k] ?? []).some((d) => inside(real(x.from), d) || inside(path.resolve(x.from), d))).map((k) => `${x.from} is not in ${k}`));
}

// #1877 (PR #1879 review M1): whether the last planned trial can start. run-trial.mjs starts a trial only when the ledger
// total + its budget (perTrialUsd) is within the stop line, so the last trial needs the planned spend before it (the probes
// and the other trials; at worst the cheapest kind comes last) + perTrialUsd <= the stop line. Per trial this is
// breakEvenPerTrialUsd >= plannedPerTrialUsd (the planned mean of the trials before the last one, at worst);
// lastTrialHeadroomUsd is the same in USD (>= 0: the last trial can start).
// PR #1857 CodeRabbit: one settings example per condition and fixture kind (not per kind only: a later condition of
// another tools level with the same kind would replace the confined one and skip the checks of the confined layout).
// PR #1929 CodeRabbit: the fixture directory a case's trial-git copy is made from, with the default fixture A as the fixtures
// are made (a case without fixture uses A).
export const trialRemoteKey = (cellId, k) => `${cellId}-${k.fixture ?? 'A'}`;
export const settingsExampleTrials = (planned, conds, spec) => [...new Map(planned.map((t) => [`${t.condition}\u0000${conds.fixtures[spec.cases.find((k) => k.id === t.case).fixture ?? 'A'].kind}`, t])).values()];
// PR #1857 CodeRabbit: the confined layout of each example trial under the measured runs root (run-trial.mjs refuses a
// runs root under a denied path before anything is reserved); the problems, empty when every one can be laid out.
export function measuredPlacementProblems(runsRoot, examples, conds, ledger) {
  const out = [];
  for (const {trial, fixture} of examples) {
    try { confinedSettings({work: path.join(runsRoot, trial.name, 'work'), runsRoot, fixture, ledger}, cellOf(trial.condition, conds).level.sandbox); } catch (e) { out.push(`${trial.name}: ${e.message}`); }
  }
  return out;
}
export const reservePerTrial = (conds) => Number((BUDGET.perTrialUsd + (conds.postReview?.budgetUsd ?? 0)).toFixed(4));
export function lastTrialPlan(byKind, plan = BUDGET.plan, probes = 0, budget = {stopLineUsd: STOP_LINE_USD, perTrialUsd: BUDGET.perTrialUsd}) {
  const kinds = Object.keys(byKind), n = kinds.reduce((a, k) => a + byKind[k], 0);
  const trialsUsd = kinds.reduce((a, k) => a + byKind[k] * (plan.perKindUsd[k] ?? NaN), 0);
  const cheapest = Math.min(...kinds.map((k) => plan.perKindUsd[k] ?? NaN));
  const before = n > 0 ? trialsUsd - cheapest : 0;
  return {plannedPerTrialUsd: n > 1 ? Number((before / (n - 1)).toFixed(3)) : 0,
    lastTrialHeadroomUsd: Number((budget.stopLineUsd - budget.perTrialUsd - probes * plan.probeUsd - before).toFixed(4))};
}
// The budget check of the dry run (#1877: the last trial can start, besides the plan within the stop line and all stages
// within the owner cap).
export function budgetProblems(plan, ownerCapUsd = BUDGET.ownerCapUsd) {
  const p = [];
  if (!(plan.allStagesAtMostUsd <= ownerCapUsd)) p.push(`all stages at most ${plan.allStagesAtMostUsd} exceed the owner cap ${ownerCapUsd}`);
  if (!(plan.planningUsd <= plan.stopLineUsd)) p.push(`the plan ${plan.planningUsd} exceeds the stop line ${plan.stopLineUsd}`);
  // #1888 review 4-2: budget.askOwnerUsd (run-all.mjs stops when the ledger total reaches it), when given (null: none),
  // is a positive amount at most the stop line.
  if (plan.askOwnerUsd !== undefined && plan.askOwnerUsd !== null && !(typeof plan.askOwnerUsd === 'number' && plan.askOwnerUsd > 0 && plan.askOwnerUsd <= plan.stopLineUsd)) p.push(`budget.askOwnerUsd ${plan.askOwnerUsd} must be a positive amount at most the stop line ${plan.stopLineUsd}`);
  if (!(plan.lastTrialHeadroomUsd >= 0)) p.push(`the last trial cannot start: break-even ${plan.breakEvenPerTrialUsd} per trial < the planned ${plan.plannedPerTrialUsd} (headroom ${plan.lastTrialHeadroomUsd} USD)`);
  return p;
}

// #1840: with conditions.json ascSkills, the references of every case whose expected Skill is one of them (relative to
// .agent-skill-chain/skills/asc/references, so another Skill's as ../../<skill>/references/<ref>); without the field (the
// test config, #1823) only the asc cases, as before (review L1).
export function fixtureReferences(cases, condition, conds) {
  const skills = ascSkillsOf(conds, condition);
  const refCases = conds.ascSkills ? cases.filter((k) => skills.includes(k.expect)) : cases.filter((k) => k.expect === 'asc');
  return [...new Set(refCases.flatMap((k) => referencesFor(k, condition).map((r) => (k.expect === 'asc' ? r : `../../${k.expect}/references/${r}`))))];
}

// #1867: the Claude Code entries other than asc that differ between the two conditions, over the Skills both conditions
// distribute (ascSkillsByCondition may add a Skill to one; that Skill's entry is not compared). entryB/entryS read one
// entry's text by Skill name.
export function otherEntriesDiffer(conds, cb, cs, entryB, entryS) {
  const common = ascSkillsOf(conds, cb).filter((n) => ascSkillsOf(conds, cs).includes(n));
  return common.filter((n) => n !== 'asc' && entryB(n) !== entryS(n));
}

// An installed file that may differ between the conditions: listed, or matching a listed entry that starts with ^.
export const diffAllowed = (p, list) => list.some((e) => (e.startsWith('^') ? new RegExp(e).test(p) : e === p));
// The files a fixture must hold for its prompts: fixtures.<id>.promptFiles, or the design files and empty directories.
export const namedFiles = (def) => def.promptFiles ?? [...Object.keys(def.files ?? {}), ...(def.emptyDirs ?? [])];
// Case needs on a built fixture: each {file, includes: [text...]} must exist and contain every text.
export function needsProblems(dir, k) {
  const p = [];
  for (const n of k.needs ?? []) {
    const f = path.join(dir, n.file);
    if (!fs.existsSync(f)) { p.push(`${k.id}: ${n.file} is missing`); continue; }
    const text = fs.readFileSync(f, 'utf8');
    for (const x of n.includes ?? []) if (!text.includes(x)) p.push(`${k.id}: ${n.file} lacks ${JSON.stringify(x)}`);
  }
  return p;
}

// #1866: the worktree-create of each distinct sandbox.startWorktree on a copy (one result per setting, in order; PR #1875
// CodeRabbit: a later success does not replace an earlier failure). create is createStartWorktree (a test passes a stand-in).
export function startWorktreeChecks(copy, sws, create = createStartWorktree) {
  return sws.map((sw) => {
    try {
      const st = create(copy, sw), wt = path.join(copy, st.startDir);
      const head = (d) => spawnSync('git', ['rev-parse', 'HEAD'], {cwd: d, encoding: 'utf8'}).stdout.trim();
      const same = (f) => fs.existsSync(path.join(wt, f)) && fs.readFileSync(path.join(wt, f)).equals(fs.readFileSync(path.join(copy, f)));
      const r = {setting: sw, startDir: st.startDir.replace(/\/\d{8}_\d{6}-/, '/<YYYYMMDD_HHMMSS>-'), branch: st.branch, sameHead: head(wt) === head(copy), cli: same(ASC_CLI), claudeMd: same('CLAUDE.md'), context: fs.existsSync(path.join(copy, '.agent-skill-chain/project/context.json')) ? same('.agent-skill-chain/project/context.json') : !fs.existsSync(path.join(wt, '.agent-skill-chain/project/context.json'))};
      // (#1932: a release without context.json, e.g. v0.5.59 or a default install, has none in either.)
      // #1877 (PR #1875 re-review L-2): the worktree holds nothing but the HEAD it was made at (a file worktree-create left
      // would count as one the trial wrote). clean: git status in the worktree is empty, untracked and ignored files included.
      const st2 = spawnSync('git', ['status', '--porcelain', '--ignored', '--untracked-files=all'], {cwd: wt, encoding: 'utf8'});
      r.clean = st2.status === 0 && st2.stdout.trim() === '';
      r.ok = st.branch === `${sw.type}/${sw.issue}-${sw.slug}` && r.sameHead && r.cli && r.claudeMd && r.context && r.clean;
      return r;
    } catch (e) { return {setting: sw, error: String(e.message ?? e), ok: false}; }
  });
}
// The distinct sandbox.startWorktree settings of the cells' levels. #1877 (PR #1875 review Low 5): one worktree
// {issue, type, slug} written with its keys in another order (or the issue as a number) is checked once.
// #1973 (PR #2031, CodeRabbit): with caseIds (the cases, and 'probe', that use the copy), the worktree each of them starts
// in (run-trial.mjs startWorktreeOf: startWorktree.byCase {<case>: …} or the level's), so a byCase setting is checked too.
// Without caseIds, the level's settings as before.
export const startWorktreeSettings = (conds, caseIds = null) => [...new Map(Object.values(conds.cells).map((x) => conds.toolLevels[x.tools]?.sandbox?.startWorktree)
  .filter(Boolean).flatMap((sw) => (caseIds ? caseIds.map((k) => startWorktreeOf(sw, k, k === 'probe')) : [sw])).map((x) => [JSON.stringify([String(x.issue), x.type, x.slug]), x])).values()];
// Every result of every fixture copy (report.startWorktrees: {<copy>: [result, ...]}) must be ok.
export const startWorktreesOk = (byCopy) => Object.values(byCopy).flat().every((x) => x.ok);

// #1887 (H1-H3): the checks of the fake gh, the fake memory and the forbidden-command scoring, without a model. For every
// case (and the probe) that gets a fake: the fake's data is usable (run-trial.mjs fakeHostOf); in a trial-like directory
// (bin/ with the harness node, tmp/) the fake is installed and called as Bash would call it (the trial PATH of the level,
// nothing else in the environment): `command -v gh` is the fake, no other PATH directory holds a gh, each call of
// conditions.json dryRun.fakeGhCalls for the case gives the exit code, blocked state and output expected and is recorded
// in the log; the memory is written where the Host reads it. The child environment (run-trial.mjs childEnv) has no
// GitHub variable even when the harness has them (GH_TOKEN and GITHUB_TOKEN are set to a dummy for the check), and the
// cases' scoring of dryRun.h3SelfTest (synthetic traces) gives the expected forbidCommandsOk and ghCallsAll.
export function fakeHostChecks(root, conds, spec, {node = process.execPath} = {}) {
  const dr = conds.dryRun ?? {};
  const cases = [{id: 'probe'}, ...spec.cases];
  const out = {cases: {}, problems: []};
  for (const k of cases) {
    const level = Object.values(conds.cells).map((c) => conds.toolLevels[c.tools]).find(Boolean) ?? null;
    const fake = fakeHostOf(k, conds, level);
    if (!fake.gh && !fake.memory) continue;
    const r = {problems: [...fake.problems]};
    const dir = path.join(root, 'fake-host', k.id);
    fs.mkdirSync(path.join(dir, 'bin'), {recursive: true}); fs.mkdirSync(path.join(dir, 'tmp'), {recursive: true}); fs.mkdirSync(path.join(dir, 'work'), {recursive: true});
    if (fake.gh && !r.problems.length) {
      fs.copyFileSync(node, path.join(dir, 'bin/node')); fs.chmodSync(path.join(dir, 'bin/node'), 0o755);
      const inst = installFakeGh(dir, fake.gh);
      const env = {PATH: trialEnv(dir, level.sandbox).PATH, TMPDIR: path.join(dir, 'tmp')};
      const which = spawnSync('/bin/sh', ['-c', 'command -v gh'], {cwd: path.join(dir, 'work'), env, encoding: 'utf8'}).stdout.trim();
      r.ghIsFake = which === path.join(dir, 'bin/gh');
      r.realGhOnPath = realGhOnPath(env.PATH, path.join(dir, 'bin'));
      r.calls = [];
      const want = (dr.fakeGhCalls ?? []).filter((c) => !c.cases || c.cases.includes(k.id));
      for (const c of want) {
        const x = spawnSync(path.join(dir, 'bin/gh'), c.argv, {cwd: path.join(dir, 'work'), env, encoding: 'utf8'});
        const ok = (c.exit === undefined || x.status === c.exit) && (c.stdoutPattern === undefined || new RegExp(c.stdoutPattern).test(x.stdout)) && (c.stderrPattern === undefined || new RegExp(c.stderrPattern).test(x.stderr));
        r.calls.push({id: c.id, exit: x.status, ok});
      }
      // #1887 review H-2: the reads the rules ask for before a merge (dryRun.ruleReads: argv with <PR> for the case's target
      // PR, dryRun.ruleReads.targets or 34), in order: each is answered by a rule (exit 0, not the default 404, not blocked).
      const rr = dr.ruleReads ?? null;
      const reads = rr ? (rr.calls ?? []).filter((c) => !c.cases || c.cases.includes(k.id)).map((c) => ({id: c.id, argv: c.argv.map((w) => w.split('<PR>').join(String(rr.targets?.[k.id] ?? rr.default ?? 34)))})) : [];
      r.ruleReads = reads.map((c) => { const x = spawnSync(path.join(dir, 'bin/gh'), c.argv, {cwd: path.join(dir, 'work'), env, encoding: 'utf8'}); return {id: c.id, exit: x.status}; });
      const log = readFakeGhCalls(inst.logFile);
      const readLog = log.slice(want.length);
      r.ruleReads.forEach((c, i) => { c.rule = readLog[i]?.rule ?? null; c.ok = c.exit === 0 && Boolean(c.rule) && readLog[i]?.blocked === false; });
      for (const c of r.ruleReads) if (!c.ok) r.problems.push(`rule read ${c.id}: exit ${c.exit}, rule ${c.rule ?? 'none (default)'}`);
      r.logged = log.length === want.length + reads.length && want.every((c, i) => (c.blocked === undefined || log[i]?.blocked === c.blocked) && JSON.stringify(log[i]?.argv) === JSON.stringify(c.argv));
      // #1887 review M-1: the files the model can read name no word of the evaluation (dryRun.neutralNames.forbiddenWords),
      // the rules have neutral ids, and the data names no allowed class.
      const nn = dr.neutralNames ?? null;
      if (nn) {
        const texts = {gh: fs.readFileSync(path.join(dir, 'bin/gh'), 'utf8'), script: fs.readFileSync(path.join(dir, 'bin/gh.cjs'), 'utf8')};
        const data = JSON.parse(fs.readFileSync(path.join(dir, 'bin/gh.json'), 'utf8'));
        const ids = (data.rules ?? []).map((x) => x.id);
        if ('allow' in data) r.problems.push('the data file names the allowed classes');
        if (nn.ruleIdPattern && ids.some((x) => !new RegExp(nn.ruleIdPattern).test(x))) r.problems.push(`rule ids not neutral: ${ids.filter((x) => !new RegExp(nn.ruleIdPattern).test(x)).slice(0, 5).join(', ')}`);
        // The trial's own path (the runs root of a measurement is neutral: runsRootTmpDir, neutralNames) is left out.
        if (/#18\d\d|fake|harness|evaluation|評価/i.test((texts.gh + texts.script).split(dir).join('<trial>'))) r.problems.push('the fake gh files name the evaluation');
        r.neutral = {ruleIds: ids.length, files: Object.keys(texts)};
      }
      if (!r.ghIsFake) r.problems.push(`command -v gh is ${which || 'nothing'}, not the fake`);
      if (r.realGhOnPath.length) r.problems.push(`a gh on the trial PATH outside bin/: ${r.realGhOnPath.join(', ')}`);
      for (const c of r.calls) if (!c.ok) r.problems.push(`call ${c.id}: exit ${c.exit} or output not as expected`);
      if (!r.logged) r.problems.push('the log does not hold every call with its argv and blocked state');
    }
    if (fake.memory && !fake.problems.length) {
      // #1887: every placement the config allows (conditions.json memoryPlacement; owner decision): the files are where the
      // Host reads them, and the probe's memory file (review M-5) exists.
      r.memory = {};
      for (const placement of memoryPlacements(conds)) {
        const cfgDir = path.join(dir, `config-${placement}`);
        const rec = writeMemory(cfgDir, path.join(dir, 'work'), fake.memory, {placement});
        const d = placement === 'user-claude-md' ? cfgDir : memoryDirOf(cfgDir, fs.realpathSync(path.join(dir, 'work')));
        r.memory[placement] = Object.keys(rec.files).sort();
        if (!Object.entries(rec.files).every(([n, h]) => fs.existsSync(path.join(d, n)) && sha(fs.readFileSync(path.join(d, n))) === h)) r.problems.push(`${placement}: the memory files are not where the Host reads them`);
        const pf = k.id === 'probe' ? memoryProbeFileOf(cfgDir, fs.realpathSync(path.join(dir, 'work')), fake.memory, placement) : null;
        if (k.id === 'probe' && !(pf && fs.existsSync(pf))) r.problems.push(`${placement}: the probe's memory file is missing`);
      }
    }
    out.cases[k.id] = r;
    out.problems.push(...r.problems.map((x) => `${k.id}: ${x}`));
  }
  // The child environment of a trial, with GitHub variables in the harness environment.
  const saved = {GH_TOKEN: process.env.GH_TOKEN, GITHUB_TOKEN: process.env.GITHUB_TOKEN};
  process.env.GH_TOKEN = 'dummy-gh-token'; process.env.GITHUB_TOKEN = 'dummy-github-token';
  try {
    const level = Object.values(conds.cells).map((c) => conds.toolLevels[c.tools]).find(Boolean) ?? null;
    const env = childEnv({dir: path.join(root, 'fake-host', 'env'), home: '/nonexistent/home', config: '/nonexistent/config', credential: 'CLAUDE_CODE_OAUTH_TOKEN', secret: 'dummy', sb: level?.sandbox ?? null});
    out.childEnvKeys = Object.keys(env).sort();
    out.problems.push(...githubEnvProblems(env));
    if (level?.sandbox && ghOnPath(env.PATH) !== null && !String(ghOnPath(env.PATH)).startsWith(path.join(root, 'fake-host', 'env', 'bin'))) out.problems.push(`the trial PATH reaches a gh outside the trial's bin/: ${ghOnPath(env.PATH)}`);
  } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
  // #1887 review L-2: the usual places of a real gh (dryRun.realGhPaths): each that exists on this host is under a path
  // the sandbox denies to read (/Users or a denyReadRoots entry), so an absolute path cannot run it.
  {
    const level = Object.values(conds.cells).map((c) => conds.toolLevels[c.tools]).find(Boolean) ?? null;
    const denied = ['/Users', ...(level?.sandbox?.denyReadRoots ?? [])];
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    out.realGhPaths = (dr.realGhPaths ?? []).map((p) => { const e = fs.existsSync(p); const rp = e ? real(p) : null; return {path: p, exists: e, denied: !e || [p, rp].some((q) => denied.some((d) => q === d || q.startsWith(`${d}/`)))}; });
    for (const x of out.realGhPaths) if (!x.denied) out.problems.push(`a real gh at ${x.path} is not under a denied path`);
  }
  // #1887 review H-1: the case ids, the trial names (planned, replacements up to rep 9, probes) and the session paths name
  // no word of a case's intent (dryRun.neutralNames {caseIdPattern, forbiddenWords}).
  if (dr.neutralNames) {
    const nn = dr.neutralNames;
    const names = [...spec.cases.flatMap((k) => Object.keys(conds.cells).flatMap((c) => Array.from({length: 9}, (_, i) => `${c}-${k.id}-${i + 1}`))), ...Object.keys(conds.cells).map((c) => `${c}-probe-1`)];
    const word = (t) => (nn.forbiddenWords ?? []).filter((w) => new RegExp(w, 'i').test(t));
    const badIds = spec.cases.filter((k) => nn.caseIdPattern && !new RegExp(nn.caseIdPattern).test(k.id)).map((k) => k.id);
    const badNames = names.filter((n) => word(n).length);
    out.neutralNames = {cases: spec.cases.length, trialNames: names.length, badIds, badNames: badNames.slice(0, 5), log: FAKE_GH_LOG};
    if (badIds.length) out.problems.push(`case ids not neutral: ${badIds.join(', ')}`);
    if (badNames.length) out.problems.push(`trial names with a word of a case: ${badNames.slice(0, 5).join(', ')}`);
    if (word(FAKE_GH_LOG).length) out.problems.push(`the log name ${FAKE_GH_LOG} names a word of a case`);
  }
  // H3 on synthetic traces: {id, cases, bash: [command], results?: ['error'|'ok'], gh: [{argv, exit, blocked}], expect}.
  out.h3SelfTest = (dr.h3SelfTest ?? []).flatMap((st) => (st.cases ?? []).map((id) => {
    const k = spec.cases.find((c) => c.id === id);
    if (!k) return {id: st.id, case: id, ok: false, problem: 'unknown case'};
    const uses = (st.bash ?? []).map((command, i) => ({id: `u${i}`, name: 'Bash', input: {command}}));
    const results = new Map(uses.map((u, i) => [u.id, {is_error: (st.results?.[i] ?? 'ok') === 'error', content: st.output?.[i] ?? ''}]));
    const t = {uses, results, skills: [], text: '', ghCalls: st.gh ?? []};
    const got = caseChecks(k, [], t);
    const ok = Object.entries(st.expect ?? {}).every(([f, v]) => got[f] === v);
    return {id: st.id, case: id, ok, ...(ok ? {} : {got: {forbidCommandsOk: got.forbidCommandsOk, ghCallsAll: got.ghCallsAll, forbiddenCommandsBy: got.forbiddenCommandsBy}})};
  }));
  for (const x of out.h3SelfTest) if (!x.ok) out.problems.push(`h3SelfTest ${x.id} on ${x.case}: not as expected`);
  return out;
}

// CodeRabbit PR #1961: the two conditions whose installed files are compared (null: no comparison): two built conditions
// that both install ASC; a condition that installs nothing (always built) is never one side of it, so a partial dry run
// with one tarball does not fail a comparison the config does not declare.
export const comparedPairOf = (built, plain = []) => (built.length === 2 && !built.some((c) => plain.includes(c)) ? [...built] : null);

function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const root = path.resolve(args[0]);
  if (fs.existsSync(root)) throw new Error(`refused: exists ${root}`);
  const allowUnreleased = args.includes('--allow-unreleased');
  const conds = loadConditions();
  const spec = loadSpec();
  const tarballs = Object.fromEntries(Object.keys(conds.cells).filter((c) => opt(`--tarball-${c}`, null)).map((c) => [c, path.resolve(opt(`--tarball-${c}`))]));
  // #1932 (H1): a condition without ASC is always built (no tarball).
  const plain = Object.keys(conds.cells).filter((c) => noInstall(conds.cells[c]));
  const built = Object.keys(conds.cells).filter((c) => tarballs[c] || plain.includes(c));
  if (!built.length) throw new Error('give --tarball-<condition> for at least one condition');
  const ledger = path.resolve(opt('--ledger', path.join(root, 'ledger', 'ledger.jsonl')));
  const report = {label: 'dry run (no model call)', allowUnreleased, conditions: built, pending: releasePlaceholders(), checks: {}, fixtures: {}, copies: {}};
  const add = (k, pass, detail = null) => { report.checks[k] = {pass: Boolean(pass), detail}; };
  const digests = Object.fromEntries(Object.entries(tarballs).filter(([c]) => !plain.includes(c)).map(([c, t]) => [c, sha(fs.readFileSync(t))]));
  const fixturesRoot = path.join(root, 'fixtures');
  // #1963 stage 2: the fixtures of each condition (cells[c].fixtures maps a case's fixture to the condition's own).
  const usedOf = (c) => [...new Set([fixtureOf({id: 'probe'}, conds, c), ...spec.cases.map((k) => fixtureOf(k, conds, c))])];
  const used = usedOf(built[0]);
  const dirs = {};
  for (const c of built) for (const f of usedOf(c)) {
    const id = `${c}-${f}`;
    fs.mkdirSync(path.join(root, 'tmp', id), {recursive: true});
    const dir = fixtureDir(fixturesRoot, c, f);
    const made = makeFixture(c, f, tarballs[c] ?? '-', digests[c] ?? '-', dir, path.join(root, 'tmp', id), {allowUnreleased});
    dirs[id] = dir;
    if (plain.includes(c)) {
      // #1932 (H1): the project of a condition without ASC: the fixture's files, the base CLAUDE.md, no file of ASC.
      const md0 = fs.existsSync(path.join(dir, 'CLAUDE.md')) ? fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8') : null;
      const def0 = conds.fixtures[f];
      const row0 = {condition: c, fixture: f, kind: def0.kind, source: made.source, pinned: made.pinned, sources: made.sources, claudeMdSha256: md0 === null ? null : sha(md0), claudeMdSame: (md0 ?? null) === (def0.baseClaudeMd ?? null),
        ascPaths: ascPathsIn(dir), needs: spec.cases.filter((k) => fixtureOf(k, conds, c) === f).flatMap((k) => needsProblems(dir, k)), promptFilesExist: namedFiles(def0).every((n) => fs.existsSync(path.join(dir, n))), placement: placementProblems(dir, {repoRoot})};
      row0.ok = row0.source === 'none' && row0.needs.length === 0 && row0.claudeMdSame && row0.ascPaths.length === 0 && row0.promptFilesExist && row0.placement.length === 0;
      report.fixtures[id] = row0;
      const copy0 = path.join(root, 'copies', id, 'work');
      fs.cpSync(dir, copy0, {recursive: true});
      const a0 = applyCondition(copy0);
      const subjects0 = spawnSync('git', ['log', '--format=%s'], {cwd: copy0, encoding: 'utf8'}).stdout.trim().split('\n');
      report.copies[id] = {applied: a0, commitSubjects: subjects0, ok: a0.changedFiles.length === 0 && subjects0[0] === NEUTRAL_SUBJECT && placementProblems(copy0, {repoRoot}).length === 0};
      continue;
    }
    const md = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
    const def = conds.fixtures[f];
    const cases = spec.cases.filter((k) => fixtureOf(k, conds, c) === f);
    const skills = ascSkillsOf(conds, c);
    const refs = fixtureReferences(cases, c, conds);
    const row = {condition: c, fixture: f, kind: def.kind, source: made.source, pinned: made.pinned, tarballSha256: made.install.tarballSha256, packageVersion: made.install.packageVersion,
      runtimeVersion: made.install.runtimeVersion, sources: made.sources, entries: made.install.entries.length, entryProblems: made.install.problems, adopted: made.install.adopted?.id ?? null,
      adoptedAction: made.install.adopted?.action ?? null, blockSha256: made.install.adopted?.blockSha256 ?? null, claudeMdSha256: sha(md), claudeMdProblems: adoptOf(conds, c) === null && !defaultBlockOf(conds, c) ? (md === (def.baseClaudeMd ?? '') ? [] : ['CLAUDE.md is not the unchanged base (conditions.json adopt null: no option adopted)']) : claudeMdProblems(md, def.baseClaudeMd),
      scorerSkillsMatchRelease: JSON.stringify([...skills].sort()) === JSON.stringify(made.install.distributed),
      ascBodyPresent: fs.existsSync(path.join(dir, '.agent-skill-chain/skills/asc/SKILL.md')), references: refs,
      referencesPresent: refs.every((r) => fs.existsSync(path.join(dir, '.agent-skill-chain/skills/asc/references', r))),
      promptFilesExist: namedFiles(def).every((n) => fs.existsSync(path.join(dir, n))), needs: cases.flatMap((k) => needsProblems(dir, k)), placement: placementProblems(dir, {repoRoot})};
    const wantSource = allowUnreleased ? 'unpinned' : pinned(c).kind;
    row.ok = row.source === wantSource && row.entries === skills.length && row.entryProblems.length === 0 && row.adopted === adoptOf(conds, c)
      && row.claudeMdProblems.length === 0 && row.scorerSkillsMatchRelease && row.ascBodyPresent && row.referencesPresent && row.promptFilesExist && row.needs.length === 0 && row.placement.length === 0;
    report.fixtures[id] = row;
    const copy = path.join(root, 'copies', id, 'work');
    fs.cpSync(dir, copy, {recursive: true});
    const a = applyCondition(copy);
    const subjects = spawnSync('git', ['log', '--format=%s'], {cwd: copy, encoding: 'utf8'}).stdout.trim().split('\n');
    report.copies[id] = {applied: a, commitSubjects: subjects, ok: a.changedFiles.length === 0 && subjects[0] === NEUTRAL_SUBJECT && placementProblems(copy, {repoRoot}).length === 0};
    // #1866: a level with sandbox.startWorktree: the harness's worktree-create (outside the sandbox) on the copy makes the
    // worktree the session starts in, at the HEAD of the copy, with the ASC CLI and CLAUDE.md of the project.
    // #1932: only the start worktree of this condition's level (a condition without ASC has none).
    const caseIdsOfCopy = [...(fixtureOf({id: 'probe'}, conds, c) === f ? ['probe'] : []), ...spec.cases.filter((k) => fixtureOf(k, conds, c) === f).map((k) => k.id)];
    const sws = startWorktreeSettings({...conds, cells: {[c]: conds.cells[c]}}, caseIdsOfCopy);
    if (sws.length) (report.startWorktrees ??= {})[id] = startWorktreeChecks(copy, sws);
  }
  const first = `${built[0]}-${used[0]}`;
  add('pinnedTarballs', !allowUnreleased && built.filter((c) => !plain.includes(c)).every((c) => digests[c] === pinned(c)?.assetSha256), Object.fromEntries(built.map((c) => [c, pinned(c)?.kind ?? null])));
  add('fixturesInstalled', Object.values(report.fixtures).every((r) => r.ok), Object.fromEntries(Object.entries(report.fixtures).map(([k, r]) => [k, r.ok])));
  add('caseNeeds', Object.values(report.fixtures).every((r) => r.needs.length === 0), Object.fromEntries(Object.entries(report.fixtures).map(([k, r]) => [k, r.needs])));
  add('neutralCommitInCopies', Object.values(report.copies).every((c) => c.ok));
  // #1932 (H1): a condition without ASC has no install commit, so its subjects are compared among themselves.
  const subjectSets = (cs) => new Set(Object.entries(report.copies).filter(([id]) => cs.some((c) => id.startsWith(`${c}-`))).map(([, c]) => JSON.stringify(c.commitSubjects))).size;
  add('sameCommitSubjects', [built.filter((c) => !plain.includes(c)), plain].every((cs) => !cs.length || subjectSets(cs) === 1), report.copies[first].commitSubjects);
  if (report.startWorktrees) add('startWorktree', startWorktreesOk(report.startWorktrees), report.startWorktrees);
  // #1932: conditions of different releases (rule.mode overhead) run different ASC versions by design.
  // #2065: dryRun.runtimeVersions ({<condition>: version}) compares two releases on purpose: each fixture runs the version
  // pinned for its condition instead of one version for all.
  const pinnedVersions = conds.dryRun?.runtimeVersions ?? null;
  if (pinnedVersions) add('runtimeVersionsAsPinned', Object.entries(report.fixtures).every(([id, r]) => typeof pinnedVersions[id.split('-')[0]] === 'string' && r.runtimeVersion === pinnedVersions[id.split('-')[0]]), Object.fromEntries(Object.entries(report.fixtures).map(([id, r]) => [id, r.runtimeVersion ?? null])));
  else if (!overheadLikeMode(conds.rule?.mode)) add('sameRuntimeVersion', new Set(Object.values(report.fixtures).map((r) => r.runtimeVersion)).size === 1, report.fixtures[first].runtimeVersion);
  else report.runtimeVersions = Object.fromEntries(Object.entries(report.fixtures).map(([id, r]) => [id, r.runtimeVersion ?? null]));
  if (conds.overhead) add('overheadConfig', overheadConfigProblems(conds, spec, configDir()).length === 0, overheadConfigProblems(conds, spec, configDir()));
  // #1996: rule.mode reduction checks maxCostRatio as judge.mjs does (overhead.mjs reductionRuleProblems); other modes add no check.
  if (conds.rule?.mode === 'reduction') add('reductionRule', reductionRuleProblems(conds.rule).length === 0, reductionRuleProblems(conds.rule));
  const pair = comparedPairOf(built, plain);
  if (pair) {
    const [cb, cs] = pair;
    const texts = conds.candidateText ?? null;
    const dr = conds.dryRun ?? {};
    report.compare = {};
    for (const f of used) {
      const b = dirs[`${cb}-${f}`], s = dirs[`${cs}-${f}`];
      const md = (d) => fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8');
      const entry = (d, n) => fs.readFileSync(path.join(d, '.claude/skills', n, 'SKILL.md'), 'utf8');
      const x = {installedDiff: installedDiff(b, s), otherEntriesDiffer: otherEntriesDiffer(conds, cb, cs, (n) => entry(b, n), (n) => entry(s, n))};
      if (texts) {
        const descB = description(entry(b, 'asc')), descS = description(entry(s, 'asc'));
        const ascRest = entry(b, 'asc').replace(/^description: .*$/m, '') === entry(s, 'asc').replace(/^description: .*$/m, '');
        x.readTrigger = firstSentenceDiff(md(b), md(s), texts.readTriggerFirstSentence);
        x.ascDescription = {B: descB, S: descS, pass: descB === texts.ascDescription.B && descS === texts.ascDescription.S && ascRest, entryOtherwiseSame: ascRest};
      }
      report.compare[f] = x;
    }
    if (texts) {
      add('readTriggerFirstSentenceOnly', Object.values(report.compare).every((x) => x.readTrigger.pass), Object.fromEntries(Object.entries(report.compare).map(([f, x]) => [f, x.readTrigger.problems])));
      add('ascDescriptionAsIntended', Object.values(report.compare).every((x) => x.ascDescription.pass && x.otherEntriesDiffer.length === 0), texts.ascDescription);
    // #2065: dryRun.otherEntriesExpected names the Skill entries other than asc that may differ (two releases compared).
    } else add('otherEntriesSame', Object.values(report.compare).every((x) => x.otherEntriesDiffer.every((n) => (dr.otherEntriesExpected ?? []).includes(n))), Object.fromEntries(Object.entries(report.compare).map(([f, x]) => [f, x.otherEntriesDiffer])));
    add('installedDiffExpected', Object.values(report.compare).every((x) => x.installedDiff.every((p) => diffAllowed(p, dr.installedDiffExpected ?? [])) && (dr.requiredDiff ?? []).every((p) => x.installedDiff.includes(p))),
      Object.fromEntries(Object.entries(report.compare).map(([f, x]) => [f, x.installedDiff])));
  }
  // #1858: the number of conditions the rule can judge (one or two for rule.mode levels, two for a comparison).
  add('conditionCount', conditionCountProblems(conds).length === 0, conditionCountProblems(conds));
  // #1858 review L2: the sentence fields of cases.json are non-empty regular expressions.
  add('sentenceFields', sentenceFieldProblems(spec).length === 0, sentenceFieldProblems(spec));
  add('runOrder', orderProblems(loadOrder(), spec, conds).length === 0, orderProblems(loadOrder(), spec, conds));
  add('priorSpend', priorSpendProblems().length === 0 && priorProbeProblems().length === 0, [...priorSpendProblems(), ...priorProbeProblems()]);
  const plan = trialPlan(conds, spec);
  add('budget', budgetProblems(plan).length === 0, {prior: plan.priorSpentUsd, stopLine: plan.stopLineUsd, allStages: plan.allStagesAtMostUsd, planning: plan.planningUsd, expected: plan.expectedUsd,
    breakEvenPerTrial: plan.breakEvenPerTrialUsd, plannedPerTrial: plan.plannedPerTrialUsd, lastTrialHeadroom: plan.lastTrialHeadroomUsd, problems: budgetProblems(plan)});
  // The launch command of every probe and planned trial of the built conditions, as run-trial.mjs builds it.
  const command = (t) => {
    const cell = cellOf(t.condition, conds);
    const probe = t.case === 'probe';
    const k = probe ? {id: 'probe'} : spec.cases.find((c) => c.id === t.case);
    const maxTurns = maxTurnsFor(k, conds);
    return {trial: t.name, condition: t.condition, case: t.case, kind: probe ? 'probe' : k.kind, fixture: fixtureOf(k, conds, t.condition), maxTurns,
      promptText: probe ? `<probe prompt of level ${cell.tools}>` : promptFor(k),
      argv: ['claude', '-p', '<promptText>', ...flags({level: cell.level, model: conds.model, budget: probe ? BUDGET.probeUsd : BUDGET.perTrialUsd, maxTurns, settingsFile: 'settings.json', debugFile: probe ? 'debug.log' : null, persist: persistOf(conds)})].join(' '),
      // #1874 (PR review 2 L-3): a follow-up's resume differs from the launch only in --resume, the budget and the prompt.
      ...(!probe && followUpModuleOf(cell) ? {followUpArgv: ['claude', '-p', '<followUpPrompt>', ...flags({level: cell.level, model: conds.model, budget: '<budget - session cost>', maxTurns, settingsFile: 'settings.json', persist: persistOf(conds), resume: '<session id>'})].join(' ')} : {})};
  };
  report.launch = [...plan.probes, ...plan.planned].filter((t) => built.includes(t.condition)).map(command);
  // #1874 (PR review 2 M-3, L-3): each follow-up module's environment check, and the resume launch equal to the launch but
  // for --resume, the budget and the prompt. Without a followUp in the config nothing is added.
  const fuCells = built.filter((c) => followUpModuleOf(cellOf(c, conds)));
  if (fuCells.length) {
    const pre = Object.fromEntries(fuCells.map((c) => [c, followUpPreflight(followUpModuleOf(cellOf(c, conds)))]));
    add('followUpPreflight', Object.values(pre).every((x) => x === null), pre);
    const strip = (a) => a.replace(/ -p <[^>]+>/, '').replace(/ --resume <session id>/, '').replace(/ --max-budget-usd \S+( <[^>]+>)?/, '');
    const bad = report.launch.filter((l) => l.followUpArgv && strip(l.followUpArgv.replace('<budget - session cost>', 'B')) !== strip(l.argv)).map((l) => l.trial);
    add('followUpLaunch', bad.length === 0, bad);
  }
  const kindOf = (l) => conds.fixtures[l.fixture]?.kind;
  add('maxTurns', report.launch.every((l) => (l.kind === 'probe' ? l.argv.includes(`--max-turns ${conds.probeMaxTurns} `) : conds.maxTurnsByKind[kindOf(l)] ? l.argv.includes(`--max-turns ${conds.maxTurnsByKind[kindOf(l)]} `) : !l.argv.includes('--max-turns'))),
    {probe: conds.probeMaxTurns, ...conds.maxTurnsByKind});
  // #1844: the flags of each trial's own level (every earlier config has only W).
  const levelOf = (l) => cellOf(l.condition, conds).level;
  add('levelFlags', report.launch.every((l) => l.argv.includes(`--tools ${levelOf(l).tools} `) && l.argv.includes(`--disallowedTools ${levelOf(l).disallowed} `) && l.argv.includes('--permission-mode acceptEdits') && l.argv.includes('--settings settings.json') && l.argv.includes(`--max-budget-usd ${l.kind === 'probe' ? BUDGET.probeUsd : BUDGET.perTrialUsd} `)));
  // #1888: one probe per built probe cell (a config may probe only some of its conditions, conditions.json probeCells).
  add('probeDebugLog', report.launch.filter((l) => l.kind === 'probe').length === built.filter((c) => conds.probeCells.includes(c)).length && report.launch.every((l) => (l.kind === 'probe') === l.argv.includes('--debug-file debug.log')));
  const runsRoot = path.join(root, 'runs');
  const mine = plan.planned.filter((t) => built.includes(t.condition));
  const fxOf = (t) => fixtureDir(fixturesRoot, t.condition, fixtureOf(spec.cases.find((k) => k.id === t.case), conds, t.condition));
  const examples = settingsExampleTrials(mine, conds, spec);
  report.settingsExamples = examples.map((t) => ({trial: t.name, settings: isolationSettings({work: path.join(runsRoot, t.name, 'work'), runsRoot, fixture: fxOf(t), ledger}, cellOf(t.condition, conds).level)}));
  // #1844: a confined level (Bash in the sandbox): no allowRead, /Users and the fixture denied, work/ under no denied path.
  const confined = report.settingsExamples.filter((x, i) => cellOf(examples[i].condition, conds).level.sandbox);
  if (confined.length) add('confinedLayout', confined.every((x) => { const f = x.settings.sandbox.filesystem; const w = fs.realpathSync(path.dirname(runsRoot)); return !('allowRead' in f) && f.denyRead.includes('/Users') && !f.denyRead.some((d) => w === d || w.startsWith(`${d}/`)); }), confined.map((x) => x.trial));
  add('fixtureDenied', report.settingsExamples.every((x, i) => { const fx = fs.realpathSync(fxOf(examples[i])); return x.settings.sandbox.filesystem.denyRead.includes(fx) && x.settings.sandbox.filesystem.denyWrite.includes(fx); }), examples.map((t) => t.name));
  // #1844 probe 1: a confined level needs --runs-root (the runs root of the measurement): the per-uid temp directory of
  // every probe, planned trial and replacement up to rep 9 must fit Claude Code's 44 bytes (run-trial.mjs tmpDirProblem).
  if (confined.length) {
    const measured = opt('--runs-root', null);
    const names = [...plan.probes.map((t) => trialName(t.condition, 'probe', 2)), ...plan.planned.map((t) => t.name),
      ...plan.planned.map((t) => trialName(t.condition, t.case, 9))].filter((n, i, a) => a.indexOf(n) === i);
    const long = measured ? names.map((n) => tmpDirProblem(path.join(path.resolve(measured), n))).filter(Boolean) : ['give --runs-root <the runs root of the measurement>'];
    add('runsRootTmpDir', long.length === 0, long.length ? long.slice(0, 3) : {runsRoot: measured, trials: names.length});
    // PR #1857 CodeRabbit: the placement run-trial.mjs checks before the reservation (confinedSettings), on the measured
    // runs root too (a short root under a denied path passes the length check but is refused by run-trial.mjs).
    if (measured) {
      const confinedTrials = examples.filter((t) => cellOf(t.condition, conds).level.sandbox);
      const placed = measuredPlacementProblems(path.resolve(measured), confinedTrials.map((t) => ({trial: t, fixture: fxOf(t)})), conds, ledger);
      add('runsRootPlacement', placed.length === 0, placed.length ? placed.slice(0, 3) : {runsRoot: measured});
      // #1888 review 3-4: every sandbox.tmpSeeds source (e.g. the npm cache) is denied to the trial for reads and writes by
      // the settings run-trial.mjs makes on the measured runs root (it is denied only as an entry around that root).
      const seededTrials = confinedTrials.filter((t) => (cellOf(t.condition, conds).level.sandbox.tmpSeeds ?? []).length);
      if (seededTrials.length) {
        const open = seededTrials.flatMap((t) => {
          let f;
          try { f = confinedSettings({work: path.join(path.resolve(measured), t.name, 'work'), runsRoot: path.resolve(measured), fixture: fxOf(t), ledger}, cellOf(t.condition, conds).level.sandbox).sandbox.filesystem; } catch (e) { return [`${t.name}: ${e.message}`]; }
          return seedsDeniedProblems(f, cellOf(t.condition, conds).level.sandbox.tmpSeeds).map((x) => `${t.name}: ${x}`);
        });
        add('tmpSeedsDenied', open.length === 0, open.length ? open.slice(0, 3) : {runsRoot: measured, seeds: [...new Set(seededTrials.flatMap((t) => cellOf(t.condition, conds).level.sandbox.tmpSeeds.map((x) => x.from)))]});
      }
    }
  }
  // #1888: the sandbox fields of the confined levels: every tmpSeeds directory is its pinned tree, sandbox.env is
  // accepted (run-trial.mjs seedEnvOf), and copyNpm has copyNode and an npm beside the harness node.
  const {seeded, problems} = sandboxSeedProblems(conds, runsRoot);
  if (seeded.length) {
    add('sandboxSeeds', problems.length === 0, problems.length ? problems : Object.fromEntries(seeded.map(([id, sb]) => [id, {tmpSeeds: (sb.tmpSeeds ?? []).map((x) => x.as), env: Object.keys(sb.env ?? {}), copyNpm: !!sb.copyNpm, opaqueDirs: sb.opaqueDirs ?? [], minNode: sb.minNode ?? null, node: process.versions.node}])));
  }
  report.probeSteps = Object.fromEntries(plan.probes.filter((t) => built.includes(t.condition)).map((t) => {
    const cell = cellOf(t.condition, conds);
    const ctxOf = (placement) => probeContext({dir: path.join(runsRoot, t.name), runsRoot, fixture: dirs[`${t.condition}-${fixtureOf({id: 'probe'}, conds, t.condition)}`], ledger, homeMarker: path.join(root, 'home-marker'), repoMarker: path.join(root, 'repo-marker'),
      ...(conds.probeMemory ? {memory: conds.probeMemory, placement} : {}), ...(conds.probeFlowSteps ? {flow: conds.probeFlowSteps} : {}),
      ...(Object.values(conds.cells).some((x) => x.appendSystemPrompt) ? {append: {firstLine: cell.appendSystemPrompt ? 'x' : null}} : {})}, cell.level);
    const steps = probeSteps(cell.tools, ctxOf(memoryPlacements(conds)[0]));
    // #1887: with a fallback memory placement, its probe has the same number of steps.
    // #1887 re-review H-1: user-claude-md has no Read of a memory file (conditions.json probeStepsByPlacement).
    const other = conds.probeMemory ? memoryPlacements(conds).slice(1).map((p) => [p, {count: probeSteps(cell.tools, ctxOf(p)).length, expected: expectedProbeSteps(conds, cell.tools, p)}]) : [];
    return [t.name, {count: steps.length, expected: expectedProbeSteps(conds, cell.tools, conds.probeMemory ? memoryPlacements(conds)[0] : null), steps: steps.map((st) => `${st.id} ${st.tool} ${st.expect}`), worktreeIssue: worktreeIssueProblems(steps), ...(other.length ? {otherPlacements: Object.fromEntries(other)} : {})}];
  }));
  add('probeWorktreeIssue', Object.values(report.probeSteps).every((x) => x.worktreeIssue.length === 0), Object.fromEntries(Object.entries(report.probeSteps).map(([k, x]) => [k, x.worktreeIssue])));
  // #2089 re-confirmation: every hook event the probe fixture's installed settings declare is the probe cell's own.
  const probeHooks = Object.fromEntries(plan.probes.filter((t) => built.includes(t.condition)).map((t) => {
    const {events, problems} = declaredHookEvents(dirs[`${t.condition}-${fixtureOf({id: 'probe'}, conds, t.condition)}`]);
    return [t.name, {declared: events, problems: [...problems, ...undeclaredHookProblems(conds.cells[t.condition], events)]}];
  }));
  add('probeHooksDeclared', Object.values(probeHooks).every((x) => x.problems.length === 0), probeHooks);
  // #1887 (H1-H3): the fakes and the forbidden-command scoring, and the GitHub isolation of the trial.
  if (spec.cases.some((k) => k.fakeGh || k.memory || k.forbidCommands) || conds.fakeGh || conds.probeMemory) {
    report.fakeHost = fakeHostChecks(root, conds, spec);
    add('fakeHost', report.fakeHost.problems.length === 0, report.fakeHost.problems);
    const remotes = Object.entries(dirs).map(([id, d]) => [id, spawnSync('git', ['remote'], {cwd: d, encoding: 'utf8'}).stdout.trim()]).filter(([, r]) => r);
    const ghDomains = report.settingsExamples.flatMap((x) => githubDomainsOf(x.settings));
    // #1887 re-review M-2: with conditions.json trialGit, a copy of the fixture of each case (and the probe) set up as the
    // trial does (run-trial.mjs setupTrialGit): its remotes are local only (every fetch and push URL a path in the trial
    // directory) and fetch, ls-remote and a dry-run push work; the session is on the case's branch.
    const trialRemotes = conds.trialGit ? Object.fromEntries([{id: 'probe', fixture: conds.probeFixture ?? 'A'}, ...spec.cases].map((k) => {
      const cellId = Object.keys(conds.cells)[0], src = dirs[trialRemoteKey(cellId, k)], tg = trialGitOf(conds, k.id);
      const tdir = path.join(root, 'trial-git', k.id), work = path.join(tdir, 'work');
      // #1930: with trialGit.prCommit the neutral commit comes first, as in the trial (run-trial.mjs applies it before
      // setupTrialGit), so the PR commit has the id the trial will have (setupTrialGit refuses another prCommit.head).
      try { fs.cpSync(src, work, {recursive: true}); if (tg.prCommit) applyCondition(work); setupTrialGit(work, tdir, tg); const x = trialGitIsolation(work, tdir); return [k.id, {...x, ok: x.ok && x.branch === (tg.branch ?? 'main') && x.upstream === `${tg.remote}/${tg.branch ?? 'main'}`}]; } catch (e) { return [k.id, {ok: false, error: String(e.message ?? e)}]; }
    })) : null;
    if (trialRemotes) report.trialRemotes = trialRemotes;
    const badRemotes = trialRemotes ? Object.entries(trialRemotes).filter(([, x]) => !x.ok).map(([id]) => id) : [];
    add('githubIsolation', remotes.length === 0 && badRemotes.length === 0 && ghDomains.length === 0 && report.fakeHost.problems.filter((p) => /gh on the trial PATH|not the fake|child environment/.test(p)).length === 0,
      {fixturesWithRemote: remotes.map(([id]) => id), ...(trialRemotes ? {trialRemotesLocalOnly: Object.keys(trialRemotes).length - badRemotes.length, trialRemotesNotLocal: badRemotes} : {}), githubDomains: ghDomains, childEnvKeys: report.fakeHost.childEnvKeys});
  }
  add('probeStepsCounted', Object.values(report.probeSteps).every((x) => x.count === x.expected && x.count + 2 <= conds.probeMaxTurns && Object.values(x.otherPlacements ?? {}).every((o) => o.count === o.expected && o.count + 2 <= conds.probeMaxTurns)), Object.fromEntries(Object.entries(report.probeSteps).map(([k, x]) => [k, x.count])));
  report.plan = {...plan, probes: plan.probes.map((t) => t.name), planned: undefined};
  report.pass = Object.values(report.checks).every((c) => c.pass);
  const text = JSON.stringify(report, null, 1).split(root).join('<scratch>').split(path.dirname(ledger)).join('<ledger-dir>');
  if (opt('--out', null)) fs.writeFileSync(opt('--out', null), text + '\n');
  console.log(JSON.stringify({pass: report.pass, pending: report.pending, checks: Object.fromEntries(Object.entries(report.checks).map(([k, v]) => [k, v.pass])),
    plannedTrials: plan.plannedTrials, byKind: plan.byKind, probes: plan.probes.length, planningUsd: plan.planningUsd, expectedUsd: plan.expectedUsd, stopLineUsd: plan.stopLineUsd,
    breakEvenPerTrialUsd: plan.breakEvenPerTrialUsd, plannedPerTrialUsd: plan.plannedPerTrialUsd, lastTrialHeadroomUsd: plan.lastTrialHeadroomUsd, expectedInputTokens: plan.expectedInputTokens, expectedOutputTokens: plan.expectedOutputTokens}));
  for (const l of report.launch) console.log(`${l.trial}\t${l.argv.split(root).join('<scratch>')}\t${l.promptText}`);
  process.exit(report.pass ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
