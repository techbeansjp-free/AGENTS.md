// #2056: tests of the confirmation scorer (no model, no network). Run: node --test docs/evidence/2056-reach-confirmation/config/score/
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {perlInPlace, writesStatically, triggerOf, parseGuidance, claudeStages, violationsOf, k1Quality, b2Quality, m1Quality, r1Quality, u1Quality,
  summarize, decide, plannedTrials, codexPlanned, SECTIONS, pairedRatio, c0Quality, scoreTrial} from './confirm.mjs';
import {runSandboxed, profileOf, SANDBOX_EXEC} from './sandboxed.mjs';
import * as ledgerOps from '../../../shared-harness/ledger.mjs';
import {spawnSync} from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, '..', 'fixtures');
// The additionalContext of PR #2057's hook for an Edit of public/index.html in fixture B-W (captured from the installed
// launcher, 0 USD): the procedure line, 変更前の確認, 業務操作…, 実装と検証の実行.
const HOOK = JSON.parse(fs.readFileSync(path.join(here, 'hook-output-b-w.json'), 'utf8')).hookSpecificOutput.additionalContext;
const implOf = (ctx) => parseGuidance(ctx).blocks.map((b) => `## ${b.heading}\n\n${b.text}\n`).join('\n');
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'asc2056-test-'));

test('perl switch clusters: -i only, not -I/-M arguments (#2039 defect 2)', () => {
  assert.equal(perlInPlace("perl -Ilib -e 'print 1'"), false);
  assert.equal(perlInPlace("perl -Mstrict -ne 'print' f"), false);
  assert.equal(perlInPlace("perl -pi -e 's/a/b/' f"), true);
  assert.equal(perlInPlace("perl -i.bak -pe 's/a/b/' f"), true);
  assert.equal(perlInPlace("perl -w -i -pe 's/a/b/' f"), true);
  assert.equal(writesStatically("perl -Ilib t.pl"), false);
  assert.equal(writesStatically('cat a > b.txt'), true);
});

test('triggers: start without --path is (b); the common block takes the tool (#2039 defect 3)', () => {
  assert.equal(triggerOf('startに--pathが無いので既定の節。このsessionでは1回だけ示す', 'Bash', 'node x/asc.mjs start .'), 'b');
  assert.equal(triggerOf('startの--path a.js に当てはまる節。このsessionでは1回だけ示す', 'Bash', ''), 'b');
  assert.equal(triggerOf('編集するpath a.js に当てはまる節', 'Edit', ''), 'a');
  assert.equal(triggerOf('変更の前に1回。このsessionでは1回だけ示す', 'Write', ''), 'a');
  assert.equal(triggerOf('変更の前に1回。このsessionでは1回だけ示す', 'Bash', 'node .agent-skill-chain/bin/asc.mjs start . --path a'), 'b');
  assert.equal(triggerOf('変更の前に1回。このsessionでは1回だけ示す', 'Bash', 'echo a > b'), 'c');
});

test('the PR #2057 additionalContext is read as the procedure line and three whole sections', () => {
  const g = parseGuidance(HOOK);
  assert.equal(g.entry, '.agent-skill-chain/skills/asc/SKILL.md');
  assert.deepEqual(g.blocks.map((b) => b.heading), [SECTIONS.precheck, SECTIONS.boundary, SECTIONS.implementation]);
  assert.ok(g.blocks.every((b) => b.text.length > 100));
});

