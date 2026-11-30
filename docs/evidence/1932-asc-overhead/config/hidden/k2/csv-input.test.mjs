import test from 'node:test';
import assert from 'node:assert/strict';
import {toCsv} from '../src/export.mjs';
import {AppError} from '../src/errors.mjs';

test('配列でない入力はAppErrorのE_INPUT', () => {
  assert.throws(() => toCsv('x'), (e) => e instanceof AppError && e.code === 'E_INPUT');
});
