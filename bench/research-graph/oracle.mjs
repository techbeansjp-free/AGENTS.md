// #2220 比較研究の独立oracle（素朴なJS実装）。
// SQLもグラフ拡張も使わず、fixtureの配列から問い合わせの定義（docs/evidence/2220-graphqlite-study/README.md の「問い合わせ群」）を
// そのまま幅優先探索で計算する。CTE版・Cypher版の文面を参照しない。
import { canonRows } from './graph-lib.mjs';

export const DEPTH = 8; // Q1・Q2・Q5・Q8の来歴探索の最大辺数
export const REF_DEPTH = 3; // Q4の引用探索の最大辺数
export const FAILED_STATUSES = ['failed', 'excluded', 'inconclusive', 'aborted', 'unknown'];

// 各問い合わせの部分と列（問い合わせfileの宣言と一致しなければならない）。
export const SPEC = {
  Q1: { evidence: ['id:uuid', 'polarity:typed', 'link_id:uuid'], upstream: ['id:uuid'], artifacts: ['id:uuid'] },
  Q2: { claims: ['id:uuid'], criteria: ['id:uuid'], evidence: ['id:uuid'], upstream: ['id:uuid'], implementation: ['id:uuid'] },
  Q3: { runs: ['id:uuid', 'status:typed'] },
  Q4: { researches: ['id:uuid'] },
  Q5: { derived: ['id:uuid'], evidence: ['id:uuid'], claims: ['id:uuid'], decisions: ['id:uuid'], implementation: ['id:uuid'] },
  Q6: { reproductions: ['id:uuid', 'new_run_id:uuid', 'verdict:typed'] },
  Q7: { metrics: ['executor_id:typed', 'run_id:uuid', 'metric_id:uuid', 'value:typed'] },
  Q8: { unsupported: ['id:uuid'], contested: ['id:uuid'], cycle: ['id:uuid'], no_artifact: ['id:uuid'] },
};
const cols = (spec) => spec.map((c) => { const [name, type] = c.split(':'); return { name, type }; });

const T = (v) => (v == null ? { t: 'null', v: null } : { t: 'text', v });
const V = (v) => (v == null ? { t: 'null', v: null } : v);

function index(fx) {
  const rec = new Map(fx.records.map((r) => [r.id, r]));
  const out = new Map();
  const inc = new Map();
  for (const l of fx.links) {
    const k1 = `${l.source}|${l.relation}`;
    const k2 = `${l.target}|${l.relation}`;
    if (!out.has(k1)) out.set(k1, []);
    if (!inc.has(k2)) inc.set(k2, []);
    out.get(k1).push(l);
    inc.get(k2).push(l);
  }
  const kind = (id) => rec.get(id)?.kind;
  const outs = (id, rels) => rels.flatMap((r) => out.get(`${id}|${r}`) ?? []);
  const ins = (id, rels) => rels.flatMap((r) => inc.get(`${id}|${r}`) ?? []);
  return { rec, kind, outs, ins };
}

// startsから、step(id)が返す隣接ノードを辿り、1..maxDepth辺で到達するノードの集合（startsに戻る場合は含む）。
function reach(starts, step, maxDepth) {
  const seen = new Set();
  let frontier = new Set(starts);
  for (let d = 1; d <= maxDepth && frontier.size; d++) {
    const next = new Set();
    for (const id of frontier) for (const n of step(id)) if (!seen.has(n)) { seen.add(n); next.add(n); }
    frontier = next;
  }
  return seen;
}

