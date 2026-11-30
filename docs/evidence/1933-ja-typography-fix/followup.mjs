// #1933 plan-followup.md: the extra ui03 trials, the replacement of the first run's ui03 screen without a chance to judge
// C, and the combined conclusion. The judgement (measure-after.mjs judge, #1903 aggregate) is imported unchanged.
// No model call, no network.
//
// Usage:
//   node followup.mjs check-first                          -> the first run rebuilt from results/comparison.json gives the recorded judgement
//   node followup.mjs measure <runs-f> <scratch>           -> measures every ui03 trial in <runs-f> (keys F-r<n>)
//   node followup.mjs compare <raw.json> <runs-f> --asc-copy <dir> [--write]
//                                                          -> plan-followup.md 4-5, writes results/followup.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {CASES} from '../1835-design-eval-layers/harness/degrade.mjs';
import {aggregate} from '../1903-ja-typography-measure/run.mjs';
import {ITEMS, TARGET, CANDIDATE_SHA, judge, valueMissing, newPageFiles, treeHash, writePages, checkImage, before} from './measure-after.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CASE = 'ui03-dashboard';
export const MAX_TRIALS = 6;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const opt = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };
const first = () => JSON.parse(fs.readFileSync(path.join(HERE, 'results/comparison.json'), 'utf8'));

// the first run's 9 screens in the shape judge() reads (status, wide/narrow per item)
export function firstScreens(cmp) {
  return cmp.screens.map((s) => ({key: s.key, case: s.case, status: s.status, missingReasons: s.missingReasons, oneWidth: s.oneWidth,
    wide: Object.fromEntries(Object.entries(s.values).map(([i, v]) => [i, v.wide])), narrow: Object.fromEntries(Object.entries(s.values).map(([i, v]) => [i, v.narrow]))}));
}

// plan-followup.md 4: C missing on the screen, and missing for lack of an occasion on both widths (not a value missing)
export const noCChance = (s) => s.status.C === 'missing' && !valueMissing(s, 'C');

// plan-followup.md 4: drop the first run's ui03 screens without a chance to judge C; replace by the first follow-up
// screen (trial order) whose C was measured (pass or fail). Nothing else is looked at to choose.
export function combine(first9, followScreens) {
  const excluded = first9.filter((s) => s.case === CASE && noCChance(s)).map((s) => s.key);
  const ordered = [...followScreens].sort((a, b) => Number(a.key.split('/F-r')[1]) - Number(b.key.split('/F-r')[1]));
  const need = excluded.length;
  const replacements = ordered.filter((s) => s.status.C !== 'missing').slice(0, need);
  const after = [...first9.filter((s) => !excluded.includes(s.key)), ...replacements];
  return {excluded, replacements: replacements.map((s) => s.key), after, complete: replacements.length === need};
}

// plan-followup.md 5: F/S/C fails over the first 9 and every follow-up screen, value missing counted as a fail
export const allScreensTargetWorst = (screens) => TARGET.reduce((n, i) => n + screens.filter((s) => s.status[i] === 'fail' || valueMissing(s, i)).length, 0);

// the follow-up trials in <runs-f>/ui03-dashboard (A-r<n> as run-gen.mjs names them), with success as plan.md 3
export function followTrials(runsF) {
  const dir = path.join(runsF, CASE);
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((t) => /^A-r\d+$/.test(t)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))) : [];
  return names.map((t) => {
    const mp = path.join(dir, t, 'meta.json');
    const meta = fs.existsSync(mp) ? JSON.parse(fs.readFileSync(mp, 'utf8')) : {exit: null, resultSubtype: 'no meta.json (stopped)'};
    const ok = meta.exit === 0 && meta.resultSubtype === 'success' && fs.existsSync(path.join(dir, t, 'fixture', CASES[CASE].html.split('__').join('/')));
    const budget = /budget/i.test(meta.resultSubtype ?? '') || (meta.costUsd != null && meta.budget != null && meta.costUsd >= meta.budget);
    return {trial: t, n: Number(t.slice(3)), key: `${CASE}/F-r${t.slice(3)}`, ok, budget, meta};
  });
}

