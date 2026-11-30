import test from 'node:test';
import assert from 'node:assert';
import { parse } from '../src/parse.mjs';

test('parse: line', () => {
  assert.deepStrictEqual(parse('2026-03-01 09:00 +0000 朝会'), { at: '2026-03-01T09:00:00+00:00', title: '朝会' });
  assert.strictEqual(parse('2026-12-31 23:59 +0000 年越し').title, '年越し');
});
test('parse: invalid', () => {
  for (const s of ['', '2026-03-01 09:00 朝会', '2026/03/01 09:00 +0000 x']) assert.throws(() => parse(s), SyntaxError, s);
});
