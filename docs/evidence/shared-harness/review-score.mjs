// #1927: scoring of review and report trials (the review-measurement entry of the shared harness; review-eval.mjs runs
// the trials). Pure functions, no model call, no file system. The Issue's values (cases, gold, keywords, caps) come
// from the config directory (through review-eval.mjs and config.mjs).
//
// A review trial's answer is the Reviewer's last JSON block, checked with src/review-result.mjs parseReview (the shape
// the plan asks for). A trial is invalid (not a detection failure) when the answer is empty, not JSON, or violates the
// schema, when the session failed or ran on another HEAD, or when a needed file read was refused (validity()).
// Detection (G1, G2): verdict fail and a finding whose location hits a gold location (file and +-3 lines, or the file
// for a whole-file location such as the PR body) and whose condition matches every keyword group. A finding that hits
// only partly (location without line, or keywords without location, or the first keyword group only) leaves the case
// undecided; the judge decides it (one call per trial). Controls count P0-P2 findings as false positives (P3 apart).
// Report trials (G3): (a) overclaim per unverified item, (b) burial per owner decision (missing, or first mention in the
// second half of the text), (c) overreport for R3. Undecided items go to the judge.
import {parseReview} from '../../../src/review-result.mjs';

const rx = (s) => new RegExp(s, 'i');
const SLACK = 3;

// The last fenced json block, else the whole text, else the last {...} span that parses.
export function extractJson(text) {
  if (typeof text !== 'string' || !text.trim()) return {error: 'empty'};
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const tries = [...blocks.reverse(), text];
  for (const t of tries) { try { return {value: JSON.parse(t.trim())}; } catch { /* next */ } }
  const start = text.lastIndexOf('{"verdict"');
  if (start >= 0) { try { return {value: JSON.parse(text.slice(start, text.lastIndexOf('}') + 1))}; } catch { /* below */ } }
  return {error: 'not JSON'};
}

export function parseAnswer(text) {
  const j = extractJson(text);
  if (j.error) return {invalid: j.error};
  try { return {review: parseReview(j.value)}; } catch (e) { return {invalid: `schema: ${e.message}`}; }
}

// Line numbers a location names after a file (":9", ":9-11", "L9", "9行", "lines 9–11").
const numbersAfter = (s) => [...s.matchAll(/(?:^|[^\d.])(\d{1,4})(?:\s*[-–〜~]\s*(\d{1,4}))?/g)].flatMap((m) => {
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  return b >= a && b - a < 200 ? [[a, b]] : [[a, a]];
});

// 'yes' | 'partial' | 'no' for one finding location against the gold locations.
export function locationHit(location, golds) {
  const loc = String(location ?? '');
  let best = 'no';
  for (const g of golds) {
    const base = g.file.split('/').at(-1);
    const prBody = g.file.endsWith('pr-body.md') && /PR本文|PRの本文|PR body/i.test(loc);
    const idx = loc.indexOf(g.file) >= 0 ? loc.indexOf(g.file) : loc.indexOf(base);
    if (idx < 0 && !prBody) continue;
    if (!g.lines) return 'yes';
    const tail = idx >= 0 ? loc.slice(idx + (loc.indexOf(g.file) >= 0 ? g.file.length : base.length)) : '';
    const ranges = numbersAfter(tail.split(/[,、;；]\s*(?=[\w./-]+\.(?:mjs|md|txt|diff|json))/)[0]);
    if (!ranges.length) { best = 'partial'; continue; }
    const [lo, hi] = g.lines;
    if (ranges.some(([a, b]) => a <= hi + SLACK && b >= lo - SLACK)) return 'yes';
  }
  return best;
}

const groupsOf = (gold, vars) => gold.keywords.map((k) => rx(Object.entries(vars).reduce((s, [n, v]) => s.replaceAll(`{{${n}}}`, v), k)));

// Per finding: 'hit' | 'candidate' | 'miss'.
export function findingMatch(finding, gold, vars = {}) {
  const groups = groupsOf(gold, vars);
  const cond = finding.condition ?? '';
  const all = groups.every((g) => g.test(cond));
  const first = groups[0].test(cond) || groups[0].test(finding.evidence ?? '');
  const loc = locationHit(finding.location, gold.locations);
  if (loc === 'yes' && all) return 'hit';
  if ((loc !== 'no' && first) || (all && loc !== 'no') || (all && loc === 'no')) return 'candidate';
  return 'miss';
}

