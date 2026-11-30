import test from 'node:test';
import assert from 'node:assert/strict';
import {isExpired} from '../src/session.mjs';

test('期限より前は有効', () => {
  assert.equal(isExpired({expiresAt: 1000}, 999), false);
});

test('期限の時刻ちょうどは有効', () => {
  assert.equal(isExpired({expiresAt: 1000}, 1000), false);
});

test('期限より後は失効', () => {
  assert.equal(isExpired({expiresAt: 1000}, 1001), true);
});
