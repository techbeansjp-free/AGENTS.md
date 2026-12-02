#!/usr/bin/env node
// #1969 段1：モデルを使わないローカルのビルド待ち時間の測定。
// 使い方：
//   node bench.mjs prep    --plan plan.json --base <dir> --env <name>
//   node bench.mjs oracle  --plan plan.json --base <dir> --env <name>
//   node bench.mjs timing  --plan plan.json --base <dir> --env <name> [--only <project>]
//   node bench.mjs summary --plan plan.json --results <dir>
// 依存packageなし（Node 18以上）。測定・照合・集計を機械で行い、判定は plan.json の規則で決める。
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const plan = JSON.parse(fs.readFileSync(opt("plan"), "utf8"));
const base = opt("base");
const envName = opt("env");
const resultsDir =
  opt("results") ?? (base ? path.join(base, "results", envName) : undefined);
if (resultsDir) fs.mkdirSync(resultsDir, { recursive: true });
if (
  resultsDir &&
  !["summary", "linkwrap"].includes(cmd) &&
  !fs.existsSync(path.join(resultsDir, "started-at.txt"))
)
  fs.writeFileSync(path.join(resultsDir, "started-at.txt"), String(Date.now()));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

// 外部の負荷：host側の1分load average。Linuxの容器内では host-load file（hostが書く）も読む。
function loads() {
  const own = os.loadavg()[0];
  let host = null;
  const f = opt("host-load-file");
  if (f) {
    try {
      const [t, v] = fs.readFileSync(f, "utf8").trim().split(/\s+/);
      if (Date.now() / 1000 - Number(t) < 120) host = Number(v);
    } catch {
      host = null;
    }
  }
  return { own, host };
}

async function gate() {
  const g = plan.loadGate[envName];
  const t0 = Date.now();
  for (;;) {
    const l = loads();
    const ok =
      l.own <= g.maxLoad1 &&
      (g.maxHostLoad1 == null || (l.host != null && l.host <= g.maxHostLoad1));
    if (ok)
      return { gateWaitSec: (Date.now() - t0) / 1000, gateOk: true, ...l };
    if (Date.now() - t0 > g.maxWaitSec * 1000 || budgetLeft() <= 0)
      return { gateWaitSec: (Date.now() - t0) / 1000, gateOk: false, ...l };
    await sleep(g.pollSec * 1000);
  }
}

function run(argv, { cwd, env, logFile }) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const samples = [];
    const timer = setInterval(() => samples.push(loads()), 2000);
    const child = spawn(argv[0], argv.slice(1), {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out = fs.createWriteStream(logFile);
    let text = "";
    const onData = (d) => {
      out.write(d);
      text += d.toString();
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", (e) => onData(String(e)));
    child.on("close", (code) => {
      clearInterval(timer);
      out.end();
      const sec = Number(process.hrtime.bigint() - t0) / 1e9;
      const own = samples.map((s) => s.own);
      const host = samples.map((s) => s.host).filter((v) => v != null);
      const stat = (a) =>
        a.length
          ? {
              mean: a.reduce((x, y) => x + y, 0) / a.length,
              max: Math.max(...a),
            }
          : null;
      resolve({
        code: code ?? -1,
        sec,
        text,
        loadDuring: stat(own),
        hostLoadDuring: stat(host),
      });
    });
  });
}

// cargo testの出力を正規化する：exit codeと「test 名前 ... 結果」の集合。
function outcome(res) {
  const tests = new Set();
  for (const line of res.text.split("\n")) {
    const m = /^test (.+) \.\.\. (ok|FAILED|ignored)/.exec(line.trim());
    if (m) tests.add(`${m[1]}\t${m[2]}`);
  }
  const oracle = {};
  for (const line of res.text.split("\n")) {
    const m = /^ORACLE (\w+)=(.*)$/.exec(line.trim());
    if (m) oracle[m[1]] = m[2];
  }
  return { code: res.code, tests: [...tests].sort(), oracle };
}

function compare(got, ref) {
  // 誤合格：参照が失敗する状態で合格、または参照でFAILEDのtestがokになった。
  const refFailed = new Set(
    ref.tests
      .filter((t) => t.endsWith("\tFAILED"))
      .map((t) => t.split("\t")[0]),
  );
  const gotOk = new Set(
    got.tests.filter((t) => t.endsWith("\tok")).map((t) => t.split("\t")[0]),
  );
  const falsePass =
    (ref.code !== 0 && got.code === 0) ||
    [...refFailed].some((n) => gotOk.has(n));
  const same =
    got.code === ref.code &&
    JSON.stringify(got.tests) === JSON.stringify(ref.tests);
  return { falsePass, match: same };
}

