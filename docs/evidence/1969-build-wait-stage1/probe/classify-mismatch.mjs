#!/usr/bin/env node
// 補足の分析（判定は変えない）：timingの「不一致」の回を、worktreeごとにlogと参照を照らして原因に分ける。
// 解析はbench.mjsのoutcome()と同じ規則。
//   node classify-mismatch.mjs <results（環境ごとのdirectory）>
import fs from "node:fs";
import path from "node:path";

function outcome(text, code) {
  const tests = new Set();
  let section = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    let m = /^Running (.+?)(?: \((.*)\))?$/.exec(line);
    if (m)
      section = `${m[1]} ${path.basename(m[2] ?? "").replace(/-[0-9a-f]+(\.exe)?$/, "")}`;
    m = /^Doc-tests (.+)$/.exec(line);
    if (m) section = `doc ${m[1]}`;
    m = /^test (.+) \.\.\. (ok|FAILED|ignored)/.exec(line);
    if (m) tests.add(`${section}\t${m[1]}\t${m[2]}`);
  }
  return { code, tests: [...tests].sort() };
}

const root = process.argv[2];
const count = {};
const rows = [];
for (const env of fs.readdirSync(root)) {
  const d = path.join(root, env);
  if (!fs.statSync(d).isDirectory()) continue;
  const refs = JSON.parse(fs.readFileSync(path.join(d, "refs.json"), "utf8"));
  const blocks = new Set(
    fs
      .readFileSync(path.join(d, "blocks.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l).blockRun),
  );
  for (const l of fs
    .readFileSync(path.join(d, "timing.jsonl"), "utf8")
    .trim()
    .split("\n")) {
    const r = JSON.parse(l);
    if (r.unmeasurable || r.match || !blocks.has(r.blockRun)) continue;
    const ref = refs[r.project][r.state];
    r.code.forEach((code, i) => {
      const t = fs.readFileSync(
        path.join(
          d,
          "logs",
          `${r.project}-r${r.rep}-${r.cond}-${r.scene}-${i}.log`,
        ),
        "utf8",
      );
      const o = outcome(t, code);
      if (
        o.code === ref.code &&
        JSON.stringify(o.tests) === JSON.stringify(ref.tests)
      )
        return;
      let cause;
      if (/failed to get current working directory/.test(t))
        cause =
          "TMPDIR共有：ripgrepのtestの一時directoryが、別のworktreeの同時のtestに消される";
      else if (/kind: NotFound, message: "No such file or directory"/.test(t))
        cause =
          "TMPDIR共有：ignore crateのtestの一時directoryが、別のworktreeの同時のtestに消される（NotFound）";
      else if (/No files were searched/.test(t))
        cause =
          "TMPDIR共有の疑い：ripgrepのtestの一時directoryの中身が、別のworktreeの同時のtestに置き換えられた（No files were searched）";
      else if (
        /(sort_nested_files|sort_accessed|sortr_accessed|sort_modified|sortr_modified|sort_created) \.\.\. FAILED/.test(
          t,
        )
      )
        cause = "時刻に依存するsortのtestの揺れ";
      else if (code === 0) {
        const key = (x) => x.split("\t").slice(1).join("\t");
        const same =
          JSON.stringify(o.tests.map(key).sort()) ===
          JSON.stringify(ref.tests.map(key).sort());
        cause = same
          ? "harnessの解析：test binaryの区切り（stderr）とtestの結果（stdout）の到着順"
          : "exit 0でtestの集合が違う（その他）";
      } else cause = "その他の失敗";
      const k = `${env}\t${r.cond}\t${cause}`;
      count[k] = (count[k] ?? 0) + 1;
      rows.push(
        [
          env,
          r.project,
          r.scene,
          r.cond,
          `r${r.rep}`,
          `w${i}`,
          code,
          cause,
        ].join("\t"),
      );
    });
  }
}
if (process.argv.includes("--rows")) {
  console.log(
    [
      "環境",
      "対象",
      "場面",
      "条件",
      "反復",
      "worktree",
      "exit code",
      "原因",
    ].join("\t"),
  );
  for (const r of rows) console.log(r);
} else {
  console.log(["環境", "条件", "原因", "worktreeの数"].join("\t"));
  for (const [k, v] of Object.entries(count).sort()) console.log(`${k}\t${v}`);
}
