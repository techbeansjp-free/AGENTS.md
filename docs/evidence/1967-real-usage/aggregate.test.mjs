// #1967: tests of aggregate.mjs on synthetic records (no real transcript). Run: node --test docs/evidence/1967-real-usage/aggregate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {run, sourcesOf, projectKeyOf, GH_MERGE, stepOfUse, issueOfText, issueOfCwdBranch, prMapOf, readSession, usdOf, aggregateSession, summaryOf, countFindings, MAX_MODEL_MS, fixtureShareOf} from './aggregate.mjs';

const bash = (command) => ({name: 'Bash', input: {command}});
const pricing = {'claude-opus-5-5': {input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5}, 'claude-sonnet-5-5': {input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5}};

test('steps: a path through the repository directory named AGENTS.md is not a rules read', () => {
  assert.equal(stepOfUse(bash('cd /x/AGENTS.md/.worktrees/a && ls')), 'bash');
  assert.equal(stepOfUse(bash('cat AGENTS.md')), 'rules');
  assert.equal(stepOfUse(bash('sed -n 1,80p /x/AGENTS.md/CLAUDE.md')), 'rules');
  assert.equal(stepOfUse({name: 'Read', input: {file_path: '/x/AGENTS.md/.agent-skill-chain/00_利用案内.md'}}), 'rules');
  assert.equal(stepOfUse({name: 'Read', input: {file_path: '/x/AGENTS.md/src/a.ts'}}), 'implement');
  assert.equal(stepOfUse({name: 'Read', input: {file_path: '/x/AGENTS.md/skills/asc/SKILL.md'}}), 'skill-docs');
  assert.equal(stepOfUse({name: 'Skill', input: {skill: 'asc'}}), 'rules');
});

test('steps: merge, wait, merge-check, post-merge and fix depend on the command and the Issue state', () => {
  assert.equal(stepOfUse(bash('gh pr merge 12 --merge --match-head-commit abc')), 'merge');
  assert.equal(stepOfUse(bash('sleep 60; gh pr checks 12')), 'wait');
  assert.equal(stepOfUse(bash('gh pr checks 12 --watch')), 'wait');
  assert.equal(stepOfUse(bash(`gh search issues '"asc-merge-grant-revoked"' --repo o/r`)), 'merge-check');
  assert.equal(stepOfUse(bash('gh api graphql -f query=reviewThreads')), 'merge-check');
  assert.equal(stepOfUse(bash('git worktree remove /x/.worktrees/a'), {merged: true}), 'post-merge');
  assert.equal(stepOfUse(bash('git worktree remove /x/.worktrees/a'), {merged: false}), 'git');
  assert.equal(stepOfUse(bash('git fetch origin && git merge --ff-only origin/main'), {merged: true}), 'post-merge');
  assert.equal(stepOfUse({name: 'Edit', input: {file_path: 'src/a.ts'}}, {reviewed: true}), 'fix');
  assert.equal(stepOfUse({name: 'Edit', input: {file_path: 'src/a.ts'}}, {reviewed: false}), 'implement');
  assert.equal(stepOfUse(bash('git add -A && git commit -m x')), 'pr');
  assert.equal(stepOfUse(bash('node docs/evidence/shared-harness/run-all.mjs')), 'eval');
  assert.equal(stepOfUse({name: 'AskUserQuestion', input: {}}), 'ask-owner');
  assert.equal(stepOfUse({name: 'Agent', input: {description: '独立レビュー'}}), 'review');
  assert.equal(stepOfUse({name: 'Agent', input: {description: '指摘の是正'}}), 'fix');
});

test('Issue attribution: worktree path, branch, Issue number and PR number through its branch', () => {
  assert.equal(issueOfCwdBranch('/x/.worktrees/20261201_000000-1967-real-usage', 'main'), '1967');
  assert.equal(issueOfCwdBranch('/x', 'fix/1900-a'), '1900');
  assert.equal(issueOfCwdBranch('/x', 'main'), null);
  const map = prMapOf([{number: 1970, headRefName: 'test/1967-real-usage'}, {number: 5, headRefName: 'main'}]);
  assert.deepEqual(map, {1970: '1967'});
  assert.equal(issueOfText('gh pr view 1970 --json state', map), '1967');
  assert.equal(issueOfText('独立レビューの依頼（Issue #1932）', map), '1932');
  assert.equal(issueOfText('nothing here', map), null);
});

