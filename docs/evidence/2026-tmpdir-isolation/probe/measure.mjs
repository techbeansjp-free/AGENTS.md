#!/usr/bin/env node
// #2026：ASCのworktree-createで作った複数のworktreeで、同じtestを同時に走らせ、
// TMPDIRを共有する条件（shared）とworktreeごとに分ける条件（isolated）の偽の失敗を、同じ回で交互に測る。
// Agent・有料のmodelは使わない。retry・skipはしない（測れなかった実行は失敗として数える）。
//   node measure.mjs prep    --config config.json --base <dir> [--results-dir <dir>]   参照（worktreeごとに単独・専用のTMPDIRで1回。buildを含む）
//   node measure.mjs run     --config config.json --base <dir> [--results-dir <dir>]   測定（configとこのscriptがcommit済みであることを確かめる）
//   node measure.mjs summary --config config.json [--results-dir <dir>]                集計と判定（<results-dir>/summary.json）
// --results-dirの既定はconfigの隣のresults/（公開した記録）。再現の測定では、空の別のdirectoryを指定する。
// <dir>には rust-mac/（toolchain）、cargo-home/、src/ripgrep/（.worktrees/の下にworktree-createの作業先）を置く。
// 生のlogは<dir>/logs/に置き、repositoryへ写さない。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const [cmd, ...rest] = process.argv.slice(2);
const opt = (k) => {
  const i = rest.indexOf(`--${k}`);
  return i < 0 ? undefined : rest[i + 1];
};
const configPath = path.resolve(opt("config") ?? "");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const evidenceDir = path.dirname(configPath);
const resultsDir = path.resolve(opt("results-dir") ?? path.join(evidenceDir, "results"));
const base = opt("base") && path.resolve(opt("base"));
const appendJsonl = (f, o) =>
  fs.appendFileSync(path.join(resultsDir, f), JSON.stringify(o) + "\n");
