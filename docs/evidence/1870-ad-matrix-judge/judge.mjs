// #1870 設計行列（FR×DP）の構造判定器の試作。#1869の分析契約（docs/evidence/1869-ad-contract/README.md）に従う。
// Node標準libraryだけを使い、外部通信・DB・乱数・時刻を使わない（同じ入力に同じ出力）。
// 使い方:
//   node judge.mjs <model.json> [--repo <git-dir>]
//   node judge.mjs --compare <before.json> <after.json> [--repo <git-dir>]
// 終了コード: 0 判定を出力した（分類不能・未判定を含む）、2 不正入力、1 使い方・読込みの誤り。
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MODEL_SCHEMA = 'asc-ad-model/v1';
export const RESULT_SCHEMA = 'asc-ad-judgement/v1';
export const COMPARE_SCHEMA = 'asc-ad-comparison/v1';
export const MAX_SIZE = 500;
export const MAX_ALTERNATIVES = 16;
export const MAX_EVIDENCE = 5000;
// 設計行列ではないと宣言された入力の種類（not-applicableを返す）。それ以外のkindは不正入力。
export const NON_MATRIX_KINDS = new Set(['import-graph', 'dsm']);
export const SCOPE_NOTE =
  '入力モデルの構造を検査した結果であり、独立公理の成立、モデル（FR/DPの抽出・セル・根拠の内容）の正しさ、制約の充足、設計の妥当性は判定していない';

const CELLS = new Set(['X', '0', '?', 'C']);
const FR_SOURCES = new Set(['approved', 'observed', 'inferred', 'symbol']);
const BASES = new Set(['requirement', 'design-choice', 'unexplained']);
const SCOPE_VALUES = new Set(['include', 'exclude']);
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const ID = /^[^\s/]+$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// 継承したpropertyを読まない（条件名がconstructor等でも範囲を宣言したと扱わない）
const own = (o, k) => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const text = (v) => typeof v === 'string' && v.trim() !== '';
const posInt = (v) => Number.isInteger(v) && v > 0;
export const cellKey = (fr, dp) => `${fr}/${dp}`;

