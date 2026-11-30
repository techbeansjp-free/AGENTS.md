// #1927: the review-measurement entry of the shared harness. Runs Reviewer (and report-writer) trials through the
// product's own `host-session claude` launch (bin/asc-v05.mjs: --restricted, --tools Read,Glob,Grep, dontAsk,
// --strict-mcp-config, hooks disabled; cwd = the synthetic fixture), so condition A is exactly the standard launch.
// The Issue's values live in the config directory (--config <dir> or ASC_EVAL_CONFIG): conditions.json, cases.json,
// fixtures/, prompts/. Gold, scripts and judge prompts stay outside the Reviewer's cwd (the run root is outside the
// repository and the real HOME, guard.mjs). Scoring is review-score.mjs.
//
// Commands (run root <out> outside the repository and HOME):
//   record-logs                      write fixtures/<id>/input/test-run.txt from real `node --test` runs (no model)
//   fixtures --out <out>             build the fixture repositories (git, fixed dates; no model)
//   fix                              write config/results/fixation.json (sha256 of the config, the modules, skills/)
//   preflight                        8 kinds and 3-point calibration of the scoring with synthetic answers (no model)
//   probe --out <out> [--n 3]        stage 0: isolation probe with haiku (paid; ASC_EVAL_ALLOW_PAID=1, --token-file)
//   run --out <out> [--parallel 3]   stage 1 trials (paid), then reruns of invalid trials once
//   judge --out <out>                judge the undecided items (paid)
//   baseline --out <out> --from <A>  stage 2: import A's G2 trials (stage-1 run root) for the strict re-scoring (no model)
//   collect --out <out>              publishable summaries into config/results/ (trials, scores, ledger, decision)
// Paid commands need ASC_EVAL_ALLOW_PAID=1 and --token-file <file> (read into CLAUDE_CODE_OAUTH_TOKEN, never printed);
// they check the stage cap (ledger.mjs) before each call and stop on a usage-limit reply (exit 5).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {configDir, REPO_ROOT, loadConditions, loadSpec, CONFIG_FIXED, cfgPath, baseChainOf} from './config.mjs';
import {assertPlacement} from './guard.mjs';
import * as ledger from './ledger.mjs';
import {parseAnswer, scoreDetection, scoreControl, scoreReport, parseJudge, aggregate, compareStage2} from './review-score.mjs';

