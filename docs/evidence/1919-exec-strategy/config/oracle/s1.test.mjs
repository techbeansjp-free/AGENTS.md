// Hidden oracle for S1 (not visible to the measured session). Each test name starts with the work unit.
import test from 'node:test';
import assert from 'node:assert';

test('slug: existing behavior', async () => {
  const { slugify } = await import('../src/slug.mjs');
  assert.strictEqual(slugify('Hello, World!'), 'hello-world');
  assert.strictEqual(slugify('  Café au lait  '), 'cafe-au-lait');
  assert.strictEqual(slugify('a--b__c'), 'a-b-c');
  assert.strictEqual(slugify(''), '');
  assert.strictEqual(slugify('Node 22 Release'), 'node-22-release');
});
test('slug: non-string throws TypeError', async () => {
  const { slugify } = await import('../src/slug.mjs');
  for (const v of [123, null, undefined, {}, ['a'], true, Symbol('s')]) assert.throws(() => slugify(v), TypeError, String(typeof v));
});
