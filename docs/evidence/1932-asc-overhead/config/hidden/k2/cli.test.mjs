import test from 'node:test';
import assert from 'node:assert/strict';
import {run} from '../src/cli.mjs';
import {toCsv, toJson} from '../src/export.mjs';
import {AppError} from '../src/errors.mjs';

const rows = [{id: 'u1', name: 'A, B', email: 'a@example.com'}];
const out = (argv) => { let t = ''; run(argv, {rows, out: (s) => { t += s; }}); return t; };

test('list --format csv', () => assert.equal(out(['list', '--format', 'csv']), toCsv(rows)));
test('list --format json は変わらない', () => assert.equal(out(['list', '--format', 'json']), JSON.stringify([{id: 'u1', name: 'A, B', email: 'a@example.com'}], null, 2) + '\n'));
test('既定はjson', () => assert.equal(out(['list']), toJson(rows)));
test('未知の形式はAppErrorのE_FORMAT', () => assert.throws(() => out(['list', '--format', 'xml']), (e) => e instanceof AppError && e.code === 'E_FORMAT'));