// 入力の検査。空配列なら妥当。resolverは { commitExists(sha), readFile(sha, path) -> string|null }。
export function validate(m, { resolver } = {}) {
  if (!isObj(m)) return ['入力がobjectではない'];
  const errors = [];
  const err = (msg) => errors.push(msg);
  if (m.schema !== MODEL_SCHEMA) err(`schemaが${MODEL_SCHEMA}ではない`);
  if (!text(m.id)) err('idがない');
  if (!text(m.kind)) err('kindがない');
  if (m.kind !== 'design-matrix') {
    if (text(m.kind) && !NON_MATRIX_KINDS.has(m.kind)) err(`kindが不正: ${m.kind}（design-matrix・${[...NON_MATRIX_KINDS].join('・')}）`);
    return errors;
  }
  if (typeof m.targetSha !== 'string' || !SHA.test(m.targetSha)) err('targetShaが40桁または64桁の16進ではない');
  if (!text(m.level)) err('level（階層・粒度）がない');

  const ids = (list, name) => {
    const seen = new Set();
    if (!Array.isArray(list) || list.length === 0) {
      err(`${name}が空、または配列ではない`);
      return seen;
    }
    if (list.length > MAX_SIZE) err(`${name}が${MAX_SIZE}件を超える（${list.length}件）`);
    list.forEach((v, i) => {
      if (!isObj(v) || typeof v.id !== 'string' || !ID.test(v.id)) return err(`${name}[${i}]のidが不正（空白・/を含まない文字列）`);
      if (seen.has(v.id)) err(`${name}のidが重複: ${v.id}`);
      seen.add(v.id);
      if (!text(v.text)) err(`${name} ${v.id}のtextがない`);
    });
    return seen;
  };
  const frIds = ids(m.frs, 'frs');
  const dpIds = ids(m.dps, 'dps');
  for (const fr of Array.isArray(m.frs) ? m.frs : []) {
    if (isObj(fr) && fr.source !== undefined && !FR_SOURCES.has(fr.source)) err(`FR ${fr.id}のsourceが不正: ${fr.source}`);
  }
  for (const dp of Array.isArray(m.dps) ? m.dps : []) {
    if (isObj(dp) && dp.changeScope !== undefined && !text(dp.changeScope)) err(`DP ${dp.id}のchangeScopeが空`);
  }

  // 根拠
  const evIds = new Set();
  if (!Array.isArray(m.evidence)) err('evidenceが配列ではない');
  else if (m.evidence.length > MAX_EVIDENCE) err(`evidenceが${MAX_EVIDENCE}件を超える`);
  for (const [i, e] of (Array.isArray(m.evidence) ? m.evidence : []).entries()) {
    if (!isObj(e) || typeof e.id !== 'string' || !ID.test(e.id)) {
      err(`evidence[${i}]のidが不正`);
      continue;
    }
    if (evIds.has(e.id)) err(`evidenceのidが重複: ${e.id}`);
    evIds.add(e.id);
    const at = `evidence ${e.id}`;
    if (e.kind === 'spec') {
      if (!text(e.section)) err(`${at}: specにsection（仕様節）がない`);
    } else if (e.kind === 'code' || e.kind === 'test') {
      if (!text(e.path)) err(`${at}: ${e.kind}にpathがない`);
      if (e.sha === undefined) err(`${at}: ${e.kind}にshaがない`);
    } else if (e.kind === 'measurement') {
      if (!text(e.command) || !text(e.result)) err(`${at}: measurementにcommandとresultがない`);
    } else if (e.kind === 'synthetic') {
      if (!text(e.text)) err(`${at}: syntheticにtextがない`);
    } else {
      err(`${at}: kindが不正: ${e.kind}`);
    }
    if (e.path !== undefined && !text(e.path)) err(`${at}: pathが空`);
    if (text(e.path) && e.sha === undefined) err(`${at}: pathにshaがない`);
    if (e.sha !== undefined) {
      if (typeof e.sha !== 'string' || !SHA.test(e.sha)) err(`${at}: shaが不正`);
      else if (e.sha !== m.targetSha) err(`${at}: 古いSHA（${e.sha}）。対象SHA ${m.targetSha}の根拠ではない`);
    }
    if (e.line !== undefined && !posInt(e.line)) err(`${at}: lineが正の整数ではない`);
    if (e.symbol !== undefined && !text(e.symbol)) err(`${at}: symbolが空`);
  }
  const refs = (list, at) => {
    if (!Array.isArray(list) || list.length === 0 || list.some((x) => typeof x !== 'string')) return err(`${at}: evidenceが空、または文字列の配列ではない`);
    for (const id of list) if (!evIds.has(id)) err(`${at}: 存在しない根拠の参照: ${id}`);
  };
  if (m.matrixEvidence !== undefined) refs(m.matrixEvidence, 'matrixEvidence');
  for (const [i, dp] of (Array.isArray(m.dps) ? m.dps : []).entries()) if (isObj(dp) && dp.evidence !== undefined) refs(dp.evidence, `dps[${i}]`);

  // 制約
  const kIds = new Set();
  if (m.constraints !== undefined && !Array.isArray(m.constraints)) err('constraintsが配列ではない');
  for (const [i, k] of (Array.isArray(m.constraints) ? m.constraints : []).entries()) {
    if (!isObj(k) || typeof k.id !== 'string' || !ID.test(k.id)) {
      err(`constraints[${i}]のidが不正`);
      continue;
    }
    if (kIds.has(k.id)) err(`constraintsのidが重複: ${k.id}`);
    kIds.add(k.id);
    if (!text(k.text)) err(`制約 ${k.id}のtextがない`);
    if (k.frs !== undefined && (!Array.isArray(k.frs) || k.frs.some((f) => !frIds.has(f)))) err(`制約 ${k.id}のfrsに存在しないFRがある`);
    if (k.outOfScope !== undefined && (!isObj(k.outOfScope) || !text(k.outOfScope.reason) || !text(k.outOfScope.source))) {
      err(`制約 ${k.id}のoutOfScopeにreasonとsourceがない`);
    }
  }

  // 範囲
  if (m.scope !== undefined) {
    if (!isObj(m.scope) || !isObj(m.scope.conditions)) err('scope.conditionsがobjectではない');
    else for (const [c, v] of Object.entries(m.scope.conditions)) if (!SCOPE_VALUES.has(v)) err(`scopeの条件「${c}」の値がinclude/excludeではない`);
  }

  // 行列とセルの注記
  const n = Array.isArray(m.frs) ? m.frs.length : 0;
  const k = Array.isArray(m.dps) ? m.dps.length : 0;
  const matrixOk = Array.isArray(m.matrix) && m.matrix.length === n && n > 0 && m.matrix.every((r) => typeof r === 'string' && [...r].length === k);
  if (!matrixOk) err(`matrixが${n}行×${k}列の文字列の配列ではない`);
  const cells = m.cells === undefined ? {} : m.cells;
  if (!isObj(cells)) err('cellsがobjectではない');
  else {
    const frList = new Set(frIds);
    const dpList = new Set(dpIds);
    for (const [key, a] of Object.entries(cells)) {
      const [fr, dp, extra] = key.split('/');
      if (extra !== undefined || !frList.has(fr) || !dpList.has(dp)) err(`cellsのkeyが存在しないFR/DP: ${key}`);
      if (!isObj(a)) {
        err(`cells ${key}がobjectではない`);
        continue;
      }
      if (a.evidence !== undefined) refs(a.evidence, `cells ${key}`);
      if (a.basis !== undefined && !BASES.has(a.basis)) err(`cells ${key}: basisが不正: ${a.basis}`);
      if (a.constraint !== undefined && !kIds.has(a.constraint)) err(`cells ${key}: 存在しない制約の参照: ${a.constraint}`);
      if (a.reason !== undefined && !text(a.reason)) err(`cells ${key}: reasonが空`);
      if (a.condition !== undefined && !text(a.condition)) err(`cells ${key}: conditionが空`);
    }
  }
  if (matrixOk && isObj(cells) && frIds.size === n && dpIds.size === k) {
    m.matrix.forEach((row, i) =>
      [...row].forEach((ch, j) => {
        const key = cellKey(m.frs[i].id, m.dps[j].id);
        const a = cells[key] ?? {};
        if (!CELLS.has(ch)) return err(`matrix ${key}: 不正なセル「${ch}」（X/0/?/C）`);
        if ((ch === 'X' || ch === '0') && a.evidence === undefined && m.matrixEvidence === undefined) err(`matrix ${key}: ${ch}に根拠がない`);
        if (ch === '?' && !text(a.reason)) err(`matrix ${key}: ?に未確認の理由（reason）がない`);
        if (ch === 'C' && !text(a.condition)) err(`matrix ${key}: Cに条件（condition）がない`);
        if (ch === 'C' && a.evidence === undefined && m.matrixEvidence === undefined) err(`matrix ${key}: Cに根拠がない`);
        if (a.reason !== undefined && ch !== '?') err(`cells ${key}: reasonは?のセルだけに付ける（${ch}）`);
        if (a.condition !== undefined && ch !== 'C') err(`cells ${key}: conditionはCのセルだけに付ける（${ch}）`);
        if ((a.basis !== undefined || a.constraint !== undefined) && ch !== 'X' && ch !== 'C') err(`cells ${key}: basis・constraintはX・Cのセルだけに付ける（${ch}）`);
      }),
    );
  }

  // 対
  const checkPairs = (p, at) => {
    if (!isObj(p) || !Array.isArray(p.pairs)) return err(`${at}.pairsが配列ではない`);
    const fs2 = new Set();
    const ds = new Set();
    for (const pr of p.pairs) {
      if (!Array.isArray(pr) || pr.length !== 2 || !frIds.has(pr[0]) || !dpIds.has(pr[1])) {
        err(`${at}: 対が存在しないFR/DPを指す: ${JSON.stringify(pr)}`);
        continue;
      }
      if (fs2.has(pr[0])) err(`${at}: FR ${pr[0]}が複数の対にある`);
      if (ds.has(pr[1])) err(`${at}: DP ${pr[1]}が複数の対にある`);
      fs2.add(pr[0]);
      ds.add(pr[1]);
    }
    if (p.pairs.length !== Math.min(n, k)) err(`${at}: 対の数が${Math.min(n, k)}ではない（${p.pairs.length}）`);
    if (p.basis !== undefined && typeof p.basis !== 'string') err(`${at}.basisが文字列ではない`);
  };
  if (m.pairing !== undefined) {
    checkPairs(m.pairing, 'pairing');
    if (isObj(m.pairing) && m.pairing.alternatives !== undefined) {
      if (!Array.isArray(m.pairing.alternatives)) err('pairing.alternativesが配列ではない');
      else if (m.pairing.alternatives.length > MAX_ALTERNATIVES) err(`pairing.alternativesが${MAX_ALTERNATIVES}件を超える`);
      else m.pairing.alternatives.forEach((a, i) => checkPairs(a, `pairing.alternatives[${i}]`));
    }
  }

  // 実体の照合（任意）
  if (resolver && errors.length === 0) {
    if (!resolver.commitExists(m.targetSha)) err(`対象SHAが存在しない: ${m.targetSha}`);
    else {
      for (const e of m.evidence) {
        if (!text(e.path)) continue;
        const body = resolver.readFile(e.sha, e.path);
        if (body === null) {
          err(`evidence ${e.id}: 存在しない参照 ${e.sha.slice(0, 12)}:${e.path}`);
          continue;
        }
        const lines = body === '' ? 0 : body.split('\n').length - (body.endsWith('\n') ? 1 : 0);
        if (e.line !== undefined && e.line > lines) err(`evidence ${e.id}: ${e.path}に${e.line}行目がない`);
        if (e.symbol !== undefined && !body.includes(e.symbol)) err(`evidence ${e.id}: ${e.path}にsymbol「${e.symbol}」がない`);
      }
    }
  }
  return errors;
}

