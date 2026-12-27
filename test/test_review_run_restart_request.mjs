// #2611: after a design escalation (a re-check found a new counterexample of the same kind as a fixed finding), the new
// first review the decision owner allows once the design is chosen is started with the command and the request file
// review-run writes (as after the re-check limit), never with a request written by hand; merge-check shows where the
// request of each new first review came from. review-run still launches nothing there, refuses --restart and runs no test
// for --pre-commit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus, DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import {reviewRuns, reviewStateDir, restartRequestOrigin, restartOriginNote, RESTART_REQUEST_SCHEMA} from '../src/review-run.mjs';
import {setup, catalogue, hostReview} from './helpers/review-run-fixtures.mjs';
import {sha256Of} from '../src/review-record.mjs';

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
  assert.deepEqual(restartRequestOrigin(first(prompt)), {file: prompt, origin: 'review-run'});
  assert.match(result.stdout.split('\n').at(-1), /未解決: M2。完了ではない。次の1つ: 設計の見直し/, 'the next step is still the report to the decision owner');
});

test('#2611: given a design escalation, when --pre-commit or --restart is given, then it still stops without a test or a launch, and names the same new first review command', async t => {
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
  assert.match(line, /testは直接実行してからcommit/);
  assert.equal(fixture.testRuns(), tests, 'no test ran');
  assert.equal(fixture.launches().length, launches, 'no review was launched');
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
  fs.appendFileSync(prompt, '\n追記\n');
  assert.equal(restartRequestOrigin(first(prompt)).origin, 'changed');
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
