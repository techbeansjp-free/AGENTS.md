// #1880の本番（MAIN_PLAN.md）を順に行う：(case, 回)の組ごとに条件を同時に生成し（run-gen.mjs）、
// 終わったrunから測定の前の整え（prepare-measure.mjs）とcontainerの測定（measure/container.mjs）を1つずつ行う（hostの負荷を下げる）。
// 手順に不合格のあるrun（buildが成功したもの）は、全条件で同じに、測定をもう1回行う（<id>.re.json。summarize-main.mjsが手順ごとにどちらかの合格を採る）。
// run-gen.mjsが拒否（終了code 3）したら、以後の生成を起動せず、測定の済んでいないrunを測ってから止める。
// Usage: ASC1880_ALLOW_PAID=1 node gen/run-main.mjs <config.json> <runs-root> <measure-root>   （1880-frontend-prototypeで実行する）
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {loadConfig} from './run-gen.mjs';

const [cfgFile, runsRoot, measureRoot] = process.argv.slice(2).map((a) => path.resolve(a));
const cfg = loadConfig(cfgFile);
fs.mkdirSync(measureRoot, {recursive: true});
const logFile = path.join(measureRoot, 'main.log');
const log = (o) => { const l = JSON.stringify({at: new Date().toISOString(), ...o}); fs.appendFileSync(logFile, l + '\n'); console.log(l); };
const ORDER = ['form', 'lp', 'business', 'dashboard', 'dschange'];
export const batches = () => [1, 2, 3].flatMap((rep) => ORDER.map((cs) => ({case: cs, rep, conds: Object.entries(cfg.cases[cs].reps).filter(([, reps]) => reps.includes(rep)).map(([c]) => c)})).filter((b) => b.conds.length));
const run = (args, out) => new Promise((resolve) => {
  const p = spawn(process.execPath, args, {stdio: ['ignore', 'pipe', 'pipe']});
  let so = ''; let se = '';
  p.stdout.on('data', (d) => { so += d; }); p.stderr.on('data', (d) => { se += d; });
  p.on('close', (code) => { if (out) fs.writeFileSync(out, so + (se ? `\n--- stderr\n${se}` : '')); resolve({code, so, se}); });
});
const queue = []; let active = 0; const done = [];
const pump = () => {
  while (active < 1 && queue.length) {
    const job = queue.shift(); active++;
    job().finally(() => { active--; pump(); });
  }
};
const measure = (cs, cond, rep) => new Promise((resolve) => {
  queue.push(async () => {
    const id = `${cs}-${cond}-r${rep}`;
    const work = path.join(runsRoot, cs, `${cond}-r${rep}`, 'work');
    const out = path.join(measureRoot, id);
    const prep = await run(['gen/prepare-measure.mjs', work, cond, out]);
    fs.writeFileSync(`${out}.prep.json`, prep.so);
    let rec = {};
    try { rec = JSON.parse(prep.so); } catch { log({id, measure: 'prepare failed', err: prep.se.slice(0, 300)}); resolve(); return; }
    if (!rec.installAllowed) { log({id, measure: 'skipped: dependency spec not exact', deps: rec.dependencyProblems}); resolve(); return; }
    const mode = cs;
    const args = ['measure/container.mjs', 'run', out, `${out}.json`, '--label', id, '--mode', mode, '--runs', '5', '--shots', ...(rec.npmInstall ? ['--npm-install'] : [])];
    const m = await run(args, `${out}.log`);
    log({id, measure: m.code === 0 ? 'done' : 'error', summary: m.so.trim().slice(0, 400)});
    done.push(id);
    let res = null;
    try { res = JSON.parse(fs.readFileSync(`${out}.json`, 'utf8')); } catch { /* 無い */ }
    // 道具の失敗（生成物に依らない誤り、測定の結果が無い）は、全条件で同じに1回だけ自動でやり直す（<id>.retry.json）。
    const toolFail = !res || (res.error && res.error !== 'build failed' && !(res.error === 'npm ci failed' && rec.npmInstall) && !/^server not ready/.test(res.error)) || (!res.error && !res.measure);
    if (toolFail) {
      const r3 = await run([...args.slice(0, 3), `${out}.retry.json`, ...args.slice(4)], `${out}.retry.log`);
      log({id, retry: r3.code === 0 ? 'done' : 'error', summary: r3.so.trim().slice(0, 300)});
      try { res = JSON.parse(fs.readFileSync(`${out}.retry.json`, 'utf8')); } catch { res = null; }
    }
    const kp = res?.measure?.keyboardPass;
    if (res?.steps?.build?.code === 0 && kp && kp.passed < kp.total) {
      const r2 = await run(['measure/container.mjs', 'run', out, `${out}.re.json`, '--label', `${id}-re`, '--mode', mode, '--runs', '1', ...(rec.npmInstall ? ['--npm-install'] : [])], `${out}.re.log`);
      log({id, remeasure: r2.code === 0 ? 'done' : 'error', summary: r2.so.trim().slice(0, 300)});
    }
    resolve();
  });
  pump();
});
const pending = [];
let stopped = null;
for (const b of batches()) {
  if (stopped) break;
  log({batch: `${b.case} r${b.rep}`, conds: b.conds});
  const gens = await Promise.all(b.conds.map((c) => run(['gen/run-gen.mjs', cfgFile, runsRoot, b.case, c, String(b.rep), '--run'], path.join(measureRoot, `gen-${b.case}-${c}-r${b.rep}.log`)).then((r) => ({c, ...r}))));
  for (const g of gens) {
    log({gen: `${b.case}-${g.c}-r${b.rep}`, code: g.code, out: g.so.trim().slice(0, 400), err: g.se.trim().slice(0, 300)});
    if (g.code === 3) stopped = `refused: ${g.se.trim().slice(0, 300)}`;
    else if (g.code === 0) pending.push(measure(b.case, g.c, b.rep));
    else stopped = stopped ?? `run-gen exit ${g.code}`;
  }
}
await Promise.all(pending);
log({finished: true, stopped, measured: done.length});