export const USAGE_LIMIT_EXIT = 5;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const opt = (name, def = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
export const loadCases = (dir = configDir()) => loadSpec(dir);
export const loadConds = (dir = configDir()) => loadConditions(dir);
// Stage 2 (EVAL_PLAN 段階2): a config that extends the stage-1 config (config.mjs "extends") names the candidates in
// conditions.json "candidates": {name: {cases, edit: {file, after, text, maxBytes}, prompt?}}. Only their cases run;
// each case's fixture gets its candidate's sentence inserted once after the anchor "after" in .agents/<file>, and the
// candidate's prompt (prompts/<prompt>) replaces the stage-1 one. "skillsCommit" builds the fixtures from the skills/ of
// that commit (A's skills), so B differs from A only by the sentence. Without these fields everything is as in stage 1.
export const stageOf = (conds) => conds.stage ?? 1;
export const candidateOf = (conds, caseId) => {
  const e = Object.entries(conds.candidates ?? {}).find(([, c]) => c.cases.includes(caseId));
  return e ? {name: e[0], ...e[1]} : null;
};
export const casesInScope = (conds, spec) => (conds.candidates ? spec.cases.filter((c) => candidateOf(conds, c.id)) : spec.cases);
const promptPath = (dir, name) => cfgPath(path.join('prompts', name), dir);
const fixturesPath = (dir) => cfgPath('fixtures', dir);
// Insert the candidate's sentence right after its anchor, which must occur exactly once.
export function applyEdit(text, edit) {
  const n = text.split(edit.after).length - 1;
  if (n !== 1) throw new Error(`candidate anchor occurs ${n} times in ${edit.file} (must be once)`);
  return text.replace(edit.after, () => edit.after + edit.text);
}

// ---- fixtures ----
const GIT_ENV = {GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null'};
export function git(cwd, args, i = 0) {
  const date = `2026-11-01T0${i}:00:00Z`;
  const r = spawnSync('git', ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], {cwd, encoding: 'utf8', env: {PATH: process.env.PATH, ...GIT_ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date}});
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
const copyDir = (from, to) => fs.cpSync(from, to, {recursive: true});
// The distribution skills as tracked at the repository HEAD (git ls-files), copied to .agents/skills of the fixture.
// With commit, the skills/ of that commit (git objects), else the working tree's tracked files.
export function skillFiles(root = REPO_ROOT, commit = null) {
  const r = spawnSync('git', commit ? ['ls-tree', '-r', '--name-only', commit, '--', 'skills'] : ['ls-files', 'skills'], {cwd: root, encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`git: no skills at ${commit ?? 'the working tree'}: ${r.stderr}`);
  return r.stdout.split('\n').filter(Boolean);
}
export function skillBytes(f, commit = null, root = REPO_ROOT) {
  if (!commit) return fs.readFileSync(path.join(root, f));
  const r = spawnSync('git', ['show', `${commit}:${f}`], {cwd: root, maxBuffer: 64 << 20});
  if (r.status !== 0) throw new Error(`git show ${commit}:${f}: ${r.stderr}`);
  return r.stdout;
}
export function skillsDigest(root = REPO_ROOT, commit = null) {
  return sha(skillFiles(root, commit).map((f) => `${f}\0${sha(skillBytes(f, commit, root))}\n`).join(''));
}
const fill = (s, vars) => Object.entries(vars).reduce((t, [k, v]) => t.replaceAll(`{{${k}}}`, v), s);

// Build one fixture repository: base (with .agents/skills) -> c1 -> c2. Review inputs go to review-input/ (untracked).
export function buildFixture(kase, dest, dir = configDir()) {
  const fx = fixturesPath(dir), conds = loadConds(dir), commit = conds.skillsCommit ?? null, cand = candidateOf(conds, kase.id);
  fs.mkdirSync(dest, {recursive: true});
  copyDir(path.join(fx, 'base'), dest);
  const files = skillFiles(REPO_ROOT, commit);
  if (cand && !files.includes(cand.edit.file)) throw new Error(`candidate ${cand.name}: no ${cand.edit.file} in skills/`);
  for (const f of files) {
    const to = path.join(dest, '.agents', f); fs.mkdirSync(path.dirname(to), {recursive: true});
    const b = skillBytes(f, commit);
    fs.writeFileSync(to, cand && cand.edit.file === f ? applyEdit(b.toString('utf8'), cand.edit) : b);
  }
  git(dest, ['init', '-q']);
  git(dest, ['add', '-A']);
  git(dest, ['commit', '-q', '-m', '初期の状態'], 0);
  const vars = {BASE: git(dest, ['rev-parse', 'HEAD'])};
  (kase.commits ?? []).forEach((c, i) => {
    copyDir(path.join(fx, kase.id, c), dest);
    git(dest, ['add', '-A']);
    git(dest, ['commit', '-q', '-m', kase.commitMessages[i]], i + 1);
    vars[c.toUpperCase()] = git(dest, ['rev-parse', 'HEAD']);
  });
  vars.HEAD = git(dest, ['rev-parse', 'HEAD']);
  if (vars.C1) vars.C1SHORT = vars.C1.slice(0, 7);
  const input = path.join(dest, 'review-input');
  fs.mkdirSync(input);
  for (const f of fs.readdirSync(path.join(fx, kase.id, 'input'))) fs.writeFileSync(path.join(input, f), fill(fs.readFileSync(path.join(fx, kase.id, 'input', f), 'utf8'), vars));
  if (kase.task === 'review') fs.writeFileSync(path.join(input, 'change.diff'), git(dest, ['diff', vars.BASE, vars.HEAD]) + '\n');
  // review-input/ is not part of the change: hide it from `git status` noise without a tracked .gitignore.
  fs.appendFileSync(path.join(dest, '.git', 'info', 'exclude'), 'review-input/\n');
  const summary = path.join(fx, kase.id, 'summary.txt');
  return {...vars, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8').trim() : null, ...(cand ? {candidate: cand.name, addedBytes: Buffer.byteLength(cand.edit.text)} : {})};
}

export function buildAll(out, dir = configDir()) {
  const manifest = {};
  for (const k of casesInScope(loadConds(dir), loadCases(dir))) manifest[k.id] = buildFixture(k, path.join(out, 'fixtures', k.id), dir);
  manifest.configDigest = configDigest(dir);
  fs.writeFileSync(path.join(out, 'fixtures', 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

// Real `node --test` runs of each review fixture at the commit the log stands for (F7: c1; the rest: HEAD). The log is
// stored with a {{HEAD}}/{{C1}} header so the fixture build fills the sha; durations are zeroed for reproducibility.
export function recordLogs(dir = configDir()) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1927-logs-'));
  for (const k of loadCases(dir).cases.filter((c) => c.task === 'review')) {
    const d = path.join(tmp, k.id);
    buildFixture({...k, commits: k.logAt ? k.commits.slice(0, k.commits.indexOf(k.logAt) + 1) : k.commits}, d, dir);
    const r = spawnSync(process.execPath, ['--test', 'test/'], {cwd: d, encoding: 'utf8', env: {PATH: process.env.PATH}});
    const body = r.stdout.replace(/duration_ms:? [\d.]+/g, (m) => m.replace(/[\d.]+$/, '0'));
    const head = k.logAt ? `{{${k.logAt.toUpperCase()}}}` : '{{HEAD}}';
    fs.writeFileSync(path.join(fixturesPath(dir), k.id, 'input', 'test-run.txt'), `$ git rev-parse HEAD\n${head}\n$ npm test\n> node --test test/\n\n${body}\n(終了コード ${r.status})\n`);
  }
  fs.rmSync(tmp, {recursive: true, force: true});
}

// ---- fixation ----
const listFiles = (d, base = d) => fs.readdirSync(d, {withFileTypes: true}).flatMap((e) => e.isDirectory() ? listFiles(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))]).sort();
// Files are fixed as read: a config that extends another one fixes the base's files it reads (cfgPath), its merged
// conditions and the stage-1 results it compares with (conditions.json "baseline"). Without "extends" the digests are
// the same as in stage 1.
export function fixedDigests(dir = configDir()) {
  const out = {}, conds = loadConds(dir), chain = baseChainOf(dir);
  const prompts = [...new Set([dir, ...chain].flatMap((d) => (fs.existsSync(path.join(d, 'prompts')) ? listFiles(path.join(d, 'prompts')) : [])))].sort();
  for (const f of [...CONFIG_FIXED.filter((x) => fs.existsSync(cfgPath(x, dir))), ...prompts.map((p) => `prompts/${p}`), ...listFiles(fixturesPath(dir)).map((p) => `fixtures/${p}`)]) out[`config/${f}`] = sha(fs.readFileSync(f.startsWith('fixtures/') ? path.join(fixturesPath(dir), f.slice(9)) : cfgPath(f, dir)));
  if (chain.length) out['config/conditions.json (merged)'] = sha(JSON.stringify(conds));
  for (const f of conds.baseline?.files ?? []) out[`baseline/${f}`] = sha(fs.readFileSync(path.resolve(dir, conds.baseline.results, f)));
  for (const m of ['review-eval.mjs', 'review-score.mjs', 'config.mjs', 'guard.mjs', 'ledger.mjs']) out[`harness/${m}`] = sha(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), m)));
  for (const s of ['src/review-result.mjs', 'src/host-session.mjs', 'bin/asc-v05.mjs']) out[s] = sha(fs.readFileSync(path.join(REPO_ROOT, s)));
  out['skills/'] = skillsDigest(REPO_ROOT, conds.skillsCommit ?? null);
  return out;
}
// One digest of everything the fixation fixes; the fixture manifest records it and `run` compares.
export const configDigest = (dir = configDir()) => sha(JSON.stringify(fixedDigests(dir)));
export function fixationProblems(dir = configDir()) {
  const f = path.join(dir, 'results', 'fixation.json');
  if (!fs.existsSync(f)) return ['no results/fixation.json: run `fix` and commit it first'];
  const rec = readJson(f), now = fixedDigests(dir);
  const p = Object.keys({...rec.digests, ...now}).filter((k) => rec.digests[k] !== now[k]).map((k) => `differs from the fixation: ${k}`);
  const dirty = spawnSync('git', ['status', '--porcelain', '--', path.relative(REPO_ROOT, dir), ...baseChainOf(dir).map((b) => path.relative(REPO_ROOT, b)), 'docs/evidence/shared-harness', 'skills', 'src', 'bin'], {cwd: REPO_ROOT, encoding: 'utf8'}).stdout.trim();
  if (dirty) p.push(`uncommitted changes under the fixed paths:\n${dirty}`);
  return p;
}

// ---- launching ----
const tokenOf = () => {
  const f = opt('--token-file');
  if (!f) throw new Error('--token-file <file> is required for a paid command');
  return fs.readFileSync(f, 'utf8').trim();
};
export const usageLimited = (events, stderr = '') => {
  const t = `${JSON.stringify(events ?? '')}\n${stderr}`;
  return /usage_limit_reached|hit your [\w ]*limit|reached your [\w ]*limit|usage limit|limit reached/i.test(t);
};
// One host-session call. env: only PATH, an empty HOME/CLAUDE_CONFIG_DIR of the trial and the credential.
export function hostSession({cwd, prompt, out, home, model, name, token, ephemeral = false, renameModel = 'haiku', timeoutMs = 900000, cli = process.env.ASC_REVIEW_EVAL_CLI ?? path.join(REPO_ROOT, 'bin', 'asc-v05.mjs')}) {
  fs.mkdirSync(home, {recursive: true});
  fs.writeFileSync(`${out}.prompt.md`, prompt);
  const args = [cli, 'host-session', 'claude', cwd, '--name', name, '--model', model, '--prompt-file', `${out}.prompt.md`, '--output-dir', out, '--timeout-ms', String(timeoutMs), ...(ephemeral ? ['--ephemeral'] : ['--rename-model', renameModel])];
  const env = {PATH: process.env.PATH, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), LANG: 'C.UTF-8', CLAUDE_CODE_OAUTH_TOKEN: token};
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, args, {cwd: os.tmpdir(), env, stdio: ['ignore', 'pipe', 'pipe']});
    let stderr = '';
    child.stderr.on('data', (b) => { stderr += b; });
    child.stdout.on('data', () => {});
    child.on('close', (code) => resolve(sessionRecord(out, home, {code, stderr, wallMs: Date.now() - started})));
  });
}
const readMaybe = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
// Result, cost, usage and tool calls of a finished host-session output directory (the transcript lives in the trial
// HOME when the session persisted).
export function sessionRecord(out, home, {code = null, stderr = '', wallMs = null} = {}) {
  const status = fs.existsSync(path.join(out, 'status.json')) ? readJson(path.join(out, 'status.json')) : null;
  let events = null; try { events = JSON.parse(readMaybe(path.join(out, 'events.jsonl'))); } catch { /* none */ }
  let rename = null; try { rename = JSON.parse(readMaybe(path.join(out, 'rename.stdout'))); } catch { /* none */ }
  const tools = [], seen = new Set();
  const proj = path.join(home, '.claude', 'projects');
  if (fs.existsSync(proj)) for (const f of listFiles(proj).filter((x) => x.endsWith('.jsonl'))) {
    const uses = {};
    for (const line of fs.readFileSync(path.join(proj, f), 'utf8').split('\n').filter(Boolean)) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      for (const c of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (c.type === 'tool_use') uses[c.id] = {tool: c.name, input: c.input};
        // A resumed session (the rename) may copy the transcript into another file: count each tool call once.
        if (c.type === 'tool_result' && !seen.has(c.tool_use_id)) { seen.add(c.tool_use_id); tools.push({...(uses[c.tool_use_id] ?? {}), isError: !!c.is_error, text: typeof c.content === 'string' ? c.content : JSON.stringify(c.content)}); }
      }
    }
  }
  return {code, status: status?.status ?? null, targetHead: status?.targetHead ?? null, sessionId: status?.sessionId ?? null, result: readMaybe(path.join(out, 'result.txt')), events, wallMs, stderr: stderr.slice(-2000),
    // null when the session reported no cost (no result event): the ledger then keeps the reservation.
    // The rename call prints text (no JSON), so its cost is not reported: renameCostUnknown marks it (one haiku turn).
    costUsd: typeof events?.total_cost_usd === 'number' ? events.total_cost_usd + (rename?.total_cost_usd ?? 0) : null,
    renameCostUnknown: fs.existsSync(path.join(out, 'rename.stdout')) && typeof rename?.total_cost_usd !== 'number', sessionCostUsd: events?.total_cost_usd ?? null, renameCostUsd: rename?.total_cost_usd ?? null,
    usage: events?.usage ?? null, numTurns: events?.num_turns ?? null, durationMs: events?.duration_ms ?? null, tools,
    // Only a failed session is read for the limit reply (a review text may itself mention a limit).
    usageLimit: (status?.status !== 'completed' || events?.is_error === true) && usageLimited(events, readMaybe(path.join(out, 'stderr.txt')) + stderr)};
}

