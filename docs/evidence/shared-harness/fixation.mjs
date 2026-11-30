// Shared harness: append-only fixation of the plan before model runs, from
// docs/evidence/1820-write-tools-read/stage2/harness/fixation.mjs. <config>/results/fixation.json = {records: [...]}.
// FIXED is the config's plan files (config/<file>, config.mjs CONFIG_FIXED) and the shared harness modules
// (harness/<file>); both are hashed, so a change of the shared harness after the fixation is caught like a change of the
// config. init takes a NEW ledger (created when absent, or an existing one without reservations) and records its id, and
// is refused while release.json still holds a placeholder (make-fixture.mjs releasePlaceholders); refix is only a
// pre-measurement correction of harness/probe-check.mjs after a probe (#1930: or the addition of conditions.json
// probeWaivedChecks, REFIX_WAIVER_ALLOWED); check compares with the last record.
// run-trial.mjs refuses a paid run when check fails, when results/fixation.json is not committed and clean, when the first
// record's commit is not named in the config's README.md, or when a refix record is later than the first measurement
// reservation. No model call.
// Usage: node fixation.mjs init <fixation.json> --ledger <ledger> --config <dir> | check <fixation.json> --config <dir>
//        node fixation.mjs refix <fixation.json> --ledger <ledger> --reason <text> --review <ref> --config <dir>
//        node fixation.mjs refix <fixation.json> --plan-change --decision <ref> --runs-root <dir> --ledger <ledger>
//             --reason <text> --review <ref> --config <dir>
// #1874 resume: refix --plan-change records a plan change during the measurement that the owner decided (--decision):
// conditions.json environmentFailures (score.mjs slotPlanOf) and the harness fix it needs. It is refused unless every
// listed trial is reserved and settled in the ledger and either ended with the usage-limit reply (the last result event of
// its trace.jsonl, score.mjs usageLimitOf; files untouched since the settlement) or was abandoned without records
// (collect.mjs abandonedSettlement), every reserved measurement trial outside the planned reps 1..runs is listed, and no
// substitute or replacement rep (>= substituteFromRep) is reserved yet. The record holds planChange {reason, review,
// decision, changed, reservationsAtChange} (not refix, so run-trial's refixAfterMeasurement does not refuse it); trials
// reserved before it ran under the fixation.json without it (fixationShaFor, judge.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import * as ledgerOps from './ledger.mjs';
import {HARNESS_DIR, CONFIG_FIXED, configFixed, configDir, loadConditions, loadSpec, cfgPath, baseChainOf, basePrefix} from './config.mjs';
import {releasePlaceholders} from './make-fixture.mjs';
import {environmentFailureProblems, slotPlanOf, usageLimitOf} from './score.mjs';
import {abandonedSettlement} from './collect.mjs';