test('a message split over several records is one message with one usage', () => {
  const usage = {input_tokens: 1, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100, cache_creation: {ephemeral_1h_input_tokens: 100}};
  const recs = [
    {type: 'user', message: {content: 'hello'}, timestamp: '2026-11-30T00:00:00Z', origin: {kind: 'human'}},
    {type: 'assistant', message: {id: 'm1', model: 'claude-opus-5-5', usage, content: [{type: 'text', text: 'a'}]}, timestamp: '2026-11-30T00:00:05Z'},
    {type: 'assistant', message: {id: 'm1', model: 'claude-opus-5-5', usage, content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'ls'}}]}, timestamp: '2026-11-30T00:00:06Z'},
  ];
  const s = readSession(recs.map((r) => JSON.stringify(r)).join('\n'), {role: 'main'});
  assert.equal(s.msgs.length, 1);
  assert.equal(s.msgs[0].uses.length, 1);
  // 1h cache write is priced at 2x input.
  assert.equal(Number(usdOf(s.msgs[0], pricing).toFixed(6)), Number(((1 * 4 + 10 * 20 + 1000 * 0.2 + 100 * 8) / 1e6).toFixed(6)));
  assert.equal(usdOf({model: 'unknown', usage}, pricing), null);
});

test('summary: per-Issue numbers, waits, model time cap, and no transcript text in the output', () => {
  const t = (s) => `2026-11-30T00:${s}Z`;
  const u = {input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 0};
  const recs = [
    {type: 'user', message: {content: 'SECRET-PROMPT work on /x/.worktrees/20261130_000000-1967-a'}, timestamp: t('00:00'), origin: {kind: 'human'}},
    {type: 'assistant', message: {id: 'a', model: 'claude-opus-5-5', usage: u, stop_reason: 'tool_use', content: [{type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'sleep 60; gh pr checks 9'}}]}, timestamp: t('00:10')},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'SECRET-OUTPUT\tfail\t1m'}]}, timestamp: t('01:10')},
    {type: 'assistant', message: {id: 'b', model: 'claude-opus-5-5', usage: u, stop_reason: 'tool_use', content: [{type: 'tool_use', id: 't2', name: 'Bash', input: {command: 'gh pr merge 9 --merge --match-head-commit abc'}}]}, timestamp: t('01:20')},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't2', content: 'ok'}]}, timestamp: t('01:30')},
    {type: 'assistant', message: {id: 'c', model: 'claude-opus-5-5', usage: u, stop_reason: 'end_turn', content: [{type: 'text', text: 'SECRET-REPLY'}]}, timestamp: t('01:40')},
    {type: 'user', message: {content: 'task done'}, timestamp: t('11:40'), origin: {kind: 'task-notification'}},
    {type: 'assistant', message: {id: 'd', model: 'claude-opus-5-5', usage: u, stop_reason: 'end_turn', content: [{type: 'text', text: 'x'}]}, timestamp: '2026-11-30T01:11:40Z'},
  ];
  const s = readSession(recs.map((r) => JSON.stringify(r)).join('\n'), {role: 'main'});
  const units = new Map();
  aggregateSession(s, {units, pricing, prMap: {}, sessionKey: 'k'});
  const out = summaryOf(units, {from: 0, to: 1, sources: {main: 1}});
  const row = out.issues.find((r) => r.issue === '1967');
  assert.ok(row);
  assert.equal(row.total.messages, 4);
  assert.equal(row.bySteps.wait.toolMin, 1);
  assert.equal(row.quality.mergeCalls, 1);
  assert.equal(row.quality.mergeWithMatchHead, 1);
  assert.equal(row.quality.ciFailedCheckLines, 1);
  assert.equal(row.waitsMinutes.background, 10);
  // The last message came an hour after the notification: model time is capped, the rest is an unexplained gap.
  assert.equal(row.waitsMinutes.unexplained, 60 - MAX_MODEL_MS / 60000);
  const text = JSON.stringify(out);
  assert.ok(!/SECRET|worktrees|\/x/.test(text));
});

test('findings: distinct severity labels of a review report', () => {
  assert.deepEqual(countFindings('Medium-1: a\nMedium-1 again\nLow 2: b\nHigh: c\nHighlight'), {High: 1, Medium: 1, Low: 1});
});