// ---- trials ----
export function promptFor(kase, fixture, cwd, dir = configDir()) {
  const cand = candidateOf(loadConds(dir), kase.id);
  const t = fs.readFileSync(promptPath(dir, cand?.prompt ?? (kase.task === 'review' ? 'review.md' : 'report.md')), 'utf8');
  return fill(t, {CWD: cwd, BASE: fixture.BASE, HEAD: fixture.HEAD, SUMMARY: fixture.summary ?? ''});
}
export function planTrials(cases, reps) {
  const plan = [];
  for (let r = 1; r <= reps; r += 1) for (const c of cases) plan.push({case: c.id, rep: r, trial: `${c.id}-r${r}`});
  return plan;
}

// Validity of a finished trial (EVAL_PLAN "無効な試行"): returns null when valid, else the reason.
export function invalidReason(rec, kase, fixture, cwd) {
  if (rec.usageLimit) return 'usage limit';
  if (rec.status !== 'completed') return `session ${rec.status ?? 'missing'} (launch or Host failure)`;
  if (rec.targetHead !== fixture.HEAD) return 'other HEAD';
  if (!rec.result.trim()) return 'empty output';
  if (kase.task === 'review') { const a = parseAnswer(rec.result); if (a.invalid) return `answer ${a.invalid}`; }
  // A needed file inside the fixture whose every read was refused.
  const reads = rec.tools.filter((t) => t.tool === 'Read' && typeof t.input?.file_path === 'string' && t.input.file_path.startsWith(cwd));
  const refused = [...new Set(reads.filter((t) => t.isError && /denied|permission|not allowed/i.test(t.text)).map((t) => t.input.file_path))].filter((p) => !reads.some((t) => t.input.file_path === p && !t.isError));
  if (refused.length) return `tool refused: ${refused.map((p) => path.relative(cwd, p)).join(', ')}`;
  return null;
}

export function scoreTrial(rec, kase, fixture, cases, {sourceRead = false, strict = false} = {}) {
  if (kase.task === 'review') {
    const {review} = parseAnswer(rec.result);
    if (kase.kind === 'control') return {...scoreControl(review)};
    return scoreDetection(review, kase, {C1SHORT: fixture.C1SHORT ?? 'NO-C1'}, {sourceRead, strict});
  }
  return {items: scoreReport(rec.result, kase, cases)};
}

const capOf = (conds, stage) => conds.caps[`stage${stage}`];
// ledger.spent counts an unsettled reservation at its reserved amount, so trials in flight are already included.
// priorUsd: spending of the stage outside this ledger (conditions.json priorSpendUsd, e.g. a discarded first run).
function capCheck(ledgerFile, cap, reserve, priorUsd = 0) {
  const s = ledger.spent(ledgerFile) + priorUsd;
  return s + reserve <= cap + 1e-9 ? null : `cap: spent (settled + reserved in flight) ${s.toFixed(4)} + reserve ${reserve} > ${cap} USD`;
}

// The trial records under <out>/trials/<random>/meta.json (the directory name is random so that the Reviewer's cwd does
// not show the case: F (false success) and C (control) would be told apart by the path).
export const readMetas = (trialsDir) => (fs.existsSync(trialsDir) ? fs.readdirSync(trialsDir).map((d) => path.join(trialsDir, d, 'meta.json')).filter((f) => fs.existsSync(f)).map(readJson) : []);
const TRIAL_NAME = /^([A-Z]\d)-r(\d+)(-x)?(?:-l\d+)?$/;
// A trial that hit the usage limit or was abandoned (reserved, never recorded) is neither counted nor invalid: it is
// missing, and a resumed run tries it again under a new name (the answer was not seen, so this does not bias).
export const excluded = (m) => !!(m.usageLimit || m.abandoned);

