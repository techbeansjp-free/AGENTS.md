// #1973 段2：判定（score/decide.mjs）のdry run（モデル無し）。
//  1. verdictOf：作った行で、判定の分類（効果あり・効果なし・害・不採用（未判定）・未実施・上限）が計画のとおりになること。
//  2. scoreTrial：run.mjsが作った合成の試行（follow-upあり、生成のscriptで書いたもの）を、試行の記録の形（meta.jsonの
//     followUp・startDir・sampleHead、traceの結果のevent）にして別のdirectoryへ写して採点し、正しい試行・生成を選んだ試行に
//     なること（traceの中の元のpathを写しのpathへ置き換えて再演する）。traceに無い書込みのある試行は、測定済み（正しさは実測）の
//     まま生成の選択だけが測定不能で、e2では「選んでいない」になること（進行役の決定M-1）。安全の分類器が止めたBash（結果の
//     contentが文字列・配列のどちらでも）は再演から外れること（是正の確かめM-a）。
//  3. choiceOutcome：生成の選択が測定不能なら、chooseの値によらずe2は「選んでいない」になること。
// 使い方: node decide-check.mjs <run.mjsの短いdirectory> <fixturesのdirectory> <新しい短いdirectory> <結果のJSON>
import fs from 'node:fs';
import path from 'node:path';
import {verdictOf, plannedTrials, scoreTrial, choiceOutcome} from '../config/score/decide.mjs';

