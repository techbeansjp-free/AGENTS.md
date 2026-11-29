// gen/lib.mjsの試験（依存なし）。node --test gen/test/lib.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ledgerRuns, outsideOf, skillNamesIn} from '../lib.mjs';

test('台帳：確定の行が予約の行より優先し、確定の無い予約は予約額で残る', () => {
  const runs = ledgerRuns([
    {case: 'form', condition: 'C', rep: 1, costUsd: 4.5, costSource: 'pending'}, {case: 'form', condition: 'C', rep: 1, costUsd: 1.2, costSource: 'host total_cost_usd'},
    {case: 'form', condition: 'A', rep: 1, costUsd: 4.5, costSource: 'pending'}, {case: 'lp', condition: 'C', rep: 1, costUsd: 4.5, costSource: 'pending'},
  ]);
  assert.equal(runs.get('form/C-r1').costUsd, 1.2);
  assert.equal(runs.get('form/A-r1').costSource, 'pending');
  assert.equal(runs.get('lp/C-r1').costSource, 'pending');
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
    assert.equal(outsideOf([d, real], '~'), true);
    assert.equal(outsideOf([d, real], '~/.claude'), true);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('user単位のSkill：symlinkを辿り、frontmatterのnameも数える', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-sk-'));
  try {
    fs.mkdirSync(path.join(d, 'real', 'other'), {recursive: true});
    fs.writeFileSync(path.join(d, 'real', 'other', 'SKILL.md'), '---\nname: asc\ndescription: x\n---\n');
    fs.mkdirSync(path.join(d, 'skills', 'nested'), {recursive: true});
    fs.symlinkSync(path.join(d, 'real', 'other'), path.join(d, 'skills', 'nested', 'linked'));
    const names = skillNamesIn(path.join(d, 'skills'));
    assert.ok(names.includes('asc') && names.includes('linked'), JSON.stringify(names));
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});
