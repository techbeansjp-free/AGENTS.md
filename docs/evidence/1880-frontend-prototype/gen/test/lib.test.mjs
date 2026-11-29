// gen/lib.mjsの試験（依存なし）。node --test gen/test/lib.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ledgerRuns, outsideOf} from '../lib.mjs';

test('台帳：確定の行が予約の行より優先し、確定の無い予約は予約額で残る', () => {
  const runs = ledgerRuns([
    {condition: 'C', rep: 1, costUsd: 4.5, costSource: 'pending'}, {condition: 'C', rep: 1, costUsd: 1.2, costSource: 'host total_cost_usd'},
    {condition: 'A', rep: 1, costUsd: 4.5, costSource: 'pending'},
  ]);
  assert.equal(runs.get('C-r1').costUsd, 1.2);
  assert.equal(runs.get('A-r1').costSource, 'pending');
});
test('外の判定：/tmpの別名（/private/tmp）、相対path、../', () => {
  const d = fs.mkdtempSync(path.join('/tmp', 'asc1880-lib-'));
  try {
    fs.writeFileSync(path.join(d, 'a.txt'), 'x');
    const real = fs.realpathSync(d);
    assert.equal(outsideOf([d, real], path.join(real, 'a.txt')), false);
    assert.equal(outsideOf([d, real], path.join(d, 'a.txt')), false);
    assert.equal(outsideOf([d, real], 'a.txt'), false);
    assert.equal(outsideOf([d, real], '../x'), true);
    assert.equal(outsideOf([d, real], os.homedir()), true);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});
