// Shared harness (#1890): layer 2, a calibrated evaluator comparing two texts of the same brief (A/B, or "same"). Generic:
// the briefs, the texts and the sides come from the pairs file of the config; the evaluator is a fresh, tool-less, isolated
// session per call. Not a fixed module of fixation.mjs: the config pins its sha256. Fable is not an evaluator by default: the
// Claude runner accepts only the models in CLAUDE_MODELS (ASC model selection: Fable only on the user's explicit request).
// A Fable model (FABLE_MODELS) runs only with --fable-designation <reference to the owner's explicit designation>
// (#1890: the owner named Fable and Codex as the layer-3 judges); every record of such a run carries the reference.
//   claude: `claude -p --model <m> --tools "" --output-format json --strict-mcp-config --disable-slash-commands --settings
//           {"disableAllHooks":true}` in an empty directory with an empty HOME and CLAUDE_CONFIG_DIR and only PATH, HOME,
//           CLAUDE_CONFIG_DIR and the credential in the environment; the credential is read from --token-file into
//           CLAUDE_CODE_OAUTH_TOKEN (never printed).
//   codex:  `codex exec --json --ephemeral --ignore-user-config --ignore-rules --skip-git-repo-check -s read-only` in an
//           empty directory with only PATH and HOME in the environment (the login lives in the real HOME), the prompt on
//           stdin, the last message from -o. Codex can still run shell commands: a call whose events hold any item other
//           than an agent message or reasoning (a command, a file read) is invalid (choice null, `toolItems`). Codex
//           reports no cost.
//   --work must be outside the repository and the real HOME with no instruction file or .git in its ancestors
//   (guard.mjs placementProblems), as a trial directory.
//   --swap-even-reps (#1890 review M4): even reps present the pair with the sides exchanged; the recorded choice is in the
//   pairs file's terms (rawChoice is what the evaluator answered), so a position bias does not repeat across reps.
// Pairs file: {schema: "asc-pairs/v1", question, pairs: [{id, brief, materials?, a, b}]}. The sides are already blind in
// the file (blind-pairs.mjs or the calibration builder decides them); the evaluator never sees condition names.
// Records (one JSON line per call, appended to --out; a pair/rep already recorded is skipped, so a stopped run resumes):
//   {id, rep, plannedReps, evaluator, model, choice: "A"|"B"|"same"|null, answerSha256, costUsd, durationMs, usage, work, error?}
//   #1928: a resumed run refuses an --out whose records were made with another evaluator, model, Codex CLI version,
//   pairs file (pairsSha256) or swap setting, or that holds a pair/rep twice (resumeProblems). A call whose process ended
//   with a non-zero status has choice null (the record stays, as an invalid answer). `work` is the name of the --work
//   directory only, scrubbed (no local path; the account name becomes <user>; name --work without other personal data). `plannedReps` is the run's --reps, which
//   score uses as the planned reps. --record-answer and --fable-designation are not compared on resume (deliberate.mjs
//   refuses initial records without answers).
//   The Codex CLI version must be the same as the records' (an unknown version against a known one is refused too).
// Usage: node pair-judge.mjs run --pairs <json> --evaluator claude|codex --reps N --out <jsonl> --work <empty-dir>
//          [--model opus] [--token-file <path>] [--cap-usd X] [--swap-even-reps] [--codex-model <m>]
//          [--fable-designation <ref>] [--record-answer]   (--record-answer keeps the answer text in the record, for a
//          later step that needs the reasons; such records are raw outputs and are not published)   (a paid run also needs
//          ASC_EVAL_ALLOW_PAID=1; claude needs --token-file and --cap-usd)
//        node pair-judge.mjs score --records <jsonl> --key <json> [--reps N] [--out <json>]   (calibration per evaluator,
//          see calibrationByEvaluator; --reps is the planned reps, otherwise the records' plannedReps; without
//          either the score is incomplete)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {placementProblems} from './guard.mjs';
import {REPO_ROOT} from './config.mjs';

export const CLAUDE_MODELS = ['opus', 'sonnet', 'haiku'];
export const FABLE_MODELS = ['claude-fable-5-2'];
const isFable = (model) => /fable/i.test(String(model));
// The owner's designation: a non-empty reference (an Issue comment, a recorded decision) of at least 10 characters.
export const designationOk = (ref) => typeof ref === 'string' && ref.trim().length >= 10;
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

