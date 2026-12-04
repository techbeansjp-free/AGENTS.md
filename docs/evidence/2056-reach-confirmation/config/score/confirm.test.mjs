// #2056: tests of the confirmation scorer (no model, no network). Run: node --test docs/evidence/2056-reach-confirmation/config/score/
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {perlInPlace, writesStatically, triggerOf, parseGuidance, claudeStages, violationsOf, k1Quality, b2Quality, m1Quality, r1Quality, u1Quality,
  summarize, decide, plannedTrials, codexPlanned, SECTIONS} from './confirm.mjs';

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