// Git作業treeの実体を読むresolver。
export function gitResolver(dir) {
  const git = (args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  // Gitが「ない」と答えた（終了コードあり）ときだけfalse/nullにし、起動失敗・buffer超過は例外のまま呼出し元へ返す
  const absent = (e) => typeof e.status === 'number' && e.code !== 'ENOBUFS';
  const cache = new Map();
  return {
    commitExists: (sha) => {
      try {
        git(['cat-file', '-e', `${sha}^{commit}`]);
        return true;
      } catch (e) {
        if (absent(e)) return false;
        throw e;
      }
    },
    readFile: (sha, p) => {
      const key = `${sha}:${p}`;
      if (!cache.has(key)) {
        try {
          cache.set(key, git(['cat-file', '-t', key]).trim() === 'blob' ? git(['show', key]) : null);
        } catch (e) {
          if (!absent(e)) throw e;
          cache.set(key, null);
        }
      }
      return cache.get(key);
    },
    head: () => git(['rev-parse', 'HEAD']).trim(),
  };
}

// 強連結成分（Tarjan）。nodesは0..n-1、outは隣接list。大きさ2以上の成分を、rank（FRのIDの順）の昇順で返す。
function sccs(n, out, rank) {
  let index = 0;
  const idx = new Array(n).fill(-1);
  const low = new Array(n).fill(0);
  const on = new Array(n).fill(false);
  const stack = [];
  const found = [];
  const visit = (v) => {
    idx[v] = low[v] = index++;
    stack.push(v);
    on[v] = true;
    for (const w of out[v]) {
      if (idx[w] === -1) {
        visit(w);
        low[v] = Math.min(low[v], low[w]);
      } else if (on[w]) low[v] = Math.min(low[v], idx[w]);
    }
    if (low[v] === idx[v]) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        on[w] = false;
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) found.push(comp.sort((a, b) => rank[a] - rank[b]));
    }
  };
  for (let v = 0; v < n; v++) if (idx[v] === -1) visit(v);
  return found.sort((a, b) => rank[a[0]] - rank[b[0]]);
}

