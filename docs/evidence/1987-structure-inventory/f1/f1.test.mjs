// node --test docs/evidence/1987-structure-inventory/f1/f1.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {unitsOf} from './split-sentences.mjs';
import {classify} from './classify.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {signalsOf, splitAtMerge, tally, ledgerOf} from './tally-merge.mjs';

test('units: table rows are units, 。 inside （） and code spans does not split', () => {
  const md = '## H\n\n前の文（括弧。中）である。`a。b`も一つ。\n\n| 段 | 範囲 |\n| --- | --- |\n| 既定 | しない。続き |\n\n## 次\n外';
  const {units} = unitsOf(md, 'H');
  assert.deepEqual(units.map((u) => u.text), ['前の文（括弧。中）である。', '`a。b`も一つ。', '| 既定 | しない。続き |']);
});

test('classify: fails when the section changed after classification', () => {
  const spec = {base: 'x', sections: [{file: 'f', heading: 'H', units: 2, sectionBytes: 1, rows: [[1, 'M', [], ''], [2, 'N', ['core'], '']]}]};
  assert.throws(() => classify(spec, () => '## H\nA。B。'), /classified/);
});

test('classify: shares, movable excludes core and #1887 units', () => {
  const md = '## H\nA。BB。CCC。';
  const bytes = Buffer.byteLength(md);
  const sha = unitsOf(md, 'H').units.map((u) => u.sha);
  const spec = {base: 'x', sections: [{file: 'f', heading: 'H', primary: true, units: 3, sectionBytes: bytes, rows: [[1, 'M', [], '', sha[0]], [2, 'E', ['x9'], '', sha[1]], [3, 'N', ['mixed'], '', sha[2]]]}]};
  const s = classify(spec, () => md).sections[0];
  // A same-length edit of a unit is caught by its sha256 prefix.
  assert.throws(() => classify(spec, () => md.replace('BB', 'XX')), /changed/);
  assert.throws(() => classify({...spec, sections: [{...spec.sections[0], rows: [...spec.sections[0].rows, [9, 'N', [], '', 'x']]}]}, () => md), /out-of-range/);
  assert.equal(s.shareCountME, 66.7);
  assert.equal(s.movableBytes, Buffer.byteLength('A。'));
  assert.equal(s.verbatim1887.length, 1);
});

test('signals: merge, merge-check with a PR variable, wrappers, post-merge commands', () => {
  const s = signalsOf("P=2019; node bin/asc-v05.mjs merge-check o/r $P --head x --base main --reviewed y --grant-at 2026-11-27T00:00:00+09:00 --revocation-repo o/r && gh pr merge 2019 --merge --match-head-commit $H");
  assert.equal(s.merge, '2019'); assert.equal(s.matchHead, true); assert.deepEqual(s.mcBefore, ['2019']); assert.deepEqual(s.grantAt, ['2019']);
  assert.equal(signalsOf("grep 'gh pr merge 12345' x").merge, undefined);
  assert.deepEqual(signalsOf('bash $S/shipseq.sh "2040:abc123:/w" "2041:def456:/v"').wrapper.map((w) => w.pr), ['2040', '2041']);
  assert.deepEqual(signalsOf("jq -r '.commands[]' $S/pmc2032.json | while read -r c; do eval \"$c\"; done").pmcExec, ['2032']);
  const sp = splitAtMerge('node bin/asc-v05.mjs merge-check o/r 2017 --head h --base main --reviewed r && gh pr merge 2017 --merge --match-head-commit h && node bin/asc-v05.mjs merge-check o/r 2017 --head h --base main --after-merge && git merge --ff-only origin/main');
  assert.deepEqual(sp.before.mcBefore, ['2017']); assert.deepEqual(sp.after.mcAfter, ['2017']); assert.equal(sp.after.ff, true);
});

