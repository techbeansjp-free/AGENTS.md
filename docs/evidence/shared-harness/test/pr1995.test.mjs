// #1996: dry-run.mjs checks rule.maxCostRatio of rule.mode reduction with the judge's own check (overhead.mjs
// reductionRuleProblems); other modes are unchanged. #1995: rescore.mjs writes a rescoring after a measurement only into
// results/rescored/ with both sha256 of each changed module, and refuses everything else.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const OV = await import('../overhead.mjs');
const RS = await import('../rescore.mjs');

test('#1996 reductionRuleProblems: presence, type and range of maxCostRatio; the same check as reductionVerdict', () => {
  const rule = {mode: 'reduction', baseline: 'N', candidate: 'C', maxCostRatio: 0.85};
  assert.deepEqual(OV.reductionRuleProblems(rule), []);
  for (const bad of [undefined, null, '0.85', 0, 1, 1.2, -0.1, Number.NaN]) {
    const r = {...rule, maxCostRatio: bad};
    assert.match(OV.reductionRuleProblems(r).join(' '), /maxCostRatio/, String(bad));
    assert.throws(() => OV.reductionVerdict([], r), /maxCostRatio/, `the judge refuses ${bad} too`);
  }
  for (const r of [undefined, {mode: 'overhead'}, {mode: 'levels', maxCostRatio: 5}, {}]) assert.deepEqual(OV.reductionRuleProblems(r), [], 'no check outside reduction');
});

test('#1996 dry-run.mjs adds the reductionRule check only for rule.mode reduction', () => {
  const src = fs.readFileSync(path.join(T, '..', 'dry-run.mjs'), 'utf8');
  assert.match(src, /if \(conds\.rule\?\.mode === 'reduction'\) add\('reductionRule', reductionRuleProblems\(conds\.rule\)\.length === 0/);
});

const fx = {records: [{stage: '#1 m', fixedAtCommit: 'aaa', ledgerId: 'L1', files: {'harness/score.mjs': 'old', 'config/cases.json': 'c'}}]};
const ok = {fx, diff: ['harness/score.mjs'], dirty: '', outExists: false, ledgerId: 'L1', reason: 'score.mjs Task (#1)'};

test('#1995 rescoreProblems: only a committed harness fix, the fixation ledger, a reason and a new rescored/', () => {
  assert.deepEqual(RS.rescoreProblems(ok), []);
  assert.match(RS.rescoreProblems({...ok, outExists: true}).join(' '), /never overwritten/);
  assert.match(RS.rescoreProblems({...ok, dirty: ' M score.mjs'}).join(' '), /uncommitted/);
  assert.match(RS.rescoreProblems({...ok, ledgerId: 'L2'}).join(' '), /not the fixation's/);
  assert.match(RS.rescoreProblems({...ok, reason: null}).join(' '), /--reason/);
  assert.match(RS.rescoreProblems({...ok, diff: ['harness/score.mjs', 'config/cases.json']}).join(' '), /only harness modules/);
  assert.match(RS.rescoreProblems({...ok, diff: ['base/conditions.json']}).join(' '), /only harness modules/);
  assert.match(RS.rescoreProblems({...ok, diff: []}).join(' '), /no harness module differs/);
  assert.match(RS.rescoreProblems({...ok, fx: null, diff: null}).join(' '), /no record/);
});

test('#1995 officialMatchProblems (review M-1): the same raw records and ledger as the official collection', () => {
  const published = {rawRunsSha256: 'R', files: {'ledger.jsonl': 'L'}};
  assert.deepEqual(RS.officialMatchProblems({published, rawRunsSha256: 'R', ledgerSha256: 'L'}), []);
  assert.match(RS.officialMatchProblems({published, rawRunsSha256: 'R2', ledgerSha256: 'L'}).join(' '), /raw records/);
  assert.match(RS.officialMatchProblems({published, rawRunsSha256: 'R', ledgerSha256: 'L2'}).join(' '), /ledger/);
  assert.match(RS.officialMatchProblems({published: null, rawRunsSha256: 'R', ledgerSha256: 'L'}).join(' '), /published\.json is missing/);
});

test('#1995 rescoreRecord: both sha256 of each changed module and the official result', () => {
  const r = RS.rescoreRecord({fx, diff: ['harness/score.mjs'], now: {'harness/score.mjs': 'new'}, head: 'bbb', reason: 'x', rawRunsSha256: 'R', ledgerSha256: 'L', at: 't'});
  assert.deepEqual(r.modules, {'harness/score.mjs': {fixed: 'old', rescored: 'new'}});
  assert.deepEqual(r.official, {results: 'results/', fixedAtCommit: 'aaa', ledgerId: 'L1', rawRunsSha256: 'R', ledgerSha256: 'L'});
  assert.equal(r.rescoredAtCommit, 'bbb');
  assert.equal(RS.RESCORED, 'rescored');
});