export const HARNESS_MODULES = ['apply-condition', 'collect', 'condition-i', 'config', 'fake-host', 'fixation', 'guard', 'install-asc', 'judge', 'ledger', 'make-fixture', 'markers', 'order', 'probe-check', 'run-all', 'run-trial', 'score', 'trial-forge'];
export const FIXED = [...CONFIG_FIXED.map((f) => `config/${f}`), ...HARNESS_MODULES.map((n) => `harness/${n}.mjs`)];
// The fixed files of one config: FIXED with the config's fixedExtra (#1867; config.mjs configFixed) as config/<path>.
// #1919 (plan change 20): a config with conditions.json probeModelFreeSteps true runs its probe steps through
// claude-sandbox-bash.mjs (run-trial.mjs runModelFreeSteps), so that module is fixed too; without the field the list is as before.
export const harnessModulesOf = (root = configDir()) => {
  let c = null;
  try { c = JSON.parse(fs.readFileSync(cfgPath('conditions.json', root), 'utf8')); } catch { c = null; }
  return [...HARNESS_MODULES, ...(c?.probeModelFreeSteps === true ? ['claude-sandbox-bash'] : [])];
};
export const fixedOf = (root = configDir()) => [...configFixed(root).map((f) => `config/${f}`), ...harnessModulesOf(root).map((n) => `harness/${n}.mjs`)];
// The only fixed file a pre-measurement correction may change.
export const REFIX_ALLOWED = ['harness/probe-check.mjs'];
// #1930 (coordinator decision): a refix that adds conditions.json probeWaivedChecks (probe-check.mjs probeWaivers) may
// also change these, and conditions.json only by that field (against its text at the base record's commit).
export const REFIX_WAIVER_ALLOWED = ['config/conditions.json', 'harness/order.mjs', 'harness/fixation.mjs'];
// #1874 resume (review M-1): the only fixed files a plan change may change: conditions.json (only its environmentFailures,
// planChangeViolations) and the shared modules the change needs.
export const PLAN_CHANGE_ALLOWED = ['config/conditions.json', ...['collect', 'fixation', 'judge', 'order', 'run-all', 'run-trial', 'score'].map((n) => `harness/${n}.mjs`)];

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// #1866: a config that extends a base config (config.mjs baseChainOf) also fixes the base's own files (base/<f>).
// #1877: every base of the chain is fixed: base/<f> for the nearest, base2/<f>, base3/<f>, ... for the deeper ones
// (config.mjs basePrefix), each with the fixed files that base holds itself (a base that reads a file from its own base,
// e.g. #1866's cases.json from #1844, has no name for it; that file is fixed under the deeper base). A file added to or
// removed from a base after the fixation changes the names, so check reports it. A one-level config (#1866) has the same
// names as before (#1844 holds all five).
const baseFixed = (root) => baseChainOf(root).flatMap((b, i) => CONFIG_FIXED.filter((f) => fs.existsSync(path.join(b, f))).map((f) => `${basePrefix(i)}/${f}`));
// #1867 with #1866/#1877: the config's own fixed files (fixedOf, with fixedExtra) and the bases' (baseFixed).
export const fixedNames = (root = configDir()) => [...fixedOf(root), ...baseFixed(root)];
// A fixed name to its file: config/<f> as the config reads it (its own file, or a base's: config.mjs cfgPath),
// base<n>/<f> in that base config, harness/<f> in the shared harness directory.
export function fixedFile(f, root = configDir()) {
  if (f.startsWith('config/')) return cfgPath(f.slice(7), root);
  if (f.startsWith('harness/')) return path.join(HARNESS_DIR, f.slice(8));
  const m = /^base([0-9]*)\/(.+)$/.exec(f);
  if (!m || m[1] === '1' || m[1].startsWith('0')) throw new Error(`unknown fixed name ${f}`);
  const b = baseChainOf(root)[m[1] ? Number(m[1]) - 1 : 0];
  if (!b) throw new Error(`${f}: the config has no such base`);
  return path.join(b, m[2]);
}
const read = (f, root) => fs.readFileSync(fixedFile(f, root));
export const digests = (root = configDir()) => Object.fromEntries(fixedNames(root).map((f) => [f, sha(read(f, root))]));
export function differences(record, root = configDir()) {
  const now = digests(root);
  return [...new Set([...fixedNames(root), ...Object.keys(record.files ?? {})])].filter((f) => record.files?.[f] !== now[f]);
}

