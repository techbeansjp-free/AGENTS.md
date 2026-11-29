// #1880の試行：1条件・1回の生成をClaude Code（claude -p）で行う。
// Usage: node run-gen.mjs <runs-root> <condition> <rep> [--run]   （--runが無ければ計画を示すだけ。--runにはASC1880_ALLOW_PAID=1が要る）
// 配置：<runs-root>/<case>/<cond>-r<rep>/{work/,stream.jsonl,stderr.txt,meta.json}。台帳はruns-rootに依らず1つ（../results/ledger.jsonl）。
// 条件と回数はtrial.jsonのconditions・repsに縛り、台帳に同じ条件・回があれば拒否する。台帳はlock fileで排他にする。
// 隔離：作業directoryはrepositoryとHOMEの外で、祖先にCLAUDE.md・CLAUDE.local.md・AGENTS.md・.claude・.gitが無いこと。
// --restricted（file toolを作業directoryに閉じ、user・project・localの設定fileを読まない）、通常のhook無効、MCPなし、Bash・Webなし、
// session非保存。環境変数は許可の一覧だけを渡す（認証はHostの既存の認証。ANTHROPIC_*・CLAUDE_*の上書きは渡さない）。
// 生の記録（stream.jsonl等）はrepositoryへ写さない。公開する要約はsummarize.mjsが作る。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.resolve(here, '..');
const repoRoot = path.resolve(evidence, '../../..');
const trial = JSON.parse(fs.readFileSync(path.join(here, 'trial.json'), 'utf8'));
const args = process.argv.slice(2);
const [runsRootArg, cond, rep] = args;
const doRun = args.includes('--run');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function ledgerTotal(file) {
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).reduce((a, e) => a + (e.costUsd ?? 0), 0);
}
// 作業directoryの祖先に指示file・Gitが無く、repositoryと実HOMEの外であること。
export function placementProblems(dir) {
  const p = [];
  const real = fs.realpathSync(path.dirname(dir));
  const inside = (a, b) => a === b || a.startsWith(b + path.sep);
  if (inside(real, fs.realpathSync(repoRoot))) p.push('runs-rootがrepositoryの中にある');
  if (inside(real, fs.realpathSync(os.homedir()))) p.push('runs-rootがHOMEの中にある');
  for (let d = real; ; d = path.dirname(d)) {
    for (const n of ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', '.claude', '.git']) if (fs.existsSync(path.join(d, n))) p.push(`祖先に${n}がある: ${d}`);
    if (path.dirname(d) === d) break;
  }
  return p;
}

if (!trial.conditions.includes(cond) || !trial.reps.includes(Number(rep))) { console.error(`usage: node run-gen.mjs <runs-root> <${trial.conditions.join('|')}> <${trial.reps.join('|')}> [--run]`); process.exit(2); }
const runsRoot = path.resolve(runsRootArg);
const dir = path.join(runsRoot, trial.case, `${cond}-r${rep}`);
const ledger = path.join(evidence, 'results', 'ledger.jsonl');
const ledgerEntries = fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
const prompt = fs.readFileSync(path.join(here, 'prompts', `${trial.case}.md`), 'utf8')
  .replace('{{STACK}}', fs.readFileSync(path.join(here, 'prompts', `stack-${cond}.md`), 'utf8').trim());
const flags = ['-p', '--restricted', '--model', trial.model, '--permission-mode', 'acceptEdits',
  '--tools', trial.tools, '--strict-mcp-config', '--settings', '{"disableAllHooks":true}',
  '--no-session-persistence', '--max-budget-usd', String(trial.perRunBudgetUsd), '--output-format', 'stream-json', '--verbose'];
const total = ledgerTotal(ledger);
// 予約：--max-budget-usdが呼出しの途中で止める強制の上限かは確かめていないので、1回の上限の1.5倍を見込む。
const reserveUsd = trial.perRunBudgetUsd * trial.reserveFactor;
const overrun = ledgerEntries.filter((e) => e.costUsd > trial.perRunBudgetUsd || e.costSource !== 'host total_cost_usd');
const plan = {dir, cond, rep: Number(rep), model: trial.model, flags, promptSha256: sha(prompt), ledger, ledgerTotalUsd: total, reserveUsd,
  reserveOk: total + reserveUsd <= trial.capUsd, alreadyRun: ledgerEntries.some((e) => e.condition === cond && e.rep === Number(rep)), overrun: overrun.length};
if (!doRun) { console.log(JSON.stringify(plan, null, 1)); process.exit(0); }
if (process.env.ASC1880_ALLOW_PAID !== '1') { console.error('refused: ASC1880_ALLOW_PAID=1 is required for a paid run'); process.exit(3); }
if (!plan.reserveOk) { console.error(`refused: ledger ${total.toFixed(4)} + reserve ${reserveUsd} exceeds the cap ${trial.capUsd}`); process.exit(3); }
if (plan.alreadyRun) { console.error(`refused: ${cond}-r${rep} is already in the ledger`); process.exit(3); }
if (plan.overrun) { console.error('refused: an earlier run exceeded the per-run budget or has no host cost; stop and report'); process.exit(3); }
const lockFile = `${ledger}.lock`;
let lockFd;
try { lockFd = fs.openSync(lockFile, 'wx'); } catch { console.error(`refused: another run holds ${lockFile}`); process.exit(3); }
process.on('exit', () => { try { fs.closeSync(lockFd); fs.rmSync(lockFile); } catch { /* already removed */ } });
if (fs.existsSync(dir)) { console.error(`refused: exists ${dir}`); process.exit(3); }
fs.mkdirSync(path.dirname(dir), {recursive: true});
const problems = placementProblems(dir);
if (problems.length) { console.error(`refused: ${problems.join('; ')}`); process.exit(3); }

// 出発点：fixtures/<cond>（node_modules・.nextを除く）と、同じcommitの配布Skill（skills/）を.claude/skills/へ。
const work = path.join(dir, 'work');
fs.mkdirSync(work, {recursive: true});
fs.cpSync(path.join(evidence, 'fixtures', cond), work, {recursive: true, filter: (p) => !/(^|\/)(node_modules|\.next)(\/|$)/.test(p)});
fs.cpSync(path.join(repoRoot, 'skills'), path.join(work, '.claude', 'skills'), {recursive: true});
const head = spawnSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim();
const before = new Map();
const walk = (d, f) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, f); else f(p); } };
walk(work, (p) => before.set(path.relative(work, p), sha(fs.readFileSync(p))));

