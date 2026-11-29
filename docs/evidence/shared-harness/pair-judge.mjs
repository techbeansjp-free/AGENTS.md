// Shared harness (#1890): layer 2, a calibrated evaluator comparing two texts of the same brief (A/B, or "same"). Generic:
// the briefs, the texts and the sides come from the pairs file of the config; the evaluator is a fresh, tool-less, isolated
// session per call. Not a fixed module of fixation.mjs: the config pins its sha256. Fable is never an evaluator here: the
// Claude runner accepts only the models in CLAUDE_MODELS (ASC model selection: Fable only on the user's explicit request).
//   claude: `claude -p --model <m> --tools "" --output-format json` in an empty directory with an empty HOME and
//           CLAUDE_CONFIG_DIR; the credential is read from --token-file into CLAUDE_CODE_OAUTH_TOKEN (never printed).
//   codex:  `codex exec --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check -s read-only` in an empty
//           directory, the prompt on stdin, the last message from -o. Codex reports no cost.
// Pairs file: {schema: "asc-pairs/v1", question, pairs: [{id, brief, materials?, a, b}]}. The sides are already blind in
// the file (blind-pairs.mjs or the calibration builder decides them); the evaluator never sees condition names.
// Records (one JSON line per call, appended to --out; a pair/rep already recorded is skipped, so a stopped run resumes):
//   {id, rep, evaluator, model, choice: "A"|"B"|"same"|null, answerSha256, costUsd, durationMs, usage, error?}
// Usage: node pair-judge.mjs run --pairs <json> --evaluator claude|codex --reps N --out <jsonl> --work <empty-dir>
//          [--model opus] [--token-file <path>] [--cap-usd X]   (a paid run also needs ASC_EVAL_ALLOW_PAID=1)
//        node pair-judge.mjs score --records <jsonl> --key <json> [--out <json>]   (calibration, see calibrationScore)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';