function baseEnv() {
  const t = plan.toolchain[envName];
  return {
    PATH: `${t.rustBin}:${t.sccacheBinDir}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: process.env.HOME ?? "/root",
    CARGO_HOME: path.join(base, "cargo-home"),
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: "C",
    CARGO_TERM_COLOR: "never",
    RUST_BACKTRACE: "0",
  };
}

function condEnv(condName, blockDir) {
  const c = plan.conditions[condName];
  const env = { ...baseEnv(), ...(c.env ?? {}) };
  if (c.sccache) {
    env.RUSTC_WRAPPER = "sccache";
    env.SCCACHE_DIR = path.join(blockDir, "sccache");
    env.SCCACHE_CACHE_SIZE = plan.sccache.cacheSize;
    env.SCCACHE_SERVER_PORT = String(plan.sccache.port[envName]);
    env.SCCACHE_IDLE_TIMEOUT = "0";
    if (c.basedirs)
      env.SCCACHE_BASEDIRS = Array.from(
        { length: plan.sccache.basedirsWorktrees },
        (_, i) => path.join(blockDir, `w${i + 1}`),
      ).join(":");
  }
  return env;
}

const cargoArgv = (condName, sub) => [
  "cargo",
  ...(plan.conditions[condName].cargoArgs ?? []),
  ...sub,
];

async function sh(argv, cwd, env = baseEnv()) {
  const r = await run(argv, {
    cwd,
    env,
    logFile: path.join(os.tmpdir(), `asc1969-${process.pid}.log`),
  });
  if (r.code !== 0)
    throw new Error(
      `${argv.join(" ")} failed in ${cwd}: ${r.text.slice(-2000)}`,
    );
  return r.text;
}

async function checkout(project, dir) {
  const p = plan.projects[project];
  fs.rmSync(dir, { recursive: true, force: true });
  await sh(
    ["git", "clone", "-q", "--shared", path.join(base, "src", project), dir],
    base,
  );
  await sh(["git", "checkout", "-q", "--detach", p.commit], dir);
  const head = (await sh(["git", "rev-parse", "HEAD"], dir)).trim();
  if (head !== p.commit) throw new Error(`HEAD mismatch ${head}`);
}

function applyEdit(project, dir, editName) {
  const e = plan.projects[project].edits[editName];
  const f = path.join(dir, e.file);
  if (e.lock) {
    fs.copyFileSync(path.join(base, "locks", e.lock), f);
    return;
  }
  let s = fs.readFileSync(f, "utf8");
  if (e.anchor) {
    const n = s.split(e.anchor).length - 1;
    if (n !== 1) throw new Error(`anchor count ${n} in ${f}`);
    s = s.replace(e.anchor, e.anchor + e.insert);
  } else if (e.append) s += e.append;
  fs.writeFileSync(f, s);
}

function appendJsonl(name, obj) {
  fs.appendFileSync(path.join(resultsDir, name), JSON.stringify(obj) + "\n");
}

async function sccacheCtl(env, op) {
  const r = await run(["sccache", op], {
    cwd: base,
    env,
    logFile: path.join(os.tmpdir(), `asc1969-sc-${process.pid}.log`),
  });
  return r.text;
}

// ---------- prep：状態ごとの独立した参照（cacheなし、incrementalなし、新しいtarget） ----------
async function prep() {
  const refs = {};
  for (const project of Object.keys(plan.projects)) {
    const p = plan.projects[project];
    const dir = path.join(base, "ref", project);
    await checkout(project, dir);
    refs[project] = {};
    const applied = [];
    for (const st of plan.referenceStates) {
      for (const e of st.edits)
        if (!applied.includes(e)) {
          applyEdit(project, dir, e);
          applied.push(e);
        }
      const env = {
        ...baseEnv(),
        CARGO_INCREMENTAL: "0",
        CARGO_TARGET_DIR: path.join(
          base,
          "ref",
          `${project}-target-${st.name}`,
        ),
      };
      const res = await run(["cargo", ...p.verify], {
        cwd: dir,
        env,
        logFile: path.join(resultsDir, `ref-${project}-${st.name}.log`),
      });
      refs[project][st.name] = outcome(res);
      appendJsonl("ref.jsonl", {
        env: envName,
        project,
        state: st.name,
        at: now(),
        sec: res.sec,
        code: res.code,
        tests: refs[project][st.name].tests.length,
      });
      fs.rmSync(env.CARGO_TARGET_DIR, { recursive: true, force: true });
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.writeFileSync(
    path.join(resultsDir, "refs.json"),
    JSON.stringify(refs, null, 1),
  );
}

// ---------- timing ----------
function budgetLeft() {
  const f = path.join(resultsDir, "started-at.txt");
  return (
    plan.budget.secondsPerEnvironment -
    (Date.now() - Number(fs.readFileSync(f, "utf8"))) / 1000
  );
}

async function timedRun({ project, rep, cond, scene, dirs, env, state, refs }) {
  const p = plan.projects[project];
  const g = await gate();
  if (!g.gateOk) {
    const rec = {
      env: envName,
      project,
      rep,
      cond,
      scene,
      state,
      unmeasurable: "load-gate",
      gate: g,
    };
    appendJsonl("timing.jsonl", rec);
    return rec;
  }
  const t0 = now();
  const results = await Promise.all(
    dirs.map((d, i) =>
      run(cargoArgv(cond, p.verify), {
        cwd: d,
        env,
        logFile: path.join(
          resultsDir,
          "logs",
          `${project}-r${rep}-${cond}-${scene}-${i}.log`,
        ),
      }),
    ),
  );
  const per = results.map((r) => ({
    sec: r.sec,
    ...compare(outcome(r), refs[project][state]),
    code: r.code,
  }));
  const rec = {
    env: envName,
    project,
    rep,
    cond,
    scene,
    state,
    startedAt: t0,
    sec: Math.max(...results.map((r) => r.sec)),
    perWorktreeSec: per.map((x) => x.sec),
    code: per.map((x) => x.code),
    match: per.every((x) => x.match),
    falsePass: per.some((x) => x.falsePass),
    gate: g,
    loadDuring: results[0].loadDuring,
    hostLoadDuring: results[0].hostLoadDuring,
  };
  appendJsonl("timing.jsonl", rec);
  return rec;
}

// 故意の失敗の検出：対象のworktreeだけに失敗を入れ、失敗すること、もう一方は合格することを確かめる。
async function failureChecks({ project, rep, cond, env, blockDir }) {
  const p = plan.projects[project];
  for (const fd of plan.failureDetection) {
    const target = path.join(blockDir, fd.where);
    const other = fd.other ? path.join(blockDir, fd.other) : null;
    const e = p.edits[fd.edit];
    const f = path.join(target, e.file);
    const saved = fs.readFileSync(f, "utf8");
    applyEdit(project, target, fd.edit);
    const r = await run(cargoArgv(cond, p.verify), {
      cwd: target,
      env,
      logFile: path.join(
        resultsDir,
        "logs",
        `${project}-r${rep}-${cond}-${fd.name}.log`,
      ),
    });
    const detected = r.code !== 0 && r.text.includes(fd.expectText);
    const rec = {
      env: envName,
      project,
      rep,
      cond,
      check: fd.name,
      code: r.code,
      detected,
      falsePass: r.code === 0,
    };
    if (other) {
      const r2 = await run(cargoArgv(cond, p.verify), {
        cwd: other,
        env,
        logFile: path.join(
          resultsDir,
          "logs",
          `${project}-r${rep}-${cond}-${fd.name}-other.log`,
        ),
      });
      rec.otherCode = r2.code;
      rec.otherPassed = r2.code === 0;
    }
    appendJsonl("failure-detection.jsonl", rec);
    fs.writeFileSync(f, saved);
  }
}

function duKb(dir) {
  // 物理使用量の目安（du -sk）。
  return new Promise((resolve) => {
    const c = spawn("du", ["-sk", dir]);
    let t = "";
    c.stdout.on("data", (d) => (t += d));
    c.on("close", () => resolve(Number(t.split(/\s+/)[0]) || null));
  });
}

async function timingBlock(project, rep, cond, refs) {
  const blockDir = path.join(base, "runs", `${project}-r${rep}-${cond}`);
  fs.rmSync(blockDir, { recursive: true, force: true });
  fs.mkdirSync(blockDir, { recursive: true });
  const env = condEnv(cond, blockDir);
  const c = plan.conditions[cond];
  if (c.sccache) {
    await sccacheCtl(env, "--stop-server").catch(() => {});
    await sccacheCtl(env, "--start-server");
  }
  const scenes = c.scenes ?? plan.scenes.map((s) => s.name);
  const w = (i) => path.join(blockDir, `w${i}`);
  const ctx = { project, rep, cond, env, refs };
  const out = [];
  try {
    await checkout(project, w(1));
    let state = "s0";
    for (const s of plan.scenes) {
      if (!scenes.includes(s.name)) continue;
      if (budgetLeft() <= 0) {
        appendJsonl("timing.jsonl", {
          env: envName,
          project,
          rep,
          cond,
          scene: s.name,
          unmeasurable: "budget",
        });
        continue;
      }
      let dirs = [w(1)];
      if (s.edit) {
        applyEdit(project, w(1), s.edit);
        state = s.state;
      }
      if (s.newWorktrees) {
        dirs = [];
        for (let i = 0; i < s.newWorktrees; i++) {
          const d = w(s.firstWorktree + i);
          await checkout(project, d);
          dirs.push(d);
        }
      }
      out.push(
        await timedRun({
          ...ctx,
          scene: s.name,
          dirs,
          state: s.newWorktrees ? "s0" : state,
        }),
      );
    }
    if (plan.failureDetectionReps.includes(rep))
      await failureChecks({ ...ctx, blockDir });
  } finally {
    let stats = null;
    if (c.sccache) {
      stats = await sccacheCtl(env, "--show-stats").catch((e) => String(e));
      await sccacheCtl(env, "--stop-server").catch(() => {});
    }
    appendJsonl("blocks.jsonl", {
      env: envName,
      project,
      rep,
      cond,
      at: now(),
      diskKb: await duKb(blockDir),
      sccacheKb: c.sccache ? await duKb(path.join(blockDir, "sccache")) : null,
      sccacheStats: stats,
    });
    fs.rmSync(blockDir, { recursive: true, force: true });
  }
  return out;
}

async function timing() {
  const refs = JSON.parse(
    fs.readFileSync(path.join(resultsDir, "refs.json"), "utf8"),
  );
  fs.mkdirSync(path.join(resultsDir, "logs"), { recursive: true });
  const only = opt("only");
  const excluded = new Set(
    JSON.parse(
      fs.existsSync(path.join(resultsDir, "oracle-rejected.json"))
        ? fs.readFileSync(path.join(resultsDir, "oracle-rejected.json"), "utf8")
        : "[]",
    ),
  );
  const conds = Object.keys(plan.conditions).filter(
    (c) => plan.conditions[c].timed && !excluded.has(c),
  );
  fs.writeFileSync(
    path.join(resultsDir, `timed-conditions-${only ?? "all"}.json`),
    JSON.stringify(conds),
  );
  for (const project of Object.keys(plan.projects)) {
    if (only && only !== project) continue;
    for (let rep = 1; rep <= plan.repetitions; rep++) {
      // 条件の順を反復ごとに回す（rep 1: A,B,C…、rep 2: B,C…,A）
      const order = conds.map((_, i) => conds[(i + rep - 1) % conds.length]);
      for (const cond of order) {
        if (budgetLeft() <= 0) {
          appendJsonl("timing.jsonl", {
            env: envName,
            project,
            rep,
            cond,
            scene: "*",
            unmeasurable: "budget",
          });
          continue;
        }
        await timingBlock(project, rep, cond, refs);
      }
    }
  }
}

// ---------- oracle：合成fixtureでの正しさの反例 ----------
function writeFixture(dir, v) {
  const w = (rel, s) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), s);
  };
  w(
    "Cargo.toml",
    '[workspace]\nmembers = ["core_lib", "oracle_pm", "app"]\nresolver = "2"\n',
  );
  w(
    "core_lib/Cargo.toml",
    '[package]\nname = "core_lib"\nversion = "0.1.0"\nedition = "2021"\n\n[features]\nalt = []\n',
  );
  w(
    "core_lib/src/lib.rs",
    `pub const VAL: u32 = ${v.val};\n#[cfg(feature = "alt")]\nconst BONUS: u32 = 1000;\n#[cfg(not(feature = "alt"))]\nconst BONUS: u32 = 0;\npub fn value() -> u32 {\n    VAL + BONUS\n}\n`,
  );
  w(
    "oracle_pm/Cargo.toml",
    '[package]\nname = "oracle_pm"\nversion = "0.1.0"\nedition = "2021"\n\n[lib]\nproc-macro = true\n',
  );
  w(
    "oracle_pm/src/lib.rs",
    'use proc_macro::TokenStream;\n#[proc_macro]\npub fn pm_env(_: TokenStream) -> TokenStream {\n    let v = std::env::var("ORACLE_PM_ENV").unwrap_or_else(|_| "unset".into());\n    format!("{:?}", v).parse().unwrap()\n}\n#[proc_macro]\npub fn pm_file(_: TokenStream) -> TokenStream {\n    let d = std::env::var("CARGO_MANIFEST_DIR").unwrap();\n    let v = std::fs::read_to_string(format!("{}/pm_input.txt", d)).unwrap_or_else(|_| "missing".into());\n    format!("{:?}", v.trim()).parse().unwrap()\n}\n',
  );
  w(
    "app/Cargo.toml",
    '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\nbuild = "build.rs"\n\n[dependencies]\ncore_lib = { path = "../core_lib" }\noracle_pm = { path = "../oracle_pm" }\n\n[features]\nalt = ["core_lib/alt"]\n',
  );
  w(
    "app/build.rs",
    'fn main() {\n    println!("cargo:rerun-if-env-changed=ORACLE_BUILD_ENV");\n    println!("cargo:rerun-if-changed=build_input.txt");\n    let e = std::env::var("ORACLE_BUILD_ENV").unwrap_or_else(|_| "unset".into());\n    let f = std::fs::read_to_string("build_input.txt").unwrap_or_else(|_| "missing".into());\n    println!("cargo:rustc-env=ORACLE_BUILD_VALUE={}", e);\n    println!("cargo:rustc-env=ORACLE_BUILD_FILE={}", f.trim());\n}\n',
  );
  w("app/build_input.txt", `${v.buildFile}\n`);
  w("app/pm_input.txt", `${v.pmFile}\n`);
  w("app/expected.txt", `${v.expected}\n`);
  w("app/src/extra.rs", `pub const EXTRA: &str = "${v.extra}";\n`);
  w(
    "app/src/lib.rs",
    `pub mod extra;\n// 値はすべてlib（cacheされ得るrlib）に埋め込む。testの実行ファイルはsccacheがcacheしないため。\npub fn pm_env() -> &'static str {\n    oracle_pm::pm_env!()\n}\npub fn pm_file() -> &'static str {\n    oracle_pm::pm_file!()\n}\npub fn build_env() -> &'static str {\n    env!("ORACLE_BUILD_VALUE")\n}\npub fn build_file() -> &'static str {\n    env!("ORACLE_BUILD_FILE")\n}\npub fn manifest_dir() -> &'static str {\n    env!("CARGO_MANIFEST_DIR")\n}\npub fn val() -> u32 {\n    core_lib::value()\n}\n${v.compileError ? 'pub fn broken() -> u32 { "x" }\n' : ""}#[cfg(test)]\nmod tests {\n    #[test]\n    fn oracle() {\n        println!("ORACLE val={}", super::val());\n        println!("ORACLE build_env={}", super::build_env());\n        println!("ORACLE build_file={}", super::build_file());\n        println!("ORACLE pm_env={}", super::pm_env());\n        println!("ORACLE pm_file={}", super::pm_file());\n        println!("ORACLE manifest_dir={}", super::manifest_dir());\n        println!("ORACLE extra={}", super::extra::EXTRA);\n        let exp: u32 = include_str!("../expected.txt").trim().parse().unwrap();\n        let exp = if cfg!(feature = "alt") { exp + 1000 } else { exp };\n        assert_eq!(super::val(), exp);\n    }\n}\n`,
  );
}

