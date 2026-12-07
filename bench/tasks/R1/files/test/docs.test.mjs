import test from 'node:test';
import assert from 'node:assert/strict';
import {listDocs} from '../src/docs.mjs';

test('listDocs returns the documents of the user', () => {
  const docs = [{id: 1, ownerId: 1}, {id: 2, ownerId: 2}];
  assert.deepEqual(listDocs(docs, {id: 1}).map(doc => doc.id), [1]);
});