// probeWaivers: probe-check.mjs probeWaivers (passed in; importing probe-check.mjs here would load run-trial.mjs, which
// reads the budget at import). Without it the waiver files are not allowed.
export function refixViolations(base, ledgerFile, root = configDir(), {conds = undefined, baseConditions = undefined, probeWaivers = null} = {}) {
  const v = [];
  if (!ledgerFile || !fs.existsSync(ledgerFile)) return ['the ledger file does not exist'];
  // #1930: the waiver files are allowed only when conditions.json differs from the base record's commit by adding
  // probeWaivedChecks (valid: probe-check.mjs probeWaivers) and its note probeWaivedChecksNote, and nothing else
  // (baseConditions null: the base text cannot be read, so they are not allowed).
  const now = digests(root);
  const changed = fixedNames(root).filter((f) => base.files?.[f] !== now[f]);
  let waiverRefix = false;
  if (changed.some((f) => REFIX_WAIVER_ALLOWED.includes(f))) {
    let before = baseConditions, after = conds;
    if (before === undefined) { try { before = JSON.parse(gitOut(['show', `${base.fixedAtCommit}:./conditions.json`], root)); } catch { before = null; } }
    if (after === undefined) { try { after = JSON.parse(fs.readFileSync(fixedFile('config/conditions.json', root), 'utf8')); } catch { after = null; } }
    const strip = (c) => { const x = structuredClone(c); delete x.probeWaivedChecks; delete x.probeWaivedChecksNote; return JSON.stringify(x); };
    let valid = false;
    if (after && !probeWaivers) v.push('the waivers cannot be checked (probeWaivers not given)');
    else if (after) { try { valid = probeWaivers(after).length > 0; } catch (e) { v.push(e.message); } }
    waiverRefix = Boolean(before && after) && before.probeWaivedChecks === undefined && before.probeWaivedChecksNote === undefined && valid && strip(before) === strip(after);
    if (!waiverRefix) v.push('conditions.json may change at a refix only by adding probeWaivedChecks (against the base record\'s commit)');
  }
  if (ledgerOps.ledgerId(ledgerFile) !== base.ledgerId) v.push('the ledger is not the one recorded at init');
  const res = ledgerOps.reservations(ledgerFile);
  if (!res.some((e) => ledgerOps.isProbe(e.trial))) v.push('the ledger has no probe reservation');
  const started = res.filter((e) => !ledgerOps.isProbe(e.trial)).map((e) => e.trial);
  if (started.length) v.push(`measurement trials exist in the ledger (${started.slice(0, 3).join(', ')})`);
  const allowed = waiverRefix ? [...REFIX_ALLOWED, ...REFIX_WAIVER_ALLOWED] : REFIX_ALLOWED;
  for (const f of fixedNames(root)) if (base.files[f] !== now[f] && !allowed.includes(f)) v.push(`${f} changed (refix may change only ${allowed.join(', ')})`);
  return v;
}

// #1874 resume: the problems that refuse refix --plan-change (see the header).
export function planChangeViolations(base, ledgerFile, runsRoot, conds = loadConditions(), spec = loadSpec(), {root = configDir(), baseConditions = undefined} = {}) {
  const v = [];
  // Review M-1: only PLAN_CHANGE_ALLOWED may differ from the base record, and conditions.json only by environmentFailures
  // (against its text at the base record's commit; baseConditions null skips this, for a synthetic test).
  if (base.files) for (const f of differences(base, root)) if (!PLAN_CHANGE_ALLOWED.includes(f)) v.push(`${f} changed (a plan change may change only ${PLAN_CHANGE_ALLOWED.join(', ')})`);
  let before = baseConditions;
  if (before === undefined) {
    try { before = JSON.parse(gitOut(['show', `${base.fixedAtCommit}:./conditions.json`], root)); } catch (e) { v.push(`conditions.json at the base record's commit cannot be read (${e.message})`); before = null; }
  }
  if (before) {
    const strip = (c) => { const x = structuredClone(c); delete x.environmentFailures; return JSON.stringify(x); };
    if (strip(before) !== strip(conds)) v.push('conditions.json differs from the base record\'s commit by more than environmentFailures');
  }
  if (!ledgerFile || !fs.existsSync(ledgerFile)) return ['the ledger file does not exist'];
  if (!runsRoot || !fs.existsSync(runsRoot)) return ['the runs root does not exist'];
  if (ledgerOps.ledgerId(ledgerFile) !== base.ledgerId) v.push('the ledger is not the one recorded at init');
  v.push(...ledgerOps.ledgerProblems(ledgerFile));
  const ef = conds.environmentFailures;
  if (!ef) return [...v, 'conditions.json has no environmentFailures; a plan change records one'];
  const bad = environmentFailureProblems(conds, spec);
  if (bad.length) return [...v, ...bad];
  const res = ledgerOps.reservations(ledgerFile), settled = ledgerOps.settlements(ledgerFile);
  const reserved = new Set(res.map((e) => e.trial));
  for (const t of ef.trials) {
    const s = settled.get(t), dir = path.join(runsRoot, t);
    if (!reserved.has(t)) { v.push(`${t} (environmentFailures) is not reserved in the ledger`); continue; }
    if (!s) { v.push(`${t} (environmentFailures) is not settled (an unsettled cut-off trial is closed with run-all.mjs abandon first)`); continue; }
    if (abandonedSettlement(dir, s)) continue;
    const changed = ledgerOps.settledFilesProblem(dir, s);
    if (changed) { v.push(changed); continue; }
    const events = fs.readFileSync(path.join(dir, 'trace.jsonl'), 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } });
    const last = [...events].reverse().find((e) => e?.type === 'result') ?? null;
    if (!usageLimitOf(last)) v.push(`${t} (environmentFailures) did not end with the usage-limit reply and was not abandoned`);
  }
  const listed = new Set(ef.trials);
  // Review L-3: every settled measurement trial that ended with the usage-limit reply is listed (none is left counted).
  for (const [n, s] of settled) {
    if (ledgerOps.isProbe(n) || listed.has(n) || !s.traceSha256) continue;
    const f = path.join(runsRoot, n, 'trace.jsonl');
    if (!fs.existsSync(f)) continue;
    const ev = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } });
    if (usageLimitOf([...ev].reverse().find((e) => e?.type === 'result') ?? null)) v.push(`${n} ended with the usage-limit reply but is not listed in environmentFailures`);
  }
  const outside = res.map((e) => e.trial).filter((n) => !ledgerOps.isProbe(n) && Number(n.split('-').at(-1)) > conds.runs && !listed.has(n));
  if (outside.length) v.push(`reserved trials outside the planned reps are not listed in environmentFailures: ${outside.slice(0, 5).join(', ')}`);
  const plan = slotPlanOf(conds);
  const early = [...plan.substitutes.keys()].filter((n) => reserved.has(n));
  const late = res.map((e) => e.trial).filter((n) => !ledgerOps.isProbe(n) && Number(n.split('-').at(-1)) >= ef.substituteFromRep);
  if (early.length || late.length) v.push(`substitute or replacement reps are already reserved: ${[...new Set([...early, ...late])].slice(0, 5).join(', ')}`);
  return v;
}