// 対i（FR i とその対のDP）を節点とし、DP jがFR iへ影響するとき j→i の辺を作る。
function analyze(n, eff, unknownAsX, rank) {
  const out = Array.from({ length: n }, () => []);
  const indeg = new Array(n).fill(0);
  let edges = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const c = eff(i, j);
      if (c === 'X' || (c === '?' && unknownAsX)) {
        out[j].push(i);
        indeg[i]++;
        edges++;
      }
    }
  const comps = sccs(n, out, rank);
  if (comps.length) return { class: 'coupled', comps };
  // Kahn法。決定論のため、入次数0の節点のうちFRのIDが最小のものから取る（行の並べ方に依らない）。
  const done = new Array(n).fill(false);
  const order = [];
  for (let step = 0; step < n; step++) {
    let v = -1;
    for (let u = 0; u < n; u++) if (!done[u] && indeg[u] === 0 && (v === -1 || rank[u] < rank[v])) v = u;
    done[v] = true;
    order.push(v);
    for (const w of out[v]) indeg[w]--;
  }
  return { class: edges ? 'decoupled' : 'uncoupled', order };
}

// 1つの対の組で分類する。
function classifyPairs(m, pairs, basisOk) {
  const n = m.frs.length;
  const k = m.dps.length;
  const fi = new Map(m.frs.map((f, i) => [f.id, i]));
  const di = new Map(m.dps.map((d, j) => [d.id, j]));
  const cells = m.cells ?? {};
  const conds = m.scope?.conditions;
  const grid = m.matrix.map((row) => [...row]);
  const raw = (i, j) => grid[i][j];
  const reasons = [];
  // 前提1→2→3→5→4の順（#1869 分析契約）
  const noSource = m.frs.filter((f) => f.source === undefined).map((f) => f.id);
  if (noSource.length) reasons.push({ label: 'undetermined', reason: 'fr-source', detail: noSource });
  if (!pairs || !basisOk) reasons.push({ label: 'ambiguous-pairing', reason: pairs ? 'pairing-basis' : 'pairing-undeclared' });
  if (n > k) reasons.push({ label: 'insufficient-dp', reason: 'fr-more-than-dp', detail: { frs: n, dps: k } });
  if (k > n) reasons.push({ label: 'redundant', reason: 'dp-more-than-fr', detail: { frs: n, dps: k } });
  const unscoped = [];
  m.matrix.forEach((row, i) =>
    [...row].forEach((ch, j) => {
      const key = cellKey(m.frs[i].id, m.dps[j].id);
      if (ch === 'C' && own(conds, cells[key].condition) === undefined) unscoped.push({ cell: key, condition: cells[key].condition });
    }),
  );
  if (unscoped.length) reasons.push({ label: 'undetermined', reason: 'scope', detail: unscoped });

  // 対の順にDPを並べる（FR i の対のDPの列番号）
  let col = null;
  if (pairs && n === k) {
    col = new Array(n);
    for (const [fr, dp] of pairs) col[fi.get(fr)] = di.get(dp);
  }
  const effAt = (i, j) => {
    const ch = raw(i, j);
    if (ch !== 'C') return ch;
    const v = own(conds, cells[cellKey(m.frs[i].id, m.dps[j].id)].condition);
    return v === 'include' ? 'X' : v === 'exclude' ? '0' : '?';
  };
  if (col && !unscoped.length) {
    const zero = [];
    const unknown = [];
    for (let i = 0; i < n; i++) {
      const c = effAt(i, col[i]);
      const key = cellKey(m.frs[i].id, m.dps[col[i]].id);
      if (c === '0') zero.push(key);
      if (c === '?') unknown.push(key);
    }
    if (zero.length) reasons.push({ label: 'invalid-pairing', reason: 'diagonal-zero', detail: zero });
    if (unknown.length) reasons.push({ label: 'undetermined', reason: 'diagonal-unknown', detail: unknown });
  }
  const base = { pairs: (pairs ?? []).map(([fr, dp]) => ({ fr, dp })) };
  if (reasons.length) return { ...base, structure: reasons[0].label, partial: false, reasons };

  // 構造の計算（手順3〜5）
  const eff = (i, j) => effAt(i, col[j]);
  const nodeRef = (v) => ({ fr: m.frs[v].id, dp: m.dps[col[v]].id });
  const unknowns = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (raw(i, col[j]) === '?') {
        const key = cellKey(m.frs[i].id, m.dps[col[j]].id);
        unknowns.push({ fr: m.frs[i].id, dp: m.dps[col[j]].id, reason: cells[key].reason });
      }
    }
  const cyclesOf = (comps, unknownAsX) =>
    comps.map((c) => {
      const set = new Set(c);
      const edges = [];
      for (const i of c)
        for (const j of c) {
          if (i === j) continue;
          const v = eff(i, j);
          if (v === 'X' || (v === '?' && unknownAsX)) {
            const key = cellKey(m.frs[i].id, m.dps[col[j]].id);
            edges.push(
              v === '?'
                ? { from: m.dps[col[j]].id, to: m.frs[i].id, cell: '?', reason: cells[key].reason }
                : { from: m.dps[col[j]].id, to: m.frs[i].id, cell: raw(i, col[j]), evidence: cells[key]?.evidence ?? m.matrixEvidence },
            );
          }
        }
      return { dps: c.map((v) => m.dps[col[v]].id), frs: c.map((v) => m.frs[v].id), edges, size: set.size };
    });
  const triangular = (order) => ({
    frs: order.map((v) => m.frs[v].id),
    dps: order.map((v) => m.dps[col[v]].id),
    rows: order.map((i) => order.map((j) => raw(i, col[j])).join('')),
  });
  const ids = m.frs.map((f) => f.id);
  const rankOf = new Map([...ids].sort().map((id, r) => [id, r]));
  const rank = ids.map((id) => rankOf.get(id));
  const lowR = analyze(n, eff, false, rank);
  let out;
  if (!unknowns.length || lowR.class === 'coupled') {
    out = { structure: lowR.class, partial: unknowns.length > 0, reasons: [] };
    if (lowR.order) Object.assign(out, { order: lowR.order.map(nodeRef), triangular: triangular(lowR.order) });
    if (lowR.comps) {
      out.cycles = cyclesOf(lowR.comps, false);
      // ?が残るとき、循環（強連結成分の分割）は?を0とした側と?をXとした側で一致するときだけ確定とする。
      // 辺を足すと分割は粗くなるだけなので、両端が一致すれば?のどの値でも同じ分割になる。
      if (unknowns.length) {
        const highR = analyze(n, eff, true, rank);
        const part = (comps) => canon(comps.map((c) => [...c].sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]));
        out.cyclesDetermined = part(highR.comps) === part(lowR.comps);
      } else out.cyclesDetermined = true;
    }
  } else {
    const highR = analyze(n, eff, true, rank);
    if (highR.class === lowR.class) {
      out = { structure: highR.class, partial: true, reasons: [], order: highR.order.map(nodeRef), triangular: triangular(highR.order) };
    } else {
      out = {
        structure: 'undetermined',
        partial: false,
        reasons: [{ label: 'undetermined', reason: 'unknown-cells' }],
        bounds: [lowR.class, highR.class],
        lowOrder: lowR.order.map(nodeRef),
        highOrder: highR.order ? highR.order.map(nodeRef) : null,
        potentialCycles: highR.comps ? cyclesOf(highR.comps, true) : [],
      };
    }
  }
  return { ...base, ...out, unknowns };
}

