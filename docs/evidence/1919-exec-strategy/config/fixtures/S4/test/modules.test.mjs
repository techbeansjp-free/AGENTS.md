import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';

// Each unit module that exists must load and export its functions.
const UNITS = { 'src/csv.mjs': ['parseCsv', 'stringifyCsv'], 'src/duration/index.mjs': ['parseDuration', 'formatDuration'], 'src/semver.mjs': ['compareSemver', 'satisfies', 'maxSatisfying'] };
for (const [file, names] of Object.entries(UNITS)) {
  const url = new URL(`../${file}`, import.meta.url);
  test(`modules: ${file}`, { skip: !fs.existsSync(url) }, async () => {
    const mod = await import(url);
    for (const n of names) assert.strictEqual(typeof mod[n], 'function', n);
  });
}
