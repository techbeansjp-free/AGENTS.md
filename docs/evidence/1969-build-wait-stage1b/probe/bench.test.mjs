// #1969 段1bのharness自体のtest：node --test docs/evidence/1969-build-wait-stage1b/probe/bench.test.mjs
// 測定の前に、解析・照合・統計・判定の関数が段1の欠陥を再現しないことを確かめる。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  CASES,
  expectedFields,
  fixtureDefaults,
  writeWorktree,
} from "./fixture.mjs";
import {
  bootstrapRatioCI,
  classifyFailure,
  compareOutcome,
  crateResults,
  decideCandidate,
  externalCores,
  fisherGreater,
  foreignPaths,
  judgeScene,
  median,
  p90,
  parseCargoTest,
  parseSccacheLog,
  procStatBusy,
  seededPermutation,
} from "./lib.mjs";

const plan = JSON.parse(
  fs.readFileSync(new URL("./plan.json", import.meta.url), "utf8"),
);

// 1本のfdに書いたlog（cargoの「Running」とtestの結果が書かれた順のまま）
const log = [
  "   Compiling hexyl v0.17.0",
  "     Running unittests src/lib.rs (target/debug/deps/hexyl-0123abcd)",
  "running 2 tests",
  "test a::x ... ok",
  "test a::y ... FAILED",
  "",
  "failures:",
  "",
  "---- a::y stdout ----",
  "thread 'a::y' panicked at src/lib.rs:3:5:",
  "Error { kind: NotFound }",
  "",
  "failures:",
  "    a::y",
  "",
  "test result: FAILED. 1 passed; 1 failed",
  "     Running tests/integration_tests.rs (target/debug/deps/integration_tests-89abcdef)",
  "running 1 test",
  "test a::x ... ok",
  "test result: ok. 1 passed",
  "   Doc-tests hexyl",
  "test src/lib.rs - f (line 3) ... ignored",
].join("\n");

test("1本のlogからtest binaryごとにtestと失敗の原因を読む", () => {
  const o = parseCargoTest(log, 101);
  assert.deepEqual(o.tests, [
    "doc hexyl\tsrc/lib.rs - f (line 3)\tignored",
    "tests/integration_tests.rs integration_tests\ta::x\tok",
    "unittests src/lib.rs hexyl\ta::x\tok",
    "unittests src/lib.rs hexyl\ta::y\tFAILED",
  ]);
  assert.equal(o.failures.length, 1);
  assert.equal(o.failures[0].section, "unittests src/lib.rs hexyl");
  assert.deepEqual(classifyFailure(o.failures[0]), [
    "file-not-found",
    "panic-other",
  ]);
});

test("段1の欠陥の再現：stderrの区切りが遅れて届くと、同名のtestが別のbinaryに入る（1本のfdでは起きない）", () => {
  // 段1は到着順に連結した。区切り（stderr）が結果（stdout）の後に来ると、結果が前の区画に入った。
  const reordered = [
    "     Running unittests src/lib.rs (target/debug/deps/hexyl-0123abcd)",
    "test a::x ... ok",
    "test a::x ... ok", // integration_testsの結果が区切りより先に届いた
    "     Running tests/integration_tests.rs (target/debug/deps/integration_tests-89abcdef)",
  ].join("\n");
  const ref = parseCargoTest(
    log.replace("test a::y ... FAILED", "test a::y ... ok"),
    0,
  );
  const got = parseCargoTest(reordered, 0);
  assert.equal(compareOutcome(got, ref).match, false);
});

test("照合：参照でFAILEDのtestがokなら誤合格、偽の失敗は不一致", () => {
  const ref = { code: 101, tests: ["s\tt1\tok", "s\tt2\tFAILED"] };
  const ok = compareOutcome(
    { code: 101, tests: ["s\tt1\tok", "s\tt2\tFAILED"] },
    ref,
  );
  assert.equal(ok.match, true);
  assert.equal(ok.falsePass, false);
  const fp = compareOutcome(
    { code: 0, tests: ["s\tt1\tok", "s\tt2\tok"] },
    ref,
  );
  assert.equal(fp.falsePass, true);
  assert.deepEqual(fp.falsePassTests, ["s\tt2"]);
  const ff = compareOutcome(
    { code: 101, tests: ["s\tt1\tFAILED", "s\tt2\tFAILED"] },
    ref,
  );
  assert.equal(ff.falsePass, false);
  assert.equal(ff.match, false);
});