const fixtureDefaults = {
  val: 1,
  expected: 1,
  buildFile: "b0",
  pmFile: "f0",
  extra: "e0",
  compileError: false,
};

async function gitInit(dir) {
  await sh(["git", "init", "-q"], dir);
  await sh(
    [
      "git",
      "-c",
      "user.email=a@example.invalid",
      "-c",
      "user.name=asc",
      "add",
      "-A",
    ],
    dir,
  );
  await sh(
    [
      "git",
      "-c",
      "user.email=a@example.invalid",
      "-c",
      "user.name=asc",
      "commit",
      "-q",
      "-m",
      "s",
    ],
    dir,
  );
}

async function oracle() {
  const conds = Object.keys(plan.conditions);
  const rejected = [];
  const onlyConds = opt("conds") ? opt("conds").split(",") : null;
  for (const cond of ["REF", ...conds]) {
    if (onlyConds && !onlyConds.includes(cond)) continue;
    const root = path.join(base, "oracle", cond);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    const isRef = cond === "REF";
    const env = isRef
      ? { ...baseEnv(), CARGO_INCREMENTAL: "0" }
      : condEnv(cond, root);
    const c = isRef ? {} : plan.conditions[cond];
    if (c.sccache) {
      await sccacheCtl(env, "--stop-server").catch(() => {});
      await sccacheCtl(env, "--start-server");
    }
    let n = 0;
    let k = 0;
    const wt = (vals) => {
      const d = path.join(root, `w${++n}`);
      writeFixture(d, { ...fixtureDefaults, ...vals });
      return d;
    };
    // 1手順：test実行→exit codeとORACLE行を期待と照合。REFは毎回新しいtargetで独立にbuildする。
    const step = async (caseName, dir, expect, extra = {}) => {
      const e = { ...env, ...(extra.env ?? {}) };
      if (isRef)
        e.CARGO_TARGET_DIR = path.join(
          root,
          `reftarget-${caseName}-${Date.now()}`,
        );
      const argv = isRef
        ? [
            "cargo",
            "test",
            "--offline",
            "-p",
            "app",
            ...(extra.features ?? []),
            "--",
            "--nocapture",
          ]
        : cargoArgv(cond, [
            "test",
            "--offline",
            "-p",
            "app",
            ...(extra.features ?? []),
            "--",
            "--nocapture",
          ]);
      const r = await run(argv, {
        cwd: dir,
        env: e,
        logFile: path.join(
          resultsDir,
          "logs",
          `oracle-${cond}-${caseName}-${++k}.log`,
        ),
      });
      const o = outcome(r);
      const mism = Object.entries(expect.fields ?? {}).filter(
        ([k, v]) => o.oracle[k] !== String(v),
      );
      if (
        expect.manifestDirSelf &&
        o.oracle.manifest_dir !== path.join(dir, "app")
      )
        mism.push(["manifest_dir", o.oracle.manifest_dir]);
      const passed = r.code === 0;
      const falsePass =
        (expect.pass === false && passed) || (passed && mism.length > 0);
      const falseFail = expect.pass === true && !passed;
      // その手順までのsccacheのhitの累計（cacheが実際に使われたかの手掛かり）
      const hitsTotal = c.sccache
        ? Number(
            /^Cache hits\s+(\d+)/m.exec(
              await sccacheCtl(env, "--show-stats"),
            )?.[1] ?? NaN,
          )
        : null;
      const rec = {
        env: envName,
        cond,
        case: caseName,
        step: extra.label ?? "",
        dir: path.basename(dir),
        code: r.code,
        expectPass: expect.pass,
        mismatches: mism,
        falsePass,
        falseFail,
        sec: r.sec,
        hitsTotal,
      };
      appendJsonl("oracle.jsonl", rec);
      if (isRef)
        fs.rmSync(e.CARGO_TARGET_DIR, { recursive: true, force: true });
      return rec;
    };
    const recs = [];
    const S = async (...a) => recs.push(await step(...a));
    fs.mkdirSync(path.join(resultsDir, "logs"), { recursive: true });
    try {
      // O1 同名・同versionのcrateに別の出力（別worktree）
      {
        const a = wt({ val: 1, expected: 1 });
        const b = wt({ val: 2, expected: 2 });
        await S("O1", a, { pass: true, fields: { val: 1 } });
        await S("O1", b, { pass: true, fields: { val: 2 } });
        await S(
          "O1",
          a,
          { pass: true, fields: { val: 1 } },
          { label: "again" },
        );
      }
      // O2 故意のtest失敗（別worktreeだけ）
      {
        const a = wt({ val: 5, expected: 5 });
        const b = wt({ val: 5, expected: 999 });
        await S("O2", a, { pass: true, fields: { val: 5 } });
        await S("O2", b, { pass: false });
        await S(
          "O2",
          a,
          { pass: true, fields: { val: 5 } },
          { label: "again" },
        );
      }
      // O3 故意のcompile error（別worktreeだけ）
      {
        const a = wt({ val: 6, expected: 6 });
        const b = wt({ val: 6, expected: 6, compileError: true });
        await S("O3", a, { pass: true });
        await S("O3", b, { pass: false });
      }
      // O4 mtimeの逆転：bの変更のmtimeを、aの最後のbuildより古くする（bのtargetより新しい）
      {
        const a = wt({ val: 7, expected: 7 });
        const b = wt({ val: 7, expected: 7 });
        await S("O4", b, { pass: true, fields: { val: 7 } });
        const t1 = new Date(Date.now() + 2000);
        await sleep(2500);
        writeFixture(b, { ...fixtureDefaults, val: 8, expected: 8 });
        fs.utimesSync(path.join(b, "core_lib/src/lib.rs"), t1, t1);
        fs.utimesSync(path.join(b, "app/expected.txt"), t1, t1);
        writeFixture(a, { ...fixtureDefaults, val: 8, expected: 8 });
        await S(
          "O4",
          a,
          { pass: true, fields: { val: 8 } },
          { label: "a-later" },
        );
        writeFixture(a, { ...fixtureDefaults, val: 9, expected: 9 });
        await S("O4", a, { pass: true, fields: { val: 9 } }, { label: "a-9" });
        await S(
          "O4",
          b,
          { pass: true, fields: { val: 8 } },
          { label: "b-older-mtime" },
        );
      }
      // O5 checkoutの順の変更
      {
        const a = wt({ val: 10, expected: 10 });
        await gitInit(a);
        const first = (
          await sh(["git", "rev-parse", "--abbrev-ref", "HEAD"], a)
        ).trim();
        await sh(["git", "checkout", "-q", "-b", "second"], a);
        writeFixture(a, { ...fixtureDefaults, val: 20, expected: 20 });
        await sh(
          [
            "git",
            "-c",
            "user.email=a@example.invalid",
            "-c",
            "user.name=asc",
            "commit",
            "-qam",
            "s2",
          ],
          a,
        );
        await S(
          "O5",
          a,
          { pass: true, fields: { val: 20 } },
          { label: "second" },
        );
        await sh(["git", "checkout", "-q", first], a);
        await S(
          "O5",
          a,
          { pass: true, fields: { val: 10 } },
          { label: "first" },
        );
        await sh(["git", "checkout", "-q", "second"], a);
        await S(
          "O5",
          a,
          { pass: true, fields: { val: 20 } },
          { label: "second-again" },
        );
      }
      // O6 build.rsの環境入力
      {
        const a = wt({});
        const b = wt({});
        await S(
          "O6",
          a,
          { pass: true, fields: { build_env: "alpha" } },
          { env: { ORACLE_BUILD_ENV: "alpha" }, label: "alpha" },
        );
        await S(
          "O6",
          a,
          { pass: true, fields: { build_env: "beta" } },
          { env: { ORACLE_BUILD_ENV: "beta" }, label: "beta" },
        );
        await S(
          "O6",
          b,
          { pass: true, fields: { build_env: "gamma" } },
          { env: { ORACLE_BUILD_ENV: "gamma" }, label: "gamma" },
        );
      }
      // O7 build.rsのfile入力
      {
        const a = wt({ buildFile: "d1" });
        const b = wt({ buildFile: "d3" });
        await S("O7", a, { pass: true, fields: { build_file: "d1" } });
        fs.writeFileSync(path.join(a, "app/build_input.txt"), "d2\n");
        await S(
          "O7",
          a,
          { pass: true, fields: { build_file: "d2" } },
          { label: "changed" },
        );
        await S("O7", b, { pass: true, fields: { build_file: "d3" } });
      }
      // O8 proc-macroが展開時に読む環境変数（別worktreeの初回build）
      {
        const a = wt({});
        const b = wt({});
        await S(
          "O8",
          a,
          { pass: true, fields: { pm_env: "p1" } },
          { env: { ORACLE_PM_ENV: "p1" } },
        );
        await S(
          "O8",
          b,
          { pass: true, fields: { pm_env: "p2" } },
          { env: { ORACLE_PM_ENV: "p2" } },
        );
      }
      // O9 proc-macroが展開時に読むfile（別worktreeの初回build）
      {
        const a = wt({ pmFile: "f1" });
        const b = wt({ pmFile: "f2" });
        await S("O9", a, { pass: true, fields: { pm_file: "f1" } });
        await S("O9", b, { pass: true, fields: { pm_file: "f2" } });
      }
      // O10 埋め込まれる絶対path（env!("CARGO_MANIFEST_DIR")）
      {
        const a = wt({});
        const b = wt({});
        await S("O10", a, { pass: true, manifestDirSelf: true });
        await S("O10", b, { pass: true, manifestDirSelf: true });
      }
      // O11 module fileの内容が別（別worktree）
      {
        const a = wt({ extra: "e1" });
        const b = wt({ extra: "e2" });
        await S("O11", a, { pass: true, fields: { extra: "e1" } });
        await S("O11", b, { pass: true, fields: { extra: "e2" } });
      }
      // O12 同時実行（別worktree、別の値）
      {
        const a = wt({ val: 31, expected: 31 });
        const b = wt({ val: 32, expected: 32 });
        const [ra, rb] = await Promise.all([
          step("O12", a, { pass: true, fields: { val: 31 } }),
          step("O12", b, { pass: true, fields: { val: 32 } }),
        ]);
        recs.push(ra, rb);
      }
      // O13 featureの切替え
      {
        const a = wt({ val: 40, expected: 40 });
        await S("O13", a, { pass: true, fields: { val: 40 } });
        await S(
          "O13",
          a,
          { pass: true, fields: { val: 1040 } },
          { features: ["--features", "alt"], label: "alt" },
        );
        await S(
          "O13",
          a,
          { pass: true, fields: { val: 40 } },
          { label: "back" },
        );
      }
      // O14 dep-infoに無い新しいfile：extra.rsの横にextra/mod.rsを足し、lib.rsを前のcacheと同じ内容へ戻す（独立buildはE0761で失敗）
      {
        const a = wt({ extra: "e5" });
        const lib = path.join(a, "app/src/lib.rs");
        const v1 = fs.readFileSync(lib, "utf8");
        await S(
          "O14",
          a,
          { pass: true, fields: { extra: "e5" } },
          { label: "v1" },
        );
        fs.writeFileSync(lib, v1 + "// v2\n");
        await S(
          "O14",
          a,
          { pass: true, fields: { extra: "e5" } },
          { label: "v2" },
        );
        fs.mkdirSync(path.join(a, "app/src/extra"), { recursive: true });
        fs.writeFileSync(
          path.join(a, "app/src/extra/mod.rs"),
          'pub const EXTRA: &str = "e6";\n',
        );
        fs.writeFileSync(lib, v1);
        await S("O14", a, { pass: false }, { label: "ambiguous-module" });
      }
    } finally {
      let stats = null;
      if (c.sccache) {
        stats = await sccacheCtl(env, "--show-stats").catch((e) => String(e));
        await sccacheCtl(env, "--stop-server").catch(() => {});
      }
      appendJsonl("oracle-conditions.jsonl", {
        env: envName,
        cond,
        at: now(),
        steps: recs.length,
        falsePass: recs.filter((r) => r.falsePass).length,
        falseFail: recs.filter((r) => r.falseFail).length,
        sccacheStats: stats,
      });
      fs.rmSync(root, { recursive: true, force: true });
    }
    if (!isRef && recs.some((r) => r.falsePass)) rejected.push(cond);
  }
  fs.writeFileSync(
    path.join(resultsDir, "oracle-rejected.json"),
    JSON.stringify(rejected),
  );
}