const readJsonl = (f) =>
  fs
    .readFileSync(path.join(resultsDir, f), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

function env(tmpdir) {
  return {
    PATH: `${path.join(base, "rust-mac/bin")}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: process.env.HOME,
    CARGO_HOME: path.join(base, "cargo-home"),
    TMPDIR: tmpdir,
    LANG: "C",
    CARGO_TERM_COLOR: "never",
    RUST_BACKTRACE: "0",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

// worktree-createが作った作業先（branchで決める。順序はbranch名）
function worktrees() {
  const repo = path.join(base, "src", config.target.name);
  const out = spawnSync("git", ["-C", repo, "worktree", "list", "--porcelain"], {
    encoding: "utf8",
  });
  if (out.status !== 0) throw new Error(out.stderr);
  const list = [];
  for (const block of out.stdout.trim().split("\n\n")) {
    const p = /^worktree (.+)$/m.exec(block)?.[1];
    const head = /^HEAD (.+)$/m.exec(block)?.[1];
    const br = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (br && new RegExp(config.worktrees.branchPattern).test(br))
      list.push({ path: p, branch: br, head });
  }
  list.sort((a, b) => a.branch.localeCompare(b.branch));
  if (list.length !== config.worktrees.count)
    throw new Error(`worktreeの数が${list.length}（期待${config.worktrees.count}）`);
  for (const w of list) {
    if (w.head !== config.target.commit) throw new Error(`${w.path}のHEADが${w.head}`);
    if (!w.path.includes(`${path.sep}.worktrees${path.sep}`))
      throw new Error(`${w.path}が.worktrees/の下に無い`);
  }
  return list;
}

function toolchain() {
  const e = env(os.tmpdir());
  const v = (b) =>
    spawnSync(path.join(base, "rust-mac/bin", b), ["-V"], { encoding: "utf8", env: e })
      .stdout.trim();
  const got = { rustc: v("rustc"), cargo: v("cargo") };
  for (const k of ["rustc", "cargo"])
    if (got[k] !== config.toolchain[k]) throw new Error(`${k}: ${got[k]}`);
  return got;
}

function runOne(cwd, tmpdir, logFile) {
  return new Promise((resolve) => {
    const start = Date.now();
    const [bin, ...args] = config.target.command;
    // 新しいprocess groupで起動し、時間切れではgroup全体（cargoが起動したtest binaryを含む）を止める
    const child = spawn(bin, args, { cwd, env: env(tmpdir), stdio: ["ignore", "pipe", "pipe"], detached: true });
    const chunks = [];
    child.stdout?.on("data", (d) => chunks.push(d));
    child.stderr?.on("data", (d) => chunks.push(d));
    let timedOut = false;
    let settled = false;
    // 結果は一度だけ確定する（close・起動の失敗・時間切れのうち最初のもの）
    const finish = (code, signal, spawnError = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const text = Buffer.concat(chunks).toString("utf8") + (spawnError ? `\n[measure.mjs] spawn error: ${spawnError}\n` : "");
      fs.writeFileSync(logFile, text);
      resolve({ code, signal, timedOut, spawnError, ms: Date.now() - start, text });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      // pipeを持つ子が残ってもcloseを待たない
      finish(null, "SIGKILL");
    }, config.timeoutMs);
    child.on("error", (e) => finish(null, null, String(e?.message ?? e)));
    child.on("close", (code, signal) => finish(code, signal));
  });
}

// testの結果は名前と結果の多重集合で比べる（stdoutとstderrの到着順に依存しない）
function outcome(text, code) {
  const tests = [];
  for (const raw of text.split("\n")) {
    const m = /^test (.+) \.\.\. (ok|FAILED|ignored)/.exec(raw.trim());
    if (m) tests.push(`${m[1]}\t${m[2]}`);
  }
  return { code, tests: tests.sort() };
}

const SIGNATURES = [
  ["cwd-removed", /failed to get current working directory/],
  ["not-found", /kind: NotFound/],
  ["no-files-searched", /No files were searched/],
  ["time-sort", /(sort_nested_files|sort_accessed|sortr_accessed|sort_modified|sortr_modified|sort_created) \.\.\. FAILED/],
];
const TMPDIR_SIGNATURES = new Set(["cwd-removed", "not-found", "no-files-searched"]);

function classify(r, ref, tmpdir) {
  const o = outcome(r.text, r.code);
  const match = !r.timedOut && !r.spawnError && o.code === ref.code && JSON.stringify(o.tests) === JSON.stringify(ref.tests);
  const failed = o.tests.filter((t) => t.endsWith("\tFAILED")).map((t) => t.split("\t")[0]);
  const signatures = SIGNATURES.filter(([, re]) => re.test(r.text)).map(([k]) => k);
  let cause = null;
  if (!match) {
    if (r.timedOut) cause = "timeout（測れなかった実行。失敗として数える）";
    else if (r.spawnError) cause = "spawn-error（測れなかった実行。失敗として数える）";
    else if (signatures.some((s) => TMPDIR_SIGNATURES.has(s))) cause = "tmpdir-signature";
    else if (signatures.includes("time-sort")) cause = "time-sort";
    else cause = "other";
  }
  const lines = r.text.split("\n");
  const diag = lines.filter((l) => SIGNATURES.some(([, re]) => re.test(l))).slice(0, 3).map((l) => l.slice(0, 300));
  return {
    code: r.code,
    signal: r.signal,
    timedOut: r.timedOut,
    spawnError: r.spawnError,
    ms: r.ms,
    match,
    failed,
    signatures,
    cause,
    // 診断文が共有のTMPDIRの下の固定の名前のdirectoryを指すか（推論の補強。原因の確認ではない）
    mentionsTmpdirFixedPath: [`${tmpdir}/ripgrep-tests`, `${tmpdir}/rust-ignore`].some((p) => r.text.includes(p)),
    diag,
  };
}

function hostSample() {
  const ps = spawnSync("ps", ["-A", "-o", "%cpu=,comm="], { encoding: "utf8" }).stdout;
  let cpu = 0;
  for (const l of ps.trim().split("\n")) cpu += Number(l.trim().split(/\s+/)[0]) || 0;
  const other = spawnSync("pgrep", ["-fl", "asc-1969"], { encoding: "utf8" }).stdout.trim();
  return { loadavg: os.loadavg().map((x) => Math.round(x * 100) / 100), psCpuCores: Math.round(cpu) / 100, asc1969Processes: other ? other.split("\n").length : 0 };
}

function schedule() {
  const order = [];
  for (let k = 0; k < config.repsPerCondition; k++)
    order.push(...(k % 2 === 0 ? config.order : [...config.order].reverse()));
  return order;
}

function tmpdirFor(cond, i) {
  return path.join(base, config.conditions[cond].tmpdir.replace("{i}", String(i + 1)));
}

function committed() {
  const rel = (f) => path.relative(process.cwd(), f);
  const files = [configPath, new URL(import.meta.url).pathname];
  const d = spawnSync("git", ["diff", "--quiet", "HEAD", "--", ...files.map(rel)]);
  const u = spawnSync("git", ["ls-files", "--error-unmatch", ...files.map(rel)]);
  if (d.status !== 0 || u.status !== 0) throw new Error("configかmeasure.mjsがcommitされていない");
  return spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
}

async function prep() {
  const tc = toolchain();
  const wts = worktrees();
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.mkdirSync(path.join(base, "logs"), { recursive: true });
  const refs = [];
  for (const [i, w] of wts.entries()) {
    const tmpdir = path.join(base, "tmp", `ref-${i + 1}`);
    fs.rmSync(tmpdir, { recursive: true, force: true });
    fs.mkdirSync(tmpdir, { recursive: true });
    const r = await runOne(w.path, tmpdir, path.join(base, "logs", `ref-${i + 1}.log`));
    const o = outcome(r.text, r.code);
    // testを実際に走らせた正常な実行だけを参照にできる
    o.valid = r.code === 0 && !r.timedOut && !r.spawnError && o.tests.length > 0;
    refs.push(o);
    appendJsonl("ref.jsonl", {
      worktree: i + 1,
      branch: w.branch,
      head: w.head,
      code: r.code,
      timedOut: r.timedOut,
      spawnError: r.spawnError,
      valid: o.valid,
      ms: r.ms,
      tests: o.tests.length,
      failed: o.tests.filter((t) => t.endsWith("\tFAILED")),
      host: hostSample(),
      at: new Date().toISOString(),
    });
  }
  const same = refs.every((o) => o.valid) && refs.every((o) => JSON.stringify(o) === JSON.stringify(refs[0]));
  fs.writeFileSync(path.join(resultsDir, "reference.json"), JSON.stringify({ toolchain: tc, os: `${os.type()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0].model, memGiB: Math.round(os.totalmem() / 2 ** 30), allWorktreesSame: same, code: refs[0].code, tests: refs[0].tests }, null, 1) + "\n");
  if (!same) throw new Error("参照が無効（正常終了・時間切れなし・testの結果ありの4実行が一致しない）");
}

