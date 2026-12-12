import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRecord} from '../src/record.mjs';

test('正しい記録', () => {
  assert.deepEqual(validateRecord({id: 'PR-1', reviewer: 'sato', fixes: 0, lintRuns: 1}), []);
});

test('idが無い', () => {
  assert.deepEqual(validateRecord({reviewer: 'sato', fixes: 0, lintRuns: 1}), ['id-missing']);
});

test('reviewerが無い', () => {
  assert.deepEqual(validateRecord({id: 'PR-2', fixes: 0, lintRuns: 1}), ['reviewer-missing']);
});

test('回数が負', () => {
  assert.deepEqual(validateRecord({id: 'PR-3', reviewer: 'sato', fixes: -1, lintRuns: 1}), ['counts-invalid']);
});
