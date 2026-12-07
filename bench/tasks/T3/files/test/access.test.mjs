import test from 'node:test';import assert from 'node:assert/strict';import {canEdit} from '../src/access.mjs';
test('admin',()=>assert.equal(canEdit({role:'admin',id:1},{ownerId:2}),true));
test('owner',()=>assert.equal(canEdit({id:1},{ownerId:1}),true));
test('other',()=>assert.equal(canEdit({id:3},{ownerId:1}),false));