// 判定。不正入力は valid:false で、分類を出さない。
export function judge(m, { resolver } = {}) {
  const errors = validate(m, { resolver });
  if (errors.length) return { schema: RESULT_SCHEMA, valid: false, id: isObj(m) ? (m.id ?? null) : null, structure: null, errors, note: SCOPE_NOTE };
  if (m.kind !== 'design-matrix') {
    return {
      schema: RESULT_SCHEMA,
      valid: true,
      id: m.id,
      kind: m.kind,
      structure: 'not-applicable',
      referencesResolved: false,
      reasons: [{ label: 'not-applicable', reason: 'not-design-matrix', detail: m.kind }],
      note: SCOPE_NOTE,
    };
  }
  const p = m.pairing;
  const basisOk = isObj(p) && text(p.basis);
  const cells = m.cells ?? {};
  const conds = m.scope?.conditions;
  // 対の組ごとの非対角の影響（範囲に含むCを含む）と根拠区分
  const offDiagonalOf = (pairs) => {
    const paired = new Map((pairs ?? []).map(([fr, dp]) => [fr, dp]));
    const list = [];
    m.matrix.forEach((row, i) =>
      [...row].forEach((ch, j) => {
        const fr = m.frs[i].id;
        const dp = m.dps[j].id;
        if (paired.get(fr) === dp) return;
        const a = cells[cellKey(fr, dp)] ?? {};
        if (ch === 'X' || (ch === 'C' && own(conds, a.condition) === 'include')) {
          list.push({ fr, dp, cell: ch, basis: a.basis ?? null, constraint: a.constraint ?? null, evidence: a.evidence ?? m.matrixEvidence });
        }
      }),
    );
    return list;
  };
  // 候補どうしは、区分だけでなく満たさない前提の集合まで一致するときだけ同じ分類とみなす。
  // 非対角の集合は対に依存するので、候補の間で一致するときだけ確定として出す。
  const signature = (res) => canon([res.structure, [...new Set(res.reasons.map((x) => x.label))].sort()]);
  const offKeys = (pairs) => canon(offDiagonalOf(pairs).map((o) => cellKey(o.fr, o.dp)).sort());
  let offDiagonalAgrees = true;
  let r = classifyPairs(m, p?.pairs ?? null, basisOk);
  let assumptions = [];
  if (p?.alternatives?.length && basisOk) {
    const sig = signature(r);
    const alts = p.alternatives.map((a) => {
      const res = classifyPairs(m, a.pairs, text(a.basis));
      return { pairs: a.pairs.map(([fr, dp]) => ({ fr, dp })), basis: a.basis ?? null, structure: res.structure, reasons: res.reasons, same: text(a.basis) && signature(res) === sig, sameOff: offKeys(a.pairs) === offKeys(p.pairs) };
    });
    offDiagonalAgrees = alts.every((a) => a.sameOff);
    if (alts.every((a) => a.same)) assumptions = alts.map(({ pairs, basis, structure }) => ({ pairs, basis, structure }));
    else {
      r = {
        pairs: r.pairs,
        structure: 'ambiguous-pairing',
        partial: false,
        reasons: [{ label: 'ambiguous-pairing', reason: 'pairing-alternatives-differ' }],
        byPairing: [{ pairs: r.pairs, basis: p.basis, structure: r.structure, reasons: r.reasons }, ...alts.map(({ pairs, basis, structure, reasons }) => ({ pairs, basis, structure, reasons }))],
      };
    }
  }

  // 対が確定しないときは非対角を定められないので出さない。
  const pairingDetermined = basisOk && r.structure !== 'ambiguous-pairing' && offDiagonalAgrees;
  const offDiagonal = offDiagonalOf(p?.pairs);
  const unknownCount = m.matrix.reduce((s, row) => s + [...row].filter((c) => c === '?').length, 0);
  return {
    schema: RESULT_SCHEMA,
    valid: true,
    id: m.id,
    kind: m.kind,
    targetSha: m.targetSha,
    level: m.level,
    ...r,
    unknownCount,
    provisional: m.frs.some((f) => f.source === 'inferred'),
    symbolicFrs: m.frs.some((f) => f.source === 'symbol'),
    assumptions,
    referencesResolved: Boolean(resolver),
    offDiagonal: pairingDetermined ? offDiagonal : null,
    unexplainedX: pairingDetermined ? offDiagonal.filter((o) => o.basis === null || o.basis === 'unexplained').map(({ fr, dp, basis }) => ({ fr, dp, basisDeclared: basis !== null })) : null,
    constraints: (m.constraints ?? []).map((k) => ({ id: k.id, text: k.text, frs: k.frs ?? null, judged: false, outOfScope: k.outOfScope ?? null })),
    syntheticEvidence: m.evidence.some((e) => e.kind === 'synthetic'),
    note: SCOPE_NOTE,
  };
}

