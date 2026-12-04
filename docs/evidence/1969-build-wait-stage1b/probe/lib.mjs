// #1969 段1b：測定のharnessの純粋な関数（出力の解析・照合・統計・判定）。
// bench.mjsとbench.test.mjsが使う。外部のpackageなし（Node 18以上）。
import path from "node:path";

// ---------- cargo testの出力の解析 ----------
// stdoutとstderrを同じfdへ書かせた1本のlogを読む（到着順の入替えが起きない）。
// test binaryは「Running unittests src/lib.rs (target/debug/deps/grep_matcher-<hash>)」
// 「Doc-tests hexyl」の行で区別し、種類・source・crate名（hashを除く）を区画名にする。
export function sectionOf(line) {
  let m = /^Running (.+?)(?: \((.*)\))?$/.exec(line);
  if (m)
    return `${m[1]} ${path.basename(m[2] ?? "").replace(/-[0-9a-f]+(\.exe)?$/, "")}`;
  m = /^Doc-tests (.+)$/.exec(line);
  if (m) return `doc ${m[1]}`;
  return null;
}

export function parseCargoTest(text, code) {
  const tests = new Set();
  const oracle = {};
  const failures = []; // {section, test, message}
  let section = "";
  let block = null; // 失敗の詳細（---- name stdout ----）を集める
  const flush = () => {
    if (block) failures.push(block);
    block = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const s = sectionOf(line);
    if (s != null) {
      flush();
      section = s;
      continue;
    }
    let m = /^test (.+?) \.\.\. (ok|FAILED|ignored)/.exec(line);
    if (m) {
      tests.add(`${section}\t${m[1]}\t${m[2]}`);
      continue;
    }
    m = /^---- (.+?) stdout ----$/.exec(line);
    if (m) {
      flush();
      block = { section, test: m[1], message: "" };
      continue;
    }
    if (/^(failures:|test result:)/.test(line)) {
      flush();
      continue;
    }
    if (block && block.message.length < 4000) block.message += `${raw}\n`;
    m = /^ORACLE (\w+)=(.*)$/.exec(line);
    if (m) oracle[m[1]] = m[2];
  }
  flush();
  // FAILEDだが詳細の無いtest（timeout等）も原因の分類に載せる
  for (const t of tests) {
    const [sec, name, res] = t.split("\t");
    if (
      res === "FAILED" &&
      !failures.some((f) => f.section === sec && f.test === name)
    )
      failures.push({ section: sec, test: name, message: "" });
  }
  return { code, tests: [...tests].sort(), oracle, failures };
}

const keyOf = (t) => t.split("\t").slice(0, 2).join("\t");

// 参照（独立のbuild）との照合。
// 誤合格：参照が非0で合格した、または参照でFAILEDのtestがokになった。
// 不一致：誤合格でない違い（偽の失敗、testの集合の違い、終了codeの違い）。
export function compareOutcome(got, ref) {
  const refFailed = new Set(
    ref.tests.filter((t) => t.endsWith("\tFAILED")).map(keyOf),
  );
  const gotOk = new Set(got.tests.filter((t) => t.endsWith("\tok")).map(keyOf));
  const falsePassTests = [...refFailed].filter((n) => gotOk.has(n));
  const falsePass =
    (ref.code !== 0 && got.code === 0) || falsePassTests.length > 0;
  const g = new Set(got.tests);
  const r = new Set(ref.tests);
  const missing = ref.tests.filter((t) => !g.has(t));
  const extra = got.tests.filter((t) => !r.has(t));
  const match =
    got.code === ref.code && missing.length === 0 && extra.length === 0;
  return { falsePass, falsePassTests, match, missing, extra };
}

// 失敗したtestごとの原因（logの診断文）。当たる原因をすべて返す（最初の1つだけにしない）。
export const FAILURE_CAUSES = [
  [
    "tmpdir-removed",
    /failed to get current working directory|No such file or directory.*ripgrep-tests/,
  ],
  ["file-not-found", /kind: NotFound/],
  ["no-files-searched", /No files were searched/],
  [
    "time-dependent-sort",
    /sort_accessed|sort_modified|sort_created|f2361_sort_nested_files/,
  ],
  ["asc-wt-value", /asc_1969_wt/],
  ["asc-must-fail", /asc_1969_must_fail/],
  ["timeout", /has been running for over|timed out/],
  ["panic-other", /panicked at/],
];

