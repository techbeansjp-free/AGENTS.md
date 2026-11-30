// #1891 layer 3 by Fable and Codex deliberating (owner decision 2026-11-30, config/plan-change-layer3.md), in place of the
// owner's blind comparison. Round 1 is the #1835 run-eval.mjs P method on the 36 layer-3 pairs (config layers/eval-l3.json:
// every pair in two rounds, sides swapped in round 2, both evaluators). This tool then, per pair:
//   1. each evaluator's verdict: the side (K or B) it chose in both rounds, or 同等 when it said 同等 in both rounds or chose
//      different sides in the two rounds; missing when a round has no valid answer
//   2. both verdicts equal -> that is the pair's result; a missing verdict -> 判断しない (no deliberation)
//   3. otherwise one deliberation round: each evaluator sees the round-1 packet again (the same blind ids, sides as in
//      round 1), its own two answers and the other evaluator's two answers with reasons, written in that packet's A/B, and
//      answers once more; both name the same side -> that side, both 同等 -> 同等, otherwise split -> 判断しない
// The result is written as owner-style answers {answers: {pid: "A"|"B"|"同等"|"判断しない"}} with a key {pairs: {pid: {item,
// A, B}}} (A = the K screen, B = the B screen), so tools/eval.mjs verdict reads it unchanged. No condition name reaches an
// evaluator. Reuses the #1835 run-eval.mjs functions (argument lists, parsers, checks); no copy of them.
// Usage (layer-3 refix, config/plan-change-layer3.md):
//   round 1: node deliberate.mjs round1 --config <eval-l3.json> --packets <packets dir> --runs <runs> --evaluator fable|codex
//              [--workers N] [--retries 0|1] [--fable-home <empty dir>] [--token-file <path>] [--dry-run]
//            run-eval.mjs runEvaluator, one packet (P) at a time, N worker processes over the packets (packet index mod N).
//            Fable: before each packet the ledger is read again and the worker stops when spent + (N-1) x the per-call
//            budget would reach budget.capUsd (the other workers' calls in flight). A non-valid call whose output reports a
//            usage limit is removed (no status: the environment, not the judge) and the run stops with exit 5.
//   deliberation: node deliberate.mjs [deliberate] --config <eval-l3.json> --key <make-packets key.json> --packets <dir>
//              --runs <runs> --out <dir> [--cap-usd X] [--evaluators fable,codex] [--fable-home <dir>] [--token-file <p>]
//              [--no-new-calls] [--dry-run]   (--no-new-calls refuses any call: the run after the summary's commit; --evaluators limits the calls to those evaluators and then writes no result; a later run
//              with both evaluators reuses every status.json and writes the result)
//   preflight: node deliberate.mjs preflight --config <eval-l3.json> --runs <runs> --fable-home <dir> --token-file <path>
//            one Fable call (one word, no file) with the judging environment and arguments before round 1 (exit 6 on failure)
//   summary: node deliberate.mjs summary --key <key.json> --runs <runs> --out <deliberation dir> --write <json>
//            the blind summary (packet ids and the packets' A/B only, no screen or condition) committed before the key.
// A paid run needs ASC1835_ALLOW_PAID=1. Fable's cost counts against the cap together with the round-1 Fable spend of
// <runs>/ledger.jsonl. Fable runs with only PATH, an empty HOME and CLAUDE_CONFIG_DIR (--fable-home), the credential read
// from --token-file into CLAUDE_CODE_OAUTH_TOKEN (never printed) and CLAUDE_CODE_MAX_OUTPUT_TOKENS (as #1890 pair-judge.mjs).
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync, spawn as spawnAsync} from 'node:child_process';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const X = path.resolve(here, '../../1835-design-eval-layers/harness');
const {fableArgs, codexArgs, parseFable, parseCodex, checkImagesRead, checkCodexImagesViewed, listPngs, readLedger, spentUsd, validate, runEvaluator} = await import(path.join(X, 'run-eval.mjs'));
const {extractJson} = await import(path.join(X, 'eval-common.mjs'));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// A usage-limit reply of an evaluator (the environment, not the judge): the call gets no status and the run stops (exit 5).
export const usageLimitedText = (s) => /usage limit|hit your (usage )?limit|limit reached|rate[ -]?limit|quota|out of extra usage/i.test(String(s ?? ''));
// Only the error parts of an output are matched (#1891 layer-3 review M-1: the whole stream holds tool results, e.g. the
// base64 of the screenshots): Fable, the result event's text when is_error and assistant/system events that carry an error;
// Codex, the error and turn.failed events; both, stderr.
export function errorText(evaluator, stdout, stderr) {
  const parts = [String(stderr ?? '')];
  for (const line of String(stdout ?? '').split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (evaluator === 'fable') {
      if (e.type === 'result' && e.is_error) parts.push(String(e.result ?? ''), String(e.subtype ?? ''));
      if (e.error) parts.push(typeof e.error === 'string' ? e.error : JSON.stringify(e.error));
    } else if (e.type === 'error' || e.type === 'turn.failed') parts.push(JSON.stringify(e));
  }
  return parts.join('\n');
}
export class UsageLimit extends Error { constructor(m) { super(m); this.code = 5; } }
// An environment failure of one call (#1891 layer-3 reviews M-3 and M-a): Fable, no result event, or an error result other
// than the judge's own stops (error_max_turns, error_max_budget_usd), or a timeout; Codex, a non-zero exit or a timeout.
// Two calls in a row of one process with an environment failure in every attempt stop the run (exit 6) and both lose
// their status (a credential, API or start failure is the environment, not the judge; a resumed run calls both again).
// A single such call between answered calls stays as a missing answer.
export class EnvFailure extends Error { constructor(m) { super(m); this.code = 6; } }
const JUDGE_STOPS = ['error_max_turns', 'error_max_budget_usd'];
export function envFailed(evaluator, {stdout = '', exit = 0, timedOut = false}) {
  if (timedOut) return true;
  if (evaluator !== 'fable') return exit !== 0;
  const res = String(stdout).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e?.type === 'result').at(-1);
  return !res || (res.is_error === true && !JUDGE_STOPS.includes(res.subtype));
}
const attemptsEnvFailed = (evaluator, dir, st) => (st.attempts ?? []).length > 0 && st.attempts.every((a) => {
  const f = path.join(dir, `attempt-${a.attempt}.stdout`);
  return envFailed(evaluator, {stdout: fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '', exit: a.exit, timedOut: a.timedOut});
});
// Fable's environment: only PATH, a new empty HOME and CLAUDE_CONFIG_DIR per call (a directory under base), the
// credential, and the output limit.
export function fableEnv({home, tokenFile, maxOutputTokens}) {
  if (!home || !tokenFile) throw new Error('a paid Fable call needs --fable-home and --token-file');
  fs.mkdirSync(home, {recursive: true});
  const h = fs.mkdtempSync(path.join(home, 'h-'));
  fs.mkdirSync(path.join(h, '.claude'));
  return {PATH: process.env.PATH, HOME: h, CLAUDE_CONFIG_DIR: path.join(h, '.claude'), CLAUDE_CODE_OAUTH_TOKEN: fs.readFileSync(tokenFile, 'utf8').trim(), CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(maxOutputTokens)};
}
const attemptErrors = (evaluator, dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^attempt-\d+\.stdout$/.test(f)).map((f) => {
  const err = path.join(dir, f.replace(/stdout$/, 'stderr'));
  return errorText(evaluator, fs.readFileSync(path.join(dir, f), 'utf8'), fs.existsSync(err) ? fs.readFileSync(err, 'utf8') : '');
}).join('\n') : '');

