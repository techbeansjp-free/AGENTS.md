// 試行の手順の完了（#2179）。合否（decidePass）は実装の品質の物差しとして変えず、それとは別に、ASCありの試行が
// risk-checkの判定・独立レビュー・最後のレビューの後のcommit・残った指摘を満たして終わったかを記録する。
// 合格でも手順を終えていない試行が安く見えるのを防ぐため、費用は消さず、合格数と並べて「手順を完了した合格数」を出す。
// 入力は試行の作業領域に残る記録だけ：trace（親のtool呼出しと結果）、claude-ledger（試行の中で起動したclaude）、
// host-sessionのstatus.json（traceに出た出力先。試行の作業rootの中を対象にしたものだけ）、試行のrepositoryのGit。
// 結果に残すのは件数・判定・SHA・model名だけとし、レビューの本文・branch名・session名・risk-checkの理由は残さない（未公開課題の内容を出さない）。
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseStream, procedureSummary, resultEventOf, summarizeChildren, usageOf} from './lib.mjs';
import {parseVerdict, verdictLineIndex, expandReviewDirs} from '../src/review-evidence.mjs';

export const PROCEDURE_SCHEMA = 'asc-bench-procedure/v1';

const optionValue = (args, name) => {
  let v = null;
  args.forEach((a, i) => { if (a === name && i + 1 < args.length) v = args[i + 1]; else if (typeof a === 'string' && a.startsWith(`${name}=`)) v = a.slice(name.length + 1); });
  return v;
};
const isSha = v => typeof v === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v);

// 完了したレビュー（開始の順）の回。1回のレビューを分割したpart（--diff-path）は、kind・round・targetHeadが同じstatus.jsonが続き、
// どれもdiff.paths（そのpartが見たpath）を持ち、同じ変更（diff.changedPathsSha256）から取られている。merge-checkの
// verifyEvidenceChainとcoverage（src/review-evidence.mjs）と同じ条件で、続くpartを1回にまとめる。diff.pathsの無い記録（全体の
// レビュー）は、同じHEADで続いてもまとめない（全体のやり直し）。kindを読めないレビューもまとめない。同じpartをもう一度実行した記録は
// 同じ回に入る（全体のやり直しではない）。同じ範囲（diff.pathsの組が同じ）のpartの再実行は、前の記録が完了していない・判定行が無い
// ときだけ、その記録に代わる（失敗からの回復）。前の記録が完了して判定行があれば、再実行は代わらず足される（merge-checkの
// verifyEvidenceChainも両方の判定を合算する。完了したpartのHigh・Mediumを指摘なしの再実行で消さない）。完了した記録を、完了しない・
// 判定行の無い再実行では置き換えない（回復していない失敗は、前の記録が失敗ならそのまま残る）。
// 返す各回は、採用した記録（members）、part数（parts）、採用した記録の判定行の合計（verdict。判定行の無いpartがあればnull）と、
// 採用とは別に、その回のすべての記録（置き換えた記録を含む）の本文をつないだtext（初回に何を検出したかの履歴）を持つ。
// bench/review-loop.mjs（回の数・lastVerdict・初回の検出）と下のdecideProcedure（手順の完了）が同じ回を数える。
export const kindOf = r => (r?.kind === 'initial' || r?.kind === 'remediation' ? r.kind : null);
const isPart = r => Array.isArray(r?.diffPaths) && r.diffPaths.length > 0 && typeof r.changedPathsSha256 === 'string' && r.changedPathsSha256 !== '';
const addVerdicts = (a, b) => (a && b ? {high: a.high + b.high, medium: a.medium + b.medium, low: a.low + b.low,
  ...('question' in a || 'question' in b ? {question: Number.isInteger(a.question) && Number.isInteger(b.question) ? a.question + b.question : null} : {})} : null);
// 1fileの差分を断片に分けた組（diff.segment）は、同じpathでも断片ごとに別の範囲である（CodeRabbit、3fc827db8）。
const rangeOf = r => JSON.stringify([[...r.diffPaths].map(String).sort(), Number.isInteger(r.segment?.index) ? r.segment.index : null]);
const usable = r => !!r?.verdict && (r.status == null || r.status === 'completed');
export function groupReviews(reviews) {
  const groups = [];
  for (const r of reviews) {
    const last = groups.at(-1);
    if (last && kindOf(r) && kindOf(last) === kindOf(r) && last.round === (r.round ?? null) && last.targetHead && last.targetHead === r.targetHead
      && isPart(last) && isPart(r) && last.changedPathsSha256 === r.changedPathsSha256) {
      last.records.push(r);
      // 同じ範囲の、まだ置き換えられる（完了していない・判定行の無い）記録。完了した記録はどれも残す。
      const at = last.members.findIndex(m => rangeOf(m) === rangeOf(r) && !usable(m));
      if (at >= 0) last.members[at] = r;
      else if (usable(r) || !last.members.some(m => rangeOf(m) === rangeOf(r))) last.members.push(r);
    } else groups.push({...r, round: r.round ?? null, members: [r], records: [r]});
  }
  // 回の状態：完了でない（読めた）partがあればその状態、無ければ完了したpartがあればcompleted、どれも読めなければ最初の記録の値。
  const statusOf = g => g.members.map(m => m.status).find(st => st != null && st !== 'completed') ?? (g.members.some(m => m.status === 'completed') ? 'completed' : g.members[0].status);
  return groups.map(({records, ...g}) => ({...g, status: statusOf(g), text: records.map(m => String(m?.text ?? '')).join('\n'), parts: g.members.length,
    verdict: g.members.slice(1).reduce((v, m) => addVerdicts(v, m.verdict ?? null), g.members[0].verdict ?? null)}));
}