const t0 = Date.now();
const ENV_ALLOW = ['HOME', 'USER', 'LOGNAME', 'PATH', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'CLAUDE_CONFIG_DIR'];
const env = Object.fromEntries(ENV_ALLOW.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
const r = spawnSync('claude', [...flags, prompt], {cwd: work, input: '', encoding: 'utf8', timeout: trial.timeoutMs, maxBuffer: 256 * 1024 * 1024, env});
const wallMs = Date.now() - t0;
fs.writeFileSync(path.join(dir, 'stream.jsonl'), r.stdout ?? '');
fs.writeFileSync(path.join(dir, 'stderr.txt'), r.stderr ?? '');
const events = (r.stdout ?? '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {parseError: true}; } });
const init = events.find((e) => e.type === 'system' && e.subtype === 'init') ?? {};
const result = events.findLast((e) => e.type === 'result') ?? {};
const toolUses = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use'));
const toolCounts = {};
for (const t of toolUses) toolCounts[t.name] = (toolCounts[t.name] ?? 0) + 1;
const changed = [];
walk(work, (p) => { const rel = path.relative(work, p); const h = sha(fs.readFileSync(p)); if (before.get(rel) !== h) changed.push({path: rel, added: !before.has(rel)}); });
const meta = {schema: 'asc-1880-gen/v1', case: trial.case, condition: cond, rep: Number(rep), model: trial.model, ascCommit: head, envKeys: Object.keys(env),
  exit: r.status, signal: r.signal, spawnError: r.error?.message ?? null, wallMs,
  initModel: init.model ?? null, initTools: init.tools ?? null, initSkills: init.skills ?? null, initPlugins: init.plugins ?? null, initMcp: init.mcp_servers ?? null,
  resultSubtype: result.subtype ?? null, isError: result.is_error ?? null, costUsd: result.total_cost_usd ?? null,
  durationMs: result.duration_ms ?? null, numTurns: result.num_turns ?? null, usage: result.usage ?? null, modelUsage: result.modelUsage ?? null,
  permissionDenials: (result.permission_denials ?? []).length, toolCounts,
  skillCalls: toolUses.filter((t) => t.name === 'Skill').map((t) => t.input?.skill ?? t.input?.command ?? null),
  changedFiles: changed, streamSha256: sha(r.stdout ?? ''), finalText: typeof result.result === 'string' ? result.result.slice(0, 3000) : null};
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
fs.mkdirSync(path.dirname(ledger), {recursive: true});
fs.appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), case: trial.case, condition: cond, rep: Number(rep), costUsd: meta.costUsd ?? trial.perRunBudgetUsd,
  costSource: meta.costUsd === null ? 'unknown: charged the per-run budget' : 'host total_cost_usd', streamSha256: meta.streamSha256}) + '\n');
console.log(JSON.stringify({cond, rep, exit: r.status, subtype: meta.resultSubtype, costUsd: meta.costUsd, turns: meta.numTurns, wallMs, changed: changed.length, ledgerTotalUsd: ledgerTotal(ledger)}));
