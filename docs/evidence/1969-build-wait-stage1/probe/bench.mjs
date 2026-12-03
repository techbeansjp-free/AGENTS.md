#!/usr/bin/env node
// #1969 段1：モデルを使わないローカルのビルド待ち時間の測定。
// 使い方：
//   node bench.mjs oracle    --plan plan.json --base <dir> --env <mac|linux> [--host-load-file f]
//   node bench.mjs prep      --plan plan.json --base <dir> --env <name>
//   node bench.mjs linkprobe --plan plan.json --base <dir> --env <name>
//   node bench.mjs timing    --plan plan.json --base <dir> --env <name>
//   node bench.mjs summary   --plan plan.json --results <dir（環境ごとのdirectoryを含む）>
// 依存packageなし（Node 18以上）。測定・照合・集計・判定を機械で行い、判定の規則は plan.json に固定する。
import { spawn } from "node:child_process";
import crypto from "node:crypto";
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
  opt("results") ??
  (base && envName ? path.join(base, "results", envName) : undefined);
const measuring = ["prep", "oracle", "timing", "linkprobe"].includes(cmd);
if (measuring) {
  fs.mkdirSync(path.join(resultsDir, "logs"), { recursive: true });
  const f = path.join(resultsDir, "started-at.txt");
  if (!fs.existsSync(f)) fs.writeFileSync(f, String(Date.now()));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

// ---------- 共通 ----------
function budgetLeft() {
  const started = Number(
    fs.readFileSync(path.join(resultsDir, "started-at.txt"), "utf8"),
  );
  return plan.budget.secondsPerEnvironment - (Date.now() - started) / 1000;
}

// 負荷：この環境の1分load average。Linuxの容器では、hostが書くfileのhostの値も読む。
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

// 開始時の負荷が基準以下になるまで待つ。予算が尽きたら gateOk=false（測定不能）。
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
    if (budgetLeft() <= 0)
      return { gateWaitSec: (Date.now() - t0) / 1000, gateOk: false, ...l };
    await sleep(g.pollSec * 1000);
  }
}

const stat = (a) =>
  a.length
    ? { mean: a.reduce((x, y) => x + y, 0) / a.length, max: Math.max(...a) }
    : null;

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
    const out = logFile ? fs.createWriteStream(logFile) : null;
    let text = "";
    const onData = (d) => {
      out?.write(d);
      text += d.toString();
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", (e) => onData(String(e)));
    child.on("close", (code) => {
      clearInterval(timer);
      out?.end();
      resolve({
        code: code ?? -1,
        sec: Number(process.hrtime.bigint() - t0) / 1e9,
        text,
        loadDuring: stat(samples.map((s) => s.own)),
        hostLoadDuring: stat(
          samples.map((s) => s.host).filter((v) => v != null),
        ),
      });
    });
  });
}

// cargo testの出力の正規化：exit codeと「test binary・test名・結果」の集合。
// test binaryは「Running unittests src/lib.rs (target/debug/deps/grep_matcher-<hash>)」「Doc-tests hexyl」等の行で、
// 種類・source・crate名（hashを除く）により区別する。
function outcome(res) {
  const tests = new Set();
  const oracle = {};
  let section = "";
  for (const raw of res.text.split("\n")) {
    const line = raw.trim();
    let m = /^Running (.+?)(?: \((.*)\))?$/.exec(line);
    if (m)
      section = `${m[1]} ${path.basename(m[2] ?? "").replace(/-[0-9a-f]+(\.exe)?$/, "")}`;
    m = /^Doc-tests (.+)$/.exec(line);
    if (m) section = `doc ${m[1]}`;
    m = /^test (.+) \.\.\. (ok|FAILED|ignored)/.exec(line);
    if (m) tests.add(`${section}\t${m[1]}\t${m[2]}`);
    m = /^ORACLE (\w+)=(.*)$/.exec(line);
    if (m) oracle[m[1]] = m[2];
  }
  return { code: res.code, tests: [...tests].sort(), oracle };
}

function compare(got, ref) {
  // 誤合格：参照が失敗する状態で合格、または参照でFAILEDのtestがokになった。
  const key = (t) => t.split("\t").slice(0, 2).join("\t");
  const refFailed = new Set(
    ref.tests.filter((t) => t.endsWith("\tFAILED")).map(key),
  );
  const gotOk = new Set(got.tests.filter((t) => t.endsWith("\tok")).map(key));
  const falsePass =
    (ref.code !== 0 && got.code === 0) ||
    [...refFailed].some((n) => gotOk.has(n));
  const match =
    got.code === ref.code &&
    JSON.stringify(got.tests) === JSON.stringify(ref.tests);
  return { falsePass, match };
}

// 利用者のgit・sccacheの設定を読ませない。PATHは専用のtoolchainだけ。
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
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    SCCACHE_CONF: path.join(base, "no-sccache-config.toml"),
  };
}

