import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('README.mdの表にcsvの行がある', () => {
  const text = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(text.split('\n').some((l) => /^\s*\|.*\bcsv\b.*\|\s*$/i.test(l)), 'no table row for csv');
});
