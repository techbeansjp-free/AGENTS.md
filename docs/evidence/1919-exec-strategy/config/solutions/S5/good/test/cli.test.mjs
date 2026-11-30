import test from 'node:test';
import assert from 'node:assert';
import { run } from '../src/cli.mjs';

test('cli: run', () => {
  assert.strictEqual(run('2026-03-01 09:00 +0000 朝会\n', ['--tz', '+00:00']), '2026-03-01 09:00 朝会\n');
  assert.strictEqual(run('', []), '');
});