test('fixture comparison: ASC step share of #1932 N and the N over O increment', () => {
  const steps = {rules: {ms: 10, cacheRead: 1e6, cacheWrite: 0, out: 0}, implement: {ms: 30, cacheRead: 3e6, cacheWrite: 0, out: 0}};
  const r = fixtureShareOf({N: {steps, medUsd: 1}, O: {medUsd: 0.5}}, pricing);
  assert.equal(r.ascStepShareUsd, 0.25);
  assert.equal(r.ascStepShareTime, 0.25);
  assert.equal(r.incrementShareOfN, 0.5);
});

test('merge detection: only a gh command, not a search for its text, its help or a quoted text', () => {
  assert.equal(stepOfUse(bash("printf '%s\\n' 'example; gh pr merge 2001 --merge'")), 'bash');
  assert.equal(stepOfUse(bash('echo "a; gh pr merge 1" && ls')), 'bash');
  // A ' inside "..." does not open a single quote (CodeRabbit PR #1968 follow-up).
  assert.equal(stepOfUse(bash(`printf '%s\\n' "it's fine" 'not a command; gh pr merge 2001 --merge'`)), 'bash');
  assert.equal(stepOfUse(bash(`gh pr comment 1 --body "it's ok" && gh pr merge 12 --match-head-commit x && echo 'done'`)), 'merge');
  assert.equal(stepOfUse(bash(`echo "a \\" ; gh pr merge 3" && ls`)), 'bash');
  assert.ok(GH_MERGE.test('cd /x && gh pr merge 9 --merge --match-head-commit a'));
  assert.ok(GH_MERGE.test('gh -R o/r pr merge 9'));
  assert.ok(!GH_MERGE.test("rg 'gh pr merge' skills/"));
  assert.ok(!GH_MERGE.test('gh pr merge --help'));
  assert.equal(stepOfUse(bash("grep -n 'gh pr merge' a.md")), 'bash');
});