test('tally: a merge call counts only when GitHub merged that PR right after it', () => {
  const line = (t, c) => JSON.stringify({type: 'assistant', timestamp: t, message: {content: [{type: 'tool_use', id: t, name: 'Bash', input: {command: c}}]}});
  const text = [
    line('2026-12-02T02:00:00Z', 'node bin/asc-v05.mjs merge-check o/r 2100 --head h --base main --reviewed h'),
    line('2026-12-02T02:01:00Z', 'gh pr merge 2100 --merge --match-head-commit h'),
    line('2026-12-02T02:02:00Z', 'git merge --ff-only origin/main && git worktree remove w'),
    line('2026-12-02T02:03:00Z', 'gh pr merge 2101 --merge'),
  ].join('\n');
  const out = tally({sources: [{file: 'a', sub: false, group: 'g'}], prs: [{number: 2100, mergedAt: '2026-12-02T02:01:05Z'}, {number: 2101, mergedAt: '2026-12-05T00:00:00Z'}], until: Date.parse('2026-12-04T00:00:00Z'), windowMs: 3600_000, read: () => text});
  assert.equal(out.all.n, 1);
  assert.equal(out.all.mergeCheckBefore, 1); assert.equal(out.all.ffSync, 1); assert.equal(out.all.worktreeRemove, 1); assert.equal(out.all.threadCheckBefore, 1);
  assert.equal(out.directUnmatched, 1);
});

test('ledger: the merge-check output counts only for the merged HEAD and before mergedAt', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f1-ledger-'));
  const mc = (head, at) => JSON.stringify({mode: 'before-merge', passed: true, head, observedAt: at, items: [{name: 'threads', status: 'pass'}, {name: 'revocation', status: 'pass'}]});
  fs.writeFileSync(path.join(dir, 'mc1.json'), mc('a'.repeat(40), '2026-12-03T00:00:00Z'));
  fs.writeFileSync(path.join(dir, 'mc2.json'), mc('b'.repeat(40), '2026-12-03T00:00:00Z'));
  fs.writeFileSync(path.join(dir, 'pmc1.json'), JSON.stringify({passed: false}));
  fs.writeFileSync(path.join(dir, 'ship1.log'), '{"after":true}\n+ git -C r merge --ff-only --no-overwrite-ignore x\n');
  const ok = ledgerOf(dir, '1', {head: 'a'.repeat(40), mergedAt: Date.parse('2026-12-03T00:01:00Z')});
  assert.equal(ok.mergeCheckBefore, true); assert.equal(ok.threadCheckBefore, true); assert.equal(ok.postMergeCheck, true); assert.equal(ok.postMergeCheckPassed, false);
  assert.equal(ok.afterMergeCheck, true); assert.equal(ok.ffSync, true); assert.equal(ok.worktreeRemove, false);
  assert.equal(ledgerOf(dir, '2', {head: 'c'.repeat(40), mergedAt: Date.parse('2026-12-03T00:01:00Z')}).mergeCheckBefore, false);
  assert.equal(ledgerOf(dir, '1', {head: 'a'.repeat(40), mergedAt: Date.parse('2026-12-02T00:00:00Z')}).mergeCheckBefore, false);
  fs.rmSync(dir, {recursive: true});
});

test('tally: a check older than the before-window does not count', () => {
  const line = (t, c) => JSON.stringify({type: 'assistant', timestamp: t, message: {content: [{type: 'tool_use', id: t, name: 'Bash', input: {command: c}}]}});
  const text = [line('2026-12-02T00:00:00Z', 'node bin/asc-v05.mjs merge-check o/r 2100 --head h --base main --reviewed h'), line('2026-12-02T08:00:00Z', 'gh pr merge 2100 --merge --match-head-commit h')].join('\n');
  const out = tally({sources: [{file: 'a', sub: false, group: 'g'}], prs: [{number: 2100, mergedAt: '2026-12-02T08:00:05Z'}], until: Date.parse('2026-12-04T00:00:00Z'), windowMs: 3600_000, read: () => text});
  assert.equal(out.all.n, 1); assert.equal(out.all.mergeCheckBefore, 0);
});