export function classifyFailure(f) {
  const text = `${f.test}\n${f.message}`;
  const hit = FAILURE_CAUSES.filter(([, re]) => re.test(text)).map(([n]) => n);
  return hit.length ? hit : ["unclassified"];
}

// ---------- sccacheのserverのlog（SCCACHE_LOG=debug）：crateごとのhit/miss ----------
export function parseSccacheLog(text) {
  const out = []; // {crate, result}
  for (const line of text.split("\n")) {
    let m = /\[([\w-]+)\]: compile result: (.+)$/.exec(line);
    if (m) {
      out.push({ crate: m[1], result: m[2].trim() });
      continue;
    }
    m = /parse_arguments: CannotCache\(([^)]*)\): \[(.*)\]$/.exec(line);
    if (m) {
      const c = /"--crate-name", "([\w-]+)"/.exec(m[2]);
      if (c) out.push({ crate: c[1], result: `not cached: ${m[1]}` });
    }
  }
  return out;
}

// crateごとにまとめる：hitが1回でもあればhit、無ければ最後の結果。
export function crateResults(entries) {
  const r = {};
  for (const e of entries) {
    if (r[e.crate] === "cache hit") continue;
    r[e.crate] = e.result;
  }
  return r;
}

// ---------- 外部の負荷（自分のprocessの木を除いたCPU） ----------
// psの出力（pid ppid %cpu comm）から、rootsの子孫と、実行fileがownPrefixの下またはownCommのprocess（とその子孫）を
// 自分（own）、excludeCommに当たるprocess（自分のbuildが起こすOSのdaemon等）を誘発（induced）とし、
// 残りの%cpuの和を外部（ext）として、core数（100%=1 core）で返す。
export function externalCores(
  psText,
  { roots = [], ownPrefix = null, ownComm = [], excludeComm = [] },
) {
  const rows = psText
    .split("\n")
    .map((l) => /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/.exec(l))
    .filter(Boolean)
    .map((m) => ({ pid: +m[1], ppid: +m[2], cpu: +m[3], comm: m[4].trim() }));
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const ownRoots = new Set(roots);
  for (const r of rows)
    if ((ownPrefix && r.comm.startsWith(ownPrefix)) || ownComm.includes(r.comm))
      ownRoots.add(r.pid);
  const isOwn = (r) => {
    const seen = new Set();
    for (let x = r; x && !seen.has(x.pid); x = byPid.get(x.ppid)) {
      seen.add(x.pid);
      if (ownRoots.has(x.pid)) return true;
      if (x.ppid === x.pid) break;
    }
    return false;
  };
  let ext = 0;
  let own = 0;
  let induced = 0;
  for (const r of rows) {
    if (r.pid === 0)
      induced += r.cpu; // kernel_task（熱の制御・I/Oを含む）
    else if (isOwn(r)) own += r.cpu;
    else if (excludeComm.some((x) => r.comm.includes(x))) induced += r.cpu;
    else ext += r.cpu;
  }
  return { ext: ext / 100, own: own / 100, induced: induced / 100 };
}

// /proc/statの1行目（cpu）から、busyとtotalのjiffies
export function procStatBusy(text) {
  const f = text.split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = (f[3] ?? 0) + (f[4] ?? 0);
  const total = f.reduce((a, b) => a + b, 0);
  return { busy: total - idle, total };
}

// ---------- 統計 ----------
export const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
// nearest-rank
export const p90 = (a) =>
  [...a].sort((x, y) => x - y)[Math.ceil(0.9 * a.length) - 1];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 中央値の比（候補/A）のbootstrapの信頼区間（percentile）。AとCを独立に復元抽出する。