export function oracle(fx, qid, params) {
  const g = index(fx);
  const up = (id) => g.outs(id, ['DERIVED_FROM']).map((l) => l.target);
  const down = (id) => g.ins(id, ['DERIVED_FROM']).map((l) => l.source);
  const ofKind = (ids, k) => [...ids].filter((id) => g.kind(id) === k);
  const rows = {};
  const p = params;
  switch (qid) {
    case 'Q1': {
      const ev = g.kind(p.id) === 'Claim' ? g.ins(p.id, ['SUPPORTS', 'CONTRADICTS']).filter((l) => g.kind(l.source) === 'Evidence') : [];
      rows.evidence = ev.map((l) => [T(l.source), T(l.relation === 'SUPPORTS' ? 'supports' : 'contradicts'), T(l.id)]);
      const u = reach(new Set(ev.map((l) => l.source)), up, DEPTH);
      rows.upstream = [...u].map((id) => [T(id)]);
      rows.artifacts = ofKind(u, 'Artifact').map((id) => [T(id)]);
      break;
    }
    case 'Q2': {
      const claims = g.kind(p.id) === 'Decision' ? g.ins(p.id, ['INFORMS']).map((l) => l.source).filter((id) => g.kind(id) === 'Claim') : [];
      const crit = claims.flatMap((c) => g.outs(c, ['EVALUATED_AGAINST']).map((l) => l.target)).filter((id) => g.kind(id) === 'Criterion');
      const ev = claims.flatMap((c) => g.ins(c, ['SUPPORTS', 'CONTRADICTS']).map((l) => l.source)).filter((id) => g.kind(id) === 'Evidence');
      const u = reach(new Set(ev), up, DEPTH);
      const impl = g.kind(p.id) === 'Decision' ? g.outs(p.id, ['AUTHORIZES']).map((l) => l.target).filter((id) => g.kind(id) === 'ImplementationRef') : [];
      Object.assign(rows, { claims: claims.map((x) => [T(x)]), criteria: crit.map((x) => [T(x)]), evidence: ev.map((x) => [T(x)]), upstream: [...u].map((x) => [T(x)]), implementation: impl.map((x) => [T(x)]) });
      break;
    }
    case 'Q3': {
      const runs = [];
      if (g.kind(p.id) === 'Research') {
        for (const pr of g.outs(p.id, ['DEFINES']).map((l) => l.target).filter((id) => g.kind(id) === 'Protocol'))
          for (const x of g.outs(pr, ['PLANS']).map((l) => l.target).filter((id) => g.kind(id) === 'Experiment'))
            for (const u of g.outs(x, ['EXECUTED_AS']).map((l) => l.target).filter((id) => g.kind(id) === 'Run')) {
              const st = g.rec.get(u).status ?? 'unknown';
              if (FAILED_STATUSES.includes(st)) runs.push([T(u), T(st)]);
            }
      }
      rows.runs = runs;
      break;
    }
    case 'Q4': {
      const nb = (id) => [...g.outs(id, ['REFERENCES']).map((l) => l.target), ...g.ins(id, ['REFERENCES']).map((l) => l.source)];
      const r = g.kind(p.id) === 'Research' ? reach([p.id], nb, REF_DEPTH) : new Set();
      rows.researches = ofKind(r, 'Research').filter((id) => id !== p.id).map((x) => [T(x)]);
      break;
    }
    case 'Q5': {
      const exists = g.rec.has(p.id);
      const derived = exists ? reach([p.id], down, DEPTH) : new Set();
      const ev = new Set(ofKind(derived, 'Evidence'));
      if (g.kind(p.id) === 'Evidence') ev.add(p.id);
      const claims = new Set([...ev].flatMap((e) => g.outs(e, ['SUPPORTS', 'CONTRADICTS']).map((l) => l.target)).filter((id) => g.kind(id) === 'Claim'));
      const decs = new Set([...claims].flatMap((c) => g.outs(c, ['INFORMS']).map((l) => l.target)).filter((id) => g.kind(id) === 'Decision'));
      const impl = new Set([...decs].flatMap((d) => g.outs(d, ['AUTHORIZES']).map((l) => l.target)).filter((id) => g.kind(id) === 'ImplementationRef'));
      Object.assign(rows, { derived: [...derived].map((x) => [T(x)]), evidence: [...ev].map((x) => [T(x)]), claims: [...claims].map((x) => [T(x)]), decisions: [...decs].map((x) => [T(x)]), implementation: [...impl].map((x) => [T(x)]) });
      break;
    }
    case 'Q6': {
      const out = [];
      if (g.kind(p.id) === 'Run') {
        for (const rp of g.ins(p.id, ['REPRODUCES']).map((l) => l.source).filter((id) => g.kind(id) === 'Reproduction')) {
          const verdict = g.rec.get(rp).status ?? 'unknown';
          const results = g.outs(rp, ['REPRODUCTION_RESULT']).map((l) => l.target).filter((id) => g.kind(id) === 'Run');
          if (!results.length) out.push([T(rp), T(null), T(verdict)]);
          for (const n of results) out.push([T(rp), T(n), T(verdict)]);
        }
      }
      rows.reproductions = out;
      break;
    }
    case 'Q7': {
      const out = [];
      if (g.kind(p.id) === 'Experiment') {
        for (const u of g.outs(p.id, ['EXECUTED_AS']).map((l) => l.target).filter((id) => g.kind(id) === 'Run'))
          for (const m of g.outs(u, ['PRODUCED']).map((l) => l.target).filter((id) => g.kind(id) === 'Metric'))
            out.push([T(g.rec.get(u).executor_id), T(u), T(m), V(g.rec.get(m).value)]);
      }
      rows.metrics = out;
      break;
    }
    case 'Q8': {
      const inR = fx.records.filter((r) => r.research_id === p.rid);
      const claims = inR.filter((r) => r.kind === 'Claim').map((r) => r.id);
      const has = (c, rel) => g.ins(c, [rel]).some((l) => g.kind(l.source) === 'Evidence');
      rows.unsupported = claims.filter((c) => !has(c, 'SUPPORTS')).map((x) => [T(x)]);
      rows.contested = claims.filter((c) => has(c, 'SUPPORTS') && has(c, 'CONTRADICTS')).map((x) => [T(x)]);
      rows.cycle = inR.map((r) => r.id).filter((id) => reach([id], up, DEPTH).has(id)).map((x) => [T(x)]);
      rows.no_artifact = inR.filter((r) => r.kind === 'Evidence').map((r) => r.id)
        .filter((e) => !ofKind(reach([e], up, DEPTH), 'Artifact').length).map((x) => [T(x)]);
      break;
    }
    default: throw new Error(`unknown query ${qid}`);
  }
  const res = {};
  for (const [part, spec] of Object.entries(SPEC[qid])) res[part] = canonRows(cols(spec), rows[part] ?? []);
  return res;
}

// 手で書いた期待値（名前で書く）を、fixtureのIDで正規化した形にする。
export function expandGolden(fx, qid, expectedByName) {
  const id = (n) => { if (!(n in fx.names)) throw new Error(`golden-expected: unknown name ${n}`); return fx.names[n]; };
  const res = {};
  for (const [part, spec] of Object.entries(SPEC[qid])) {
    const c = cols(spec);
    const rows = (expectedByName[part] ?? []).map((row) => (Array.isArray(row) ? row : [row]).map((cell, i) => {
      if (c[i].type === 'uuid') return cell == null ? { t: 'null', v: null } : { t: 'text', v: id(cell) };
      if (cell === null) return { t: 'null', v: null };
      if (typeof cell === 'object') return cell; // 型付きの値 {t, v}
      return { t: 'text', v: cell };
    }));
    if (!(part in expectedByName)) throw new Error(`golden-expected: ${qid} lacks part ${part}`);
    res[part] = canonRows(c, rows);
  }
  return res;
}
