import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus, verifyEvidenceChain, designEscalationOf, previousReviews, DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import {reviewRuns, reviewStateDir} from '../src/review-run.mjs';
import {setup, catalogue, CLEAN} from './helpers/review-run-fixtures.mjs';

// Model the two design discussions as inert review narratives, never as executable operations.
const examples = [
  {
    issue: 2346,
    subject: 'operation classification responsibility',
    first: 'The classification responsibility is assigned to the presentation layer.',
    next: 'Another category raises the same responsibility question.',
    alternative: 'Move the classification responsibility to its documented owner.',
  },
  {
    issue: 2342,
    subject: 'free-form reference classification',
    first: 'Reference selection relies on an informal description.',
    next: 'Another description raises the same selection-design question.',
    alternative: 'Use an explicit structured reference at the input boundary.',
  },
];

for (const example of examples) {
  test(`#2348 example #${example.issue}: ${example.subject} escalates after a same-kind review finding`, async t => {
    const file = 'lib/example.mjs';
    const fixture = setup(t, {file, text: 'export const example = "initial";\n', testCommand: true});
    fs.writeFileSync(fixture.requestFile, `Synthetic design discussion: ${example.subject}`);
    fixture.review([
      '## ASC findings',
      `- M1 ${example.first}`,
      catalogue([{id: 'M1', severity: 'Medium', basis: 'requirement', where: `${file}:1`,
        counterexample: 'The first abstract design category.', expressible: 'ai-only', sameKind: []}]),
      'ASC-REVIEW high=0 medium=1 low=0',
    ].join('\n'));
    const initial = await fixture.run(['--request-file', fixture.requestFile]);
    assert.equal(initial.exitCode, 0, initial.stdout);
    // No light-path.json and a small code change: the small-code tier's line (fix and commit; the re-check below is the
    // Agent's choice) or the normal one; both name the review-run chain.
    assert.match(initial.stdout.split('\n').at(-1), /未解決: M1.*次の1つ: (?:是正してcommitし、再確認せずに上の --review-status でmerge-checkへ進む（段はsmall-code）: )?node .*review-run/);
    const firstRun = reviewRuns(reviewStateDir(fixture.repo)).at(-1);
    const [prior] = loadReviewStatus([firstRun.outputDir]);
    assert.equal(previousReviews([firstRun.outputDir]).round, 1);

    fixture.commit(file, 'export const example = "first correction";\n');
    const marker = {source: prior.statusSha256, resolved: 'M1', newFinding: 'M2',
      reason: example.next, alternatives: [example.alternative]};
    fixture.review([
      '## ASC findings',
      `- M1 [source ${prior.statusSha256}]: resolved`,
      `- M2 ${example.next}: unresolved (${file}:1, requirement)`,
      DESIGN_ESCALATION_HEADING,
      JSON.stringify(marker),
      'ASC-REVIEW high=0 medium=1 low=0',
    ].join('\n'));
    const result = await fixture.run([]);
    assert.equal(result.exitCode, 0, result.stdout);
    assert.match(result.stdout, /設計の見直しに切り替え/);
    assert.match(result.stdout.split('\n').at(-1), /未解決: M2。完了ではない。次の1つ: 設計の見直し/);
    assert.doesNotMatch(result.stdout.split('\n').at(-1), /node .*review-run|git .*commit/);
    const current = reviewRuns(reviewStateDir(fixture.repo)).at(-1);
    const [entry] = loadReviewStatus([current.outputDir]);
    assert.equal(designEscalationOf(entry.status.review, entry.result).kind, 'escalate');
    assert.match(entry.result, /設計の見直しに切り替え/);
    assert.equal(verifyEvidenceChain([prior, entry], {allowOpenLast: true}).ok, true);
    assert.equal(verifyEvidenceChain([prior, entry]).ok, false);
    assert.throws(() => previousReviews([current.outputDir]), /設計の見直しに切り替え/);
    assert.equal(fixture.launches().length, 2);
    assert.equal((await fixture.run(['--restart'])).exitCode, 2);
    assert.equal(fixture.launches().length, 2);
    fs.appendFileSync(path.join(fixture.repo, file), '// another synthetic correction\n');
    const beforeTests = fixture.testRuns();
    const stopped = await fixture.run(['--pre-commit']);
    assert.equal(stopped.exitCode, 2, stopped.stdout);
    assert.match(stopped.stdout, /設計の見直しに切り替え/);
    // #2611 (2): the test runs and is recorded, and the call still stops (exit 2) before the commit and the Reviewer.
    assert.equal(fixture.testRuns(), beforeTests + 1);
    assert.match(stopped.stdout, /commitの前のtestを実行して記録した/);
    assert.equal(fixture.launches().length, 2);
  });
}

test('#2348 a synthetic import-cycle design warning allows verification and reaches the reviewer', async t => {
  const fixture = setup(t, {file: 'lib/a.mjs', text: 'export const label = "a";\n', testCommand: true});
  fs.writeFileSync(fixture.requestFile, 'Synthetic dependency design discussion');
  fs.writeFileSync(path.join(fixture.repo, 'lib/a.mjs'), "export {label} from './b.mjs';\n");
  fs.writeFileSync(path.join(fixture.repo, 'lib/b.mjs'), "export {label} from './a.mjs';\n");
  const before = fixture.testRuns();
  const warning = await fixture.run(['--pre-commit']);
  assert.equal(warning.exitCode, 0, warning.stdout);
  assert.match(warning.stdout, /設計の警告（止めない。/);
  assert.match(warning.stdout, /import の循環/);
  assert.equal(fixture.testRuns(), before + 1);
  assert.equal(fixture.launches().length, 0);

  fixture.commit('lib/a.mjs', "export {label} from './b.mjs';\n");
  fixture.review(CLEAN);
  const reviewed = await fixture.run(['--request-file', fixture.requestFile,
    '--uncertain', '設計: 依存の向きと循環: 検証専用の合成例']);
  assert.equal(reviewed.exitCode, 0, reviewed.stdout);
  assert.equal(fixture.launches().length, 1);
  assert.match(fixture.launches()[0].input, /## 設計の警告/);
  assert.match(fixture.launches()[0].input, /import の循環/);
  assert.match(fixture.launches()[0].input, /設計: 依存の向きと循環: 検証専用の合成例/);
});
