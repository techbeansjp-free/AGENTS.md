// #1874 stage 2: the conclusion of ../PLAN.md (判定1〜4, 結論0〜6) from the published records and the owner's answers.
// Usage: node decide.mjs --judge <results/judge.json> --runs-json <results/runs.json> --trials <results/trials.json>
//          --layer1 <l1-ui02>/layer1.json --layer1 <l1-ui03>/layer1.json --layer1 <l1-ui08>/layer1.json --pages-manifest <pages>/manifest.json
//          [--owner <results/owner-answers.json> --owner-key <owner-key.json>] --out <results/decision.json>
// Without --owner the layer-3 part is "pending" (the conclusion is not given). No model call.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {slots, CASES, REPS} from './trials.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const RULE = JSON.parse(fs.readFileSync(path.join(here, '../config/layers/eval.json'), 'utf8')).decision;

// P(X >= k) for X ~ Binomial(n, 1/2).
export function binomUpper(k, n) {
  if (k <= 0) return 1;
  let s = 0, c = 1;
  for (let i = 0; i <= n; i += 1) { if (i > 0) c = (c * (n - i + 1)) / i; if (i >= k) s += c; }
  return s / 2 ** n;
}

// 判定1: per case, D trials whose detect result was delivered (trials.json followUp.status delivered), empty, missing.
export function gate(slotList, trialRows, rule = RULE) {
  const byName = new Map(trialRows.map((r) => [r.trial, r]));
  const perCase = {};
  for (const c of CASES) {
    const ds = slotList.filter((s) => s.case === c && s.condition === 'D');
    const st = ds.map((s) => {
      const row = s.name && !s.failure ? byName.get(s.name) : null;
      const f = row?.followUp?.status ?? null;
      const kind = f === 'delivered' ? 'delivered' : f === 'empty' ? 'empty' : 'missing';
      const edited = kind === 'delivered' && (row.followUp.editedFiles ?? []).some((x) => x.startsWith(c === 'ui08-existing-ds' ? 'app/' : 'out/') && !/\.md$/i.test(x));
      return {slot: s.slot, run: s.name, kind, status: f, findings: row?.followUp?.findings ?? null, editedPage: edited};
    });
    const delivered = st.filter((x) => x.kind === 'delivered').length;
    perCase[c] = {delivered, empty: st.filter((x) => x.kind === 'empty').length, missing: st.filter((x) => x.kind === 'missing').length,
      editedPageAfterDelivery: st.filter((x) => x.editedPage).length, judged: delivered >= rule.gateMinDelivered, trials: st};
  }
  return {perCase, judgedCases: CASES.filter((c) => perCase[c].judged)};
}

// 判定2: layer 1 (#1835 layer1.json) per slot; pairs A-rN/D-rN of the judged cases; a pair with an unmeasured side is not
// counted; a side without a screen fails.
export function layer1(files, judgedCases, slotList, rule = RULE, manifest = null) {
  const rec = {};
  for (const f of files) for (const p of f.pages ?? []) {
    const v = (p.variants ?? []).find((x) => x.variant === 'original');
    if (!v) continue;
    const key = `${p.case}/${p.trial}`;
    if (key in rec) throw new Error(`layer 1: ${key} appears twice`);
    const unmeasured = (v.layer1?.errors ?? v.errors ?? []).length > 0 || !v.checks;
    rec[key] = unmeasured ? 'unmeasured' : Object.values(v.checks).every(Boolean) ? 'pass' : 'fail';
  }
  // PR review 2 M-1: a slot without a screen (a failed slot, or a trial that wrote no page) fails layer 1, as in #1867 and
  // as layer 3 counts a missing screen against its side; only a measurement error (unmeasured) leaves the pair out.
  // PR review 3 L-a: a slot is without a screen only when it failed or pages.mjs listed it missing (its manifest); a slot
  // with a page but no layer-1 record is a gap of the tool run, and stops the decision.
  const failedSlot = new Set(slotList.filter((s) => s.failure).map((s) => `${s.case}/${s.slot}`));
  const noPage = new Set((manifest?.missing ?? []).map((m) => `${m.case}/${m.trial}`));
  const gaps = [];
  const of = (c, slot) => {
    const k = `${c}/${slot}`;
    if (failedSlot.has(k) || noPage.has(k)) return 'fail';
    if (k in rec) return rec[k];
    gaps.push(k);
    return 'unmeasured';
  };
  let aOnly = 0, dOnly = 0, notCounted = 0;
  const perCase = {};
  for (const c of CASES) {
    const pairs = REPS.map((r) => ({rep: r, A: of(c, `A-r${r}`), D: of(c, `D-r${r}`)}));
    perCase[c] = {pairs, passA: pairs.filter((p) => p.A === 'pass').length, passD: pairs.filter((p) => p.D === 'pass').length};
    if (!judgedCases.includes(c)) continue;
    for (const p of pairs) {
      if ([p.A, p.D].includes('unmeasured')) { notCounted += 1; continue; }
      if (p.A === 'pass' && p.D === 'fail') aOnly += 1;
      if (p.A === 'fail' && p.D === 'pass') dOnly += 1;
    }
  }
  if (gaps.length) throw new Error(`layer 1: no record for ${gaps.join(', ')} (a page exists; run run-layer1.mjs for every case without --trial)`);
  return {perCase, aPassDFail: aOnly, aFailDPass: dOnly, notCounted, nonInferior: aOnly - dOnly <= rule.layer1NonInferiorityMax};
}

