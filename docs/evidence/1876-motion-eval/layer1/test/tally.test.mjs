// Synthetic checks of layer3/tally.mjs (rule 3 input from the owner's answers). Run: node --test layer1/test/tally.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {tally} from '../../layer3/tally.mjs';

const key = {pairs: {p1: {left: 'M-m01-1', right: 'A-m01-1'}, p2: {left: 'A-m02-1', right: 'M-m02-1'}, p3: {left: 'M-m03-1', right: 'A-m03-1'}, p4: {left: 'A-m04-1', right: 'M-m04-1'}}};
test('counts the M side by the key, whichever side it is on; blanks and 判断しない are left out', () => {
  const t = tally({answers: {p1: {左: '不適', 右: '適', better: '右'}, p2: {左: '適', 右: '不適', better: '左'}, p3: {左: '判断しない', 右: '適'}, p4: {}}}, key);
  assert.deepEqual(t, {pairs: 2, mUnfit: 2, aUnfit: 0, notJudgedM: 2, better: {M: 0, A: 2, same: 0, none: 2}});
});
test('no answers: no pair judged', () => {
  assert.equal(tally({answers: {}}, key).pairs, 0);
});
