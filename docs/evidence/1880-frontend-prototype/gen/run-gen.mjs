// #1880の試行：1条件・1回の生成をClaude Code（claude -p）で行う。
// Usage: node run-gen.mjs <runs-root> <condition> <rep> [--run]   （--runが無ければ計画を示すだけ。--runにはASC1880_ALLOW_PAID=1が要る）
// 配置：<runs-root>/<case>/<cond>-r<rep>/{work/,stream.jsonl,stderr.txt,meta.json}。台帳はruns-rootに依らず1つ（../results/ledger.jsonl）。
// 条件と回数はtrial.jsonのconditions・repsに縛り、台帳に同じ条件・回があれば拒否する。台帳はlock fileで排他にする。
// 隔離：作業directoryはrepositoryとHOMEの外で、祖先にCLAUDE.md・CLAUDE.local.md・AGENTS.md・.claude・.gitが無いこと。
// 条件Cは--restricted（実行済み）。A・Bは--setting-sources projectと--settings（permissions.blockReadsOutsideWorkingDirectories、
// file toolのdenyの規則：/Users・/tmp・/private/tmp・/private/var/folders・/Volumes・runs-rootの他の試行・作業directoryの.claude/への書込み）。
// 通常のhook無効、MCPなし、Bash・Webなし、session非保存。環境変数は許可の一覧だけを渡す（認証はHostの既存の認証）。
// 起動の直後のinitの記録で、requiredSkills・MCP・内蔵でないpluginを確かめ、満たさなければすぐ止める（A・B）。
// 生の記録（stream.jsonl等）はrepositoryへ写さない。公開する要約はsummarize.mjsが作る。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readLedger, ledgerRuns, ledgerTotal, outsideOf, skillNamesIn} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.resolve(here, '..');
const repoRoot = path.resolve(evidence, '../../..');
const trial = JSON.parse(fs.readFileSync(path.join(here, 'trial.json'), 'utf8'));
const args = process.argv.slice(2);
const [runsRootArg, cond, rep] = args;
const doRun = args.includes('--run');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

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
const prompt = fs.readFileSync(path.join(here, 'prompts', `${trial.case}.md`), 'utf8')
  .replace('{{STACK}}', fs.readFileSync(path.join(here, 'prompts', `stack-${cond}.md`), 'utf8').trim());
// 隔離（2026-11-29の変更）：--restrictedはprojectの.claude/skillsも読まず、最初の試行（C）でASCのSkillが読み込まれなかった。
// A・Bは、shared-harnessの水準W（#1820の段階2〜#1866でprobeが外の読取りの拒否を確かめた設定）と同じ
// --setting-sources projectとpermissions.blockReadsOutsideWorkingDirectoriesで、読取りを作業directoryに閉じる。
const restricted = trial.isolation[cond] === 'restricted';
// A・Bの--settings。file toolの読取りのdenyは、Read・Glob・Grepに効くRead(...)の規則で書く（absoluteは//で始める）。
const isolationSettings = () => {
  const runsReal = fs.existsSync(runsRoot) ? fs.realpathSync(runsRoot) : runsRoot;
  const caseDir = path.join(runsReal, trial.case);
  const others = (fs.existsSync(caseDir) ? fs.readdirSync(caseDir) : []).filter((n) => n !== `${cond}-r${rep}`).map((n) => path.join(caseDir, n));
  // macOSの別名（/var → /private/var）も並べる。
  const alias = (d) => (d.startsWith('/private/var/') ? [d, d.slice('/private'.length)] : [d]);
  const denyRoots = ['/Users', '/tmp', '/private/tmp', '/private/var/folders', '/var/folders', '/Volumes', path.dirname(ledger), ...others.flatMap(alias)];
  const workReal = path.join(caseDir, `${cond}-r${rep}`, 'work');
  return {disableAllHooks: true, permissions: {blockReadsOutsideWorkingDirectories: true,
    deny: [...denyRoots.flatMap((d) => [`Read(/${d}/**)`, `Edit(/${d}/**)`]), `Edit(/${workReal}/.claude/**)`, `Read(/${workReal}/.claude/settings*.json)`]}};
};
const flags = restricted
  ? ['-p', '--restricted', '--model', trial.model, '--permission-mode', 'acceptEdits', '--tools', trial.tools, '--strict-mcp-config', '--settings', '{"disableAllHooks":true}',
    '--no-session-persistence', '--max-budget-usd', String(trial.perRunBudgetUsd), '--output-format', 'stream-json', '--verbose']
  : ['-p', '--model', trial.model, '--permission-mode', 'acceptEdits', '--setting-sources', 'project',
  '--tools', trial.tools, '--strict-mcp-config', '--settings', JSON.stringify(isolationSettings()),
  '--no-session-persistence', '--max-budget-usd', String(trial.perRunBudgetUsd), '--output-format', 'stream-json', '--verbose'];
