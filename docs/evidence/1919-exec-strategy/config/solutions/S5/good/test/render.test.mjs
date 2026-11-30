import test from 'node:test';
import assert from 'node:assert';
import { render } from '../src/render.mjs';

test('render: tz and order', () => {
  const events = [{ at: '2026-03-01T10:00:00+09:00', title: 'b' }, { at: '2026-03-01T00:00:00+00:00', title: 'a' }];
  assert.strictEqual(render(events, '+09:00'), '2026-03-01 09:00 a\n2026-03-01 10:00 b');
  assert.strictEqual(render([], '+00:00'), '');
  assert.throws(() => render(events, '0900'), RangeError);
});
