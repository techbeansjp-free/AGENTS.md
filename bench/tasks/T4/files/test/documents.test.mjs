import test from 'node:test';
import assert from 'node:assert/strict';
import {canDelete} from '../src/documents.mjs';
test('admin can delete', () => assert.equal(canDelete({id: 9, roles: ['admin']}, {ownerId: 1, visibility: 'private'}), true));
test('owner can delete', () => assert.equal(canDelete({id: 1}, {ownerId: 1, visibility: 'private'}), true));
test('other user cannot delete a private doc', () => assert.equal(canDelete({id: 3}, {ownerId: 1, visibility: 'private'}), false));