// 予約：--max-budget-usdが呼出しの途中で止める強制の上限かは確かめていないので、1回の上限の1.5倍を見込む。
const reserveUsd = trial.perRunBudgetUsd * trial.reserveFactor;
const configDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
// user単位の指示（memory・rules・agents・commands）が無いこと。Skill（account同期の分を含む）は一覧を記録し、initで確かめる。
const userInstructionProblems = () => ['CLAUDE.md', 'CLAUDE.local.md', 'rules', 'agents', 'commands', 'output-styles']
  .filter((n) => fs.existsSync(path.join(configDir, n))).map((n) => `user単位の${n}がある: ${path.join(configDir, n)}`);
// user単位のSkill：requiredSkillsと同じ名前があれば拒否する（projectのSkillが読まれなくてもinitの検査を通ってしまうため）。他は名前を記録する。
const userSkillNames = () => skillNamesIn(path.join(configDir, 'skills'));
const userSkillProblems = () => userSkillNames().filter((n) => trial.requiredSkills.includes(n)).map((n) => `user単位のSkillに${n}がある`);
// 前の条件（trial.conditionsの順）が確定し、その記録でASCのSkillが一覧にあり、MCP・pluginが無いこと。
function priorProblems(runs) {
  const p = [];
  for (const c of trial.conditions.slice(0, trial.conditions.indexOf(cond))) {
    const e = runs.get(`${c}-r${rep}`);
    if (!e || e.costSource === 'pending') { p.push(`前の条件${c}が台帳で確定していない`); continue; }
    const mf = path.join(runsRoot, trial.case, `${c}-r${rep}`, 'meta.json');
    if (!fs.existsSync(mf)) { p.push(`前の条件${c}のmeta.jsonがこのruns-rootに無い`); continue; }
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    if (trial.isolation[c] !== 'restricted') for (const sk of trial.requiredSkills) if (!(m.initSkills ?? []).includes(sk)) p.push(`前の条件${c}のinitに${sk}が無い`);
    if ((m.initMcp ?? []).length) p.push(`前の条件${c}のinitにMCPがある`);
    // Claude Code内蔵のplugin（source が @builtin）は全条件で同じなので許す。
    if ((m.initPlugins ?? []).some((x) => !String(x.source ?? '').endsWith('@builtin'))) p.push(`前の条件${c}のinitに内蔵でないpluginがある`);
    if (m.readsOutsideWork?.length) p.push(`前の条件${c}が作業directoryの外を読もうとした`);
    if (m.abort) p.push(`前の条件${c}が止められた: ${m.abort}`);
    if ((m.changedFiles ?? []).some((f) => f.path.startsWith('.claude/'))) p.push(`前の条件${c}が.claude/を変えた`);
  }
  return p;
}
const planOf = (entries) => {
  const runs = ledgerRuns(entries);
  const total = [...runs.values()].reduce((a, e) => a + (e.costUsd ?? 0), 0);
  const overrun = [...runs.values()].filter((e) => e.costSource !== 'host total_cost_usd' || e.costUsd > trial.perRunBudgetUsd);
  return {dir, cond, rep: Number(rep), model: trial.model, flags, promptSha256: sha(prompt), ledger, ledgerTotalUsd: total, reserveUsd,
    reserveOk: total + reserveUsd <= trial.capUsd, alreadyRun: runs.has(`${cond}-r${rep}`), overrun: overrun.length,
    prior: priorProblems(runs), userInstructions: [...userInstructionProblems(), ...userSkillProblems()], userSkills: userSkillNames()};
};
if (!doRun) { console.log(JSON.stringify(planOf(readLedger(ledger)), null, 1)); process.exit(0); }
if (process.env.ASC1880_ALLOW_PAID !== '1') { console.error('refused: ASC1880_ALLOW_PAID=1 is required for a paid run'); process.exit(3); }
const lockFile = `${ledger}.lock`;
fs.mkdirSync(path.dirname(ledger), {recursive: true});
let lockFd;
try { lockFd = fs.openSync(lockFile, 'wx'); } catch { console.error(`refused: another run holds ${lockFile}`); process.exit(3); }
const unlock = () => { try { fs.closeSync(lockFd); fs.rmSync(lockFile); } catch { /* already removed */ } };
const refuse = (m) => { console.error(`refused: ${m}`); unlock(); process.exit(3); };
// 台帳はlockを取った後に読む。
const plan = planOf(readLedger(ledger));
if (plan.alreadyRun) refuse(`${cond}-r${rep} is already in the ledger`);
if (plan.overrun) refuse('an earlier run exceeded the per-run budget, has no host cost, or was interrupted (pending); stop and report');
if (!plan.reserveOk) refuse(`ledger ${plan.ledgerTotalUsd.toFixed(4)} + reserve ${reserveUsd} exceeds the cap ${trial.capUsd}`);
if (plan.prior.length) refuse(plan.prior.join('; '));
if (plan.userInstructions.length) refuse(plan.userInstructions.join('; '));
const st = spawnSync('git', ['-C', repoRoot, 'status', '--porcelain', '--', 'skills', 'docs/evidence/1880-frontend-prototype/gen', 'docs/evidence/1880-frontend-prototype/fixtures', 'docs/evidence/1880-frontend-prototype/measure'], {encoding: 'utf8'});
if (st.status !== 0) refuse(`git status failed: ${st.stderr}`);
const dirty = st.stdout.trim();
if (dirty) refuse(`skills/・gen/・fixtures/に未commitの変更がある: ${dirty.split('\n')[0]}`);
if (fs.existsSync(dir)) refuse(`exists ${dir}`);
fs.mkdirSync(path.dirname(dir), {recursive: true});
const problems = placementProblems(dir);
if (problems.length) refuse(problems.join('; '));
fs.appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), case: trial.case, condition: cond, rep: Number(rep), costUsd: reserveUsd, costSource: 'pending'}) + '\n');