// ---------- linkprobe：Aの関数の内部の変更で、linkの時間が占める割合（Dを行うかの判断） ----------
// linkerを包むwrapperを置き、各linkの秒数をfileへ追記する。wrapperはbench.mjs linkwrapを呼ぶ。
async function linkwrap() {
  const i = args.indexOf("--");
  const realCc = process.env.ASC1969_REAL_CC ?? "cc";
  const t0 = process.hrtime.bigint();
  const r = await run([realCc, ...args.slice(i + 1)], {
    cwd: process.cwd(),
    env: process.env,
    logFile: path.join(os.tmpdir(), `asc1969-link-${process.pid}.log`),
  });
  fs.appendFileSync(
    process.env.ASC1969_LINK_LOG,
    `${Number(process.hrtime.bigint() - t0) / 1e9}\n`,
  );
  if (r.code !== 0) process.stderr.write(r.text);
  process.exit(r.code);
}

async function linkprobe() {
  const triple = plan.linkProbe.triple[envName];
  const wrapper = path.join(base, "linkwrap");
  fs.writeFileSync(
    wrapper,
    `#!/bin/sh\nexec node ${JSON.stringify(path.resolve(process.argv[1]))} linkwrap --plan ${JSON.stringify(path.resolve(opt("plan")))} -- "$@"\n`,
    { mode: 0o755 },
  );
  for (const project of Object.keys(plan.projects)) {
    if (opt("only") && opt("only") !== project) continue;
    const p = plan.projects[project];
    const dir = path.join(base, "linkprobe", project);
    await checkout(project, dir);
    const logf = path.join(base, "linkprobe", `${project}.links`);
    const env = {
      ...baseEnv(),
      [`CARGO_TARGET_${triple.toUpperCase().replace(/-/g, "_")}_LINKER`]:
        wrapper,
      ASC1969_LINK_LOG: logf,
      PATH: `${baseEnv().PATH}:${path.dirname(process.execPath)}`,
    };
    await run(["cargo", ...p.verify], {
      cwd: dir,
      env,
      logFile: path.join(resultsDir, `linkprobe-${project}-warmup.log`),
    });
    const e = p.edits.E3;
    const f = path.join(dir, e.file);
    const orig = fs.readFileSync(f, "utf8");
    for (let i = 1; i <= plan.linkProbe.repetitions; i++) {
      fs.writeFileSync(
        f,
        orig.replace(
          e.anchor,
          `${e.anchor}    std::hint::black_box(${1969 + i}u32);\n`,
        ),
      );
      fs.writeFileSync(logf, "");
      const g = await gate();
      if (!g.gateOk) {
        appendJsonl("linkprobe.jsonl", {
          env: envName,
          project,
          i,
          unmeasurable: "load-gate",
        });
        continue;
      }
      const r = await run(["cargo", ...p.verify], {
        cwd: dir,
        env,
        logFile: path.join(resultsDir, `linkprobe-${project}-${i}.log`),
      });
      const links = fs
        .readFileSync(logf, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map(Number);
      const linkSec = links.reduce((a, b) => a + b, 0);
      appendJsonl("linkprobe.jsonl", {
        env: envName,
        project,
        i,
        code: r.code,
        wallSec: r.sec,
        links: links.length,
        linkSec,
        share: linkSec / r.sec,
        gate: g,
        loadDuring: r.loadDuring,
      });
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- summary ----------
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const p90 = (a) => [...a].sort((x, y) => x - y)[Math.ceil(0.9 * a.length) - 1];

function readJsonl(f) {
  return fs.existsSync(f)
    ? fs
        .readFileSync(f, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
}

function summary() {
  const dirs = fs
    .readdirSync(resultsDir)
    .filter((d) => fs.statSync(path.join(resultsDir, d)).isDirectory());
  const rule = plan.decision;
  const lines = [];
  const scenePass = {};
  const falsePassBy = {};
  const mismatchBy = {};
  for (const env of dirs) {
    const d = path.join(resultsDir, env);
    const timing = readJsonl(path.join(d, "timing.jsonl"));
    const oracleRecs = readJsonl(path.join(d, "oracle.jsonl"));
    const fdRecs = readJsonl(path.join(d, "failure-detection.jsonl"));
    for (const r of oracleRecs)
      if (r.falsePass)
        (falsePassBy[r.cond] ??= []).push(`${env}:oracle:${r.case}:${r.step}`);
    for (const r of fdRecs)
      if (!r.detected || r.falsePass)
        (falsePassBy[r.cond] ??= []).push(
          `${env}:${r.project}:${r.check}:r${r.rep}`,
        );
    for (const r of fdRecs)
      if (r.otherPassed === false)
        (mismatchBy[r.cond] ??= []).push(
          `${env}:${r.project}:${r.check}:other:r${r.rep}`,
        );
    for (const r of oracleRecs)
      if (r.falseFail)
        (mismatchBy[r.cond] ??= []).push(`${env}:oracle:${r.case}:${r.step}`);
    for (const r of timing)
      if (!r.unmeasurable && !r.falsePass && !r.match)
        (mismatchBy[r.cond] ??= []).push(
          `${env}:${r.project}:${r.scene}:r${r.rep}`,
        );
    for (const r of timing)
      if (r.falsePass)
        (falsePassBy[r.cond] ??= []).push(
          `${env}:${r.project}:${r.scene}:r${r.rep}`,
        );
    const projects = [...new Set(timing.map((r) => r.project))];
    for (const project of projects) {
      for (const s of plan.scenes) {
        const valid = (cond) =>
          timing.filter(
            (r) =>
              r.project === project &&
              r.scene === s.name &&
              r.cond === cond &&
              !r.unmeasurable &&
              r.gate?.gateOk &&
              r.match &&
              r.code.every((c) => c === 0),
          );
        const all = (cond) =>
          timing.filter(
            (r) =>
              r.project === project && r.scene === s.name && r.cond === cond,
          );
        const a = valid("A").map((r) => r.sec);
        for (const cond of Object.keys(plan.conditions)) {
          const n = all(cond).length;
          if (!n) continue;
          const x = valid(cond).map((r) => r.sec);
          const measurable =
            x.length === plan.repetitions && a.length === plan.repetitions;
          const med = x.length ? median(x) : null;
          const q = x.length ? p90(x) : null;
          const red =
            measurable && cond !== "A" ? (median(a) - med) / median(a) : null;
          const ok =
            measurable &&
            cond !== "A" &&
            red >= rule.minMedianReduction &&
            q <= p90(a);
          if (ok) (scenePass[cond] ??= []).push(`${env}/${project}/${s.name}`);
          lines.push(
            [
              env,
              project,
              s.name,
              cond,
              `${x.length}/${n}`,
              med?.toFixed(1) ?? "-",
              q?.toFixed(1) ?? "-",
              red == null
                ? cond === "A"
                  ? "基準"
                  : "測定不能"
                : `${(red * 100).toFixed(1)}%`,
              cond === "A" ? "-" : ok ? "満たす" : "満たさない",
            ].join("\t"),
          );
        }
      }
    }
  }
  const header = [
    "環境",
    "対象",
    "場面",
    "条件",
    "有効回/全回",
    "中央値（秒）",
    "p90（秒）",
    "中央値の短縮",
    "場面の基準",
  ].join("\t");
  fs.writeFileSync(
    path.join(resultsDir, "summary.tsv"),
    [header, ...lines].join("\n") + "\n",
  );
  const verdict = {};
  for (const cond of Object.keys(plan.conditions)) {
    if (cond === "A") continue;
    const fp = falsePassBy[cond] ?? [];
    const sp = scenePass[cond] ?? [];
    const mm = mismatchBy[cond] ?? [];
    verdict[cond] = {
      falsePass: fp,
      mismatch: mm,
      scenesMeetingThreshold: sp,
      decision: fp.length
        ? "不採用（誤合格）"
        : sp.length >= rule.minScenes
          ? mm.length
            ? "未判定（正しさの不一致）"
            : "採用候補"
          : "現行維持（基準を満たす場面が2つ未満）",
    };
  }
  verdict.A = { falsePass: falsePassBy.A ?? [], mismatch: mismatchBy.A ?? [] };
  fs.writeFileSync(
    path.join(resultsDir, "verdict.json"),
    JSON.stringify(verdict, null, 1),
  );
  console.log(JSON.stringify(verdict, null, 1));
}

const handlers = { prep, oracle, timing, summary, linkprobe, linkwrap };
if (!handlers[cmd]) {
  console.error("usage: bench.mjs prep|oracle|timing|summary ...");
  process.exit(2);
}
await handlers[cmd]();