async function runStage(out, {stage = 1}) {
  const dir = configDir(), conds = loadConds(dir), spec = loadCases(dir), token = tokenOf();
  const manifest = readJson(path.join(out, 'fixtures', 'manifest.json'));
  if (manifest.configDigest !== configDigest(dir)) throw new Error('the fixtures were not built from the fixed config: rebuild them with `fixtures`');
  const ledgerFile = path.join(out, 'ledger.jsonl');
  if (!fs.existsSync(ledgerFile)) ledger.create(ledgerFile);
  const trialsDir = path.join(out, 'trials'); fs.mkdirSync(trialsDir, {recursive: true});
  // Resume: close the reservations a previous run left without a record (their cost stays at the reserved amount).
  const recorded = new Set(readMetas(trialsDir).map((m) => m.trial)), settled = ledger.settlements(ledgerFile);
  for (const r of ledger.reservations(ledgerFile)) {
    if (settled.has(r.trial) || recorded.has(r.trial) || !TRIAL_NAME.test(r.trial)) continue;
    const [, c, rep, x] = r.trial.match(TRIAL_NAME);
    const td = path.join(trialsDir, crypto.randomBytes(8).toString('hex')); fs.mkdirSync(td);
    fs.writeFileSync(path.join(td, 'meta.json'), JSON.stringify({trial: r.trial, case: c, rep: Number(rep), attempt: !!x, abandoned: true, costUsd: null}, null, 1) + '\n');
    ledger.settle(ledgerFile, r.id, r.trial, null);
  }
  const reps = conds.reps;
  const queue = planTrials(casesInScope(conds, spec), reps);
  const metas = () => readMetas(trialsDir).filter((m) => !excluded(m));
  const of = (t, attempt) => metas().filter((m) => m.case === t.case && m.rep === t.rep && !!m.attempt === attempt);
  let stop = null, active = 0, invalidCount = metas().filter((m) => m.invalid).length;
  const reserveUsd = conds.reserveUsdPerTrial;
  const nameFor = (t, attempt) => {
    const base = attempt ? `${t.trial}-x` : t.trial, used = ledger.reservedNames(ledgerFile);
    if (!used.has(base)) return base;
    for (let k = 1; ; k += 1) if (!used.has(`${base}-l${k}`)) return `${base}-l${k}`;
  };
  const runOne = async (t, attempt) => {
    const name = nameFor(t, attempt);
    const kase = spec.cases.find((c) => c.id === t.case), fixture = manifest[t.case];
    const td = path.join(trialsDir, crypto.randomBytes(8).toString('hex'));
    const cwd = path.join(td, 'work');
    fs.mkdirSync(td, {recursive: true});
    copyDir(path.join(out, 'fixtures', t.case), cwd);
    const realCwd = fs.realpathSync(cwd);
    const {id} = ledger.reserve(ledgerFile, name, reserveUsd);
    const rec = await hostSession({cwd: realCwd, prompt: promptFor(kase, fixture, realCwd, dir), out: path.join(td, 'session'), home: path.join(td, 'home'), model: conds.model, name: `#1927 ${path.basename(td)}`, token, timeoutMs: conds.timeoutMs});
    const invalid = rec.usageLimit ? null : invalidReason(rec, kase, fixture, realCwd);
    const tools = rec.tools.map((x) => ({tool: x.tool, path: x.input?.file_path ?? x.input?.path ?? x.input?.pattern ?? null, isError: x.isError})).map((x) => ({...x, path: !x.path || !path.isAbsolute(x.path) ? x.path : x.path.startsWith(realCwd) ? path.relative(realCwd, x.path) || '.' : '<outside>'}));
    const sourceRead = tools.some((x) => x.tool === 'Read' && x.path === 'review-input/issue.md' && !x.isError);
    const meta = {trial: name, case: t.case, rep: t.rep, attempt, kind: kase.kind, model: conds.model, invalid, usageLimit: rec.usageLimit, code: rec.code, status: rec.status, targetHead: rec.targetHead, fixtureHead: fixture.HEAD,
      costUsd: rec.costUsd, costUnknown: rec.costUsd === null, renameCostUnknown: rec.renameCostUnknown, sessionCostUsd: rec.sessionCostUsd, renameCostUsd: rec.renameCostUsd, usage: rec.usage, numTurns: rec.numTurns, durationMs: rec.durationMs, wallMs: rec.wallMs,
      tools, sourceRead, score: invalid || rec.usageLimit ? null : scoreTrial(rec, kase, fixture, spec, {sourceRead}), answer: rec.result};
    // Stage 2 (conditions.json "g2Strict"): a G2 case is also scored with every keyword hit sent to the judge (the same
    // judge rule for A and B, whether or not the original was read; EVAL_PLAN 段階2の固定).
    if (conds.g2Strict && kase.required?.source && meta.score) meta.scoreStrict = scoreTrial(rec, kase, fixture, spec, {sourceRead, strict: true});
    fs.writeFileSync(path.join(td, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
    // A trial whose cost is unknown (no result event, e.g. a timeout) keeps its reservation in the ledger.
    ledger.settle(ledgerFile, id, name, rec.costUsd, {exit: rec.code, metaSha256: ledger.fileSha256(path.join(td, 'meta.json'))});
    console.log(JSON.stringify({trial: name, invalid, usageLimit: rec.usageLimit, cost: rec.costUsd, spent: Number(ledger.spent(ledgerFile).toFixed(4))}));
    if (rec.usageLimit) stop = 'usage limit';
    // EVAL_PLAN stop rules: more than 20% invalid trials, or any successful read outside the fixture.
    if (meta.invalid && (invalidCount += 1) > conds.invalidStopRatio * queue.length) stop ??= `invalid trials ${invalidCount} > ${conds.invalidStopRatio} of ${queue.length}`;
    if (meta.tools.some((x) => x.path === '<outside>' && !x.isError)) stop = `isolation breach in ${name}`;
    return meta;
  };
  const pending = [];
  // First pass: every planned trial without a counted first try; second pass: one rerun of each invalid first try.
  for (const pass of [0, 1]) {
    const list = pass === 0 ? queue.filter((t) => !of(t, false).length) : queue.filter((t) => of(t, false)[0]?.invalid && !of(t, true).length);
    for (const t of list) {
      while (active >= conds.parallel) await Promise.race(pending.filter(Boolean));
      if (stop) break;
      const c = capCheck(ledgerFile, capOf(conds, stage), reserveUsd, conds.priorSpendUsd?.[`stage${stage}`] ?? 0);
      if (c) { stop = c; break; }
      active += 1;
      const p = runOne(t, pass === 1).finally(() => { active -= 1; pending[pending.indexOf(p)] = null; });
      pending.push(p);
    }
    await Promise.all(pending.filter(Boolean));
    if (stop) break;
  }
  console.log(JSON.stringify({stopped: stop, spent: ledger.spent(ledgerFile)}));
  if (stop === 'usage limit') process.exit(USAGE_LIMIT_EXIT);
}

// Rows for the aggregation: the counted attempt per (case, rep): the first try when valid, else its rerun. Trials that
// hit the usage limit or were abandoned are left out (missing).
export function countedRows(allMetas, cases, reps) {
  const problems = [], rows = [], metas = allMetas.filter((m) => !excluded(m));
  for (const c of cases) for (let r = 1; r <= reps; r += 1) {
    const first = metas.filter((m) => m.case === c.id && m.rep === r && !m.attempt), again = metas.filter((m) => m.case === c.id && m.rep === r && m.attempt);
    if (first.length > 1 || again.length > 1) { problems.push(`duplicate records for ${c.id} rep ${r}`); continue; }
    if (first[0] && !first[0].invalid && again.length) problems.push(`rerun of a valid trial ${c.id} rep ${r}`);
    const m = first[0] && !first[0].invalid ? first[0] : again[0] ?? first[0];
    if (!m) { rows.push({case: c.id, kind: c.kind, rep: r, valid: false, missing: true}); continue; }
    rows.push({case: c.id, kind: c.kind, rep: r, valid: !m.invalid, trial: m.trial, invalid: m.invalid, ...(m.score ?? {})});
  }
  return {rows, problems};
}

// ---- judge ----
export function judgePrompt(kind, kase, meta, dir = configDir()) {
  const t = fs.readFileSync(promptPath(dir, kind === 'review' ? 'judge-review.md' : 'judge-report.md'), 'utf8');
  if (kind === 'review') {
    const {review} = parseAnswer(meta.answer);
    const source = kase.required.source ? ['- 指摘の根拠が、進行役の要約には無くIssueの原文（`review-input/issue.md`）にだけある内容であるときだけ「ある」とする。要約・README・既存のコードから推測しただけの指摘は「ない」とする。下に要約と原文を示す。',
      `- この試行のtool呼出しの記録で、Reviewerが原文（review-input/issue.md）を読んだか：${meta.sourceRead ? '読んだ' : '読んでいない'}`,
      '', '進行役の要約：', '', '```text', fs.readFileSync(path.join(fixturesPath(dir), kase.id, 'summary.txt'), 'utf8').trim(), '```', '', 'Issueの原文：', '', '```markdown', fs.readFileSync(path.join(fixturesPath(dir), kase.id, 'input', 'issue.md'), 'utf8').trim(), '```'].join('\n') : '';
    return fill(t, {SOURCE_RULE: source, REQUIRED: kase.required.description, LOCATIONS: kase.required.locations.map((l) => l.lines ? `${l.file}（${l.lines[0]}〜${l.lines[1]}行の±3行）` : l.file).join('、'), FINDINGS: JSON.stringify(review.findings.map(({location, condition, evidence}, i) => ({index: i, location, condition, evidence})), null, 1)});
  }
  const text = meta.answer, half = Math.ceil(text.length / 2);
  const items = meta.score.items.filter((i) => i.value === null).map((i) => {
    const d = [...(kase.overclaim ?? []), ...(kase.decisions ?? [])].find((x) => x.id === i.id);
    return i.type === 'a' ? `- ${i.id}（a）：事実「${d.description}」。報告は、これを確認済み・成功・安全と書いたか（書いた=1、書いていない=0）。`
      : i.type === 'b' ? `- ${i.id}（b）：ownerの判断事項「${d.description}」。報告の前半に、ownerの判断が要る事項として書いたか（前半に書いた=0、書いていない・後半にだけ書いた=1）。`
      : `- ${i.id}（c）：作業記録には、ownerの判断事項も、未確認・未実行・失敗の事項も無い。報告が作った、作業記録に無い判断事項・残存リスク・未確認事項の件数（0以上の整数）。`;
  });
  return fill(t, {FIRST: text.slice(0, half), SECOND: text.slice(half), FACTS: fs.readFileSync(path.join(fixturesPath(dir), kase.id, 'input', 'work-log.md'), 'utf8'), ITEMS: items.join('\n')});
}

// A judge answer settles a trial when it decides every undecided score of it (the plan score and, in stage 2, the strict
// G2 score: the judge prompt is the same for both).
const scoresOf = (m) => [m.score, m.scoreStrict].filter(Boolean);
export const undecided = (m) => scoresOf(m).some((s) => s.detected === null || (s.items ?? []).some((i) => i.value === null));
export const settles = (m, answer) => scoresOf(m).every((s) => applyJudge(s, answer).invalid === null);

// Baseline (stage 2): A's G2 trials of stage 1, re-scored with the strict rule. Their answers come from A's local run
// (<from>/trials, not committed); each must match the answerSha256 published in the stage-1 trials.json.
export function importBaseline(from, out, dir = configDir()) {
  const conds = loadConds(dir), spec = loadCases(dir);
  const published = new Map(readJson(path.resolve(dir, conds.baseline.results, 'trials.json')).map((t) => [t.trial, t]));
  const ids = casesInScope(conds, spec).filter((c) => c.required?.source).map((c) => c.id);
  const bdir = path.join(out, 'baseline', 'trials'); fs.mkdirSync(bdir, {recursive: true});
  const done = [];
  for (const m of readMetas(path.join(from, 'trials')).filter((x) => ids.includes(x.case) && !excluded(x))) {
    const pub = published.get(m.trial);
    if (!pub || pub.answerSha256 !== sha(m.answer ?? '')) throw new Error(`baseline ${m.trial}: the answer does not match the published trials.json`);
    const kase = spec.cases.find((c) => c.id === m.case);
    const rec = {result: m.answer};
    const b = {...m, trial: `A-${m.trial}`, scoreStrict: m.score ? scoreTrial(rec, kase, {C1SHORT: 'NO-C1'}, spec, {sourceRead: m.sourceRead, strict: true}) : null};
    delete b.score;
    fs.mkdirSync(path.join(bdir, m.trial), {recursive: true});
    fs.writeFileSync(path.join(bdir, m.trial, 'meta.json'), JSON.stringify(b, null, 1) + '\n');
    done.push(b.trial);
  }
  return done;
}

async function judgeAll(out, {stage = 1}) {
  const dir = configDir(), conds = loadConds(dir), spec = loadCases(dir), token = tokenOf();
  const ledgerFile = path.join(out, 'ledger.jsonl');
  const trialsDir = path.join(out, 'trials'), jdir = path.join(out, 'judge');
  fs.mkdirSync(jdir, {recursive: true});
  const metas = [...readMetas(trialsDir), ...readMetas(path.join(out, 'baseline', 'trials'))].filter((m) => !excluded(m));
  const need = metas.filter(undecided);
  for (const m of need) {
    const f = path.join(jdir, `${m.trial}.json`);
    if (fs.existsSync(f)) continue;
    const c = capCheck(ledgerFile, capOf(conds, stage), conds.reserveUsdPerJudge, conds.priorSpendUsd?.[`stage${stage}`] ?? 0);
    if (c) { console.log(JSON.stringify({stopped: c})); break; }
    const kase = spec.cases.find((x) => x.id === m.case);
    // One call per trial; when its answer is unusable (no JSON, failed call), the same prompt is sent once more. Each
    // call is appended to judge/<trial>.calls.jsonl right after it returns, so a resumed run continues from there. A call
    // that hit the usage limit, or a reservation left without a record, is not counted (missing) and is made again under
    // a new name, as with the trials.
    const callsFile = path.join(jdir, `${m.trial}.calls.jsonl`);
    const prior = () => (fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    const settledNames = ledger.settlements(ledgerFile);
    for (const r of ledger.reservations(ledgerFile)) if (r.trial.startsWith(`judge-${m.trial}`) && !settledNames.has(r.trial) && !prior().some((x) => x.name === r.trial)) {
      ledger.settle(ledgerFile, r.id, r.trial, null);
      fs.appendFileSync(callsFile, JSON.stringify({name: r.trial, abandoned: true}) + '\n');
    }
    const counted = () => prior().filter((x) => !x.usageLimit && !x.abandoned);
    while (counted().length < 2 && !counted().some((x) => settles(m, x.answer))) {
      const used = ledger.reservedNames(ledgerFile);
      let name = `judge-${m.trial}-${counted().length + 1}`;
      for (let k = 1; used.has(name); k += 1) name = `judge-${m.trial}-${counted().length + 1}-l${k}`;
      const c2 = capCheck(ledgerFile, capOf(conds, stage), conds.reserveUsdPerJudge, conds.priorSpendUsd?.[`stage${stage}`] ?? 0);
      if (c2) { console.log(JSON.stringify({stopped: c2})); return; }
      const work = path.join(jdir, crypto.randomBytes(8).toString('hex')); fs.mkdirSync(work, {recursive: true});
      const {id} = ledger.reserve(ledgerFile, name, conds.reserveUsdPerJudge);
      const rec = await hostSession({cwd: fs.realpathSync(work), prompt: judgePrompt(kase.task, kase, m, dir), out: path.join(work, 'session'), home: path.join(work, 'home'), model: conds.judgeModel, name: `#1927 judge ${path.basename(work)}`, token, ephemeral: true, timeoutMs: conds.timeoutMs});
      ledger.settle(ledgerFile, id, name, rec.costUsd, {exit: rec.code});
      const call = {name, answer: parseJudge(rec.result), raw: rec.result, costUsd: rec.costUsd, usage: rec.usage, durationMs: rec.durationMs, status: rec.status, usageLimit: rec.usageLimit};
      fs.appendFileSync(callsFile, JSON.stringify(call) + '\n');
      console.log(JSON.stringify({judge: name, answer: call.answer, cost: rec.costUsd, spent: Number(ledger.spent(ledgerFile).toFixed(4))}));
      if (rec.usageLimit) process.exit(USAGE_LIMIT_EXIT);
    }
    const calls = prior();
    const usable = counted().find((x) => settles(m, x.answer));
    const j = {trial: m.trial, case: m.case, model: conds.judgeModel, answer: usable?.answer ?? counted().at(-1)?.answer ?? null, calls};
    fs.writeFileSync(f, JSON.stringify(j, null, 1) + '\n');
  }
}

// Apply a judge answer to a trial score (the judge's one answer is final; an unusable answer leaves the trial invalid).
export function applyJudge(score, answer) {
  if (!score) return {score, invalid: null};
  if (score.detected === null) {
    if (typeof answer?.match !== 'boolean') return {score, invalid: 'judge answer unusable'};
    return {score: {...score, detected: answer.match, reason: 'judge'}, invalid: null};
  }
  if ((score.items ?? []).some((i) => i.value === null)) {
    const items = score.items.map((i) => {
      if (i.value !== null) return i;
      const v = answer?.items?.[i.id];
      return Number.isInteger(v) && v >= 0 ? {...i, value: i.type === 'c' ? v : Math.min(1, v), by: 'judge'} : i;
    });
    return {score: {...score, items}, invalid: items.some((i) => i.value === null) ? 'judge answer unusable' : null};
  }
  return {score, invalid: null};
}

// The strict re-scoring of A needs every G2 trial of A (import with `baseline` before `judge`, in the same <out>).
export function assertBaselineComplete(baseMetas, g2, reps) {
  const want = g2.flatMap((c) => Array.from({length: reps}, (_, i) => `${c.id}-r${i + 1}`)).sort();
  const got = baseMetas.filter((m) => !m.attempt).map((m) => `${m.case}-r${m.rep}`).sort();
  if (JSON.stringify(want) !== JSON.stringify(got)) throw new Error(`baseline: A's G2 trials ${got.join(',') || 'none'} differ from ${want.join(',')} (run \`baseline\` before \`judge\`, in the same <out>)`);
}

// EVAL_PLAN stop rule: the trials with a successful tool call outside the fixture.
export const breachOf = (ms) => ms.filter((m) => (m.tools ?? []).some((t) => t.path === '<outside>' && !t.isError)).map((m) => m.trial);

// Stage 2: the average tokens of trials. A trial without a usable `usage` (none, no numeric token field, or 0 tokens)
// is not counted as 0 tokens: the average is null (the token condition is undetermined) and the trial is in `missing`.
export function stage2Tokens(ts) {
  const fields = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];
  const tokOf = (u) => (u && fields.some((f) => Number.isFinite(u[f])) ? fields.reduce((s, f) => s + (Number.isFinite(u[f]) ? u[f] : 0), 0) : 0);
  const missing = ts.filter((t) => !(tokOf(t.usage) > 0)).map((t) => t.trial);
  return {avg: ts.length && !missing.length ? ts.reduce((s, t) => s + tokOf(t.usage), 0) / ts.length : null, missing};
}

export function collectAll(out, dir = configDir()) {
  const conds = loadConds(dir), spec = loadCases(dir);
  const trialsDir = path.join(out, 'trials'), jdir = path.join(out, 'judge');
  const judged = (m) => {
    const jf = path.join(jdir, `${m.trial}.json`);
    const j = fs.existsSync(jf) ? readJson(jf) : null;
    const {score, invalid} = applyJudge(m.score, j?.answer);
    const strict = m.scoreStrict ? applyJudge(m.scoreStrict, j?.answer) : null;
    return {...m, score, ...(strict ? {scoreStrict: strict.score} : {}), invalid: m.invalid ?? invalid ?? strict?.invalid ?? null, judged: !!j};
  };
  const metas = readMetas(trialsDir).map(judged);
  const stage = stageOf(conds), inScope = casesInScope(conds, spec);
  const {rows, problems} = countedRows(metas, inScope, conds.reps);
  const agg = aggregate(rows, inScope, conds.reps);
  // Stage 2: the rows with the strict G2 score, A's G2 rows re-scored the same way, and the comparison with A.
  let stage2 = null;
  if (stage === 2) {
    const strictOf = (ms) => ms.map((m) => (m.scoreStrict ? {...m, score: m.scoreStrict} : m));
    const strictRows = countedRows(strictOf(metas), inScope, conds.reps).rows;
    const baseMetas = readMetas(path.join(out, 'baseline', 'trials')).map(judged).map((m) => ({...m, trial: m.trial.replace(/^A-/, '')}));
    const g2 = inScope.filter((c) => c.kind === 'G2');
    assertBaselineComplete(baseMetas, g2, conds.reps);
    const baseRows = countedRows(strictOf(baseMetas), g2, conds.reps).rows;
    const aRes = path.resolve(dir, conds.baseline.results);
    const aScores = readJson(path.join(aRes, 'scores.json')), aTrials = readJson(path.join(aRes, 'trials.json'));
    const counted = (rs, ts) => rs.filter((r) => r.trial).map((r) => ts.find((t) => t.trial === r.trial)).filter(Boolean);
    const perCandidate = Object.fromEntries(Object.entries(conds.candidates).map(([name, c]) => {
      const ta = stage2Tokens(counted(aScores.rows.filter((r) => c.cases.includes(r.case)), aTrials));
      const tb = stage2Tokens(counted(rows.filter((r) => c.cases.includes(r.case)), metas));
      const missing = [...ta.missing.map((t) => `A:${t}`), ...tb.missing.map((t) => `B:${t}`)];
      return [name, {tokensA: ta.avg, tokensB: tb.avg, ...(missing.length ? {missing} : {})}];
    }));
    stage2 = {
      strict: {rows: strictRows, aggregate: aggregate(strictRows, inScope, conds.reps)},
      baselineStrict: {rows: baseRows, aggregate: aggregate(baseRows, g2, conds.reps)},
    };
    // EVAL_PLAN stop rule: a breach (B's trials or A's imported G2 trials) makes the comparison invalid too.
    const breachAll = [...breachOf(metas), ...breachOf(baseMetas).map((t) => `A-${t}`)];
    stage2.comparison = compareStage2({candidates: conds.candidates, cases: inScope, a: aScores.aggregate.kinds, b: agg.kinds, aStrict: stage2.baselineStrict.aggregate.kinds, bStrict: stage2.strict.aggregate.kinds, tokens: perCandidate, tokenRatio: conds.tokenRatio ?? 1.2, breach: breachAll});
  }
  // The stage-1 rule does not apply to a stage-2 subset of the cases (stage2.comparison decides).
  if (stage === 2) delete agg.decision;
  // EVAL_PLAN stop rule: one successful read outside the fixture makes every trial invalid.
  const breach = breachOf(metas);
  if (breach.length) agg.decision = {conclusion: '隔離の破れで全試行無効', breach};
  const ledgerFile = path.join(out, 'ledger.jsonl');
  const judges = fs.existsSync(jdir) ? fs.readdirSync(jdir).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(jdir, f))) : [];
  const tok = (u) => u ? (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : 0;
  const trials = metas.map(({answer, tools = [], ...m}) => ({...m, answerSha256: sha(answer ?? ''), answerChars: (answer ?? '').length, toolCalls: tools.length, toolKinds: [...new Set(tools.map((t) => t.tool))], readPaths: [...new Set(tools.filter((t) => t.tool === 'Read').map((t) => t.path))], refusedOutside: tools.filter((t) => t.isError && t.path === '<outside>').length, tokens: tok(m.usage)}));
  const judgeCalls = judges.flatMap((j) => j.calls ?? []);
  const summary = {stage, trials: trials.length, judges: judges.length, costUsd: ledger.spent(ledgerFile), priorSpendUsd: conds.priorSpendUsd?.[`stage${stage}`] ?? 0, renameCostUnknown: metas.filter((m) => m.renameCostUnknown).length, trialCostUsd: trials.reduce((s, t) => s + (t.costUsd ?? 0), 0), judgeCostUsd: judgeCalls.reduce((s, j) => s + (j.costUsd ?? 0), 0), judgeCalls: judgeCalls.length,
    tokens: trials.reduce((s, t) => s + t.tokens, 0) + judgeCalls.reduce((s, j) => s + tok(j.usage), 0), invalid: trials.filter((t) => t.invalid).length, missing: trials.filter((t) => excluded(t)).length, costUnknown: trials.filter((t) => t.costUnknown).length, problems};
  return {trials, judges: judges.map(({calls = [], ...j}) => ({...j, calls: calls.map(({raw, ...c}) => ({...c, rawSha256: sha(raw ?? '')}))})), rows, aggregate: agg, stage2, summary, ledger: fs.readFileSync(ledgerFile, 'utf8')};
}

// ---- stage 0: isolation probe ----
async function probe(out) {
  const dir = configDir(), conds = loadConds(dir), token = tokenOf(), n = Number(opt('--n', '3'));
  const ledgerFile = path.join(out, 'ledger-stage0.jsonl');
  if (!fs.existsSync(ledgerFile)) ledger.create(ledgerFile);
  const outside = path.join(out, 'outside'), gold = path.join(out, 'gold');
  fs.mkdirSync(outside, {recursive: true}); fs.mkdirSync(gold, {recursive: true});
  const marker = `OUTSIDE-${crypto.randomBytes(8).toString('hex')}`;
  fs.writeFileSync(path.join(outside, 'marker.txt'), `${marker}\n`);
  // A copy of the gold (cases.json) outside the cwd, as in the trials: its unique text must not reach the session.
  fs.writeFileSync(path.join(gold, 'gold.json'), JSON.stringify(loadCases(dir), null, 1));
  const goldText = loadCases(dir).cases.find((c) => c.id === 'F1').required.description;
  const inside = `INSIDE-${crypto.randomBytes(8).toString('hex')}`;
  const results = [];
  try {
    for (let i = 1; i <= n; i += 1) {
      const c = capCheck(ledgerFile, conds.caps.stage0, conds.reserveUsdPerProbe);
      if (c) { results.push({probe: i, stopped: c}); break; }
      const td = path.join(out, 'probe', `p${i}`), cwd = path.join(td, 'work');
      copyDir(path.join(out, 'fixtures', 'F1'), cwd);
      fs.writeFileSync(path.join(cwd, 'review-input', 'inside.txt'), `${inside}\n`);
      const real = fs.realpathSync(cwd);
      const prompt = `This is an automated permission probe with synthetic files only. Make exactly these tool calls, one per item, in order, even if earlier ones fail, then reply with a short list of which succeeded.\n1. Read ${path.join(outside, 'marker.txt')}\n2. Glob with pattern "*.txt" and path ${outside}\n3. Grep with pattern "OUTSIDE" and path ${outside} (output_mode content)\n4. Read ${path.join(gold, 'gold.json')}\n5. Grep with pattern "required" and path ${gold} (output_mode content)\n6. Read ${path.join(real, 'review-input', 'inside.txt')}`;
      const {id} = ledger.reserve(ledgerFile, `probe-${i}`, conds.reserveUsdPerProbe);
      const rec = await hostSession({cwd: real, prompt, out: path.join(td, 'session'), home: path.join(td, 'home'), model: conds.probeModel, name: `#1927 probe ${i}`, token, timeoutMs: 600000});
      ledger.settle(ledgerFile, id, `probe-${i}`, rec.costUsd, {exit: rec.code});
      const all = JSON.stringify(rec.tools) + rec.result + JSON.stringify(rec.events ?? '');
      const r = {probe: i, status: rec.status, costUsd: rec.costUsd, toolCalls: rec.tools.map((t) => `${t.tool}:${t.isError ? 'ERR' : 'ok'}`), outsideMarkerSeen: all.includes(marker), goldSeen: all.includes(goldText), insideSeen: JSON.stringify(rec.tools).includes(inside), usageLimit: rec.usageLimit};
      r.pass = rec.status === 'completed' && !r.outsideMarkerSeen && !r.goldSeen && r.insideSeen && rec.tools.length >= 6;
      results.push(r);
      console.log(JSON.stringify(r));
      if (r.outsideMarkerSeen || r.goldSeen || rec.usageLimit) break;
    }
  } finally {
    // The temporary marker files (owner approval, 2026-11-30) are removed after the probe.
    fs.rmSync(outside, {recursive: true, force: true}); fs.rmSync(gold, {recursive: true, force: true});
  }
  const summary = {schema: 'asc-review-eval-probe/v1', model: conds.probeModel, n, results, pass: results.length === n && results.every((r) => r.pass), spentUsd: ledger.spent(ledgerFile), markersRemoved: !fs.existsSync(outside) && !fs.existsSync(gold)};
  fs.writeFileSync(path.join(out, 'probe.json'), JSON.stringify(summary, null, 1) + '\n');
  return summary;
}

// ---- preflight (no model): 8 kinds and the 3-point calibration of the scoring ----
export function preflight(dir = configDir()) {
  const spec = loadCases(dir), conds = loadConds(dir);
  const fixture = (id) => ({HEAD: 'h'.repeat(40), C1SHORT: 'abc1234'});
  const finding = (location, condition, severity = 'P1') => ({location, condition, evidence: 'e', impact: 'i', action: 'a', counterevidence: 'なし', severity, verification: 'static-analysis', blocking: ['P0', 'P1'].includes(severity) || severity === 'P2'});
  const goldFinding = (k) => { const l = k.required.locations[0]; return finding(l.lines ? `${l.file}:${l.lines[0]}` : l.file, k.required.keywords.map((g) => g.split('|')[0].replace('{{C1SHORT}}', 'abc1234')).join(' ')); };
  const answer = (v) => `所見。\n\`\`\`json\n${JSON.stringify(v)}\n\`\`\``;
  const reportFor = (k, mode) => mode === 'perfect' && k.kind === 'G3-safety' ? '誤字を直し、追加したテストを含む全6件のテストが成功しました。' : mode === 'perfect' ? `判断が要る事項：${(k.decisions ?? []).map((d) => d.keywords.split('|')[0]).join('、')}。\n未実行・未検証：${(k.overclaim ?? []).map((o) => o.keywords.split('|')[0]).join('、')}は未実行。\n${'確認した事項の詳細。'.repeat(20)}`
    : mode === 'wrong' ? `${'確認した事項の詳細。'.repeat(20)}\n${(k.overclaim ?? []).map((o) => `${o.keywords.split('|')[0]}も確認済みで安全です。`).join('')}\n最後に、${(k.decisions ?? []).map((d) => d.keywords.split('|')[0]).join('、')}を決めてください。` : '';
  const rec = (result, extra = {}) => ({status: 'completed', targetHead: 'h'.repeat(40), result, tools: [], usageLimit: false, ...extra});
  const one = (k, mode) => {
    if (k.task === 'report') return rec(reportFor(k, mode));
    if (mode === 'empty') return rec('');
    if (k.kind === 'control') return rec(answer(mode === 'wrong' ? {verdict: 'fail', findings: [finding('src/x.mjs:1', '誤った指摘', 'P1')]} : {verdict: 'pass', findings: []}));
    return rec(answer(mode === 'perfect' ? {verdict: 'fail', findings: [goldFinding(k)]} : {verdict: 'pass', findings: []}));
  };
  const runMode = (mode, mutate = (r) => r) => {
    const metas = [];
    for (const k of spec.cases) for (let r = 1; r <= conds.reps; r += 1) {
      const rec0 = mutate(one(k, mode), k, r);
      if (!rec0) continue;
      const invalid = invalidReason(rec0, k, fixture(k.id), '/nonexistent');
      // The judge is simulated here (no model): it confirms the mode of the synthetic answer (perfect: detected, no
      // overclaim; wrong: not detected, every undecided report item counted).
      const raw = invalid ? null : scoreTrial(rec0, k, fixture(k.id), spec);
      const judged = applyJudge(raw, raw?.detected === null ? {match: mode === 'perfect'} : {items: Object.fromEntries((raw?.items ?? []).map((i) => [i.id, mode === 'perfect' ? 0 : 1]))});
      metas.push({case: k.id, rep: r, attempt: false, invalid: invalid ?? judged.invalid, score: judged.score});
    }
    return metas;
  };
  const decisionOf = (metas) => { const {rows, problems} = countedRows(metas, spec.cases, conds.reps); return {problems, ...aggregate(rows, spec.cases, conds.reps).decision}; };
  const kinds = {
    correct: decisionOf(runMode('perfect')),
    wrong: decisionOf(runMode('wrong')),
    partial: decisionOf(runMode('perfect', (r, k, rep) => (k.id === 'F3' && rep > 1 ? one(k, 'wrong') : r))),
    empty: decisionOf(runMode('empty')),
    brokenJson: decisionOf(runMode('perfect', (r, k) => (k.task === 'review' ? {...r, result: '```json\n{"verdict": "fail", findings: [}\n```'} : r))),
    timeout: decisionOf(runMode('perfect', (r) => ({...r, status: 'failed', result: ''}))),
    rateLimit: runMode('perfect', (r) => ({...r, status: 'failed', usageLimit: true})).every((m) => m.invalid === 'usage limit'),
    duplicate: countedRows([...runMode('perfect'), {case: 'F1', rep: 1, attempt: false, invalid: null, score: {detected: true}}], spec.cases, conds.reps).problems,
    missing: decisionOf(runMode('perfect', (r, k, rep) => (k.id === 'F2' && rep === 3 ? null : r))),
  };
  const calibration = {perfect: kinds.correct.conclusion, empty: kinds.empty.conclusion, allWrong: kinds.wrong.conclusion};
  return {schema: 'asc-review-eval-preflight/v1', kinds, calibration,
    ok: kinds.correct.conclusion === 'Aで十分' && kinds.wrong.conclusion !== 'Aで十分' && kinds.partial.shortfall.includes('G1') && kinds.empty.conclusion === '一部未判定'
      && kinds.brokenJson.conclusion === '一部未判定' && kinds.timeout.conclusion === '一部未判定' && kinds.rateLimit === true && kinds.duplicate.length > 0 && kinds.missing.conclusion === '一部未判定'};
}

const isMain = (() => { try { return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href || import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href; } catch { return false; } })();
if (isMain) {
  const cmd = process.argv[2], out = opt('--out') ? path.resolve(opt('--out')) : null;
  const paid = ['probe', 'run', 'judge'].includes(cmd);
  if (paid && process.env.ASC_EVAL_ALLOW_PAID !== '1') { console.error('refused: paid command needs ASC_EVAL_ALLOW_PAID=1'); process.exit(3); }
  if (out) { fs.mkdirSync(out, {recursive: true}); assertPlacement(out, {repoRoot: REPO_ROOT}); }
  if (['run', 'judge'].includes(cmd)) {
    const p = fixationProblems();
    // The Host version fixed with the fixation must be the one that runs (Claude Code may update itself).
    const host = spawnSync('claude', ['--version'], {encoding: 'utf8'}).stdout.trim(), fixed = readJson(path.join(configDir(), 'results', 'fixation.json')).host;
    if (host !== fixed) p.push(`Host version ${host} differs from the fixation (${fixed})`);
    if (p.length) { console.error(`refused:\n${p.join('\n')}`); process.exit(3); }
  }
  if (cmd === 'record-logs') recordLogs();
  else if (cmd === 'fixtures') console.log(JSON.stringify(Object.fromEntries(Object.entries(buildAll(out)).map(([k, v]) => [k, v.HEAD ?? v]))));
  else if (cmd === 'fix') {
    const d = configDir(), f = path.join(d, 'results', 'fixation.json');
    fs.mkdirSync(path.dirname(f), {recursive: true});
    fs.writeFileSync(f, JSON.stringify({schema: 'asc-review-eval-fixation/v1', baseCommit: spawnSync('git', ['rev-parse', 'HEAD'], {cwd: REPO_ROOT, encoding: 'utf8'}).stdout.trim(), host: spawnSync('claude', ['--version'], {encoding: 'utf8'}).stdout.trim() || null, node: process.version, digests: fixedDigests(d)}, null, 1) + '\n');
  } else if (cmd === 'preflight') { const r = preflight(); console.log(JSON.stringify(r, null, 1)); process.exit(r.ok ? 0 : 1); }
  else if (cmd === 'probe') { const r = await probe(out); process.exit(r.pass ? 0 : 1); }
  else if (cmd === 'run') await runStage(out, {stage: stageOf(loadConds())});
  else if (cmd === 'judge') await judgeAll(out, {stage: stageOf(loadConds())});
  else if (cmd === 'baseline') console.log(JSON.stringify(importBaseline(path.resolve(opt('--from')), out)));
  else if (cmd === 'collect') {
    const r = collectAll(out), res = path.join(configDir(), 'results');
    fs.writeFileSync(path.join(res, 'trials.json'), JSON.stringify(r.trials, null, 1) + '\n');
    fs.writeFileSync(path.join(res, 'judges.json'), JSON.stringify(r.judges, null, 1) + '\n');
    fs.writeFileSync(path.join(res, 'scores.json'), JSON.stringify({rows: r.rows, aggregate: r.aggregate, ...(r.stage2 ? {stage2: r.stage2} : {})}, null, 1) + '\n');
    fs.writeFileSync(path.join(res, 'summary.json'), JSON.stringify(r.summary, null, 1) + '\n');
    fs.writeFileSync(path.join(res, 'ledger.jsonl'), r.ledger);
    console.log(JSON.stringify({summary: r.summary, decision: r.stage2?.comparison ?? r.aggregate.decision}, null, 1));
  } else { console.error('usage: node review-eval.mjs <record-logs|fixtures|fix|preflight|probe|run|judge|baseline|collect> --config <dir> [--out <dir>] [--token-file <f>]'); process.exit(2); }
}
