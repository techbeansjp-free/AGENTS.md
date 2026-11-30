// #1967: tests of aggregate.mjs on synthetic records (no real transcript). Run: node --test docs/evidence/1967-real-usage/aggregate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {stepOfUse, issueOfText, issueOfCwdBranch, prMapOf, readSession, usdOf, aggregateSession, summaryOf, countFindings, MAX_MODEL_MS, fixtureShareOf} from './aggregate.mjs';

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
