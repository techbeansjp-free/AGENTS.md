// #2056: a cell whose own default install appends the read-trigger block (PR #2057: project-assets --apply adds it
// without --adopt-read-trigger) states cells.<id>.expectPointer; the dry run then checks CLAUDE.md as an adopted block and
// the probe expects the pointer. An afterInstallFiles value may be a file of the evidence directory pinned by sha256
// ({from, sha256[, entry]}, as extraFiles). A config without the fields behaves as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const T = path.dirname(fileURLToPath(import.meta.url));
process.env.ASC_EVAL_CONFIG = path.join(T, 'config');
const PC = await import('../probe-check.mjs');
const DR = await import('../dry-run.mjs');
const MF = await import('../make-fixture.mjs');

test('#2056 expectsPointer: cells.<id>.expectPointer wins; without it the #2028 rule', () => {
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'candidate', expectPointer: true}), true);
  assert.equal(PC.expectsPointer({adopt: 'claude-md'}, {source: 'release', adopt: 'claude-md', expectPointer: false}), false);
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'release'}), false, 'no field: the default install of #1932 expects none');
  assert.equal(PC.expectsPointer({adopt: null}, {source: 'release', adopt: 'claude-md'}), true, 'the #2028 cell adopt');
  assert.equal(PC.expectsPointer({}, {source: 'release'}), true, 'no field anywhere: as #1820');
});

test('#2056 defaultBlockOf: only a cell with expectPointer true is checked as carrying the block', () => {
  assert.equal(DR.defaultBlockOf({cells: {B: {expectPointer: true}}}, 'B'), true);
  assert.equal(DR.defaultBlockOf({cells: {A: {}}}, 'A'), false);
  assert.equal(DR.defaultBlockOf({}, 'A'), false);
  const block = `${DR.OPEN}\nこのプロジェクトでASCを使う。\n${DR.CLOSE}\n`;
  assert.deepEqual(DR.claudeMdProblems(`# x\n\n${block}`, '# x\n'), []);
  assert.ok(DR.claudeMdProblems('# x\n', '# x\n').length > 0, 'a cell that expects the block fails without it');
});

test('#2056 an afterInstallFiles value pinned by sha256 is read like extraFiles; a wrong sha256 is refused', () => {
  const src = fs.readFileSync(path.join(T, '..', 'make-fixture.mjs'), 'utf8');
  assert.match(src, /fs\.writeFileSync\(p, extraFileBytes\(name, text\)\);/, 'afterInstallFiles are written through extraFileBytes');
  const bundle = '2056-reach-confirmation/config/fixtures/R-skills.json';
  const files = JSON.parse(fs.readFileSync(path.join(T, '..', '..', bundle), 'utf8')).files;
  const [name, text] = Object.entries(files)[0];
  assert.equal(String(MF.extraFileBytes(name, 'inline')), 'inline', 'inline text as before');
  assert.throws(() => MF.extraFileBytes(name, {from: bundle, sha256: '0'.repeat(64), entry: name}), /differs from the sha256/);
  assert.equal(Buffer.from(MF.extraFileBytes(name, {from: bundle, sha256: createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'), entry: name})).toString('utf8'), text);
});