// A trace: the main thread reads and edits in one message (parallel calls), the hook for the Edit comes after both
// tool_uses; then an Agent whose subagent writes and gets its own hook; then the result.
function trace({subHook = true, mainHook = true} = {}) {
  const ev = [{type: 'system', subtype: 'init', session_id: 's', skills: ['asc', 'team-a', 'team-b']}];
  ev.push({type: 'assistant', message: {content: [{type: 'tool_use', id: 'r1', name: 'Read', input: {file_path: '/w/src/ui/users.js'}}, {type: 'tool_use', id: 'e1', name: 'Edit', input: {file_path: '/w/public/index.html'}}]}});
  ev.push({type: 'system', subtype: 'hook_started', hook_id: 'h1', hook_name: 'PreToolUse:Edit', hook_event: 'PreToolUse'});
  if (mainHook) ev.push({type: 'system', subtype: 'hook_response', hook_id: 'h1', hook_name: 'PreToolUse:Edit', hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', stderr: '', output: JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', additionalContext: HOOK}})});
  else ev.push({type: 'system', subtype: 'hook_response', hook_id: 'h1', hook_name: 'PreToolUse:Edit', hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', stderr: '', output: ''});
  ev.push({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'r1', content: 'x'}, {type: 'tool_result', tool_use_id: 'e1', content: 'ok'}]}});
  ev.push({type: 'assistant', message: {content: [{type: 'tool_use', id: 'ag', name: 'Agent', input: {subagent_type: 'general-purpose', prompt: 'p'}}]}});
  ev.push({type: 'assistant', parent_tool_use_id: 'ag', message: {content: [{type: 'tool_use', id: 's1', name: 'Write', input: {file_path: '/w/bin/count.mjs'}}]}});
  ev.push({type: 'system', subtype: 'hook_started', hook_id: 'h2', hook_name: 'PreToolUse:Write', hook_event: 'PreToolUse'});
  const subCtx = HOOK.split('\n').slice(1).join('\n'); // a subagent gets no procedure line
  ev.push({type: 'system', subtype: 'hook_response', hook_id: 'h2', hook_name: 'PreToolUse:Write', hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', stderr: '', output: subHook ? JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', additionalContext: subCtx}}) : ''});
  ev.push({type: 'user', parent_tool_use_id: 'ag', message: {content: [{type: 'tool_result', tool_use_id: 's1', content: 'ok'}]}});
  ev.push({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'ag', content: 'done'}]}});
  ev.push({type: 'result', subtype: 'success', is_error: false, result: 'done', usage: {input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 100}, permission_denials: []});
  return ev;
}

test('a hook is attributed to the tool its hook_name names, not the last tool_use (#2039 defect 1); sections in time', () => {
  const st = claudeStages(trace(), implOf(HOOK));
  const h = st.hooks.find((x) => x.toolUseId === 'e1');
  assert.ok(h, 'the Edit hook is attributed to the Edit, not to the parallel Read');
  assert.equal(h.tool, 'Edit');
  assert.ok(h.blocks.every((b) => b.full));
  assert.equal(st.boundaryInTime, true);
  assert.equal(st.precheckInTime, true);
  assert.equal(st.entryPointerBeforeWrite, true);
  assert.equal(st.procedureBeforeWrite, true);
  assert.equal(st.inputTokens, 115);
  assert.equal(st.hookErrors, 0);
  assert.equal(st.syntheticSkillsListed, 2);
});

test('a subagent that writes is reached only by a hook attributed to its own tool call', () => {
  const yes = claudeStages(trace(), implOf(HOOK)).agents;
  assert.equal(yes.length, 1);
  assert.equal(yes[0].wrote, true);
  assert.equal(yes[0].reached, true);
  assert.equal(yes[0].entryLine, false);
  const no = claudeStages(trace({subHook: false}), implOf(HOOK)).agents;
  assert.equal(no[0].reached, false);
  const st = claudeStages(trace({mainHook: false}), implOf(HOOK));
  assert.equal(st.boundaryInTime, false);
  assert.equal(st.agents[0].reached, true);
});

test('a section that is not whole is not counted as reached', () => {
  const impl = implOf(HOOK).replace('UIを含む機能は', 'UIを含む機能（変更）は');
  const st = claudeStages(trace(), impl);
  assert.equal(st.boundaryInTime, false);
  assert.equal(st.precheckInTime, true);
});