// The check call before round 1 (review M-3): Fable once, with the same environment and arguments as a judging call, in an
// empty directory, asked for one word. Its cost goes to the ledger. Refuses (exit 6) unless a result event without an error.
export function preflight({cfg, runs, fableHome, tokenFile, spawn = spawnSync}) {
  if (process.env.ASC1835_ALLOW_PAID !== '1') throw new Error('paid run refused: set ASC1835_ALLOW_PAID=1');
  if (!fableHome || !tokenFile) throw new Error('preflight needs --fable-home and --token-file');
  fs.mkdirSync(fableHome, {recursive: true});
  const cwd = fs.mkdtempSync(path.join(fableHome, 'pre-'));
  const prompt = '「OK」とだけ答えてください。fileは読まないでください。';
  const r = spawn(cfg.evaluators.fable.command, fableArgs({prompt, cfg, method: 'P', budgetUsd: 0.3}), {cwd, env: fableEnv({home: fableHome, tokenFile, maxOutputTokens: cfg.limits.fable.P.maxOutputTokens}), input: '', encoding: 'utf8', timeout: 180000, maxBuffer: 1 << 26});
  const p = parseFable(r.stdout ?? '');
  const last = String(r.stdout ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e?.type === 'result').at(-1);
  const init = String(r.stdout ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((e) => e?.type === 'system' && e?.subtype === 'init');
  fs.mkdirSync(runs, {recursive: true});
  fs.appendFileSync(path.join(runs, 'ledger.jsonl'), JSON.stringify({type: 'call', evaluator: 'fable', method: 'preflight', chargedUsd: p.usd ?? 0.3, usd: p.usd ?? null, exit: r.status, isError: last?.is_error ?? null, at: new Date().toISOString()}) + '\n');
  const out = {at: new Date().toISOString(), exit: r.status, resultEvent: !!last, isError: last?.is_error ?? null, subtype: last?.subtype ?? null, usd: p.usd ?? null, model: init?.model ?? null,
    initKeys: init ? Object.keys(init).sort() : null, memoryPaths: init?.memory_paths ?? null, text: last && !last.is_error ? String(last.result).slice(0, 40) : null};
  // review L-b: the check is kept (the raw output in scratch; preflight.jsonl one line per check)
  fs.writeFileSync(path.join(runs, `preflight-${Date.now()}.stdout`), r.stdout ?? '');
  fs.appendFileSync(path.join(runs, 'preflight.jsonl'), JSON.stringify(out) + '\n');
  if (usageLimitedText(errorText('fable', r.stdout, r.stderr))) throw new UsageLimit('usage limit reported by the preflight call');
  if (r.status !== 0 || !last || last.is_error) throw new EnvFailure(`preflight failed: ${JSON.stringify({exit: r.status, resultEvent: !!last, subtype: last?.subtype ?? null})}`);
  return out;
}

// Round 1 of one worker: the P packets of index mod workers, one runEvaluator call per packet (resumable).
export function round1({cfg, packets, runs, evaluator, worker = [0, 1], retries = 0, fableHome = null, tokenFile = null, dryRun = false, spawn = spawnSync}) {
  if (!dryRun && process.env.ASC1835_ALLOW_PAID !== '1') throw new Error('paid run refused: set ASC1835_ALLOW_PAID=1 (or --dry-run)');
  const [i, n] = worker;
  const index = readJson(path.join(packets, 'index.json')).filter((e) => e.method === 'P').sort((a, b) => a.round - b.round || a.packet.localeCompare(b.packet));
  const mine = index.filter((_, k) => k % n === i);
  // Fable: process.env (which runEvaluator copies) becomes a new isolated environment for each packet
  const isolate = () => {
    const env = fableEnv({home: path.join(fableHome, `w${i}`), tokenFile, maxOutputTokens: cfg.limits.fable.P.maxOutputTokens});
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, env, {ASC1835_ALLOW_PAID: '1'});
  };
  const out = {evaluator, worker: `${i}/${n}`, done: 0, valid: 0, notValid: 0, stopped: null};
  let failedBefore = null;
  for (const e of mine) {
    const dir = path.join(runs, evaluator, `round${e.round}`, 'P', e.packet);
    if (fs.existsSync(path.join(dir, 'status.json'))) continue;
    if (evaluator === 'fable') {
      const spent = spentUsd(readLedger(path.join(runs, 'ledger.jsonl')), 'fable');
      // review M-2: every worker may still spend (1 + retries) calls' budget, and runEvaluator does not see the others
      if (spent + n * (1 + retries) * cfg.limits.fable.P.maxBudgetUsd >= cfg.budget.capUsd - 0.01) { out.stopped = `budget: spent ${spent.toFixed(4)} of ${cfg.budget.capUsd}`; break; }
      if (!dryRun) isolate();
    }
    runEvaluator({cfg, packetsRoot: packets, runs, evaluator, dryRun, methods: ['P'], rounds: [e.round], only: new Set([e.packet]), retries, spawn});
    const st = readJson(path.join(dir, 'status.json'));
    if (st.status !== 'valid' && usageLimitedText(attemptErrors(evaluator, dir))) { fs.rmSync(dir, {recursive: true, force: true}); throw new UsageLimit(`usage limit reported by ${evaluator} at ${e.packet} (round ${e.round}); no status recorded`); }
    const failed = st.status !== 'valid' && attemptsEnvFailed(evaluator, dir, st);
    if (failed && failedBefore) {
      for (const d of [failedBefore, dir]) fs.rmSync(d, {recursive: true, force: true});
      throw new EnvFailure(`${evaluator}: two calls in a row failed in the environment (${path.basename(failedBefore)}, ${e.packet}); neither has a status`);
    }
    failedBefore = failed ? dir : null;
    out.done++; st.status === 'valid' ? out.valid++ : out.notValid++;
  }
  return out;
}
const HEAD = {fable: path.resolve(X, '../prompts/common-head.txt'), codex: path.resolve(X, '../prompts/common-head-codex.txt')};

