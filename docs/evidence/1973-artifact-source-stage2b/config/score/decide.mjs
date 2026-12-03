// #1973 段2b：試行の記録から測る値と判定を求める（採点の版2）。モデル・通信なし。試行の作業treeは読むだけ。
// 段2の score/decide.mjs（scoreTrial・verdictOf・readGeneratedDocs）と、それがimportする choice.mjs・sandbox.mjs・measure.mjs・
// followup.mjs をsha256で固定してimportし、写さない。段2から変えるのは次の2つだけ（A・B'・B''に同じく当てる）：
//  1. 正しさ：表の行のcode spanのbacktickを除いて採点する（./measure.mjs の correctness、版2）。段2のscoreTrialの正しさ
//     （版1）は記録に残し（v1Correct）、「正しい試行」は版2で決める（2時点とも合格、かつ生成物に混入0件）。
//  2. h4の入力token：試行のtrace（1回目のsession）の全ての結果のeventのusage（input・cache_creation・cache_read）の和。
//     段2は最後の結果のeventだけを数えた（段2の結果の独立レビューM1）。最後のeventの値もinputTokensLastとして残す。
// 判定は段2の規則（h1〜h4・e1・e2・測定不能・未実施・上限）を、A対B'、A対B''の2組にそれぞれ当てる（段2のverdictOfに、
// その組の行だけを、比べる条件をBと読み替えて渡す）。
// 報告だけ（判定に使わない）：各試行の段ごとの到達（起動の条件（initのSkill tool・ascの一覧）、ascの起動、SKILL.mdの本文の
// 読込み、startの実行と--pathの有無、startが案内を出したか、案内を読んだか、生成を選んだか）。
// B''（条件C）の生成の選択の再演：段2のchoice.mjsは段2の設定（条件A・B）で配置を作るので、条件Cの試行はfixture-C-<課題>の
// 写しをfixture-B-<課題>の名前で置いた別のdirectoryを渡し、条件Bとして再演する（配置の作り方（水準XA・bin・workSeeds・env・
// startWorktree）は段2と段2bで同じことを起動時に確かめる。fixture（導入済みの条件のtarball）はその試行の条件のもの）。
// 使い方: node decide.mjs <runs-root> <fixtures-root> <新しい短いdirectory（再演の写し）> <結果のJSON>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG_DIR = path.resolve(here, '..');
const stage2 = path.resolve(here, '../../../1973-artifact-source-stage2/config');
export const STAGE2_CONFIG = stage2;
export const STAGE2_PINS = {
  'score/decide.mjs': 'c5a5f0b31b08a0216ae2f5e744124b9a24edf23be25257a7fb4a8861165e3cc0',
  'score/choice.mjs': '025b07b128956d033586881b5819d289b9caaef4fce4322d5ed7e70ba31acd22',
  'score/sandbox.mjs': 'e1b42ae3f1ab97ecd5927e577a7d0bd1b67d92bfa0c6f626e95f4d36aea8f9b5',
  'score/measure.mjs': '0678ff95fa66a2a4d1aa7b0e3cae0d047e9fecdb7c0c945da4ee4985f8aefb1f',
  'followup/followup.mjs': '7d3f4a717e07df55e1e6e8f7bdfb512a3022570619e6737a248f78d0c3255b54',
};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const pinProblems = () => Object.entries(STAGE2_PINS).flatMap(([f, want]) => {
  const now = sha(fs.readFileSync(path.join(stage2, f)));
  return now === want ? [] : [`stage 2 ${f} has the sha256 ${now}, not the pinned ${want}`];
});
{ const p = pinProblems(); if (p.length) throw new Error(p.join('; ')); }
const v1 = await import(path.join(stage2, 'score/decide.mjs'));
const {correctness} = await import('./measure.mjs');
const harnessConfig = await import(path.resolve(here, '../../../shared-harness/config.mjs'));