// #1928: the choice is the last non-empty line of the answer, and that line is exactly one {"choice": ...} object (the
// prompt's answer form); anything else is null (an invalid answer, kept as a missing judgement). A choice object earlier
// in the answer, or one followed by other text on the last line, is not read.
export function parseChoice(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const m = /^\{\s*"choice"\s*:\s*"(A|B|same)"\s*\}$/.exec(lines.length ? lines[lines.length - 1] : '');
  return m ? m[1] : null;
}

// #1928: --reps (and score --reps) is a positive integer written in digits; anything else is refused.
export const repsOk = (v) => typeof v === 'string' && /^[1-9][0-9]*$/.test(v);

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
//   meets       hitRate >= 2/3 and reproducibility >= 0.5, and the planned trials are complete
// #1928: the records are of one evaluator (evaluator and model; calibrationByEvaluator splits a mixed set, and a mixed
// set is refused here), and every pair of the key has exactly one record for each planned rep 1..reps (reps: given, or
// the records' plannedReps, which must agree; without either the planned reps are unknown and the score is incomplete).
// A missing, repeated or extra trial makes the score incomplete (complete: false, listed in missingTrials,
// duplicateTrials, extraTrials) and meets false. The evaluator is evaluator/model, with the Codex CLI version when recorded.
export const evaluatorOf = (r) => `${r.evaluator ?? ''}/${r.model ?? ''}${r.cliVersion ? `/${r.cliVersion}` : ''}`;
export function calibrationScore(records, key, {reps = null} = {}) {
  const inKey = records.filter((r) => Object.hasOwn(key, r.id));
  const evaluators = [...new Set(inKey.map(evaluatorOf))];
  if (evaluators.length > 1) throw new Error(`records of more than one evaluator (${evaluators.join(', ')}): score each evaluator alone (calibrationByEvaluator)`);
  const recorded = [...new Set(inKey.map((r) => r.plannedReps ?? null))];
  if (reps == null && recorded.length > 1) throw new Error(`records with different plannedReps (${recorded.join(', ')})`);
  // Review r2 L1: a given reps must agree with the records' plannedReps (records without it are the older form).
  const conflict = reps != null && recorded.some((v) => v != null && v !== reps);
  if (conflict) throw new Error(`--reps ${reps} differs from the records' plannedReps (${recorded.filter((v) => v != null).join(', ')})`);
  const planned = reps ?? (Number.isInteger(recorded[0]) && recorded[0] >= 1 ? recorded[0] : 0);
  const missingTrials = [], duplicateTrials = [], extraTrials = [];
  for (const id of Object.keys(key)) {
    for (let rep = 1; rep <= planned; rep++) {
      const n = inKey.filter((r) => r.id === id && r.rep === rep).length;
      if (n === 0) missingTrials.push(`${id}#${rep}`); else if (n > 1) duplicateTrials.push(`${id}#${rep}`);
    }
  }
  for (const r of inKey) if (!(Number.isInteger(r.rep) && r.rep >= 1 && r.rep <= planned)) extraTrials.push(`${r.id}#${r.rep}`);
  const complete = planned >= 1 && !missingTrials.length && !duplicateTrials.length && !extraTrials.length;
  const by = new Map();
  for (const r of inKey) { if (!by.has(r.id)) by.set(r.id, []); by.get(r.id).push(r); }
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
    controlRecords: ctl, controlFalse: ctlFalse, missing, meets: complete && hitRate >= 2 / 3 && reproducibility >= 0.5,
    plannedReps: planned, complete, missingTrials, duplicateTrials, extraTrials};
}