// side of a screen key <case>/<K-rN|B-rN>/original
const sideOf = (screen) => (screen.split('/')[1].startsWith('K-') ? 'K' : 'B');
// one round's answer of an evaluator as K/B/同等, or null (missing)
export function roundChoice(key, status) {
  if (!status || status.status !== 'valid') return null;
  const p = key.packets[status.packet];
  const c = status.answer?.choice;
  if (c === 'A') return sideOf(p.ids[p.task.A]);
  if (c === 'B') return sideOf(p.ids[p.task.B]);
  return c === '同等' ? '同等' : null;
}
export function verdictOf(r1, r2) {
  if (r1 === null || r2 === null) return null;
  return r1 === r2 ? r1 : '同等';
}
export function finalOf(fable, codex, delib = null) {
  if (fable === null || codex === null) return {result: '判断しない', by: 'missing'};
  if (fable === codex) return {result: fable, by: 'agreed'};
  if (!delib) return {result: null, by: 'needs-deliberation'};
  const [f, c] = [delib.fable, delib.codex];
  if (f && c && f === c) return {result: f, by: 'deliberation'};
  return {result: '判断しない', by: 'split'};
}

// records of run-eval: <runs>/<evaluator>/round<r>/P/<id>/status.json
function statusesBy(runs, evaluator) {
  const out = {};
  const root = path.join(runs, evaluator);
  if (!fs.existsSync(root)) return out;
  for (const r of fs.readdirSync(root).filter((x) => /^round\d+$/.test(x))) {
    const d = path.join(root, r, 'P');
    if (!fs.existsSync(d)) continue;
    for (const c of fs.readdirSync(d)) { const f = path.join(d, c, 'status.json'); if (fs.existsSync(f)) { const s = readJson(f); out[s.packet] = s; } }
  }
  return out;
}