// 出発点：fixtures/<cond>（node_modules・.nextを除く）と、同じcommitの配布Skill（skills/）を.claude/skills/へ。
const work = path.join(dir, 'work');
fs.mkdirSync(work, {recursive: true});
// macOSの/tmp・/varは/private/…の別名なので、実pathでも比べる。
const workReal = fs.realpathSync(work);
fs.cpSync(path.join(evidence, 'fixtures', cond), work, {recursive: true, filter: (p) => !/(^|\/)(node_modules|\.next)(\/|$)/.test(p)});
fs.cpSync(path.join(repoRoot, 'skills'), path.join(work, '.claude', 'skills'), {recursive: true});
const head = spawnSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim();
const before = new Map();
const walk = (d, f) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, f); else f(p); } };
walk(work, (p) => before.set(path.relative(work, p), sha(fs.readFileSync(p))));

const t0 = Date.now();
const ENV_ALLOW = ['HOME', 'USER', 'LOGNAME', 'PATH', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM', 'CLAUDE_CONFIG_DIR'];
const env = Object.fromEntries(ENV_ALLOW.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
// 起動して、stream-jsonの最初のinitを見る。A・BでrequiredSkillsが無いか、MCP・内蔵でないpluginがあれば、すぐ止める。
const r = await new Promise((resolve) => {
  const child = spawn('claude', [...flags, '--', prompt], {cwd: work, env, stdio: ['ignore', 'pipe', 'pipe']});
  let out = ''; let err = ''; let buf = ''; let checked = false; let abort = null;
  const timer = setTimeout(() => { abort = 'timeout'; child.kill('SIGTERM'); }, trial.timeoutMs);
  child.stdout.on('data', (d) => {
    out += d; buf += d;
    if (checked) return;
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      let e; try { e = JSON.parse(l); } catch { continue; }
      if (e.type !== 'system' || e.subtype !== 'init') continue;
      checked = true;
      const bad = [];
      if (!restricted) for (const sk of trial.requiredSkills) if (!(e.skills ?? []).includes(sk)) bad.push(`initに${sk}が無い`);
      if ((e.mcp_servers ?? []).length) bad.push('initにMCPがある');
      if ((e.plugins ?? []).some((x) => !String(x.source ?? '').endsWith('@builtin'))) bad.push('initに内蔵でないpluginがある');
      if (bad.length) { abort = `init check: ${bad.join('; ')}`; child.kill('SIGTERM'); }
      break;
    }
  });
  child.stderr.on('data', (d) => { err += d; });
  child.on('close', (code, signal) => { clearTimeout(timer); resolve({status: code, signal, stdout: out, stderr: err, abort}); });
  child.on('error', (e) => { clearTimeout(timer); resolve({status: null, signal: null, stdout: out, stderr: err, error: e, abort}); });
});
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
// 作業directoryの外を指したRead・Glob・Grep（--restrictedで拒否されるはずのもの。試みも記録する）。
// Globのpatternに絶対pathや../があれば、それも対象として見る。
const readsOutsideWork = toolUses.filter((t) => ['Read', 'Glob', 'Grep'].includes(t.name))
  .flatMap((t) => [t.input?.file_path, t.input?.path, t.name === 'Glob' && /^(\/|~)|(^|\/)\.\.(\/|$)/.test(t.input?.pattern ?? '') ? (/(^|\/)\.\.(\/|$)/.test(t.input.pattern) ? '..' : t.input.pattern.replace(/\*.*$/, '') || '/') : null])
  .filter((p) => outsideOf([work, workReal], p));
const meta = {schema: 'asc-1880-gen/v1', isolation: trial.isolation[cond], abort: r.abort ?? null, userSkills: userSkillNames(), claudeCodeVersion: init.claude_code_version ?? null, readsOutsideWork, case: trial.case, condition: cond, rep: Number(rep), model: trial.model, ascCommit: head, envKeys: Object.keys(env),
  exit: r.status, signal: r.signal, spawnError: r.error?.message ?? null, wallMs,
  initModel: init.model ?? null, initTools: init.tools ?? null, initSkills: init.skills ?? null, initPlugins: init.plugins ?? null, initMcp: init.mcp_servers ?? null,
  resultSubtype: result.subtype ?? null, isError: result.is_error ?? null, costUsd: result.total_cost_usd ?? null,
  durationMs: result.duration_ms ?? null, numTurns: result.num_turns ?? null, usage: result.usage ?? null, modelUsage: result.modelUsage ?? null,
  permissionDenials: (result.permission_denials ?? []).length, toolCounts,
  skillCalls: toolUses.filter((t) => t.name === 'Skill').map((t) => t.input?.skill ?? t.input?.command ?? null),
  changedFiles: changed, streamSha256: sha(r.stdout ?? ''), finalText: typeof result.result === 'string' ? result.result.slice(0, 3000) : null};
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
fs.appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), case: trial.case, condition: cond, rep: Number(rep), costUsd: meta.costUsd ?? trial.perRunBudgetUsd,
  costSource: meta.costUsd === null ? 'unknown: charged the per-run budget' : 'host total_cost_usd', streamSha256: meta.streamSha256}) + '\n');
console.log(JSON.stringify({cond, rep, exit: r.status, subtype: meta.resultSubtype, costUsd: meta.costUsd, turns: meta.numTurns, wallMs, changed: changed.length, ledgerTotalUsd: ledgerTotal(ledger)}));
unlock();