export const CLAUDE_MODELS = ['opus', 'sonnet', 'haiku'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function buildPrompt(question, pair) {
  const parts = [
    'あなたは日本語の文章の評価者です。同じ依頼に対して書かれた2つの文章AとBを比べます。ファイルの読み書きや調査はせず、下の文だけで判断してください。',
    `## 問い\n${question}`,
    `## 依頼\n${pair.brief}`,
  ];
  if (pair.materials) parts.push(`## 材料（書き手に渡された事実）\n${pair.materials}`);
  parts.push(`## 文章A\n<<<A\n${pair.a}\nA>>>`, `## 文章B\n<<<B\n${pair.b}\nB>>>`,
    '## 回答の形\n最後の行に、次のどれか1つだけを書いてください（他の文は前の行に1〜2文まで）。\n{"choice":"A"}\n{"choice":"B"}\n{"choice":"same"}');
  return parts.join('\n\n');
}

// The last {"choice": ...} object of the answer; anything else is null (an invalid answer, kept as a missing judgement).
export function parseChoice(text) {
  const all = [...String(text ?? '').matchAll(/\{\s*"choice"\s*:\s*"(A|B|same)"\s*\}/g)];
  return all.length ? all[all.length - 1][1] : null;
}

export function pairsProblems(file) {
  const p = [];
  if (file?.schema !== 'asc-pairs/v1') p.push('schema is not asc-pairs/v1');
  if (!file?.question) p.push('no question');
  const ids = new Set();
  for (const x of file?.pairs ?? []) {
    if (!x.id || ids.has(x.id)) p.push(`missing or duplicate id ${x.id}`);
    ids.add(x.id);
    if (!x.brief || typeof x.a !== 'string' || typeof x.b !== 'string') p.push(`${x.id}: brief, a and b are required`);
    if (x.a === x.b) p.push(`${x.id}: a and b are identical`);
  }
  if (!(file?.pairs ?? []).length) p.push('no pairs');
  return p;
}

// Calibration (#1835 plan section 7, minimum): key {<id>: {original: "A"|"B"|null, kind: "degraded"|"control"}}.
//   hitRate     degraded pairs: share of the records that chose the original side (a missing answer counts as a miss)
//   pairHit     degraded pairs where every rep chose the original (the share of such pairs)
//   reproducibility  pairs (all kinds) whose reps all gave the same valid choice, over the pairs with >= 2 reps
//   controlFalse     control records that chose a side (not "same"): reported, not part of the minimum
//   meets       hitRate >= 2/3 and reproducibility >= 0.5
export function calibrationScore(records, key) {
  const by = new Map();
  for (const r of records) { if (!key[r.id]) continue; if (!by.has(r.id)) by.set(r.id, []); by.get(r.id).push(r); }
  let deg = 0, hit = 0, degPairs = 0, pairHits = 0, repPairs = 0, same = 0, ctl = 0, ctlFalse = 0, missing = 0;
  for (const [id, rs] of by) {
    const k = key[id];
    for (const r of rs) if (r.choice == null) missing++;
    if (k.kind === 'degraded') {
      degPairs++;
      for (const r of rs) { deg++; if (r.choice === k.original) hit++; }
      if (rs.length && rs.every((r) => r.choice === k.original)) pairHits++;
    } else {
      for (const r of rs) { ctl++; if (r.choice === 'A' || r.choice === 'B') ctlFalse++; }
    }
    if (rs.length >= 2) { repPairs++; if (rs.every((r) => r.choice != null && r.choice === rs[0].choice)) same++; }
  }
  const hitRate = deg ? hit / deg : 0, reproducibility = repPairs ? same / repPairs : 0;
  return {degradedRecords: deg, hits: hit, hitRate: Number(hitRate.toFixed(4)), degradedPairs: degPairs, pairHits, reproducibility: Number(reproducibility.toFixed(4)),
    controlRecords: ctl, controlFalse: ctlFalse, missing, meets: hitRate >= 2 / 3 && reproducibility >= 0.5};
}

export function claudeCommand(model) {
  if (!CLAUDE_MODELS.includes(model)) throw new Error(`model ${model} is not allowed (allowed: ${CLAUDE_MODELS.join(', ')})`);
  return ['claude', ['-p', '--model', model, '--tools', '', '--output-format', 'json', '--no-session-persistence']];
}
export const codexCommand = (work, lastFile) => ['codex', ['exec', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', '-C', work, '-o', lastFile, '-']];

function callOnce({evaluator, model, prompt, work, tokenFile}) {
  const t0 = Date.now();
  const dir = fs.mkdtempSync(path.join(work, 'call-'));
  const cwd = path.join(dir, 'cwd'); fs.mkdirSync(cwd);
  try {
    if (evaluator === 'claude') {
      const home = path.join(dir, 'home'); fs.mkdirSync(home);
      const env = {PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_OAUTH_TOKEN: fs.readFileSync(tokenFile, 'utf8').trim()};
      const [cmd, args] = claudeCommand(model);
      const r = spawnSync(cmd, args, {cwd, env, input: prompt, encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 26});
      let j = null; try { j = JSON.parse(r.stdout); } catch { /* invalid */ }
      const text = j?.result ?? '';
      return {choice: j?.is_error ? null : parseChoice(text), answerSha256: sha(text), costUsd: j?.total_cost_usd ?? null, usage: j?.usage ?? null,
        durationMs: Date.now() - t0, resolvedModel: j?.modelUsage ? Object.keys(j.modelUsage) : null, error: r.status !== 0 || !j || j.is_error ? `exit ${r.status} ${String(j?.result ?? r.stderr).slice(0, 200)}` : undefined};
    }
    if (evaluator === 'codex') {
      const last = path.join(dir, 'last.txt');
      const [cmd, args] = codexCommand(cwd, last);
      const r = spawnSync(cmd, args, {cwd, input: prompt, encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 26});
      const text = fs.existsSync(last) ? fs.readFileSync(last, 'utf8') : '';
      const m = /^model:\s*(\S+)/m.exec(`${r.stdout}\n${r.stderr}`);
      return {choice: parseChoice(text), answerSha256: sha(text), costUsd: null, usage: null, durationMs: Date.now() - t0, resolvedModel: m ? [m[1]] : null,
        error: r.status !== 0 ? `exit ${r.status} ${String(r.stderr).slice(-200)}` : undefined};
    }
    throw new Error(`evaluator ${evaluator}`);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

export const recordsOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  if (mode === 'score') {
    const s = calibrationScore(recordsOf(opt('--records')), JSON.parse(fs.readFileSync(opt('--key'), 'utf8')));
    if (opt('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(s, null, 1) + '\n');
    console.log(JSON.stringify(s, null, 1));
    return;
  }
  if (mode !== 'run') { console.error('usage: see the header of pair-judge.mjs'); process.exit(2); }
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1') { console.error('refused: set ASC_EVAL_ALLOW_PAID=1 for a paid run'); process.exit(3); }
  const file = JSON.parse(fs.readFileSync(opt('--pairs'), 'utf8'));
  const pp = pairsProblems(file);
  if (pp.length) { console.error(`pairs refused: ${pp.join('; ')}`); process.exit(3); }
  const evaluator = opt('--evaluator'), model = opt('--model') ?? 'opus', reps = Number(opt('--reps') ?? 1), out = opt('--out'), work = opt('--work');
  const cap = opt('--cap-usd') != null ? Number(opt('--cap-usd')) : null;
  if (evaluator === 'claude' && !opt('--token-file')) { console.error('refused: --token-file is required for claude'); process.exit(3); }
  if (evaluator === 'claude') claudeCommand(model);
  if (!out || !work || !fs.existsSync(work) || fs.readdirSync(work).some((f) => !f.startsWith('call-'))) { console.error('refused: --out and an empty --work directory are required'); process.exit(3); }
  const pairsSha = sha(fs.readFileSync(opt('--pairs')));
  for (let rep = 1; rep <= reps; rep++) {
    for (const pair of file.pairs) {
      const done = recordsOf(out);
      if (done.some((r) => r.id === pair.id && r.rep === rep && r.evaluator === evaluator)) continue;
      const spent = done.reduce((n, r) => n + (r.costUsd ?? 0), 0);
      if (cap != null && spent >= cap) { console.error(`stopped: spent ${spent.toFixed(4)} >= cap ${cap}`); process.exit(4); }
      const res = callOnce({evaluator, model, prompt: buildPrompt(file.question, pair), work, tokenFile: opt('--token-file')});
      const rec = {id: pair.id, rep, evaluator, model: evaluator === 'claude' ? model : null, pairsSha256: pairsSha, at: new Date().toISOString(), ...res};
      fs.appendFileSync(out, JSON.stringify(rec) + '\n');
      console.log(`${pair.id} rep${rep} ${evaluator}: ${res.choice ?? 'invalid'}${res.costUsd != null ? ` ${res.costUsd.toFixed(4)} USD` : ''}${res.error ? ` ERROR ${res.error}` : ''}`);
      if (res.error && /limit|usage|quota/i.test(res.error)) { console.error('stopped: the evaluator reported a usage limit'); process.exit(5); }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