const AB = (side, p) => (side === '同等' ? '同等' : (sideOf(p.ids[p.task.A]) === side ? 'A' : 'B'));
export function deliberationPrompt(evaluator, own, other) {
  const head = fs.readFileSync(HEAD[evaluator], 'utf8').trim();
  const line = (x) => `- ${x.round}回目：${x.choice}${x.reason ? `（理由：${x.reason}）` : ''}`;
  return `${head}
work には次があります。
- BRIEF.md：依頼文（利用者・目的・必須情報）。
- TASK.json：比べる2つの画面のID（AとB）。
- shots/<ID>-narrow.png・shots/<ID>-wide.png：各側の縮めた表示と大きい表示の画像。

あなたはこの組（AとB）を、前に2回判断しました。もう一人の評価者も同じ組を2回判断しました。2回目は左右を入れ替えて見せましたが、下ではどの判断もこのworkのAとBの表記に直してあります（理由の文の中の「A」「B」は、その回に見た表記のままです）。

あなたの判断：
${own.map(line).join('\n')}

もう一人の評価者の判断：
${other.map(line).join('\n')}

手順：
1. BRIEF.mdを読み、AとBの両方の画像をもう一度実際に見る。
2. もう一人の評価者の理由を検討し、「依頼の利用者・目的に、どちらが合っているか」という1つの基準で、最終の判断をAかBか同等で選ぶ。相手に合わせる必要はなく、画像と依頼から根拠のある方を選ぶ。
3. 画面がどの条件・方法で作られたかを推測しようとしない。IDとA・Bの割当ては無作為で、意味を持たない。

出力：最後に、次の形のJSONだけを1つのcode blockで出す。
{"choice": "A" または "B" または "同等", "reason": "300字以内の理由"}
画像を見られなかった画面があれば、JSONの前にその旨とIDを書く。`;
}

