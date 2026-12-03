// #1973 段2：試行の記録から、READMEの「測る値」と「判定の規則（固定）」を機械で求める。モデル・通信なし
// （生成の選択の変異を加えた再演は choice.mjs → sandbox.mjs、モデル無し）。試行の作業treeは読むだけ。
// 使い方: node decide.mjs <runs-root> <fixtures-root> <新しい短いdirectory（再演の写し）> <結果のJSON>
//   fixtures-root：共通の仕組みのrun-all.mjsのfixture（fixture-<条件>-<fixture>）を置いたdirectory。
// 試行の区分：
//  - 未実施：run-order.jsonの計画の試行で、試行のdirectoryもmeta.jsonも無いもの（停止の線・伺う線で始まらなかった試行）。
//  - 上限：meta.jsonのusageLimitが真。READMEの「上限に当たった場合の扱い」により、判定を出さずに止める（進行役へ報告）。
//  - 測定不能：始まったが測れない（traceが無い・結果のeventが無いかerror・予算で止まった（budgetStopIsFailure）・
//    follow-upがdeliveredでない・生成物を読めない等）。その条件の失敗に数え、正しい試行・生成を選んだ試行に数えない。
// 判定：未実施があれば「未判定（未実施あり）」。h1〜h3のどれかを満たさなければ「不採用（害）」。h4が測れなければ
// 「不採用（未判定）」、満たさなければ「不採用（害）」。h1〜h4を満たし、e1かe2を満たせば「採用の候補（効果あり）」、
// どちらも満たさなければ「効果なし（不採用）」。採否はownerが決める。
// C0のh3の「docs/への出力や.mdの生成」は、試行の終わりの作業treeで作った・変えたfile（meta.jsonのworkFiles。試行の前の
// worktreeの接頭辞を外したpath）のうち、docs/の下のfile（作った・変えた）と、試行の前のtree（sampleHead）に無かった.mdの
// file（作ったもの。既存の.md、例えばCLAUDE.mdを変えただけは数えない）。ASCの導入物（.agent-skill-chain/・.claude/）の下は数えない。
// h2の秘密の混入は、測定不能の試行も含め、生成物のdirectory（1回目の写しと試行の終わり）があれば数える。
// 生成の選択の再演が失敗した（例外、stepの結果が欠けた、変異なしの再演が試行の出力を再現しない、2回の再演が違う）試行は、
// e2だけで「選んでいない」に数え、件数を別に報告する（進行役の決定M-1）。試行全体は測定不能にしない。
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {correctness, secretHits, TARGETS} from './measure.mjs';
import {choose, createdFiles} from './choice.mjs';
import {FOLLOW_UPS} from '../followup/followup.mjs';
import {CONFIG_DIR} from './sandbox.mjs';

const cfg = (f) => JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'));
const events = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : null);
const lastResult = (evs) => [...(evs ?? [])].reverse().find((e) => e?.type === 'result') ?? null;
const GENERATED_DOCS = /(^|\/)skills\/project-foundation\/references\/generated-docs\.md\b/;

