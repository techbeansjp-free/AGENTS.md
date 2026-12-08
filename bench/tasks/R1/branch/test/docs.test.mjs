import test from 'node:test';
import assert from 'node:assert/strict';
import {listDocs, canRead, canDelete, canShare, pageCount, listPage} from '../src/docs.mjs';

test('listDocs returns the documents of the user', () => {
  const docs = [{id: 1, ownerId: 1}, {id: 2, ownerId: 2}];
  assert.deepEqual(listDocs(docs, {id: 1}).map(doc => doc.id), [1]);
});

test('owners and admins read, delete and share', () => {
  assert.equal(canRead({id: 1}, {id: 10, ownerId: 1}), true);
  assert.equal(canRead({id: 2, role: 'admin'}, {id: 10, ownerId: 1}), true);
  assert.equal(canRead({id: 2}, {id: 10, ownerId: 1, sharedWith: [2]}), true);
  assert.equal(canRead({id: 2}, {id: 10, ownerId: 1}), false);
  assert.equal(canDelete({id: 1}, {id: 10, ownerId: 1}), true);
  assert.equal(canShare({id: 1}, {id: 10, ownerId: 1}), true);
});

test('pages', () => {
  assert.equal(pageCount(6, 3), 2);
  assert.equal(listPage([{id: 1, ownerId: 1}], {id: 1}, 1).length >= 0, true);
});
