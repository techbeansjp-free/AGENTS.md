// #1869 cases.json の構造の期待値を、README.mdの「構造判定の手順」で計算して照合する。
// 照合するのは区分の計算（前提2〜5と手順3〜5）だけ。前提1（FRの出典）と、対の選び方による分類の比較は実装しない。
// この記録の再現用で、#1870の判定器ではない。使い方: node verify-cases.mjs [cases.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'cases.json');
const cases = JSON.parse(fs.readFileSync(file, 'utf8'));

// conditional: 'X'（範囲に含む）, '0'（範囲外）, null（範囲未宣言）
export function classify(matrix, { pairing, conditional = null } = {}) {
  const n = matrix.length;
  const k = matrix[0].length;
  if (pairing === '未宣言') return { class: 'ambiguous-pairing' };
  if (n > k) return { class: 'insufficient-dp' };
  if (k > n) return { class: 'redundant' };
  if (conditional === null && matrix.some((row) => row.includes('C'))) return { class: 'undetermined', reason: 'scope' };
  const cell = (ch, unknownAsX) => ch === 'X' || (ch === 'C' && conditional === 'X') || (ch === '?' && unknownAsX);
  for (let i = 0; i < n; i++) {
    if (matrix[i][i] === '?') return { class: 'undetermined', reason: 'diagonal-unknown' };
    if (!cell(matrix[i][i], false)) return { class: 'invalid-pairing' };
  }
  const run = (unknownAsX) => {
    const out = Array.from({ length: n }, () => []);
    const indeg = new Array(n).fill(0);
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i !== j && cell(matrix[i][j], unknownAsX)) { out[j].push(i); indeg[i]++; off++; }
    }
    const queue = [...Array(n).keys()].filter((v) => indeg[v] === 0);
    const order = [];
    while (queue.length) { const v = queue.shift(); order.push(v); for (const w of out[v]) if (--indeg[w] === 0) queue.push(w); }
    if (order.length < n) return { class: 'coupled' };
    return off ? { class: 'decoupled', order } : { class: 'uncoupled' };
  };
  const hasUnknown = matrix.some((row) => row.includes('?'));
  const low = run(false);
  if (!hasUnknown) return low;
  if (low.class === 'coupled') return { class: 'coupled', partial: true };
  const high = run(true);
  if (low.class === high.class) return { ...high, partial: true };
  return { class: 'undetermined', bounds: [low.class, high.class] };
}

// 照合する件数。cases.jsonで行列を足し引きしたら、この値とREADMEの件数を同時に直す。
const EXPECTED_CHECKED = 52;
const NO_MATRIX = ['AD-S13', 'AD-S14'];
let checked = 0;
const noMatrix = [];
const failures = [];
const check = (label, matrix, expected, options, frs, dps) => {
  if (typeof expected !== 'string') { failures.push(label + ': 構造の期待値がない'); return; }
  if (!matrix) { noMatrix.push(label); return; }
  if (matrix.some((row) => row.length !== matrix[0].length)) failures.push(label + ': 行の長さがそろわない');
  if (frs && frs.length !== matrix.length) failures.push(label + ': frsと行数が違う');
  if (dps && dps.length !== matrix[0].length) failures.push(label + ': dpsと列数が違う');
  const got = classify(matrix, options);
  checked++;
  if (got.class !== expected) failures.push(`${label}: expected ${expected}, got ${got.class}`);
};
const scopeOf = (name) => (name.includes('含む') ? 'X' : name.includes('だけ') ? '0' : null);

for (const s of cases.structural) {
  if (s.expected.byScope) {
    for (const [name, expected] of Object.entries(s.expected.byScope)) check(`${s.id} ${name}`, s.matrix, expected, { conditional: scopeOf(name) }, s.frs, s.dps);
  } else {
    check(s.id, s.matrix, s.expected.class, { pairing: s.pairing }, s.frs, s.dps);
  }
}
for (const d of cases.design) {
  check(`${d.id} main`, d.matrix, d.expected.structure, {}, d.frs, d.dps);
  if (d.children) check(`${d.id} children`, d.children.matrix, d.children.structure, {}, d.children.frs, d.children.dps);
  for (const [label, v] of [['flip', d.flip], ['proposal', d.proposal], ['alternative', d.alternative], ...(d.flips ?? []).map((f, i) => [`flips[${i}]`, f])]) {
    if (!v) continue;
    for (const key of ['frs', 'dps', 'constraints', 'evidence']) if (v[key] === undefined) failures.push(`${d.id} ${label}: ${key}がない（継承しない）`);
    check(`${d.id} ${label}`, v.matrix, v.expected?.structure, {}, v.frs, v.dps);
  }
}
if (checked !== EXPECTED_CHECKED) failures.push(`照合した件数が${checked}（期待${EXPECTED_CHECKED}）`);
if (noMatrix.join() !== NO_MATRIX.join()) failures.push(`行列のない期待値: ${noMatrix.join()}（期待${NO_MATRIX.join()}）`);
console.log(JSON.stringify({ file: path.basename(file), checked, failures }, null, 1));
process.exitCode = failures.length ? 1 : 0;