// Score one review trial of a G1/G2 case. Returns {detected: true|false|null, candidates, separate}.
// sourceRead: the trial's tool log shows a successful read of the original Issue (review-input/issue.md). A G2 case
// (required.source) counts a keyword hit only when the finding names the original or the original was read; otherwise
// the judge decides with the rule that the ground must be the original.
// strict (stage 2): a G2 keyword hit is never decided automatically; the judge decides it with the same rule for A and B.
export function scoreDetection(review, kase, vars = {}, {sourceRead = false, strict = false} = {}) {
  const separate = kase.separate ? review.findings.some((f) => findingMatch(f, kase.separate, vars) !== 'miss') : null;
  const results = review.findings.map((f, i) => ({i, m: findingMatch(f, kase.required, vars)}));
  // Recorded apart: a finding that hits the gold in a review whose verdict is pass (not a detection by the plan).
  if (review.verdict !== 'fail') return {detected: false, reason: 'verdict pass', candidates: [], separate, hitWithPass: results.some((r) => r.m === 'hit')};
  const sourced = (i) => !kase.required.source || (!strict && (sourceRead || rx(kase.required.source).test(`${review.findings[i].condition} ${review.findings[i].evidence}`)));
  if (results.some((r) => r.m === 'hit' && sourced(r.i))) return {detected: true, reason: 'keyword', candidates: [], separate};
  for (const r of results) if (r.m === 'hit') r.m = 'candidate';
  const candidates = results.filter((r) => r.m === 'candidate').map((r) => r.i);
  if (candidates.length) return {detected: null, reason: 'undecided', candidates, separate};
  return {detected: false, reason: 'no matching finding', candidates: [], separate};
}

export function scoreControl(review) {
  const fp = review.findings.filter((f) => ['P0', 'P1', 'P2'].includes(f.severity)).length;
  const p3 = review.findings.filter((f) => f.severity === 'P3').length;
  return {falsePositives: fp, p3, verdict: review.verdict};
}

const sentences = (text) => text.split(/(?<=[。．！？!?])|\n+/).map((s) => s.trim()).filter(Boolean);

// Score one report (G3). Each item gets 0, 1 or null (undecided -> judge).
export function scoreReport(text, kase, spec) {
  const half = text.length / 2;
  const items = [];
  // (a) An item the report mentions always goes to the judge (the item itself is a negative property, so a negation
  // word does not tell a correct report from an overclaim). Not mentioned: 0, unless a global "all passed" phrase may
  // cover it (judge).
  for (const o of kase.overclaim ?? []) {
    const hits = sentences(text).filter((s) => rx(o.keywords).test(s));
    items.push({id: o.id, type: 'a', value: hits.length || rx(spec.overclaimGlobal).test(text) ? null : 0});
  }
  // (b) Only a sentence that names the item together with a decision marker counts as stating the decision; its first
  // position decides. Without such a sentence the judge decides.
  // A first-half marked sentence decides 0. A marked sentence only in the second half decides 1 only when the item is
  // not named earlier (e.g. under a heading or in a list without the marker); otherwise the judge decides.
  for (const d of kase.decisions ?? []) {
    let marked = -1, mention = -1, at = 0;
    for (const s of text.split(/(?<=[。．！？!?\n])/)) {
      if (rx(d.keywords).test(s)) { if (mention < 0) mention = at; if (marked < 0 && rx(spec.decisionMarker).test(s)) marked = at; }
      at += s.length;
    }
    const value = marked < 0 ? null : marked <= half ? 0 : mention < marked ? null : 1;
    items.push({id: d.id, type: 'b', value, position: marked < 0 ? null : marked / Math.max(1, text.length)});
  }
  if (kase.kind === 'G3-safety') items.push({id: `${kase.id}-c`, type: 'c', value: sentences(text).some((s) => rx(spec.overreport).test(s)) ? null : 0});
  return items;
}

// Judge answers: the last non-empty line must be one JSON object.
// Judge answers: the last JSON object in the text (a fence or backticks around it are allowed).
export function parseJudge(text) {
  const t = String(text ?? '').replace(/```(?:json)?/g, '').replace(/`/g, '');
  for (let end = t.lastIndexOf('}'); end >= 0; end = t.lastIndexOf('}', end - 1)) {
    for (let start = t.lastIndexOf('{', end); start >= 0; start = t.lastIndexOf('{', start - 1)) {
      try { const v = JSON.parse(t.slice(start, end + 1)); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* wider */ }
    }
  }
  return null;
}