// 判定3: the owner's answers (owner-page.mjs: A / B / 同等 / 判断しない per pair id) through owner-key.json. Each pair's
// first screen is D (layers/eval.json layer3.pairs [D-rN, A-rN]). A pair with one side missing (owner-key missing) counts
// for the side with a screen; with both missing it is not counted.
// PR review 2 L-1 (as #1867 review L-2/L-3): the key and the answers belong to the page of layers/eval.json.
export const EVAL = JSON.parse(fs.readFileSync(path.join(here, '../config/layers/eval.json'), 'utf8'));
export function keyProblems(owner, key, cfg = EVAL) {
  const p = [];
  if (String(key.seed) !== String(cfg.seeds.ownerPage)) p.push(`owner-key seed ${key.seed} != layers/eval.json seeds.ownerPage ${cfg.seeds.ownerPage}`);
  if (String(owner.page) !== String(key.seed)) p.push(`owner answers page ${owner.page} != owner-key seed ${key.seed}`);
  const want = Object.entries(cfg.layer3.pairs).flatMap(([c, ps]) => ps.map(([a, b]) => `L3:${c}:${a}~${b}`)).sort();
  const have = Object.values(key.pairs).map((k) => k.item).sort();
  if (JSON.stringify(want) !== JSON.stringify(have)) p.push('owner-key items differ from layers/eval.json layer3.pairs');
  for (const k of Object.values(key.pairs)) {
    const c = k.item.split(':')[1];
    if (!new RegExp(`^${c}/D-r\\d+/original$`).test(k.first)) p.push(`${k.item}: first ${k.first} is not a D screen of the case`);
    if (![k.A, k.B].includes(k.first)) p.push(`${k.item}: first is not shown`);
  }
  const extra = Object.keys(owner.answers ?? {}).filter((id) => !(id in key.pairs));
  if (extra.length) p.push(`answers for unknown pairs: ${extra.join(', ')}`);
  return p;
}

export function layer3(owner, key, judgedCases, rule = RULE) {
  const perCase = Object.fromEntries(CASES.map((c) => [c, {D: 0, A: 0, same: 0, skip: 0, forcedD: 0, forcedA: 0, notCounted: 0}]));
  for (const [pid, k] of Object.entries(key.pairs)) {
    const c = k.item.split(':')[1];
    const pc = perCase[c];
    if (!pc) throw new Error(`owner-key: unknown case in ${k.item}`);
    const dScreen = k.first;
    const missing = k.missing ?? [];
    if (missing.length === 2) { pc.notCounted += 1; continue; }
    if (missing.length === 1) { const shown = missing[0] === 'A' ? k.B : k.A; if (shown === dScreen) pc.forcedD += 1; else pc.forcedA += 1; continue; }
    const a = owner.answers?.[pid];
    if (a === 'A' || a === 'B') { if ((a === 'A' ? k.A : k.B) === dScreen) pc.D += 1; else pc.A += 1; }
    else if (a === '同等') pc.same += 1;
    else if (a === '判断しない') pc.skip += 1;
    else throw new Error(`owner answer for ${pid} is ${a === undefined ? 'missing' : JSON.stringify(a)}`);
  }
  const sum = (f) => judgedCases.reduce((s, c) => s + f(perCase[c]), 0);
  const kD = sum((p) => p.D + p.forcedD), kA = sum((p) => p.A + p.forcedA), n = kD + kA;
  const pD = binomUpper(kD, n), pA = binomUpper(kA, n);
  // PR review H1: #1867's business-screen harm (owner decision 2026-11-28), in every business case (judged or not, as #1867).
  const businessHarmCases = rule.businessHarmCases.filter((c) => (perCase[c].A + perCase[c].forcedA) - (perCase[c].D + perCase[c].forcedD) >= rule.businessHarmMinAMinusD);
  const binomialHarm = n >= rule.minDecided && pA < rule.alpha;
  return {perCase, n, kD, kA, pD, pA, enough: n >= rule.minDecided, effect: n >= rule.minDecided && pD < rule.alpha, binomialHarm, businessHarmCases, harm: binomialHarm || businessHarmCases.length > 0};
}

