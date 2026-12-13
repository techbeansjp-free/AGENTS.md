// 保存した結果に手順の完了（#2179）を後から当てる。課金のかかる起動はしない。
// 使い方: node bench/rescore.mjs <--keepで残した作業root> --result <その実行の結果.json> [--out <新しい結果.json>] [--usertmp <dir>]
// 各試行の<作業root>/<課題>-<回>（Quickは<課題>）のtrace.jsonl・claude-ledger・repo（Git）と、traceに出たhost-sessionの出力先のstatus.jsonだけを読む。
// 試行の設定directory（config）と一時directory（tmp）は読まない（token等が入り得る）。結果の他の項目は変えず、trialsのprocedureと集計を足す。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {darwinUserTempDir, maskText, procedureSummary, readLedger, unmeasurableTrial} from './lib.mjs';
import {procedureOfTrial, renderProcedureSummary, renderProcedureTrials, trialProcedure, unknownProcedure, unmaskerOf} from './review-completion.mjs';

const USAGE = '使い方: node bench/rescore.mjs <作業root> --result <結果.json> [--out <新しい結果.json>] [--usertmp <dir>]';

export function trialIdOf(r) { return r.id ?? (r.run ? `${r.task}-${r.run}` : r.task); }

// 結果JSONの各試行に手順を当てた新しい結果を返す（元のobjectは変えない）。missingは作業rootに無い試行。
export function rescoreResult(result, root, {userTmp = darwinUserTempDir(), home = os.homedir()} = {}) {
  const asc = result?.conditions?.asc?.enabled !== false;
  const realRoot = fs.realpathSync(root);
  const masks = [[realRoot, '<root>'], [root, '<root>'], [home, '<home>']];
  if (userTmp) masks.push([userTmp.replace(/\/$/, ''), '<usertmp>']);
  const unmask = unmaskerOf(masks);
  const missing = [];
  // 記録するかの条件はrun.mjsと共用（procedureOfTrial）：--skip-claudeの試行は記録せず、実行・判定の例外のある試行は不明（completed:null）。
  const skipClaude = result?.conditions?.skipClaude === true;
  const trials = result.trials.map(r => {
    const {procedure: _saved, ...row} = r;
    const procedure = procedureOfTrial({asc, skipClaude, failed: !!(r.harnessError || r.judgeError)}, () => {
      const dir = path.join(realRoot, trialIdOf(r));
      if (!fs.existsSync(dir)) { missing.push(trialIdOf(r)); return null; }
      let traceText = '';
      try { traceText = fs.readFileSync(path.join(dir, 'trace.jsonl'), 'utf8'); } catch { /* 無ければ空 */ }
      try {
        return trialProcedure({asc: true, trialRoot: dir, traceText, ledger: readLedger(path.join(dir, 'claude-ledger')), repo: path.join(dir, 'repo'), ref: r.ref ?? null, unmask,
          // 試行のTMPDIR（<試行>/tmp）はhost-sessionの既定の出力先なので、そこにあり得るstatus.jsonは「不明」として扱う（開かない）。
          excludeDirs: [path.join(dir, 'config'), path.join(dir, 'tmp')], defaultOutputExcluded: true});
      } catch { return unknownProcedure(); }
    });
    return procedure === undefined ? row : {...row, procedure};
  });
  // 保存した合計・課題ごとの集計は変えず、手順の項目（procedure）だけを足す（測れた試行で数える。aggregateStandardと同じ母数）。
  const out = {...result, trials, totals: {...result.totals, procedure: procedureSummary(trials)}, rescoredProcedure: {at: new Date().toISOString(), missing}};
  if (Array.isArray(result.summary)) out.summary = result.summary.map(s => ({...s, procedure: procedureSummary(trials.filter(r => r.task === s.task && !unmeasurableTrial(r)))}));
  return {result: out, missing, masks};
}

async function main(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error(`${a} に値がありません`); return argv[++i]; };
    if (a === '--result') o.result = path.resolve(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--usertmp') o.userTmp = path.resolve(v());
    else if (a.startsWith('--')) throw new Error(`不明な引数: ${a}\n${USAGE}`);
    else pos.push(a);
  }
  if (pos.length !== 1 || !o.result) throw new Error(USAGE);
  const root = path.resolve(pos[0]);
  if (!fs.existsSync(root)) throw new Error(`作業rootが無い（消えている）: ${root}`);
  const input = JSON.parse(fs.readFileSync(o.result, 'utf8'));
  if (!Array.isArray(input?.trials)) throw new Error('結果のJSONの形ではない（trialsが無い）');
  const {result, missing, masks} = rescoreResult(input, root, o.userTmp ? {userTmp: o.userTmp} : {});
  if (o.out) fs.writeFileSync(o.out, maskText(JSON.stringify(result, null, 1), masks) + '\n');
  const sections = [renderProcedureTrials(result.trials), result.summary ? renderProcedureSummary(result.summary) : null].filter(Boolean);
  console.log(sections.join('\n\n'));
  if (missing.length) console.log(`\n作業rootに無い試行（手順は記録しない）: ${missing.join(',')}`);
  if (o.out) console.log(`\nJSON: ${o.out}`);
}

const isMain = () => { try { return !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  main(process.argv.slice(2)).catch(e => { console.error(e?.message ?? String(e)); process.exitCode = 2; });
}
