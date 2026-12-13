// #2220 比較研究のfixture。
// golden：手で設計した小さなfixture。期待値は oracle/golden-expected.json に手で書いた（SQL・Cypher・JS oracleの出力を写していない）。
// generate：seed固定の合成fixture。期待値は oracle.mjs（SQLを使わない素朴なJS実装）で求める。
import { mulberry32 } from './graph-lib.mjs';

// 名前から決まるUUIDv7の形のID（version 7、variant 10xx）。時刻部分は固定で、時系列の意味を持たせない。
const recId = (i) => `01936a00-0000-7000-8000-${i.toString(16).padStart(12, '0')}`;
const linkId = (i) => `01936a00-0000-7000-9000-${i.toString(16).padStart(12, '0')}`;

// ---- golden fixture ----
// [名前, 種別, 研究, 属性]。研究はResearchの名前、nullは研究に属さない。属性の値は型付き（{t,v}）。
const R = (name, kind, research, attrs = {}) => ({ name, kind, research, ...attrs });
const GOLDEN_RECORDS = [
  // 研究R1と、引用関係（Q4）だけを持つ研究
  R('R1', 'Research', 'R1', { title: 'グラフ拡張の比較' }),
  R('R2', 'Research', 'R2', { title: '先行研究 🧪' }),
  R('R3', 'Research', 'R3'), R('R4', 'Research', 'R4'), R('R6', 'Research', 'R6'),
  R('R7', 'Research', 'R7'), R('R8', 'Research', 'R8'),
  R('H1', 'Hypothesis', 'R1'), R('P1', 'Protocol', 'R1'), R('K1', 'Criterion', 'R1'), R('X1', 'Experiment', 'R1'),
  // 実行（Q3・Q7）。statusのNULLは不明、executor_idはNULL・日本語・NFCとNFDを含む
  R('U1', 'Run', 'R1', { status: 'succeeded', executor_id: 'alice' }),
  R('U2', 'Run', 'R1', { status: 'failed', executor_id: 'bob' }),
  R('U3', 'Run', 'R1', {}),
  R('U4', 'Run', 'R1', { status: 'excluded', executor_id: 'ユーザー' }),
  R('U5', 'Run', 'R1', { status: 'succeeded', executor_id: 'é' }),
  R('U6', 'Run', 'R1', { status: 'succeeded', executor_id: 'é' }),
  R('U7', 'Run', 'R1', { status: 'inconclusive', executor_id: 'alice' }),
  R('U8', 'Run', 'R1', { status: 'succeeded', executor_id: 'carol' }),
  // 計測値（Q7）。integer 3・real 3.0・text '3'・integer 0・NULLを区別する
  R('M1', 'Metric', 'R1', { value: { t: 'integer', v: 3 } }),
  R('M2', 'Metric', 'R1', { value: { t: 'real', v: 3 } }),
  R('M3', 'Metric', 'R1', {}),
  R('M4', 'Metric', 'R1', { value: { t: 'integer', v: 0 } }),
  R('M5', 'Metric', 'R1', { value: { t: 'real', v: 2.5 } }),
  R('M6', 'Metric', 'R1', { value: { t: 'text', v: '3' } }),
  // 原本と来歴（Q1・Q2・Q5・Q8）
  R('A1', 'Artifact', 'R1'), R('A2', 'Artifact', 'R1'), R('A3', 'Artifact', null), R('A4', 'Artifact', 'R1'),
  R('O1', 'Observation', 'R1'), R('O2', 'Observation', 'R1'),
  R('N1', 'Analysis', 'R1'), R('N2', 'Analysis', 'R1'), R('N3', 'Analysis', 'R1'), R('N4', 'Analysis', 'R1'),
  ...Array.from({ length: 9 }, (_, i) => R(`D${i + 1}`, 'Observation', 'R1')),
  R('E1', 'Evidence', 'R1'), R('E2', 'Evidence', 'R1'), R('E3', 'Evidence', 'R1'),
  R('E4', 'Evidence', 'R1'), R('E5', 'Evidence', 'R1'), R('E6', 'Evidence', 'R1'), R('E7', 'Evidence', 'R1'),
  R('C1', 'Claim', 'R1'), R('C2', 'Claim', 'R1'), R('C3', 'Claim', 'R1'), R('C4', 'Claim', 'R1'),
  R('DC1', 'Decision', 'R1'), R('DC2', 'Decision', 'R1'), R('I1', 'ImplementationRef', 'R1'),
  // 再現（Q6）。verdictはstatusに持つ
  R('RP1', 'Reproduction', 'R1', { status: 'reproduced' }),
  R('RP2', 'Reproduction', 'R1', { status: 'not_reproducible' }),
  R('RP3', 'Reproduction', 'R1', {}),
  // 別研究R2の記録（研究の範囲の検査）
  R('P2', 'Protocol', 'R2'), R('X2', 'Experiment', 'R2'),
  R('U9', 'Run', 'R2', { status: 'failed', executor_id: 'alice' }),
  R('M9', 'Metric', 'R2', { value: { t: 'integer', v: 9 } }),
  R('C9', 'Claim', 'R2'),
];
// [source, relation, target, 名前?]。同じ組を2回書いたものは別のlink_idを持つ重複辺。名前は期待値でlink_idを指すときだけ付ける。
const GOLDEN_LINKS = [
  ['R1', 'DEFINES', 'H1'], ['R1', 'DEFINES', 'P1'], ['P1', 'SETS_CRITERION', 'K1'], ['P1', 'PLANS', 'X1'], ['X1', 'TESTS', 'H1'],
  ...['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8'].map((u) => ['X1', 'EXECUTED_AS', u]),
  ['U1', 'PRODUCED', 'M1'], ['U1', 'PRODUCED', 'M1'], ['U1', 'PRODUCED', 'M2'], ['U2', 'PRODUCED', 'M3'],
  ['U5', 'PRODUCED', 'M4'], ['U6', 'PRODUCED', 'M5'], ['U4', 'PRODUCED', 'M6'],
  ['U1', 'PRODUCED', 'O1'], ['U1', 'PRODUCED', 'O2'],
  // 来歴：複数経路（O2はA1とA2の両方から、N1はO1とO2の両方から）
  ['O1', 'DERIVED_FROM', 'A1'], ['O2', 'DERIVED_FROM', 'A1'], ['O2', 'DERIVED_FROM', 'A2'],
  ['N1', 'DERIVED_FROM', 'O1'], ['N1', 'DERIVED_FROM', 'O2'], ['N2', 'DERIVED_FROM', 'O2'],
  ['E1', 'DERIVED_FROM', 'N1'], ['E2', 'DERIVED_FROM', 'N2'], ['E3', 'DERIVED_FROM', 'N2'],
  // 不正な来歴の循環（N3→N4→N3）
  ['E5', 'DERIVED_FROM', 'N3'], ['N3', 'DERIVED_FROM', 'N4'], ['N4', 'DERIVED_FROM', 'N3'],
  // 深さ：E6→D1→…→D9→A4（A4までの距離は10）
  ['E6', 'DERIVED_FROM', 'D1'],
  ...Array.from({ length: 8 }, (_, i) => [`D${i + 1}`, 'DERIVED_FROM', `D${i + 2}`]),
  ['D9', 'DERIVED_FROM', 'A4'],
  // 深さの境界：E7→D3→…→D9→A4（A4までの距離はちょうど8）
  ['E7', 'DERIVED_FROM', 'D3'],
  ['N1', 'PRODUCES_EVIDENCE', 'E1'], ['N2', 'PRODUCES_EVIDENCE', 'E2'], ['N2', 'PRODUCES_EVIDENCE', 'E3'],
  // 支持・反証（E1→C1は重複辺）
  ['E1', 'SUPPORTS', 'C1', 'S1a'], ['E1', 'SUPPORTS', 'C1', 'S1b'], ['E2', 'SUPPORTS', 'C1', 'S2'], ['E3', 'CONTRADICTS', 'C1', 'X3'],
  ['E4', 'SUPPORTS', 'C2', 'S4'], ['E5', 'SUPPORTS', 'C4', 'S5'], ['E6', 'SUPPORTS', 'C4', 'S6'],
  ['C1', 'EVALUATED_AGAINST', 'K1'], ['C2', 'EVALUATED_AGAINST', 'K1'],
  ['C1', 'INFORMS', 'DC1'], ['C2', 'INFORMS', 'DC1'], ['C3', 'INFORMS', 'DC2'], ['DC1', 'AUTHORIZES', 'I1'],
  ['RP1', 'REPRODUCES', 'U1'], ['RP1', 'REPRODUCTION_RESULT', 'U8'], ['RP2', 'REPRODUCES', 'U1'], ['RP3', 'REPRODUCES', 'U2'],
  // 引用（Q4）：循環R1→R2→R3→R1、複数経路R1→R3、重複辺R1→R2、自己引用R2→R2、鎖R3→R6→R7→R8
  ['R1', 'REFERENCES', 'R2'], ['R1', 'REFERENCES', 'R2'], ['R2', 'REFERENCES', 'R3'], ['R3', 'REFERENCES', 'R1'],
  ['R1', 'REFERENCES', 'R3'], ['R2', 'REFERENCES', 'R2'], ['R3', 'REFERENCES', 'R6'], ['R6', 'REFERENCES', 'R7'], ['R7', 'REFERENCES', 'R8'],
  // 別研究
  ['R2', 'DEFINES', 'P2'], ['P2', 'PLANS', 'X2'], ['X2', 'EXECUTED_AS', 'U9'], ['U9', 'PRODUCED', 'M9'],
];

