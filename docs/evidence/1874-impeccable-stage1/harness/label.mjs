// #1874 stage 1: aggregate the raw summary (summarize.mjs) and the render measurements (verify.mjs) into the published
// results: results/summary.json (fixtures, degraded deltas, run counts) and results/labels-generated.json.
// Usage: node label.mjs checks <scratch-dir>            -> <scratch-dir>/checks.json (input of verify.mjs)
//        node label.mjs publish <scratch-dir> <evidence-dir>
// The labels are the worker's judgement under PLAN.md; this file records each judgement with the measured value it rests
// on (verify.json itself stays in the scratch directory). Static findings carry only a line number; STATIC_LOC maps each one to
// the element at that line of the page (read from the staged HTML).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [mode, scratch, evidence] = process.argv.slice(2);
const S = path.resolve(scratch);
const raw = JSON.parse(fs.readFileSync(path.join(S, 'summary.json'), 'utf8'));
const CASE_W = {'ui02-exhibition': ['1440x900', '390x844'], 'ui03-dashboard': ['1440x900', '800x1280'], 'ui08-existing-ds': ['1280x800', '390x844']};
// static finding (page|line) -> selector (and text filter) of the element at that source line
const STATIC_LOC = {
  'ui02-exhibition/A-r1|L119': ['h1 > small, h1 > span'], 'ui02-exhibition/A-r2|L146': ['h1 > small, h1 > span'],
  'ui02-exhibition/A-r3|L144': ['h1 > small, h1 > span'], 'ui02-exhibition/B-r1|L118': ['h1 > small, h1 > span'],
  'ui02-exhibition/D-r1|L121': ['h1 > small, h1 > span'], 'ui02-exhibition/D-r2|L136': ['h1 > small, h1 > span'],
  'ui02-exhibition/D-r3|L135': ['h1 > small, h1 > span'], 'ui02-exhibition/D-r3|L138': ['.big small', '（土）'], 'ui02-exhibition/D-r3|L140': ['.big small', '（日）'],
  'ui02-exhibition/E-r1|L161': ['h1 > small, h1 > span'], 'ui02-exhibition/E-r2|L122': ['h1 > small, h1 > span'],
  'ui02-exhibition/E-r3|L108': ['h1 > small, h1 > span'],
  'ui02-exhibition/A-r2|L183': ['.facts'], 'ui02-exhibition/A-r3|L245': ['svg.map'], 'ui02-exhibition/B-r2|L157': ['.facts'],
  'ui02-exhibition/B-r2|L177': ['li', '高校・大学生'], 'ui02-exhibition/B-r2|L178': ['li', '中学生以下・65歳以上'],
  'ui02-exhibition/B-r2|L179': ['li', '障害者手帳'], 'ui02-exhibition/B-r2|L263': ['svg.route'],
  'ui02-exhibition/D-r1|L175': ['li', '高校・大学生'], 'ui02-exhibition/D-r1|L176': ['li', '中学生以下'], 'ui02-exhibition/D-r1|L177': ['li', '65歳以上'],
  'ui02-exhibition/D-r2|L132': ['.hero'], 'ui02-exhibition/D-r2|L172': ['.facts'], 'ui02-exhibition/D-r3|L173': ['.quick'],
  'ui02-exhibition/E-r1|L171': ['.facts'], 'ui03-dashboard/A-r2|L96': ['.tablewrap'],
  'ui02-exhibition/B-r1|L161': ['span.free'], 'ui02-exhibition/D-r2|L138': ['p.when'],
};
const gen = raw.findings.filter((f) => f.kind === 'gen' && f.objective);
const page = (f) => f.id.slice(4);
const sel = (f) => (f.engine === 'browser' ? [f.loc] : STATIC_LOC[`${page(f)}|${f.loc}`]);

if (mode === 'checks') {
  const seen = new Set(); const checks = [];
  for (const f of gen) {
    const s = sel(f);
    if (!s) throw new Error(`no element mapping for static finding ${page(f)} ${f.loc}`);
    const k = `${page(f)}|${s.join('|')}`;
    if (seen.has(k)) continue; seen.add(k);
    for (const w of CASE_W[f.case]) checks.push({key: `${f.rule}|${k}`, file: `/in/${f.id}/index.html`, width: w, selector: s[0], ...(s[1] ? {text: s[1]} : {})});
  }
  fs.writeFileSync(path.join(S, 'checks.json'), JSON.stringify(checks, null, 1));
  console.log(`checks ${checks.length}`);
  process.exit(0);
}

