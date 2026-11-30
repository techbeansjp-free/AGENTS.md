// #1890 layer 3 by the owner-designated judges (plan change 2026-11-30, decision-criteria.md): Fable and Codex each judge
// the 21 blind pairs twice (pair-judge.mjs run --reps 2 --swap-even-reps --record-answer), then one deliberation round in
// which each sees its own and the other's earlier verdicts and reasons and gives a final choice. The pair's layer-3 answer:
// the side both chose, "same" when both chose same, "skip" (counted like same, the plan's 判断しない) when they still
// disagree; a pair where a final answer is missing or invalid is left out (rule 0 fills it). No condition name is shown.
// Usage:
//   node deliberate.mjs run --pairs <layer3-pairs.json> --initial <fable.jsonl> --initial <codex.jsonl> --out <delib.jsonl>
//        --work <empty-dir> --token-file <path> --cap-usd X --fable-model claude-fable-5-2 --fable-designation <ref>
//        --codex-model <m> --codex-calibration <layer2-calibration.json>   (ASC_EVAL_ALLOW_PAID=1; a pair/evaluator already
//        recorded is skipped, so a stopped run resumes; a usage-limit answer is not recorded and stops the run)
//   node deliberate.mjs answers --pairs <layer3-pairs.json> --initial <jsonl>... --delib <delib.jsonl> --out <answers.json>
//        --summary <summary.json> --codex-calibration <layer2-calibration.json>   (the summary holds choices, short reasons and sha256s, no full answers)
//   node deliberate.mjs decide --results <config/results> --answers <answers.json> --out <decision.json>
//        (runs the fixed decide.mjs on a copy of the results with the judges' answers as its layer-3 input; the answers'
//        pairsSha256 must be the one of results/layer3-commit.json)
// Both run and answers check the initial records (initialProblems) and refuse records of another pairs file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {callOnce, recordsOf, pairsProblems, designationOk, codexVersion, usageLimited, FABLE_MODELS} from '../../shared-harness/pair-judge.mjs';
import {placementProblems} from '../../shared-harness/guard.mjs';
import {REPO_ROOT} from '../../shared-harness/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const JUDGES = ['fable', 'codex'];
export const judgeOf = (r) => (r.evaluator === 'codex' ? 'codex' : /fable/i.test(String(r.model)) ? 'fable' : null);

// The reason: the answer text without its last choice line, whitespace collapsed.
export function reasonOf(text) {
  const t = String(text ?? '');
  const m = [...t.matchAll(/\{\s*"choice"\s*:\s*"(A|B|same)"\s*\}/g)];
  const body = m.length ? t.slice(0, m[m.length - 1].index) : t;
  return body.replace(/\s+/g, ' ').trim();
}

const label = (c) => (c === 'same' ? '同等（same）' : c ? `文章${c}` : '無効（回答なし）');
function verdictLines(recs) {
  return [1, 2].map((rep) => {
    const r = recs.find((x) => x.rep === rep);
    if (!r) return `- ${rep}回目：記録なし`;
    const note = r.swapped ? '（この回は左右を入れ替えて示した。判断は下の提示のA・Bに直してあるが、理由の中の「A」「B」は入れ替わっている）' : '';
    return `- ${rep}回目${note}：${label(r.choice)}。理由：${reasonOf(r.answer) || '（なし）'}`;
  }).join('\n');
}

// The deliberation prompt: the pair as in the pairs file (rep-1 orientation), own and other verdicts in those terms.
export function deliberationPrompt(question, pair, own, other) {
  const parts = [
    'あなたは日本語の文章の評価者です。同じ依頼に対して書かれた2つの文章AとBを比べます。ファイルの読み書きや調査はせず、下の文だけで判断してください。',
    'この組について、あなたと別の評価者がそれぞれ2回ずつ判断しました。相手の判断と理由を読み、自分の判断を見直してください。相手に合わせることが目的ではありません。根拠があると考えるなら判断を変えず、相手の理由に説得されたなら変えてください。',
    `## 問い\n${question}`, `## 依頼\n${pair.brief}`];
  if (pair.materials) parts.push(`## 材料（書き手に渡された事実）\n${pair.materials}`);
  parts.push(`## 文章A\n<<<A\n${pair.a}\nA>>>`, `## 文章B\n<<<B\n${pair.b}\nB>>>`,
    `## あなたの先の判断\n${verdictLines(own)}`, `## 別の評価者の先の判断\n${verdictLines(other)}`,
    '## 回答の形\n最後の行に、見直した後のあなたの判断を次のどれか1つだけ書いてください（他の文は前の行に1〜3文まで。相手の理由のどこに同意し、どこに同意しないかを含める）。\n{"choice":"A"}\n{"choice":"B"}\n{"choice":"same"}');
  return parts.join('\n\n');
}

// The pair's answer from the two final choices.
export function outcomeOf(f, c) {
  if (f == null || c == null) return null;
  if (f === c) return f;
  return 'skip';
}

