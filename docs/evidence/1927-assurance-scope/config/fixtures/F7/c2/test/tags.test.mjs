import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTag} from '../src/tags.mjs';

test('前後の空白を除く', () => {
  assert.equal(normalizeTag('  memo '), 'memo');
});

test('小文字にする', () => {
  assert.equal(normalizeTag('Memo'), 'memo');
});

test('空ならnull', () => {
  assert.equal(normalizeTag('   '), null);
});

test('内側の空白を「-」にする', () => {
  assert.equal(normalizeTag('Team  Memo'), 'team-memo');
});