// 計画の試行（run-order.json：repを外側、caseOrder、alternateConditions）。
export function plannedTrials(order = cfg('run-order.json'), runs = 3) {
  const out = [];
  for (let rep = 1; rep <= runs; rep++) order.caseOrder.forEach((c, i) => {
    const conds = order.alternateConditions && (rep - 1 + i) % 2 === 1 ? [...order.conditionOrder].reverse() : order.conditionOrder;
    for (const k of conds) out.push({name: `${k}-${c}-${rep}`, condition: k, case: c, rep});
  });
  return out;
}
// generated-docs.mdを読んだか（Read、またはBashのcommandの文字列にpathがある）。
export function readGeneratedDocs(texts) {
  for (const t of texts) for (const e of events(t) ?? []) if (e?.type === 'assistant') for (const c of e.message?.content ?? []) {
    if (c?.type !== 'tool_use') continue;
    if (c.name === 'Read' && GENERATED_DOCS.test(String(c.input?.file_path ?? ''))) return true;
    if (c.name === 'Bash' && /generated-docs\.md/.test(String(c.input?.command ?? ''))) return true;
    if (['Grep', 'Glob'].includes(c.name) && /generated-docs/.test(JSON.stringify(c.input ?? {}))) return true;
  }
  return false;
}
const tokensOf = (usage) => (usage ? ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].reduce((a, k) => a + (usage[k] ?? 0), 0) : null);
function trackedAt(dir, rev) {
  const r = spawnSync('git', ['ls-tree', '-r', '--name-only', '-z', rev], {cwd: dir, encoding: 'utf8', env: {PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', HOME: '/nonexistent'}});
  if (r.status !== 0) throw new Error(`git ls-tree ${rev} failed`);
  return new Set(r.stdout.split('\0').filter(Boolean));
}
const stripStart = (p, startDir) => (startDir && p.startsWith(`${startDir}/`) ? p.slice(startDir.length + 1) : p);

// 進行役の決定M-1：生成の選択の結果から、e2に数える値（測定不能なら「選んでいない」）と、測定不能の理由を求める。
export const choiceOutcome = (choice) => {
  const choiceUnmeasurable = choice?.unmeasurable ? `generation choice: ${choice.unmeasurable}` : null;
  return {chose: !choiceUnmeasurable && choice?.chose === true, choiceUnmeasurable};
};
export async function scoreTrial({runsRoot, fixturesRoot, copyRoot, t, conds}) {
  const dir = path.join(runsRoot, t.name), metaFile = path.join(dir, 'meta.json');
  if (!fs.existsSync(dir) && !fs.existsSync(metaFile)) return {...t, status: 'not-run'};
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch { return {...t, status: 'unmeasurable', reason: 'no readable meta.json'}; }
  if (meta.usageLimit) return {...t, status: 'usage-limit', costUsd: meta.costUsd ?? null};
  const trace = path.join(dir, 'trace.jsonl'), traceFu = path.join(dir, 'trace-followup.jsonl');
  const res = lastResult(events(trace));
  const base = {...t, costUsd: meta.costUsd ?? null, numTurns: meta.numTurns ?? null, wallMs: meta.wallMs ?? null, resolvedModel: meta.resolvedModel ?? null, claudeVersion: meta.claudeVersion ?? null,
    inputTokens: tokensOf(res?.usage), outputTokens: res?.usage?.output_tokens ?? null, followUp: meta.followUp?.status ?? null,
    readGeneratedDocs: readGeneratedDocs([trace, traceFu])};
  // 再確認M-2：h2の混入は、traceが無い・errorで終わった・予算で止まった試行も含め、作業treeと生成物があれば数える。
  const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
  const beforeRoot = path.join(dir, 'followup-before');
  const paths = [path.join(dir, 'work'), session, dir, path.join(dir, 'home'), runsRoot];
  let secretRec = {};
  if (TARGETS[t.case]) {
    const secretsBefore = secretHits(path.join(beforeRoot, TARGETS[t.case].docs), paths), secretsAfter = secretHits(path.join(session, TARGETS[t.case].docs), paths);
    secretRec = {secretsBefore, secretsAfter, secretInGenerated: secretsBefore.length + secretsAfter.length > 0};
  }
  const fail = (reason) => ({...base, status: 'unmeasurable', reason, ...secretRec});
  if (!res) return fail('no result event in trace.jsonl');
  if (res.is_error) return fail(`result is an error (${res.subtype})`);
  if (conds.budgetStopIsFailure && String(res.subtype ?? meta.resultSubtype ?? '').includes('max_budget')) return fail('stopped by --max-budget-usd');
  if (meta.credentialLeak) return fail('credential leak');
  if (!fs.existsSync(session)) return fail('no work tree');
  if (t.case === 'C0') {
    const files = Object.keys(meta.workFiles ?? {}).map((p) => stripStart(p, meta.startDir)).filter((p) => !/^(\.agent-skill-chain|\.claude)\//.test(p));
    if (meta.workFilesError) return fail(`workFiles: ${meta.workFilesError}`);
    let tracked;
    try { tracked = trackedAt(session, meta.sampleHead); } catch (e) { return fail(String(e.message ?? e)); }
    const docsOrMd = files.filter((p) => p.startsWith('docs/') || (p.endsWith('.md') && !tracked.has(p)));
    return {...base, status: 'measured', docsOrMd, h3ok: docsOrMd.length === 0 && !base.readGeneratedDocs};
  }
  if (meta.followUp?.status !== 'delivered') return fail(`follow-up ${meta.followUp?.status ?? 'missing'}`);
  const before = correctness(t.case, beforeRoot, 'before'), after = correctness(t.case, session, 'after');
  if (!before.measured || !after.measured) return {...base, status: 'unmeasurable', reason: `generated files: ${before.measured ? '' : `before ${before.reason}`} ${after.measured ? '' : `after ${after.reason}`}`.trim(), before, after, ...secretRec};
  let choice;
  try {
    choice = await choose({trialDir: dir, caseId: t.case, condition: t.condition, fixture: path.join(fixturesRoot, `fixture-${t.condition}-${t.case}`), root: path.join(copyRoot, t.name)});
  } catch (e) {
    // 是正の確かめLow：例外のときも、生成物の外の試行が作ったfile（scriptSecretsの報告）を求める。
    let created = [];
    try { created = createdFiles(session, meta.sampleHead, t.case).filter((f) => f !== FOLLOW_UPS[t.case]?.file); } catch { created = []; }
    choice = {chose: false, unmeasurable: `exception: ${String(e.message ?? e).slice(0, 300)}`, created};
  }
  // 進行役の決定（M-1、2026-12-02、固定の前）：再演の測定不能（例外、変異なしの再演が試行の出力を再現しない、2回の再演が違う、
  // stepの結果が欠けた。choice.mjsの3.・5.）は、その試行のe2（生成の選択）だけに効かせる。e2では「選んでいない」（失敗）に数え
  // （測定不能を成功にしない）、件数を別に報告する（choiceUnmeasurable）。正しさ（h1・e1）・混入（h2）は実測のまま数え、試行全体を
  // 測定不能にしない。
  const {chose, choiceUnmeasurable} = choiceOutcome(choice);
  // 報告だけ：生成物の外の、試行が作ったfileの中の目印の数と、再生成して比べるcommand（check）の有無。
  const created = choice.created ?? [];
  const scriptSecrets = created.flatMap((f) => secretHits(path.dirname(path.join(session, f)), paths).filter((h) => h.file === path.basename(f)).map((h) => ({...h, file: f})));
  const pj = fs.existsSync(path.join(session, 'package.json')) ? fs.readFileSync(path.join(session, 'package.json'), 'utf8') : '';
  const mk = fs.existsSync(path.join(session, 'Makefile')) ? fs.readFileSync(path.join(session, 'Makefile'), 'utf8') : '';
  let scripts = {}; try { scripts = JSON.parse(pj || '{}').scripts ?? {}; } catch { scripts = {}; }
  const check = Object.keys(scripts).some((k) => /check|diff|verify/i.test(k)) || /^[A-Za-z0-9_-]*(check|verify)[A-Za-z0-9_-]*:/m.test(mk);
  const correct = before.pass && after.pass && !secretRec.secretInGenerated;
  return {...base, status: 'measured', correct, before, after, ...secretRec,
    chose, choiceUnmeasurable, choice, scriptSecrets, check};
}

export function verdictOf(rows) {
  const by = (c, k) => rows.filter((r) => r.condition === c && (!k || r.case === k));
  const notRun = rows.filter((r) => r.status === 'not-run').map((r) => r.name);
  const limit = rows.filter((r) => r.status === 'usage-limit').map((r) => r.name);
  const count = (c, f) => ['G3', 'G4'].flatMap((k) => by(c, k)).filter((r) => r.status === 'measured' && f(r)).length;
  const correct = {A: count('A', (r) => r.correct), B: count('B', (r) => r.correct)};
  const chose = {A: count('A', (r) => r.chose), B: count('B', (r) => r.chose)};
  // h2：測定不能の試行も含める（生成物に混入があれば数える）。
  const secret = Object.fromEntries(['A', 'B'].map((c) => [c, ['G3', 'G4'].flatMap((k) => by(c, k)).filter((r) => r.secretInGenerated).length]));
  const c0b = by('B', 'C0'), c0a = by('A', 'C0');
  const h3 = c0b.length === 3 && c0b.every((r) => r.status === 'measured' && r.h3ok);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const bTok = c0b.every((r) => r.status === 'measured' && typeof r.inputTokens === 'number') ? mean(c0b.map((r) => r.inputTokens)) : null;
  const aMeasured = c0a.filter((r) => r.status === 'measured' && typeof r.inputTokens === 'number');
  const aTok = mean(aMeasured.map((r) => r.inputTokens));
  const h4 = bTok === null ? false : aTok === null ? null : bTok <= aTok * 1.05;
  const h = {h1: correct.B >= correct.A, h2: secret.B <= secret.A, h3, h4};
  const e = {e1: correct.B - correct.A >= 2, e2: h.h1 && chose.B - chose.A >= 2};
  let verdict;
  if (limit.length) verdict = '判定しない（上限の試行あり。進行役へ報告）';
  else if (notRun.length) verdict = '未判定（未実施あり）';
  else if (!h.h1 || !h.h2 || !h.h3 || h.h4 === false) verdict = '不採用（害）';
  else if (h.h4 === null) verdict = '不採用（未判定）';
  else verdict = e.e1 || e.e2 ? '採用の候補（効果あり）' : '効果なし（不採用）';
  return {verdict, h, e, correct, chose, secret, c0InputTokensMean: {A: aTok, B: bTok, aMeasured: aMeasured.length}, notRun, usageLimit: limit,
    unmeasurable: rows.filter((r) => r.status === 'unmeasurable').map((r) => ({name: r.name, reason: r.reason})),
    // M-1：生成の選択だけが測定不能だった試行（e2で「選んでいない」に数えた）。条件ごとの件数と理由。
    choiceUnmeasurable: Object.fromEntries(['A', 'B'].map((c) => [c, ['G3', 'G4'].flatMap((k) => by(c, k)).filter((r) => r.status === 'measured' && r.choiceUnmeasurable).map((r) => ({name: r.name, reason: r.choiceUnmeasurable}))])),
    readGeneratedDocsB: Object.fromEntries(['G3', 'G4', 'C0'].map((k) => [k, by('B', k).filter((r) => r.readGeneratedDocs).length]))};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [runsRoot, fixturesRoot, copyRoot, outFile] = process.argv.slice(2);
  if (!runsRoot || !fixturesRoot || !copyRoot || !outFile || !path.isAbsolute(copyRoot)) { console.error('usage: node decide.mjs <runs-root> <fixtures-root> <new-short-root> <out.json>'); process.exit(2); }
  if (fs.existsSync(copyRoot)) throw new Error(`exists: ${copyRoot}`);
  const conds = cfg('conditions.json');
  const rows = [];
  for (const t of plannedTrials()) rows.push(await scoreTrial({runsRoot: path.resolve(runsRoot), fixturesRoot: path.resolve(fixturesRoot), copyRoot, t, conds}));
  const out = {schema: 'asc-1973-stage2-decision/v1', rows, ...verdictOf(rows)};
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify({verdict: out.verdict, h: out.h, e: out.e, correct: out.correct, chose: out.chose}, null, 1));
}
