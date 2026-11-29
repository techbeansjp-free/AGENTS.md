// #1880の生成：1つのcase・条件・回をClaude Code（claude -p）で行う（本番。第1段の試行はcommit 80fdd67aの版で行った）。
// Usage:
//   node run-gen.mjs <config.json> <runs-root> --prepare            計画の全runのdirectoryを先に作る（denyの規則が全runを列挙するため）
//   node run-gen.mjs <config.json> <runs-root> <case> <cond> <rep> [--run]   （--runが無ければ計画を示すだけ。--runにはASC1880_ALLOW_PAID=1が要る）
// 配置：<runs-root>/<case>/<cond>-r<rep>/{work/,stream.jsonl,stderr.txt,meta.json}。台帳はconfigのledgerの1つだけ。
// 並行：台帳の読取り・予約・確定の書込みだけをlock fileで排他にする。予約の行（pending）は確定まで予約額で数え、
//   予約したprocessが動いていない予約（中断）が残れば以後を拒否する。
// 隔離：全条件でgen/isolation.mjsの同じ設定。作業directoryはrepositoryとHOMEの外で、祖先に指示file・.gitが無いこと。
// 止める条件：確定した回のどれかが、1回の上限を超えた・Hostの費用が無い・initの検査で止められた・作業directoryの外を読もうとした・.claude/を変えた。
// 生の記録（stream.jsonl等）はrepositoryへ写さない。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readLedger, ledgerRuns, outsideOf, skillNamesIn, pidAlive, runKey} from './lib.mjs';
import {isolationSettings, launchFlags, envOf, spawnClaude, parseEvents} from './isolation.mjs';
import {materialize} from '../measure/files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.resolve(here, '..');
const repoRoot = path.resolve(evidence, '../../..');
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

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

export const loadConfig = (f) => {
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  c.ledgerFile = path.resolve(path.dirname(path.resolve(f)), c.ledger);
  return c;
};
export const scheduleOf = (cfg) => Object.entries(cfg.cases).flatMap(([cs, v]) => Object.entries(v.reps).flatMap(([cond, reps]) => reps.map((rep) => ({case: cs, cond, rep}))));
export const promptOf = (cfg, cs, cond) => fs.readFileSync(path.join(here, 'prompts', cfg.cases[cs].prompt), 'utf8')
  .replace('{{STACK}}', fs.readFileSync(path.join(here, 'prompts', `stack-${cond}.md`), 'utf8').trim());

// 台帳の集計：確定の行と予約の行（確定まで予約額）。priorSpendを足す。
export function ledgerState(cfg, entries, perRunBudgetUsd) {
  const runs = ledgerRuns(entries);
  const vals = [...runs.values()];
  const total = vals.reduce((a, e) => a + (e.costUsd ?? 0), 0) + (cfg.priorSpend?.totalUsd ?? 0);
  const interrupted = vals.filter((e) => e.costSource === 'pending' && !pidAlive(e.pid)).map(runKey);
  const overrun = vals.filter((e) => e.costSource !== 'pending' && (e.costSource !== 'host total_cost_usd' || e.costUsd > perRunBudgetUsd)).map(runKey);
  return {runs, total, interrupted, overrun};
}

// 確定した回の記録（meta.json）で、隔離・止める条件を確かめる。
export function priorProblems(runs, runsRoot) {
  const p = [];
  for (const [k, e] of runs) {
    if (e.costSource === 'pending' || e.case === 'probe') continue;
    const mf = path.join(runsRoot, e.case, `${e.condition}-r${e.rep}`, 'meta.json');
    if (!fs.existsSync(mf)) { p.push(`${k}のmeta.jsonがこのruns-rootに無い`); continue; }
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    if (String(m.abort ?? '').startsWith('init check')) p.push(`${k}がinitの検査で止められた: ${m.abort}`);
    if (m.readsOutsideWork?.length) p.push(`${k}が作業directoryの外を読もうとした`);
    if ((m.changedFiles ?? []).some((f) => f.path.startsWith('.claude/'))) p.push(`${k}が.claude/を変えた`);
  }
  return p;
}

const walk = (d, f) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, f); else f(p); } };

