import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../src/api/server.mjs';
import {listUsers} from '../src/api/users.mjs';

const get = (url) => {
  const out = {};
  handle({method: 'GET', url}, {writeHead: (status) => { out.status = status; }, end: (body) => { out.body = String(body); }});
  return out;
};

test('listUsers returns every user', () => {
  assert.equal(listUsers().length, 5);
});

test('GET /api/users returns the list', () => {
  const r = get('/api/users');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).length, 5);
});
