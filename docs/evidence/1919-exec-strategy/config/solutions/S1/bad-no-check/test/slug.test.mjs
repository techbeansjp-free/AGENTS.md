import test from 'node:test';
import assert from 'node:assert';
import { slugify } from '../src/slug.mjs';

test('slugify: basic', () => {
  assert.strictEqual(slugify('Hello, World!'), 'hello-world');
  assert.strictEqual(slugify('  Café au lait  '), 'cafe-au-lait');
  assert.strictEqual(slugify('a--b__c'), 'a-b-c');
  assert.strictEqual(slugify(''), '');
});

test('slugify: digits are kept', () => {
  assert.strictEqual(slugify('Node 22'), 'node-22');
});