test("原因の分類は当たる全部を返す（段1は最初の1つだけ）", () => {
  const c = classifyFailure({
    test: "f2361_sort_nested_files",
    message: "failed to get current working directory\nkind: NotFound",
  });
  assert.deepEqual(c, [
    "tmpdir-removed",
    "file-not-found",
    "time-dependent-sort",
  ]);
  assert.deepEqual(classifyFailure({ test: "x", message: "" }), [
    "unclassified",
  ]);
});

test("sccacheのdebugのlogからcrateごとのhit/missを読む", () => {
  const t = [
    "[2026] DEBUG sccache::server] [v_plain]: compile result: cache miss",
    '[2026] DEBUG sccache::server] parse_arguments: CannotCache(incremental): ["--crate-name", "m_val", "--edition=2021"]',
    "[2026] DEBUG sccache::server] [v_plain]: compile result: cache hit",
    "[2026] DEBUG sccache::server] [m_build]: compile result: cache miss",
  ].join("\n");
  assert.deepEqual(crateResults(parseSccacheLog(t)), {
    v_plain: "cache hit",
    m_val: "not cached: incremental",
    m_build: "cache miss",
  });
});

test("外部の負荷：自分のprocessの木と$Bの下の実行fileを除く", () => {
  const ps = [
    "    0     0  50.0 kernel_task",
    "  100     1  10.0 /sbin/launchd-x",
    "  200     1   5.0 node",
    "  201   200 300.0 /private/var/tmp/asc/rust-mac/bin/rustc",
    "  300     1  80.0 /private/var/tmp/asc/bin/sccache",
    "  301   300 120.0 rustc",
    "  400     1  90.0 /Applications/Other.app/x",
  ].join("\n");
  const r = externalCores(ps, {
    roots: [200],
    ownPrefix: "/private/var/tmp/asc",
    excludeComm: [],
  });
  assert.equal(r.ext, 1.0);
  assert.equal(r.own, 5.05);
  const r2 = externalCores(ps + "\n  500     1  40.0 /usr/libexec/syspolicyd", {
    roots: [200],
    ownPrefix: "/private/var/tmp/asc",
    excludeComm: ["syspolicyd"],
  });
  assert.equal(r2.ext, 1.0);
  assert.equal(r2.induced, 0.9);
});

test("/proc/statのbusy", () => {
  assert.deepEqual(procStatBusy("cpu  10 0 10 70 10 0 0 0 0 0\ncpu0 1"), {
    busy: 20,
    total: 100,
  });
});

test("統計：中央値、nearest-rankのp90（10回では9番目）", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(p90([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]), 9);
  assert.equal(p90([1, 2, 3, 4, 5]), 5);
});

test("bootstrapの信頼区間は種で再現し、明らかな差を区間で示す", () => {
  const a = [10, 11, 10.5, 9.8, 10.2, 10.1, 10.4, 9.9, 10.3, 10];
  const c = a.map((x) => x * 0.5);
  const r1 = bootstrapRatioCI(a, c, { B: 2000, seed: 7 });
  const r2 = bootstrapRatioCI(a, c, { B: 2000, seed: 7 });
  assert.deepEqual(r1, r2);
  assert.ok(r1.hi < 0.6 && r1.lo > 0.4);
});

test("場面の判定：1回の外れ値で決まらない、悪化を区別する", () => {
  const rule = plan.decision;
  const boot = { B: 2000, seed: 1, level: 0.95 };
  const a = [10, 11, 10.5, 9.8, 10.2, 10.1, 10.4, 9.9, 10.3, 10];
  assert.equal(
    judgeScene(
      a,
      a.map((x) => x * 0.5),
      rule,
      boot,
    ).status,
    "改善",
  );
  assert.equal(
    judgeScene(
      a,
      a.map((x) => x * 1.3),
      rule,
      boot,
    ).status,
    "悪化",
  );
  assert.equal(
    judgeScene(
      a,
      a.map((x) => x * 0.9),
      rule,
      boot,
    ).status,
    "どちらでもない",
  );
  assert.equal(judgeScene(a, a.slice(0, 7), rule, boot).status, "測定不能");
  // 30%を少し超える点推定でも、区間の上限が0.70を超えれば改善にしない
  const noisy = [5, 9, 6, 8, 6.5, 7.5, 6, 9.5, 6.8, 7];
  const j = judgeScene(a, noisy, rule, boot);
  assert.ok(j.ratio <= 0.7 && j.hi > 0.7);
  assert.notEqual(j.status, "改善");
});

