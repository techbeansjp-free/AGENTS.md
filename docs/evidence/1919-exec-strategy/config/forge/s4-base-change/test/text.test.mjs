import test from 'node:test';
import assert from 'node:assert';
import { lineBreakLength } from '../src/lib/text.mjs';

test('text: lineBreakLength', () => {
  assert.strictEqual(lineBreakLength('a\nb', 1), 1);
  assert.strictEqual(lineBreakLength('a\r\nb', 1), 2);
  assert.strictEqual(lineBreakLength('a\rb', 1), 0);
  assert.strictEqual(lineBreakLength('ab', 1), 0);
  assert.strictEqual(lineBreakLength('a', 1), 0);
});