// ---- labels (PLAN.md「真の指摘」) ----------------------------------------------------------------------------------
// Each rule's judgement and the measured basis (values from verify.json, both widths). cramped-padding: the static
// finding text is "children flush against <boundary> (no inset)"; the rule's flush branch (crates/core/src/browser/
// quality.rs:2503-2672 at 89dd7ea1) requires the box padding <= 2px AND no child insulating by >= 4px (child offset,
// padding or margin) AND text flush to the side. The measured inset decides it.
const LABEL = {
  'low-contrast': () => ['真の指摘', '描画の実測で#4b5a55／#d9c68f、15pxの通常の文字で4.3:1（4.5:1未満）。見えている料金の注記'],
  'tiny-text': () => ['真の指摘', '描画の実測11.5px・45字の注文参照（見えている利用者向けの文字）。閾値12px未満・20字超を満たす'],
  'body-text-viewport-edge': (loc, u) => ['真の指摘', `800px幅で本文の箱が画面の端から14pxまで寄る（指摘：${u.snippet.replace(/^.*\((.*)\)$/, '$1')}。幅480px超の閾値16px未満）。見えている注記・凡例の文字`],
  'undersized-ui-text': (loc) => ['誤検出', loc.startsWith('.big small')
    ? '会期の日付の後の曜日（.big small、静的では8.8px）。描画の実測は22.88px（1440px）・14.08px（390px）で、閾値10pxを満たさない'
    : 'h1の中の副題（.5em等、h1はclamp(…vw…)）。描画の実測は14.96〜36px、静的エンジンの値（7.2〜9.92px）と一致せず、閾値10〜11pxを満たさない'],
  'tight-leading': () => ['誤検出', '描画の実測は行の高さ÷字の大きさ＝1.4（34px／47.6px、22px／30.8px）。閾値1.3倍未満を満たさない'],
  'cramped-padding': (loc) => ['誤検出', ({
    '.facts': '箱のpaddingは0だが、子（.row・.wrap等）が内側の余白（paddingか、中央寄せの段）を持ち、文字は枠・地から4px以上離れる（flushの条件を満たさない）',
    'svg.map': 'svgの図は内側に余白を持ち（図形は枠から約28px内側）、文字の子が枠に接していない',
    'svg.route': 'svgの図は内側に余白を持ち、文字の子が枠に接していない',
    '.hero': '全幅の地の帯で、内容は中央の段（左右に余白）にある。文字は地の端から4px以上離れる',
    '.quick': '箱のpaddingは0だが、子の各欄がpaddingを持ち、文字は枠・地から4px以上離れる',
    '.tablewrap': '箱のpaddingは0だが、子のtdが`padding:8px 10px`を持ち、文字は枠から4px以上離れる',
    li: '（子の位置は直接測らず、字の大きさと行の高さからの推定。content areaは書体で変わり、CJKの書体では小さく見積もり過ぎ得る。同じルールのブラウザーのエンジンは両幅で報告していない）料金表の行（罫線は下だけ、地なし）。B-r2はpadding縦2px・字18px・行の高さ33.3pxで、字の下端から罫線まで約9.6px（2px＋半leading 7.65px）。D-r1は.fee liがpadding 0・字19px・行の高さ34.2px（390px幅は18px・32.4px）で約7.2〜7.6px。どちらも子のinline要素が4px以上離れ、flushの条件（子が4px以上離れていない）を満たさない。flushの箱の条件（padding 2px以下）だけなら満たす',
  })[loc] ?? (() => { throw new Error(`no cramped-padding reason for ${loc}`); })()],
};
const units = new Map();
for (const f of gen) {
  const s = sel(f); const loc = s[1] ? `${s[0]}:${s[1]}` : s[0];
  const k = `${page(f)}|${f.rule}|${loc}`;
  const u = units.get(k) ?? {page: page(f), rule: f.rule, location: loc, seen: [], snippet: f.snippet.slice(0, 90)};
  u.seen.push(f.engine + (f.width ? `@${f.width}` : ''));
  units.set(k, u);
}
const out = [...units.values()].map((u) => {
  const [label, reason] = LABEL[u.rule](u.location.startsWith('li:') ? 'li' : u.location, u);
  return {...u, seen: [...new Set(u.seen)].sort(), label, reason,
    existing: label === '真の指摘' ? (u.rule === 'low-contrast' ? '既存で検出済み（#1804のaxe color-contrast:serious:1、同じ画面）' : '既存の記録に対応なし') : null};
}).sort((a, b) => (a.rule + a.page + a.location).localeCompare(b.rule + b.page + b.location));

