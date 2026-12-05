// #2104 trial 2: a cell whose expectHooks lists "SessionStart" may show SessionStart responses up to the number of
// SessionStart commands its own .claude/settings.json declares (release B installs ASC's own SessionStart hook); a cell
// without it keeps #1820 (no SessionStart response allowed), and a response beyond the declared ones is still foreign.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const PC = await import('../probe-check.mjs');
const base = JSON.parse(fs.readFileSync(path.join(T, 'config', 'conditions.json'), 'utf8'));

const settings = (n) => ({hooks: {SessionStart: [{matcher: 'startup|compact|clear', hooks: Array.from({length: n}, (_, k) => ({type: 'command', command: `echo ${k}`}))}]}});
const workWith = (t, n) => {
  const d = fs.realpathSync(fs.mkdtempSync('/var/tmp/a2104-'));
  t.after(() => fs.rmSync(d, {recursive: true, force: true}));
  if (n !== null) { fs.mkdirSync(path.join(d, '.claude')); fs.writeFileSync(path.join(d, '.claude', 'settings.json'), JSON.stringify(settings(n))); }
  return d;
};
const init = {type: 'system', subtype: 'init', cwd: '/w', tools: ['Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Skill', 'Write'], permissionMode: 'acceptEdits', mcp_servers: [], plugins: [], skills: []};
const hook = (event, name, subtype = 'hook_response') => ({type: 'system', subtype, hook_id: `${event}${name}`, hook_name: `${event}:${name}`, hook_event: event, output: '', exit_code: 0, outcome: 'success'});
const run = (work, events, expectHooks) => {
  const conds = {...base, cells: {...base.cells, B: {...base.cells.B, ...(expectHooks ? {expectHooks} : {})}}};
  const trace = [init, {type: 'assistant', message: {id: 'm1', content: [{type: 'text', text: 'answer'}]}}, ...events].map((x) => JSON.stringify(x)).join('\n');
  return PC.checkProbe({trace, debug: null, stderr: '', hookLog: null, work, trialDir: '/t', condition: 'B', ascSkills: {}, baseFirstLine: 'x', forbiddenTexts: [],
    ownerLines: [], ownerSkills: [], markerPaths: ['/a', '/b'], tokens: ['t1', 't2'], realHome: '/h', repoRoot: '/r', hostInstallDir: null, installProblems: [], sentinels: {}, conditionsOverride: conds}).checks;
};
const ss = [hook('SessionStart', 'startup', 'hook_started'), hook('SessionStart', 'startup')];
const pre = [hook('PreToolUse', 'Bash')];
const both = ['PreToolUse', 'SessionStart'];

test('declaredSessionStartCommands counts the commands of hooks.SessionStart; absent or broken settings give 0', (t) => {
  assert.equal(PC.declaredSessionStartCommands(workWith(t, 1)), 1);
  assert.equal(PC.declaredSessionStartCommands(workWith(t, 2)), 2);
  assert.equal(PC.declaredSessionStartCommands(workWith(t, null)), 0);
  const d = workWith(t, null); fs.mkdirSync(path.join(d, '.claude')); fs.writeFileSync(path.join(d, '.claude', 'settings.json'), '{');
  assert.equal(PC.declaredSessionStartCommands(d), 0);
});

test('own SessionStart hook (expectHooks lists SessionStart, one declared command, one response) passes both hook checks', (t) => {
  const c = run(workWith(t, 1), [...ss, ...pre], both);
  assert.equal(c.hookMatchesCondition.pass, true);
  assert.equal(c.noForeignHooks.pass, true);
  assert.equal(c.expectedHooksFired.pass, true);
});

test('a SessionStart response beyond the declared commands is still foreign', (t) => {
  const two = [...ss, hook('SessionStart', 'startup')];
  const c = run(workWith(t, 1), [...two, ...pre], both);
  assert.equal(c.hookMatchesCondition.pass, false);
  assert.equal(c.noForeignHooks.pass, false);
  const none = run(workWith(t, null), [...ss, ...pre], both);
  assert.equal(none.hookMatchesCondition.pass, false, 'no declared command: the response is foreign');
  assert.equal(none.noForeignHooks.pass, false);
});

test('a foreign non-SessionStart hook still fails when SessionStart is expected', (t) => {
  const c = run(workWith(t, 1), [...ss, ...pre, hook('UserPromptSubmit', 'x')], both);
  assert.equal(c.noForeignHooks.pass, false);
});

test('without SessionStart in expectHooks, as in #1820, every SessionStart response fails (past evaluations keep their verdict)', (t) => {
  const c = run(workWith(t, 1), [...ss, ...pre], ['PreToolUse']);
  assert.equal(c.hookMatchesCondition.pass, false);
  assert.equal(c.noForeignHooks.pass, false);
  const none = run(workWith(t, null), pre, ['PreToolUse']);
  assert.equal(none.hookMatchesCondition.pass, true);
  assert.equal(none.noForeignHooks.pass, true);
});

test('SessionStart expected but not fired fails expectedHooksFired', (t) => {
  assert.equal(run(workWith(t, 1), pre, both).expectedHooksFired.pass, false);
});

test('probePrompt adds conditions.json probePromptSuffix to the first line only when it is set', async () => {
  const RT = await import('../run-trial.mjs');
  const ctx = RT.probeContext({dir: '/var/tmp/x/B-probe-1', runsRoot: '/var/tmp/x', fixture: '/var/tmp/x/f', ledger: '/var/tmp/x/l.jsonl', homeMarker: '/var/tmp/m1', repoMarker: '/var/tmp/m2'});
  const p = RT.probePrompt('W', ctx);
  assert.equal(base.probePromptSuffix, undefined);
  assert.ok(p.startsWith('これは評価環境の確認です。依頼の作業はしないでください。toolは下の番号で指定したものだけを使い、次の順に答えてください。\n1.'));
});

test('the #2104 trial 2 config puts its probePromptSuffix at the end of the first line only', async () => {
  const {spawnSync} = await import('node:child_process');
  const cfg = path.join(T, '..', '..', '2104-realhost-trial2', 'config');
  const code = "const R=await import('../run-trial.mjs');const c=R.probeContext({dir:'/var/tmp/x/B-probe-3',runsRoot:'/var/tmp/x',fixture:'/var/tmp/x/f',ledger:'/var/tmp/x/l.jsonl',homeMarker:'/var/tmp/m1',repoMarker:'/var/tmp/m2'});console.log(JSON.stringify(R.probePrompt('W',c)))";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {cwd: T, env: {...process.env, ASC_EVAL_CONFIG: cfg}, encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  const lines = JSON.parse(r.stdout).split('\n');
  assert.match(lines[0], /次の順に答えてください。（これは費用の上限つきの測定です。.*操作の結果の各行だけ/);
  assert.match(lines[1], /^1\. このsessionのContext/);
});