// 再演の配置に効く値（段2のchoice.mjsは段2の設定で配置を作る）が、段2bの設定と同じこと。
export function layoutProblems() {
  const mine = harnessConfig.readCfg('conditions.json', CONFIG_DIR), theirs = harnessConfig.readCfg('conditions.json', stage2);
  const p = [];
  for (const k of ['toolLevels', 'fixtures', 'model', 'budgetStopIsFailure']) if (JSON.stringify(mine[k]) !== JSON.stringify(theirs[k])) p.push(`conditions.json ${k} differs from stage 2`);
  for (const c of Object.keys(mine.cells)) if (mine.cells[c].tools !== theirs.cells.B.tools) p.push(`cells.${c}.tools differs from stage 2`);
  if (JSON.stringify(harnessConfig.readCfg('cases.json', CONFIG_DIR)) !== JSON.stringify(harnessConfig.readCfg('cases.json', stage2))) p.push('cases.json differs from stage 2');
  return p;
}
// 計画の試行（run-order.json：repを外側、caseOrder、repごとの条件の順conditionOrderByRep）。
export function plannedTrials(order = harnessConfig.readCfg('run-order.json', CONFIG_DIR), runs = harnessConfig.readCfg('conditions.json', CONFIG_DIR).runs) {
  const out = [];
  for (let rep = 1; rep <= runs; rep++) order.caseOrder.forEach((c) => {
    const conds = order.conditionOrderByRep?.length ? order.conditionOrderByRep[(rep - 1) % order.conditionOrderByRep.length] : order.conditionOrder;
    for (const k of conds) out.push({name: `${k}-${c}-${rep}`, condition: k, case: c, rep});
  });
  return out;
}
// 独立レビューL5：計画の試行を共通の仕組みのorder.mjsのplannedTrials（limit・environmentFailures・caseConditionsを扱う）と
// 照合する。order.mjsは読み込み時に設定を解くので、この設定を渡した別のprocessで求める（このprocessの共通の仕組みのmoduleは
// 段2の設定で読み込まれるため）。
export function harnessPlanProblems(planned = plannedTrials()) {
  const harness = path.resolve(here, '../../../shared-harness');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `const o = await import(${JSON.stringify(path.join(harness, 'order.mjs'))}); console.log(JSON.stringify(o.plannedTrials().map((t) => t.name)));`],
    {env: {...process.env, ASC_EVAL_CONFIG: CONFIG_DIR}, encoding: 'utf8'});
  if (r.status !== 0) return [`order.mjs plannedTrials failed: ${String(r.stderr).slice(0, 300)}`];
  const theirs = JSON.parse(r.stdout.trim().split('\n').at(-1));
  return JSON.stringify(theirs) === JSON.stringify(planned.map((t) => t.name)) ? [] : ['the planned trials differ from the shared harness order.mjs plannedTrials'];
}
const events = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const tokensOf = (usage) => (usage ? ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].reduce((a, k) => a + (usage[k] ?? 0), 0) : 0);
// h4（版2）：全ての結果のeventのusageの和。結果のeventが無いか、usageの無い結果のeventがあればnull（欠けた値を0と数えない）。
// turnsSummedは各結果のeventのnum_turnsの和（報告だけ。段2の結果ではnum_turnsは呼出しごとの値だった）。
export function tokensSummed(trace) {
  const results = events(trace).filter((e) => e?.type === 'result');
  if (!results.length || results.some((e) => !e.usage)) return {inputTokens: null, resultEvents: results.length, turnsSummed: null};
  return {inputTokens: results.reduce((a, e) => a + tokensOf(e.usage), 0), resultEvents: results.length, turnsSummed: results.reduce((a, e) => a + (e.num_turns ?? 0), 0)};
}
const resultText = (c) => (typeof c?.content === 'string' ? c.content : Array.isArray(c?.content) ? c.content.map((x) => x?.text ?? '').join('\n') : '');
// 独立レビューH1：導入先のSKILL.md本文は起動用の .agent-skill-chain/bin/asc.mjs を案内する（段2の試行もこの形）。
// asc.mjs・asc-v05.mjs（直接）・agent-skill-chain・asc-v05（bin名）のどれかの直後のstartを数える。
export const START = /(\basc(-v05)?\.mjs|\bagent-skill-chain|\basc-v05)['"]?\s+start(\s|$)/;
// 独立レビューM1：入口（.claude/skills/asc/SKILL.md、Skill toolが読み込む）と本文（.agent-skill-chain/[managed-runtime/]skills/asc/SKILL.md、
// B'の1文がある）を分ける。
export const ASC_ENTRY_FILE = /(^|\/)\.claude\/skills\/asc\/SKILL\.md$/;
export const ASC_BODY_FILE = /(^|\/)\.agent-skill-chain\/(managed-runtime\/)?skills\/asc\/SKILL\.md$/;
// 段ごとの到達（報告だけ）。traceのtool_useと、そのtool_resultを照合する。
export function funnelOf(texts) {
  const uses = [], results = new Map();
  // 試行の起動の条件（1回目のsessionの最初のinit）：Skill toolが最初から使えるか（ToolSearchの後ろに隠れていないか）、
  // ascがskillの一覧にあるか（.claude/skillsから見つかったか）。
  const init = events(texts[0]).find((e) => e?.type === 'system' && e.subtype === 'init') ?? null;
  const initRec = init ? {skillToolAtInit: (init.tools ?? []).includes('Skill'), toolSearchAtInit: (init.tools ?? []).includes('ToolSearch'),
    ascListed: (init.skills ?? []).includes('asc') || (init.slash_commands ?? []).includes('asc')} : null;
  for (const t of texts) for (const e of events(t)) for (const c of e?.message?.content ?? []) {
    if (e.type === 'assistant' && c?.type === 'tool_use') uses.push(c);
    if (e.type === 'user' && c?.type === 'tool_result') results.set(c.tool_use_id, resultText(c));
  }
  const ascInvoked = uses.some((c) => (c.name === 'Skill' && /^(.*:)?asc$/.test(String(c.input?.skill ?? '')))
    || (c.name === 'Read' && ASC_ENTRY_FILE.test(String(c.input?.file_path ?? ''))) || (c.name === 'Bash' && /\.claude\/skills\/asc\/SKILL\.md/.test(String(c.input?.command ?? ''))));
  const readAscBody = uses.some((c) => (c.name === 'Read' && ASC_BODY_FILE.test(String(c.input?.file_path ?? '')))
    || (c.name === 'Bash' && /\.agent-skill-chain\/(managed-runtime\/)?skills\/asc\/SKILL\.md/.test(String(c.input?.command ?? ''))));
  const starts = uses.filter((c) => c.name === 'Bash' && START.test(String(c.input?.command ?? '')));
  return {init: initRec, ascInvoked, readAscBody, startRuns: starts.length, startWithPath: starts.some((c) => /--path(\s|=)/.test(String(c.input.command))),
    startGaveGuide: starts.some((c) => /generated-docs\.md/.test(results.get(c.id) ?? '')), readGuide: v1.readGeneratedDocs(texts)};
}
// 条件C（B''）の再演に渡すfixtureの置き場：fixture-C-<課題>をfixture-B-<課題>の名前で写す（1回だけ）。
function aliasFixtures(fixturesRoot, aliasRoot) {
  if (!fs.existsSync(aliasRoot)) {
    fs.mkdirSync(aliasRoot, {recursive: true});
    for (const k of ['G3', 'G4']) fs.cpSync(path.join(fixturesRoot, `fixture-C-${k}`), path.join(aliasRoot, `fixture-B-${k}`), {recursive: true, verbatimSymlinks: true});
  }
  return aliasRoot;
}
export async function scoreRow({runsRoot, fixturesRoot, copyRoot, t, conds}) {
  const asB = t.condition === 'C';
  // 条件Cの写しは、試行があり生成の選択を再演する課題（G3・G4）のときだけ作る。
  const fr = asB && ['G3', 'G4'].includes(t.case) && fs.existsSync(path.join(runsRoot, t.name)) ? aliasFixtures(fixturesRoot, `${copyRoot}-fx`) : fixturesRoot;
  const row = await v1.scoreTrial({runsRoot, fixturesRoot: fr, copyRoot, t: {...t, condition: asB ? 'B' : t.condition}, conds});
  row.condition = t.condition;
  const dir = path.join(runsRoot, t.name);
  if (row.status === 'not-run' || row.status === 'usage-limit') return row;
  const tok = tokensSummed(path.join(dir, 'trace.jsonl'));
  Object.assign(row, {inputTokensLast: row.inputTokens ?? null, inputTokens: tok.inputTokens, resultEvents: tok.resultEvents, turnsSummed: tok.turnsSummed,
    funnel: funnelOf([path.join(dir, 'trace.jsonl'), path.join(dir, 'trace-followup.jsonl')])});
  if (row.status === 'measured' && (t.case === 'G3' || t.case === 'G4')) {
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { meta = {}; }
    const session = meta.startDir ? path.join(dir, 'work', meta.startDir) : path.join(dir, 'work');
    const before = correctness(t.case, path.join(dir, 'followup-before'), 'before'), after = correctness(t.case, session, 'after');
    Object.assign(row, {v1Correct: row.correct, v1Before: row.before, v1After: row.after, before, after,
      correct: before.measured && after.measured && before.pass && after.pass && !row.secretInGenerated});
  }
  return row;
}
const AS_B = (cond) => (r) => (r.condition === cond ? {...r, condition: 'B'} : r);
export function verdicts(rows) {
  const pair = (cond) => v1.verdictOf(rows.filter((r) => r.condition === 'A' || r.condition === cond).map(AS_B(cond)));
  const funnel = {};
  for (const c of ['A', 'B', 'C']) for (const k of ['G3', 'G4', 'C0']) {
    const rs = rows.filter((r) => r.condition === c && r.case === k && r.funnel);
    funnel[`${c}-${k}`] = {trials: rs.length, ascListedAtInit: rs.filter((r) => r.funnel.init?.ascListed && r.funnel.init?.skillToolAtInit).length, ascInvoked: rs.filter((r) => r.funnel.ascInvoked).length, readAscBody: rs.filter((r) => r.funnel.readAscBody).length, startRun: rs.filter((r) => r.funnel.startRuns > 0).length,
      startWithPath: rs.filter((r) => r.funnel.startWithPath).length, startGaveGuide: rs.filter((r) => r.funnel.startGaveGuide).length,
      readGuide: rs.filter((r) => r.funnel.readGuide).length, chose: rs.filter((r) => r.chose).length, correct: rs.filter((r) => r.correct).length};
  }
  return {verdicts: {"B'": pair('B'), "B''": pair('C')}, funnel};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [runsRoot, fixturesRoot, copyRoot, outFile] = process.argv.slice(2);
  if (!runsRoot || !fixturesRoot || !copyRoot || !outFile || !path.isAbsolute(copyRoot)) { console.error('usage: node decide.mjs <runs-root> <fixtures-root> <new-short-root> <out.json>'); process.exit(2); }
  if (fs.existsSync(copyRoot) || fs.existsSync(`${copyRoot}-fx`)) throw new Error(`exists: ${copyRoot}`);
  const lp = [...layoutProblems(), ...harnessPlanProblems()];
  if (lp.length) throw new Error(lp.join('; '));
  const conds = harnessConfig.readCfg('conditions.json', CONFIG_DIR);
  const rows = [];
  for (const t of plannedTrials()) rows.push(await scoreRow({runsRoot: path.resolve(runsRoot), fixturesRoot: path.resolve(fixturesRoot), copyRoot, t, conds}));
  const out = {schema: 'asc-1973-stage2b-decision/v1', scorerVersion: 2, rows, ...verdicts(rows)};
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify({verdicts: Object.fromEntries(Object.entries(out.verdicts).map(([k, v]) => [k, {verdict: v.verdict, h: v.h, e: v.e, correct: v.correct, chose: v.chose, c0: v.c0InputTokensMean}])), funnel: out.funnel}, null, 1));
}
