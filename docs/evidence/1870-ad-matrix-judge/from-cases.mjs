// #1869 cases.json（asc-ad-cases/v1）の各行列を、判定器の入力（asc-ad-model/v1）へ変換する。
// 期待値はcases.jsonから読み、複製しない。cases.jsonの根拠は行列単位の文章なので、kind: syntheticの根拠として全セルに掛ける。
import { MODEL_SCHEMA } from './judge.mjs';

const split = (s) => {
  const m = /^(\S+)\s+(.+)$/.exec(s);
  return m ? { id: m[1], text: m[2] } : { id: s, text: s };
};
const sourceOf = (s) => (s === undefined || s.includes('承認済み') ? 'approved' : s.includes('観測') ? 'observed' : s.includes('推定') ? 'inferred' : s);
const scopeOf = (name) => (name.includes('含む') ? 'include' : name.includes('だけ') ? 'exclude' : null);

// v: frs・dps・matrix・evidence・constraintsを持つcases.jsonの要素。frSource: 文字列のFRの出典。
export function toModel(cases, id, v, { frSource, pairing = 'declared', condition, scope, evidence } = {}) {
  const frs = v.frs.map((f) => (typeof f === 'string' ? { ...split(f), source: frSource } : { id: f.id, text: f.text, source: sourceOf(f.source) }));
  const dps = (v.dps ?? [...v.matrix[0]].map((_, j) => `DP${j + 1}`)).map((d) => (typeof d === 'string' ? split(d) : { id: d.id, text: d.text }));
  const texts = evidence ?? v.evidence ?? [`${id}の記号の行列（合成）`];
  const ev = texts.map((t, i) => ({ id: `E${i + 1}`, kind: 'synthetic', text: t }));
  const cells = {};
  v.matrix.forEach((row, i) =>
    [...row].forEach((ch, j) => {
      const key = `${frs[i].id}/${dps[j].id}`;
      if (ch === '?') cells[key] = { reason: 'cases.json（合成）で未確認のセル' };
      if (ch === 'C') cells[key] = { condition };
    }),
  );
  const model = {
    schema: MODEL_SCHEMA,
    id,
    kind: 'design-matrix',
    targetSha: cases.base,
    level: id,
    frs,
    dps,
    matrix: v.matrix,
    evidence: ev,
    matrixEvidence: ev.map((e) => e.id),
    cells,
    constraints: (v.constraints ?? []).map((t, i) => ({ id: `K${i + 1}`, text: t })),
  };
  if (pairing === 'declared') {
    const n = Math.min(frs.length, dps.length);
    model.pairing = { pairs: Array.from({ length: n }, (_, i) => [frs[i].id, dps[i].id]), basis: cases.legend.pairing };
  }
  if (scope) model.scope = { conditions: { [condition]: scope } };
  return model;
}

// 行列を持つ期待値の一覧（#1869 verify-cases.mjsと同じ範囲）と、比較・非適用の入力を返す。
export function fromCases(cases) {
  const entries = [];
  for (const s of cases.structural) {
    if (s.expected.byScope) {
      for (const [name, structure] of Object.entries(s.expected.byScope)) {
        const scope = scopeOf(name);
        entries.push({ label: `${s.id} ${name}`, expected: { structure }, model: toModel(cases, `${s.id} ${name}`, s, { frSource: 'symbol', condition: s.condition, ...(scope ? { scope } : {}) }) });
      }
    } else if (s.matrix) {
      const pairing = s.pairing === '未宣言' ? 'undeclared' : 'declared';
      entries.push({ label: s.id, expected: { ...s.expected, structure: s.expected.class }, model: toModel(cases, s.id, s, { frSource: 'symbol', pairing }) });
    }
  }
  for (const d of cases.design) {
    entries.push({ label: `${d.id} main`, expected: { structure: d.expected.structure }, model: toModel(cases, `${d.id} main`, d) });
    if (d.children) {
      const parentSource = sourceOf(d.frs[0].source);
      entries.push({ label: `${d.id} children`, expected: { structure: d.children.structure }, model: toModel(cases, `${d.id} children`, d.children, { frSource: parentSource, evidence: d.evidence }) });
    }
    for (const [label, v] of [['flip', d.flip], ['proposal', d.proposal], ['alternative', d.alternative], ...(d.flips ?? []).map((f, i) => [`flips[${i}]`, f])]) {
      if (v) entries.push({ label: `${d.id} ${label}`, expected: { structure: v.expected.structure }, model: toModel(cases, `${d.id} ${label}`, v) });
    }
  }
  const s13 = cases.structural.find((s) => s.id === 'AD-S13');
  const comparisons = [
    {
      label: 'AD-S13',
      expected: { structure: s13.expected.class },
      before: toModel(cases, 'AD-S13', s13.before, { frSource: 'symbol' }),
      after: toModel(cases, 'AD-S13', s13.after, { frSource: 'symbol' }),
    },
  ];
  const s14 = cases.structural.find((s) => s.id === 'AD-S14');
  const notApplicable = [{ label: 'AD-S14', expected: { structure: s14.expected.class }, model: { schema: MODEL_SCHEMA, id: 'AD-S14', kind: 'import-graph', input: s14.input } }];
  return { entries, comparisons, notApplicable };
}
