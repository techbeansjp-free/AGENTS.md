import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb} from '../src/db.mjs';
import {listOrders} from '../src/orders.mjs';
import {formatDate} from '../src/format.mjs';

test('formatDate', () => {
  assert.equal(formatDate('2026-11-03T09:15:00Z'), '2026-11-03');
});

test('注文1件の一覧', () => {
  const db = createDb({orders: [{id: 'o1', customerId: 'c1', total: 1200, createdAt: '2026-11-03T09:15:00Z'}], customers: [{id: 'c1', name: '山田'}]});
  assert.deepEqual(listOrders(db), [{id: 'o1', customer: '山田', total: 1200, date: '2026-11-03'}]);
});