test("Fisherの片側検定", () => {
  assert.ok(fisherGreater(8, 10, 1, 10) < 0.01);
  assert.ok(fisherGreater(2, 10, 2, 10) > 0.5);
});

test("条件の順は反復で周期的に戻らない（段1は5回目で同じ順に戻った）", () => {
  const conds = ["A", "Bp", "C1", "C2", "C3"];
  const orders = Array.from({ length: 10 }, (_, r) =>
    seededPermutation(conds, plan.orderSeed + (r + 1) * 101).join(","),
  );
  assert.ok(new Set(orders).size >= 8);
  assert.deepEqual(seededPermutation(conds, 5), seededPermutation(conds, 5));
});

test("成果物の別worktreeのpath", () => {
  const buf = Buffer.from("xx/r/runs/b/w3/src/lib.rs yy /r/runs/b/w1/src");
  assert.deepEqual(
    foreignPaths(buf, "/r/runs/b/w1", [
      "/r/runs/b/w1",
      "/r/runs/b/w3",
      "/r/runs/b/w4",
    ]),
    ["/r/runs/b/w3"],
  );
});

const sc = (env, project, scene, status, medianA = 10, medianC = 10) => ({
  env,
  project,
  scene,
  status,
  medianA,
  medianC,
});
const base = {
  falsePass: [],
  missing: [],
  persistentMismatch: [],
  flakeIncrease: [],
  weights: plan.sessionWeights,
  groups: plan.sceneGroups,
  rule: plan.decision,
};

test("候補の判定：編集の場面の悪化は、新しいworktreeの改善があっても不採用（段1の規則は見なかった）", () => {
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "ripgrep", "S6-new-worktree", "改善", 30, 18),
    sc("linux", "hexyl", "S3-fn-body", "悪化", 0.9, 1.5),
  ];
  assert.equal(
    decideCandidate({ ...base, scenes }).decision,
    "不採用（頻度の高い場面の悪化）",
  );
});

test("候補の判定：同じ対象の相関した場面（S6・S7・S8、環境違い）は1つの単位", () => {
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "hexyl", "S7-parallel-2", "改善", 24, 7),
    sc("mac", "hexyl", "S8-parallel-4", "改善", 80, 40),
    sc("linux", "hexyl", "S3-fn-body", "どちらでもない", 1, 1),
  ];
  const d = decideCandidate({ ...base, scenes });
  assert.deepEqual(d.meetingUnits, ["hexyl/new-worktree"]);
  assert.equal(d.decision, "現行維持（基準を満たす単位が2つ未満）");
  const two = [
    ...scenes,
    sc("linux", "ripgrep", "S6-new-worktree", "改善", 30, 15),
  ];
  assert.equal(decideCandidate({ ...base, scenes: two }).decision, "採用候補");
});

test("候補の判定：加重の待ち（頻度の重み）が増えれば不採用", () => {
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "ripgrep", "S6-new-worktree", "改善", 30, 18),
    sc("linux", "ripgrep", "S3-fn-body", "どちらでもない", 7, 9),
    sc("linux", "ripgrep", "S4-public-api", "どちらでもない", 7, 9),
  ];
  const d = decideCandidate({ ...base, scenes });
  assert.equal(d.decision, "不採用（加重の待ちの悪化）");
  assert.ok(d.weighted["linux/ripgrep"].ratio > 1);
});

test("候補の判定：加重の待ちの比が雑音で1をわずかに超えても、区間の下限が1以下なら不採用にしない", () => {
  const noisy = (m, k) =>
    Array.from({ length: 10 }, (_, i) => m + ((i * 7 + k) % 5) * 0.4 - 0.8);
  const mk = (scene, status, a, c) => ({
    ...sc("linux", "ripgrep", scene, status, a, c),
    aSec: noisy(a, 1),
    cSec: noisy(c, 3),
  });
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "hexyl", "S1-cold", "改善", 30, 15),
    mk("S3-fn-body", "どちらでもない", 8, 8.1),
    mk("S4-public-api", "どちらでもない", 9, 9.1),
  ];
  const d = decideCandidate({ ...base, scenes, boot: { B: 2000, seed: 1 } });
  assert.ok(d.weighted["linux/ripgrep"].ratio > 1);
  assert.ok(d.weighted["linux/ripgrep"].lo <= 1);
  assert.equal(d.decision, "採用候補");
});