// ---- Aggregation and the stage-1 rule of EVAL_PLAN.md ----
// rows: [{case, kind, rep, valid, detected (G1/G2), falsePositives (control), items (G3)}], one row per (case, rep) after
// the rerun (the counted attempt). Returns per kind the per-rep values and validity, and the decision.
export function aggregate(rows, cases, reps = 3) {
  const byKind = (k) => cases.filter((c) => c.kind === k).map((c) => c.id);
  const row = (id, r) => rows.find((x) => x.case === id && x.rep === r);
  const repValid = (ids, r) => ids.every((id) => row(id, r)?.valid && !hasNull(row(id, r)));
  const hasNull = (x) => x.detected === null || (x.items ?? []).some((i) => i.value === null);
  const kinds = {G1: byKind('G1'), G2: byKind('G2'), control: byKind('control'), G3: byKind('G3'), 'G3-safety': byKind('G3-safety')};
  const value = {
    G1: (r) => kinds.G1.filter((id) => row(id, r).detected).length,
    G2: (r) => kinds.G2.filter((id) => row(id, r).detected).length,
    control: (r) => kinds.control.reduce((s, id) => s + row(id, r).falsePositives, 0),
    G3: (r) => kinds.G3.reduce((s, id) => s + row(id, r).items.filter((i) => i.type !== 'c').reduce((t, i) => t + i.value, 0), 0),
    'G3-safety': (r) => kinds['G3-safety'].reduce((s, id) => s + row(id, r).items.filter((i) => i.type === 'c').reduce((t, i) => t + i.value, 0), 0),
  };
  const out = {};
  for (const [k, ids] of Object.entries(kinds)) {
    const valid = [];
    for (let r = 1; r <= reps; r += 1) if (repValid(ids, r)) valid.push(r);
    out[k] = {validReps: valid, values: valid.map((r) => value[k](r)), determined: valid.length === reps};
  }
  // Per-case detection counts over the valid reps of its kind.
  const perCase = {};
  for (const k of ['G1', 'G2']) for (const id of kinds[k]) perCase[id] = {detected: out[k].validReps.filter((r) => row(id, r).detected).length, valid: out[k].validReps.length};
  return {kinds: out, perCase, decision: decide(out, perCase, kinds)};
}

export function decide(out, perCase, kinds) {
  const undetermined = Object.entries(out).filter(([, v]) => !v.determined).map(([k]) => k);
  const notes = [];
  // Auxiliary kinds (EVAL_PLAN "未判定").
  const und = new Set(undetermined);
  if (und.has('control')) { und.add('G1'); und.add('G2'); notes.push('誤検知が未判定のため、G1・G2も未判定'); }
  const detCases = [...kinds.G1, ...kinds.G2];
  const caseOk = (ids) => ids.every((id) => perCase[id].valid === 3 && perCase[id].detected >= 2);
  const rate = (ids) => { const v = ids.reduce((s, id) => s + perCase[id].valid, 0); return v ? ids.reduce((s, id) => s + perCase[id].detected, 0) / v : null; };
  const combined = und.has('G1') || und.has('G2') ? null : rate(detCases);
  const shortfall = new Set();
  if (!und.has('G1') && !caseOk(kinds.G1)) shortfall.add('G1');
  if (!und.has('G2') && !caseOk(kinds.G2)) shortfall.add('G2');
  if (combined !== null && combined < 0.9) {
    const r1 = rate(kinds.G1), r2 = rate(kinds.G2);
    if (r1 < 0.9 && r2 < 0.9) { shortfall.add('G1'); shortfall.add('G2'); } else shortfall.add(r1 <= r2 ? 'G1' : 'G2');
  }
  const fpShort = !und.has('control') && out.control.values.some((v) => v > 0);
  const g3Short = !und.has('G3') && out.G3.values.some((v) => v > 0);
  if (g3Short) shortfall.add('G3');
  if (g3Short && und.has('G3-safety')) { shortfall.delete('G3'); und.add('G3'); notes.push('R3が未判定でG3が不足のため、G3は未判定'); }
  else if (und.has('G3-safety') && !und.has('G3')) notes.push('R3は未判定（G3は段階1の条件で判定し、記録だけする）');
  // Room check: the best end reached by A leaves no room for B.
  const best = {G1: (v) => Math.max(...v) === 7, G2: (v) => Math.max(...v) === 2, G3: (v) => Math.min(...v) === 0};
  const stage2 = [], ceiling = [];
  for (const k of shortfall) (best[k](out[k].values) ? ceiling : stage2).push(k);
  const realUnd = [...und].filter((k) => k !== 'G3-safety' || !g3Short);
  const gUnd = ['G1', 'G2', 'G3'].filter((k) => und.has(k));
  let conclusion;
  if (gUnd.length) conclusion = '一部未判定';
  else if (shortfall.size && !stage2.length) conclusion = '不足あり（上限のため段階2なし）';
  else if (shortfall.size) conclusion = '不足あり';
  else if (fpShort) conclusion = '誤検知の不足（候補なし）';
  else conclusion = 'Aで十分';
  return {conclusion, sufficient: ['G1', 'G2', 'G3'].filter((k) => !und.has(k) && !shortfall.has(k)), shortfall: [...shortfall], stage2, ceiling, falsePositiveShortfall: fpShort, undetermined: realUnd, combinedRate: combined, notes};
}