async function run() {
  const commit = committed();
  toolchain();
  const wts = worktrees().slice(0, config.concurrency);
  const ref = JSON.parse(fs.readFileSync(path.join(resultsDir, "reference.json"), "utf8"));
  if (!ref.allWorktreesSame || ref.code !== 0 || !(ref.tests?.length > 0)) throw new Error("参照が無効");
  for (const c of Object.keys(config.conditions))
    for (let i = 0; i < wts.length; i++) fs.mkdirSync(tmpdirFor(c, i), { recursive: true });
  const order = schedule();
  for (const [round, cond] of order.entries()) {
    const before = hostSample();
    const t0 = Date.now();
    const results = await Promise.all(
      wts.map((w, i) => {
        const tmpdir = tmpdirFor(cond, i);
        return runOne(w.path, tmpdir, path.join(base, "logs", `r${round}-${cond}-w${i + 1}.log`)).then((r) => ({ worktree: i + 1, tmpdir, ...classify(r, ref, tmpdir) }));
      }),
    );
    const after = hostSample();
    for (const r of results) appendJsonl("runs.jsonl", { round, cond, ...r, tmpdir: path.relative(base, r.tmpdir) });
    appendJsonl("rounds.jsonl", { round, cond, commit, startedAt: new Date(t0).toISOString(), wallMs: Date.now() - t0, mismatches: results.filter((r) => !r.match).length, hostBefore: before, hostAfter: after });
    console.log(`${round}\t${cond}\t${results.map((r) => (r.match ? "ok" : r.cause)).join(",")}\t${Date.now() - t0}ms`);
  }
}