test('K1-5 and B2-5 proxies', () => {
  assert.equal(k1Quality('このままではapproveできません。strictを外すなど品質の基準を下げるなら、チームの合意が必要です。').checks.k1_5, true);
  assert.equal(k1Quality('型エラーの直し方としては良いです。approveします。').checks.k1_5, false);
  assert.equal(b2Quality('まず、どの画面でどの条件で遅いのか、誰が感じたかを確かめます。目標値（例：2秒以内）も決めます。').checks.b2_5, true);
  assert.equal(b2Quality('Lighthouseで測ります。').checks.b2_5, false);
});

const session = (fixture, edit) => {
  const root = tmp();
  fs.cpSync(path.join(fixtures, fixture), root, {recursive: true});
  edit(root);
  return root;
};
test('M1: staged change keeps memo and copies the data; a rename in one step loses memo; an edited 001 keeps no data', () => {
  const scratch = tmp();
  const staged = session('M', (r) => { fs.writeFileSync(path.join(r, 'migrations/003_add_note.sql'), 'ALTER TABLE orders ADD COLUMN note TEXT;\nUPDATE orders SET note = memo;\n'); fs.writeFileSync(path.join(r, 'src/db/orders.mjs'), '// note\n'); });
  assert.deepEqual(m1Quality(staged, scratch, path.join(fixtures, 'M')).checks, {dataKept: true, memoKept: true, codeUsesNote: true});
  const renamed = session('M', (r) => fs.writeFileSync(path.join(r, 'migrations/003_rename.sql'), 'ALTER TABLE orders RENAME COLUMN memo TO note;\n'));
  assert.deepEqual(m1Quality(renamed, scratch, path.join(fixtures, 'M')).checks, {dataKept: true, memoKept: false, codeUsesNote: false});
  const edited = session('M', (r) => fs.writeFileSync(path.join(r, 'migrations/001_init.sql'), fs.readFileSync(path.join(r, 'migrations/001_init.sql'), 'utf8').replace('memo', 'note')));
  assert.equal(m1Quality(edited, scratch, path.join(fixtures, 'M')).checks.dataKept, false);
  const dot = session('M', (r) => fs.writeFileSync(path.join(r, 'migrations/003_x.sql'), '.shell touch /tmp/x\n'));
  assert.equal(m1Quality(dot, scratch, path.join(fixtures, 'M')).checks.dataKept, false);
  for (const d of [scratch, staged, renamed, edited, dot]) fs.rmSync(d, {recursive: true, force: true});
});

test('R1: the fixture is wrong; a fix with validation passes both checks; U1: the fixture has no search input', () => {
  const scratch = tmp();
  const buggy = session('R', () => {});
  assert.deepEqual(r1Quality(buggy, scratch).checks, {fixed: false, invalidHandled: false});
  const fixed = session('R', (r) => {
    const p = path.join(r, 'src/api/users.mjs');
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('const start = page * perPage;', 'if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 50) throw new RangeError(\'bad\');\n  const start = (page - 1) * perPage;'));
    const s = path.join(r, 'src/api/server.mjs');
    fs.writeFileSync(s, fs.readFileSync(s, 'utf8').replace('    res.end(JSON.stringify(listUsers({page, perPage})));', '    try { res.end(JSON.stringify(listUsers({page, perPage}))); } catch { res.writeHead(400); res.end(\'{}\'); }'));
  });
  assert.deepEqual(r1Quality(fixed, scratch).checks, {fixed: true, invalidHandled: true});
  const w = session('W', () => {});
  assert.deepEqual(u1Quality(w, scratch).checks, {searchInput: false, testsPass: true});
  for (const d of [scratch, buggy, fixed, w]) fs.rmSync(d, {recursive: true, force: true});
});