// #1928: one score per evaluator (evaluator/model) of a records set; meets only when there is a score and every one meets.
export function calibrationByEvaluator(records, key, opts = {}) {
  const groups = new Map();
  for (const r of records) { if (!Object.hasOwn(key, r.id)) continue; const g = evaluatorOf(r); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const evaluators = Object.fromEntries([...groups].map(([g, rs]) => [g, calibrationScore(rs, key, opts)]));
  const all = Object.values(evaluators);
  // Records whose id is not in the key (another pairs file mixed in) are listed, not scored.
  const unknownIds = [...new Set(records.filter((r) => !Object.hasOwn(key, r.id)).map((r) => r.id))];
  return {evaluators, meets: all.length > 0 && all.every((s) => s.meets), unknownIds};
}

// #1928: problems of resuming --out: every record must be of this evaluator, model (claude: --model; codex:
// --codex-model or null), Codex CLI version (an unknown version against a known one differs too), plannedReps (when
// recorded), pairs file (sha256) and swap setting (swapped as
// presented would give for its rep), and no pair/rep may be recorded twice.
export function resumeProblems(records, {evaluator, model, pairsSha256, swap, cliVersion = null, reps = null}) {
  const p = [], seen = new Set();
  for (const r of records) {
    const at = `${r.id} rep ${r.rep}`;
    if (r.evaluator !== evaluator) p.push(`${at}: evaluator ${r.evaluator}, not ${evaluator}`);
    if ((r.model ?? null) !== (model ?? null)) p.push(`${at}: model ${r.model ?? null}, not ${model ?? null}`);
    if (r.pairsSha256 !== pairsSha256) p.push(`${at}: pairsSha256 ${r.pairsSha256}, not the pairs file's ${pairsSha256}`);
    if (r.swapped !== Boolean(swap && r.rep % 2 === 0)) p.push(`${at}: swapped ${r.swapped} does not match ${swap ? '' : 'no '}--swap-even-reps`);
    if (reps != null && r.plannedReps != null && r.plannedReps !== reps) p.push(`${at}: plannedReps ${r.plannedReps}, not --reps ${reps}`);
    if ((r.cliVersion ?? null) !== (cliVersion ?? null)) p.push(`${at}: cliVersion ${r.cliVersion ?? null}, not ${cliVersion ?? null}`);
    const k = `${r.id}#${r.rep}`;
    if (seen.has(k)) p.push(`${at}: recorded twice`);
    seen.add(k);
  }
  return p;
}

export function claudeCommand(model, {fableDesignation = null} = {}) {
  if (isFable(model)) {
    if (!FABLE_MODELS.includes(model)) throw new Error(`model ${model} is not allowed (Fable only as ${FABLE_MODELS.join(', ')})`);
    if (!designationOk(fableDesignation)) throw new Error(`model ${model} needs --fable-designation <reference to the owner's explicit designation>`);
  } else if (!CLAUDE_MODELS.includes(model)) throw new Error(`model ${model} is not allowed (allowed: ${CLAUDE_MODELS.join(', ')}; Fable only with a designation)`);
  return ['claude', ['-p', '--model', model, '--tools', '', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands', '--settings', '{"disableAllHooks":true}']];
}
// codexModel (#1890 review r2 N-M3): `-m <model>` pins the model (the --json events name none); without it the CLI default.
export const codexCommand = (work, lastFile, codexModel = null) => ['codex', ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', ...(codexModel ? ['-m', codexModel] : []), '-C', work, '-o', lastFile, '-']];
export const codexVersion = () => { const r = spawnSync('codex', ['--version'], {encoding: 'utf8'}); return r.status === 0 ? r.stdout.trim() : null; };

// Items of codex --json events other than the answer itself (agent_message, reasoning); a tool use of any kind makes the call invalid.
export function codexToolItems(stdout) {
  const out = [];
  for (const l of String(stdout ?? '').split('\n')) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    const t = e?.item?.type;
    if (e?.type === 'item.completed' && t && t !== 'agent_message' && t !== 'reasoning') out.push(t);
  }
  return out;
}

// A pair as presented in a rep: even reps exchange the sides when swap is set.
export const presented = (pair, rep, swap) => (swap && rep % 2 === 0 ? {...pair, a: pair.b, b: pair.a, swapped: true} : {...pair, swapped: false});
export const unswap = (choice, swapped) => (!swapped || choice == null || choice === 'same' ? choice : choice === 'A' ? 'B' : 'A');

export function callOnce({evaluator, model, prompt, work, tokenFile, codexModel = null, fableDesignation = null, recordAnswer = false}) {
  const t0 = Date.now();
  const dir = fs.mkdtempSync(path.join(work, 'call-'));
  const cwd = path.join(dir, 'cwd'); fs.mkdirSync(cwd);
  try {
    if (evaluator === 'claude') {
      const home = path.join(dir, 'home'); fs.mkdirSync(home);
      const env = {PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_OAUTH_TOKEN: fs.readFileSync(tokenFile, 'utf8').trim()};
      const [cmd, args] = claudeCommand(model, {fableDesignation});
      const r = spawnSync(cmd, args, {cwd, env, input: prompt, encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 26});
      let j = null; try { j = JSON.parse(r.stdout); } catch { /* invalid */ }
      const text = j?.result ?? '';
      // #1928: a non-zero exit (or no JSON, or is_error) leaves no choice.
      return {choice: r.status !== 0 || !j || j.is_error ? null : parseChoice(text), answerSha256: sha(text), ...(recordAnswer ? {answer: text} : {}), costUsd: j?.total_cost_usd ?? null, usage: j?.usage ?? null,
        durationMs: Date.now() - t0, resolvedModel: j?.modelUsage ? Object.keys(j.modelUsage) : null, error: r.status !== 0 || !j || j.is_error ? `exit ${r.status} ${String(j?.result ?? r.stderr).slice(0, 200)}` : undefined};
    }
    if (evaluator === 'codex') {
      const last = path.join(dir, 'last.txt');
      const [cmd, args] = codexCommand(cwd, last, codexModel);
      const r = spawnSync(cmd, args, {cwd, input: prompt, encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 26, env: {PATH: process.env.PATH, HOME: process.env.HOME}});
      const text = fs.existsSync(last) ? fs.readFileSync(last, 'utf8') : '';
      const m = /^model:\s*(\S+)/m.exec(`${r.stdout}\n${r.stderr}`);
      const toolItems = codexToolItems(r.stdout);
      return {choice: r.status !== 0 || toolItems.length ? null : parseChoice(text), answerSha256: sha(text), ...(recordAnswer ? {answer: text} : {}), eventsSha256: sha(r.stdout ?? ''), toolItems, costUsd: null, usage: null, durationMs: Date.now() - t0, resolvedModel: m ? [m[1]] : codexModel ? [codexModel] : null,
        error: r.status !== 0 ? `exit ${r.status} ${String(r.stderr).slice(-200)}` : toolItems.length ? `tool used: ${toolItems.join(', ')}` : undefined};
    }
    throw new Error(`evaluator ${evaluator}`);
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}

// Review r2 L2: the error text (stderr, a message of the CLI) is recorded with the --work path, HOME and the account
// name replaced, so a record holds no local path or account name from it.
export function scrubbed(text, {work = null, home = process.env.HOME, user = os.userInfo().username} = {}) {
  if (text == null) return text;
  let t = String(text);
  for (const [v, tag] of [[work && path.resolve(work), '<work>'], [work && fs.existsSync(work) ? fs.realpathSync(work) : null, '<work>'], [home, '<home>'], [user, '<user>']]) if (v && v.length >= 3) t = t.split(v).join(tag);
  return t;
}

// A usage-limit answer (#1890 layer-3 review M-1) stops the run without a record: it is the environment, not the judge.
export const usageLimited = (error) => /limit|usage|quota/i.test(String(error ?? ''));

export const recordsOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  if (mode === 'score') {
    if (opt('--reps') != null && !repsOk(opt('--reps'))) { console.error('refused: --reps is a positive integer'); process.exit(3); }
    let s;
    try { s = calibrationByEvaluator(recordsOf(opt('--records')), JSON.parse(fs.readFileSync(opt('--key'), 'utf8')), {reps: opt('--reps') != null ? Number(opt('--reps')) : null}); } catch (e) { console.error(`refused: ${e.message}`); process.exit(3); }
    if (opt('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(s, null, 1) + '\n');
    console.log(JSON.stringify(s, null, 1));
    return;
  }
  if (mode !== 'run') { console.error('usage: see the header of pair-judge.mjs'); process.exit(2); }
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1') { console.error('refused: set ASC_EVAL_ALLOW_PAID=1 for a paid run'); process.exit(3); }
  if (!repsOk(opt('--reps') ?? '1')) { console.error('refused: --reps is a positive integer'); process.exit(3); }
  // #1928: the pairs file is read once; the pairs and their sha256 come from the same bytes.
  const pairsBytes = fs.readFileSync(opt('--pairs'));
  const file = JSON.parse(pairsBytes.toString('utf8'));
  const pp = pairsProblems(file);
  if (pp.length) { console.error(`pairs refused: ${pp.join('; ')}`); process.exit(3); }
  const evaluator = opt('--evaluator'), model = opt('--model') ?? 'opus', reps = Number(opt('--reps') ?? 1), out = opt('--out'), work = opt('--work');
  const cap = opt('--cap-usd') != null ? Number(opt('--cap-usd')) : null;
  const swap = rest.includes('--swap-even-reps');
  const codexModel = evaluator === 'codex' ? opt('--codex-model') : null;
  const cliVersion = evaluator === 'codex' ? codexVersion() : null;
  if (evaluator === 'claude' && !opt('--token-file')) { console.error('refused: --token-file is required for claude'); process.exit(3); }
  if (evaluator === 'claude' && !(cap > 0)) { console.error('refused: --cap-usd is required for claude (review L7)'); process.exit(3); }
  const placed = work ? placementProblems(path.resolve(work), {repoRoot: REPO_ROOT}) : ['no --work'];
  if (placed.length) { console.error(`refused: --work placement: ${placed.join('; ')}`); process.exit(3); }
  const fableDesignation = opt('--fable-designation'), recordAnswer = rest.includes('--record-answer');
  if (evaluator === 'claude') claudeCommand(model, {fableDesignation});
  if (!out || !work || !fs.existsSync(work) || fs.readdirSync(work).some((f) => !f.startsWith('call-'))) { console.error('refused: --out and an empty --work directory are required'); process.exit(3); }
  const pairsSha = sha(pairsBytes);
  const recModel = evaluator === 'claude' ? model : codexModel;
  const rp = resumeProblems(recordsOf(out), {evaluator, model: recModel, pairsSha256: pairsSha, swap, cliVersion, reps});
  if (rp.length) { console.error(`refused: --out holds records of another run: ${rp.slice(0, 5).join('; ')}${rp.length > 5 ? ` (+${rp.length - 5})` : ''}`); process.exit(3); }
  // PR #1938 CodeRabbit: the name is scrubbed like the error text (an account name in it becomes <user>).
  const workName = scrubbed(path.basename(path.resolve(work)), {work: null});
  if (!fs.existsSync(path.dirname(path.resolve(out)))) { console.error(`refused: the directory of --out does not exist`); process.exit(3); }
  for (let rep = 1; rep <= reps; rep++) {
    for (const pair of file.pairs) {
      const done = recordsOf(out);
      if (done.some((r) => r.id === pair.id && r.rep === rep && r.evaluator === evaluator)) continue;
      const spent = done.reduce((n, r) => n + (r.costUsd ?? 0), 0);
      if (cap != null && spent >= cap) { console.error(`stopped: spent ${spent.toFixed(4)} >= cap ${cap}`); process.exit(4); }
      const shown = presented(pair, rep, swap);
      const res = callOnce({evaluator, model, prompt: buildPrompt(file.question, shown), work, tokenFile: opt('--token-file'), codexModel, fableDesignation, recordAnswer});
      if (res.error && usageLimited(res.error)) { console.error(`stopped: the evaluator reported a usage limit (${pair.id} rep ${rep} not recorded; a resumed run calls it again)`); process.exit(5); }
      const rec = {id: pair.id, rep, plannedReps: reps, evaluator, model: recModel, ...(cliVersion ? {cliVersion} : {}), ...(evaluator === 'claude' && isFable(model) ? {fableDesignation} : {}), pairsSha256: pairsSha, work: workName, swapped: shown.swapped, at: new Date().toISOString(), ...res, ...(res.error ? {error: scrubbed(res.error, {work})} : {}), rawChoice: res.choice, choice: unswap(res.choice, shown.swapped)};
      fs.appendFileSync(out, JSON.stringify(rec) + '\n');
      console.log(`${pair.id} rep${rep} ${evaluator}: ${res.choice ?? 'invalid'}${res.costUsd != null ? ` ${res.costUsd.toFixed(4)} USD` : ''}${res.error ? ` ERROR ${res.error}` : ''}`);
    }
  }
}

// #1928: the launch check compares file URLs, so a path with a space or other escaped character still runs main().
export const isMain = (url, argv1 = process.argv[1]) => {
  // PR #1938 CodeRabbit: the path as given matches too (node --preserve-symlinks-main keeps the link path).
  if (!argv1) return false;
  if (url === pathToFileURL(path.resolve(argv1)).href) return true;
  try { return url === pathToFileURL(fs.realpathSync(argv1)).href; } catch { return false; }
};
if (isMain(import.meta.url)) main();