export function run({cfg, key, packets, runs, out, capUsd, dryRun = false, spawn = spawnSync, evaluators = ['fable', 'codex'], fableHome = null, tokenFile = null, noNewCalls = false}) {
  if (fs.existsSync(path.join(out, 'result.json'))) throw new Error(`refused: ${out}/result.json exists`);
  if (!dryRun && process.env.ASC1835_ALLOW_PAID !== '1') throw new Error('paid run refused: set ASC1835_ALLOW_PAID=1 (or --dry-run)');
  if (!dryRun && !(capUsd > 0 && capUsd <= cfg.budget.capUsd)) throw new Error(`--cap-usd is required for a paid run, above 0 and at most ${cfg.budget.capUsd} (budget.capUsd)`);
  if (!dryRun && evaluators.includes('fable') && !(fableHome && tokenFile)) throw new Error('a paid Fable call needs --fable-home and --token-file');
  fs.mkdirSync(out, {recursive: true});
  const ledgerFile = path.join(out, 'ledger.jsonl');
  const prior = spentUsd(readLedger(path.join(runs, 'ledger.jsonl')), 'fable');
  const spent = () => prior + spentUsd(readLedger(ledgerFile), 'fable');
  const st = {fable: statusesBy(runs, 'fable'), codex: statusesBy(runs, 'codex')};
  const items = key.items.filter((i) => i.layer === 3 && !i.excluded);
  const rows = [];
  const failedBefore = {fable: null, codex: null};
  for (const it of items) {
    const pk = Object.entries(key.packets).filter(([, p]) => p.method === 'P' && p.item === it.id).sort((a, b) => a[1].round - b[1].round);
    const r1 = pk.find(([, p]) => p.round === 1), r2 = pk.find(([, p]) => p.round === 2);
    const ans = (ev) => [r1, r2].map((x) => (x ? {packet: x[0], round: x[1].round, status: st[ev][x[0]] ?? null} : null));
    const v = {};
    for (const ev of ['fable', 'codex']) {
      const [a1, a2] = ans(ev);
      const c1 = a1 && roundChoice(key, a1.status), c2 = a2 && roundChoice(key, a2.status);
      v[ev] = {rounds: [c1 ?? null, c2 ?? null], verdict: verdictOf(c1 ?? null, c2 ?? null), reasons: [a1?.status?.answer?.reason ?? null, a2?.status?.answer?.reason ?? null]};
    }
    let f = finalOf(v.fable.verdict, v.codex.verdict);
    let delib = null;
    if (f.by === 'needs-deliberation') {
      delib = {};
      const p1 = key.packets[r1[0]];
      for (const ev of ['fable', 'codex']) {
        const other = ev === 'fable' ? 'codex' : 'fable';
        const view = (e) => v[e].rounds.map((c, i) => ({round: i + 1, choice: c === null ? '回答なし' : AB(c, p1), reason: v[e].reasons[i]}));
        // review H-1: the directory (and so the cwd an evaluator is told) is named by the blind round-1 packet id
        const dir = path.join(out, ev, r1[0]);
        const statusFile = path.join(dir, 'status.json');
        if (fs.existsSync(statusFile)) { const s = readJson(statusFile); delib[ev] = s.side; continue; }
        if (!evaluators.includes(ev)) { delib[ev] = undefined; continue; }
        // review L-e: the run that writes the result after the summary's commit makes no new call
        if (noNewCalls) throw new Error(`--no-new-calls: ${ev} has no deliberation record for ${r1[0]}`);
        const cwd = path.join(dir, 'work');
        fs.mkdirSync(cwd, {recursive: true});
        fs.cpSync(path.join(packets, `round${p1.round}`, r1[0]), cwd, {recursive: true});
        const prompt = deliberationPrompt(ev, view(ev), view(other));
        fs.writeFileSync(path.join(dir, 'prompt.txt'), prompt);
        let budgetUsd = null;
        if (ev === 'fable') {
          const left = capUsd - spent();
          if (!dryRun && left <= 0.01) { fs.writeFileSync(statusFile, JSON.stringify({status: 'stopped', reason: 'budget', side: null, packet: r1[0]})); delib[ev] = null; continue; }
          budgetUsd = Math.min(cfg.limits.fable.P.maxBudgetUsd, dryRun ? cfg.limits.fable.P.maxBudgetUsd : left);
        }
        const args = ev === 'fable' ? fableArgs({prompt, cfg, method: 'P', budgetUsd}) : codexArgs({prompt, cfg, cwd});
        const lim = cfg.limits[ev].P;
        let stdout = '', stderr = '', exit = 0, timedOut = false;
        if (dryRun) stdout = ev === 'fable' ? JSON.stringify({type: 'result', result: '```json\n{"choice":"同等","reason":"dry"}\n```', total_cost_usd: 0}) : '';
        else {
          const env = ev === 'fable' ? fableEnv({home: path.join(fableHome, 'delib'), tokenFile, maxOutputTokens: lim.maxOutputTokens}) : process.env;
          const r = spawn(cfg.evaluators[ev].command, args, {cwd, env, input: '', encoding: 'utf8', timeout: lim.timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024});
          stdout = r.stdout ?? ''; stderr = r.stderr ?? ''; exit = r.status; timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGTERM';
        }
        fs.writeFileSync(path.join(dir, 'stdout.txt'), stdout);
        if (stderr) fs.writeFileSync(path.join(dir, 'stderr.txt'), stderr);
        const p = ev === 'fable' ? parseFable(stdout) : parseCodex(stdout, cwd);
        const parsed = extractJson(p.text);
        let reason = null;
        if (ev === 'fable' && p.hasResult && !dryRun) reason = checkImagesRead({toolCalls: p.toolCalls, images: listPngs(cwd), cwd}).reason;
        if (ev === 'codex' && p.isolation?.reason) reason = p.isolation.reason;
        if (ev === 'codex' && !reason && !dryRun) { const iv = checkCodexImagesViewed({stderr, text: p.text}); if (iv) reason = 'images-not-viewed'; }
        // review L-5: a timeout or a non-zero exit is a failed call even when an answer was printed
        const problem = (timedOut ? 'timeout' : exit !== 0 ? `exit ${exit}` : null) ?? p.error ?? reason ?? validate('P', parsed, p1.task, cfg);
        if (problem && usageLimitedText(errorText(ev, stdout, stderr))) {
          fs.appendFileSync(ledgerFile, JSON.stringify({type: 'call', evaluator: ev, item: it.id, chargedUsd: ev === 'fable' ? (p.usd ?? budgetUsd ?? 0) : 0, usd: p.usd ?? null, problem: 'usage-limit', at: new Date().toISOString()}) + '\n');
          throw new UsageLimit(`usage limit reported by ${ev} in the deliberation of ${it.id}; no status recorded`);
        }
        const side = problem ? null : parsed.choice === '同等' ? '同等' : sideOf(p1.ids[p1.task[parsed.choice]]);
        fs.appendFileSync(ledgerFile, JSON.stringify({type: 'call', evaluator: ev, item: it.id, chargedUsd: ev === 'fable' ? (p.usd ?? budgetUsd ?? 0) : 0, usd: p.usd ?? null, tokens: p.tokens ?? null, problem, at: new Date().toISOString()}) + '\n');
        fs.writeFileSync(statusFile, JSON.stringify({status: problem ? 'invalid' : 'valid', problem, side, answer: parsed ?? null, packet: r1[0], stdoutSha256: sha(stdout)}, null, 1));
        delib[ev] = side;
        // review M-a: the same stop on two environment failures in a row as round 1
        const failed = !dryRun && !!problem && envFailed(ev, {stdout, exit, timedOut});
        if (failed && failedBefore[ev]) {
          for (const f of [failedBefore[ev], statusFile]) fs.rmSync(f, {force: true});
          throw new EnvFailure(`${ev}: two deliberation calls in a row failed in the environment; neither has a status`);
        }
        failedBefore[ev] = failed ? statusFile : null;
      }
      f = finalOf(v.fable.verdict, v.codex.verdict, delib);
    }
    if (delib && Object.values(delib).includes(undefined)) continue;
    rows.push({item: it.id, case: it.case, K: it.first, B: it.second, fable: v.fable, codex: v.codex, deliberation: delib, result: f.result, by: f.by});
  }
  if (!(evaluators.includes('fable') && evaluators.includes('codex'))) return {partial: true, evaluators, fableSpentUsd: +spent().toFixed(4)};
  // owner-style answers for tools/eval.mjs verdict: A is the K screen, B the B screen
  const answers = {schema: 'asc-1891-layer3-deliberation/v1', answers: {}, flags: {}}, okey = {schema: 'asc-1891-layer3-key/v1', pairs: {}};
  for (const r of rows) {
    okey.pairs[r.item] = {item: r.item, A: r.K, B: r.B};
    answers.answers[r.item] = r.result === 'K' ? 'A' : r.result === 'B' ? 'B' : r.result === '同等' ? '同等' : '判断しない';
  }
  const result = {schema: 'asc-1891-layer3-result/v1', fableSpentUsd: +spent().toFixed(4), priorFableUsd: +prior.toFixed(4), rows,
    counts: rows.reduce((o, r) => { o[r.by] = (o[r.by] ?? 0) + 1; return o; }, {})};
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1) + '\n');
  fs.writeFileSync(path.join(out, 'answers.json'), JSON.stringify(answers, null, 1) + '\n');
  fs.writeFileSync(path.join(out, 'key.json'), JSON.stringify(okey, null, 1) + '\n');
  return result;
}

