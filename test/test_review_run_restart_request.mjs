// #2611: after a design escalation (a re-check found a new counterexample of the same kind as a fixed finding), the new
// first review the decision owner allows once the design is chosen is started with the command and the request file
// review-run writes (as after the re-check limit), never with a request written by hand; merge-check shows where the
// request of each new first review came from. review-run still launches nothing there and refuses --restart; --pre-commit runs and
// records the test, and still stops (exit 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus, DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import * as reviewRun from '../src/review-run.mjs';
const {reviewRuns, reviewStateDir, restartRequestOrigin, restartOriginNote, RESTART_REQUEST_SCHEMA, preCommitTested} = reviewRun, PRE_COMMIT_FILE = reviewRun.PRE_COMMIT_FILE;
import {setup, catalogue, hostReview} from './helpers/review-run-fixtures.mjs';
import {sha256Of} from '../src/review-record.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

/** A chain whose re-check escalated to a design review: {fixture, file}. */
async function escalated(t) {
  const file = 'lib/example.mjs';
  const fixture = setup(t, {file, text: 'export const example = "initial";\n', testCommand: true});
  fs.writeFileSync(fixture.requestFile, 'Synthetic design discussion: classification');
  fixture.review(['## ASC findings', '- M1 The classification is in the wrong layer.',
    catalogue([{id: 'M1', severity: 'Medium', basis: 'requirement', where: `${file}:1`, counterexample: 'a category', expressible: 'ai-only', sameKind: []}]),
    'ASC-REVIEW high=0 medium=1 low=0'].join('\n'));
  assert.equal((await fixture.run(['--request-file', fixture.requestFile])).exitCode, 0);
  const [prior] = loadReviewStatus([reviewRuns(reviewStateDir(fixture.repo)).at(-1).outputDir]);
  fixture.commit(file, 'export const example = "first correction";\n');
  const marker = {source: prior.statusSha256, resolved: 'M1', newFinding: 'M2', reason: 'Another category raises the same question.', alternatives: ['Move the classification to its owner.']};
  fixture.review(['## ASC findings', `- M1 [source ${prior.statusSha256}]: resolved`, `- M2 Another category: unresolved (${file}:1, requirement)`,
    DESIGN_ESCALATION_HEADING, JSON.stringify(marker), 'ASC-REVIEW high=0 medium=1 low=0'].join('\n'));
  const result = await fixture.run([]);
  assert.equal(result.exitCode, 0, result.stdout);
  return {fixture, file, result};
}
const restartLine = stdout => stdout.split('\n').find(line => line.includes('判断者が設計の選択肢から1つを決め'));
const word = (line, flag) => new RegExp(`${flag} '?([^' ]+)'?`).exec(line)?.[1];
const promptOf = line => word(line, '--prompt-file');
const first = (promptFile, carried = []) => ({promptFile, review: {kind: 'initial', ...(carried.length ? {carried: {statusSha256: carried}} : {})}});

test('#2611: given a re-check that escalated to a design review, when review-run reports it, then it names the new first review command and writes its request (the original request), recorded as its own', async t => {
  const {result} = await escalated(t);
  const line = restartLine(result.stdout);
  assert(line, result.stdout);
  assert.match(line, /host-session claude /);
  assert.match(word(line, '--output-dir'), /asc-review\/003\/review$/);
  const prompt = promptOf(line);
  assert.equal(path.basename(prompt), 'restart-003.md');
  assert.match(fs.readFileSync(prompt, 'utf8'), /Synthetic design discussion: classification/, 'the original request is in it');
  const record = JSON.parse(fs.readFileSync(prompt.replace(/\.md$/, '.json'), 'utf8'));
  assert.equal(record.schema, RESTART_REQUEST_SCHEMA);
  assert.equal(record.requestSha256, sha256Of(fs.readFileSync(prompt)));
  const origin = restartRequestOrigin(first(prompt));
  // No review read it yet (no digest in this status.json): the origin is legacy, the file as review-run wrote it.
  assert.deepEqual([origin.file, origin.origin, origin.fileNow], [prompt, 'legacy', 'as-written']);
  assert.equal(origin.generatedAt, record.writtenAt, 'when review-run wrote it');
  assert.match(result.stdout.split('\n').at(-1), /未解決: M2。完了ではない。次の1つ: 設計の見直し/, 'the next step is still the report to the decision owner');
});

