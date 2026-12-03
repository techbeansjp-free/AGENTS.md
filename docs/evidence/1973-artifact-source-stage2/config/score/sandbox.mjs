// #1973 段2：試行と同じ配置・sandboxの設定で、モデルを呼ばずにBashのcommandを実行する（READMEの「測る値」3.の3.と、
// 固定の前のdry run）。共通の仕組みのrun-trial.mjsの関数（作業tree・worktree・bin/・workSeeds・--settings・環境変数・
// 起動の引数）で試行と同じ配置を作り、claude-sandbox-bash.mjs（Messages APIの代役、要求はAnthropicへ届かない、
// 課金なし）でcommandを1つずつ本物のClaude CodeのBashのtoolに実行させる。モデル・通信なし。
// 配置：<root>/runs/<name>/{work,home,config,tmp,bin,settings.json}、台帳の場所は<root>/ledger/（作らない）。
// runs rootは短くする（Claude Codeのuidごとの一時directoryのpathが44 byte以下：run-trial.mjs tmpDirProblem）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG_DIR = path.resolve(here, '..');
const harness = path.resolve(here, '../../../shared-harness');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// 固定の記録の外のmodule（claude-sandbox-bash.mjsは共通の仕組みの固定のmoduleではない）はsha256で固定する。
export const PINS = {
  'claude-sandbox-bash.mjs': '4a3892ab4f6549918b871aa1b75b80c86dba51ff218b22851311af044d0ad535',
};
export function pinProblems() {
  return Object.entries(PINS).flatMap(([f, want]) => {
    const now = sha(fs.readFileSync(path.join(harness, f)));
    return now === want ? [] : [`shared-harness/${f} has the sha256 ${now}, not the pinned ${want}`];
  });
}

// 共通の仕組みのmoduleは設定のdirectoryを読み込み時に解くので、環境変数を置いてから読む。
export async function harnessModules() {
  process.env.ASC_EVAL_CONFIG = CONFIG_DIR;
  const p = pinProblems();
  if (p.length) throw new Error(p.join('; '));
  const rt = await import(path.join(harness, 'run-trial.mjs'));
  const ac = await import(path.join(harness, 'apply-condition.mjs'));
  const sb = await import(path.join(harness, 'claude-sandbox-bash.mjs'));
  const mf = await import(path.join(harness, 'make-fixture.mjs'));
  const cfg = await import(path.join(harness, 'config.mjs'));
  const pc = await import(path.join(harness, 'probe-check.mjs'));
  return {rt, ac, sb, mf, cfg, pc};
}

// 試行と同じ最初の状態を作る：fixture（条件のtarballを導入済み）の写し、中立のcommit、試行の前のworktree、
// G4のworkSeeds、bin/（nodeの写しとbinFiles）、HOMEのgitの識別。返す値はcommandの実行に要るもの。
export async function layout({root, name, condition, caseId, fixture, change = null}) {
  const {rt, ac, cfg} = await harnessModules();
  const conds = cfg.loadConditions(), spec = cfg.loadSpec();
  const k = spec.cases.find((c) => c.id === caseId);
  if (!k) throw new Error(`unknown case ${caseId}`);
  const cell = rt.cellOf(condition, conds);
  const sbConf = cell.level.sandbox;
  const runsRoot = path.join(root, 'runs'), dir = path.join(runsRoot, name), work = path.join(dir, 'work');
  const ledger = path.join(root, 'ledger', 'ledger.jsonl');
  if (fs.existsSync(dir)) throw new Error(`exists: ${dir}`);
  const t = rt.tmpDirProblem(dir);
  if (t) throw new Error(t);
  fs.mkdirSync(runsRoot, {recursive: true});
  fs.cpSync(fixture, work, {recursive: true});
  const sw = rt.startWorktreeOf(sbConf.startWorktree ?? null, caseId, false);
  let start = null;
  if (sw) { ac.applyCondition(work); start = rt.createStartWorktree(work, sw); } else ac.applyCondition(work);
  const cwd = start ? path.join(work, start.startDir) : work;
  const fixtureId = rt.fixtureOf(k, conds);
  const fconf = conds.fixtures[fixtureId];
  const seeds = fconf?.workSeeds ? rt.copyWorkSeeds(cwd, work, fconf) : [];
  if (change) change(cwd);
  const home = path.join(dir, 'home'), config = path.join(dir, 'config'), tmp = path.join(dir, 'tmp'), bin = path.join(dir, 'bin');
  for (const d of [home, config, tmp, bin]) fs.mkdirSync(d, {recursive: true});
  if (sbConf.gitIdentity) fs.writeFileSync(path.join(home, '.gitconfig'), (await import(path.join(harness, 'overhead.mjs'))).gitIdentityText(sbConf.gitIdentity));
  if (sbConf.copyNode) { fs.copyFileSync(process.execPath, path.join(bin, 'node')); fs.chmodSync(path.join(bin, 'node'), 0o755); }
  const binFiles = sbConf.binFiles ? rt.copyBinFiles(dir, sbConf) : [];
  const settingsFile = path.join(dir, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify(rt.isolationSettings({work, runsRoot, fixture, ledger}, cell.level), null, 1) + '\n');
  const global = JSON.stringify({hasCompletedOnboarding: true, numStartups: 5, projects: {[fs.realpathSync(cwd)]: {hasTrustDialogAccepted: true}}});
  fs.writeFileSync(path.join(config, '.claude.json'), global); fs.writeFileSync(path.join(home, '.claude.json'), global);
  return {dir, work, cwd, startDir: start?.startDir ?? null, home, config, settingsFile, level: cell.level, model: conds.model, env: rt.trialEnv(dir, sbConf), seeds, binFiles};
}

// commandsを順に、試行の起動の引数（--tools・--settings・permission mode）でClaude CodeのBashのtoolに実行させる。
export async function run(lay, commands, {claude = null, timeoutMs = 10 * 60 * 1000, out = null} = {}) {
  const {rt, sb} = await harnessModules();
  const claudeBin = claude ?? rt.onPath('claude');
  if (!claudeBin) throw new Error('claude is not on the PATH');
  const {CLAUDE_CODE_TMPDIR: tmp, PATH, ...more} = lay.env;
  const args = rt.flags({level: lay.level, model: lay.model, budget: 1, maxTurns: commands.length + 2, settingsFile: lay.settingsFile, persist: false});
  return sb.runInClaudeSandbox({claude: claudeBin, cwd: lay.cwd, home: lay.home, tmp, commands, out: out ?? path.join(lay.dir, 'model-free'), pathDirs: PATH, configDir: lay.config, args, timeoutMs, env: more});
}