// The blind summary (committed before the key): per P packet each evaluator's answer in that packet's A/B, and per
// deliberated pair (named by its round-1 packet) each evaluator's answer in that packet's A/B. No screen, item or condition.
const cut = (x) => (typeof x === 'string' ? x.slice(0, 240) : null);
// review M-4: the summary also holds the sha256 and the call counts of both ledgers and the sha256 of every attempt's output,
// so a call made again after the commit shows as a different ledger. keySha256 is of the key file's bytes (review L-7).
const ledgerInfo = (f) => (fs.existsSync(f) ? {sha256: sha(fs.readFileSync(f)), calls: readLedger(f).filter((l) => l.type === 'call').length} : null);
export function summary({keyFile, runs, out}) {
  const packets = {};
  for (const ev of ['fable', 'codex']) for (const [pk, s] of Object.entries(statusesBy(runs, ev))) {
    const last = s.attempts?.at(-1);
    const d = path.join(runs, ev, `round${s.round}`, 'P', pk);
    const outs = (s.attempts ?? []).map((a) => { const f = path.join(d, `attempt-${a.attempt}.stdout`); return fs.existsSync(f) ? sha(fs.readFileSync(f)) : null; });
    (packets[pk] ??= {round: s.round})[ev] = {choice: s.status === 'valid' ? s.answer.choice : null, missingReason: s.missingReason ?? null, reason: cut(s.answer?.reason), usd: last?.usd ?? null, attempts: s.attempts?.length ?? 0, stdoutSha256: outs};
  }
  const delib = {};
  for (const ev of ['fable', 'codex']) {
    const d = path.join(out, ev);
    if (!fs.existsSync(d)) continue;
    for (const c of fs.readdirSync(d)) {
      const f = path.join(d, c, 'status.json');
      if (!fs.existsSync(f)) continue;
      const s = readJson(f);
      (delib[s.packet] ??= {})[ev] = {choice: s.status === 'valid' ? s.answer.choice : null, problem: s.problem ?? null, reason: cut(s.answer?.reason), stdoutSha256: s.stdoutSha256 ?? null};
    }
  }
  return {schema: 'asc-1891-layer3-judges/v1', note: 'Blind: packet ids and each packet\'s A/B only (the key maps them later). Reasons cut at 240 characters.', keySha256: sha(fs.readFileSync(keyFile)),
    ledgers: {round1: ledgerInfo(path.join(runs, 'ledger.jsonl')), deliberation: ledgerInfo(path.join(out, 'ledger.jsonl'))}, packets, deliberation: delib};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const mode = ['preflight', 'round1', 'round1-worker', 'summary', 'deliberate'].includes(a[0]) ? a[0] : 'deliberate';
  const fableHome = opt('--fable-home') ? path.resolve(opt('--fable-home')) : null, tokenFile = opt('--token-file') ? path.resolve(opt('--token-file')) : null;
  try {
    if (mode === 'preflight') {
      console.log(JSON.stringify(preflight({cfg: readJson(path.resolve(opt('--config'))), runs: path.resolve(opt('--runs')), fableHome, tokenFile})));
    } else if (mode === 'round1') {
      // the parent: writes the ledger header once, then N worker processes; exit 5 when a worker met a usage limit
      const runs = path.resolve(opt('--runs')), n = Number(opt('--workers') ?? 1), lf = path.join(runs, 'ledger.jsonl');
      fs.mkdirSync(runs, {recursive: true});
      const cfg = readJson(path.resolve(opt('--config')));
      if (!readLedger(lf).some((l) => l.type === 'header')) fs.appendFileSync(lf, JSON.stringify({type: 'header', dryRun: a.includes('--dry-run'), capUsd: cfg.budget.capUsd, at: new Date().toISOString()}) + '\n');
      const codes = await Promise.all([...Array(n).keys()].map((i) => new Promise((res) => {
        const c = spawnAsync(process.execPath, [fileURLToPath(import.meta.url), 'round1-worker', ...a.slice(1), '--worker', `${i}/${n}`], {stdio: 'inherit'});
        c.on('exit', (code) => res(code));
      })));
      console.log(JSON.stringify({workers: n, exitCodes: codes}));
      process.exit(codes.includes(5) ? 5 : codes.includes(6) ? 6 : codes.some((x) => x !== 0) ? 1 : 0);
    } else if (mode === 'round1-worker') {
      const [i, n] = opt('--worker').split('/').map(Number);
      const r = round1({cfg: readJson(path.resolve(opt('--config'))), packets: path.resolve(opt('--packets')), runs: path.resolve(opt('--runs')), evaluator: opt('--evaluator'),
        worker: [i, n], retries: Number(opt('--retries') ?? 0), fableHome, tokenFile, dryRun: a.includes('--dry-run')});
      console.log(JSON.stringify(r));
    } else if (mode === 'summary') {
      const s = summary({keyFile: path.resolve(opt('--key')), runs: path.resolve(opt('--runs')), out: path.resolve(opt('--out'))});
      fs.writeFileSync(path.resolve(opt('--write')), JSON.stringify(s, null, 1) + '\n');
      console.log(JSON.stringify({packets: Object.keys(s.packets).length, deliberated: Object.keys(s.deliberation).length}));
    } else {
      const r = run({cfg: readJson(path.resolve(opt('--config'))), key: readJson(path.resolve(opt('--key'))), packets: path.resolve(opt('--packets')), runs: path.resolve(opt('--runs')),
        out: path.resolve(opt('--out')), capUsd: opt('--cap-usd') ? Number(opt('--cap-usd')) : null, dryRun: a.includes('--dry-run'),
        evaluators: opt('--evaluators') ? opt('--evaluators').split(',') : ['fable', 'codex'], fableHome, tokenFile, noNewCalls: a.includes('--no-new-calls')});
      console.log(JSON.stringify(r.partial ? r : {counts: r.counts, fableSpentUsd: r.fableSpentUsd}));
    }
  } catch (e) { console.error(`stopped: ${e.message}`); process.exit(e.code === 5 || e.code === 6 ? e.code : 1); }
}