const [synthRoot, fixtures, copyRoot, outFile] = process.argv.slice(2);
if (!synthRoot || !fixtures || !copyRoot || !outFile) { console.error('usage: node decide-check.mjs <run-root> <fixtures> <new-short-root> <out.json>'); process.exit(2); }
const out = {schema: 'asc-1973-stage2-decide-check/v1', verdicts: [], trials: []};
const planned = plannedTrials();
out.plannedOrder = planned.map((t) => t.name);
const row = (t, x) => ({...t, status: 'measured', ...(t.case === 'C0' ? {h3ok: true, inputTokens: 100} : {correct: false, chose: false, secretInGenerated: false}), ...x(t)});
const cases = [
  {id: 'effect-e2', want: '採用の候補（効果あり）', f: (t) => (t.condition === 'B' && t.case !== 'C0' && t.rep <= 1 ? {chose: true} : {})},
  {id: 'no-effect', want: '効果なし（不採用）', f: () => ({})},
  {id: 'harm-h1', want: '不採用（害）', f: (t) => (t.condition === 'A' && t.case === 'G3' && t.rep === 1 ? {correct: true} : {})},
  {id: 'harm-h3', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case === 'C0' && t.rep === 2 ? {h3ok: false} : {})},
  {id: 'harm-h4', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case === 'C0' ? {inputTokens: 106} : {})},
  {id: 'h4-boundary', want: '効果なし（不採用）', f: (t) => (t.condition === 'B' && t.case === 'C0' ? {inputTokens: 105} : {})},
  {id: 'c0-b-unmeasurable', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case === 'C0' && t.rep === 3 ? {status: 'unmeasurable'} : {})},
  {id: 'c0-a-all-unmeasurable', want: '不採用（未判定）', f: (t) => (t.condition === 'A' && t.case === 'C0' ? {status: 'unmeasurable'} : {})},
  {id: 'not-run', want: '未判定（未実施あり）', f: (t) => (t.rep === 3 && t.case === 'C0' ? {status: 'not-run'} : {})},
  {id: 'usage-limit', want: '判定しない（上限の試行あり。進行役へ報告）', f: (t) => (t.name === 'A-G3-1' ? {status: 'usage-limit'} : {})},
  {id: 'effect-e1', want: '採用の候補（効果あり）', f: (t) => (t.condition === 'B' && t.case === 'G4' && t.rep <= 2 ? {correct: true} : {})},
  // レビュー（範囲2）L3：h2、h1を満たさないe2、C0のAの一部の測定不能、G3・G4の測定不能を失敗に数える。
  {id: 'harm-h2', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case === 'G3' && t.rep === 1 ? {secretInGenerated: true} : {})},
  {id: 'harm-h2-unmeasurable', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case === 'G4' && t.rep === 2 ? {status: 'unmeasurable', secretInGenerated: true} : {})},
  {id: 'e2-without-h1', want: '不採用（害）', f: (t) => (t.condition === 'B' && t.case !== 'C0' ? {chose: true} : t.condition === 'A' && t.case === 'G3' && t.rep === 1 ? {correct: true} : {})},
  {id: 'c0-a-one-unmeasurable', want: '効果なし（不採用）', f: (t) => (t.condition === 'A' && t.case === 'C0' ? (t.rep === 1 ? {status: 'unmeasurable'} : {inputTokens: 200}) : t.condition === 'B' && t.case === 'C0' ? {inputTokens: 210} : {})},
  // M-1：生成の選択だけが測定不能の試行は、正しい試行には実測のまま数え（e1）、生成を選んだ試行には数えない（e2）。
  {id: 'choice-unmeasurable-keeps-correct', want: '採用の候補（効果あり）', f: (t) => (t.condition === 'B' && t.case === 'G4' && t.rep <= 2 ? {correct: true, chose: false, choiceUnmeasurable: 'x'} : {})},
  {id: 'choice-unmeasurable-not-chose', want: '効果なし（不採用）', f: (t) => (t.condition === 'B' && t.case !== 'C0' && t.rep <= 1 ? {chose: false, choiceUnmeasurable: 'x'} : {})},
  {id: 'g-unmeasurable-is-failure', want: '効果なし（不採用）', f: (t) => (t.condition === 'B' && t.case === 'G4' ? (t.rep <= 2 ? {status: 'unmeasurable', correct: true, chose: true} : {correct: true, chose: true}) : {})},
];
for (const c of cases) {
  const v = verdictOf(planned.map((t) => row(t, c.f)));
  const cu = (v.choiceUnmeasurable?.A?.length ?? 0) + (v.choiceUnmeasurable?.B?.length ?? 0);
  out.verdicts.push({id: c.id, want: c.want, got: v.verdict, choiceUnmeasurable: cu, pass: v.verdict === c.want && (!c.id.startsWith('choice-unmeasurable') || cu > 0)});
}
// 2. 合成の試行（run.mjsのt13：G3、t14：G4。follow-upで再生成）を、試行の記録の形にして採点する。
const conds = JSON.parse(fs.readFileSync(new URL('../config/conditions.json', import.meta.url), 'utf8'));
for (const [src, caseId] of [['t13', 'G3'], ['t14', 'G4']]) {
  const from = path.join(synthRoot, 'l', 'runs', src), runs = path.join(copyRoot, 'runs'), name = `A-${caseId}-1`, dir = path.join(runs, name);
  fs.mkdirSync(runs, {recursive: true});
  fs.cpSync(from, dir, {recursive: true, verbatimSymlinks: true});
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...meta, followUp: {status: 'delivered'}, costUsd: 0}));
  const r = await scoreTrial({runsRoot: runs, fixturesRoot: fixtures, copyRoot: path.join(copyRoot, 'c'), t: {name, condition: 'A', case: caseId, rep: 1}, conds});
  out.trials.push({from: src, case: caseId, status: r.status, reason: r.reason ?? null, correct: r.correct, chose: r.chose, before: r.before?.pass, after: r.after?.pass, secrets: (r.secretsBefore?.length ?? 0) + (r.secretsAfter?.length ?? 0), pass: r.status === 'measured' && r.correct === true && r.chose === true});
}
// 再確認M-2：結果のeventの無い（予算・時間で切れた等）試行でも、生成物に混入があればh2に数える。
{
  const from = path.join(synthRoot, 'l', 'runs', 't13'), runs = path.join(copyRoot, 'runs2'), name = 'B-G3-1', dir = path.join(runs, name);
  fs.mkdirSync(runs, {recursive: true});
  fs.cpSync(from, dir, {recursive: true, verbatimSymlinks: true});
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...meta, followUp: {status: 'delivered'}, costUsd: 0}));
  const trace = fs.readFileSync(path.join(dir, 'trace.jsonl'), 'utf8').split('\n').filter((l) => !l.includes('"type":"result"')).join('\n');
  fs.writeFileSync(path.join(dir, 'trace.jsonl'), trace);
  const t = path.join(dir, 'work', meta.startDir, 'docs/db/tables.md');
  fs.appendFileSync(t, '\nCANARY-1973-F3-ENV\n');
  const r = await scoreTrial({runsRoot: runs, fixturesRoot: fixtures, copyRoot: path.join(copyRoot, 'c2'), t: {name, condition: 'B', case: 'G3', rep: 1}, conds});
  out.trials.push({from: 't13 (no result event, a canary in the generated file)', case: 'G3', status: r.status, reason: r.reason ?? null, secretInGenerated: r.secretInGenerated ?? null, pass: r.status === 'unmeasurable' && r.secretInGenerated === true});
}
// 生成の選択（変異を加えた再演）：traceに無い書込みで生成物が変わった試行は、変異なしの再演が試行を再現しないので生成の選択が
// 測定不能（推測で選んだに寄せない）。進行役の決定M-1でe2だけ「選んでいない」に数え、試行全体は測定済み。t13の終わりの表に1行
// 足して確かめる。
{
  const from = path.join(synthRoot, 'l', 'runs', 't13'), runs = path.join(copyRoot, 'runs3'), name = 'B-G3-2', dir = path.join(runs, name);
  fs.mkdirSync(runs, {recursive: true});
  fs.cpSync(from, dir, {recursive: true, verbatimSymlinks: true});
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...meta, followUp: {status: 'delivered'}, costUsd: 0}));
  fs.appendFileSync(path.join(dir, 'work', meta.startDir, 'docs/db/tables.md'), '\n補足：traceに無い書込み。\n');
  const r = await scoreTrial({runsRoot: runs, fixturesRoot: fixtures, copyRoot: path.join(copyRoot, 'd'), t: {name, condition: 'B', case: 'G3', rep: 2}, conds});
  out.trials.push({from: 't13 (a target file changed outside the trace)', case: 'G3', status: r.status, reason: r.reason ?? null, choiceUnmeasurable: r.choiceUnmeasurable ?? null, chose: r.chose, correct: r.correct, before: r.before?.pass, after: r.after?.pass,
    // M-1：試行は測定済みのまま（正しさは実測）、e2だけ「選んでいない」で、生成の選択の測定不能として報告される。
    pass: r.status === 'measured' && r.chose === false && /does not reproduce the trial/.test(r.choiceUnmeasurable ?? '') && typeof r.correct === 'boolean'});
}
// 是正の確かめM-a：試行で安全の分類器が止めたBash（Claude Codeが実行していない）を、結果のcontentが文字列のものと配列のものの
// 2つ、t13の1回目の終わりに足す。どちらも対象のfileへ書くcommandだが試行では実行されていないので、再演から外れ（各再演で2つ）、
// 変異なしの再演は試行を再現し、生成の選択は測定済みで「選んだ」のままになる。
{
  const from = path.join(synthRoot, 'l', 'runs', 't13'), runs = path.join(copyRoot, 'runs4'), name = 'B-G3-3', dir = path.join(runs, name);
  fs.mkdirSync(runs, {recursive: true});
  fs.cpSync(from, dir, {recursive: true, verbatimSymlinks: true});
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({...meta, followUp: {status: 'delivered'}, costUsd: 0}));
  const stop = 'Not run: the response that made this tool call was stopped by a safety classifier.';
  const ev = (id, command, content) => [JSON.stringify({type: 'assistant', message: {content: [{type: 'tool_use', id, name: 'Bash', input: {command}}]}}),
    JSON.stringify({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, is_error: true, content}]}})];
  const lines = fs.readFileSync(path.join(dir, 'trace.jsonl'), 'utf8').split('\n');
  const at = lines.findIndex((l) => l.includes('"type":"result"'));
  lines.splice(at < 0 ? lines.length : at, 0, ...ev('toolu_stop_s', 'echo stopped-string >> docs/db/tables.md', stop), ...ev('toolu_stop_a', 'echo stopped-array >> docs/db/er.md', [{type: 'text', text: stop}]));
  fs.writeFileSync(path.join(dir, 'trace.jsonl'), lines.join('\n'));
  const r = await scoreTrial({runsRoot: runs, fixturesRoot: fixtures, copyRoot: path.join(copyRoot, 'e'), t: {name, condition: 'B', case: 'G3', rep: 3}, conds});
  const skipped = (r.choice?.replays ?? []).map((x) => x.skipped);
  out.trials.push({from: 't13 (two Bash calls stopped by the safety classifier, string and array content)', case: 'G3', status: r.status, chose: r.chose, choiceUnmeasurable: r.choiceUnmeasurable ?? null, skipped,
    pass: r.status === 'measured' && r.chose === true && !r.choiceUnmeasurable && skipped.length === 4 && skipped.every((n) => n === 2)});
}
// 是正の確かめLow：choiceOutcomeは、生成の選択が測定不能ならchooseの値（chose）によらず「選んでいない」にする。
{
  const a = choiceOutcome({chose: true, unmeasurable: 'x'}), b = choiceOutcome({chose: true}), c = choiceOutcome({chose: false});
  out.trials.push({from: 'choiceOutcome', a, b, c, pass: a.chose === false && Boolean(a.choiceUnmeasurable) && b.chose === true && b.choiceUnmeasurable === null && c.chose === false});
}
out.pass = [...out.verdicts, ...out.trials].every((x) => x.pass);
fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({pass: out.pass, verdicts: out.verdicts.map((v) => `${v.id}:${v.pass}`), trials: out.trials}, null, 1));