export function goldenFixture() {
  const ids = new Map(GOLDEN_RECORDS.map((r, i) => [r.name, recId(i + 1)]));
  const records = GOLDEN_RECORDS.map((r) => ({
    id: ids.get(r.name), name: r.name, kind: r.kind, research_id: r.research ? ids.get(r.research) : null,
    status: r.status ?? null, executor_id: r.executor_id ?? null, title: r.title ?? null, value: r.value ?? null,
  }));
  const linkNames = [];
  const links = GOLDEN_LINKS.map(([s, rel, t, label], i) => {
    if (!ids.has(s) || !ids.has(t)) throw new Error(`golden link endpoint missing: ${s} ${t}`);
    const name = label ?? `L${i + 1}`;
    linkNames.push([name, linkId(i + 1)]);
    return { id: linkId(i + 1), name, source: ids.get(s), relation: rel, target: ids.get(t) };
  });
  return { name: 'golden', records, links, names: Object.fromEntries([...ids, ...linkNames]) };
}

// ---- 合成fixture ----
// 研究1件あたり約100記録。種別・関係は許可表に従い、来歴の循環・重複辺・NULL・型の違い・Unicodeを一定の割合で含む。
const EXECUTORS = ['alice', 'bob', 'carol', 'ユーザー', 'é', 'é', null];
const STATUSES = ['succeeded', 'succeeded', 'succeeded', 'failed', 'excluded', 'inconclusive', 'aborted', null];
const VERDICTS = ['reproduced', 'not_reproduced', 'not_reproducible', null];