// plan-followup.md 2/5: the stage rule. Stage 2 (F-r4..F-r6) only when no stage-1 screen can replace; never F-r7+.
export function stageBlockers(trials, screens) {
  const b = [];
  const usable = (n) => screens.some((s) => s.key === `${CASE}/F-r${n}` && s.status.C !== 'missing');
  if (trials.some((t) => t.n > MAX_TRIALS)) b.push(`follow-up trials beyond F-r${MAX_TRIALS}`);
  if (trials.some((t) => t.n >= 4) && [1, 2, 3].some(usable)) b.push('stage 2 trials exist although stage 1 had a usable screen');
  return b;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a1, a2] = process.argv.slice(2);
  if (mode === 'check-first') {
    const cmp = first(); const j = judge(before(), firstScreens(cmp), {blockers: [], costHarm: cmp.harm.cost});
    const bad = ['table', 'improved', 'harm', 'measuredDecrease', 'blockers', 'conclusion'].filter((k) => JSON.stringify(j[k]) !== JSON.stringify(cmp[k]));
    console.log(bad.length ? `first-run check: differs in ${bad.join(', ')}` : 'first-run check: the rebuilt 9 screens give the recorded judgement');
    if (bad.length) process.exitCode = 1;
  } else if (mode === 'measure') {
    checkImage();
    const runsF = path.resolve(a1);
    const list = followTrials(runsF).filter((t) => t.ok).map((t) => { const p = newPageFiles(runsF, CASE, t.trial); return {caseId: CASE, trial: `F-r${t.n}`, html: p.html, extra: p.extra}; });
    writePages(path.resolve(a2), list);
  } else if (mode === 'compare') {
    const rawPath = path.resolve(a1); const runsF = path.resolve(a2); const cmp = first();
    const rawBytes = fs.readFileSync(rawPath); const res = aggregate(JSON.parse(rawBytes.toString('utf8')));
    const trials = followTrials(runsF); const okTrials = trials.filter((t) => t.ok);
    const pages = okTrials.map((t) => ({t, ...newPageFiles(runsF, CASE, t.trial)}));
    const pageSha = JSON.parse(fs.readFileSync(path.join(path.dirname(rawPath), 'page-sha256.json'), 'utf8'));
    const nowSha = Object.fromEntries(pages.flatMap((p) => [[`${p.t.key}/index.html`, sha(p.html)], ...Object.entries(p.extra).map(([n, b]) => [`${p.t.key}/${n}`, sha(b)])]));
    if (JSON.stringify(Object.entries(nowSha).sort()) !== JSON.stringify(Object.entries(pageSha).sort())) { console.error('refused: raw.json was not measured from these runs (page-sha256.json differs)'); process.exit(1); }
    const blockers = [];
    // the ASC copy: the same candidate and the same skills as the first run (plan-followup.md 2)
    const ascCopy = opt('--asc-copy');
    const copySkills = ascCopy ? treeHash(path.join(path.resolve(ascCopy), 'skills')) : null;
    const copyCand = ascCopy ? sha(fs.readFileSync(path.join(path.resolve(ascCopy), 'skills/project-foundation/references/contracts-and-ui.md'))) : null;
    if (!ascCopy) blockers.push('--asc-copy is required');
    if (copySkills && copySkills !== cmp.asc.copySkillsHash) blockers.push(`the ASC copy's skills/ differs from the first run (${copySkills})`);
    if (copyCand && copyCand !== CANDIDATE_SHA) blockers.push(`the ASC copy's contracts-and-ui.md is not the candidate (${copyCand})`);
    for (const p of pages) {
      if (p.candidateSha !== CANDIDATE_SHA) blockers.push(`${p.t.key}: the fixture's contracts-and-ui.md is not the candidate (${p.candidateSha})`);
      if (p.skillsHash !== cmp.asc.copySkillsHash) blockers.push(`${p.t.key}: the fixture's .claude/skills differs from the first run's ASC copy`);
      if (p.missingRefs.length) blockers.push(`${p.t.key}: the HTML refers to local files not measured (${p.missingRefs.join(', ')})`);
      if (p.changedCaseFiles.length) blockers.push(`${p.t.key}: the model changed the case files ${p.changedCaseFiles.join(', ')}`);
    }
    const failed = trials.filter((t) => !t.ok);
    for (const f of failed.filter((x) => x.budget)) blockers.push(`${f.key}: stopped at the per-run budget (${f.meta.resultSubtype})`);
    if (failed.length >= 2) blockers.push(`${failed.length} failed follow-up generations (plan-followup.md 2)`);
    const models = [...new Set(trials.filter((t) => t.meta.initModel !== undefined || t.ok).map((t) => t.meta.initModel))];
    if (models.some((m) => m !== 'claude-sonnet-5-5')) blockers.push(`follow-up generation model ${models.join(', ')}`);
    // follow-up screens: the aggregate keys are <case>/F-r<n> (measure writes them so)
    const follow = res.screens.filter((s) => okTrials.some((t) => t.key === s.key));
    if (follow.length !== okTrials.length) blockers.push(`${follow.length} measured follow-up screens for ${okTrials.length} successful trials`);
    blockers.push(...stageBlockers(trials, follow));
    const first9 = firstScreens(cmp);
    const comb = combine(first9, follow);
    if (!comb.complete) blockers.push(`no follow-up screen with C measured within ${trials.length} trials (plan-followup.md 4)`);
    const allWorst = allScreensTargetWorst([...first9, ...follow]);
    const biasBlocker = allWorst > 1 ? [`F/S/C fails over the first 9 and all ${follow.length} follow-up screens (worst case) ${allWorst} > 1 (plan-followup.md 5)`] : [];
    // cost harm (plan.md 4 harm 2): ui03 median over the first 3 and every successful follow-up run; ui02/ui08 as the first run
    const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
    const ui03Costs = [...cmp.generation.filter((g) => g.key.startsWith(`${CASE}/`)).map((g) => g.costUsd), ...okTrials.map((t) => t.meta.costUsd)];
    const ui03Median = median(ui03Costs); const ui03Before = cmp.cost[CASE].beforeMedianUsd;
    const costHarm = [...cmp.harm.cost.filter((h) => !h.startsWith(CASE)), ...(ui03Median > 1.5 * ui03Before ? [`${CASE} cost median ${ui03Median.toFixed(3)} > 1.5 x ${ui03Before.toFixed(3)}`] : [])];
    const j = judge(before(), comb.after, {blockers, costHarm});
    // plan-followup.md 5: the bias check adds 未判定 to 採用 only; 不採用 of the combined 9 stays 不採用
    const conclusion = j.conclusion === '採用' && biasBlocker.length ? '未判定' : j.conclusion;
    const followUsd = trials.reduce((s, t) => s + (t.meta.costUsd ?? 0), 0);
    for (const [k, v] of Object.entries(j.table)) console.log(k.padEnd(22), `before fail ${v.before.fail}/${v.before.measured}`, `after fail ${v.after.fail}/${v.after.measured} missing ${v.after.missing} (value ${v.after.valueMissing})`);
    const summary = {excluded: comb.excluded, replacements: comb.replacements, followScreens: follow.map((s) => ({key: s.key, F: s.status.F, S: s.status.S, C: s.status.C, noCChance: noCChance(s)})),
      improved: j.improved, harm: j.harm, measuredDecrease: j.measuredDecrease, blockers: [...j.blockers, ...biasBlocker], allScreensTargetWorst: allWorst, conclusion,
      failed: failed.map((f) => ({key: f.key, exit: f.meta.exit, subtype: f.meta.resultSubtype})), ui03CostMedianUsd: ui03Median, followUsd};
    console.log(JSON.stringify(summary, null, 1));
    if (process.argv.includes('--write')) {
      const values = (s) => Object.fromEntries(ITEMS.concat(['W1', 'W2']).map((i) => [i, {status: s.status?.[i], wide: s.wide[i], narrow: s.narrow[i]}]));
      const out = {schema: 'asc-1933-followup/v1', issue: 1933, plan: 'plan-followup.md', first: 'results/comparison.json', image: cmp.image, chromium: JSON.parse(rawBytes).chromium,
        rawSha256: sha(rawBytes), asc: {sourceCommit: cmp.asc.sourceCommit, copySkillsHash: copySkills, patchedContractsAndUiSha256: copyCand}, pageSha256: pageSha,
        pageFiles: pages.map((p) => ({key: p.t.key, newFiles: p.newFiles, missingRefs: p.missingRefs, notes: p.notes})),
        generation: trials.map((t) => ({key: t.key, initModel: t.meta.initModel, exit: t.meta.exit, subtype: t.meta.resultSubtype, costUsd: t.meta.costUsd, wallMs: t.meta.wallMs, numTurns: t.meta.numTurns,
          outputTokens: t.meta.usage?.output_tokens ?? null, skillCalls: t.meta.skillCalls, skillFileReads: t.meta.skillFileReads})),
        cost: {ui03: {beforeMedianUsd: ui03Before, afterMedianUsd: ui03Median, runs: ui03Costs.length}, costHarm}, combinedScreens: comb.after.map((s) => s.key), ...summary, table: j.table,
        screens: follow.map((s) => ({key: s.key, case: s.case, status: s.status, missingReasons: s.missingReasons, oneWidth: s.oneWidth, values: values(s)}))};
      fs.writeFileSync(path.join(HERE, 'results/followup.json'), JSON.stringify(out, null, 1) + '\n');
      console.log('wrote results/followup.json');
    }
  } else { console.error('usage: followup.mjs check-first|measure|compare ...'); process.exit(2); }
}