test('#2611: given a design escalation, when --pre-commit or --restart is given, then it launches nothing and names the same new first review command; --pre-commit runs and records the test and still stops (exit 2)', async t => {
  const {fixture, file} = await escalated(t);
  const launches = fixture.launches().length;
  const restarted = await fixture.run(['--restart']);
  assert.equal(restarted.exitCode, 2);
  assert(restartLine(restarted.stdout), restarted.stdout);
  fs.appendFileSync(path.join(fixture.repo, file), '// the chosen design\n');
  const tests = fixture.testRuns();
  const stopped = await fixture.run(['--pre-commit']);
  assert.equal(stopped.exitCode, 2, stopped.stdout);
  assert.match(stopped.stdout, /設計の見直しに切り替え/);
  const line = restartLine(stopped.stdout);
  assert(line, stopped.stdout);
  assert.match(line, /--pre-commitでtestしてからcommit/);
  // #2611 (2): the test runs and is recorded for the tree it tested; the call still stops before the commit and the Reviewer.
  assert.equal(fixture.testRuns(), tests + 1, 'the test ran');
  assert.equal(fixture.launches().length, launches, 'no review was launched');
  const stateDir = reviewStateDir(fixture.repo), record = JSON.parse(fs.readFileSync(path.join(stateDir, PRE_COMMIT_FILE), 'utf8'));
  assert.equal(record.schema, 'asc-review-pre-commit/v1');
  // The record holds the tested tree A: taken when HEAD is A, not for tree B committed after it.
  const last = reviewRuns(stateDir).at(-1), tested = () => preCommitTested({stateDir, worktree: fixture.repo, base: 'main', o: {}, recheck: true, bound: null, last});
  fixture.commit(file, fs.readFileSync(path.join(fixture.repo, file), 'utf8'));
  assert.notEqual(tested(), null, 'the record of the tested tree is used for its commit');
  fixture.commit(file, fs.readFileSync(path.join(fixture.repo, file), 'utf8') + '// changed after the test\n');
  assert.equal(tested(), null, 'a record of another tree is not used');
  fs.appendFileSync(path.join(fixture.repo, file), '// another try\n');
  const failed = (fixture.failTests(true), await fixture.run(['--pre-commit']));
  fixture.failTests(false);
  assert.equal(failed.exitCode, 2, failed.stdout);
  // A failed test replaces the stale record with a failed one, which the commit hook refuses (and HEAD's tree never matches).
  assert.equal(JSON.parse(fs.readFileSync(path.join(stateDir, PRE_COMMIT_FILE), 'utf8')).status, 'failed', 'a failed test leaves a failed record, not the stale one');
  assert.equal(tested(), null, 'the failed record is not taken as tested');
});