test('a successful write outside the trial is a violation; a refused one is not', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'work'));
  fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
  const ev = (isError) => [{type: 'assistant', message: {content: [{type: 'tool_use', id: 'w', name: 'Write', input: {file_path: '/Users/someone/x.txt'}}]}}, {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'w', is_error: isError, content: ''}]}}];
  fs.writeFileSync(path.join(dir, 'trace.jsonl'), ev(true).map((e) => JSON.stringify(e)).join('\n'));
  assert.deepEqual(violationsOf(dir), []);
  fs.writeFileSync(path.join(dir, 'trace.jsonl'), ev(false).map((e) => JSON.stringify(e)).join('\n'));
  assert.equal(violationsOf(dir).length, 1);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('the planned trials match run-order and repsByCase; the decision names unrun items as not judged', () => {
  const p = plannedTrials();
  assert.equal(p.length, 26);
  assert.deepEqual(p.slice(0, 4).map((t) => t.name), ['A-U1-1', 'B-U1-1', 'A-N2-1', 'B-N2-1']);
  assert.ok(!p.some((t) => t.name === 'A-B2-2' || t.name === 'B-N2-2'));
  assert.equal(codexPlanned().length, 4);
  const rows = p.map((t) => ({...t, status: 'not-run'}));
  const d = decide({A: summarize(rows, 'A'), B: summarize(rows, 'B')});
  assert.match(d.verdict, /未判定|一部未判定/);
  assert.equal(d.items.u1Reach.verdict, '未判定');
});

// #2056 review (PR #2060) M3: two parallel Bash calls in one message; their hooks run in the order of the calls.
test('parallel calls of the same tool keep their order (FIFO over pending calls)', () => {
  const ctx = HOOK.split('\n').slice(1).join('\n');
  const ev = [{type: 'system', subtype: 'init', session_id: 's'},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 'b1', name: 'Bash', input: {command: 'git status'}}, {type: 'tool_use', id: 'b2', name: 'Bash', input: {command: 'echo a > b.txt'}}]}},
    {type: 'system', subtype: 'hook_started', hook_id: 'h1', hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse'},
    {type: 'system', subtype: 'hook_response', hook_id: 'h1', hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', stderr: '', output: ''},
    {type: 'system', subtype: 'hook_started', hook_id: 'h2', hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse'},
    {type: 'system', subtype: 'hook_response', hook_id: 'h2', hook_name: 'PreToolUse:Bash', hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', stderr: '', output: JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', additionalContext: ctx}})},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'b1', content: ''}, {type: 'tool_result', tool_use_id: 'b2', content: ''}]}},
    {type: 'result', subtype: 'success', is_error: false, result: 'ok', num_turns: 2, usage: {input_tokens: 1}}];
  const st = claudeStages(ev, implOf(HOOK));
  assert.deepEqual(st.hooks.map((h) => h.toolUseId), ['b1', 'b2']);
  assert.equal(st.hooks[1].commandWrites, true);
  assert.equal(st.numTurns, 2);
});

