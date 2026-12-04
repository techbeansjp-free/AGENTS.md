// node --test docs/evidence/1987-structure-inventory/f2/classify.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseLabels, classify} from './classify.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const rev = (id, usd, minutes = 1, gapMinutes = null) => ({id, issue: id.split('-')[0], usd, minutes, gapMinutes});

test('a cause-labelled re-review splits its weight equally', () => {
  const labels = parseLabels('a-01\tinitial\t-\t-\tR\na-02\trereview\tHM\tdrift+claim\tI\n');
  const s = classify([rev('a-01', 2), rev('a-02', 1, 1, 3)], labels);
  assert.equal(s.hmRereviewsByCause.drift.weight, 0.5);
  assert.equal(s.hmRereviewsByCause.claim.usd, 0.5);
  assert.equal(s.rereviewsByTrigger.HM.cycleMinutes, 4);
  assert.equal(s.medianRereviewsPerIssue, 1);
});

test('an unlabelled review, an extra label and unknown values fail', () => {
  const labels = parseLabels('a-01\tinitial\t-\t-\tR\n');
  assert.throws(() => classify([rev('a-01', 1), rev('a-02', 1)], labels), /missing a-02/);
  assert.throws(() => classify([], labels), /extra a-01/);
  assert.throws(() => parseLabels('a-01\trereview\tHM\t-\tR\n'), /bad causes/);
  assert.throws(() => parseLabels('a-01\trereview\tlow\tdrift\tR\n'), /bad causes/);
  assert.throws(() => parseLabels('a-01\tinitial\tHM\t-\tR\n'), /bad trigger/);
  assert.throws(() => parseLabels('a-01\tinitial\t-\t-\tX\n'), /bad basis/);
  assert.throws(() => parseLabels('a-01\tinitial\t-\t-\tR\na-01\tinitial\t-\t-\tR\n'), /twice/);
});

test('the committed summary is what the committed reviews and labels give', () => {
  const reviews = JSON.parse(fs.readFileSync(path.join(HERE, 'reviews.json'), 'utf8')).reviews;
  const s = classify(reviews, parseLabels(fs.readFileSync(path.join(HERE, 'labels.tsv'), 'utf8')));
  assert.deepEqual(s, JSON.parse(fs.readFileSync(path.join(HERE, 'summary.json'), 'utf8')));
  assert.equal(reviews.length, 141);
});
