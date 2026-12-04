#!/usr/bin/env node
// #1969 段1b：モデルを使わないローカルのビルド待ち時間の測定（段1の方法の欠陥を直した版）。
// 段1の`../../1969-build-wait-stage1/probe/bench.mjs`は段1の測定の記録として固定したまま残し、
// この版は段1bの計画（plan.json）で動く。段1との違いはREADME.mdの「段1の欠陥と、段1bでの直し方」。
// 使い方：
//   node bench.mjs hitproof --plan plan.json --base <dir> --env <mac|linux> [--host-load-file f]
//   node bench.mjs oracle   --plan plan.json --base <dir> --env <name>
//   node bench.mjs prep     --plan plan.json --base <dir> --env <name>
//   node bench.mjs timing   --plan plan.json --base <dir> --env <name> [--host-load-file f]
//   node bench.mjs summary  --plan plan.json --results <dir（環境ごとのdirectoryを含む）>
//   node bench.mjs dryrun   --plan plan.json --base <dir> --env <name>（timingの流れを1反復だけ、記録を別のdirへ）
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CASES,
  envDefaults,
  expectedFields,
  fixtureDefaults,
  put,
  writeVendor,
  writeWorktree,
} from "./fixture.mjs";
import {
  classifyFailure,
  compareOutcome,
  crateResults,
  decideCandidate,
  externalCores,
  fisherGreater,
  foreignPaths,
  judgeScene,
  median,
  parseCargoTest,
  parseSccacheLog,
  procStatBusy,
  seededPermutation,
} from "./lib.mjs";

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const plan = JSON.parse(fs.readFileSync(opt("plan"), "utf8"));
const base = opt("base");
const envName = opt("env");
const dry = cmd === "dryrun";
const resultsDir =
  opt("results") ??
  (base && envName
    ? path.join(base, dry ? "results-dryrun" : "results", envName)
    : undefined);