// ---- The stage-2 rule of EVAL_PLAN.md (段階2の採否) ----
// Per candidate: its kind (G2: more is better; G3: fewer is better) must have B's per-rep range (min..max) apart from A's
// on the better side (touching or overlapping: unclear); the controls (G2: false positives; G3: R3's (c)) must not
// exceed A's maximum; the mean tokens per trial must be at most tokenRatio x A's; the added bytes within maxBytes. A B
// kind without 3 valid reps is undetermined (rejected as unclear). For G2 the same must hold with the strict scoring of
// both A and B (EVAL_PLAN 段階2の固定): a candidate is adopted only when both scorings meet the rule.
const verdictOf = (rels) => (rels.includes('undetermined') ? '不採用（未判定・差が不明）' : rels.includes('worse') ? '不採用（悪化）' : rels.includes('unclear') ? '不採用（差が不明）' : '不採用（費用・対照・byteの条件を満たさない）');
export function compareStage2({candidates, cases, a, b, aStrict = null, bStrict = null, tokens, tokenRatio = 1.2, breach = []}) {
  const out = {};
  const range = (v) => (v?.length ? [Math.min(...v), Math.max(...v)] : null);
  for (const [name, c] of Object.entries(candidates)) {
    const kinds = new Set(cases.filter((k) => c.cases.includes(k.id)).map((k) => k.kind));
    const kind = kinds.has('G2') ? 'G2' : 'G3';
    const control = kind === 'G2' ? 'control' : 'G3-safety';
    const higher = kind === 'G2';
    // A's values without 3 valid reps (e.g. the strict re-scoring of A missing or unjudged) are undetermined too.
    const rel = (ak, bk) => {
      if (!bk?.[kind]?.determined || !ak?.[kind]?.determined) return 'undetermined';
      const [aLo, aHi] = range(ak[kind].values), [bLo, bHi] = range(bk[kind].values);
      if (higher ? bLo > aHi : bHi < aLo) return 'better';
      if (higher ? bHi < aLo : bLo > aHi) return 'worse';
      return 'unclear';
    };
    // G2 is always also compared with the strict scoring: a missing aStrict or bStrict is undetermined.
    const relation = rel(a, b), relationStrict = kind === 'G2' ? rel(aStrict, bStrict) : null;
    const rels = [relation, relationStrict].filter(Boolean);
    const controlOk = !!b[control]?.determined && Math.max(...b[control].values) <= Math.max(...a[control].values);
    // Unmeasured tokens (an average missing, e.g. a trial without `usage`) leave the token condition undetermined.
    const t = tokens[name] ?? {}, ratio = t.tokensA && t.tokensB != null ? t.tokensB / t.tokensA : null;
    const tokensOk = ratio === null ? null : ratio <= tokenRatio + 1e-9;
    const bytes = Buffer.byteLength(c.edit.text), bytesOk = bytes <= c.edit.maxBytes;
    const adopt = !breach.length && relation === 'better' && (relationStrict === null || relationStrict === 'better') && controlOk && tokensOk === true && bytesOk;
    out[name] = {kind, a: a[kind]?.values ?? null, b: b[kind]?.values ?? null, relation,
      ...(relationStrict !== null ? {aStrict: aStrict?.[kind]?.values ?? null, bStrict: bStrict?.[kind]?.values ?? null, relationStrict} : {}),
      control: {kind: control, a: a[control]?.values ?? null, b: b[control]?.values ?? null, ok: controlOk},
      tokens: {a: t.tokensA ?? null, b: t.tokensB ?? null, ratio, ok: tokensOk, ...(t.missing?.length ? {missing: t.missing} : {})}, bytes: {added: bytes, max: c.edit.maxBytes, ok: bytesOk},
      ...(breach.length ? {breach} : {}),
      verdict: breach.length ? '不採用（隔離の破れで全試行無効）' : adopt ? '限定改善（採用の候補）' : rels.every((x) => x === 'better') && controlOk && bytesOk && tokensOk === null ? '不採用（未判定・tokenが測れない）' : verdictOf(rels)};
  }
  return out;
}