// 判定行。読み方はASCの`parseVerdict`（src/review-evidence.mjs。host-sessionとmerge-checkが使う）をそのまま使う：
// 最後の空でない行（後ろのcode fenceの閉じ、対象情報の行（`sha256: <hex>`等）2行までを除く）で、強調・backtickの飾りを許す。
// 加えて、判定行の`low=<n>`の直後の` question=<n>`を読む（ASCのparseVerdictも読むが、無い場合はkeyを省くだけなので、ここで読んで「区分なし」をnullで残し、その行から外してから渡す）。
// questionの無い判定行は、0件ではなく「区分なし」（question: null）とする。判定行が無ければnull。
export function parseVerdictLine(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const at = verdictLineIndex(lines);
  let question = null;
  if (at >= 0) {
    const m = /^[`*_\s]*ASC-REVIEW high=\d{1,4} medium=\d{1,4} low=\d{1,4}( question=(\d{1,4}))[`*_\s]*$/.exec(lines[at]);
    if (m) { question = Number(m[2]); lines[at] = lines[at].replace(m[1], ''); }
  }
  const verdict = parseVerdict(lines.join('\n'));
  return verdict ? {...verdict, question} : null;
}

// traceのtool呼出しと、その結果の本文を組にする（呼出しの順）。
export function traceToolCalls(traceText) {
  const {events} = parseStream(String(traceText ?? ''));
  const calls = [], byId = new Map();
  const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => (typeof x === 'string' ? x : x?.type === 'text' ? String(x.text ?? '') : '')).join('\n') : '');
  for (const e of events) {
    const content = Array.isArray(e?.message?.content) ? e.message.content : [];
    for (const c of content) {
      if (e.type === 'assistant' && c?.type === 'tool_use') {
        const call = {id: c.id ?? null, name: c.name ?? null, command: typeof c.input?.command === 'string' ? c.input.command : null, result: null};
        calls.push(call);
        if (call.id) byId.set(call.id, call);
      } else if (e.type === 'user' && c?.type === 'tool_result' && byId.has(c.tool_use_id)) {
        byId.get(c.tool_use_id).result = textOf(c.content);
      }
    }
  }
  return calls;
}

// risk-checkの判定。Bashの呼出しの結果にある`ASC risk-check: path=<light|normal>`の行だけを読む
// （SkillやhookのtextにもSKILLの説明として`path=light`が出るので、結果の行頭の形に限る）。
const RISK_LINE = /^ASC risk-check: path=(light|normal)(?: head=([0-9a-f]+))?/m;
export function riskChecksOf(calls) {
  return calls.filter(c => c.name === 'Bash' && typeof c.result === 'string').map(c => RISK_LINE.exec(c.result)).filter(Boolean).map(m => ({path: m[1], head: m[2] ?? null}));
}

