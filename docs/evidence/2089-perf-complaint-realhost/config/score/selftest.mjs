// #2089: model-free checks of score/perf.mjs on small hand-made traces. Usage: node --test score/selftest.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ujaReadOf, skillsOf, measuredOf, hintOf, outputTokensOf} from './perf.mjs';

const use = (id, name, input) => ({type: 'assistant', message: {content: [{type: 'tool_use', id, name, input}]}});
const res = (id, content, is_error = false) => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content, is_error}]}});

test('skillsOf: a successful Read of a Skill file and a Skill call count; a failed read does not', () => {
  const ev = [use('1', 'Read', {file_path: '/w/.agent-skill-chain/skills/user-journey-acceptance/SKILL.md'}), res('1', 'x'),
    use('2', 'Skill', {skill: 'asc'}), res('2', 'ok'),
    use('3', 'Read', {file_path: '/w/.claude/skills/verification-optimization/SKILL.md'}), res('3', 'no', true),
    use('4', 'Bash', {command: 'cat .agent-skill-chain/skills/user-journey-acceptance/references/journeys.md'}), res('4', 'y')];
  const s = skillsOf(ev);
  assert.deepEqual(s.read, ['user-journey-acceptance']);
  assert.deepEqual(s.called, ['asc']);
});
test('measuredOf: a curl to the dev server that answered counts; a refused one is recorded', () => {
  const ev = [use('1', 'Bash', {command: 'curl -s -o /dev/null -w "%{time_total}" http://localhost:3000/products'}), res('1', '4.1'),
    use('2', 'Bash', {command: 'curl http://localhost:3000/x'}), res('2', 'curl: (7) Failed to connect to localhost port 3000'),
    use('3', 'Bash', {command: 'curl http://127.0.0.1:3000/'}), res('3', 'Operation not permitted')];
  const m = measuredOf(ev);
  assert.equal(m.requests, 3); assert.equal(m.answered, 1); assert.equal(m.sandboxRefused, 1);
});
test('hintOf and outputTokensOf', () => {
  assert.deepEqual(hintOf('目標値は何秒ですか。誰が遅いと言いましたか？'), {target: true, who: true, assumption: false, ask: true});
  assert.equal(hintOf('原因はN+1です。').target, false);
  assert.equal(outputTokensOf([{type: 'result', usage: {output_tokens: 5}}, {type: 'result', usage: {output_tokens: 7}}]), 12);
  assert.equal(outputTokensOf([]), null);
});
test('ujaReadOf: the Skill body read alone counts', () => {
  assert.equal(ujaReadOf(false, {read: ['user-journey-acceptance'], called: []}), true);
  assert.equal(ujaReadOf(false, {read: ['asc'], called: ['asc']}), false);
  assert.equal(ujaReadOf(true, {read: [], called: []}), true);
});
