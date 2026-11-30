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
// Usage: node deliberate.mjs --config <eval-l3.json> --key <make-packets key.json> --packets <packets dir> --runs <run-eval runs>
//          --out <new dir> [--cap-usd X] [--dry-run]
// A paid run needs ASC1835_ALLOW_PAID=1; Fable's cost counts against --cap-usd together with the round-1 Fable spend of
// <runs>/ledger.jsonl. The credential of Fable is the environment's (CLAUDE_CODE_OAUTH_TOKEN), never printed.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const X = path.resolve(here, '../../1835-design-eval-layers/harness');
const {fableArgs, codexArgs, parseFable, parseCodex, checkImagesRead, checkCodexImagesViewed, listPngs, readLedger, spentUsd, validate} = await import(path.join(X, 'run-eval.mjs'));
const {extractJson} = await import(path.join(X, 'eval-common.mjs'));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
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

export function run({cfg, key, packets, runs, out, capUsd, dryRun = false, spawn = spawnSync}) {
  if (fs.existsSync(path.join(out, 'result.json'))) throw new Error(`refused: ${out}/result.json exists`);
  if (!dryRun && process.env.ASC1835_ALLOW_PAID !== '1') throw new Error('paid run refused: set ASC1835_ALLOW_PAID=1 (or --dry-run)');
  if (!dryRun && !(capUsd > 0)) throw new Error('--cap-usd is required for a paid run');
  fs.mkdirSync(out, {recursive: true});
  const ledgerFile = path.join(out, 'ledger.jsonl');
  const prior = spentUsd(readLedger(path.join(runs, 'ledger.jsonl')), 'fable');
  const spent = () => prior + spentUsd(readLedger(ledgerFile), 'fable');
  const st = {fable: statusesBy(runs, 'fable'), codex: statusesBy(runs, 'codex')};
  const items = key.items.filter((i) => i.layer === 3 && !i.excluded);
  const rows = [];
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
        const dir = path.join(out, ev, it.id.replace(/[^\w.-]/g, '_'));
        const statusFile = path.join(dir, 'status.json');
        if (fs.existsSync(statusFile)) { const s = readJson(statusFile); delib[ev] = s.side; continue; }
        const cwd = path.join(dir, 'work');
        fs.mkdirSync(cwd, {recursive: true});
        fs.cpSync(path.join(packets, `round${p1.round}`, r1[0]), cwd, {recursive: true});
        const prompt = deliberationPrompt(ev, view(ev), view(other));
        fs.writeFileSync(path.join(dir, 'prompt.txt'), prompt);
        let budgetUsd = null;
        if (ev === 'fable') {
          const left = capUsd - spent();
          if (!dryRun && left <= 0.01) { fs.writeFileSync(statusFile, JSON.stringify({status: 'stopped', reason: 'budget', side: null})); delib[ev] = null; continue; }
          budgetUsd = Math.min(cfg.limits.fable.P.maxBudgetUsd, dryRun ? cfg.limits.fable.P.maxBudgetUsd : left);
        }
        const args = ev === 'fable' ? fableArgs({prompt, cfg, method: 'P', budgetUsd}) : codexArgs({prompt, cfg, cwd});
        const lim = cfg.limits[ev].P;
        let stdout = '', stderr = '';
        if (dryRun) stdout = ev === 'fable' ? JSON.stringify({type: 'result', result: '```json\n{"choice":"同等","reason":"dry"}\n```', total_cost_usd: 0}) : '';
        else { const r = spawn(cfg.evaluators[ev].command, args, {cwd, env: process.env, input: '', encoding: 'utf8', timeout: lim.timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024}); stdout = r.stdout ?? ''; stderr = r.stderr ?? ''; }
        fs.writeFileSync(path.join(dir, 'stdout.txt'), stdout);
        if (stderr) fs.writeFileSync(path.join(dir, 'stderr.txt'), stderr);
        const p = ev === 'fable' ? parseFable(stdout) : parseCodex(stdout, cwd);
        const parsed = extractJson(p.text);
        let reason = null;
        if (ev === 'fable' && p.hasResult && !dryRun) reason = checkImagesRead({toolCalls: p.toolCalls, images: listPngs(cwd), cwd}).reason;
        if (ev === 'codex' && p.isolation?.reason) reason = p.isolation.reason;
        if (ev === 'codex' && !reason && !dryRun) { const iv = checkCodexImagesViewed({stderr, text: p.text}); if (iv) reason = 'images-not-viewed'; }
        const problem = p.error ?? reason ?? validate('P', parsed, p1.task, cfg);
        const side = problem ? null : parsed.choice === '同等' ? '同等' : sideOf(p1.ids[p1.task[parsed.choice]]);
        fs.appendFileSync(ledgerFile, JSON.stringify({type: 'call', evaluator: ev, item: it.id, chargedUsd: ev === 'fable' ? (p.usd ?? budgetUsd ?? 0) : 0, usd: p.usd ?? null, tokens: p.tokens ?? null, problem, at: new Date().toISOString()}) + '\n');
        fs.writeFileSync(statusFile, JSON.stringify({status: problem ? 'invalid' : 'valid', problem, side, answer: parsed ?? null}, null, 1));
        delib[ev] = side;
      }
      f = finalOf(v.fable.verdict, v.codex.verdict, delib);
    }
    rows.push({item: it.id, case: it.case, K: it.first, B: it.second, fable: v.fable, codex: v.codex, deliberation: delib, result: f.result, by: f.by});
  }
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const r = run({cfg: readJson(path.resolve(opt('--config'))), key: readJson(path.resolve(opt('--key'))), packets: path.resolve(opt('--packets')), runs: path.resolve(opt('--runs')),
    out: path.resolve(opt('--out')), capUsd: opt('--cap-usd') ? Number(opt('--cap-usd')) : null, dryRun: a.includes('--dry-run')});
  console.log(JSON.stringify({counts: r.counts, fableSpentUsd: r.fableSpentUsd}));
}
