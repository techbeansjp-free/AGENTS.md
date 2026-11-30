// Shared harness (#1892; not a fixed module, the config pins its sha256): a pair judge over images (frame sheets of two
// videos made for the same brief). Each evaluator is a fresh, tool-less, isolated session per call, judges the pair blind
// (A/B, or "same"), and the sides are exchanged on even reps. Then one deliberation round: where the two evaluators'
// positions differ, each sees the other's choice and reason once and answers again. decide() turns the positions into one
// outcome per pair: the side both choose, "same" when both say same, else "split" (counted as no judgement).
//   claude: `claude -p --model <m> --tools "" --input-format stream-json --output-format stream-json --verbose
//           --strict-mcp-config --disable-slash-commands --settings {"disableAllHooks":true}` in an empty directory with an
//           empty HOME and CLAUDE_CONFIG_DIR; the images go in as base64 image blocks of the one user message; the
//           credential is read from --token-file into CLAUDE_CODE_OAUTH_TOKEN (never printed).
//           Fable and Mythos models are refused unless --owner-designation <reference> names where the owner designated
//           that model for this evaluation (ASC model selection: Fable only on the owner's explicit request); the reference
//           is written into every record of that model.
//   codex:  `codex exec --json --ephemeral --skip-git-repo-check -s read-only -i <image>... -o <file>` in an empty
//           directory, the prompt on stdin. A call whose events hold any item other than an agent message or reasoning (a
//           command, a file read) is invalid (choice null). Codex reports no cost.
// Pairs file: {schema: "asc-media-pairs/v1", question, pairs: [{id, brief, a: {images: [abs path], caption}, b: {...}}]}.
// The sides are blind in the file; the evaluator never sees condition names or file names.
// Records (JSON lines appended to --out; a pair/rep/stage already recorded is skipped, so a stopped run resumes):
//   {stage: "judge"|"deliberate", id, rep, evaluator, model, choice: "A"|"B"|"same"|null (in the pairs file's terms),
//    rawChoice, reason, costUsd, durationMs, pairsSha256, requestedModel, cliVersion?, ownerDesignation?, error?}
//   (a failed call: choice, rawChoice and reason are null, so the deliberation never shows it as an earlier judgement)
//   #1928: a resumed run refuses an --out whose records were made with another evaluator, requested model, Codex CLI
//   version (cliVersion, `codex --version`) or pairs file (pairsSha256), or that holds a stage/pair/rep twice (resumeProblems). A call whose process ended with a non-zero
//   status has choice null. The answer is read from its last non-empty line only (parseAnswer). --reps is a positive
//   integer.
// Usage: node video-pair-judge.mjs judge --pairs <json> --evaluator claude|codex --reps 2 --out <jsonl> --work <dir>
//          [--model <m>] [--token-file <f>] [--cap-usd X] [--owner-designation <ref>] [--spent-usd X]
//        node video-pair-judge.mjs deliberate --pairs <json> --records <jsonl> --other <jsonl> --evaluator ... --out <jsonl> --work <dir> [...]
//        node video-pair-judge.mjs decide --pairs <json> --records <jsonl>,<jsonl> --out <json>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const RESTRICTED = /fable|mythos/i;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function modelProblem(evaluator, model, ownerDesignation) {
  if (evaluator !== 'claude') return null;
  if (!model) return 'claude needs --model';
  if (RESTRICTED.test(model) && !String(ownerDesignation ?? '').trim()) return `${model} needs --owner-designation (the owner's explicit designation of this model)`;
  return null;
}

export function pairsProblems(file) {
  const p = [];
  if (file?.schema !== 'asc-media-pairs/v1') p.push('schema is not asc-media-pairs/v1');
  if (!file?.question) p.push('no question');
  const ids = new Set();
  for (const x of file?.pairs ?? []) {
    if (!x.id || ids.has(x.id)) p.push(`missing or duplicate id ${x.id}`);
    ids.add(x.id);
    if (!x.brief) p.push(`${x.id}: no brief`);
    for (const s of ['a', 'b']) if (!x[s]?.images?.length) p.push(`${x.id}: side ${s} has no image`);
  }
  return p;
}

// Side swap: even reps show the pair's b as A. toFile maps an answer back to the pairs file's terms.
export const swapped = (rep) => rep % 2 === 0;
export const toFile = (choice, rep) => (!swapped(rep) || choice === 'same' || choice == null ? choice : choice === 'A' ? 'B' : 'A');
export const toShown = toFile; // the same exchange in the other direction