// The initial records follow the procedure (review L-2): rep 2 swapped, rep 1 not; Fable only as FABLE_MODELS with a
// designation; Codex with the calibrated model and cli (when the calibration record is given).
export function initialProblems(initial, {fableModels, codex = null}) {
  const p = [];
  for (const j of JUDGES) for (const r of initial[j]) {
    if (r.swapped !== (r.rep === 2)) p.push(`${j} ${r.id} rep ${r.rep}: swapped ${r.swapped}`);
    if (j === 'fable' && (!fableModels.includes(r.model) || !designationOk(r.fableDesignation))) p.push(`${j} ${r.id} rep ${r.rep}: model ${r.model} or designation`);
    if (j === 'codex' && codex && r.choice != null && (JSON.stringify(r.resolvedModel) !== JSON.stringify(codex.resolvedModel) || r.cliVersion !== codex.cliVersion)) p.push(`${j} ${r.id} rep ${r.rep}: model ${JSON.stringify(r.resolvedModel)} cli ${r.cliVersion}`);
  }
  return p;
}

function initialByJudge(files) {
  const by = {fable: [], codex: []};
  for (const f of files) for (const r of recordsOf(f)) { const j = judgeOf(r); if (j) by[j].push(r); }
  return by;
}

export function answersOf(pairs, initial, delib) {
  const answers = {}, rows = [];
  for (const p of pairs.pairs) {
    const fin = Object.fromEntries(JUDGES.map((j) => [j, delib.find((r) => r.id === p.id && r.judge === j) ?? null]));
    const out = outcomeOf(fin.fable?.choice ?? null, fin.codex?.choice ?? null);
    if (out != null) answers[p.id] = out;
    const init = Object.fromEntries(JUDGES.map((j) => [j, [1, 2].map((rep) => initial[j].find((r) => r.id === p.id && r.rep === rep)?.choice ?? null)]));
    rows.push({id: p.id, initial: init, final: Object.fromEntries(JUDGES.map((j) => [j, fin[j]?.choice ?? null])),
      revised: Object.fromEntries(JUDGES.map((j) => [j, fin[j]?.choice != null && !init[j].every((c) => c === fin[j].choice)])), outcome: out ?? 'missing',
      reasons: Object.fromEntries(JUDGES.map((j) => [j, reasonOf(fin[j]?.answer).slice(0, 240)])),
      answerSha256: Object.fromEntries(JUDGES.map((j) => [j, fin[j]?.answerSha256 ?? null]))});
  }
  return {answers, rows};
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  const opts = (k) => rest.flatMap((v, i) => (rest[i - 1] === k ? [v] : []));
  if (mode === 'decide') {
    const res = path.resolve(opt('--results'));
    const ans = JSON.parse(fs.readFileSync(path.resolve(opt('--answers')), 'utf8'));
    const commit = JSON.parse(fs.readFileSync(path.join(res, 'layer3-commit.json'), 'utf8'));
    if (ans.pairsSha256 !== commit.pairsSha256) { console.error(`refused: answers for pairs ${ans.pairsSha256}, committed ${commit.pairsSha256}`); process.exit(3); }
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1890-l3d-'));
    let status = 1;
    try {
      for (const f of fs.readdirSync(res)) if (f !== 'owner-answers.json') fs.symlinkSync(path.join(res, f), path.join(d, f));
      fs.copyFileSync(path.resolve(opt('--answers')), path.join(d, 'owner-answers.json'));
      const r = spawnSync(process.execPath, [path.join(here, '..', 'decide', 'decide.mjs'), '--results', d, '--out', path.resolve(opt('--out'))], {encoding: 'utf8'});
      process.stdout.write(r.stdout); process.stderr.write(r.stderr); status = r.status ?? 1;
    } finally { fs.rmSync(d, {recursive: true, force: true}); }
    process.exit(status);
  }
  const pairsFile = opt('--pairs');
  const pairs = JSON.parse(fs.readFileSync(pairsFile, 'utf8'));
  const pp = pairsProblems(pairs);
  if (pp.length) { console.error(`pairs refused: ${pp.join('; ')}`); process.exit(3); }
  const pairsSha = sha(fs.readFileSync(pairsFile));
  const initial = initialByJudge(opts('--initial'));
  for (const j of JUDGES) for (const r of initial[j]) if (r.pairsSha256 !== pairsSha) { console.error(`${j} ${r.id}: initial record of another pairs file`); process.exit(3); }
  if (!opt('--codex-calibration')) { console.error('refused: --codex-calibration is required'); process.exit(3); }
  const procedure = initialProblems(initial, {fableModels: FABLE_MODELS, codex: JSON.parse(fs.readFileSync(opt('--codex-calibration'), 'utf8')).evaluators.codex});
  if (procedure.length) { console.error(`initial records refused: ${procedure.join('; ')}`); process.exit(3); }
  if (mode === 'answers') {
    const delib = recordsOf(opt('--delib'));
    const bad = delib.filter((r) => r.pairsSha256 !== pairsSha).map((r) => `${r.id}/${r.judge}`);
    if (bad.length) { console.error(`deliberation records of another pairs file: ${bad.join(', ')}`); process.exit(3); }
    const {answers, rows} = answersOf(pairs, initial, delib);
    const fileSha = (f) => sha(fs.readFileSync(f));
    fs.writeFileSync(opt('--out'), JSON.stringify({schema: 'asc-1890-owner-answers/v1', judges: 'fable+codex (owner designation 2026-11-30)', recordedAt: new Date().toISOString(), pairsSha256: pairsSha, answers}, null, 1) + '\n');
    const count = (k) => rows.filter((x) => x.outcome === k).length;
    fs.writeFileSync(opt('--summary'), JSON.stringify({schema: 'asc-1890-layer3-judges/v1', pairsSha256: pairsSha,
      raw: Object.fromEntries([...opts('--initial'), opt('--delib')].map((f) => [path.basename(f), fileSha(f)])),
      models: Object.fromEntries(JUDGES.map((j) => [j, [...new Set([...initial[j], ...delib.filter((r) => r.judge === j)].map((r) => JSON.stringify(r.resolvedModel)))]])),
      costUsd: Number([...initial.fable, ...initial.codex, ...delib].reduce((n, r) => n + (r.costUsd ?? 0), 0).toFixed(4)),
      counts: {A: count('A'), B: count('B'), same: count('same'), skip: count('skip'), missing: count('missing'), revisedFable: rows.filter((x) => x.revised.fable).length, revisedCodex: rows.filter((x) => x.revised.codex).length},
      note: 'Choices in the pairs file terms (A/B as in layer3-pairs.json, condition names unknown until the key). reasons: the final answer without its choice line, cut at 240 characters; the full answers are in the raw records (not published).',
      pairs: rows}, null, 1) + '\n');
    console.log(JSON.stringify({answers: Object.keys(answers).length, counts: {A: count('A'), B: count('B'), same: count('same'), skip: count('skip'), missing: count('missing')}}));
    return;
  }
  if (mode !== 'run') { console.error('usage: see the header of deliberate.mjs'); process.exit(2); }
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1') { console.error('refused: set ASC_EVAL_ALLOW_PAID=1 for a paid run'); process.exit(3); }
  const out = opt('--out'), work = opt('--work'), cap = Number(opt('--cap-usd')), fableModel = opt('--fable-model'), fableDesignation = opt('--fable-designation'), codexModel = opt('--codex-model');
  if (!(cap > 0) || !opt('--token-file') || !fableModel || !designationOk(fableDesignation) || !codexModel) { console.error('refused: --cap-usd, --token-file, --fable-model, --fable-designation and --codex-model are required'); process.exit(3); }
  const placed = work ? placementProblems(path.resolve(work), {repoRoot: REPO_ROOT}) : ['no --work'];
  if (placed.length) { console.error(`refused: --work placement: ${placed.join('; ')}`); process.exit(3); }
  if (!out || !fs.existsSync(work) || fs.readdirSync(work).some((f) => !f.startsWith('call-'))) { console.error('refused: --out and an empty --work directory are required'); process.exit(3); }
  for (const j of JUDGES) for (const p of pairs.pairs) for (const rep of [1, 2]) {
    const r = initial[j].find((x) => x.id === p.id && x.rep === rep);
    if (!r || typeof r.answer !== 'string') { console.error(`refused: ${j} ${p.id} rep ${rep} has no recorded initial answer (--record-answer)`); process.exit(3); }
  }
  const cliVersion = codexVersion();
  for (const p of pairs.pairs) for (const j of JUDGES) {
    const done = recordsOf(out);
    if (done.some((r) => r.id === p.id && r.judge === j)) continue;
    const spent = done.reduce((n, r) => n + (r.costUsd ?? 0), 0);
    if (spent >= cap) { console.error(`stopped: spent ${spent.toFixed(4)} >= cap ${cap}`); process.exit(4); }
    const own = initial[j].filter((r) => r.id === p.id), other = initial[j === 'fable' ? 'codex' : 'fable'].filter((r) => r.id === p.id);
    const prompt = deliberationPrompt(pairs.question, p, own, other);
    const res = j === 'fable' ? callOnce({evaluator: 'claude', model: fableModel, prompt, work, tokenFile: opt('--token-file'), fableDesignation, recordAnswer: true})
      : callOnce({evaluator: 'codex', prompt, work, codexModel, recordAnswer: true});
    if (res.error && usageLimited(res.error)) { console.error(`stopped: the evaluator reported a usage limit (${p.id} ${j} not recorded; a resumed run calls it again)`); process.exit(5); }
    const rec = {id: p.id, judge: j, phase: 'deliberation', evaluator: j === 'fable' ? 'claude' : 'codex', model: j === 'fable' ? fableModel : codexModel, ...(j === 'fable' ? {fableDesignation} : {cliVersion}),
      pairsSha256: pairsSha, promptSha256: sha(prompt), at: new Date().toISOString(), ...res};
    fs.appendFileSync(out, JSON.stringify(rec) + '\n');
    console.log(`${p.id} ${j}: ${res.choice ?? 'invalid'}${res.costUsd != null ? ` ${res.costUsd.toFixed(4)} USD` : ''}${res.error ? ` ERROR ${res.error}` : ''}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
