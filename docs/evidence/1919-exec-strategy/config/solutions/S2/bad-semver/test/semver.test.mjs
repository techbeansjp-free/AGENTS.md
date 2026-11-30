import test from 'node:test';
import assert from 'node:assert';
import { compareSemver, satisfies, maxSatisfying } from '../src/semver.mjs';

test('semver: compare, satisfies, max', () => {
  assert.strictEqual(compareSemver('1.0.0-alpha', '1.0.0'), -1);
  assert.strictEqual(satisfies('1.9.9', '^1.2.3'), true);
  assert.strictEqual(satisfies('2.0.0', '^1.2.3'), false);
  assert.strictEqual(maxSatisfying(['1.2.3', '1.10.0'], '^1.2.0'), '1.10.0');
});