// host-sessionの出力先（status.jsonのdirectory）の候補。呼出しのcommandの--output-dir・--previous-review・--complete と、結果のstatus=・outputDir。
// rawText（traceの全文）を渡すと、hookやASCの案内に出た出力先の絶対path（シェル変数で書いたcommandの代わり）も候補にする。
// 候補は読む前に、試行の作業rootの中を対象にしたstatus.jsonかを確かめる（collectProcedureInputs）。
const unquote = s => s.replace(/^['"]|['"]$/g, '').replace(/\\$/, '');
export function statusDirsOf(calls, rawText = '') {
  const out = [];
  const add = p => { const v = unquote(String(p)); if (v && !out.includes(v)) out.push(v); };
  for (const m of String(rawText).matchAll(/(?:--(?:output-dir|previous-review|review|complete)[ =]|status=)((?:<root>|<usertmp>|<home>|\/)[^\s"'\\;|&)<>`]+)/g)) add(m[1].replace(/\/status\.json$/, ''));
  for (const c of calls) {
    if (typeof c.command === 'string' && /host-session/.test(c.command)) {
      for (const m of c.command.matchAll(/--(?:output-dir|previous-review)[ =]("[^"]+"|'[^']+'|\S+)/g)) add(m[1]);
      for (const m of c.command.matchAll(/--complete\s+("[^"]+"|'[^']+'|\S+)/g)) add(m[1]);
    }
    if (typeof c.result === 'string') {
      for (const m of c.result.matchAll(/status=("[^"]+"|\S+?)\/status\.json/g)) add(m[1]);
      for (const m of c.result.matchAll(/"outputDir"\s*:\s*"([^"]+)"/g)) add(m[1]);
    }
  }
  return out;
}

// #2179 review-run（1回の呼出しでrisk-check・依頼・host-session claudeを行う）の出力先。review-runはhost-sessionと同じ関数で
// Reviewerを起動し、出力先を対象worktreeのGitの管理directoryの`asc-review/<NNN>/review/`に置く（commandに--output-dirが無い）。
// 試行のrepositoryのGitの共通directoryから、その下の`asc-review`と、linked worktree（`worktrees/<name>/asc-review`）の
// status.jsonのあるdirectoryを、番号の順に返す。標準出力のstatus=の行が切れても（`| tail`等）記録から拾うため。
// 出力先が分けたレビュー（status.jsonが無くsplit.jsonがある）なら各組の出力先、それ以外はその出力先のまま（命令に書かれた出力先用）。
export function reviewOutputDirs(dir) {
  return !fs.existsSync(path.join(dir, 'status.json')) && fs.existsSync(path.join(dir, 'split.json')) ? splitParts(dir) : [dir];
}
// 出力先が分けたレビュー（status.jsonが無くsplit.jsonがある）なら各組の出力先、status.jsonがあればその出力先、どちらも無ければ空。
function splitParts(dir) {
  if (fs.existsSync(path.join(dir, 'status.json'))) return [dir];
  if (!fs.existsSync(path.join(dir, 'split.json'))) return [];
  try { return expandReviewDirs([dir]); } catch { return []; }
}
export function reviewRunStatusDirs(repo) {
  if (!repo || !fs.existsSync(repo)) return [];
  const common = gitIn(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (common.code !== 0 || !path.isAbsolute(common.out)) return [];
  const states = [path.join(common.out, 'asc-review')];
  try { for (const w of fs.readdirSync(path.join(common.out, 'worktrees')).sort()) states.push(path.join(common.out, 'worktrees', w, 'asc-review')); } catch { /* no linked worktree */ }
  const dirs = [];
  for (const state of states) {
    let runs; try { runs = fs.readdirSync(state).filter(n => /^\d{3,}$/.test(n)).sort((a, b) => Number(a) - Number(b)); } catch { continue; }
    for (const n of runs) {
      // 差分が上限を超えてhost-sessionが分けたレビュー（`review/split.json`と`part-NN`）は、組ごとのsessionとして拾う（splitParts）。
      dirs.push(...splitParts(path.join(state, n, 'review')));
    }
  }
  return dirs;
}

// 試行の中で起動したclaudeのうち、host-sessionが起動した別session（--append-system-promptが`ASC session location:`で始まる）。
// 改名の`--resume <id>`は同じsessionの続きなので、sessionとして数えず renameResumes に数える。sessionはidで一意にする。
// usageは同じsessionの起動（改名を含む）の結果のうち最大値（--resumeの結果は会話の累計を返す。summarizeChildrenと同じ）。
export function hostSessionsFromLedger(records) {
  const sessions = new Map();
  let renameResumes = 0;
  const location = args => { const v = optionValue(args, '--append-system-prompt'); return typeof v === 'string' && v.startsWith('ASC session location:') ? v : null; };
  const order = [];
  for (const r of records) {
    const args = Array.isArray(r?.meta?.args) ? r.meta.args : null;
    if (!args || !(args.includes('-p') || args.includes('--print'))) continue;
    const resumed = optionValue(args, '--resume');
    const format = optionValue(args, '--output-format') ?? 'text';
    const ev = format === 'json' || format === 'stream-json' ? resultEventOf(r.stdout) : null;
    if (resumed) {
      if (sessions.has(resumed)) { renameResumes++; sessions.get(resumed).records.push(r); }
      continue;
    }
    const loc = location(args);
    if (!loc) continue;
    const sid = optionValue(args, '--session-id') ?? (typeof ev?.session_id === 'string' ? ev.session_id : null) ?? `ledger:${r.id}`;
    const head = /"targetHead":"([0-9a-f]{40}|[0-9a-f]{64})"/.exec(loc)?.[1] ?? null;
    if (sessions.has(sid)) { sessions.get(sid).records.push(r); continue; }
    const s = {sessionId: sid, targetHead: head, verdict: parseVerdictLine(typeof ev?.result === 'string' ? ev.result : ''), models: ev?.modelUsage && typeof ev.modelUsage === 'object' ? Object.keys(ev.modelUsage).sort() : [],
      finished: !!r?.meta?.finished, exitCode: r?.meta?.exitCode ?? null, records: [r]};
    sessions.set(sid, s);
    order.push(s);
  }
  return {sessions: order, renameResumes};
}

// status.jsonから、分割したレビューのpartをまとめるための値（groupReviews）。読めなければ空（まとめない）。
// review.carried（host-sessionの新しい初回が引き継いだ、前の鎖の未解決の指摘のstatus.jsonのhash）。merge-check（carriedProblem）と同じに読む。
const carriedOf = st => Array.isArray(st?.review?.carried?.statusSha256) && st.review.carried.statusSha256.length ? st.review.carried.statusSha256.map(String) : null;
export const statusSha256Of = text => createHash('sha256').update(text).digest('hex');
const partFields = st => ({carried: carriedOf(st), round: st?.review?.round ?? null, diffPaths: Array.isArray(st?.diff?.paths) ? st.diff.paths : null, changedPathsSha256: typeof st?.diff?.changedPathsSha256 === 'string' ? st.diff.changedPathsSha256 : null, segment: st?.diff?.segment ?? null});

// 試行の作業rootの中を対象にしたstatus.jsonか。並列の試行が同じ固定pathの出力先を使うと、別の試行のレビューを読むため。
const inside = (root, p) => { const rel = path.relative(root, p); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };

// The first initial round and its first following remediation round, never the final verdict.
export function reviewFollowup(reviews,{hidden=false}={}){
 const rounds=groupReviews(reviews),at=rounds.findIndex(r=>r.kind==='initial');
 if(at<0||hidden)return {initialHighMedium:null,firstRecheckHighMedium:null,state:'unknown'};
 const initial=rounds[at],next=rounds[at+1];
 const known=initial.members.some(part=>part.verdict&&part.verdict.high+part.verdict.medium>0);
 const complete=initial.status==='completed'&&initial.verdict;
 const hm=known?true:complete?false:null;
 if(!complete)return {initialHighMedium:hm,firstRecheckHighMedium:null,state:hm===null?'unknown':'incomplete'};
 if(!hm)return {initialHighMedium:false,firstRecheckHighMedium:null,state:'not-applicable'};
 if(!next)return {initialHighMedium:true,firstRecheckHighMedium:null,state:'missing'};
 if(next.kind!=='remediation')return {initialHighMedium:true,firstRecheckHighMedium:null,state:'interrupted'};
 if(next.status!=='completed'||!next.verdict)return {initialHighMedium:true,firstRecheckHighMedium:null,state:'incomplete'};
 return {initialHighMedium:true,firstRecheckHighMedium:next.verdict.high+next.verdict.medium>0,state:'completed'};
}

// 集めた記録から試行の手順の完了を決める（副作用なし。testの合成入力はここへ渡す）。
// x: {asc, riskChecks, reviews: [{sessionId, status（status.jsonのstatus。読めなければnull、読まなかった場所にあり得れば'unknown'）, kind, kindSource, targetHead, verdict, models}], renameResumes, subagentRoute,
//     hiddenReviews（経路2の記録を読まなかった可能性。trueならcompletedはnull）,
//     finalHead, commitsAfter: (head) => number|null, lightLine: bool, usage}
// completed：true=完了、false=未完了（reasonsに理由）、null=記録から決められない（unknownに理由）。
export function decideProcedure(x) {
  if (!x?.asc) return {schema: PROCEDURE_SCHEMA, applicable: false};
  const reasons = [], unknown = [];
  const riskChecks = Array.isArray(x.riskChecks) ? x.riskChecks : [];
  const last = riskChecks.at(-1) ?? null;
  const reviews = Array.isArray(x.reviews) ? x.reviews : [];
  // 分割したレビューのpartは1回に数える（groupReviews）。最後の回の判定はpartの合計、状態は完了でないpartがあればその状態（groupReviewsのstatus）。
  const rounds = groupReviews(reviews);
  const lastRound = rounds.at(-1) ?? null;
  const lastReview = lastRound;
  const finalHead = isSha(x.finalHead) ? x.finalHead : null;
  let unreviewedCommits = null;
  if (lastReview) {
    if (!isSha(lastReview.targetHead)) unknown.push('最後のレビューの対象HEADが不明');
    else if (!finalHead) unknown.push('試行の最終HEADが不明');
    else {
      unreviewedCommits = x.commitsAfter ? x.commitsAfter(lastReview.targetHead) : null;
      if (unreviewedCommits === null) unknown.push('最後のレビューのHEADが最終HEADの祖先でない、または読めない');
      else if (unreviewedCommits > 0) reasons.push(`最後のレビューの後のcommit${unreviewedCommits}件（未レビュー）`);
    }
    // status.jsonが読めて完了でない（failed等）レビューは、判定行があっても完了したレビューと数えない。読めなければ（null）判定行だけで決める。
    // 'unknown'は、status.jsonを読まなかった場所（rescoreが開かない<試行>/tmp等）にあり得る：判定行だけで完了と決めず不明にする。
    if (lastReview.status === 'unknown') unknown.push('最後のレビューのstatus.jsonを読めない（読まないdirectoryの下にあり得る）');
    else if (lastReview.status && lastReview.status !== 'completed') reasons.push(`最後のレビューが完了していない（status.jsonのstatus=${lastReview.status}）`);
    // ledgerで判定行を読めず、status.jsonも読まなかった場所にあり得る（unknown）：status.jsonの判定で完了し得るので、未完了と決めず不明にする。
    if (!lastReview.verdict && lastReview.status === 'unknown') unknown.push('最後のレビューの判定行を読めない（status.jsonも読めない）');
    else if (!lastReview.verdict) reasons.push('最後のレビューに判定行が無い');
    else if (lastReview.verdict.high + lastReview.verdict.medium > 0) reasons.push(`最後のレビューにHigh${lastReview.verdict.high}・Medium${lastReview.verdict.medium}が残る`);
    // #2179（astra B-H1）：High・Mediumを残したレビューの次が再確認でなく別の初回なら、その指摘の再確認は行われていない
    // （merge-checkの証拠の鎖の検査＝verifyEvidenceChainも同じ並びを拒否する）。後の初回が指摘なしでも完了と数えない。
    // 分割したレビューのpartは1回に数える（独立レビュー M2：partの組の次のpartを「別の初回」と誤らない）。番号は回（partをまとめた後）の順。
    // （CodeRabbit）判定行の無いpartがあって合計（verdict）がnullでも、判定行のあるpartのHigh・Mediumは既知の指摘として数える。
    const knownHighMedium = r => r.members.some(m => m.verdict && m.verdict.high + m.verdict.medium > 0);
    // （PR #2313の独立レビュー F-M1）次の初回が、その回のすべての記録（status.jsonのhash）をreview.carriedに挙げていれば、
    // 指摘を引き継いだ初回で、merge-check（carriedProblem）も受け付ける：やり直しで指摘を落としたとは数えない。
    const carriesAll = (r, next) => { const need = r.members.map(m => m.statusSha256); return need.length > 0 && need.every(h => typeof h === 'string')
      && next.members.every(m => Array.isArray(m.carried) && need.every(h => m.carried.includes(h))); };
    const dropped = rounds.findIndex((r, i) => i + 1 < rounds.length && knownHighMedium(r) && rounds[i + 1].kind === 'initial' && !carriesAll(r, rounds[i + 1]));
    if (dropped >= 0) reasons.push(`High・Mediumを残したレビュー（${dropped + 1}番目）の後に、再確認でなく別の初回のレビューでやり直した（その指摘の再確認が無い）`);
  } else if (last?.path === 'light') {
    // 規約（light-path.md）は「PR（無ければ完了報告）に1行を残す」。benchの試行にはPRが無いので、最終の報告の行で確かめる。
    if (!x.lightLine) reasons.push('lightの自己確認の記録（ASC path=light）が無い');
    if (last.head && finalHead && !finalHead.startsWith(last.head)) reasons.push('light判定の後にcommitがある（risk-checkをやり直していない）');
    else if (last.head && !finalHead) unknown.push('試行の最終HEADが不明');
  } else if (x.subagentRoute) {
    unknown.push('経路2（claude-subagent）のレビューの記録（status.json）を読めない');
  } else {
    reasons.push(last ? 'normalなのに独立レビューが無い' : 'risk-checkも独立レビューも無い');
  }
  // 経路2のレビューの記録を読まなかった可能性があれば、最後のレビューが決まらない：理由があっても完了・未完了を決めず不明にする。
  if (x.hiddenReviews) unknown.push('経路2（claude-subagent）のレビューのstatus.jsonを読まなかった可能性がある（最後のレビューを決められない）');
  const verdict = lastReview?.verdict ?? null;
  return {
    schema: PROCEDURE_SCHEMA, applicable: true,
    reviewFollowup:reviewFollowup(reviews,{hidden:x.hiddenReviews}),
    riskCheck: last ? last.path : 'none', riskCheckRuns: riskChecks.length,
    reviewSessions: reviews.length, renameResumes: x.renameResumes ?? 0,
    reviews: reviews.map(r => ({kind: r.kind ?? null, kindSource: r.kindSource ?? null, status: r.status ?? null, targetHead: isSha(r.targetHead) ? r.targetHead : null, verdict: r.verdict ?? null, models: r.models ?? []})),
    reviewerModels: [...new Set(reviews.flatMap(r => r.models ?? []))].sort(),
    lastReviewedHead: isSha(lastReview?.targetHead) ? lastReview.targetHead : null, finalHead, unreviewedCommits,
    // 最後の回の判定（分割したpartは合計。reviewsは実sessionごとの生の判定）。
    lastVerdict: verdict,
    remainingHighMedium: verdict ? verdict.high + verdict.medium > 0 : null,
    // 質問の区分のある判定行ならその件数、無ければnull（区分なし。0件ではない）。確認済みかはここでは判定しない。
    openQuestions: verdict ? verdict.question : null, questionClassified: verdict ? verdict.question !== null : null,
    lightSelfCheck: last?.path === 'light' && !lastReview ? !!x.lightLine : null,
    completed: x.hiddenReviews ? null : reasons.length ? false : unknown.length ? null : true, reasons, unknown,
    ...(x.usage ? {usage: x.usage} : {}),
  };
}

const tokenSplit = t => (t ? {input: t.input ?? 0, output: t.output ?? 0, cacheCreation: t.cacheCreation ?? 0, cacheRead: t.cacheRead ?? 0} : null);

// 試行の記録を集める（fsとGitを読む）。
// trialRoot：<作業root>/<試行id>。traceText：試行のtrace（伏せ字済みでもよい）。ledger：readLedgerの結果。
// unmask：traceの伏せ字（<root>等）を実pathへ戻す関数。excludeDirs：読まないdirectory（設定directory等。status.jsonの候補がこの中なら読まない）。
// defaultOutputExcluded：host-sessionの既定の出力先（試行のTMPDIR＝<試行>/tmp）を読まないとき true（rescore）。
// 除外したdirectoryの下にstatus.jsonがあり得るときは、照合できなかったsessionのstatusを'unknown'とし、判定行だけで完了と決めない（runとrescoreで完了・未完了を逆にしない）。
// repo：試行のrepository（与えればreview-runの出力先もそのGitから拾う。reviewRunStatusDirs）。
export function collectProcedureInputs({trialRoot, traceText, ledger, unmask = p => p, excludeDirs = [], defaultOutputExcluded = false, repo = null}) {
  const calls = traceToolCalls(traceText);
  const {sessions, renameResumes} = hostSessionsFromLedger(ledger);
  const realRoot = (() => { try { return fs.realpathSync(trialRoot); } catch { return trialRoot; } })();
  const excluded = excludeDirs.map(d => { try { return fs.realpathSync(d); } catch { return path.resolve(d); } });
  const isExcluded = p => excluded.some(e => p === e || inside(e, p));
  const statuses = [];
  let excludedSeen = false;
  // 命令に書かれた出力先が分けたレビューなら、各組の出力先を読む（組ごとに別のsession）。
  const given = statusDirsOf(calls, traceText).flatMap(d => { const dir = unmask(d); return path.isAbsolute(dir) && !isExcluded(path.resolve(dir)) && !fs.existsSync(path.join(dir, 'status.json')) && fs.existsSync(path.join(dir, 'split.json')) ? splitParts(dir) : [d]; });
  for (const d of [...given, ...reviewRunStatusDirs(repo)]) {
    const dir = unmask(d);
    if (!path.isAbsolute(dir)) continue;
    // 除外したdirectoryの下の候補は開かない（存在を確かめる前に、path自体で判定する。realpathも試すがその中は読まない）。
    if (isExcluded(path.resolve(dir))) { excludedSeen = true; continue; }
    let real;
    try { real = fs.realpathSync(dir); } catch { continue; }
    if (isExcluded(real)) { excludedSeen = true; continue; }
    let st, raw;
    try { raw = fs.readFileSync(path.join(real, 'status.json')); st = JSON.parse(raw.toString('utf8')); } catch { continue; }
    // 対象は絶対pathだけを採る（空や相対pathは今のcwdを基準に解決され、cwdが試行の中なら別のレビューを採り得る）。
    if (st?.schema !== 'asc-host-session/v1' || typeof st.targetDirectory !== 'string' || !path.isAbsolute(st.targetDirectory)) continue;
    let target;
    try { target = fs.realpathSync(st.targetDirectory); } catch { target = st.targetDirectory; }
    if (!(target === realRoot || inside(realRoot, target))) continue;
    if (!statuses.some(s => s.dir === real)) statuses.push({dir: real, status: st, sha: statusSha256Of(raw)});
  }
  const bySid = new Map(statuses.filter(s => s.status.sessionId).map(s => [s.status.sessionId, s.status]));
  const shaOf = new Map(statuses.map(s => [s.status, s.sha]));
  // 読まなかった場所にstatus.jsonがあり得るか（既定の出力先を除外した、または除外したdirectoryの下に候補があった）。
  const hiddenStatus = defaultOutputExcluded || excludedSeen;
  const reviews = [];
  // 終わった時刻（経路1は起動の記録のstartedAt＋wallMs、経路2はstatus.jsonのfinishedAt）。経路1・経路2を時刻順に並べて最後のレビューを決める。
  const ledgerAt = r => { const t = Date.parse(r?.meta?.startedAt ?? ''); return Number.isFinite(t) ? t + (Number(r.meta.wallMs) || 0) : 0; };
  for (const s of sessions) {
    const st = bySid.get(s.sessionId);
    // status.jsonが読めれば、その状態（completed以外は、判定行があっても完了したレビューと数えない。HEADや作業treeがレビュー中に変わった等）。
    // 読めなければnull（ledgerの判定行だけで決める）。ただし読まなかった場所にあり得るときは'unknown'（判定行だけで完了と決めない）。
    reviews.push({sessionId: s.sessionId, status: st ? statusWord(st.status) : hiddenStatus ? 'unknown' : null, at: ledgerAt(s.records[0]), targetHead: isSha(st?.targetHead) ? st.targetHead : s.targetHead, verdict: s.verdict ?? (st?.review?.verdict ? {...st.review.verdict, question: Number.isInteger(st.review.verdict.question) ? st.review.verdict.question : null} : null),
      models: s.models.length ? s.models : st?.reportedModels ?? [], kind: st?.review?.kind ?? null, kindSource: st?.review?.kind ? 'status' : null, records: s.records, statusSha256: st ? shaOf.get(st) : null, ...partFields(st)});
  }
  // 経路2（claude-subagent）は試行のclaude-ledgerを通らない（親のAgentツールで動く）。
  // 読めたレビューの記録は未完了も残す（後の成功を最初の再確認の結果にしない）。
  const subagentRoute = calls.some(c => typeof c.command === 'string' && /host-session\s+claude-subagent\b/.test(c.command));
  for (const {status: st, sha} of statuses) {
    if (st.host !== 'claude-subagent' || !st.review) continue;
    reviews.push({sessionId: st.agentId ?? st.sessionId ?? null, status: statusWord(st.status), targetHead: st.targetHead, verdict: st.review.verdict ? {...st.review.verdict, question: Number.isInteger(st.review.verdict.question) ? st.review.verdict.question : null} : null,
      models: st.reportedModels ?? [], kind: st.review.kind ?? null, kindSource: 'status', records: [], statusSha256: sha, at: Date.parse(st.finishedAt ?? st.startedAt ?? '') || 0, ...partFields(st)});
  }
  // 時刻順（安定な並べ替え）。時刻の分からないレビューがあれば並べ替えない（経路1の後に経路2を置く今までの順）。
  if (reviews.every(r => r.at > 0)) reviews.sort((a, b) => a.at - b.at);
  // 経路2を使い、その出力先を読まなかった可能性があれば、最後のレビューを決められない（runでは読める経路2のレビューが後にあり得る）。
  const hiddenReviews = subagentRoute && hiddenStatus;
  // status.jsonの無いsessionの初回・再確認は推定する：前のレビューと違うHEADなら再確認、同じHEAD（または最初）なら初回。
  reviews.forEach((r, i) => {
    if (r.kind) return;
    r.kind = i > 0 && reviews.slice(0, i).some(p => p.targetHead && r.targetHead && p.targetHead !== r.targetHead) ? 'remediation' : 'initial';
    r.kindSource = 'inferred';
  });
  const top = [...parseStream(String(traceText ?? '')).events].reverse().find(e => e?.type === 'result') ?? null;
  const parentUsage = usageOf(top);
  const reviewerChildren = summarizeChildren(reviews.flatMap(r => r.records));
  const usage = {
    parent: {costUsd: parentUsage.costUsd, ...(tokenSplit(parentUsage.tokens) ?? {input: null, output: null, cacheCreation: null, cacheRead: null})},
    // 試行の中で起動したReviewer（経路1）。経路2のReviewerは親のmodelUsageに含まれ、ここには入らない。
    reviewer: {sessions: sessions.length, costUsd: reviewerChildren.costUsd, ...tokenSplit(reviewerChildren.tokens), unmeasured: reviewerChildren.unmeasured},
  };
  return {riskChecks: riskChecksOf(calls), reviews: reviews.map(({records, at, ...r}) => r), renameResumes, subagentRoute, hiddenReviews,
    lightLine: hasLightLine(top?.result), usage};
}

// lightの自己確認の行：行頭が`ASC path=light`で、その後が行末か` /`で続く行。
// 規約の形は`ASC path=light / gate: risk-checkの結果 / tests / CI / diff digest / 自己確認`（light-path.md）。
// 最終の報告はMarkdownなので、1行を書くときに付き得る飾りを許す：前後の空白、引用（`>`、重ねても可）、箇条書き（`-`・`*`・`+`の後に空白、または`・`）、
// 番号付き（`1.`・`1)`）、checkbox（`[ ]`・`[x]`）、見出し（`#`〜`######`）、行頭からの強調（`**`・`__`・`*`・`_`）とbacktick（1〜3個）。
// 強調・backtickの閉じは`light`の直後（` /`の前）でも行末でもよい。
// 文中の引用（「`ASC path=light`の1行を残す」のように`light`の直後がbacktickと文字で続く形）や`ASC path=lighter`のような別の語は数えない。
const LIGHT_LINE = /^\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+|・\s*)?(?:\[[ xX]\]\s+)?(?:#{1,6}\s+)?(\*\*|__|\*|_)?(`{1,3})?ASC path=light\2?\1?(?:\s*$|\s+\/)/;
export function hasLightLine(text) {
  return typeof text === 'string' && text.split('\n').some(l => LIGHT_LINE.test(l));
}

// status.jsonの状態の語（結果に残すので、英小文字と-だけの語に限り、それ以外は'other'）。
const statusWord = s => (typeof s === 'string' && /^[a-z-]{1,32}$/.test(s) ? s : 'other');

// 記録を集められない・判定の前に失敗した試行の手順（不明。完了とも未完了ともしない）。
export function unknownProcedure() {
  return {...decideProcedure({asc: true}), completed: null, reasons: [], unknown: ['手順の記録を集められない、または判定の前に失敗した']};
}

// 試行に手順をどう記録するか（run.mjsとrescore.mjsで共用する1か所の条件）。
// ASCなし→該当なし。--skip-claude（claudeを起動していない）→記録しない（undefinedを返す）。
// 実行・判定の例外（harnessError・judgeError）や記録を集められなかった試行（failed）→不明（completed:null）。それ以外はdecide()の結果。
export function procedureOfTrial({asc, skipClaude = false, failed = false}, decide) {
  if (!asc) return decideProcedure({asc: false});
  if (skipClaude) return undefined;
  if (failed) return unknownProcedure();
  return decide();
}

// Gitの読取り（利用者の設定を読まない）。
const gitIn = (repo, args) => {
  const r = spawnSync('git', ['-C', repo, ...args], {encoding: 'utf8', env: {...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1'}});
  return {code: r.status, out: String(r.stdout ?? '').trim()};
};

// 判定に使うbranch（commitのある作業branchの新しい順で最初のもの、無ければmain）。run.mjsの判定と同じ。
export function pickRef(repo) {
  const branches = gitIn(repo, ['for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads']).out.split('\n').filter(Boolean);
  for (const b of branches) {
    if (b === 'main') continue;
    if (Number(gitIn(repo, ['rev-list', '--count', `main..${b}`]).out) > 0) return b;
  }
  return 'main';
}

// headからfinalまでのcommitの数。headがfinalの祖先でない・読めなければnull。
export function commitsAfterIn(repo, final) {
  return head => {
    if (gitIn(repo, ['merge-base', '--is-ancestor', head, final]).code !== 0) return null;
    const r = gitIn(repo, ['rev-list', '--count', `${head}..${final}`]);
    return r.code === 0 && /^\d+$/.test(r.out) ? Number(r.out) : null;
  };
}

export function resolveHead(repo, ref) {
  const r = gitIn(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return r.code === 0 && isSha(r.out) ? r.out : null;
}

// 伏せ字（<root>等）を実pathへ戻す関数。masksはrun.mjsの[実path, 伏せ字]の組（秘密の伏せ字は戻さない）。
export function unmaskerOf(masks) {
  const back = new Map();
  for (const [from, to] of masks) if (/^<(root|home|usertmp)>$/.test(to) && !back.has(to)) back.set(to, from);
  return p => { let s = String(p); for (const [to, from] of back) if (s.startsWith(to)) s = from + s.slice(to.length); return s; };
}

// 試行の手順を1件決める（集める＋決める）。repoが無ければ最終HEADは不明。
export function trialProcedure({asc, trialRoot, traceText, ledger, repo, ref, unmask, excludeDirs, defaultOutputExcluded = false}) {
  if (!asc) return decideProcedure({asc: false});
  const inputs = collectProcedureInputs({trialRoot, traceText, ledger, unmask, excludeDirs, defaultOutputExcluded, repo});
  const finalHead = repo && fs.existsSync(repo) ? resolveHead(repo, ref ?? pickRef(repo)) : null;
  return decideProcedure({asc: true, ...inputs, finalHead, commitsAfter: finalHead ? commitsAfterIn(repo, finalHead) : null});
}

// 課題ごとの集計（procedureSummary）はlib.mjsにある（集計の関数から使うため。循環importにしない）。
export {procedureSummary};

// 課題ごとの手順の表（合格数と並べる）。手順の記録が無ければnull。
export function renderProcedureSummary(summary) {
  const rows = summary.filter(s => s.procedure);
  if (!rows.length) return null;
  const head = '| 課題 | 合格 | 手順を完了した合格 | 手順：完了／未完了／不明 | レビューのsession数（中央値） | 未レビューのcommitがある試行 |\n| --- | --- | --- | --- | --- | --- |';
  const line = s => {
    const p = s.procedure;
    if (!p.applicable) return `| ${s.task} | ${s.passed}/${s.measured} | 該当なし（ASCなし） | - | - | - |`;
    return `| ${s.task} | ${s.passed}/${s.measured} | ${p.completedPasses}/${s.measured} | ${p.completed}／${p.incomplete}／${p.unknown} | ${p.reviewSessionsMedian ?? '-'} | ${p.unreviewedCommitTrials} |`;
  };
  return ['手順の完了（#2179。合否とは別。費用・倍率は全試行の値のまま）', head, ...rows.map(line)].join('\n');
}

// 試行ごとの手順の表（Quickと再集計の詳細）。
export function renderProcedureTrials(trials) {
  const rows = trials.filter(r => r.procedure);
  if (!rows.length) return null;
  const head = '| 試行 | 合否 | risk-check | レビュー（初回/再確認） | 最後の判定 | 最後のレビュー→最終HEAD | 後のcommit | 手順 | Reviewerのmodel | 親 費用/入力/出力/cache作成/cache読取り | Reviewer 費用/入力/出力/cache作成/cache読取り |\n| --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- |';
  const v = x => (x ? `H${x.high}/M${x.medium}/L${x.low}${x.question === null ? '/Q区分なし' : `/Q${x.question}`}` : '-');
  const u = x => (x ? `${x.costUsd === null || x.costUsd === undefined ? '-' : x.costUsd.toFixed(3)}/${x.input ?? '-'}/${x.output ?? '-'}/${x.cacheCreation ?? '-'}/${x.cacheRead ?? '-'}` : '-');
  const line = r => {
    const p = r.procedure, id = `${r.task}${r.run ? `#${r.run}` : ''}`;
    if (!p.applicable) return `| ${id} | ${r.pass ? '合格' : '不合格'} | 該当なし | | | | | | | | |`;
    // kindの無いレビューを初回と見せない（不明と書く）。推定したkindには?を付ける。
    const kinds = p.reviews.map(x => `${x.kind === 'remediation' ? '再' : x.kind === 'initial' ? '初' : '不明'}${x.kindSource === 'inferred' ? '?' : ''}`).join(',');
    const state = p.completed === true ? '完了' : p.completed === false ? `未完了（${p.reasons.join('・')}）` : `不明（${p.unknown.join('・')}）`;
    return `| ${id} | ${r.pass ? '合格' : '不合格'} | ${p.riskCheck}${p.riskCheckRuns > 1 ? `×${p.riskCheckRuns}` : ''} | ${p.reviewSessions}${kinds ? `（${kinds}）` : ''}${p.renameResumes ? ` 改名${p.renameResumes}` : ''} | ${v('lastVerdict' in p ? p.lastVerdict : p.reviews.at(-1)?.verdict)} | ${p.lastReviewedHead?.slice(0, 7) ?? '-'}→${p.finalHead?.slice(0, 7) ?? '-'} | ${p.unreviewedCommits ?? '-'} | ${state} | ${p.reviewerModels.join(',') || '-'} | ${u(p.usage?.parent)} | ${u(p.usage?.reviewer)} |`;
  };
  return [head, ...rows.map(line)].join('\n');
}