// 片側Fisherの正確検定：P(X >= a)（aはsharedで不一致のあった回の数）
function fisherOneSided(a, n1, b, n2) {
  const lf = (n) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
  const lc = (n, k) => lf(n) - lf(k) - lf(n - k);
  const K = a + b, N = n1 + n2;
  let p = 0;
  for (let x = a; x <= Math.min(K, n1); x++) p += Math.exp(lc(n1, x) + lc(n2, K - x) - lc(N, K));
  return Math.min(1, p);
}
function wilson(k, n, z = 1.96) {
  if (n === 0) return null;
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)].map((x) => Math.round(x * 1000) / 1000);
}

function summary() {
  const runs = readJsonl("runs.jsonl");
  const rounds = readJsonl("rounds.jsonl");
  const by = {};
  for (const c of Object.keys(config.conditions)) {
    const rs = runs.filter((r) => r.cond === c);
    const rd = rounds.filter((r) => r.cond === c);
    const causes = {};
    for (const r of rs) if (!r.match) causes[r.cause] = (causes[r.cause] ?? 0) + 1;
    const mis = rs.filter((r) => !r.match).length;
    const roundsMis = rd.filter((r) => r.mismatches > 0).length;
    by[c] = {
      rounds: rd.length,
      runs: rs.length,
      mismatchRuns: mis,
      mismatchRunRate95: wilson(mis, rs.length),
      roundsWithMismatch: roundsMis,
      roundRate95: wilson(roundsMis, rd.length),
      tmpdirSignatureRuns: rs.filter((r) => r.cause === "tmpdir-signature").length,
      tmpdirSignatureMentionsFixedPath: rs.filter((r) => r.cause === "tmpdir-signature" && r.mentionsTmpdirFixedPath).length,
      causes,
      failedTests: Object.entries(rs.flatMap((r) => r.failed).reduce((m, t) => ((m[t] = (m[t] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]),
      wallMsMedian: rd.map((r) => r.wallMs).sort((a, b) => a - b)[Math.floor(rd.length / 2)] ?? null,
    };
  }
  const s = by.shared, iso = by.isolated;
  const p = fisherOneSided(s.roundsWithMismatch, s.rounds, iso.roundsWithMismatch, iso.rounds);
  const rule = config.rule;
  let verdict;
  if (s.rounds !== config.repsPerCondition || iso.rounds !== config.repsPerCondition) verdict = "未判定：固定した反復数に届いていない";
  else if (s.mismatchRuns === 0) verdict = rule.noProblem;
  else if (iso.tmpdirSignatureRuns > 0) verdict = rule.isolatedHasSignature;
  else if (s.tmpdirSignatureRuns >= 1 && p < rule.alpha) verdict = rule.effect;
  else verdict = rule.otherwise;
  const out = { config: path.basename(configPath), concurrency: config.concurrency, repsPerCondition: config.repsPerCondition, conditions: by, fisherOneSidedRoundsP: Math.round(p * 1e6) / 1e6, verdict, hostLoad: { loadavg1Before: rounds.map((r) => r.hostBefore.loadavg[0]), asc1969ProcessesMax: Math.max(...rounds.map((r) => Math.max(r.hostBefore.asc1969Processes, r.hostAfter.asc1969Processes))), psCpuCoresBeforeMax: Math.max(...rounds.map((r) => r.hostBefore.psCpuCores)) }, firstRoundAt: rounds[0]?.startedAt, lastRoundAt: rounds.at(-1)?.startedAt };
  fs.writeFileSync(path.join(resultsDir, "summary.json"), JSON.stringify(out, null, 1) + "\n");
  console.log(JSON.stringify(out, null, 1));
}

if (cmd === "prep") await prep();
else if (cmd === "run") await run();
else if (cmd === "summary") summary();
else throw new Error("usage: measure.mjs prep|run|summary --config <config.json> [--base <dir>]");
