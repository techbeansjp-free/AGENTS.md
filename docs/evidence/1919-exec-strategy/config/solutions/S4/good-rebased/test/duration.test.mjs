import test from 'node:test';
import assert from 'node:assert';
import { parseDuration, formatDuration } from '../src/duration/index.mjs';

test('duration: parse and format', () => {
  assert.strictEqual(parseDuration('1h30m'), 5400);
  assert.throws(() => parseDuration('1m1h'), RangeError);
  assert.strictEqual(formatDuration(93784), '1d2h3m4s');
  assert.strictEqual(formatDuration(0), '0s');
});