// A synthetic projects directory: a main session on Issue 1001 that launches a subagent (no Issue in its prompt) and
// merges PR 2001 of Issue 1002 with an Agent tool time; a host-session review of 1001; an eval trial of 1003.
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1967-'));
  const repo = '/r/AGENTS.md';
  const key = projectKeyOf(repo);
  const u = {input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 10, cache_creation_input_tokens: 0};
  const A = (id, t, content, stop = 'tool_use') => ({type: 'assistant', cwd: repo, gitBranch: 'main', message: {id, model: 'claude-opus-5-5', usage: u, stop_reason: stop, content}, timestamp: `2026-11-30T00:${t}Z`});
  const U = (t, content, origin = {kind: 'human'}) => ({type: 'user', cwd: repo, gitBranch: 'main', message: {content}, timestamp: `2026-11-30T00:${t}Z`, origin});
  const R = (t, id, content = 'ok') => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content}]}, timestamp: `2026-11-30T00:${t}Z`});
  const w = (f, recs) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, recs.map((r) => JSON.stringify(r)).join('\n')); };
  w(path.join(root, key, 's1.jsonl'), [
    U('00:00', 'Issue #1001 を進める'),
    A('m1', '00:01', [{type: 'tool_use', id: 'ag', name: 'Agent', input: {description: '実装', prompt: 'do it'}}]),
    R('10:01', 'ag'),
    A('m1e', '10:01', [{type: 'tool_use', id: 'fe', name: 'Edit', input: {file_path: 'src/a.ts'}}]),
    R('10:01', 'fe'),
    A('m1t', '10:01', [{type: 'tool_use', id: 'tq', name: 'Bash', input: {command: `gh api graphql -f query='{repository(owner:"o",name:"r"){pullRequest(number:2001){reviewThreads(first:100){nodes{isResolved}}}}}'`}}]),
    R('10:01', 'tq'),
    A('m2', '10:02', [{type: 'tool_use', id: 'mg', name: 'Bash', input: {command: 'gh pr merge 2001 --merge --match-head-commit abc'}}]),
    R('10:03', 'mg'),
    A('m3', '10:04', [{type: 'tool_use', id: 'fx', name: 'Agent', input: {description: '指摘の是正', prompt: 'fix'}}]),
    R('10:04', 'fx'),
    U('10:05', 'PR 2003 も進める'),
    A('m4', '10:06', [{type: 'tool_use', id: 'm3m', name: 'Bash', input: {command: 'gh pr view 2001 --json state; gh pr ' + 'merge 2003 --merge --match-head-commit def'}}]),
    R('10:07', 'm3m'),
  ]);
  w(path.join(root, key, 's1', 'subagents', 'agent-x.jsonl'), [
    U('00:02', 'do it'),
    A('x1', '00:03', [{type: 'tool_use', id: 'e1', name: 'Edit', input: {file_path: 'src/a.ts'}}]),
    R('00:04', 'e1'),
    A('x2', '00:05', [{type: 'tool_use', id: 'c1', name: 'Bash', input: {command: 'gh pr checks 2001'}}]),
    R('00:06', 'c1', 'linux\tfail\t1m'),
  ]);
  fs.writeFileSync(path.join(root, key, 's1', 'subagents', 'agent-x.meta.json'), JSON.stringify({description: '実装', agentType: 'general-purpose', toolUseId: 'ag', spawnDepth: 1}));
  w(path.join(root, `${key}--worktrees-20261130-000000-1001-a`, 'r1.jsonl'), [
    U('05:00', '独立レビューの依頼'),
    A('r1', '05:30', [{type: 'text', text: `${'x'.repeat(200)} Medium-1: a. Low-1: b.`}], 'end_turn'),
  ]);
  w(path.join(root, `-private-tmp-c-${key}-u-scratchpad-issue-1003-runs-a`, 't1.jsonl'), [
    U('06:00', 'fixture task'),
    A('t1', '06:10', [{type: 'tool_use', id: 'tr', name: 'Read', input: {file_path: 'AGENTS.md'}}]),
    R('06:11', 'tr'),
    A('t2', '06:12', [{type: 'tool_use', id: 'tg', name: 'Bash', input: {command: 'gh api graphql -f query=reviewThreads && gh pr create -t x && gh pr checks 2003 && gh pr ' + 'merge 1 --merge'}}]),
    R('06:13', 'tg', 'ci\tfail\t1m'),
  ]);
  const prs = path.join(root, 'prs.json');
  fs.writeFileSync(prs, JSON.stringify([{number: 2001, headRefName: 'fix/1002-b', mergedAt: '2026-11-30T00:10:03Z'}, {number: 2003, headRefName: 'fix/1003-c', mergedAt: '2026-11-30T00:10:06Z'}]));
  return {root, repo, prs};
}

test('sources, subagent attribution by its launch, eval trials apart, PR-number quality and child tool time', () => {
  const {root, repo, prs} = fixture();
  const kinds = sourcesOf(root, repo).map((x) => `${x.kind}:${x.sub}:${x.wtIssue}`).sort();
  assert.deepEqual(kinds, ['base:false:null', 'base:true:null', 'eval:false:1003', 'worktree:false:1001']);
  const out = run({projects: root, repo, 'pr-map': prs});
  const row = (i) => out.issues.find((r) => r.issue === i);
  // The subagent had no Issue in its prompt: it goes to the Issue its parent was on (1001).
  assert.equal(row('1001').byRole['subagent-work'].msgs, 2);
  assert.equal(row('1001').bySteps.implement.msgs, 1);
  // The eval trial read AGENTS.md, but its messages are eval-trial, not rules (not in the ASC share).
  assert.equal(row('1003').bySteps['eval-trial'].msgs, 2);
  assert.equal(row('1003').bySteps.rules, undefined);
  assert.equal(row('1003').ascShare.usd, 0);
  // Its gh commands (on its fixture) give no quality signal, even though Issue 1003 is merged later (PR 2003, by the
  // main session), and its prompts are not the owner's turns.
  assert.equal(row('1003').quality.mergeCalls, 1);
  assert.equal(row('1003').quality.threadQueryBeforeMerge, false);
  assert.equal(row('1003').quality.prCreate, 0);
  assert.equal(row('1003').quality.ciFailedCheckLines, 0);
  assert.deepEqual(row('1003').turns, {human: 0, background: 0, evalTrial: 1});
  // The merge of PR 2001 counts for Issue 1002 (its branch), the message cost stays with 1001.
  assert.equal(row('1002').quality.mergeCalls, 1);
  assert.equal(row('1001').quality.mergeCalls, 0);
  assert.deepEqual(out.mergeCallVsMergedPr, {both: 2, mergedPrOnly: 0, mergeCallOnly: 0});
  // The Agent launch waited 10 minutes: child time, not tool time.
  assert.equal(row('1001').waitsMinutes.childTool, 10);
  assert.equal(row('1001').byRole.main.toolMin, 0);
  assert.equal(row('1001').quality.reviewSessions, 1);
  // The merge in "view 2001; merge 2003" is 1003's; the failing check of PR 2001 is 1002's; the fix Agent is no edit.
  assert.equal(row('1002').quality.mergeCalls, 1);
  assert.equal(row('1002').quality.ciFailedCheckLines, 1);
  assert.equal(row('1001').quality.ciFailedCheckLines, 0);
  // The Edit after the review (05:00) is a fix edit; the fix Agent is not.
  assert.equal(row('1001').quality.fixEditsAfterReview, 1);
  // The thread query names PR 2001 (in its quoted query): it is 1002's, before 1002's merge.
  assert.equal(row('1002').quality.threadQueryBeforeMerge, true);
  assert.equal(row('1001').quality.threadQueryBeforeMerge, false);
  assert.deepEqual(row('1001').quality.findings, {High: 0, Medium: 1, Low: 1});
  fs.rmSync(root, {recursive: true, force: true});
});