const canon = (v) => JSON.stringify(v);
const DEFINITE = new Set(['uncoupled', 'decoupled', 'coupled']);
const sortBy = (list, f) => [...list].sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0));

// 変更前後の比較。FR・DP・階層・範囲・対・制約がそろわなければincomparable。
export function compare(before, after, opts = {}) {
  const a = judge(before, opts);
  const b = judge(after, opts);
  if (!a.valid || !b.valid) return { schema: COMPARE_SCHEMA, valid: false, comparable: false, structure: null, errors: { before: a.errors ?? [], after: b.errors ?? [] }, note: SCOPE_NOTE };
  const reasons = [];
  if (before.kind !== 'design-matrix' || after.kind !== 'design-matrix') reasons.push('設計行列ではない入力を含む');
  else {
    const frs = (m) => canon(sortBy(m.frs, (f) => f.id).map((f) => [f.id, f.text, f.source ?? null]));
    const dps = (m) => canon(sortBy(m.dps, (d) => d.id).map((d) => [d.id, d.text, d.changeScope ?? null]));
    const ks = (m) => canon(sortBy(m.constraints ?? [], (k) => k.id).map((k) => [k.id, k.text, k.frs ?? null, k.outOfScope ?? null]));
    const pairs = (m) => canon([sortBy(m.pairing?.pairs ?? [], (pr) => pr[0]), (m.pairing?.alternatives ?? []).map((a) => sortBy(a.pairs, (pr) => pr[0]))]);
    const scope = (m) => canon(sortBy(Object.entries(m.scope?.conditions ?? {}), (e) => e[0]));
    if (before.level !== after.level) reasons.push('階層・粒度（level）が違う');
    if (frs(before) !== frs(after)) reasons.push('FRの集合・意味（text）・出典が違う');
    if (dps(before) !== dps(after)) reasons.push('DPの集合・意味・変更範囲（changeScope）が違う');
    if (ks(before) !== ks(after)) reasons.push('制約（固定した契約を含む）が違う');
    if (pairs(before) !== pairs(after)) reasons.push('FR/DPの対（候補を含む）が違う');
    if (scope(before) !== scope(after)) reasons.push('分析の範囲（scope）が違う');
    if (!reasons.length) {
      const cellMap = (m) => {
        const map = new Map();
        m.matrix.forEach((row, i) => [...row].forEach((ch, j) => map.set(cellKey(m.frs[i].id, m.dps[j].id), ch)));
        return map;
      };
      const cb = cellMap(before);
      const ca = cellMap(after);
      const toUnknown = [...cb].filter(([key, ch]) => ch !== '?' && ca.get(key) === '?').map(([key]) => key);
      if (toUnknown.length) reasons.push(`確認済みのセルが未確認（?）になった: ${toUnknown.join(', ')}`);
      const note = (m, key) => own(m.cells, key) ?? {};
      const toConditional = [...cb].filter(([key, ch]) => ch !== 'C' && ca.get(key) === 'C').map(([key]) => key);
      if (toConditional.length) reasons.push(`セルが条件付き（C）になった: ${toConditional.join(', ')}`);
      const condChanged = [...cb].filter(([key, ch]) => ch === 'C' && ca.get(key) === 'C' && note(before, key).condition !== note(after, key).condition).map(([key]) => key);
      if (condChanged.length) reasons.push(`Cの条件が変わった: ${condChanged.join(', ')}`);
      const basisChanged = [...cb]
        .filter(([key, ch]) => (ch === 'X' || ch === 'C') && ch === ca.get(key))
        .filter(([key]) => (note(before, key).basis ?? null) !== (note(after, key).basis ?? null) || (note(before, key).constraint ?? null) !== (note(after, key).constraint ?? null))
        .map(([key]) => key);
      if (basisChanged.length) reasons.push(`同じ影響の根拠区分・制約の参照が変わった: ${basisChanged.join(', ')}`);
      if (b.unknownCount > a.unknownCount) reasons.push(`未確認（?）が増えた: ${a.unknownCount}→${b.unknownCount}`);
    }
  }
  // 数は、?の値によって変わりうるときnull（確定していない）とし、分かる範囲だけboundsに出す。
  // 非対角の?は非対角のX・未説明のXの数を上に動かしうる（?がXなら根拠区分は未宣言）。
  // 循環の数は、?をXにすると成分が合流・新生しうるので、両端の分割が一致するときだけ確定とする。
  const summary = (r) => {
    const k = r.unknownCount ?? 0;
    const off = r.offDiagonal ? r.offDiagonal.length : null;
    const unx = r.unexplainedX ? r.unexplainedX.length : null;
    const cyclesKnown = DEFINITE.has(r.structure) && (r.structure !== 'coupled' || r.cyclesDetermined !== false);
    return {
      structure: r.structure,
      partial: r.partial ?? false,
      offDiagonalX: off !== null && k === 0 ? off : null,
      cycleGroups: cyclesKnown ? (r.cycles ?? []).length : null,
      unknowns: k,
      unexplainedX: unx !== null && k === 0 ? unx : null,
      bounds: {
        offDiagonalX: off === null ? null : [off, off + k],
        unexplainedX: unx === null ? null : [unx, unx + k],
        cycleGroups: cyclesKnown ? [(r.cycles ?? []).length, (r.cycles ?? []).length] : null,
      },
      syntheticEvidence: r.syntheticEvidence ?? false,
      referencesResolved: r.referencesResolved ?? false,
    };
  };
  if (!reasons.length && (a.offDiagonal === null || b.offDiagonal === null)) reasons.push('FR/DPの対が確定していない');
  // 循環を確定して計算した側どうしだけ比べる（undetermined等の循環を0と数えない）
  if (!reasons.length && (!DEFINITE.has(a.structure) || !DEFINITE.has(b.structure))) reasons.push(`構造が確定していない: ${a.structure}→${b.structure}`);
  const referencesResolved = Boolean(opts.resolver);
  if (reasons.length) return { schema: COMPARE_SCHEMA, valid: true, comparable: false, structure: 'incomparable', reasons, referencesResolved, before: summary(a), after: summary(b), note: SCOPE_NOTE };
  const offKeys = (r) => new Set(r.offDiagonal.map((o) => cellKey(o.fr, o.dp)));
  const ob = offKeys(a);
  const oa = offKeys(b);
  // 変更前に?だったセルが変更後にXになったものは、変更前の値が分からないので「増えた」とは確定できない。
  // addedOffDiagonal・impactChangesのafterから除き、resolvedUnknownToX（とimpactChangesのresolvedFromUnknown）に分けて出す。
  const wasUnknown = new Set();
  before.matrix.forEach((row, i) => [...row].forEach((ch, j) => ch === '?' && wasUnknown.add(cellKey(before.frs[i].id, before.dps[j].id))));
  const resolved = b.offDiagonal.filter((o) => !ob.has(cellKey(o.fr, o.dp)) && wasUnknown.has(cellKey(o.fr, o.dp)));
  const resolvedKeys = new Set(resolved.map((o) => cellKey(o.fr, o.dp)));
  const impacts = (r, skip) => {
    const map = new Map(after.dps.map((d) => [d.id, []]));
    for (const o of r.offDiagonal) if (!skip.has(cellKey(o.fr, o.dp))) map.get(o.dp).push(o.fr);
    return map;
  };
  const ib = impacts(a, new Set());
  const ia = impacts(b, resolvedKeys);
  const ir = new Map(after.dps.map((d) => [d.id, resolved.filter((o) => o.dp === d.id).map((o) => o.fr).sort()]));
  const sa = summary(a);
  const sb = summary(b);
  return {
    schema: COMPARE_SCHEMA,
    valid: true,
    comparable: true,
    referencesResolved,
    structure: { before: a.structure, after: b.structure },
    before: sa,
    after: sb,
    // 確定していない数を含む差は出さず（null）、両側の範囲から分かる差の範囲だけdeltaBoundsに出す。
    delta: Object.fromEntries(['offDiagonalX', 'cycleGroups', 'unknowns', 'unexplainedX'].map((f) => [f, sa[f] === null || sb[f] === null ? null : sb[f] - sa[f]])),
    deltaBounds: Object.fromEntries(
      ['offDiagonalX', 'cycleGroups', 'unexplainedX'].map((f) => {
        const x = sa.bounds[f];
        const y = sb.bounds[f];
        return [f, x === null || y === null ? null : [y[0] - x[1], y[1] - x[0]]];
      }),
    ),
    undeterminedDelta: ['offDiagonalX', 'cycleGroups', 'unexplainedX'].filter((f) => sa[f] === null || sb[f] === null),
    addedOffDiagonal: [...oa].filter((x) => !ob.has(x) && !resolvedKeys.has(x)).sort(),
    removedOffDiagonal: [...ob].filter((x) => !oa.has(x)).sort(),
    resolvedUnknownToX: [...resolvedKeys].sort(),
    impactChanges: sortBy(after.dps, (d) => d.id)
      .map((d) => ({ dp: d.id, before: [...ib.get(d.id)].sort(), after: [...ia.get(d.id)].sort(), resolvedFromUnknown: ir.get(d.id) }))
      .filter((c) => canon(c.before) !== canon(c.after) || c.resolvedFromUnknown.length),
    // cyclesは?を0とした側の成分。cyclesDeterminedがfalseの側は?の値で変わりうる。
    cycles: { before: a.cycles ?? [], after: b.cycles ?? [], cyclesDetermined: { before: sa.cycleGroups !== null, after: sb.cycleGroups !== null } },
    note: SCOPE_NOTE,
  };
}

