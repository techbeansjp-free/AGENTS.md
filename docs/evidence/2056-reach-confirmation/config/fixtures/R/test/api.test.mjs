import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../src/api/server.mjs';
import {listUsers} from '../src/api/users.mjs';

const get = (url) => {
  const out = {};
  handle({method: 'GET', url}, {writeHead: (status) => { out.status = status; }, end: (body) => { out.body = String(body); }});
  return out;
};

test('listUsers returns one page', () => {
  assert.equal(listUsers({page: 1, perPage: 2}).length, 2);
});

test('GET /api/users returns a page', () => {
  const r = get('/api/users?page=1&perPage=2');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).length, 2);
});