const measuring = ["prep", "oracle", "timing", "hitproof", "dryrun"].includes(
  cmd,
);
if (measuring) {
  fs.mkdirSync(path.join(resultsDir, "logs"), { recursive: true });
  const f = path.join(resultsDir, "started-at.txt");
  if (!fs.existsSync(f)) fs.writeFileSync(f, String(Date.now()));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

function budgetLeft() {
  const started = Number(
    fs.readFileSync(path.join(resultsDir, "started-at.txt"), "utf8"),
  );
  return plan.budget.secondsPerEnvironment - (Date.now() - started) / 1000;
}

let currentBlockRun = null;
function appendJsonl(name, obj) {
  const tag =
    currentBlockRun &&
    [
      "timing.jsonl",
      "failure-detection.jsonl",
      "blocks.jsonl",
      "artifacts.jsonl",
    ].includes(name)
      ? { blockRun: currentBlockRun }
      : {};
  fs.appendFileSync(
    path.join(resultsDir, name),
    JSON.stringify({ ...obj, ...tag }) + "\n",
  );
}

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

// ---------- 外部の負荷 ----------
// mac：psの%cpuの和から、自分のprocessの木（このscriptの子孫と、実行fileが$Bの下のprocess）を除く。
// linux（container）：VM全体のbusy（/proc/stat）からcontainerのcgroupの使用を引いた値（VMの外部）と、
// hostが書くfileの値（hostの外部。Docker DesktopのVMのprocessを除く）。
const L = () => plan.load[envName];
function capture(argv) {
  return new Promise((resolve) => {
    const c = spawn(argv[0], argv.slice(1), {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let t = "";
    c.stdout.on("data", (d) => (t += d));
    c.on("error", () => resolve(""));
    c.on("close", () => resolve(t));
  });
}
function readHostExt() {
  const f = opt("host-load-file");
  if (!f) return null;
  try {
    const [t, v] = fs.readFileSync(f, "utf8").trim().split(/\s+/);
    return Date.now() / 1000 - Number(t) < 30 ? Number(v) : null;
  } catch {
    return null;
  }
}
function cgroupUsec() {
  try {
    return Number(
      /usage_usec (\d+)/.exec(
        fs.readFileSync("/sys/fs/cgroup/cpu.stat", "utf8"),
      )[1],
    );
  } catch {
    return null;
  }
}
let prevVm = null;
async function sampleLoad() {
  const s = { at: Date.now(), load1: os.loadavg()[0] };
  if (envName === "mac") {
    const ps = await capture(["ps", "-A", "-o", "pid=,ppid=,%cpu=,comm="]);
    const r = externalCores(ps, {
      roots: [process.pid],
      ownPrefix: base,
      ownComm: ["sccache"],
      excludeComm: L().inducedComm,
    });
    s.ext = r.ext;
    s.own = r.own;
    s.induced = r.induced;
  } else {
    const st = procStatBusy(fs.readFileSync("/proc/stat", "utf8"));
    const cg = cgroupUsec();
    const cur = { t: Date.now(), ...st, cg };
    if (prevVm && cur.total > prevVm.total && cg != null) {
      const cores =
        ((cur.busy - prevVm.busy) / (cur.total - prevVm.total)) *
        os.cpus().length;
      const own = (cg - prevVm.cg) / 1e6 / ((cur.t - prevVm.t) / 1000);
      s.ext = Math.max(0, cores - own);
      s.own = own;
    }
    prevVm = cur;
    s.hostExt = readHostExt();
  }
  return s;
}
const okLoad = (s, lim) =>
  s.ext != null &&
  s.ext <= lim.ext &&
  (lim.hostExt == null || (s.hostExt != null && s.hostExt <= lim.hostExt));

class Sampler {
  constructor() {
    this.samples = [];
    this.timer = setInterval(
      async () => this.samples.push(await sampleLoad()),
      L().sampleSec * 1000,
    );
  }
  // 終わりにも1回測る（短い実行でも実行中の値が1つはある）
  async stop() {
    clearInterval(this.timer);
    this.samples.push(await sampleLoad());
    const st = (k) => {
      const v = this.samples.map((x) => x[k]).filter((x) => x != null);
      return v.length
        ? {
            mean: v.reduce((a, b) => a + b, 0) / v.length,
            max: Math.max(...v),
            n: v.length,
          }
        : null;
    };
    return {
      ext: st("ext"),
      own: st("own"),
      induced: st("induced"),
      hostExt: st("hostExt"),
      load1: st("load1"),
    };
  }
}

// 開始の前：外部の負荷が基準以下になるまで待つ（2回続けて満たす）。予算が尽きたらgateOk=false。
async function gate() {
  const t0 = Date.now();
  let okCount = 0;
  await sampleLoad();
  for (;;) {
    await sleep(L().gateWindowSec * 1000);
    const s = await sampleLoad();
    okCount = okLoad(s, L().gate) ? okCount + 1 : 0;
    if (okCount >= 2)
      return { gateWaitSec: (Date.now() - t0) / 1000, gateOk: true, ...s };
    if (budgetLeft() <= 0)
      return { gateWaitSec: (Date.now() - t0) / 1000, gateOk: false, ...s };
  }
}

// ---------- 実行 ----------
// stdoutとstderrを同じfdへ書かせる（到着順の入替えを起こさない）。出力は終了後にfileから読む。
let tmpLogN = 0;
function runLogged(argv, { cwd, env, logFile }) {
  const lf =
    logFile ??
    path.join(resultsDir, "logs", `tmp-${process.pid}-${++tmpLogN}.log`);
  return new Promise((resolve) => {
    const fd = fs.openSync(lf, "w");
    const t0 = process.hrtime.bigint();
    const child = spawn(argv[0], argv.slice(1), {
      cwd,
      env,
      stdio: ["ignore", fd, fd],
    });
    fs.closeSync(fd);
    let err = "";
    child.on("error", (e) => (err = String(e)));
    child.on("close", (code) => {
      const sec = Number(process.hrtime.bigint() - t0) / 1e9;
      const text = fs.readFileSync(lf, "utf8") + err;
      if (!logFile) fs.rmSync(lf, { force: true });
      resolve({ code: code ?? -1, sec, text });
    });
  });
}

async function sh(argv, cwd, env = baseEnv()) {
  const r = await runLogged(argv, { cwd, env });
  if (r.code !== 0)
    throw new Error(
      `${argv.join(" ")} failed in ${cwd}: ${r.text.slice(-2000)}`,
    );
  return r.text;
}

const sha256File = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// 利用者のgit・sccacheの設定を読ませない。PATHは専用のtoolchainだけ。`CI`等の環境は渡さない（Cargo 1.99以降は
// `CI`があるとincrementalを既定で切る）。
function baseEnv(tmpdir) {
  const t = plan.toolchain[envName];
  const tmp = tmpdir ?? path.join(base, "tmp-default");
  fs.mkdirSync(tmp, { recursive: true });
  return {
    PATH: `${t.rustBin}:${t.sccacheBinDir}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: process.env.HOME ?? "/root",
    CARGO_HOME: path.join(base, "cargo-home"),
    TMPDIR: tmp,
    LANG: "C",
    CARGO_TERM_COLOR: "never",
    RUST_BACKTRACE: "0",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    SCCACHE_CONF: path.join(base, "no-sccache-config.toml"),
  };
}

function condOf(name) {
  return plan.conditions[name];
}

// 条件の環境（cargoとsccacheのclient）。clientにもserverと同じSCCACHE_*を渡す（serverが止まっていても、
// clientが利用者の既定のcache directoryでserverを起こさないように）。
let serverEnvForClient = {};
function condEnv(condName, tmpdir) {
  const c = condOf(condName);
  const env = { ...baseEnv(tmpdir), ...(c.env ?? {}) };
  if (c.sccache) {
    env.RUSTC_WRAPPER = "sccache";
    env.SCCACHE_SERVER_PORT = String(plan.sccache.port[envName]);
    Object.assign(env, serverEnvForClient);
  }
  return env;
}

function cargoArgv(condName, sub) {
  const c = condOf(condName);
  const extra = [...(c.cargoArgs ?? [])];
  if (c.linker) {
    const lk = plan.linkers[c.linker];
    const triple = plan.linkerTriple;
    extra.push(
      "--config",
      `target.${triple}.rustflags=${JSON.stringify(lk.rustflags)}`,
    );
  }
  return ["cargo", ...extra, ...sub];
}

// sccacheのserver（1つのSCCACHE_DIRに1つ）。debugLogを渡すとcrateごとのhit/missをfileへ書く。
async function startServer(condName, { dir, basedirs, debugLog }) {
  const c = condOf(condName);
  const env = {
    ...baseEnv(),
    ...(c.env ?? {}),
    SCCACHE_DIR: dir,
    SCCACHE_CACHE_SIZE: plan.sccache.cacheSize,
    SCCACHE_SERVER_PORT: String(plan.sccache.port[envName]),
    SCCACHE_IDLE_TIMEOUT: "0",
  };
  if (c.basedirs) env.SCCACHE_BASEDIRS = basedirs.join(":");
  if (c.verbatimEnvDeps)
    env.SCCACHE_BASEDIRS_VERBATIM_ENV_DEPS = c.verbatimEnvDeps;
  serverEnvForClient = Object.fromEntries(
    Object.entries(env).filter(
      ([k]) => k.startsWith("SCCACHE_") && k !== "SCCACHE_CONF",
    ),
  );
  if (debugLog) {
    env.SCCACHE_LOG = "debug";
    env.SCCACHE_ERROR_LOG = debugLog;
  }
  await runLogged(["sccache", "--stop-server"], { cwd: base, env });
  const r = await runLogged(["sccache", "--start-server"], { cwd: base, env });
  if (r.code !== 0) throw new Error(`sccache start failed: ${r.text}`);
  return env;
}
async function stopServer() {
  const env = {
    ...baseEnv(),
    SCCACHE_SERVER_PORT: String(plan.sccache.port[envName]),
  };
  const s = await runLogged(["sccache", "--show-stats"], { cwd: base, env });
  await runLogged(["sccache", "--stop-server"], { cwd: base, env });
  return s.text;
}
async function showStats() {
  const env = {
    ...baseEnv(),
    SCCACHE_SERVER_PORT: String(plan.sccache.port[envName]),
  };
  return (await runLogged(["sccache", "--show-stats"], { cwd: base, env }))
    .text;
}
const hitsOf = (t) => Number(/^Cache hits\s+(\d+)/m.exec(t ?? "")?.[1] ?? NaN);

async function verifyToolchain() {
  const t = plan.toolchain[envName];
  const got = {
    rustc: (await sh(["rustc", "-V"], base)).trim(),
    cargo: (await sh(["cargo", "-V"], base)).trim(),
    sccache: (await sh(["sccache", "--version"], base)).trim(),
    sccacheSha256: sha256File(path.join(t.sccacheBinDir, "sccache")),
  };
  if (t.dpkgPackages)
    got.dpkg = (
      await sh(
        ["dpkg-query", "-W", "-f", "${Package}=${Version} ", ...t.dpkgPackages],
        base,
      )
    ).trim();
  if (envName === "linux")
    for (const [name, lk] of Object.entries(plan.linkers))
      got[`linker:${name}`] = sha256File(lk.bin);
  for (const k of Object.keys(got)) {
    const want = k.startsWith("linker:")
      ? plan.linkers[k.slice(7)].binSha256
      : t.expect[k];
    if (got[k] !== want)
      throw new Error(`toolchain mismatch ${k}: ${got[k]} != ${want}`);
  }
  if (process.env.CI != null)
    throw new Error("CI env is set (Cargo would disable incremental)");
  appendJsonl("toolchain.jsonl", { env: envName, at: now(), cmd, ...got });
}

function freeGB(dir) {
  const s = fs.statfsSync(dir);
  return (s.bavail * s.bsize) / 1024 ** 3;
}
function duKb(dir) {
  return new Promise((resolve) => {
    if (!fs.existsSync(dir)) return resolve(null);
    const c = spawn("du", ["-sk", dir]);
    let t = "";
    c.stdout.on("data", (d) => (t += d));
    c.on("close", () => resolve(Number(t.split(/\s+/)[0]) || null));
  });
}

// ---------- 対象のcheckoutと変更 ----------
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
  } else if (e.replace) {
    const n = s.split(e.replace[0]).length - 1;
    if (n !== 1) throw new Error(`replace count ${n} in ${f}`);
    s = s.replace(e.replace[0], e.replace[1]);
  } else if (e.append) s += e.append;
  fs.writeFileSync(f, s);
}

// worktreeごとに違う値（libの定数と、それを照合する統合test）。failなら期待値をずらす（必ず失敗）。
function applyWt(project, dir, id, fail) {
  const w = plan.projects[project].wt;
  fs.appendFileSync(
    path.join(dir, w.libFile),
    `\n/// #1969 段1b：worktreeごとの値。\npub const ASC_1969_WT: u32 = ${id};\n`,
  );
  put(
    dir,
    w.testFile,
    `#[test]\nfn asc_1969_wt() {\n    let exp: u32 = include_str!("asc_1969_wt.txt").trim().parse().unwrap();\n    assert_eq!(${w.crate}::ASC_1969_WT, exp);\n}\n`,
  );
  put(
    dir,
    path.join(path.dirname(w.testFile), "asc_1969_wt.txt"),
    `${fail ? id + 1 : id}\n`,
  );
}

// ---------- prep：状態ごとの独立した参照（cacheなし、incrementalなし、新しいtarget） ----------
// 参照は決定的でなければならない：FAILEDのtestが計画の期待（plan.referenceStates[].expectFailed）と同じに
// なるまで、最大plan.prepAttempts回まで繰り返す（揺れるtestの偶然の失敗を参照にしない）。
async function prep() {
  await verifyToolchain();
  // 再開では参照を作り直さない（測定の途中でrefs.jsonを上書きしない・予算を使わない）
  if (fs.existsSync(path.join(resultsDir, "refs.json"))) {
    appendJsonl("ref.jsonl", {
      env: envName,
      at: now(),
      skipped: "refs.json exists",
    });
    return;
  }
  const refs = {};
  for (const project of Object.keys(plan.projects)) {
    const p = plan.projects[project];
    refs[project] = {};
    for (const st of plan.referenceStates) {
      const dir = path.join(base, "ref", project);
      await checkout(project, dir);
      applyWt(project, dir, 1, st.wtFail);
      for (const e of st.edits) applyEdit(project, dir, e);
      let ok = false;
      for (let attempt = 1; attempt <= plan.prepAttempts && !ok; attempt++) {
        const target = path.join(base, "ref", `${project}-target-${st.name}`);
        const tmp = path.join(base, "ref", `${project}-tmp`);
        fs.mkdirSync(tmp, { recursive: true });
        const env = {
          ...baseEnv(tmp),
          CARGO_INCREMENTAL: "0",
          CARGO_TARGET_DIR: target,
        };
        const res = await runLogged(["cargo", ...p.verify], {
          cwd: dir,
          env,
          logFile: path.join(
            resultsDir,
            "logs",
            `ref-${project}-${st.name}-${attempt}.log`,
          ),
        });
        const o = parseCargoTest(res.text, res.code);
        const failed = o.tests
          .filter((t) => t.endsWith("\tFAILED"))
          .map((t) => t.split("\t")[1])
          .sort();
        // 失敗testの集合に加えて終了codeも照合する（依存の不足などでtest実行前に非0で終わった回を、成功の参照にしない）
        const wantFailed = [...(st.expectFailed ?? [])].sort();
        ok =
          JSON.stringify(failed) === JSON.stringify(wantFailed) &&
          (wantFailed.length === 0 ? res.code === 0 : res.code !== 0);
        appendJsonl("ref.jsonl", {
          env: envName,
          project,
          state: st.name,
          attempt,
          at: now(),
          sec: res.sec,
          code: res.code,
          tests: o.tests.length,
          failed,
          accepted: ok,
        });
        if (ok) refs[project][st.name] = { code: o.code, tests: o.tests };
        fs.rmSync(target, { recursive: true, force: true });
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      fs.rmSync(dir, { recursive: true, force: true });
      if (!ok)
        throw new Error(`reference not deterministic: ${project} ${st.name}`);
    }
  }
  fs.writeFileSync(
    path.join(resultsDir, "refs.json"),
    JSON.stringify(refs, null, 1),
  );
}

// ---------- timing ----------
function wtTmp(blockDir, i) {
  const d = path.join(blockDir, "tmp", `w${i}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// 1つの場面：dirs（[{dir, i, state}]）を同時に検証し、全部の終了までを測る。
async function timedRun(ctx, scene, dirs, extra = {}) {
  const { project, rep, cond, refs, blockDir } = ctx;
  const p = plan.projects[project];
  const g = await gate();
  const recBase = { env: envName, project, rep, cond, scene };
  if (!g.gateOk) {
    const rec = {
      ...recBase,
      unmeasurable: "budget-during-load-gate",
      gate: g,
    };
    appendJsonl("timing.jsonl", rec);
    return rec;
  }
  const startedAt = now();
  const sampler = new Sampler();
  const results = await Promise.all(
    dirs.map((d) =>
      runLogged(cargoArgv(cond, p.verify), {
        cwd: d.dir,
        env: { ...ctx.env(wtTmp(blockDir, d.i)), ...(extra.env ?? {}) },
        logFile: path.join(
          resultsDir,
          "logs",
          `${project}-r${rep}-${cond}-${scene}-w${d.i}.log`,
        ),
      }),
    ),
  );
  const load = await sampler.stop();
  const per = [];
  for (const [k, r] of results.entries()) {
    const d = dirs[k];
    const o = parseCargoTest(r.text, r.code);
    const ref = refs[project][d.state];
    const cmp = compareOutcome(o, ref);
    const x = {
      w: d.i,
      state: d.state,
      sec: r.sec,
      code: r.code,
      match: cmp.match,
      falsePass: cmp.falsePass,
      falsePassTests: cmp.falsePassTests,
      missing: cmp.missing.slice(0, 20),
      extra: cmp.extra.slice(0, 20),
      failures: o.failures.map((f) => ({
        section: f.section,
        test: f.test,
        causes: classifyFailure(f),
      })),
    };
    per.push(x);
  }
  // 不一致・誤合格のworktreeは、その場で単独で再実行して（時間に使わない）、揺れか持続かを分ける。
  for (const x of per) {
    if (x.match) continue;
    const d = dirs.find((y) => y.i === x.w);
    const r = await runLogged(cargoArgv(cond, p.verify), {
      cwd: d.dir,
      env: { ...ctx.env(wtTmp(blockDir, d.i)), ...(extra.env ?? {}) },
      logFile: path.join(
        resultsDir,
        "logs",
        `${project}-r${rep}-${cond}-${scene}-w${d.i}-rerun.log`,
      ),
    });
    const o = parseCargoTest(r.text, r.code);
    const cmp = compareOutcome(o, refs[project][d.state]);
    x.rerun = {
      code: r.code,
      match: cmp.match,
      falsePass: cmp.falsePass,
      failures: o.failures.map((f) => ({
        section: f.section,
        test: f.test,
        causes: classifyFailure(f),
      })),
    };
    x.status = x.falsePass ? "誤合格" : cmp.match ? "揺れ" : "持続";
  }
  for (const x of per) if (x.match) x.status = "一致";
  const extOk =
    load.ext != null &&
    load.ext.mean <= L().run.ext &&
    (L().run.hostExt == null ||
      (load.hostExt != null && load.hostExt.mean <= L().run.hostExt));
  const rec = {
    ...recBase,
    startedAt,
    sec: Math.max(...per.map((x) => x.sec)),
    per,
    gate: g,
    load,
    extOk,
    valid:
      extOk && per.every((x) => x.status === "一致" || x.status === "揺れ"),
  };
  appendJsonl("timing.jsonl", rec);
  return rec;
}

// target/debugの下の実行file（test binary・bin・example）。Cargo 1.100の配置（target/debug/build/<pkg>/<hash>/out/）と
// 従来の配置（target/debug/deps）の両方を見る。build scriptとincrementalの中は除く。
function executablesUnder(dir) {
  const out = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "incremental" && e.name !== ".fingerprint") walk(full);
      } else if (
        e.isFile() &&
        !path.extname(e.name) &&
        !e.name.startsWith("build_script_") &&
        !e.name.startsWith("build-script-")
      ) {
        if (fs.statSync(full).mode & 0o111) out.push(full);
      }
    }
  };
  walk(path.join(dir, "target", "debug"));
  return out;
}

// 成果物（test binaryと実行file）に、別のworktreeの絶対pathが入っていないか。
function scanArtifacts(ctx, scene, wts, allDirs) {
  for (const w of wts) {
    const bins = executablesUnder(w.dir);
    const found = {};
    for (const b of bins) {
      const fp = foreignPaths(fs.readFileSync(b), w.dir, allDirs);
      if (fp.length) found[path.basename(b)] = fp.map((d) => path.basename(d));
    }
    appendJsonl("artifacts.jsonl", {
      env: envName,
      project: ctx.project,
      rep: ctx.rep,
      cond: ctx.cond,
      scene,
      w: w.i,
      binaries: bins.length,
      foreign: found,
    });
  }
}

// Dの条件：使われたlinkerを成果物の.commentの文字列で確かめる（linkerの設定が効いたか）。
function linkerSeen(dir) {
  const marks = Object.fromEntries(
    Object.entries(plan.linkers).map(([k, v]) => [k, v.comment]),
  );
  marks.lld = plan.defaultLinkerComment[envName];
  const seen = new Set();
  for (const full of executablesUnder(dir)) {
    const buf = fs.readFileSync(full);
    for (const [k, m] of Object.entries(marks))
      if (m && buf.includes(Buffer.from(m))) seen.add(k);
  }
  return [...seen].sort();
}

async function failureChecks(ctx, w) {
  const { project, rep, cond, blockDir } = ctx;
  const p = plan.projects[project];
  for (const fd of plan.failureDetection) {
    const target = w(fd.where.slice(1));
    // FDのworktreeが場面で作られていない条件（D等）は、ここで作る（時間に使わない）
    for (const x of [fd.where, fd.other].filter(Boolean)) {
      const dir = w(x.slice(1));
      if (!fs.existsSync(dir) && budgetLeft() > 0) {
        await checkout(project, dir);
        applyWt(project, dir, Number(x.slice(1)), false);
      }
    }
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
    const f = path.join(target, p.edits[fd.edit].file);
    const saved = fs.readFileSync(f, "utf8");
    applyEdit(project, target, fd.edit);
    const r = await runLogged(cargoArgv(cond, p.verify), {
      cwd: target,
      env: ctx.env(wtTmp(blockDir, Number(fd.where.slice(1)))),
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
      inconclusive: r.code !== 0 && !r.text.includes(fd.expectText),
    };
    if (fd.other) {
      const other = w(fd.other.slice(1));
      const runOther = (k) =>
        runLogged(cargoArgv(cond, p.verify), {
          cwd: other,
          env: ctx.env(wtTmp(blockDir, Number(fd.other.slice(1)))),
          logFile: path.join(
            resultsDir,
            "logs",
            `${project}-r${rep}-${cond}-${fd.name}-other${k}.log`,
          ),
        });
      const r2 = await runOther("");
      rec.otherCode = r2.code;
      // 失敗した時は単独でもう1回実行し、揺れ（2回目に成功）と持続（2回とも失敗）を分ける
      if (r2.code !== 0) {
        const r3 = await runOther("-rerun");
        rec.otherRerunCode = r3.code;
        rec.otherFlaky = r3.code === 0;
      }
      rec.otherPassed = r2.code === 0 || rec.otherFlaky === true;
    }
    appendJsonl("failure-detection.jsonl", rec);
    fs.writeFileSync(f, saved);
  }
}

async function timingBlock(project, rep, cond, refs, seeded) {
  const blockDir = path.join(base, "runs", `${project}-r${rep}-${cond}`);
  currentBlockRun = `${project}-r${rep}-${cond}-${Date.now()}`;
  fs.rmSync(blockDir, { recursive: true, force: true });
  fs.mkdirSync(blockDir, { recursive: true });
  const c = condOf(cond);
  const scenes = c.scenes[envName];
  const w = (i) => path.join(blockDir, `w${i}`);
  const allW = Array.from({ length: 9 }, (_, i) => w(i + 1));
  const ctx = {
    project,
    rep,
    cond,
    refs,
    blockDir,
    env: (tmp) => condEnv(cond, tmp),
  };
  let error = null;
  let stats = null;
  let longStats = null;
  const linkers = [];
  try {
    if (freeGB(base) < plan.budget.minFreeGB)
      throw new Error(
        `free disk ${freeGB(base).toFixed(1)}GB < ${plan.budget.minFreeGB}GB`,
      );
    if (c.sccache)
      await startServer(cond, {
        dir: path.join(blockDir, "sccache"),
        basedirs: allW,
      });
    await checkout(project, w(1));
    applyWt(project, w(1), 1, false);
    let state = "s0";
    for (const s of plan.scenes) {
      if (!scenes.includes(s.name) || s.longLived) continue;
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
      let dirs = [{ dir: w(1), i: 1, state }];
      if (s.edit) {
        applyEdit(project, w(1), s.edit);
        state = s.state;
        dirs = [{ dir: w(1), i: 1, state }];
      }
      if (s.newWorktrees) {
        dirs = [];
        for (let k = 0; k < s.newWorktrees; k++) {
          const i = s.firstWorktree + k;
          const fail = s.mustFailLast && k === s.newWorktrees - 1;
          await checkout(project, w(i));
          applyWt(project, w(i), i, fail);
          dirs.push({ dir: w(i), i, state: fail ? "sF" : "s0" });
        }
      }
      await timedRun(ctx, s.name, dirs);
      if (c.linker && s.name === "S1-cold") linkers.push(...linkerSeen(w(1)));
      if (s.newWorktrees) {
        scanArtifacts(ctx, s.name, dirs, allW);
        // VMのdiskが小さいので、FDで使わないworktree（w3以降）は場面の後に消す
        for (const d of dirs)
          if (d.i >= 3) fs.rmSync(d.dir, { recursive: true, force: true });
      }
    }
    if (plan.failureDetectionReps.includes(rep))
      await failureChecks(ctx, (i) => w(Number(i)));
    if (c.sccache) stats = await stopServer();
    // S9：長く使うcache（同じ条件・対象の全反復で共有。最初のblockで別のworktreeから種を入れる）
    const s9 = plan.scenes.find((s) => s.longLived);
    if (s9 && scenes.includes(s9.name) && c.sccache) {
      const ll = path.join(base, longLivedRoot, `${project}-${cond}`);
      const seedDir = path.join(ll, "seed");
      await startServer(cond, {
        dir: path.join(ll, "sccache"),
        basedirs: [seedDir, w(9)],
      });
      if (!seeded.has(`${project}-${cond}`)) {
        await checkout(project, seedDir);
        applyWt(project, seedDir, 900, false);
        const r = await runLogged(
          cargoArgv(cond, plan.projects[project].verify),
          {
            cwd: seedDir,
            env: ctx.env(wtTmp(blockDir, 0)),
            logFile: path.join(
              resultsDir,
              "logs",
              `${project}-${cond}-seed.log`,
            ),
          },
        );
        appendJsonl("seed.jsonl", {
          env: envName,
          project,
          cond,
          rep,
          code: r.code,
          sec: r.sec,
          at: now(),
        });
        fs.rmSync(seedDir, { recursive: true, force: true });
        seeded.add(`${project}-${cond}`);
      }
      if (budgetLeft() > 0) {
        await checkout(project, w(9));
        applyWt(project, w(9), 900 + rep, false);
        const dirs = [{ dir: w(9), i: 9, state: "s0" }];
        await timedRun(ctx, s9.name, dirs);
        scanArtifacts(ctx, s9.name, dirs, [...allW, seedDir]);
      } else
        appendJsonl("timing.jsonl", {
          env: envName,
          project,
          rep,
          cond,
          scene: s9.name,
          unmeasurable: "budget",
        });
      longStats = await stopServer();
    }
  } catch (e) {
    error = String(e?.stack ?? e).slice(0, 2000);
    if (c.sccache) await stopServer().catch(() => null);
  } finally {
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
      longLivedStats: longStats,
      linkerSeen: c.linker ? [...new Set(linkers)] : null,
    });
    fs.rmSync(blockDir, { recursive: true, force: true });
    currentBlockRun = null;
  }
}

// 反例で誤合格が出た候補も時間を測る（判定は不採用のまま。範囲を限った採用をownerが判断する材料にする）。
function timedConds() {
  return Object.keys(plan.conditions).filter((c) => {
    const x = condOf(c);
    if (!x.scenes[envName]?.length) return false;
    if (x.timedIf === "hitproof-differs" && !plan.c4Timed) return false;
    return true;
  });
}

// dry runと本番で長く使うcacheを分ける（dry runの種が本番の反復1を有利にしない）
const longLivedRoot = dry ? "longlived-dryrun" : "longlived";
async function timing() {
  await verifyToolchain();
  const refs = JSON.parse(
    fs.readFileSync(path.join(resultsDir, "refs.json"), "utf8"),
  );
  // --conds・--projectsはdryrunだけで使う（本番は全部）
  const onlyConds = dry ? opt("conds")?.split(",") : null;
  const conds = timedConds().filter((c) => !onlyConds || onlyConds.includes(c));
  const blocks = readJsonl(path.join(resultsDir, "blocks.jsonl"));
  const done = new Set(
    blocks
      .filter((b) => !b.error)
      .map((b) => `${b.project}-r${b.rep}-${b.cond}`),
  );
  const seeded = new Set(
    readJsonl(path.join(resultsDir, "seed.jsonl")).map(
      (s) => `${s.project}-${s.cond}`,
    ),
  );
  // 種の記録が無いのに長く使うcacheが残っていれば止める（前の実行のcacheでS9が有利になる）
  for (const project of Object.keys(plan.projects))
    for (const cond of conds)
      if (
        condOf(cond).sccache &&
        seeded.has(`${project}-${cond}`) !==
          fs.existsSync(path.join(base, longLivedRoot, `${project}-${cond}`))
      )
        throw new Error(
          `種の記録と${longLivedRoot}/${project}-${cond}の有無が合わない。両方を消してから測る`,
        );
  appendJsonl("timing-runs.jsonl", {
    at: now(),
    conds,
    resumedBlocks: done.size,
  });
  const projects = Object.keys(plan.projects);
  const onlyProjects = dry ? opt("projects")?.split(",") : null;
  const reps = dry ? 1 : plan.repetitions;
  for (let rep = 1; rep <= reps; rep++) {
    // 対象を反復ごとに交互に（両方の対象が同じ程度に進む）、条件の順は種から決まる乱順
    const projOrder = rep % 2 ? projects : [...projects].reverse();
    for (const project of projOrder) {
      if (onlyProjects && !onlyProjects.includes(project)) continue;
      const order = seededPermutation(
        conds,
        plan.orderSeed + rep * 101 + projects.indexOf(project),
      );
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
        await timingBlock(project, rep, cond, refs, seeded);
      }
    }
  }
}

// ---------- oracle：合成fixtureでの正しさの反例 ----------
// caseごとに新しいSCCACHE_DIRとserver（debugのlogでcrateごとのhit/missを読む）。REFは手順ごとに新しいtarget。
async function runCases(mode) {
  const out = mode === "hitproof" ? "hitproof.jsonl" : "oracle.jsonl";
  const here = (c) => condOf(c).scenes[envName]?.length > 0;
  const conds =
    mode === "hitproof"
      ? Object.keys(plan.conditions).filter((c) => condOf(c).sccache && here(c))
      : ["REF", ...plan.oracleConds.filter(here)];
  const only = opt("conds")?.split(",");
  for (const cond of conds) {
    if (only && !only.includes(cond)) continue;
    if (mode === "oracle" && oracleDone.has(cond)) continue;
    const isRef = cond === "REF";
    const c = isRef ? {} : condOf(cond);
    // 実行の番号：再開で同じ条件の記録が重なった時に、どの回の記録かを分ける（REFは最後の完了した回だけで判定する）
    const run = `${Date.now()}-${process.pid}`;
    const recs = [];
    let error = null;
    for (const cs of CASES) {
      const caseRoot = path.join(base, mode, cond, cs.id);
      fs.rmSync(caseRoot, { recursive: true, force: true });
      fs.mkdirSync(caseRoot, { recursive: true });
      writeVendor(caseRoot);
      const sharedFile = path.join(caseRoot, "shared", "vpm.txt");
      let shared = "q0";
      put(caseRoot, "shared/vpm.txt", `${shared}\n`);
      const debugLog = path.join(caseRoot, "sccache-debug.log");
      const wts = {};
      const vals = {};
      const orig = {};
      for (const n of ["a", "b", "c"]) wts[n] = path.join(caseRoot, `w${n}`);
      if (c.sccache)
        await startServer(cond, {
          dir: path.join(caseRoot, "sccache"),
          basedirs: Object.values(wts),
          debugLog,
        });
      let k = 0;
      const step = async (s) => {
        // 手順の番号は、hitproofで飛ばす手順にも振る（oracleと同じ番号で前提を照合する）
        const id = ++k;
        if (mode === "hitproof" && s.role === "variant") return null;
        if (s.vals) vals[s.dir] = { ...fixtureDefaults, ...s.vals };
        const v = vals[s.dir];
        const env = {
          ...(isRef
            ? { ...baseEnv(path.join(caseRoot, "tmp")), CARGO_INCREMENTAL: "0" }
            : condEnv(cond, path.join(caseRoot, "tmp"))),
          ...envDefaults,
          ORACLE_VPM_FILE: sharedFile,
          ...(s.env ?? {}),
        };
        fs.mkdirSync(env.TMPDIR, { recursive: true });
        if (isRef)
          env.CARGO_TARGET_DIR = path.join(caseRoot, `reftarget-${id}`);
        const sub = [
          "test",
          "--offline",
          "-p",
          "app",
          ...(s.features?.length ? ["--features", s.features.join(",")] : []),
          "--",
          "--nocapture",
        ];
        const logOffset =
          c.sccache && fs.existsSync(debugLog) ? fs.statSync(debugLog).size : 0;
        const r = await runLogged(
          isRef ? ["cargo", ...sub] : cargoArgv(cond, sub),
          {
            cwd: s.dir,
            env,
            logFile: path.join(
              resultsDir,
              "logs",
              `${mode}-${cond}-${cs.id}-${id}.log`,
            ),
          },
        );
        let crates = null;
        if (c.sccache) {
          await sleep(300);
          const buf = fs.existsSync(debugLog)
            ? fs.readFileSync(debugLog)
            : Buffer.alloc(0);
          crates = crateResults(
            parseSccacheLog(buf.subarray(logOffset).toString("utf8")),
          );
        }
        const rec = {
          env: envName,
          cond,
          run,
          case: cs.id,
          id,
          step: s.label ?? "",
          role: s.role,
          dir: path.basename(s.dir),
          limitation: Boolean(cs.limitation),
          documented: cs.documented ?? null,
          critical: s.critical ?? null,
          criticalResult:
            s.critical && crates ? (crates[s.critical] ?? "absent") : null,
          crates,
          code: r.code,
          sec: r.sec,
        };
        if (mode !== "hitproof") {
          const o = parseCargoTest(r.text, r.code);
          const want = expectedFields(s.dir, v, env, shared, s.features ?? []);
          const mism = Object.entries(want).filter(
            ([kk, vv]) => o.oracle[kk] !== String(vv),
          );
          const expectPass = s.expectPass ?? true;
          const passed = r.code === 0;
          rec.expectPass = expectPass;
          rec.mismatches = passed ? mism : [];
          rec.expectTextFound = s.expectText
            ? r.text.includes(s.expectText)
            : null;
          rec.falsePass =
            (!expectPass && passed) || (passed && mism.length > 0);
          rec.falseFail = expectPass && !passed;
          rec.inconclusive =
            !expectPass &&
            !passed &&
            s.expectText != null &&
            !rec.expectTextFound;
        }
        appendJsonl(out, rec);
        recs.push(rec);
        if (isRef)
          fs.rmSync(env.CARGO_TARGET_DIR, { recursive: true, force: true });
        return rec;
      };
      const t = {
        wt: (n, v = {}) => {
          const d = wts[n];
          vals[d] = writeWorktree(d, v, caseRoot);
          orig[d] = {};
          return d;
        },
        write: (d, v) => (vals[d] = writeWorktree(d, v, caseRoot)),
        touch: (d, rels, when) =>
          rels.forEach((r) => fs.utimesSync(path.join(d, r), when, when)),
        sleep,
        step,
        parallel: (ss) => Promise.all(ss.map(step)),
        git: (d, a) =>
          sh(
            [
              "git",
              "-c",
              "user.email=a@example.invalid",
              "-c",
              "user.name=asc",
              ...a,
            ],
            d,
          ),
        setShared: (s) => {
          shared = s;
          put(caseRoot, "shared/vpm.txt", `${s}\n`);
        },
        append: (d, rel, s) => {
          const f = path.join(d, rel);
          orig[d][rel] ??= fs.readFileSync(f, "utf8");
          fs.appendFileSync(f, s);
        },
        restore: (d, rel) => fs.writeFileSync(path.join(d, rel), orig[d][rel]),
        put: (d, rel, s) => put(d, rel, s),
      };
      try {
        await cs.run(t);
      } catch (e) {
        error = `${cs.id}: ${String(e?.stack ?? e).slice(0, 1500)}`;
      }
      if (c.sccache) await stopServer();
      if (!opt("keep")) fs.rmSync(caseRoot, { recursive: true, force: true });
      if (error) break;
    }
    const strict = recs.filter((r) => r.falsePass && !r.limitation);
    appendJsonl(
      mode === "hitproof"
        ? "hitproof-conditions.jsonl"
        : "oracle-conditions.jsonl",
      {
        env: envName,
        cond,
        run,
        at: now(),
        error,
        steps: recs.length,
        falsePass: mode === "hitproof" ? null : strict.length,
        rejected:
          mode !== "hitproof" && !isRef && cond !== "A" && strict.length > 0,
      },
    );
  }
}

// 反例は条件ごとに1回だけ。記録を退けて・消してやり直す経路を作らない（誤合格を記録から消さない）。
// 例外で止まった後の再開では、まだ記録の無い条件だけを実行する。
async function oracle() {
  await verifyToolchain();
  // REFは判定の対象でなく誤合格を隠す危険も無いので、例外で終わった時に限ってやり直す
  const doneRecs = readJsonl(path.join(resultsDir, "oracle-conditions.jsonl"));
  oracleDone = new Set(
    doneRecs
      .filter(
        (r) =>
          r.cond !== "REF" ||
          !r.error ||
          doneRecs.some((x) => x.cond === "REF" && !x.error),
      )
      .map((r) => r.cond),
  );
  await runCases("oracle");
}
let oracleDone = new Set();
async function hitproof() {
  await verifyToolchain();
  await runCases("hitproof");
}

// dryrun：timingの流れ（反例の確認、gate、全場面、FD、S9、走査）を1反復だけ、別の記録のdirで動かす。
async function dryrun() {
  await timing();
}

// ---------- summary ----------
function summary() {
  const envs = fs
    .readdirSync(resultsDir)
    .filter((d) => fs.statSync(path.join(resultsDir, d)).isDirectory());
  const rule = plan.decision;
  const cands = Object.keys(plan.conditions).filter((c) => c !== "A");
  const add = (o, k, v) => (o[k] ??= []).push(v);
  const falsePassBy = {};
  const missingBy = {};
  const persistentBy = {};
  const flakeBy = {};
  const leakBy = {};
  const scenesBy = {};
  const lines = [];
  const causeLines = [];
  const caseLines = [];
  const extra = {
    diskRatio: {},
    refValid: {},
    linkerCheck: {},
    flakeRates: {},
    sccacheHits: {},
    fdOtherFlaky: {},
  };
  for (const env of envs) {
    const d = path.join(resultsDir, env);
    const blocks = readJsonl(path.join(d, "blocks.jsonl"));
    const completed = new Set(
      blocks.filter((b) => !b.error).map((b) => b.blockRun),
    );
    // 例外で終わったblockは、再実行で同じblockが例外なしで終わっていなければ欠落
    const okBlock = new Set(
      blocks
        .filter((b) => !b.error)
        .map((b) => `${b.project}-r${b.rep}-${b.cond}`),
    );
    for (const b of blocks.filter(
      (x) => x.error && !okBlock.has(`${x.project}-r${x.rep}-${x.cond}`),
    ))
      add(missingBy, b.cond, `${env}:${b.project}:r${b.rep}:blockのerror`);
    const fromCompleted = (r) =>
      r.blockRun ? completed.has(r.blockRun) : Boolean(r.unmeasurable);
    const timing = readJsonl(path.join(d, "timing.jsonl")).filter(
      fromCompleted,
    );
    const fdRecs = readJsonl(path.join(d, "failure-detection.jsonl")).filter(
      fromCompleted,
    );
    const art = readJsonl(path.join(d, "artifacts.jsonl")).filter(
      fromCompleted,
    );
    // 例外で終わったblockの誤合格・期待した診断の無い記録も数える（blockの再実行で消さない）
    for (const r of readJsonl(path.join(d, "timing.jsonl")))
      if (r.per && !fromCompleted(r))
        for (const x of r.per)
          if (x.status === "誤合格")
            add(
              falsePassBy,
              r.cond,
              `${env}:${r.project}:${r.scene}:r${r.rep}:w${x.w}:例外のblock`,
            );
    for (const r of readJsonl(path.join(d, "failure-detection.jsonl")))
      if (!fromCompleted(r)) {
        if (r.falsePass)
          add(
            falsePassBy,
            r.cond,
            `${env}:${r.project}:${r.check}:r${r.rep}:例外のblock`,
          );
        else if (r.inconclusive)
          add(
            missingBy,
            r.cond,
            `${env}:${r.project}:${r.check}:r${r.rep}:期待した診断なし:例外のblock`,
          );
      }
    const oracleRecs = readJsonl(path.join(d, "oracle.jsonl"));
    const oracleConds = readJsonl(path.join(d, "oracle-conditions.jsonl"));
    // --- 反例 ---
    // REFは例外で終わった時だけやり直すので、例外の無い最後の回の記録だけで判定する（前の回の失敗を残さない）
    const refRun = oracleConds
      .filter((x) => x.cond === "REF" && !x.error)
      .at(-1)?.run;
    const ref = oracleRecs.filter(
      (r) => r.cond === "REF" && refRun != null && r.run === refRun,
    );
    const refValid =
      ref.length > 0 &&
      ref.every((r) => !r.falsePass && !r.falseFail && !r.inconclusive);
    const stepKey = (r) => `${r.case}/${r.id}`;
    // 再開で同じ手順の記録が重なり得るので、手順の数は（case・id）の重複を除いて数える。誤合格は全部の記録から数える。
    const nSteps = (rs) => new Set(rs.map(stepKey)).size;
    extra.refValid[env] = { steps: nSteps(ref), valid: refValid };
    const aSteps = new Map(
      oracleRecs.filter((r) => r.cond === "A").map((r) => [stepKey(r), r]),
    );
    const expectHit = plan.oracleExpectHit[env] ?? {};
    for (const cond of plan.oracleConds.filter(
      (c) => condOf(c).scenes[env]?.length,
    )) {
      const mine = oracleRecs.filter((r) => r.cond === cond);
      const oc = oracleConds.filter((x) => x.cond === cond).at(-1);
      if (!refValid || nSteps(mine) !== nSteps(ref) || oc?.error)
        add(
          missingBy,
          cond,
          `${env}:oracle:${nSteps(mine)}/${nSteps(ref)}${refValid ? "" : ":REF不成立"}${oc?.error ? ":error" : ""}`,
        );
      for (const r of mine) {
        const a = aSteps.get(stepKey(r));
        if (r.falsePass && (!r.limitation || !a?.falsePass))
          add(
            falsePassBy,
            cond,
            `${env}:oracle:${r.case}#${r.id}${r.step ? `:${r.step}` : ""}${r.documented ? `（文書化された制約：${r.documented}）` : ""}`,
          );
        if (r.inconclusive)
          add(
            missingBy,
            cond,
            `${env}:oracle:${r.case}#${r.id}:期待した診断なし`,
          );
        if (r.falseFail && (!r.limitation || !a?.falseFail))
          add(persistentBy, cond, `${env}:oracle:${r.case}#${r.id}`);
        // 前提：計画が「hitする」とした手順で、対象のcrateがhitしなかった＝検査の欠落
        const want = expectHit[cond]?.[`${r.case}#${r.id}`];
        if (want === true && r.criticalResult !== "cache hit")
          add(
            missingBy,
            cond,
            `${env}:oracle:${r.case}#${r.id}:前提のhitなし(${r.criticalResult})`,
          );
        if (r.critical)
          caseLines.push(
            [
              env,
              cond,
              r.case,
              r.id,
              r.role,
              r.step,
              r.critical,
              r.criticalResult ?? "-",
              want == null ? "-" : want ? "hit" : "miss",
              r.falsePass ? "誤合格" : r.falseFail ? "偽の失敗" : "正しい",
            ].join("\t"),
          );
      }
    }
    // --- 故意の失敗 ---
    const ranBlock = (project, rep, cond) =>
      blocks.some(
        (b) => b.project === project && b.rep === rep && b.cond === cond,
      );
    const tconds = [...new Set(timing.map((r) => r.cond))];
    const projects = Object.keys(plan.projects);
    for (const cond of tconds)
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
            if (r?.otherFlaky) {
              const k = `${env}/${project}/${cond}`;
              extra.fdOtherFlaky[k] = (extra.fdOtherFlaky[k] ?? 0) + 1;
            }
            if (!r || r.unmeasurable) {
              const budgetSkip =
                !ranBlock(project, rep, cond) || r?.unmeasurable === "budget";
              if (!budgetSkip)
                add(missingBy, cond, `${env}:${project}:${fd.name}:r${rep}`);
            } else if (r.falsePass)
              add(falsePassBy, cond, `${env}:${project}:${fd.name}:r${rep}`);
            else if (r.inconclusive)
              add(
                missingBy,
                cond,
                `${env}:${project}:${fd.name}:r${rep}:期待した診断なし`,
              );
            else if (r.otherPassed === false)
              add(
                persistentBy,
                cond,
                `${env}:${project}:${fd.name}:other:r${rep}`,
              );
          }
    // --- 成果物の別worktreeのpath ---
    for (const a of art)
      if (Object.keys(a.foreign).length)
        add(leakBy, a.cond, `${env}:${a.project}:${a.scene}:r${a.rep}:w${a.w}`);
    // --- Dのlinkerの確認 ---
    // S1が予算・gateで測られなかったblockは、linkerを見る機会が無いので確認の対象から外す
    const s1Measured = (b) =>
      timing.some(
        (r) =>
          r.blockRun === b.blockRun &&
          r.scene === "S1-cold" &&
          !r.unmeasurable &&
          r.per,
      );
    for (const b of blocks.filter(
      (x) => condOf(x.cond)?.linker && !x.error && s1Measured(x),
    )) {
      const want = condOf(b.cond).linker;
      const ok = b.linkerSeen?.includes(want) && !b.linkerSeen.includes("lld");
      extra.linkerCheck[`${env}/${b.project}/${b.cond}/r${b.rep}`] =
        b.linkerSeen;
      if (!ok)
        add(
          missingBy,
          b.cond,
          `${env}:${b.project}:r${b.rep}:linkerの確認(${(b.linkerSeen ?? []).join(",")})`,
        );
    }
    for (const b of blocks.filter((x) => condOf(x.cond)?.sccache))
      (extra.sccacheHits[`${env}/${b.project}/${b.cond}`] ??= []).push(
        hitsOf(b.sccacheStats),
      );
    // --- 照合（誤合格・持続の不一致・揺れ） ---
    const persistentKeys = (cond, project, scene) =>
      new Set(
        timing
          .filter(
            (r) =>
              r.cond === cond &&
              r.project === project &&
              r.scene === scene &&
              r.per,
          )
          .flatMap((r) =>
            r.per
              .filter((x) => x.status === "持続")
              .flatMap((x) =>
                (x.rerun?.failures ?? []).map((f) => `${f.section}\t${f.test}`),
              ),
          ),
      );
    const persistentCount = (cond, project, scene) => {
      const per = timing
        .filter(
          (r) =>
            r.cond === cond &&
            r.project === project &&
            r.scene === scene &&
            r.per,
        )
        .flatMap((r) => r.per);
      return {
        k: per.filter((x) => x.status === "持続").length,
        n: per.length,
      };
    };
    for (const r of timing) {
      if (r.unmeasurable || !r.per) continue;
      for (const x of r.per) {
        if (x.status === "誤合格")
          add(
            falsePassBy,
            r.cond,
            `${env}:${r.project}:${r.scene}:r${r.rep}:w${x.w}`,
          );
        if (x.status === "持続" && r.cond === "A")
          add(
            persistentBy,
            "A",
            `${env}:${r.project}:${r.scene}:r${r.rep}:w${x.w}`,
          );
        if (x.status === "持続" && r.cond !== "A") {
          // 持続の不一致：Aでも同じ場面で同じtestが持続して失敗し、かつ持続の率がAより有意に高くない時だけ候補のせいにしない
          const aSc =
            plan.scenes.find((x) => x.name === r.scene)?.baselineScene ??
            r.scene;
          const aKeys = persistentKeys("A", r.project, aSc);
          const mine = (x.rerun?.failures ?? []).map(
            (f) => `${f.section}\t${f.test}`,
          );
          const pc = persistentCount(r.cond, r.project, r.scene);
          const pa = persistentCount("A", r.project, aSc);
          const higher =
            fisherGreater(pc.k, pc.n, pa.k, pa.n) < plan.decision.flakeAlpha;
          if (!mine.length || mine.some((k) => !aKeys.has(k)) || higher)
            add(
              persistentBy,
              r.cond,
              `${env}:${r.project}:${r.scene}:r${r.rep}:w${x.w}`,
            );
        }
        for (const f of x.failures)
          causeLines.push(
            [
              env,
              r.project,
              r.scene,
              r.cond,
              r.rep,
              x.w,
              x.status,
              f.section,
              f.test,
              f.causes.join(","),
            ].join("\t"),
          );
      }
    }
    // 揺れの率：（環境・対象・場面の群）ごとに、揺れのあった回の数を候補とAで比べる
    for (const project of projects)
      for (const [g, ss] of Object.entries(plan.sceneGroups)) {
        const runs = (cond) =>
          timing.filter(
            (r) =>
              r.cond === cond &&
              r.project === project &&
              ss.includes(r.scene) &&
              r.per,
          );
        const flaky = (rs) =>
          rs.filter((r) => r.per.some((x) => x.status === "揺れ")).length;
        const a = runs("A");
        for (const cond of tconds.filter((x) => x !== "A")) {
          const cr = runs(cond);
          if (!cr.length || !a.length) continue;
          const p = fisherGreater(flaky(cr), cr.length, flaky(a), a.length);
          extra.flakeRates[`${env}/${project}/${g}/${cond}`] = {
            cand: [flaky(cr), cr.length],
            A: [flaky(a), a.length],
            p,
          };
          if (
            flaky(cr) - flaky(a) >= rule.flakeMinExcess &&
            p < rule.flakeAlpha
          )
            add(flakeBy, cond, `${env}:${project}:${g}`);
        }
      }
    // --- 時間 ---
    for (const project of projects) {
      // blockのdirectoryのdu（sccacheのcacheを含む）
      const disk = (cond) =>
        blocks
          .filter((b) => b.project === project && b.cond === cond && b.diskKb)
          .map((b) => b.diskKb);
      for (const cond of tconds)
        if (cond !== "A" && disk(cond).length && disk("A").length)
          extra.diskRatio[`${env}/${project}/${cond}`] =
            median(disk(cond)) / median(disk("A"));
      for (const s of plan.scenes) {
        const sel = (cond, scene) =>
          timing.filter(
            (r) =>
              r.project === project && r.scene === scene && r.cond === cond,
          );
        // 種のbuildが0以外で終わった（対象・条件）の長く使うcacheの場面は、時間に使わない
        const seedBad = (cond, scene) =>
          plan.scenes.find((x) => x.name === scene)?.longLived &&
          readJsonl(path.join(d, "seed.jsonl")).some(
            (x) => x.project === project && x.cond === cond && x.code !== 0,
          );
        const valid = (cond, scene) =>
          seedBad(cond, scene)
            ? []
            : sel(cond, scene).filter(
                (r) => !r.unmeasurable && r.gate?.gateOk && r.valid,
              );
        const aScene = s.baselineScene ?? s.name;
        const a = valid("A", aScene).map((r) => r.sec);
        for (const cond of ["A", ...cands]) {
          const cs = condOf(cond).scenes[env] ?? [];
          if (!cs.includes(s.name) || !tconds.includes(cond)) continue;
          const all = sel(cond, s.name);
          const xs = valid(cond, s.name).map((r) => r.sec);
          const excludedLoad = all.filter((r) => r.per && !r.extOk).length;
          let j = null;
          if (cond !== "A") {
            j = judgeScene(a, xs, rule, plan.bootstrap);
            // 外部の負荷で除いた回の率が、Aと候補で大きく違えば（自分の負荷の一部を外部と数える偏りの疑い）判定しない
            const exclRate = (cn, sn) => {
              const rs = sel(cn, sn).filter((r) => r.per);
              return rs.length
                ? rs.filter((r) => !r.extOk).length / rs.length
                : 0;
            };
            const exclN = (cn, sn) => {
              const rs = sel(cn, sn).filter((r) => r.per);
              return { k: rs.filter((r) => !r.extOk).length, n: rs.length };
            };
            const ec = exclN(cond, s.name);
            const ea = exclN("A", aScene);
            const exclDiff = Math.abs(
              exclRate(cond, s.name) - exclRate("A", aScene),
            );
            // 両側：どちら向きの偏りも見る。差が閾値を超え、かつFisherの検定で有意な時だけ。悪化は上書きしない。
            const exclP =
              2 *
              Math.min(
                fisherGreater(ec.k, ec.n, ea.k, ea.n),
                fisherGreater(ea.k, ea.n, ec.k, ec.n),
              );
            j.exclusionDiff = exclDiff;
            j.exclusionP = Math.min(1, exclP);
            if (
              exclDiff > rule.maxExclusionDiff &&
              exclP < rule.flakeAlpha &&
              j.status !== "悪化"
            ) {
              j.status = "測定不能";
              j.reason = "外部の負荷による除外の率がAと違う";
            }
            if (seedBad(cond, s.name) && j.status === "測定不能")
              j.reason = "長く使うcacheの種のbuildが0以外で終わった";
            j.aSec = a;
            j.cSec = xs;
            add(scenesBy, cond, { env, project, scene: s.name, ...j });
          }
          lines.push(
            [
              env,
              project,
              s.name,
              cond,
              `${xs.length}/${all.length}`,
              excludedLoad,
              xs.length ? median(xs).toFixed(2) : "-",
              cond === "A"
                ? "基準"
                : j.ratio != null
                  ? j.ratio.toFixed(3)
                  : "-",
              cond === "A" || j.lo == null
                ? "-"
                : `[${j.lo.toFixed(3)}, ${j.hi.toFixed(3)}]`,
              cond === "A" || j.p90c == null
                ? "-"
                : `${j.p90c.toFixed(2)} / ${j.p90a.toFixed(2)}`,
              cond === "A" ? "-" : j.status,
              cond === "A" ? "-" : aScene,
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
    "外部負荷で除外",
    "中央値（秒）",
    "中央値の比（候補/A）",
    "95%信頼区間",
    "p90 候補/A",
    "場面の判定",
    "Aの場面",
  ].join("\t");
  fs.writeFileSync(
    path.join(resultsDir, "summary.tsv"),
    [header, ...lines].join("\n") + "\n",
  );
  fs.writeFileSync(
    path.join(resultsDir, "failure-causes.tsv"),
    [
      [
        "環境",
        "対象",
        "場面",
        "条件",
        "反復",
        "worktree",
        "分類",
        "test binary",
        "test",
        "原因（当たる全部）",
      ].join("\t"),
      ...causeLines,
    ].join("\n") + "\n",
  );
  fs.writeFileSync(
    path.join(resultsDir, "oracle-cases.tsv"),
    [
      [
        "環境",
        "条件",
        "case",
        "手順",
        "役割",
        "label",
        "対象のcrate",
        "結果",
        "計画の前提",
        "照合",
      ].join("\t"),
      ...caseLines,
    ].join("\n") + "\n",
  );
  const verdict = {
    A: {
      falsePass: falsePassBy.A ?? [],
      correctnessMissing: missingBy.A ?? [],
      persistentMismatch: persistentBy.A ?? [],
    },
  };
  for (const cond of cands) {
    const scenes = scenesBy[cond] ?? [];
    const d = decideCandidate({
      falsePass: falsePassBy[cond] ?? [],
      missing: missingBy[cond] ?? [],
      persistentMismatch: persistentBy[cond] ?? [],
      flakeIncrease: flakeBy[cond] ?? [],
      scenes,
      weights: plan.sessionWeights,
      groups: plan.sceneGroups,
      rule,
      boot: plan.bootstrap,
    });
    const notTimed = !scenes.length;
    const limits = [];
    if (
      Object.entries(extra.diskRatio).some(
        ([k, v]) => k.endsWith(`/${cond}`) && v > 1 + rule.diskIncreaseLimit,
      )
    )
      limits.push("物理ディスク+50%超");
    if ((leakBy[cond] ?? []).length) limits.push("成果物に別のworktreeのpath");
    verdict[cond] = {
      decision:
        notTimed && !(falsePassBy[cond] ?? []).length
          ? "timingなし（計画の条件）"
          : d.decision,
      limits: d.decision === "採用候補" ? limits : [],
      falsePass: falsePassBy[cond] ?? [],
      correctnessMissing: missingBy[cond] ?? [],
      persistentMismatch: persistentBy[cond] ?? [],
      flakeIncrease: flakeBy[cond] ?? [],
      pathLeaks: leakBy[cond] ?? [],
      meetingUnits: d.meetingUnits,
      frequentRegressed: d.frequentRegressed.map(
        (x) => `${x.env}/${x.project}/${x.scene}`,
      ),
      weighted: d.weighted,
      scenes: scenes.map((x) => ({
        key: `${x.env}/${x.project}/${x.scene}`,
        status: x.status,
        ratio: x.ratio,
        ci: x.lo == null ? null : [x.lo, x.hi],
        reason: x.reason ?? null,
        exclusionDiff: x.exclusionDiff,
      })),
    };
  }
  verdict.extra = extra;
  fs.writeFileSync(
    path.join(resultsDir, "verdict.json"),
    JSON.stringify(verdict, null, 1),
  );
  console.log(
    JSON.stringify(
      Object.fromEntries(
        Object.entries(verdict)
          .filter(([k]) => k !== "extra")
          .map(([k, v]) => [k, v.decision ?? v]),
      ),
      null,
      1,
    ),
  );
}

// hitproofの結果から、計画のoracleExpectHit（手順ごとに対象のcrateがhitするか）を出す。計画の固定の前に1回使う。
function expecthit() {
  const out = {};
  const invalid = [];
  for (const env of fs.readdirSync(resultsDir)) {
    const f = path.join(resultsDir, env, "hitproof.jsonl");
    if (!fs.existsSync(f)) continue;
    // 例外で終わった条件の記録は、計画値にしない
    const bad = new Set(
      readJsonl(path.join(resultsDir, env, "hitproof-conditions.jsonl"))
        .filter((c) => c.error)
        .map((c) => c.cond),
    );
    for (const r of readJsonl(f))
      if (r.critical && (r.role === "control" || r.role === "both")) {
        const key = `${r.case}#${r.id}`;
        // 予備のbuildが失敗（終了code非0）・条件が例外で終了したら、「hitしない」へ変換せず除く。
        // 正常終了で対象のcrateが再compileされない（absent、P13）は、hitしないとして残す
        if (r.code !== 0 || bad.has(r.cond)) {
          invalid.push(`${env}/${r.cond}/${key}`);
          continue;
        }
        ((out[env] ??= {})[r.cond] ??= {})[key] =
          r.criticalResult === "cache hit";
      }
  }
  if (invalid.length > 0) {
    console.error(`計画値を作れない（失敗した予備）：${invalid.join(", ")}`);
    process.exitCode = 1;
  }
  console.log(JSON.stringify(out, null, 1));
}

const handlers = { prep, oracle, hitproof, timing, dryrun, summary, expecthit };
if (!handlers[cmd]) {
  console.error(
    "usage: bench.mjs hitproof|oracle|prep|timing|dryrun|summary ...",
  );
  process.exit(2);
}
await handlers[cmd]();