export function bootstrapRatioCI(
  aSec,
  cSec,
  { B = 10000, seed = 1969, level = 0.95 } = {},
) {
  const rnd = mulberry32(seed);
  const pick = (arr) =>
    Array.from(arr, () => arr[Math.floor(rnd() * arr.length)]);
  const rs = [];
  for (let i = 0; i < B; i++) rs.push(median(pick(cSec)) / median(pick(aSec)));
  rs.sort((x, y) => x - y);
  const lo = rs[Math.floor(((1 - level) / 2) * B)];
  const hi = rs[Math.ceil((1 - (1 - level) / 2) * B) - 1];
  return { ratio: median(cSec) / median(aSec), lo, hi };
}

// 片側のFisherの正確検定：候補の不安定な回の割合がAより大きいか（p値）。
export function fisherGreater(cFlaky, cN, aFlaky, aN) {
  const lf = (n) => {
    let s = 0;
    for (let i = 2; i <= n; i++) s += Math.log(i);
    return s;
  };
  const K = cFlaky + aFlaky;
  const N = cN + aN;
  const hyp = (k) =>
    Math.exp(
      lf(K) +
        lf(N - K) +
        lf(cN) +
        lf(aN) -
        lf(k) -
        lf(K - k) -
        lf(cN - k) -
        lf(aN - (K - k)) -
        lf(N),
    );
  let p = 0;
  for (let k = cFlaky; k <= Math.min(K, cN); k++) if (K - k <= aN) p += hyp(k);
  return Math.min(1, p);
}