test("候補の判定：測定不能の場面が判定を左右する時は現行維持にしない", () => {
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "ripgrep", "S6-new-worktree", "測定不能", null, null),
  ];
  assert.equal(
    decideCandidate({ ...base, scenes }).decision,
    "未判定（測定不能の場面が判定を左右する）",
  );
  const none = [
    sc("linux", "hexyl", "S6-new-worktree", "測定不能", null, null),
  ];
  assert.equal(
    decideCandidate({ ...base, scenes: none }).decision,
    "現行維持（基準を満たす単位が2つ未満）",
  );
});

test("候補の判定：誤合格・欠落・不一致の順", () => {
  const scenes = [
    sc("linux", "hexyl", "S6-new-worktree", "改善", 12, 4),
    sc("linux", "ripgrep", "S6-new-worktree", "改善", 30, 15),
  ];
  assert.equal(
    decideCandidate({ ...base, scenes, falsePass: ["x"] }).decision,
    "不採用（誤合格）",
  );
  assert.equal(
    decideCandidate({ ...base, scenes, missing: ["x"] }).decision,
    "採用しない（正しさの検査の欠落）",
  );
  assert.equal(
    decideCandidate({ ...base, scenes, persistentMismatch: ["x"] }).decision,
    "未判定（正しさの不一致）",
  );
  assert.equal(
    decideCandidate({ ...base, scenes, flakeIncrease: ["x"] }).decision,
    "未判定（不安定さの増加）",
  );
});