export function buildPrompt(question, pair, rep, previous = null) {
  const [first, second] = swapped(rep) ? [pair.b, pair.a] : [pair.a, pair.b];
  const parts = [
    'あなたは映像の評価者です。同じ依頼に対して作られた2本の動画AとBを比べます。各動画は、時刻の順に並べたframeの一覧（contact sheet）の画像で示します。ファイルの読み書きや調査はせず、示した画像と文だけで判断してください。動きの滑らかさはframeの間隔の範囲でしか見えないことを前提にしてください。',
    `## 問い\n${question}`,
    `## 依頼\n${pair.brief}`,
    `## 動画A\n${first.caption ?? ''}（画像：A-1〜A-${first.images.length}）`,
    `## 動画B\n${second.caption ?? ''}（画像：B-1〜B-${second.images.length}）`,
  ];
  if (previous) {
    parts.push(`## 協議\nあなたは前に、この組（同じA・Bの並び）で「${previous.own.choice}」を選び、理由を「${previous.own.reason}」としました。もう1人の評価者は「${previous.other.choice}」を選び、理由を「${previous.other.reason}」としました。両方の理由を検討し、あなたの最終の判断を1つ出してください。考えを変えてもよく、変えなくてもかまいません。`);
  }
  parts.push('## 回答の形\n最後の行に、次の形のJSONを1つだけ書いてください（理由は日本語で80字以内）。\n{"choice":"A","reason":"…"}\n{"choice":"B","reason":"…"}\n{"choice":"same","reason":"…"}');
  return {text: parts.join('\n\n'), images: [...first.images, ...second.images]};
}

// #1928: the answer is the last non-empty line, and that line is one JSON object whose choice is A, B or same (the
// prompt's answer form); a choice earlier in the answer is not read.
export function parseAnswer(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  let j = null; try { j = JSON.parse(lines.length ? lines[lines.length - 1] : ''); } catch { return {choice: null, reason: null}; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || !['A', 'B', 'same'].includes(j.choice)) return {choice: null, reason: null};
  return {choice: j.choice, reason: j.reason == null ? null : String(j.reason).slice(0, 300)};
}

export const repsOk = (v) => typeof v === 'string' && /^[1-9][0-9]*$/.test(v);

// #1928: problems of resuming --out (records of this evaluator, requested model and pairs file; no stage/pair/rep twice).
export function resumeProblems(records, {evaluator, model, pairsSha256, cliVersion = null, reps = null}) {
  const p = [], seen = new Set();
  for (const r of records) {
    const at = `${r.stage} ${r.id} rep ${r.rep}`;
    if (r.evaluator !== evaluator) p.push(`${at}: evaluator ${r.evaluator}, not ${evaluator}`);
    if ((r.requestedModel ?? null) !== (model ?? null)) p.push(`${at}: requested model ${r.requestedModel ?? null}, not ${model ?? null}`);
    if (r.pairsSha256 !== pairsSha256) p.push(`${at}: pairsSha256 ${r.pairsSha256}, not the pairs file's ${pairsSha256}`);
    if (reps != null && r.stage === 'judge' && r.plannedReps != null && r.plannedReps !== reps) p.push(`${at}: plannedReps ${r.plannedReps}, not --reps ${reps}`);
    if ((r.cliVersion ?? null) !== (cliVersion ?? null)) p.push(`${at}: cliVersion ${r.cliVersion ?? null}, not ${cliVersion ?? null}`);
    const k = `${r.stage}#${r.id}#${r.rep}`;
    if (seen.has(k)) p.push(`${at}: recorded twice`);
    seen.add(k);
  }
  return p;
}