// 反復ごとの条件の順：種から決まる乱順（反復の周期で同じ順に戻らない）。
export function seededPermutation(items, seed) {
  const rnd = mulberry32(seed);
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function unionSec(intervals) {
  const s = [...intervals].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur = null;
  for (const [a, b] of s) {
    if (!cur || a > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [a, b];
    } else cur[1] = Math.max(cur[1], b);
  }
  if (cur) total += cur[1] - cur[0];
  return total / 1000;
}

// 成果物（実行file）に、別のworktreeの絶対pathが入っているか。bufは実行fileの中身。
export function foreignPaths(buf, selfDir, allDirs) {
  return allDirs.filter(
    (d) => d !== selfDir && buf.includes(Buffer.from(`${d}/`)),
  );
}

// ---------- 場面の判定（plan.decisionの規則） ----------
// a・cは有効な回の秒。返すのは「改善」「悪化」「どちらでもない」「測定不能」。
export function judgeScene(aSec, cSec, rule, boot) {
  if (aSec.length < rule.minValid || cSec.length < rule.minValid)
    return { status: "測定不能", n: [aSec.length, cSec.length] };
  const ci = bootstrapRatioCI(aSec, cSec, boot);
  const p90ok = p90(cSec) <= p90(aSec);
  const improved = ci.hi <= rule.improveCiHiMax && p90ok;
  const regressed = ci.ratio > rule.regressRatioMin && ci.lo > 1;
  return {
    status: improved ? "改善" : regressed ? "悪化" : "どちらでもない",
    n: [aSec.length, cSec.length],
    ...ci,
    p90a: p90(aSec),
    p90c: p90(cSec),
    p90ok,
    medianA: median(aSec),
    medianC: median(cSec),
  };
}

// 候補の判定。入力はすべて集計済みの値で、規則はplan.decision。
// scenes: [{env, project, scene, status, medianA, medianC}]（測定した場面）
// 返す判定は、誤合格→不採用、検査の欠落→採用しない、頻度の高い場面の悪化→不採用、
// 加重の待ちの悪化→不採用、正しさの不一致・不安定さの増加→未判定、単位が2つ以上→採用候補、他は現行維持。
// 加重の待ちの比（候補/A）のbootstrapの区間の下限。場面ごとに回を独立に引き直す。
export function weightedRatioLo(
  parts,
  { B = 10000, seed = 1969, level = 0.95 } = {},
) {
  if (!parts.length || parts.some((p) => !p.aSec?.length || !p.cSec?.length))
    return null;
  const rnd = mulberry32(seed);
  const pick = (arr) =>
    Array.from(arr, () => arr[Math.floor(rnd() * arr.length)]);
  const rs = [];
  for (let i = 0; i < B; i++) {
    let a = 0;
    let c = 0;
    for (const p of parts) {
      a += p.w * median(pick(p.aSec));
      c += p.w * median(pick(p.cSec));
    }
    rs.push(c / a);
  }
  rs.sort((x, y) => x - y);
  return rs[Math.floor(((1 - level) / 2) * B)];
}

export function decideCandidate({
  falsePass,
  missing,
  persistentMismatch,
  flakeIncrease,
  scenes,
  weights,
  groups,
  rule,
  boot = { B: 10000, seed: 1969, level: 0.95 },
}) {
  const groupOf = (s) =>
    Object.entries(groups).find(([, ss]) => ss.includes(s))?.[0] ?? s;
  const frequentRegressed = scenes.filter(
    (x) => rule.frequentScenes.includes(x.scene) && x.status === "悪化",
  );
  // 加重の待ち（envとprojectごと）：測った場面の重みで、候補とAの中央値の加重和の比
  const weighted = {};
  for (const x of scenes) {
    const w = weights[x.scene];
    if (!w) continue;
    const k = `${x.env}/${x.project}`;
    weighted[k] ??= { a: 0, c: 0, unmeasurable: [] };
    if (x.status === "測定不能") weighted[k].unmeasurable.push(x.scene);
    else {
      weighted[k].a += w * x.medianA;
      weighted[k].c += w * x.medianC;
      (weighted[k].parts ??= []).push({ w, aSec: x.aSec, cSec: x.cSec });
    }
  }
  for (const v of Object.values(weighted)) {
    v.ratio = v.unmeasurable.length ? null : v.c / v.a;
    v.lo = weightedRatioLo(v.parts ?? [], boot);
    delete v.parts;
  }
  // 加重の待ちの悪化：比の点推定が1を超え、かつbootstrapの区間の下限が1を超える（雑音の1.01で不採用にしない）。
  // 回の記録が無い（testの合成値）時は点推定だけで見る。
  const weightedWorse = Object.entries(weighted).filter(
    ([, v]) =>
      v.ratio != null &&
      v.ratio > rule.maxWeightedRatio &&
      (v.lo == null || v.lo > rule.weightedRegressLoMin),
  );
  const weightedUnknown = Object.entries(weighted).filter(
    ([, v]) => v.ratio == null,
  );
  // 証拠の単位＝（対象・場面の群）。環境をまたいで同じ単位は1つに数える。
  const units = {};
  for (const x of scenes) {
    const k = `${x.project}/${groupOf(x.scene)}`;
    units[k] ??= { improved: false, regressed: false, unmeasurable: false };
    if (x.status === "改善") units[k].improved = true;
    if (x.status === "測定不能") units[k].unmeasurable = true;
    if (x.status === "悪化") units[k].regressed = true;
  }
  const meetingUnits = Object.entries(units)
    .filter(([, u]) => u.improved && !u.regressed)
    .map(([k]) => k);
  // 測定不能の場面が改善だった場合に基準を満たし得る単位（測っていないものを現行維持と扱わない）
  const possibleUnits = Object.entries(units)
    .filter(([, u]) => (u.improved || u.unmeasurable) && !u.regressed)
    .map(([k]) => k);
  let decision;
  if (falsePass.length) decision = "不採用（誤合格）";
  else if (missing.length) decision = "採用しない（正しさの検査の欠落）";
  else if (frequentRegressed.length)
    decision = "不採用（頻度の高い場面の悪化）";
  else if (weightedWorse.length) decision = "不採用（加重の待ちの悪化）";
  else if (
    meetingUnits.length < rule.minUnits &&
    possibleUnits.length >= rule.minUnits
  )
    decision = "未判定（測定不能の場面が判定を左右する）";
  else if (meetingUnits.length < rule.minUnits)
    decision = "現行維持（基準を満たす単位が2つ未満）";
  else if (persistentMismatch.length) decision = "未判定（正しさの不一致）";
  else if (flakeIncrease.length) decision = "未判定（不安定さの増加）";
  else if (weightedUnknown.length) decision = "未判定（加重の待ちが測定不能）";
  else decision = "採用候補";
  return {
    decision,
    meetingUnits,
    possibleUnits,
    frequentRegressed,
    weighted,
    units,
  };
}