// #1874 resume: fixation.json as it was with its first n records (save writes it this way), and the sha256 a trial with
// ledger seq `seq` ran under when the file has plan-change records: those whose reservationsAtChange is above seq did not
// exist yet. null when no plan-change record is later than the trial (the file's own sha256 applies).
export const fixationText = (fx, n = fx.records.length) => JSON.stringify({...fx, records: fx.records.slice(0, n)}, null, 1) + '\n';
export function fixationShaFor(fx, seq) {
  const later = fx.records.filter((r) => r.planChange && typeof seq === 'number' && r.planChange.reservationsAtChange > seq).length;
  return later ? sha(fixationText(fx, fx.records.length - later)) : null;
}

// PR #1875 CodeRabbit: git that fails (a non-zero exit, e.g. a path outside the repository) throws instead of giving an
// empty output, and the uncommitted changes of the fixed files are asked of the repository each file belongs to (a base
// config in another repository is checked in that repository; an untracked or ignored fixed file is refused too). Returns the porcelain lines (empty: all committed).
export function gitOut(args, cwd) {
  const r = spawnSync('git', args, {cwd, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${cwd} (exit ${r.status}): ${String(r.stderr || r.error || '').trim().split('\n')[0]}`);
  return r.stdout.trim();
}
export function uncommittedFixed(root = configDir()) {
  const byRepo = new Map();
  for (const f of fixedNames(root).map((n) => fixedFile(n, root))) {
    const top = gitOut(['rev-parse', '--show-toplevel'], path.dirname(f));
    byRepo.set(top, [...(byRepo.get(top) ?? []), f]);
  }
  return [...byRepo].map(([top, files]) => gitOut(['status', '--porcelain', '--ignored', '--untracked-files=all', '--', ...files], top)).filter(Boolean).join('\n');
}

export const lastRecord = (fx) => fx.records.at(-1);
export const baseRecord = (fx) => fx.records.at(-1);

// run-trial: a refix record must be older than the first measurement reservation of the ledger.
export function refixAfterMeasurement(fx, ledgerFile) {
  const first = ledgerOps.reservations(ledgerFile).find((e) => !ledgerOps.isProbe(e.trial));
  return first ? fx.records.filter((r) => r.refix && r.at > first.at).map((r) => r.at) : [];
}

async function main() {
  const argv = process.argv.slice(2);
  const [action, file] = argv;
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const root = configDir();
  const conds = loadConditions();
  const stageName = `#${conds.issue} ${conds.stage ?? 'measurement'}`;
  const fail = (m) => { console.error(`refused: ${m}`); process.exit(3); };
  const record = (stage, extra = {}) => {
    let dirty, head;
    try { dirty = uncommittedFixed(root); head = gitOut(['rev-parse', 'HEAD'], root); } catch (e) { fail(e.message); }
    if (dirty) fail(`fixed files have uncommitted changes:\n${dirty}`);
    return {stage, fixedAtCommit: head, at: new Date().toISOString(), files: digests(root), ...extra};
  };
  const save = (fx) => fs.writeFileSync(file, fixationText(fx));
  if (action === 'init') {
    if (fs.existsSync(file)) fail(`${file} exists; records are append-only`);
    const ledgerFile = opt('--ledger');
    if (!ledgerFile) fail('init needs --ledger (outside the repository)');
    const ph = releasePlaceholders();
    if (ph.length) fail(`release.json pins no tarball for ${ph.join(', ')}; fill it in before the fixation`);
    const lf = path.resolve(ledgerFile);
    if (!fs.existsSync(lf)) ledgerOps.create(lf);
    if (!ledgerOps.ledgerId(lf)) fail('the ledger has no ledgerId line');
    if (ledgerOps.reservations(lf).length) fail('the ledger already holds reservations; init is pre-measurement only');
    const r = record(stageName, {ledgerId: ledgerOps.ledgerId(lf)});
    save({schema: `asc-${conds.issue}-fixation/v1`, note: 'Append-only. run-trial.mjs --run checks the last record. See fixation.mjs for refix.', records: [r]});
    console.log(JSON.stringify({stage: r.stage, fixedAtCommit: r.fixedAtCommit, files: fixedNames(root).length, ledgerId: r.ledgerId}));
  } else if (action === 'refix' && argv.includes('--plan-change')) {
    const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ledgerFile = opt('--ledger'), reason = opt('--reason'), review = opt('--review'), decision = opt('--decision'), runsRoot = opt('--runs-root');
    if (!ledgerFile || !reason || !review || !decision || !runsRoot) fail('refix --plan-change needs --ledger, --runs-root, --reason, --review and --decision');
    const base = baseRecord(fx);
    const v = planChangeViolations(base, path.resolve(ledgerFile), path.resolve(runsRoot), conds);
    if (v.length) fail(v.join('; '));
    fx.records.push(record(stageName, {ledgerId: base.ledgerId, planChange: {reason, review, decision, changed: differences(base, root), reservationsAtChange: ledgerOps.reservations(path.resolve(ledgerFile)).length}}));
    save(fx);
    console.log(JSON.stringify({stage: `${stageName} (plan change)`, records: fx.records.length, changed: fx.records.at(-1).planChange.changed}));
  } else if (action === 'refix') {
    const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ledgerFile = opt('--ledger'), reason = opt('--reason'), review = opt('--review');
    if (!ledgerFile || !reason || !review) fail('refix needs --ledger, --reason and --review');
    const base = baseRecord(fx);
    const {probeWaivers} = await import('./probe-check.mjs');
    const v = refixViolations(base, path.resolve(ledgerFile), root, {probeWaivers});
    if (v.length) fail(`${v.join('; ')}; refix is only a pre-measurement correction of probe-check.mjs (or the addition of probeWaivedChecks)`);
    fx.records.push(record(stageName, {ledgerId: base.ledgerId, refix: {reason, review, changed: differences(base, root)}}));
    save(fx);
    console.log(JSON.stringify({stage: `${stageName} (refix)`, records: fx.records.length}));
  } else if (action === 'check') {
    const fx = JSON.parse(fs.readFileSync(file, 'utf8'));
    const diff = differences(lastRecord(fx), root);
    console.log(JSON.stringify({ok: diff.length === 0, stage: lastRecord(fx).stage, records: fx.records.length, firstFixedAtCommit: fx.records[0].fixedAtCommit, fixedAtCommit: lastRecord(fx).fixedAtCommit, differs: diff}));
    process.exit(diff.length ? 1 : 0);
  } else {
    console.error('usage: node fixation.mjs init|check <fixation.json> [--ledger <l>] | refix <f> --ledger <l> --reason <t> --review <r>');
    process.exit(2);
  }
}

// Not awaited at the top level: refix imports probe-check.mjs, which imports this module through run-trial.mjs.
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(2); });