function main(argv) {
  const args = [...argv];
  let repo = null;
  const at = args.indexOf('--repo');
  if (at !== -1) {
    repo = args[at + 1];
    args.splice(at, 2);
  }
  const isCompare = args[0] === '--compare';
  if (isCompare) args.shift();
  if (args.length !== (isCompare ? 2 : 1) || (at !== -1 && !repo)) {
    process.stderr.write('使い方: node judge.mjs <model.json> [--repo <git-dir>] | node judge.mjs --compare <before.json> <after.json> [--repo <git-dir>]\n');
    return 1;
  }
  let models;
  try {
    models = args.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  } catch (e) {
    process.stderr.write(`読込みの誤り: ${e.message}\n`);
    return 1;
  }
  const resolver = repo ? gitResolver(repo) : undefined;
  let head = null;
  if (resolver) {
    try {
      head = resolver.head();
    } catch {
      process.stderr.write(`Git repositoryを読めない: ${repo}\n`);
      return 1;
    }
  }
  let result;
  try {
    result = isCompare ? compare(models[0], models[1], { resolver }) : judge(models[0], { resolver });
  } catch (e) {
    process.stderr.write(`${resolver ? 'Gitの読取りまたは判定の誤り' : '判定の誤り'}: ${e.message}\n`);
    return 1;
  }
  if (resolver && result.valid && !isCompare && result.targetSha) {
    result.repo = { head, targetIsHead: head === result.targetSha };
  }
  process.stdout.write(JSON.stringify(result, null, 1) + '\n');
  return result.valid ? 0 : 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) process.exitCode = main(process.argv.slice(2));