function emptyWork(work, tag) {
  const d = path.join(work, `${tag}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(path.join(d, 'home'), {recursive: true}); fs.mkdirSync(path.join(d, 'config'), {recursive: true}); fs.mkdirSync(path.join(d, 'cwd'));
  return d;
}

export function callClaude({model, prompt, work, tokenFile, timeoutMs = 600000}) {
  const d = emptyWork(work, 'c');
  const content = [{type: 'text', text: prompt.text}];
  prompt.images.forEach((f, i) => content.push({type: 'image', source: {type: 'base64', media_type: 'image/png', data: fs.readFileSync(f).toString('base64')}}));
  const input = JSON.stringify({type: 'user', message: {role: 'user', content}}) + '\n';
  const env = {PATH: process.env.PATH, HOME: path.join(d, 'home'), CLAUDE_CONFIG_DIR: path.join(d, 'config'), CLAUDE_CODE_OAUTH_TOKEN: fs.readFileSync(tokenFile, 'utf8').trim()};
  const t0 = Date.now();
  const r = spawnSync('claude', ['-p', '--model', model, '--tools', '', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config',
    '--disable-slash-commands', '--no-session-persistence', '--settings', '{"disableAllHooks":true}'], {cwd: path.join(d, 'cwd'), env, input, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 << 20});
  fs.rmSync(d, {recursive: true, force: true});
  const events = String(r.stdout ?? '').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const res = events.find((e) => e.type === 'result'), init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  // #1928: a non-zero exit makes the call an error even with a result event.
  return {text: res?.result ?? '', costUsd: res?.total_cost_usd ?? null, isError: Boolean(res?.is_error) || !res || r.status !== 0, model: init?.model ?? model, durationMs: Date.now() - t0,
    error: res ? (res.is_error ? String(res.result ?? res.subtype).slice(0, 300) : r.status !== 0 ? `exit ${r.status}${r.error ? ', ' + r.error.message : ''}` : null) : `no result (exit ${r.status}${r.error ? ', ' + r.error.message : ''})`};
}

export function callCodex({model, prompt, work, timeoutMs = 900000}) {
  const d = emptyWork(work, 'x'), last = path.join(d, 'last.txt');
  const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', ...(model ? ['-m', model] : []), ...prompt.images.flatMap((f) => ['-i', f]), '-o', last, '-'];
  const t0 = Date.now();
  const r = spawnSync('codex', args, {cwd: path.join(d, 'cwd'), env: {PATH: process.env.PATH, HOME: process.env.HOME}, input: prompt.text, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 << 20});
  const events = String(r.stdout ?? '').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const items = events.filter((e) => /item/.test(e.type ?? '')).map((e) => e.item?.type ?? e.item?.item_type).filter(Boolean);
  const toolItems = [...new Set(items.filter((t) => !/agent_message|reasoning/.test(t)))];
  const text = fs.existsSync(last) ? fs.readFileSync(last, 'utf8') : '';
  fs.rmSync(d, {recursive: true, force: true});
  return {text, costUsd: null, isError: r.status !== 0 || toolItems.length > 0, model: model ?? 'codex default', durationMs: Date.now() - t0, toolItems,
    error: r.status !== 0 ? `exit ${r.status}${r.error ? ', ' + r.error.message : ''}` : toolItems.length ? `tool items: ${toolItems.join(',')}` : null};
}

export const codexVersion = () => { const r = spawnSync('codex', ['--version'], {encoding: 'utf8'}); return r.status === 0 ? r.stdout.trim() : null; };
const readRecords = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
export const spentOf = (records) => records.reduce((a, r) => a + (r.costUsd ?? 0), 0);

// An evaluator's position on a pair over its judge reps (in the pairs file's terms): the side both reps chose, "same"
// when both said same, else "unsure" (the reps disagree, or a rep is missing).
// PR #1938 CodeRabbit: records with plannedReps (the run's --reps) need exactly reps 1..plannedReps, once each, all with
// the same plannedReps; otherwise the position is "unsure" (incomplete). Older records without it keep the rule above.
export function positionOf(records, id) {
  const rs = records.filter((r) => r.stage === 'judge' && r.id === id);
  const planned = rs.find((r) => r.plannedReps != null)?.plannedReps;
  if (planned != null) {
    const reps = rs.map((r) => r.rep).sort((a, b) => a - b);
    if (rs.some((r) => r.plannedReps !== planned) || reps.length !== planned || reps.some((r, i) => r !== i + 1)) return 'unsure';
  }
  const cs = rs.map((r) => r.choice);
  return cs.length >= 2 && cs.every((c) => c && c === cs[0]) ? cs[0] : 'unsure';
}

// One outcome per pair from two evaluators' records: their positions agree (A, B or same) -> that; otherwise the
// deliberation answers (both the same side -> that side; both same -> same) or "split".
export function decide(pairs, recA, recB) {
  return pairs.map((p) => {
    const a = positionOf(recA, p.id), b = positionOf(recB, p.id);
    if (a === b && a !== 'unsure') return {id: p.id, outcome: a, via: 'judge', positions: [a, b]};
    const da = recA.find((r) => r.stage === 'deliberate' && r.id === p.id)?.choice ?? null, db = recB.find((r) => r.stage === 'deliberate' && r.id === p.id)?.choice ?? null;
    const outcome = da && da === db ? da : 'split';
    return {id: p.id, outcome, via: 'deliberate', positions: [a, b], deliberation: [da, db]};
  });
}

function main() {
  const args = process.argv.slice(2), cmd = args[0], opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
  const pairsBytes = fs.readFileSync(opt('--pairs')), pairsSha = sha(pairsBytes);
  const file = JSON.parse(pairsBytes.toString('utf8')), p = pairsProblems(file);
  if (p.length) throw new Error(p.join('; '));
  if (cmd === 'decide') {
    const [ra, rb] = opt('--records').split(',').map(readRecords);
    const out = decide(file.pairs, ra, rb);
    fs.writeFileSync(opt('--out'), JSON.stringify({schema: 'asc-media-pair-decisions/v1', decisions: out}, null, 1) + '\n', {flag: 'wx'});
    return;
  }
  const evaluator = opt('--evaluator'), model = opt('--model'), owner = opt('--owner-designation'), out = opt('--out'), work = opt('--work');
  const mp = modelProblem(evaluator, model, owner); if (mp) throw new Error(mp);
  if (process.env.ASC_EVAL_ALLOW_PAID !== '1') throw new Error('a paid run needs ASC_EVAL_ALLOW_PAID=1');
  if (evaluator === 'claude' && (!opt('--token-file') || !opt('--cap-usd'))) throw new Error('claude needs --token-file and --cap-usd');
  const cap = Number(opt('--cap-usd') ?? Infinity), prior = Number(opt('--spent-usd') ?? 0);
  fs.mkdirSync(work, {recursive: true});
  const done = readRecords(out);
  const cliVersion = evaluator === 'codex' ? codexVersion() : null;
  if (cmd === 'judge' && !repsOk(opt('--reps') ?? '2')) throw new Error('--reps is a positive integer');
  const plannedReps = cmd === 'judge' ? Number(opt('--reps') ?? 2) : null;
  const rp = resumeProblems(done, {evaluator, model, pairsSha256: pairsSha, cliVersion, reps: plannedReps});
  if (rp.length) throw new Error(`--out holds records of another run: ${rp.slice(0, 5).join('; ')}${rp.length > 5 ? ` (+${rp.length - 5})` : ''}`);
  const call = (prompt) => (evaluator === 'claude' ? callClaude({model, prompt, work, tokenFile: opt('--token-file')}) : callCodex({model, prompt, work}));
  const record = (r) => { fs.appendFileSync(out, JSON.stringify(r) + '\n'); done.push(r); console.error(`${r.stage} ${r.id} rep ${r.rep} ${evaluator}: ${r.choice}${r.error ? ' (' + r.error + ')' : ''}`); };
  const jobs = [];
  if (cmd === 'judge') { if (!repsOk(opt('--reps') ?? '2')) throw new Error('--reps is a positive integer'); const reps = Number(opt('--reps') ?? 2); for (let rep = 1; rep <= reps; rep++) for (const pair of file.pairs) jobs.push({stage: 'judge', pair, rep}); }
  else if (cmd === 'deliberate') {
    const own = readRecords(opt('--records')), other = readRecords(opt('--other'));
    for (const pair of file.pairs) {
      const a = positionOf(own, pair.id), b = positionOf(other, pair.id);
      if (a === b && a !== 'unsure') continue;
      const last = (rs) => rs.filter((r) => r.stage === 'judge' && r.id === pair.id && r.rep === 1)[0];
      const mine = last(own), theirs = last(other);
      jobs.push({stage: 'deliberate', pair, rep: 1, previous: {own: {choice: mine?.rawChoice ?? '回答なし', reason: mine?.reason ?? ''}, other: {choice: toShown(theirs?.choice ?? null, 1) ?? '回答なし', reason: theirs?.reason ?? ''}}});
    }
  } else throw new Error('judge|deliberate|decide');
  for (const j of jobs) {
    if (done.some((r) => r.stage === j.stage && r.id === j.pair.id && r.rep === j.rep && r.evaluator === evaluator)) continue;
    if (evaluator === 'claude' && prior + spentOf(done) >= cap) { console.error(`stopped: the cap ${cap} USD is reached`); process.exitCode = 3; return; }
    const prompt = buildPrompt(file.question, j.pair, j.rep, j.previous ?? null);
    const r = call(prompt), ans = parseAnswer(r.text);
    record({stage: j.stage, id: j.pair.id, rep: j.rep, ...(j.stage === 'judge' ? {plannedReps} : {}), evaluator, model: r.model, rawChoice: r.isError ? null : ans.choice, choice: r.isError ? null : toFile(ans.choice, j.rep), reason: r.isError ? null : ans.reason,
      answerSha256: sha(r.text ?? ''), costUsd: r.costUsd, durationMs: r.durationMs, pairsSha256: pairsSha, requestedModel: model ?? null, ...(cliVersion ? {cliVersion} : {}), ...(RESTRICTED.test(model ?? '') ? {ownerDesignation: owner} : {}), ...(r.error ? {error: r.error} : {})});
    if (r.error && /usage limit|rate limit|limit reached/i.test(r.error)) { console.error('stopped: usage limit'); process.exitCode = 4; return; }
  }
}

// #1928: the launch check compares file URLs, so a path with a space or other escaped character still runs main().
const isMain = (url, argv1 = process.argv[1]) => {
  // PR #1938 CodeRabbit: the path as given matches too (node --preserve-symlinks-main keeps the link path).
  if (!argv1) return false;
  if (url === pathToFileURL(path.resolve(argv1)).href) return true;
  try { return url === pathToFileURL(fs.realpathSync(argv1)).href; } catch { return false; }
};
if (isMain(import.meta.url)) try { main(); } catch (e) { console.error(String(e.message ?? e)); process.exit(1); }
