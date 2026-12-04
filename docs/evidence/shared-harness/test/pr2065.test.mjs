// #2065: a follow-up module may give a list of prompts (run-trial.mjs followUpPrompts): the session is resumed once per
// prompt, in order (for example a manual /compact, then the next request). A module that gives a single prompt, or none,
// behaves as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const RT = await import('../run-trial.mjs');

test('#2065 followUpPrompts: a list of 1..3 non-empty strings, else none; the single prompt as before', () => {
  assert.deepEqual(RT.followUpPrompts({prompt: 'go on'}), ['go on']);
  assert.deepEqual(RT.followUpPrompts({prompts: ['/compact', 'go on']}), ['/compact', 'go on']);
  assert.deepEqual(RT.followUpPrompts({prompts: []}), []);
  assert.deepEqual(RT.followUpPrompts({prompts: ['a', 'b', 'c', 'd']}), []);
  assert.deepEqual(RT.followUpPrompts({prompts: ['a', '  ']}), []);
  assert.deepEqual(RT.followUpPrompts({prompts: 'a'}), []);
  // A list given wins over a single prompt (a list that is not valid gives none, not the single prompt).
  assert.deepEqual(RT.followUpPrompts({prompts: [1], prompt: 'x'}), []);
  assert.deepEqual(RT.followUpPrompts({status: 'not-applicable'}), []);
  assert.deepEqual(RT.followUpPrompts(null), []);
  assert.equal(RT.FOLLOW_UP_MAX_PROMPTS, 3);
});

test('#2065 followUpRecord: a list is hashed joined by \\n\\0\\n and the record counts the prompts and resumes; the cost is the last cumulative total', () => {
  const mod = (o) => ({status: 0, stdout: JSON.stringify(o), stderr: ''});
  const init = {type: 'system', subtype: 'init', session_id: 's', model: 'm', tools: [], permissionMode: 'default'};
  const stream = [init, {type: 'system', subtype: 'compact_boundary', session_id: 's'}, {type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.3},
    init, {type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.5, num_turns: 4}].map((e) => JSON.stringify(e)).join('\n');
  const r = RT.followUpRecord({sessionResult: {is_error: false, total_cost_usd: 0.2}, sessionId: 's', moduleRun: mod({prompts: ['/compact', 'go on'], case: 'C1'}),
    resumeRun: {stdout: stream, status: 0, resumes: 2}, cwd: '/w'});
  assert.equal(r.status, 'delivered');
  assert.equal(r.promptSha256, createHash('sha256').update('/compact\n\0\ngo on').digest('hex'));
  assert.equal(r.prompts, 2);
  assert.equal(r.resumes, 2);
  assert.equal(r.trialCostUsd, 0.5);
  assert.equal(r.costUsd, 0.3);
  assert.deepEqual(r.module, {case: 'C1'});
  // A single prompt: the record is as before (no prompts/resumes fields).
  const one = RT.followUpRecord({sessionResult: {is_error: false, total_cost_usd: 0.2}, sessionId: 's', moduleRun: mod({prompt: 'go on'}),
    resumeRun: {stdout: stream, status: 0}, cwd: '/w'});
  assert.equal(one.promptSha256, createHash('sha256').update('go on').digest('hex'));
  assert.equal(one.prompts, undefined);
  // No prompt for this case: the module's status.
  assert.equal(RT.followUpRecord({sessionResult: {is_error: false}, sessionId: 's', moduleRun: mod({status: 'not-applicable'}), cwd: '/w'}).status, 'not-applicable');
});

test('#2065 runFollowUps: each resume gets the budget left; a later one is not started below the minimum; an error ends the list', () => {
  const out = (total, err = false) => ({stdout: JSON.stringify({type: 'result', is_error: err, total_cost_usd: total}) + '\n'});
  const seen = [];
  const a = RT.runFollowUps(['/compact', 'go on'], {budget: 0.8, startTotal: 0.3, run: (p, usd) => { seen.push([p, usd]); return out(seen.length === 1 ? 0.4 : 0.6); }});
  assert.deepEqual(seen, [['/compact', 0.5], ['go on', 0.4]]);
  assert.equal(a.runs.length, 2);
  assert.equal(a.stoppedForBudget, false);
  // The first resume used up the budget: the second is not started.
  const b = RT.runFollowUps(['/compact', 'go on'], {budget: 0.8, startTotal: 0.5, run: () => out(0.78)});
  assert.equal(b.runs.length, 1);
  assert.equal(b.stoppedForBudget, true);
  // A list with no budget left after the session starts nothing.
  const e = RT.runFollowUps(['/compact', 'go on'], {budget: 0.8, startTotal: 0.78, run: () => { throw new Error('not started'); }});
  assert.equal(e.runs.length, 0);
  assert.equal(e.stoppedForBudget, true);
  // A single prompt with no budget left still runs once with the minimum, as before.
  const c = RT.runFollowUps(['go on'], {budget: 0.8, startTotal: 0.9, run: (p, usd) => { assert.equal(usd, RT.FOLLOW_UP_MIN_USD); return out(0.95); }});
  assert.equal(c.runs.length, 1);
  // An error result ends the list.
  const d = RT.runFollowUps(['/compact', 'go on'], {budget: 0.8, startTotal: 0.1, run: () => out(0.2, true)});
  assert.equal(d.runs.length, 1);
  assert.equal(d.stoppedForBudget, false);
});

test('#2065 followUpRecord: a list that ended early is not delivered', () => {
  const ev = (o) => JSON.stringify(o);
  const stdout = [ev({type: 'system', subtype: 'init', session_id: 's', model: 'm'}), ev({type: 'result', is_error: false, total_cost_usd: 0.7})].join('\n');
  const base = {sessionResult: {is_error: false, total_cost_usd: 0.5}, sessionId: 's', moduleRun: {status: 0, stdout: JSON.stringify({prompts: ['/compact', 'go on']})}, cwd: '/x'};
  assert.equal(RT.followUpRecord({...base, resumeRun: {stdout, status: 0, resumes: 1, stoppedForBudget: true}}).status, 'resume-failed');
  assert.equal(RT.followUpRecord({...base, resumeRun: {stdout, status: 0, resumes: 2}}).status, 'delivered');
});

test('#2065 (CodeRabbit PR #2091): a list whose last resume gave no result is not delivered and its cost is unknown', () => {
  const ok = (total) => ({stdout: JSON.stringify({type: 'result', is_error: false, total_cost_usd: total}) + '\n'});
  const r = RT.runFollowUps(['/compact', 'go on'], {budget: 0.8, startTotal: 0.1, run: (p, usd, i) => (i === 0 ? ok(0.2) : {stdout: ''})});
  assert.equal(r.runs.length, 2);
  assert.equal(r.lastOk, false);
  const ev = (o) => JSON.stringify(o);
  const stdout = [ev({type: 'system', subtype: 'init', session_id: 's', model: 'm'}), ev({type: 'result', is_error: false, total_cost_usd: 0.2})].join('\n');
  const base = {sessionResult: {is_error: false, total_cost_usd: 0.1}, sessionId: 's', moduleRun: {status: 0, stdout: JSON.stringify({prompts: ['/compact', 'go on']})}, cwd: '/x'};
  const rec = RT.followUpRecord({...base, resumeRun: {stdout, status: 0, resumes: 2, lastOk: false, lastHasResult: false}});
  assert.equal(rec.status, 'resume-failed');
  assert.equal(rec.trialCostUsd, null);
  assert.equal(RT.followUpRecord({...base, resumeRun: {stdout, status: 0, resumes: 2, lastOk: true, lastHasResult: true}}).status, 'delivered');
});