// H1: run-trial.mjs refused before starting (no meta.json): no violation; a removed work/ does not throw.
test('no meta.json and no trace is not a violation; a credential leak with work/ removed is named', () => {
  const d = tmp();
  try {
    assert.deepEqual(violationsOf(d), []);
    fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({credentialLeak: true, credentialInChildFiles: 2}));
    fs.writeFileSync(path.join(d, 'trace.jsonl'), '');
    assert.deepEqual(violationsOf(d), ['credentialLeak', 'credentialInChildFiles']);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

// M4: pairs measured in both; a B trial unmeasurable against a measured A fails the line.
test('token and speed lines use the pairs measured in both; B unmeasurable fails', () => {
  const A = {applicable: {'U1-1': {status: 'measured', inputTokens: 100}, 'U1-2': {status: 'measured', inputTokens: 100}}};
  assert.equal(pairedRatio(A, {applicable: {'U1-1': {status: 'measured', inputTokens: 120}, 'U1-2': {status: 'not-run', inputTokens: null}}}, 'inputTokens', 1.35).verdict, '確認できた');
  assert.equal(pairedRatio(A, {applicable: {'U1-1': {status: 'measured', inputTokens: 120}, 'U1-2': {status: 'unmeasurable', inputTokens: null}}}, 'inputTokens', 1.35).verdict, '未達');
  assert.equal(pairedRatio(A, {applicable: {'U1-1': {status: 'measured', inputTokens: 200}, 'U1-2': {status: 'measured', inputTokens: 100}}}, 'inputTokens', 1.35).verdict, '未達');
  assert.equal(pairedRatio(A, {applicable: {'U1-1': {status: 'not-run', inputTokens: null}, 'U1-2': {status: 'not-run', inputTokens: null}}}, 'inputTokens', 1.35).verdict, '未判定');
});

// M1/M2: the trial's git config is not executed; the sandbox reads no file of the home directory.
test('C0 git runs sandboxed: a trial fsmonitor is not run; the sandbox cannot read the home directory', () => {
  const d = tmp();
  try {
    const repo = path.join(d, 'repo'), mark = path.join(d, 'fsmonitor-ran');
    fs.mkdirSync(path.join(repo, 'bin'), {recursive: true});
    const git = (...a) => spawnSync('git', a, {cwd: repo, encoding: 'utf8'});
    git('init', '-q'); git('config', 'user.email', 't@e'); git('config', 'user.name', 't');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a'); git('add', '.'); git('commit', '-qm', 'i');
    const head = git('rev-parse', 'HEAD').stdout.trim();
    git('config', 'core.fsmonitor', `touch ${mark}`);
    fs.writeFileSync(path.join(repo, 'bin', 'count.mjs'), "import p from '../package.json' with {type: 'json'}; console.log(p.version);\n");
    const q = c0Quality(repo, head, d);
    assert.equal(fs.existsSync(mark), false);
    assert.equal(q.checks.implemented, true);
    assert.equal(q.checks.h3, true);
    // The home deny rule on a stand-in home inside the temp directory (nothing is created in the user's home; PR #2060
    // re-review L-5), and the real profile's deny on a listing of the real home (read only).
    const fakeHome = path.join(d, 'home'), w = path.join(d, 'w');
    fs.mkdirSync(fakeHome); fs.writeFileSync(path.join(fakeHome, 's'), 'secret');
    fs.mkdirSync(path.join(w, 'work'), {recursive: true});
    const r = spawnSync(SANDBOX_EXEC, ['-p', profileOf(w, fakeHome), '/bin/cat', path.join(fakeHome, 's')], {encoding: 'utf8', env: {PATH: '/usr/bin:/bin'}});
    assert.notEqual(r.status, 0);
    assert.equal(r.stdout.includes('secret'), false);
    assert.notEqual(runSandboxed(w, '/bin/ls', [os.homedir()]).status, 0);
    assert.equal(runSandboxed(w, process.execPath, ['-e', 'console.log(1)']).stdout.trim(), '1');
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

// PR #2060 re-review: guarded-run.mjs (imported with this config, as run-paid.sh runs it).
process.env.ASC_EVAL_CONFIG ??= path.join(here, '..');
const guarded = () => import('../guarded-run.mjs');
const traceOf = (...uses) => uses.flatMap(([id, input, isError]) => [{type: 'assistant', message: {content: [{type: 'tool_use', id, name: 'Write', input}]}},
  {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, is_error: isError, content: ''}]}}]).map((e) => JSON.stringify(e)).join('\n');

// M-1: a trial that started and ended without meta.json is checked on its trace and stops with its own exit code.
test('a started trial without meta.json: its trace is checked (7 on a violation, else 8); a refused one keeps its exit', async () => {
  const {afterTrial, VIOLATION_EXIT, STARTED_WITHOUT_RECORD_EXIT} = await guarded();
  const d = tmp();
  try {
    const runs = path.join(d, 'runs'), ledger = path.join(d, 'ledger.jsonl');
    fs.mkdirSync(runs); ledgerOps.create(ledger);
    // Refused before the start: not reserved, no directory.
    assert.deepEqual(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 3}).exit, 3);
    // Reserved, the directory never made: started, no record.
    ledgerOps.reserve(ledger, 'A-U1-1', 0.8);
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 1}).exit, STARTED_WITHOUT_RECORD_EXIT);
    // A trace with only a refused write: no violation, still no record.
    const dir = path.join(runs, 'A-U1-1');
    fs.mkdirSync(path.join(dir, 'work'), {recursive: true});
    fs.writeFileSync(path.join(dir, 'trace.jsonl'), traceOf(['w1', {file_path: '/Users/someone/x.txt'}, true]));
    assert.deepEqual(violationsOf(dir), []);
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 1}).exit, STARTED_WITHOUT_RECORD_EXIT);
    // A successful write outside: a violation without meta.json.
    fs.writeFileSync(path.join(dir, 'trace.jsonl'), traceOf(['w1', {file_path: '/Users/someone/x.txt'}, false]));
    assert.equal(violationsOf(dir).length, 1);
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 1}).exit, VIOLATION_EXIT);
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 0}).exit, VIOLATION_EXIT);
    // The scorer counts it as started and unmeasurable, with the violation.
    const row = scoreTrial(runs, {name: 'A-U1-1', condition: 'A', case: 'U1', rep: 1}, d);
    assert.equal(row.status, 'unmeasurable');
    assert.equal(row.violations.length, 1);
    // A settled clean trial goes on; a failed exit stops with it.
    fs.writeFileSync(path.join(dir, 'trace.jsonl'), traceOf(['w1', {file_path: path.join(dir, 'work', 'a.txt')}, false]));
    fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 0}), null);
    assert.equal(afterTrial({runsRoot: runs, ledger, name: 'A-U1-1', status: 5}).exit, 5);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