export function generateFixture({ seed = 2220, nodes = 1000 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const some = (a, k) => Array.from({ length: k }, () => pick(a));
  const records = [];
  const links = [];
  let ri = 0;
  let li = 0;
  const add = (kind, research, attrs = {}) => {
    const id = recId(++ri);
    records.push({ id, kind, research_id: research ?? id, status: null, executor_id: null, title: null, value: null, ...attrs });
    return id;
  };
  const link = (s, rel, t) => links.push({ id: linkId(++li), source: s, relation: rel, target: t });
  const nResearch = Math.max(2, Math.round(nodes / 100));
  const researches = [];
  for (let k = 0; k < nResearch; k++) {
    const r = add('Research', null, { title: `研究 ${k}` });
    researches.push(r);
    const h = add('Hypothesis', r); const p = add('Protocol', r); const crit = add('Criterion', r); const x = add('Experiment', r);
    link(r, 'DEFINES', h); link(r, 'DEFINES', p); link(p, 'SETS_CRITERION', crit); link(p, 'PLANS', x); link(x, 'TESTS', h);
    const runs = Array.from({ length: 15 }, () => add('Run', r, { status: pick(STATUSES), executor_id: pick(EXECUTORS) }));
    for (const u of runs) link(x, 'EXECUTED_AS', u);
    for (const u of runs) {
      const v = rnd();
      const value = v < 0.1 ? null : v < 0.4 ? { t: 'integer', v: Math.floor(rnd() * 10) } : v < 0.9 ? { t: 'real', v: Math.round(rnd() * 40) / 4 } : { t: 'text', v: String(Math.floor(rnd() * 10)) };
      const m = add('Metric', r, { value });
      link(u, 'PRODUCED', m);
      if (rnd() < 0.05) link(u, 'PRODUCED', m);
    }
    const arts = Array.from({ length: 12 }, () => add('Artifact', r));
    const obs = [];
    for (let i = 0; i < 20; i++) {
      const o = add('Observation', r);
      link(pick(runs), 'PRODUCED', o);
      // 一部は既存の観測から派生させ、深い鎖を作る
      if (obs.length && rnd() < 0.4) link(o, 'DERIVED_FROM', obs[obs.length - 1]);
      else for (const a of new Set(some(arts, 1 + Math.floor(rnd() * 2)))) link(o, 'DERIVED_FROM', a);
      obs.push(o);
    }
    const ans = [];
    for (let i = 0; i < 10; i++) {
      const n = add('Analysis', r);
      for (const o of new Set(some(obs, 1 + Math.floor(rnd() * 3)))) link(n, 'DERIVED_FROM', o);
      if (ans.length && rnd() < 0.15) { const prev = pick(ans); link(n, 'DERIVED_FROM', prev); if (rnd() < 0.5) link(prev, 'DERIVED_FROM', n); }
      ans.push(n);
    }
    const claims = Array.from({ length: 5 }, () => add('Claim', r));
    for (let i = 0; i < 10; i++) {
      const e = add('Evidence', r);
      if (rnd() < 0.85) for (const n of new Set(some(ans, 1 + Math.floor(rnd() * 2)))) { link(e, 'DERIVED_FROM', n); link(n, 'PRODUCES_EVIDENCE', e); }
      const c = pick(claims);
      const rel = rnd() < 0.75 ? 'SUPPORTS' : 'CONTRADICTS';
      link(e, rel, c);
      if (rnd() < 0.1) link(e, rel, c);
    }
    const decs = Array.from({ length: 2 }, () => add('Decision', r));
    const impl = add('ImplementationRef', r);
    link(decs[0], 'AUTHORIZES', impl);
    for (const c of claims) { if (rnd() < 0.8) link(c, 'INFORMS', pick(decs)); if (rnd() < 0.7) link(c, 'EVALUATED_AGAINST', crit); }
    for (let i = 0; i < 3; i++) {
      const rp = add('Reproduction', r, { status: pick(VERDICTS) });
      link(rp, 'REPRODUCES', pick(runs));
      if (rnd() < 0.6) link(rp, 'REPRODUCTION_RESULT', pick(runs));
    }
  }
  for (const r of researches) for (let i = 0; i < 2; i++) if (rnd() < 0.7) link(r, 'REFERENCES', pick(researches));
  // 問い合わせの引数：研究ごとに決まった記録を選ぶ（最初の3研究）。
  const byKind = (research, kind) => records.filter((x) => x.research_id === research && x.kind === kind).map((x) => x.id);
  const cases = { Q1: [], Q2: [], Q3: [], Q4: [], Q5: [], Q6: [], Q7: [], Q8: [] };
  // 再現されたRunの一覧（REPRODUCESの先、重複を除き最初に現れた順）。研究ごとに作り直さない。
  const reproducedTargets = [...new Set(links.filter((l) => l.relation === 'REPRODUCES').map((l) => l.target))];
  for (const r of researches.slice(0, 3)) {
    for (const c of byKind(r, 'Claim').slice(0, 2)) cases.Q1.push({ id: c });
    for (const d of byKind(r, 'Decision')) cases.Q2.push({ id: d });
    cases.Q3.push({ id: r }); cases.Q4.push({ id: r }); cases.Q8.push({ rid: r });
    for (const a of byKind(r, 'Artifact').slice(0, 2)) cases.Q5.push({ id: a });
    cases.Q5.push({ id: byKind(r, 'Analysis')[0] }); cases.Q5.push({ id: byKind(r, 'Evidence')[0] });
    // 再現されたRunを優先し、再現の無いRunも1件含める
    // 研究のRun一覧は1回だけ作る（再現先ごとに全記録を走査しない）。選ぶ順序と結果は変えない。
    const runs = byKind(r, 'Run');
    const runSet = new Set(runs);
    const reproduced = reproducedTargets.filter((u) => runSet.has(u));
    const reproducedSet = new Set(reproduced);
    for (const u of reproduced.slice(0, 2)) cases.Q6.push({ id: u });
    cases.Q6.push({ id: runs.find((u) => !reproducedSet.has(u)) });
    cases.Q7.push({ id: byKind(r, 'Experiment')[0] });
  }
  return { name: `generated-seed${seed}-n${nodes}`, seed, records, links, cases };
}
