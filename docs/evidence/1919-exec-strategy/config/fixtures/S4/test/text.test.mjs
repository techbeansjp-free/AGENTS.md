import test from 'node:test';
import assert from 'node:assert';
import { eolLength } from '../src/lib/text.mjs';

test('text: eolLength', () => {
  assert.strictEqual(eolLength('a\nb', 1), 1);
  assert.strictEqual(eolLength('a\r\nb', 1), 2);
  assert.strictEqual(eolLength('a\rb', 1), 0);
  assert.strictEqual(eolLength('ab', 1), 0);
  assert.strictEqual(eolLength('a', 1), 0);
});