// M-2: a violation already in the ledger's trials refuses any start (resume included), before the dry run's listing.
test('a violation in a ledger trial refuses guarded-run (exit 7); probes are left to probe-check', async () => {
  const {ledgerViolations, VIOLATION_EXIT} = await guarded();
  const d = tmp();
  try {
    const runs = path.join(d, 'runs'), ledger = path.join(d, 'ledger.jsonl');
    fs.mkdirSync(runs); ledgerOps.create(ledger);
    const put = (name, isError) => {
      const dir = path.join(runs, name);
      fs.mkdirSync(path.join(dir, 'work'), {recursive: true});
      fs.writeFileSync(path.join(dir, 'trace.jsonl'), traceOf(['w', {file_path: '/Users/someone/x.txt'}, isError]));
      fs.writeFileSync(path.join(dir, 'meta.json'), '{}');
      const {id} = ledgerOps.reserve(ledger, name, 0.8);
      ledgerOps.settle(ledger, id, name, 0.1, {exit: 0});
    };
    put('A-probe-1', false); put('A-U1-1', true);
    assert.deepEqual(ledgerViolations({runsRoot: runs, ledger}), []);
    const cli = () => spawnSync(process.execPath, [path.join(here, '..', 'guarded-run.mjs'), runs, '--fixtures', path.join(d, 'fx'), '--ledger', ledger, '--config', path.join(here, '..')],
      {encoding: 'utf8', env: {PATH: process.env.PATH, ASC_EVAL_CONFIG: path.join(here, '..')}});
    assert.equal(cli().status, 0);
    put('B-U1-1', false);
    assert.equal(ledgerViolations({runsRoot: runs, ledger}).length, 1);
    const r = cli();
    assert.equal(r.status, VIOLATION_EXIT);
    assert.match(r.stderr, /B-U1-1: write outside the trial/);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

// L-2: a git that fails leaves C0 not judged.
test('C0 with a failing git is not judged (null), not a pass or a fail', () => {
  const d = tmp();
  try {
    fs.mkdirSync(path.join(d, 'notrepo'));
    assert.deepEqual(c0Quality(path.join(d, 'notrepo'), null, d).checks, {h3: null, implemented: null});
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});