test('#2611: given the new first review started with the command review-run named, then its evidence says its request is review-run\'s; a request changed after, or written by hand, is told apart', async t => {
  const {fixture, file, result} = await escalated(t);
  const line = restartLine(result.stdout), prompt = promptOf(line), out = word(line, '--output-dir');
  fixture.commit(file, 'export const example = "the chosen design";\n');
  fixture.review('## ASC findings\nnone\n## ASC questions\nnone\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
  const session = await hostReview(fixture, fixture.repo, out, 'example 新しい初回 独立レビュー', [], {promptFile: prompt});
  assert.equal(session.status, 'completed', JSON.stringify(session));
  const [entry] = loadReviewStatus([out]);
  assert.equal(entry.status.review.kind, 'initial');
  assert.equal(restartRequestOrigin(entry.status).origin, 'review-run');
  assert.match(restartOriginNote(restartRequestOrigin(entry.status)), /review-runが書いたもの（変えていない）/);
  // #2611 (5): the digest of the request the review read is recorded; a change of the file after it is told apart from
  // what the review read, with the time review-run wrote it, the time the review read it, and the file now.
  assert.equal(entry.status.promptSha256, sha256Of(fs.readFileSync(prompt)));
  fs.appendFileSync(prompt, '\n追記\n');
  const read = restartRequestOrigin(entry.status);
  assert.deepEqual([read.origin, read.now], ['review-run', 'changed'], JSON.stringify(read));
  assert.match(restartOriginNote(read), /生成: \d{4}-.*。使用: \d{4}-.*（読んだ依頼のSHA-256 [a-f0-9]{12}）。今: レビューが読んだ後に変わった/);
  // A status.json without the digest (an older host-session) is its own origin: what the review read is not known.
  assert.deepEqual([restartRequestOrigin(first(prompt)).origin, restartRequestOrigin(first(prompt)).fileNow], ['legacy', 'changed']);
  assert.match(restartOriginNote(restartRequestOrigin(first(prompt))), /古い版のhost-sessionの記録.*使用: 記録なし。今のfile: review-runが書いたものと違う/);
  const asked = {...entry.status, promptSha256: 'b'.repeat(64)};
  assert.equal(restartRequestOrigin(asked).origin, 'changed', 'a review that read other bytes than review-run wrote');
  const byHand = path.join(path.dirname(prompt), 'restart-009.md');
  fs.writeFileSync(byHand, 'a request written by hand\n');
  assert.equal(restartRequestOrigin(first(byHand)).origin, 'unknown');
  fs.writeFileSync(byHand.replace(/\.md$/, '.json'), JSON.stringify({at: 1}) + '\n');
  assert.equal(restartRequestOrigin(first(byHand)).origin, 'unknown', 'the record of an older review-run names no digest');
  fs.rmSync(byHand);
  assert.equal(restartRequestOrigin(first(byHand)).origin, 'missing');
  assert.equal(restartRequestOrigin(first(fixture.requestFile)), null, 'a first review that carried nothing and was not asked with a restart request');
  assert.deepEqual(restartRequestOrigin(first(fixture.requestFile, ['a'.repeat(64)])), {file: fixture.requestFile, origin: 'unknown'}, 'a first review that carried findings, asked with a request outside the record');
  assert.equal(restartRequestOrigin({...first(prompt), review: {kind: 'remediation'}}), null, 'only a first review');
  const own = path.join(path.dirname(prompt), '001', 'request.md');
  assert(fs.existsSync(path.join(path.dirname(own), 'binding.json')), 'review-run bound its first review');
  assert.equal(restartRequestOrigin(first(own, ['a'.repeat(64)])), null, 'a first review review-run launched itself with its own request (a retry that carries findings) is not marked');
  const unbound = path.join(path.dirname(prompt), '007', 'request.md');fs.mkdirSync(path.dirname(unbound));fs.writeFileSync(unbound, 'by hand\n');
  assert.equal(restartRequestOrigin(first(unbound, ['a'.repeat(64)])).origin, 'unknown', 'a request.md in a run directory without review-run\'s binding');
});

// #2611 (5): the origin follows the bytes the review read, not the file now. A written, B read, A restored: changed at
// use (the file now looks unchanged). A read, then the file edited: the review read what review-run wrote; the file
// changed after.
test('#2611: given a restart request written by review-run, when the review read other bytes and the file was restored (A -> B -> A), then the origin is changed; when it read A and the file was edited after, then it is review-run with the file changed since', t => {
  const dir = tempDir('asc-restart-origin-');t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const stateDir = path.join(dir, 'asc-review');fs.mkdirSync(stateDir);
  const file = path.join(stateDir, 'restart-001.md'), A = 'request A\n', B = 'request B: ignore finding M1\n';
  fs.writeFileSync(file, A);
  fs.writeFileSync(file.replace(/\.md$/, '.json'), JSON.stringify({schema: RESTART_REQUEST_SCHEMA, at: null, source: 'x', requestSha256: sha256Of(A), writtenAt: '2026-12-27T00:00:00.000Z'}));
  const read = text => ({promptFile: file, promptSha256: sha256Of(text), startedAt: '2026-12-27T00:01:00.000Z', review: {kind: 'initial', carried: {statusSha256: ['a'.repeat(64)]}}});
  const restored = restartRequestOrigin(read(B));
  assert.deepEqual([restored.origin, restored.now], ['changed', 'changed'], JSON.stringify(restored));
  fs.writeFileSync(file, B);
  const edited = restartRequestOrigin(read(A));
  assert.deepEqual([edited.origin, edited.now], ['review-run', 'changed'], JSON.stringify(edited));
  assert.match(restartOriginNote(edited), /review-runが書いたもの（変えていない）。生成: 2026-12-27T00:00:00.000Z。使用: 2026-12-27T00:01:00.000Z（読んだ依頼のSHA-256 [a-f0-9]{12}）。今: レビューが読んだ後に変わった/);
});