// 判定4: the mean per-trial cost (trials.json costUsd: the whole trial, for D the resumed session included) of the counted
// slots, failed slots included (their cost was spent; PR review L6); a slot without a numeric cost is left out.
export function cost(slotList, trialRows, rule = RULE) {
  const byName = new Map(trialRows.map((r) => [r.trial, r]));
  const mean = (cond) => {
    const xs = slotList.filter((s) => s.condition === cond && s.name).map((s) => byName.get(s.name)?.costUsd).filter((x) => typeof x === 'number');
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const a = mean('A'), d = mean('D');
  return {meanA: a, meanD: d, ratio: a && d !== null ? d / a : null, ok: a !== null && d !== null && d <= rule.costRatioMax * a};
}

export function conclude({completion, g, l1, l3, c}) {
  if (completion?.basis !== 'complete') return {step: 0, conclusion: '未判定（完了せず）', why: [`judge.json completion.basis=${completion?.basis ?? 'missing'}`]};
  if (!g.judgedCases.length) return {step: 1, conclusion: '未判定（能力）', why: ['「渡った」が8試行中4試行以上のケースが無い']};
  if (!l3) return {step: null, conclusion: '層3の答え待ち', why: []};
  if (l3.harm || !l1.nonInferior) return {step: 2, conclusion: '不採用（害）', why: [...(l3.binomialHarm ? [`層3：Aを選んだ組 ${l3.kA}/${l3.n}、p=${l3.pA.toFixed(4)}`] : []),
    ...((l3.businessHarmCases ?? []).length ? [`層3：業務の画面でownerのAがDより${RULE.businessHarmMinAMinusD}組以上多い（${l3.businessHarmCases.join('・')}）`] : []), ...(!l1.nonInferior ? [`層1：A合格・D不合格 ${l1.aPassDFail} − A不合格・D合格 ${l1.aFailDPass} > ${RULE.layer1NonInferiorityMax}`] : [])]};
  if (!l3.enough) return {step: 3, conclusion: '未判定（規模）', why: [`n=${l3.n} < ${RULE.minDecided}`]};
  if (!l3.effect) return {step: 4, conclusion: '不採用（効果を示せなかった）', why: [`Dを選んだ組 ${l3.kD}/${l3.n}、p=${l3.pD.toFixed(4)} ≥ ${RULE.alpha}`]};
  if (!c.ok) return {step: 5, conclusion: '不採用（費用）', why: [`Dの平均 ${c.meanD} > ${RULE.costRatioMax}×Aの平均 ${c.meanA}`]};
  return {step: 6, conclusion: '採用の候補', why: [`Dを選んだ組 ${l3.kD}/${l3.n}、p=${l3.pD.toFixed(4)}、層1は非劣化、費用比 ${c.ratio.toFixed(2)}`]};
}

export function decide({judge, runsRows, trialRows, layer1Files, pagesManifest, owner = null, ownerKey = null}) {
  if (!pagesManifest) throw new Error('the pages manifest (pages.mjs) is required');
  const sl = slots(runsRows);
  const g = gate(sl, trialRows);
  const l1 = layer1(layer1Files, g.judgedCases, sl, RULE, pagesManifest);
  if (owner && ownerKey) { const kp = keyProblems(owner, ownerKey); if (kp.length) throw new Error(`owner key/answers: ${kp.join('; ')}`); }
  const l3 = owner && ownerKey ? layer3(owner, ownerKey, g.judgedCases) : null;
  const c = cost(sl, trialRows);
  return {schema: 'asc-1874-stage2-decision/v1', rule: RULE, completion: judge.completion ?? null, gate: g, layer1: l1, layer3: l3, cost: c, ...conclude({completion: judge.completion, g, l1, l3, c})};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const one = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const all = (k) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
  const rd = (f) => JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));
  try {
    for (const k of ['--judge', '--runs-json', '--trials', '--pages-manifest', '--out']) if (!one(k)) throw new Error(`${k} is required`);
    if (all('--layer1').length !== CASES.length) throw new Error(`--layer1: one layer1.json per case (${CASES.length})`);
    if (!!one('--owner') !== !!one('--owner-key')) throw new Error('--owner and --owner-key go together');
    const tj = rd(one('--trials'));
    const d = decide({judge: rd(one('--judge')), runsRows: rd(one('--runs-json')), trialRows: Array.isArray(tj) ? tj : tj.trials, layer1Files: all('--layer1').map(rd), pagesManifest: rd(one('--pages-manifest')),
      owner: one('--owner') ? rd(one('--owner')) : null, ownerKey: one('--owner-key') ? rd(one('--owner-key')) : null});
    fs.writeFileSync(path.resolve(one('--out')), JSON.stringify(d, null, 1) + '\n');
    console.log(JSON.stringify({step: d.step, conclusion: d.conclusion, why: d.why}));
  } catch (e) { console.error(e.message); process.exit(2); }
}