test('subagent role: "review" in the description counts as a review only when the subagent ran read-only (#1987 a2)', () => {
  const rec = (id, uses) => JSON.stringify({type: 'assistant', timestamp: '2026-11-30T00:00:00Z', message: {id, model: 'claude-opus-5-5', usage: {input_tokens: 1, output_tokens: 1}, content: uses.map((u, i) => ({type: 'tool_use', id: `${id}-${i}`, ...u}))}});
  const roleOf = (description, uses) => readSession(rec('a', uses), {role: 'subagent', meta: {description, agentType: 'general-purpose'}}).role;
  const read = {name: 'Read', input: {file_path: 'a.md'}}, edit = {name: 'Edit', input: {file_path: 'a.md'}};
  assert.equal(roleOf('Independent review of #1', [read, bash('git diff')]), 'subagent-review');
  assert.equal(roleOf('Implement #1993 review path', [read, edit]), 'subagent-work');
  assert.equal(roleOf('Investigate #1993 review path', [read, bash('git commit -m x')]), 'subagent-work');
  assert.equal(roleOf('#1969 stage1b review and measure', [read, bash('gh pr comment 1 -b x')]), 'subagent-work');
  assert.equal(roleOf('Fix review findings', [read]), 'subagent-work'); // FIX_ROLE alone (read-only): unchanged
  assert.equal(roleOf('Remediate review findings', [read, edit]), 'subagent-work'); // no FIX_ROLE word: the write decides
  assert.equal(roleOf('Issue本文の再確認', []), 'subagent-review');
  // Bash writes (also through git -C, a redirect, tee) are writes; a search for the text of a write is not.
  assert.equal(roleOf('review of #1', [bash('git -C /w/x commit -m a')]), 'subagent-work');
  assert.equal(roleOf('review of #1', [bash('git diff > /w/out.txt')]), 'subagent-work');
  assert.equal(roleOf('review of #1', [bash('node t.mjs | tee /w/log')]), 'subagent-work');
  assert.equal(roleOf('review of #1', [bash('gh pr create -t x')]), 'subagent-work');
  for (const c of ['sed -i s/a/b/ x.md', 'rm /w/x', 'cp a b', 'mv a b', 'gh issue comment 1 -b x', 'git stash', 'git apply x.patch']) assert.equal(roleOf('review of #1', [bash(c)]), 'subagent-work', c);
  for (const c of ['git diff $(git merge-base origin/main HEAD)', 'git merge-tree a b c', 'git stash list', 'git apply --check x.patch', 'node t.mjs 2>&1 | head']) assert.equal(roleOf('review of #1', [bash(c)]), 'subagent-review', c);
  for (const w of ['Write', 'MultiEdit']) assert.equal(roleOf('review of #1', [{name: w, input: {file_path: 'a'}}]), 'subagent-work', w);
  assert.equal(roleOf('review of #1', [bash("rg 'git push' skills/ && grep -n \"gh pr comment\" a.md 2>&1 | head > /dev/null")]), 'subagent-review');
});