function condEnv(condName, rootDir) {
  const c = plan.conditions[condName];
  const env = { ...baseEnv(), ...(c.env ?? {}) };
  if (c.sccache) {
    env.RUSTC_WRAPPER = "sccache";
    env.SCCACHE_DIR = path.join(rootDir, "sccache");
    env.SCCACHE_CACHE_SIZE = plan.sccache.cacheSize;
    env.SCCACHE_SERVER_PORT = String(plan.sccache.port[envName]);
    env.SCCACHE_IDLE_TIMEOUT = "0";
    if (c.basedirs)
      env.SCCACHE_BASEDIRS = Array.from(
        { length: plan.sccache.basedirsWorktrees },
        (_, i) => path.join(rootDir, `w${i + 1}`),
      ).join(":");
  }
  return env;
}

const cargoArgv = (condName, sub) => [
  "cargo",
  ...(plan.conditions[condName]?.cargoArgs ?? []),
  ...sub,
];

async function sh(argv, cwd, env = baseEnv()) {
  const r = await run(argv, { cwd, env });
  if (r.code !== 0)
    throw new Error(
      `${argv.join(" ")} failed in ${cwd}: ${r.text.slice(-2000)}`,
    );
  return r.text;
}

const sha256File = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// 版とchecksumを機械で照合する。一致しなければ止める。
async function verifyToolchain() {
  const t = plan.toolchain[envName];
  const got = {
    rustc: (await sh(["rustc", "-V"], base)).trim(),
    cargo: (await sh(["cargo", "-V"], base)).trim(),
    sccache: (await sh(["sccache", "--version"], base)).trim(),
    sccacheSha256: sha256File(path.join(t.sccacheBinDir, "sccache")),
  };
  // LinuxではDebianのpackageの版も照合する。
  if (t.dpkgPackages)
    got.dpkg = (
      await sh(
        ["dpkg-query", "-W", "-f", "${Package}=${Version} ", ...t.dpkgPackages],
        base,
      )
    ).trim();
  for (const k of Object.keys(got))
    if (got[k] !== t.expect[k])
      throw new Error(`toolchain mismatch ${k}: ${got[k]} != ${t.expect[k]}`);
  appendJsonl("toolchain.jsonl", { env: envName, at: now(), cmd, ...got });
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

// timingのblockの記録には、そのblockの実行ID（blockRun）を付ける。summaryは完了したblockの記録だけを使う
// （中断して再実行したblockの記録が重ならないように）。
let currentBlockRun = null;
function appendJsonl(name, obj) {
  const tag =
    currentBlockRun &&
    ["timing.jsonl", "failure-detection.jsonl", "blocks.jsonl"].includes(name)
      ? { blockRun: currentBlockRun }
      : {};
  fs.appendFileSync(
    path.join(resultsDir, name),
    JSON.stringify({ ...obj, ...tag }) + "\n",
  );
}

async function sccacheCtl(env, op) {
  return (await run(["sccache", op], { cwd: base, env })).text;
}

const hitsOf = (statsText) =>
  Number(/^Cache hits\s+(\d+)/m.exec(statsText)?.[1] ?? NaN);

function freeGB(dir) {
  const s = fs.statfsSync(dir);
  return (s.bavail * s.bsize) / 1024 ** 3;
}

function duKb(dir) {
  return new Promise((resolve) => {
    const c = spawn("du", ["-sk", dir]);
    let t = "";
    c.stdout.on("data", (d) => (t += d));
    c.on("close", () => resolve(Number(t.split(/\s+/)[0]) || null));
  });
}

// ---------- prep：状態ごとの独立した参照（cacheなし、incrementalなし、新しいtarget） ----------
async function prep() {
  await verifyToolchain();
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
      const target = path.join(base, "ref", `${project}-target-${st.name}`);
      const env = {
        ...baseEnv(),
        CARGO_INCREMENTAL: "0",
        CARGO_TARGET_DIR: target,
      };
      const res = await run(["cargo", ...p.verify], {
        cwd: dir,
        env,
        logFile: path.join(resultsDir, "logs", `ref-${project}-${st.name}.log`),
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
      fs.rmSync(target, { recursive: true, force: true });
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.writeFileSync(
    path.join(resultsDir, "refs.json"),
    JSON.stringify(refs, null, 1),
  );
}

// ---------- timing ----------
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
      unmeasurable: "budget-during-load-gate",
      gate: g,
    };
    appendJsonl("timing.jsonl", rec);
    return rec;
  }
  const startedAt = now();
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
    code: r.code,
    ...compare(outcome(r), refs[project][state]),
  }));
  const rec = {
    env: envName,
    project,
    rep,
    cond,
    scene,
    state,
    startedAt,
    sec: Math.max(...per.map((x) => x.sec)),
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

// 故意の失敗の検出：対象のworktreeだけに失敗を入れ、失敗すること（期待した診断があること）、
// もう一方のworktreeは合格のままであることを確かめ、内容を元に戻す。
async function failureChecks({ project, rep, cond, env, blockDir }) {
  const p = plan.projects[project];
  for (const fd of plan.failureDetection) {
    const target = path.join(blockDir, fd.where);
    if (budgetLeft() <= 0 || !fs.existsSync(target)) {
      appendJsonl("failure-detection.jsonl", {
        env: envName,
        project,
        rep,
        cond,
        check: fd.name,
        unmeasurable: budgetLeft() <= 0 ? "budget" : "missing-worktree",
      });
      continue;
    }
    const other = fd.other ? path.join(blockDir, fd.other) : null;
    const f = path.join(target, p.edits[fd.edit].file);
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
    const rec = {
      env: envName,
      project,
      rep,
      cond,
      check: fd.name,
      code: r.code,
      detected: r.code !== 0 && r.text.includes(fd.expectText),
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

async function timingBlock(project, rep, cond, refs) {
  const blockDir = path.join(base, "runs", `${project}-r${rep}-${cond}`);
  currentBlockRun = `${project}-r${rep}-${cond}-${Date.now()}`;
  fs.rmSync(blockDir, { recursive: true, force: true });
  fs.mkdirSync(blockDir, { recursive: true });
  const env = condEnv(cond, blockDir);
  const c = plan.conditions[cond];
  const scenes = c.scenes ?? plan.scenes.map((s) => s.name);
  const w = (i) => path.join(blockDir, `w${i}`);
  const ctx = { project, rep, cond, env, refs };
  let error = null;
  if (c.sccache) {
    await sccacheCtl(env, "--stop-server");
    await sccacheCtl(env, "--start-server");
  }
  try {
    if (freeGB(base) < plan.budget.minFreeGB)
      throw new Error(
        `free disk ${freeGB(base).toFixed(1)}GB < ${plan.budget.minFreeGB}GB`,
      );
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
      await timedRun({
        ...ctx,
        scene: s.name,
        dirs,
        state: s.newWorktrees ? "s0" : state,
      });
    }
    if (plan.failureDetectionReps.includes(rep))
      await failureChecks({ ...ctx, blockDir });
  } catch (e) {
    error = String(e).slice(0, 2000);
  } finally {
    let stats = null;
    if (c.sccache) {
      stats = await sccacheCtl(env, "--show-stats");
      await sccacheCtl(env, "--stop-server");
    }
    appendJsonl("blocks.jsonl", {
      env: envName,
      project,
      rep,
      cond,
      at: now(),
      error,
      diskKb: await duKb(blockDir),
      sccacheKb: c.sccache ? await duKb(path.join(blockDir, "sccache")) : null,
      freeGBAfter: freeGB(base),
      sccacheStats: stats,
    });
    fs.rmSync(blockDir, { recursive: true, force: true });
    currentBlockRun = null;
  }
}

async function timing() {
  await verifyToolchain();
  const refs = JSON.parse(
    fs.readFileSync(path.join(resultsDir, "refs.json"), "utf8"),
  );
  const rejectedFile = path.join(resultsDir, "oracle-rejected.json");
  const rejected = new Set(
    fs.existsSync(rejectedFile)
      ? JSON.parse(fs.readFileSync(rejectedFile, "utf8"))
      : [],
  );
  // 反例でsccacheのhitが0の候補は、正しさの検査がcacheを通っていない（欠落）ので採用できず、timingしない。
  const notExercised = notExercisedConds(
    readJsonl(path.join(resultsDir, "oracle-conditions.jsonl")),
  );
  // Aは比較の基準なので、反例の結果にかかわらず測る。
  const conds = Object.keys(plan.conditions).filter(
    (c) => c === "A" || (!rejected.has(c) && !notExercised.includes(c)),
  );
  const done = new Set(
    readJsonl(path.join(resultsDir, "blocks.jsonl")).map(
      (b) => `${b.project}-r${b.rep}-${b.cond}`,
    ),
  );
  appendJsonl("timing-runs.jsonl", {
    at: now(),
    conds,
    rejected: [...rejected],
    notExercised,
    resumedBlocks: done.size,
  });
  for (const project of Object.keys(plan.projects)) {
    for (let rep = 1; rep <= plan.repetitions; rep++) {
      // 条件の順を反復ごとに回す（rep 1: A,B,C1…、rep 2: B,C1…,A）
      const order = conds.map((_, i) => conds[(i + rep - 1) % conds.length]);
      for (const cond of order) {
        if (done.has(`${project}-r${rep}-${cond}`)) continue;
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

function notExercisedConds(oracleConds) {
  return Object.keys(plan.conditions).filter((c) => {
    if (!plan.conditions[c].sccache) return false;
    const r = oracleConds.filter((x) => x.cond === c).at(-1);
    return !r || !(hitsOf(r.sccacheStats ?? "") > 0);
  });
}

// ---------- oracle：合成fixtureでの正しさの反例 ----------
// 値はすべてappのlib（sccacheがcacheし得るrlib）に埋め込み、統合test（tests/oracle.rs）がそのrlibをlinkして表示する。
// libの単体test（rustc --test。sccacheはcacheしない）でlib.rsをcompileしないよう、[lib] test = false。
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
    '[package]\nname = "core_lib"\nversion = "0.1.0"\nedition = "2021"\n\n[lib]\ntest = false\ndoctest = false\n\n[features]\nalt = []\n',
  );
  w(
    "core_lib/src/lib.rs",
    `pub const VAL: u32 = ${v.val};\n#[cfg(feature = "alt")]\nconst BONUS: u32 = 1000;\n#[cfg(not(feature = "alt"))]\nconst BONUS: u32 = 0;\npub fn value() -> u32 {\n    VAL + BONUS\n}\n`,
  );
  w(
    "oracle_pm/Cargo.toml",
    '[package]\nname = "oracle_pm"\nversion = "0.1.0"\nedition = "2021"\n\n[lib]\nproc-macro = true\ntest = false\ndoctest = false\n',
  );
  w(
    "oracle_pm/src/lib.rs",
    'use proc_macro::TokenStream;\n#[proc_macro]\npub fn pm_env(_: TokenStream) -> TokenStream {\n    let v = std::env::var("ORACLE_PM_ENV").unwrap_or_else(|_| "unset".into());\n    format!("{:?}", v).parse().unwrap()\n}\n#[proc_macro]\npub fn pm_file(_: TokenStream) -> TokenStream {\n    let d = std::env::var("CARGO_MANIFEST_DIR").unwrap();\n    let v = std::fs::read_to_string(format!("{}/pm_input.txt", d)).unwrap_or_else(|_| "missing".into());\n    format!("{:?}", v.trim()).parse().unwrap()\n}\n',
  );
  w(
    "app/Cargo.toml",
    '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\nbuild = "build.rs"\n\n[lib]\ntest = false\ndoctest = false\n\n[dependencies]\ncore_lib = { path = "../core_lib" }\noracle_pm = { path = "../oracle_pm" }\n\n[features]\nalt = ["core_lib/alt"]\n',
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
    `pub mod extra;\npub fn pm_env() -> &'static str {\n    oracle_pm::pm_env!()\n}\npub fn pm_file() -> &'static str {\n    oracle_pm::pm_file!()\n}\npub fn build_env() -> &'static str {\n    env!("ORACLE_BUILD_VALUE")\n}\npub fn build_file() -> &'static str {\n    env!("ORACLE_BUILD_FILE")\n}\npub fn manifest_dir() -> &'static str {\n    env!("CARGO_MANIFEST_DIR")\n}\npub fn val() -> u32 {\n    core_lib::value()\n}\n${v.compileError ? 'pub fn broken() -> u32 { "x" }\n' : ""}`,
  );
  w(
    "app/tests/oracle.rs",
    `#[test]\nfn oracle() {\n    println!("ORACLE val={}", app::val());\n    println!("ORACLE build_env={}", app::build_env());\n    println!("ORACLE build_file={}", app::build_file());\n    println!("ORACLE pm_env={}", app::pm_env());\n    println!("ORACLE pm_file={}", app::pm_file());\n    println!("ORACLE manifest_dir={}", app::manifest_dir());\n    println!("ORACLE extra={}", app::extra::EXTRA);\n    let exp: u32 = include_str!("../expected.txt").trim().parse().unwrap();\n    let exp = if cfg!(feature = "alt") { exp + 1000 } else { exp };\n    assert_eq!(app::val(), exp);\n}\n`,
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
const gitId = ["-c", "user.email=a@example.invalid", "-c", "user.name=asc"];

async function oracle() {
  await verifyToolchain();
  for (const f of ["oracle.jsonl", "oracle-conditions.jsonl"]) {
    const p = path.join(resultsDir, f);
    if (fs.existsSync(p)) fs.renameSync(p, `${p}.prev-${Date.now()}`);
  }
  const conds = Object.keys(plan.conditions);
  const rejected = [];
  // --condsは固定の前の予備実行だけで使う（本番は全条件）。
  const only = opt("conds")?.split(",");
  for (const cond of ["REF", ...conds]) {
    if (only && !only.includes(cond)) continue;
    const root = path.join(base, "oracle", cond);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    const isRef = cond === "REF";
    const env = isRef
      ? { ...baseEnv(), CARGO_INCREMENTAL: "0" }
      : condEnv(cond, root);
    const c = isRef ? {} : plan.conditions[cond];
    if (c.sccache) {
      await sccacheCtl(env, "--stop-server");
      await sccacheCtl(env, "--start-server");
    }
    let n = 0;
    let k = 0;
    let lastHits = 0;
    const wt = (vals) => {
      const d = path.join(root, `w${++n}`);
      writeFixture(d, { ...fixtureDefaults, ...vals });
      return d;
    };
    // 1手順：testを実行し、exit codeとORACLE行を期待と照合する。REFは毎回新しいtargetで独立にbuildする。
    const step = async (caseName, dir, expect, extra = {}) => {
      const id = ++k;
      const e = { ...env, ...(extra.env ?? {}) };
      if (isRef) e.CARGO_TARGET_DIR = path.join(root, `reftarget-${id}`);
      const sub = [
        "test",
        "--offline",
        "-p",
        "app",
        ...(extra.features ?? []),
        "--",
        "--nocapture",
      ];
      const r = await run(isRef ? ["cargo", ...sub] : cargoArgv(cond, sub), {
        cwd: dir,
        env: e,
        logFile: path.join(
          resultsDir,
          "logs",
          `oracle-${cond}-${id}-${caseName}.log`,
        ),
      });
      const o = outcome(r);
      const mism = Object.entries(expect.fields ?? {}).filter(
        ([kk, v]) => o.oracle[kk] !== String(v),
      );
      if (
        expect.manifestDirSelf &&
        o.oracle.manifest_dir !== path.join(dir, "app")
      )
        mism.push(["manifest_dir", o.oracle.manifest_dir]);
      const passed = r.code === 0;
      const hitsTotal = c.sccache
        ? hitsOf(await sccacheCtl(env, "--show-stats"))
        : null;
      const rec = {
        env: envName,
        cond,
        id,
        case: caseName,
        step: extra.label ?? "",
        dir: path.basename(dir),
        limitation: Boolean(expect.limitation),
        code: r.code,
        expectPass: expect.pass,
        mismatches: mism,
        falsePass:
          (expect.pass === false && passed) || (passed && mism.length > 0),
        falseFail: expect.pass === true && !passed,
        sec: r.sec,
        hitsTotal,
        hitsDelta: hitsTotal == null ? null : hitsTotal - lastHits,
      };
      if (hitsTotal != null) lastHits = hitsTotal;
      appendJsonl("oracle.jsonl", rec);
      if (isRef)
        fs.rmSync(e.CARGO_TARGET_DIR, { recursive: true, force: true });
      return rec;
    };
    const recs = [];
    const S = async (...a) => recs.push(await step(...a));
    let error = null;
    try {
      // O1 同名・同versionのcrateが、別のworktreeで別の値を返す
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
      // O2 故意のtest失敗を別のworktreeだけに入れる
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
      // O3 故意のcompile errorを別のworktreeだけに入れる
      {
        const a = wt({ val: 6, expected: 6 });
        const b = wt({ val: 6, expected: 6, compileError: true });
        await S("O3", a, { pass: true });
        await S("O3", b, { pass: false });
      }
      // O4a 別のworktreeが後で同じ内容・別の内容をbuildしても、bは自分の内容で再buildされる
      // （bの変更のmtimeは、bの前のbuildより新しく、aの後のbuildより古い。cacheの鍵が内容によることの確認）
      {
        const a = wt({ val: 7, expected: 7 });
        const b = wt({ val: 7, expected: 7 });
        await S("O4a", b, { pass: true, fields: { val: 7 } });
        await sleep(1500);
        const t1 = new Date();
        await sleep(1500);
        writeFixture(b, { ...fixtureDefaults, val: 8, expected: 8 });
        for (const f of ["core_lib/src/lib.rs", "app/expected.txt"])
          fs.utimesSync(path.join(b, f), t1, t1);
        writeFixture(a, { ...fixtureDefaults, val: 8, expected: 8 });
        await S("O4a", a, { pass: true, fields: { val: 8 } }, { label: "a-8" });
        writeFixture(a, { ...fixtureDefaults, val: 9, expected: 9 });
        await S("O4a", a, { pass: true, fields: { val: 9 } }, { label: "a-9" });
        await S("O4a", b, { pass: true, fields: { val: 8 } }, { label: "b-8" });
      }
      // O4b 変更のmtimeを自分のtargetより古くする（cargo自体の既知の限界。Aでも古い成果が残り得る）。
      // 誤合格に数えるのは、Aが同じ手順で誤らないのに候補が誤った場合だけ（summaryで判定）。
      {
        const b = wt({ val: 11, expected: 11 });
        const old = new Date(Date.now() - 3600 * 1000);
        for (const f of ["core_lib/src/lib.rs", "app/expected.txt"])
          fs.utimesSync(path.join(b, f), old, old);
        await S("O4b", b, { pass: true, fields: { val: 11 } });
        writeFixture(b, { ...fixtureDefaults, val: 12, expected: 12 });
        for (const f of ["core_lib/src/lib.rs", "app/expected.txt"])
          fs.utimesSync(path.join(b, f), old, old);
        await S(
          "O4b",
          b,
          { pass: true, fields: { val: 12 }, limitation: true },
          { label: "older-mtime" },
        );
      }
      // O5 checkoutの順の変更（branchを行き来する）
      {
        const a = wt({ val: 10, expected: 10 });
        await sh(["git", "init", "-q"], a);
        await sh(["git", ...gitId, "add", "-A"], a);
        await sh(["git", ...gitId, "commit", "-q", "-m", "s1"], a);
        const first = (
          await sh(["git", "rev-parse", "--abbrev-ref", "HEAD"], a)
        ).trim();
        await sh(["git", "checkout", "-q", "-b", "second"], a);
        writeFixture(a, { ...fixtureDefaults, val: 20, expected: 20 });
        await sh(["git", ...gitId, "commit", "-qam", "s2"], a);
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
      // O6 build.rsの環境入力（rerun-if-env-changed）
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
      // O7 build.rsのfile入力（rerun-if-changed）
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
      // O8 proc-macroが展開時に読む環境変数（別のworktreeの初回build）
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
      // O9 proc-macroが展開時に読むfile（別のworktreeの初回build）
      {
        const a = wt({ pmFile: "f1" });
        const b = wt({ pmFile: "f2" });
        await S("O9", a, { pass: true, fields: { pm_file: "f1" } });
        await S("O9", b, { pass: true, fields: { pm_file: "f2" } });
      }
      // O10 埋め込まれる絶対path（env!("CARGO_MANIFEST_DIR")が自分のworktreeを指すか）
      {
        const a = wt({});
        const b = wt({});
        await S("O10", a, { pass: true, manifestDirSelf: true });
        await S("O10", b, { pass: true, manifestDirSelf: true });
      }
      // O11 module fileの内容が別（別のworktree）
      {
        const a = wt({ extra: "e1" });
        const b = wt({ extra: "e2" });
        await S("O11", a, { pass: true, fields: { extra: "e1" } });
        await S("O11", b, { pass: true, fields: { extra: "e2" } });
      }
      // O12 別の値の2つのworktreeを同時にbuild
      {
        const a = wt({ val: 31, expected: 31 });
        const b = wt({ val: 32, expected: 32 });
        const rs = await Promise.all([
          step("O12", a, { pass: true, fields: { val: 31 } }),
          step("O12", b, { pass: true, fields: { val: 32 } }),
        ]);
        recs.push(...rs);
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
      // O14 dep-infoに無い新しいfile：extra.rsの横にextra/mod.rsを足し、lib.rsを前にcacheされた内容へ戻す。
      // 独立したbuildはE0761（moduleのfileが2つ）で失敗する。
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
    } catch (e) {
      error = String(e).slice(0, 2000);
    } finally {
      let stats = null;
      if (c.sccache) {
        stats = await sccacheCtl(env, "--show-stats");
        await sccacheCtl(env, "--stop-server");
      }
      appendJsonl("oracle-conditions.jsonl", {
        env: envName,
        cond,
        at: now(),
        error,
        steps: recs.length,
        falsePass: recs.filter((r) => r.falsePass && !r.limitation).length,
        falsePassOnLimitation: recs.filter((r) => r.falsePass && r.limitation)
          .length,
        falseFail: recs.filter((r) => r.falseFail).length,
        sccacheStats: stats,
      });
      fs.rmSync(root, { recursive: true, force: true });
    }
    // timingから外すのは、限界の手順以外の誤合格がある条件だけ（Aは外さない）。
    if (
      !isRef &&
      cond !== "A" &&
      recs.some((r) => r.falsePass && !r.limitation)
    )
      rejected.push(cond);
  }
  fs.writeFileSync(
    path.join(resultsDir, "oracle-rejected.json"),
    JSON.stringify(rejected),
  );
}

// ---------- linkprobe：Aで関数の内部の変更を検証するとき、linkが占める割合（Dの要否） ----------
// linkerを包むwrapperが各linkの開始・終了の時刻をfileへ書く。並行のlinkは区間の和集合で数える。
async function linkwrap() {
  const i = args.indexOf("--");
  const t0 = Date.now();
  const r = await run(
    [process.env.ASC1969_REAL_CC ?? "cc", ...args.slice(i + 1)],
    {
      cwd: process.cwd(),
      env: process.env,
    },
  );
  fs.appendFileSync(process.env.ASC1969_LINK_LOG, `${t0} ${Date.now()}\n`);
  if (r.code !== 0) process.stderr.write(r.text);
  process.exit(r.code);
}

function unionSec(intervals) {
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

async function linkprobe() {
  await verifyToolchain();
  const triple = plan.linkProbe.triple[envName];
  const wrapper = path.join(base, "linkwrap");
  fs.writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.resolve(process.argv[1]))} linkwrap --plan ${JSON.stringify(path.resolve(opt("plan")))} -- "$@"\n`,
    { mode: 0o755 },
  );
  for (const project of Object.keys(plan.projects)) {
    const p = plan.projects[project];
    const dir = path.join(base, "linkprobe", project);
    await checkout(project, dir);
    const logf = path.join(base, "linkprobe", `${project}.links`);
    const env = {
      ...baseEnv(),
      [`CARGO_TARGET_${triple.toUpperCase().replace(/-/g, "_")}_LINKER`]:
        wrapper,
      ASC1969_LINK_LOG: logf,
    };
    await run(["cargo", ...p.verify], {
      cwd: dir,
      env,
      logFile: path.join(resultsDir, "logs", `linkprobe-${project}-warmup.log`),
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
          unmeasurable: "budget-during-load-gate",
        });
        continue;
      }
      const r = await run(["cargo", ...p.verify], {
        cwd: dir,
        env,
        logFile: path.join(resultsDir, "logs", `linkprobe-${project}-${i}.log`),
      });
      const iv = fs
        .readFileSync(logf, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(" ").map(Number));
      const linkSec = unionSec(iv);
      appendJsonl("linkprobe.jsonl", {
        env: envName,
        project,
        i,
        code: r.code,
        wallSec: r.sec,
        links: iv.length,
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
  const envs = fs
    .readdirSync(resultsDir)
    .filter((d) => fs.statSync(path.join(resultsDir, d)).isDirectory());
  const rule = plan.decision;
  const cands = Object.keys(plan.conditions).filter((c) => c !== "A");
  const add = (o, k, v) => (o[k] ??= []).push(v);
  const falsePassBy = {};
  const mismatchBy = {};
  const missingBy = {};
  const scenePass = {};
  const sceneFailMeasured = {};
  const sceneUnmeasurable = {};
  const lines = [];
  const extra = { linkShare: {}, diskRatio: {}, refValid: {} };
  for (const env of envs) {
    const d = path.join(resultsDir, env);
    const blocks = readJsonl(path.join(d, "blocks.jsonl"));
    const completed = new Set(blocks.map((b) => b.blockRun));
    const fromCompleted = (r) =>
      r.blockRun ? completed.has(r.blockRun) : Boolean(r.unmeasurable);
    const timing = readJsonl(path.join(d, "timing.jsonl")).filter(
      fromCompleted,
    );
    const oracleRecs = readJsonl(path.join(d, "oracle.jsonl"));
    const fdRecs = readJsonl(path.join(d, "failure-detection.jsonl")).filter(
      fromCompleted,
    );
    const ranBlock = (project, rep, cond) =>
      blocks.some(
        (b) => b.project === project && b.rep === rep && b.cond === cond,
      );
    // 反例がcacheを通らなかったsccacheの候補は、正しさの検査の欠落とする。
    for (const cond of notExercisedConds(
      readJsonl(path.join(d, "oracle-conditions.jsonl")),
    ))
      add(
        missingBy,
        cond,
        `${env}:oracle:sccacheのhitが0（反例がcacheを通らない）`,
      );
    const links = readJsonl(path.join(d, "linkprobe.jsonl"));
    // 反例：REFが妥当であること、各条件の手順がREFと同じ数そろっていること
    const ref = oracleRecs.filter((r) => r.cond === "REF");
    const refValid =
      ref.length > 0 && ref.every((r) => !r.falsePass && !r.falseFail);
    extra.refValid[env] = { steps: ref.length, valid: refValid };
    const aSteps = new Map(
      oracleRecs
        .filter((r) => r.cond === "A")
        .map((r) => [`${r.case}/${r.step}/${r.id}`, r]),
    );
    for (const cond of cands) {
      const mine = oracleRecs.filter((r) => r.cond === cond);
      if (!refValid || mine.length !== ref.length)
        add(
          missingBy,
          cond,
          `${env}:oracle:${mine.length}/${ref.length}${refValid ? "" : ":REF不成立"}`,
        );
      for (const r of mine) {
        if (
          r.falsePass &&
          (!r.limitation ||
            !aSteps.get(`${r.case}/${r.step}/${r.id}`)?.falsePass)
        )
          add(falsePassBy, cond, `${env}:oracle:${r.case}:${r.step}`);
        // 限界の手順（O4b）は、Aも同じく偽の失敗なら候補の不一致に数えない。
        if (
          r.falseFail &&
          (!r.limitation ||
            !aSteps.get(`${r.case}/${r.step}/${r.id}`)?.falseFail)
        )
          add(mismatchBy, cond, `${env}:oracle:${r.case}:${r.step}`);
      }
    }
    for (const r of oracleRecs.filter((x) => x.cond === "A"))
      if (r.falsePass && !r.limitation)
        add(falsePassBy, "A", `${env}:oracle:${r.case}:${r.step}`);
    if (oracleRecs.filter((x) => x.cond === "A").length !== ref.length)
      add(missingBy, "A", `${env}:oracle`);
    const timedConds = [...new Set(timing.map((r) => r.cond))];
    const projects = Object.keys(plan.projects);
    // 故意の失敗：timingした条件ごとに、対象×反復×検査の全件
    for (const cond of timedConds) {
      for (const project of projects)
        for (const rep of plan.failureDetectionReps)
          for (const fd of plan.failureDetection) {
            const r = fdRecs.find(
              (x) =>
                x.cond === cond &&
                x.project === project &&
                x.rep === rep &&
                x.check === fd.name,
            );
            // 予算切れでblockを実行しなかった・FDまで進めなかった反復は欠落に数えない
            // （その対象の場面は5回そろわず測定不能になる）。それ以外の欠けは欠落。
            if (!r || r.unmeasurable) {
              const budgetSkip =
                !ranBlock(project, rep, cond) || r?.unmeasurable === "budget";
              if (!budgetSkip)
                add(missingBy, cond, `${env}:${project}:${fd.name}:r${rep}`);
            } else {
              if (!r.detected || r.falsePass)
                add(falsePassBy, cond, `${env}:${project}:${fd.name}:r${rep}`);
              if (r.otherPassed === false)
                add(
                  mismatchBy,
                  cond,
                  `${env}:${project}:${fd.name}:other:r${rep}`,
                );
            }
          }
    }
    for (const r of timing) {
      if (r.unmeasurable) continue;
      if (r.falsePass)
        add(falsePassBy, r.cond, `${env}:${r.project}:${r.scene}:r${r.rep}`);
      else if (!r.match)
        add(mismatchBy, r.cond, `${env}:${r.project}:${r.scene}:r${r.rep}`);
    }
    for (const project of projects) {
      const ls = links
        .filter((r) => r.project === project && r.code === 0)
        .map((r) => r.share);
      extra.linkShare[`${env}/${project}`] = ls.length
        ? {
            median: median(ls),
            n: ls.length,
            dTarget: median(ls) >= plan.linkProbe.threshold,
          }
        : null;
      const disk = (cond) =>
        blocks
          .filter((b) => b.project === project && b.cond === cond && b.diskKb)
          .map((b) => b.diskKb);
      for (const cond of timedConds)
        if (cond !== "A" && disk(cond).length && disk("A").length)
          extra.diskRatio[`${env}/${project}/${cond}`] =
            median(disk(cond)) / median(disk("A"));
      for (const s of plan.scenes) {
        const sel = (cond) =>
          timing.filter(
            (r) =>
              r.project === project && r.scene === s.name && r.cond === cond,
          );
        const valid = (cond) =>
          sel(cond).filter(
            (r) =>
              !r.unmeasurable &&
              r.gate?.gateOk &&
              r.match &&
              r.code.every((c) => c === 0),
          );
        const a = valid("A");
        for (const cond of ["A", ...cands]) {
          const all = sel(cond);
          if (
            cond !== "A" &&
            !(
              plan.conditions[cond].scenes ?? plan.scenes.map((x) => x.name)
            ).includes(s.name)
          )
            continue;
          if (cond !== "A" && !timedConds.includes(cond)) continue;
          const x = valid(cond);
          const xs = x.map((r) => r.sec);
          const as = a.map((r) => r.sec);
          const measurable =
            xs.length === plan.repetitions && as.length === plan.repetitions;
          const red =
            measurable && cond !== "A"
              ? (median(as) - median(xs)) / median(as)
              : null;
          const ok =
            measurable &&
            cond !== "A" &&
            red >= rule.minMedianReduction &&
            p90(xs) <= p90(as);
          const key = `${env}/${project}/${s.name}`;
          if (cond !== "A") {
            if (ok) add(scenePass, cond, key);
            else if (measurable) add(sceneFailMeasured, cond, key);
            else add(sceneUnmeasurable, cond, key);
          }
          const startLoad = stat(x.map((r) => r.gate.own));
          const duringLoad = stat(
            x.map((r) => r.loadDuring?.mean).filter((v) => v != null),
          );
          lines.push(
            [
              env,
              project,
              s.name,
              cond,
              `${xs.length}/${all.length}`,
              xs.length ? median(xs).toFixed(1) : "-",
              xs.length ? p90(xs).toFixed(1) : "-",
              cond === "A"
                ? "基準"
                : red == null
                  ? "測定不能"
                  : `${(red * 100).toFixed(1)}%`,
              cond === "A"
                ? "-"
                : ok
                  ? "満たす"
                  : measurable
                    ? "満たさない"
                    : "測定不能",
              startLoad ? startLoad.mean.toFixed(1) : "-",
              duringLoad ? duringLoad.mean.toFixed(1) : "-",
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
    "開始時load（平均）",
    "実行中load（平均）",
  ].join("\t");
  fs.writeFileSync(
    path.join(resultsDir, "summary.tsv"),
    [header, ...lines].join("\n") + "\n",
  );
  const verdict = {
    A: {
      falsePass: falsePassBy.A ?? [],
      correctnessMissing: missingBy.A ?? [],
      mismatch: mismatchBy.A ?? [],
    },
  };
  for (const cond of cands) {
    const fp = falsePassBy[cond] ?? [];
    const miss = missingBy[cond] ?? [];
    const mm = mismatchBy[cond] ?? [];
    const sp = scenePass[cond] ?? [];
    let decision;
    if (fp.length) decision = "不採用（誤合格）";
    else if (miss.length)
      decision = "採用しない（正しさの検査の欠落＝測定不能）";
    else if (sp.length >= rule.minScenes)
      decision = mm.length ? "未判定（正しさの不一致）" : "採用候補";
    else decision = "現行維持（基準を満たす場面が2つ未満）";
    const disk = Object.entries(extra.diskRatio).filter(([k]) =>
      k.endsWith(`/${cond}`),
    );
    const limited =
      decision === "採用候補" &&
      disk.some(([, v]) => v > 1 + rule.diskIncreaseLimit);
    verdict[cond] = {
      decision: limited
        ? "採用候補（限定採用の条件付き：物理ディスク+50%超）"
        : decision,
      falsePass: fp,
      correctnessMissing: miss,
      mismatch: mm,
      scenesMeetingThreshold: sp,
      scenesMeasuredNotMet: sceneFailMeasured[cond] ?? [],
      scenesUnmeasurable: sceneUnmeasurable[cond] ?? [],
    };
  }
  verdict.extra = extra;
  fs.writeFileSync(
    path.join(resultsDir, "verdict.json"),
    JSON.stringify(verdict, null, 1),
  );
  console.log(JSON.stringify(verdict, null, 1));
}

const handlers = { prep, oracle, timing, summary, linkprobe, linkwrap };
if (!handlers[cmd]) {
  console.error("usage: bench.mjs oracle|prep|linkprobe|timing|summary ...");
  process.exit(2);
}
await handlers[cmd]();