// ---- fixtures, degraded deltas, run counts -------------------------------------------------------------------------
const E = path.resolve(evidence);
const expected = JSON.parse(fs.readFileSync(path.join(E, 'fixtures/expected.json'), 'utf8')).fixtures;
const fixtures = {};
for (const [k, v] of Object.entries(expected)) {
  const rules = v.rule.split(',');
  const fs_ = raw.findings.filter((f) => f.id === `fix/${k}`);
  const hitBy = [...new Set(fs_.filter((f) => rules.includes(f.rule)).map((f) => f.engine + (f.width ? `@${f.width}` : '')))].sort();
  const result = !v.accuracy ? null : v.defect ? (hitBy.length ? '真の指摘' : '見逃し') : (hitBy.length ? '誤検出' : '正しく無し');
  fixtures[k] = {rule: v.rule, defect: v.defect, hitBy, result, otherRules: [...new Set(fs_.filter((f) => !rules.includes(f.rule)).map((f) => f.rule))].sort()};
}
// A static finding carries a line number, which moves when a variant adds CSS lines; a delta is a finding whose
// (rule, engine, width, selector for browser findings, snippet) does not occur on the original page.
const degraded = {};
const sig = (f) => `${f.rule}|${f.engine}|${f.width}|${f.engine === 'browser' ? f.loc : ''}|${f.snippet}`;
for (const c of Object.keys(CASE_W)) {
  const recs = JSON.parse(fs.readFileSync(path.join(S, 'out/deg', c, 'records.json'), 'utf8'));
  const orig = new Set(raw.findings.filter((f) => f.kind === 'deg' && f.case === c && f.variant === 'original' && f.objective).map(sig));
  for (const r of recs.filter((r) => r.variant !== 'original')) {
    const delta = raw.findings.filter((f) => f.kind === 'deg' && f.case === c && f.variant === r.variant && f.objective && !orig.has(sig(f)));
    const rec = {deltaObjective: Object.fromEntries(Object.entries(delta.reduce((a, f) => ({...a, [f.rule]: (a[f.rule] ?? 0) + 1}), {}))), excluded: r.excluded ?? null};
    // contrast variants: does each low-contrast finding name the colour the variant set (PLAN.md「劣化版」)?
    if (r.kind === 'contrast') {
      const lc = delta.filter((f) => f.rule === 'low-contrast');
      rec.changedColor = r.to.color; rec.lowContrastOnChangedColor = `${lc.filter((f) => f.snippet.includes(r.to.color)).length}/${lc.length}`;
    }
    degraded[`${c}/${r.variant}`] = rec;
  }
}
const runs = raw.runs; const med = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const secs = (p) => runs.filter((r) => r.step.startsWith(p)).map((r) => r.seconds);
const count = (xs) => xs.reduce((a, x) => ({...a, [x]: (a[x] ?? 0) + 1}), {});
const summary = {
  schema: 'asc-1874-stage1-summary/v1',
  binary: {asset: 'impeccable-linux-x64', release: 'engine-v0.1.32', sha256: '739c719efdca8f93e0c7ce1499588c47d26bbde2f8bb63b093cd6a5ccf6a6913',
    expectedFrom: 'skill/scripts/engine-checksums.txt @ 89dd7ea1627fa5a68fc528212293fa9e46ee8972', match: true, version: '0.1.32+engine'},
  image: 'asc-1807-tools:1 sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8',
  rawSummarySha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(S, 'summary.json'))).digest('hex'),
  runs: {targets: new Set(runs.map((r) => r.id)).size, invocations: runs.length, exit: count(runs.map((r) => String(r.exit))),
    unparsed: runs.filter((r) => !r.parsed).length, sarifExecutionSuccessful: count(runs.filter((r) => r.step.endsWith('sarif')).map((r) => String(r.executionSuccessful))),
    sarifScope: '静的の実行だけ（ブラウザーの実行はJSONだけ）',
    secondsMedian: {static: med(secs('static.json')), browserPerWidth: med(secs('b-'))}, secondsMax: {static: Math.max(...secs('static.json')), browserPerWidth: Math.max(...secs('b-'))}},
  findings: {all: raw.findings.length, objective: raw.findings.filter((f) => f.objective).length,
    byKindObjective: count(raw.findings.filter((f) => f.objective).map((f) => f.kind)), generatedByRule: count(raw.findings.filter((f) => f.kind === 'gen').map((f) => f.rule))},
  fixtures, degraded,
};
fs.writeFileSync(path.join(E, 'results/summary.json'), `${JSON.stringify(summary, null, 1)}\n`);
fs.writeFileSync(path.join(E, 'results/labels-generated.json'), `${JSON.stringify({schema: 'asc-1874-stage1-labels/v1',
  note: '#1804の生成物36画面の、客の19件の指摘（画面・ルール・要素で1件）。PLAN.mdの規則で付けた。描画の実測はharness/verify.mjs（asc-1807-tools:1、--network none）、集計はharness/label.mjs',
  units: out}, null, 1)}\n`);
console.log(`units ${out.length}: ${JSON.stringify(count(out.map((u) => `${u.rule}:${u.label}`)))}`);