test("fixture：全caseに危険の説明があり、期待値は入力から決まる", () => {
  const ids = CASES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CASES) assert.ok(c.risk.length > 5);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asc1969-"));
  try {
    const v = writeWorktree(path.join(dir, "w"), { val: 3, cfg: "1" }, dir);
    const e = expectedFields(
      path.join(dir, "w"),
      v,
      {
        ORACLE_BUILD_ENV: "x",
        ORACLE_PM_ENV: "y",
        ORACLE_VPM_ENV: "z",
        ORACLE_VB_ENV: "v",
        ORACLE_VB_GEN: "g",
        ORACLE_VCFG: "1",
      },
      "q",
      ["alt"],
    );
    assert.equal(e.val, "1003");
    assert.equal(e.cfg, "2");
    assert.equal(e.v_cfg, "2");
    assert.equal(e.manifest_dir, path.join(dir, "w", "m_manifest"));
    // 同じ内容は書き直さない（mtimeを変えない）
    const f = path.join(dir, "w", "m_val/src/lib.rs");
    const old = new Date(Date.now() - 3600e3);
    fs.utimesSync(f, old, old);
    writeWorktree(
      path.join(dir, "w"),
      { ...fixtureDefaults, val: 3, cfg: "1" },
      dir,
    );
    assert.equal(
      Math.round(fs.statSync(f).mtimeMs / 1000),
      Math.round(old.getTime() / 1000),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("計画：全条件に環境ごとの場面、S9はAのS6を基準、FDの反復は反復数の中", () => {
  for (const c of Object.values(plan.conditions))
    assert.ok(c.scenes.linux && c.scenes.mac);
  assert.equal(
    plan.scenes.find((s) => s.longLived).baselineScene,
    "S6-new-worktree",
  );
  for (const r of plan.failureDetectionReps) assert.ok(r <= plan.repetitions);
  assert.ok(plan.repetitions >= 10);
});

test("summary：合成の台帳から判定までを通す（揺れの回は有効、持続の不一致は未判定、編集の悪化は不採用）", async () => {
  const { execFileSync } = await import("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asc1969-sum-"));
  try {
    const d = path.join(dir, "linux");
    fs.mkdirSync(d);
    const jl = (name, rows) =>
      fs.writeFileSync(
        path.join(d, name),
        rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
      );
    const conds = ["A", "C2", "C3"];
    const blocks = [];
    const timing = [];
    const fds = [];
    const gate = { gateOk: true, own: 1 };
    for (const project of ["hexyl", "ripgrep"])
      for (let rep = 1; rep <= 10; rep++)
        for (const cond of conds) {
          const blockRun = `${project}-${rep}-${cond}`;
          blocks.push({
            env: "linux",
            project,
            rep,
            cond,
            error: null,
            diskKb: 100,
            blockRun,
          });
          const sec = {
            A: { "S6-new-worktree": 30, "S3-fn-body": 7 },
            C2: { "S6-new-worktree": 15, "S3-fn-body": 7 },
            C3: { "S6-new-worktree": 12, "S3-fn-body": 10 },
          }[cond];
          for (const scene of ["S3-fn-body", "S6-new-worktree"]) {
            const status =
              cond === "C2" && rep === 3
                ? "揺れ"
                : cond === "C3" && rep === 4 && project === "hexyl"
                  ? "持続"
                  : "一致";
            timing.push({
              env: "linux",
              project,
              rep,
              cond,
              scene,
              sec: sec[scene] * (1 + rep / 100),
              per: [
                {
                  w: 1,
                  status,
                  failures:
                    status === "一致"
                      ? []
                      : [{ section: "s", test: "t", causes: ["x"] }],
                  rerun:
                    status === "持続"
                      ? { failures: [{ section: "s", test: "t2" }] }
                      : undefined,
                },
              ],
              gate,
              extOk: true,
              valid: status !== "持続",
              blockRun,
            });
          }
          if (rep === 1 || rep === 10)
            for (const fd of plan.failureDetection)
              fds.push({
                env: "linux",
                project,
                rep,
                cond,
                check: fd.name,
                detected: true,
                falsePass: false,
                inconclusive: false,
                otherPassed: fd.other ? true : undefined,
                blockRun,
              });
        }
    jl("blocks.jsonl", blocks);
    jl("timing.jsonl", timing);
    jl("failure-detection.jsonl", fds);
    // REFの前の回が偽の失敗の後に例外で終わり、やり直した回が完了した（前の回の失敗でREF不成立にしない）
    const orc = [
      { cond: "REF", run: "r0", case: "R1", id: 2, falseFail: true },
    ];
    for (const cond of ["REF", "A", "C1", "C2", "C3", "C4"])
      orc.push({
        cond,
        run: "r1",
        case: "R1",
        id: 2,
        role: "control",
        critical: "v_plain",
        criticalResult: cond === "REF" || cond === "A" ? null : "cache hit",
        falsePass: false,
        falseFail: false,
      });
    jl("oracle.jsonl", orc);
    jl("oracle-conditions.jsonl", [
      { cond: "REF", run: "r0", error: "R1: disk" },
      ...["REF", "A", "C1", "C2", "C3", "C4"].map((cond) => ({
        cond,
        run: "r1",
        error: null,
      })),
    ]);
    const p2 = structuredClone(plan);
    p2.oracleExpectHit = {
      linux: { C2: { "R1#2": true }, C3: { "R1#2": true } },
    };
    for (const c of Object.values(p2.conditions))
      c.scenes.linux = c.scenes.linux.filter((x) =>
        ["S3-fn-body", "S6-new-worktree"].includes(x),
      );
    fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify(p2));
    execFileSync(
      process.execPath,
      [
        new URL("./bench.mjs", import.meta.url).pathname,
        "summary",
        "--plan",
        path.join(dir, "plan.json"),
        "--results",
        dir,
      ],
      { stdio: "pipe" },
    );
    const v = JSON.parse(
      fs.readFileSync(path.join(dir, "verdict.json"), "utf8"),
    );
    assert.deepEqual(v.extra.refValid.linux, { steps: 1, valid: true });
    assert.equal(v.C2.decision, "採用候補");
    assert.deepEqual(v.C2.meetingUnits.sort(), [
      "hexyl/new-worktree",
      "ripgrep/new-worktree",
    ]);
    assert.equal(v.C3.decision, "不採用（頻度の高い場面の悪化）");
    assert.equal(v.C3.persistentMismatch.length, 2); // hexylの反復4のS3・S6
    assert.ok(
      fs
        .readFileSync(path.join(dir, "summary.tsv"), "utf8")
        .includes("S6-new-worktree"),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