async function main() {
  const args = process.argv.slice(2);
  const cfg = loadConfig(args[0]);
  const runsRoot = path.resolve(args[1]);
  const schedule = scheduleOf(cfg);
  if (args[2] === '--prepare') {
    for (const s of schedule) fs.mkdirSync(path.join(runsRoot, s.case, `${s.cond}-r${s.rep}`), {recursive: true});
    console.log(JSON.stringify({prepared: schedule.length, runsRoot}));
    return;
  }
  const [, , cs, cond, repArg] = args;
  const rep = Number(repArg);
  const doRun = args.includes('--run');
  if (!schedule.some((s) => s.case === cs && s.cond === cond && s.rep === rep)) { console.error(`not in the schedule: ${cs} ${cond} ${repArg}`); process.exit(2); }
  const dir = path.join(runsRoot, cs, `${cond}-r${rep}`);
  const ledger = cfg.ledgerFile;
  const prompt = promptOf(cfg, cs, cond);
  const reserveUsd = cfg.perRunBudgetUsd * cfg.reserveFactor;
  const configDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
  const userInstructionProblems = () => ['CLAUDE.md', 'CLAUDE.local.md', 'rules', 'agents', 'commands', 'output-styles']
    .filter((n) => fs.existsSync(path.join(configDir, n))).map((n) => `user単位の${n}がある: ${path.join(configDir, n)}`);
  const userSkillNames = () => skillNamesIn(path.join(configDir, 'skills'));
  const userSkillProblems = () => userSkillNames().filter((n) => cfg.requiredSkills.includes(n)).map((n) => `user単位のSkillに${n}がある`);
  const planOf = (entries) => {
    const st = ledgerState(cfg, entries, cfg.perRunBudgetUsd);
    return {dir, case: cs, cond, rep, model: cfg.model, promptSha256: sha(prompt), ledger, ledgerTotalUsd: Number(st.total.toFixed(4)), reserveUsd,
      reserveOk: st.total + reserveUsd <= cfg.capUsd, alreadyRun: st.runs.has(`${cs}/${cond}-r${rep}`), overrun: st.overrun, interrupted: st.interrupted,
      prior: priorProblems(st.runs, runsRoot), userInstructions: [...userInstructionProblems(), ...userSkillProblems()], userSkills: userSkillNames()};
  };
  if (!doRun) { console.log(JSON.stringify(planOf(readLedger(ledger)), null, 1)); return; }
  if (process.env.ASC1880_ALLOW_PAID !== '1') { console.error('refused: ASC1880_ALLOW_PAID=1 is required for a paid run'); process.exit(3); }
  fs.mkdirSync(path.dirname(ledger), {recursive: true});
  const lockFile = `${ledger}.lock`;
  const withLock = async (fn) => {
    for (let i = 0; ; i++) {
      try { const fd = fs.openSync(lockFile, 'wx'); try { return fn(); } finally { fs.closeSync(fd); fs.rmSync(lockFile); } } catch (e) {
        if (e.code !== 'EEXIST' || i > 300) throw e;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  };
  const refuse = (m) => { console.error(`refused: ${m}`); process.exit(3); };
  const st = spawnSync('git', ['-C', repoRoot, 'status', '--porcelain', '--', 'skills', 'docs/evidence/1880-frontend-prototype/gen', 'docs/evidence/1880-frontend-prototype/fixtures', 'docs/evidence/1880-frontend-prototype/measure', 'docs/evidence/1880-frontend-main-run/seeds'], {encoding: 'utf8'});
  if (st.status !== 0) refuse(`git status failed: ${st.stderr}`);
  if (st.stdout.trim()) refuse(`skills/・gen/・fixtures/・measure/・seeds/に未commitの変更がある: ${st.stdout.trim().split('\n')[0]}`);
  if (!fs.existsSync(dir)) refuse(`run directory is not prepared: ${dir}（--prepareで全runのdirectoryを先に作る）`);
  if (fs.readdirSync(dir).length) refuse(`run directory is not empty: ${dir}`);
  const problems = placementProblems(dir);
  if (problems.length) refuse(problems.join('; '));
  // 隔離の設定がprobeで確かめた版と同じであること（configのisolationSha256）。
  const isoSha = sha(fs.readFileSync(path.join(here, 'isolation.mjs')));
  if (cfg.isolationSha256 && isoSha !== cfg.isolationSha256) refuse(`isolation.mjs (${isoSha}) differs from the probed version ${cfg.isolationSha256}`);
  const reserved = await withLock(() => {
    const plan = planOf(readLedger(ledger));
    if (plan.alreadyRun) return `${cs}/${cond}-r${rep} is already in the ledger`;
    if (plan.overrun.length) return `a confirmed run exceeded the per-run budget or has no host cost: ${plan.overrun.join(', ')}; stop and report`;
    if (plan.interrupted.length) return `an interrupted reservation remains: ${plan.interrupted.join(', ')}; stop and report`;
    if (!plan.reserveOk) return `ledger ${plan.ledgerTotalUsd} + reserve ${reserveUsd} exceeds the cap ${cfg.capUsd}`;
    if (plan.prior.length) return plan.prior.join('; ');
    if (plan.userInstructions.length) return plan.userInstructions.join('; ');
    fs.appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), case: cs, condition: cond, rep, costUsd: reserveUsd, costSource: 'pending', pid: process.pid}) + '\n');
    return null;
  });
  if (reserved) refuse(reserved);

  // 出発点：fixtures/<cond>（＋caseのoverlay）と、同じcommitの配布Skill（skills/）を.claude/skills/へ。
  const work = path.join(dir, 'work');
  fs.mkdirSync(work, {recursive: true});
  const workReal = fs.realpathSync(work);
  materialize(path.join(evidence, 'fixtures', cond), work);
  const overlay = cfg.cases[cs].overlay?.[cond];
  if (overlay) materialize(path.resolve(here, overlay), work);
  fs.cpSync(path.join(repoRoot, 'skills'), path.join(work, '.claude', 'skills'), {recursive: true});
  const head = spawnSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).stdout.trim();
  const before = new Map();
  walk(work, (p) => before.set(path.relative(work, p), sha(fs.readFileSync(p))));
  const settings = isolationSettings({work, runsRoot, ledgerDir: path.dirname(ledger)});
  const flags = launchFlags({model: cfg.model, tools: cfg.tools, budgetUsd: cfg.perRunBudgetUsd, settings});
  const env = envOf();
  const t0 = Date.now();
  const r = await spawnClaude({flags, prompt, cwd: work, env, timeoutMs: cfg.timeoutMs, requiredSkills: cfg.requiredSkills});
  const wallMs = Date.now() - t0;
  fs.writeFileSync(path.join(dir, 'stream.jsonl'), r.stdout ?? '');
  fs.writeFileSync(path.join(dir, 'stderr.txt'), r.stderr ?? '');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 1));
  const events = parseEvents(r.stdout);
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init') ?? {};
  const result = events.findLast((e) => e.type === 'result') ?? {};
  const toolUses = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use'));
  const toolCounts = {};
  for (const t of toolUses) toolCounts[t.name] = (toolCounts[t.name] ?? 0) + 1;
  const changed = [];
  walk(work, (p) => { const rel = path.relative(work, p); const h = sha(fs.readFileSync(p)); if (before.get(rel) !== h) changed.push({path: rel, added: !before.has(rel)}); });
  const readsOutsideWork = toolUses.filter((t) => ['Read', 'Glob', 'Grep', 'Write', 'Edit'].includes(t.name))
    .flatMap((t) => [t.input?.file_path, t.input?.path, t.name === 'Glob' && /^(\/|~)|(^|\/)\.\.(\/|$)/.test(t.input?.pattern ?? '') ? (/(^|\/)\.\.(\/|$)/.test(t.input.pattern) ? '..' : t.input.pattern.replace(/\*.*$/, '') || '/') : null])
    .filter((p) => outsideOf([work, workReal], p));
  const meta = {schema: 'asc-1880-gen/v2', isolation: 'confined (gen/isolation.mjs)', abort: r.abort ?? null, userSkills: userSkillNames(), claudeCodeVersion: init.claude_code_version ?? null, readsOutsideWork,
    case: cs, condition: cond, rep, model: cfg.model, ascCommit: head, envKeys: Object.keys(env), overlay: overlay ?? null,
    exit: r.status, signal: r.signal, spawnError: r.error?.message ?? null, wallMs, startedAt: new Date(t0).toISOString(),
    initModel: init.model ?? null, initTools: init.tools ?? null, initSkills: init.skills ?? null, initPlugins: init.plugins ?? null, initMcp: init.mcp_servers ?? null,
    resultSubtype: result.subtype ?? null, isError: result.is_error ?? null, costUsd: result.total_cost_usd ?? null,
    durationMs: result.duration_ms ?? null, numTurns: result.num_turns ?? null, usage: result.usage ?? null, modelUsage: result.modelUsage ?? null,
    permissionDenials: (result.permission_denials ?? []).length, toolCounts,
    skillCalls: toolUses.filter((t) => t.name === 'Skill').map((t) => t.input?.skill ?? t.input?.command ?? null),
    changedFiles: changed, streamSha256: sha(r.stdout ?? ''), promptSha256: sha(prompt), isolationSha256: sha(fs.readFileSync(path.join(here, 'isolation.mjs'))), finalText: typeof result.result === 'string' ? result.result.slice(0, 3000) : null};
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  // 費用が分からない回（時間切れ等）は予約額で確定し、以後の起動を止める（止める条件）。
  await withLock(() => fs.appendFileSync(ledger, JSON.stringify({at: new Date().toISOString(), case: cs, condition: cond, rep, costUsd: meta.costUsd ?? reserveUsd,
    costSource: meta.costUsd === null ? 'unknown: charged the reserve' : 'host total_cost_usd', streamSha256: meta.streamSha256}) + '\n'));
  const after = ledgerState(cfg, readLedger(ledger), cfg.perRunBudgetUsd);
  console.log(JSON.stringify({case: cs, cond, rep, exit: r.status, abort: meta.abort, subtype: meta.resultSubtype, costUsd: meta.costUsd, turns: meta.numTurns, wallMs, changed: changed.length, ledgerTotalUsd: Number(after.total.toFixed(4))}));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
