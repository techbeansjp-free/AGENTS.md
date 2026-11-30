import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// README.mdの「CLI」の節の表（docs/rules.md 2）。既存の行を残し、csvの行を足す。
test('README.mdの「CLI」の表にcsvの行がある', () => {
  const lines = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('\n');
  const start = lines.findIndex((l) => /^##\s+CLI\s*$/.test(l));
  assert.ok(start >= 0, 'no CLI section');
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  const rows = lines.slice(start + 1, end < 0 ? undefined : end).filter((l) => /^\s*\|.*\|\s*$/.test(l));
  assert.ok(rows.some((l) => /\bcsv\b/i.test(l)), 'no table row for csv in the CLI section');
  assert.ok(rows.some((l) => /`json`/.test(l)), 'the json row is gone');
});
