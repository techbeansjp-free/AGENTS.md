// #1928: synthetic tests of the judge-tool fixes (pair-judge.mjs, text-check.mjs, blind-pairs.mjs, video-pair-judge.mjs).
// No model call, no docker, no network: the claude and codex commands are stub shell scripts on PATH.
// Usage: node --test docs/evidence/shared-harness/test/judge-tools.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseChoice, calibrationScore, calibrationByEvaluator, resumeProblems, repsOk, isMain, scrubbed} from '../pair-judge.mjs';
import {checkText} from '../text-check.mjs';
import {makePairs, inputProblems, unblind, MAX_ITEMS} from '../blind-pairs.mjs';
import * as video from '../video-pair-judge.mjs';

const H = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = (tag) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `asc-1928-${tag}-`)));
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const PAIRS = {schema: 'asc-pairs/v1', question: 'q', pairs: [{id: 'p1', brief: 'b', a: 'x', b: 'y'}, {id: 'p2', brief: 'b', a: 'u', b: 'v'}]};

// A stub claude printing the given JSON result and exiting with the given status.
function stubClaude(bin, {result = '理由。\n{"choice":"A"}', status = 0} = {}) {
  const json = JSON.stringify({result, total_cost_usd: 0.01, modelUsage: {'claude-opus-5-5': {}}});
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\ncat >/dev/null\nprintf '%s' '${json.replace(/'/g, "'\\''")}'\nexit ${status}\n`, {mode: 0o755});
}
// A stub codex writing the answer to the -o file and exiting with the given status (`codex --version` prints a version).
function stubCodex(bin, {answer = '{"choice":"B"}', status = 0} = {}) {
  fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh
if [ "$1" = "--version" ]; then echo "codex-cli 0.0.1"; exit 0; fi
out=""; while [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then out="$2"; shift; fi; shift; done
cat >/dev/null
printf '%s\\n' '${answer}' > "$out"
echo '{"type":"item.completed","item":{"type":"agent_message"}}'
exit ${status}
`, {mode: 0o755});
}
function judgeRun(d, extra, {pairs = PAIRS, out = path.join(d, 'out', 'claude.jsonl')} = {}) {
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify(pairs));
  fs.writeFileSync(path.join(d, 'token'), 't');
  const work = path.join(d, 'work'); fs.mkdirSync(work, {recursive: true});
  const r = spawnSync(process.execPath, [path.join(H, 'pair-judge.mjs'), 'run', '--pairs', path.join(d, 'pairs.json'), '--out', out, '--work', work, '--token-file', path.join(d, 'token'), '--cap-usd', '1', ...extra],
    {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1', PATH: `${path.join(d, 'bin')}:${process.env.PATH}`}});
  return {r, out, work};
}
const withBin = (tag, fn) => { const d = tmp(tag); try { fs.mkdirSync(path.join(d, 'bin')); fn(d); } finally { fs.rmSync(d, {recursive: true, force: true}); } };

test('#1928 pair-judge: the calibration is scored per evaluator; a mixed set is refused', () => {
  const key = {d1: {original: 'A', kind: 'degraded'}, c1: {original: null, kind: 'control'}};
  const r = (evaluator, model, id, rep, choice) => ({evaluator, model, id, rep, choice});
  const recs = [r('claude', 'opus', 'd1', 1, 'A'), r('claude', 'opus', 'd1', 2, 'A'), r('claude', 'opus', 'c1', 1, 'same'), r('claude', 'opus', 'c1', 2, 'same'),
    r('codex', 'm', 'd1', 1, 'B'), r('codex', 'm', 'd1', 2, 'B'), r('codex', 'm', 'c1', 1, 'same'), r('codex', 'm', 'c1', 2, 'same')];
  assert.throws(() => calibrationScore(recs, key), /more than one evaluator/);
  const by = calibrationByEvaluator([...recs, r('codex', 'm', 'zz', 1, 'A')], key, {reps: 2});
  assert.deepEqual(by.unknownIds, ['zz'], 'a record of another pairs file is listed');
  assert.deepEqual(Object.keys(by.evaluators).sort(), ['claude/opus', 'codex/m']);
  assert.equal(by.evaluators['claude/opus'].hitRate, 1);
  assert.equal(by.evaluators['codex/m'].hitRate, 0);
  assert.equal(by.meets, false);
  // The same evaluator with another model is another evaluator.
  assert.throws(() => calibrationScore([...recs.slice(0, 3), r('claude', 'sonnet', 'c1', 2, 'same')], key), /more than one evaluator/);
  assert.equal(calibrationByEvaluator(recs.slice(0, 4), key, {reps: 2}).meets, true);
  assert.equal(calibrationByEvaluator([], key).meets, false);
  // Codex runs of different CLI versions are different evaluators (review r1 L3).
  const cv = (v, id, rep) => ({evaluator: 'codex', model: null, cliVersion: v, id, rep, choice: 'same', plannedReps: 1});
  assert.deepEqual(Object.keys(calibrationByEvaluator([cv('1', 'c1', 1), cv('2', 'd1', 1)], key).evaluators).sort(), ['codex//1', 'codex//2']);
});

test('#1928 pair-judge: a missing, repeated or extra planned trial makes the calibration incomplete', () => {
  const key = {d1: {original: 'A', kind: 'degraded'}, d2: {original: 'B', kind: 'degraded'}};
  const full = [{id: 'd1', rep: 1, choice: 'A'}, {id: 'd1', rep: 2, choice: 'A'}, {id: 'd2', rep: 1, choice: 'B'}, {id: 'd2', rep: 2, choice: 'B'}];
  const ok = calibrationScore(full, key, {reps: 2});
  assert.deepEqual([ok.complete, ok.meets, ok.plannedReps], [true, true, 2]);
  const lost = calibrationScore(full.slice(0, 3), key, {reps: 2});
  assert.deepEqual([lost.complete, lost.meets, lost.missingTrials], [false, false, ['d2#2']]);
  // Review r1 M1: without --reps the planned reps come from the records' plannedReps, never from the most reps seen.
  const stopped = full.map((x) => ({...x, plannedReps: 3}));
  assert.deepEqual([calibrationScore(stopped, key).complete, calibrationScore(stopped, key).missingTrials], [false, ['d1#3', 'd2#3']]);
  assert.equal(calibrationScore(full.map((x) => ({...x, plannedReps: 2})), key).complete, true);
  assert.deepEqual([calibrationScore(full, key).complete, calibrationScore(full, key).meets], [false, false], 'planned reps unknown');
  assert.throws(() => calibrationScore([{...full[0], plannedReps: 2}, ...full.slice(1).map((x) => ({...x, plannedReps: 3}))], key), /different plannedReps/);
  // Review r2 L1: a given --reps must agree with the records' plannedReps.
  assert.throws(() => calibrationScore(stopped, key, {reps: 2}), /differs from the records' plannedReps/);
  assert.equal(calibrationScore(full, key, {reps: 2}).complete, true, 'records without plannedReps (the older form) take --reps');
  const onlyOne = calibrationScore(full.slice(0, 2), key, {reps: 2});
  assert.deepEqual([onlyOne.meets, onlyOne.missingTrials], [false, ['d2#1', 'd2#2']], 'a pair of the key with no record is missing');
  assert.deepEqual(calibrationScore(full, key, {reps: 3}).missingTrials, ['d1#3', 'd2#3'], 'the planned reps, when given');
  assert.deepEqual(calibrationScore([...full, full[0]], key, {reps: 2}).duplicateTrials, ['d1#1']);
  assert.deepEqual(calibrationScore(full, key, {reps: 1}).extraTrials, ['d1#2', 'd2#2']);
  assert.equal(calibrationScore([], key).complete, false);
});

test('#1928 pair-judge: the choice is read from the last line only; --reps is a positive integer', () => {
  assert.equal(parseChoice('{"choice":"A"}\nでもBが良い。'), null);
  assert.equal(parseChoice('{"choice":"A"}\n{"choice":"B"} と考える'), null);
  assert.equal(parseChoice('Aを選ぶ。\n  {"choice": "same"}  \n\n'), 'same');
  for (const v of ['1', '2', '18']) assert.equal(repsOk(v), true, v);
  for (const v of ['0', '-1', '1.5', 'two', '', ' 2', '2x', null, undefined]) assert.equal(repsOk(v), false, String(v));
  withBin('reps', (d) => {
    stubClaude(path.join(d, 'bin'));
    for (const reps of ['0', 'abc', '1.5']) {
      const {r, out} = judgeRun(d, ['--evaluator', 'claude', '--model', 'opus', '--reps', reps]);
      assert.equal(r.status, 3, reps); assert.match(r.stderr, /--reps/);
      assert.equal(fs.existsSync(out), false);
    }
    const s = spawnSync(process.execPath, [path.join(H, 'pair-judge.mjs'), 'score', '--records', path.join(d, 'none.jsonl'), '--key', path.join(d, 'none.json'), '--reps', '0'], {encoding: 'utf8'});
    assert.equal(s.status, 3);
  });
});

test('#1928 pair-judge: a non-zero exit leaves no choice (claude and codex stubs)', () => {
  withBin('exit', (d) => {
    stubClaude(path.join(d, 'bin'), {status: 1});
    const {r, out} = judgeRun(d, ['--evaluator', 'claude', '--model', 'opus', '--reps', '1']);
    assert.equal(r.status, 0, r.stderr);
    const recs = lines(out);
    assert.equal(recs.length, 2);
    for (const x of recs) { assert.equal(x.choice, null); assert.equal(x.rawChoice, null); assert.match(x.error, /exit 1/); }
  });
  withBin('exit-codex', (d) => {
    stubCodex(path.join(d, 'bin'), {status: 2});
    const {r, out} = judgeRun(d, ['--evaluator', 'codex', '--codex-model', 'm', '--reps', '1'], {out: path.join(d, 'out', 'codex.jsonl')});
    assert.equal(r.status, 0, r.stderr);
    for (const x of lines(out)) { assert.equal(x.choice, null); assert.match(x.error, /exit 2/); }
  });
  withBin('exit-ok', (d) => {
    stubCodex(path.join(d, 'bin'));
    const {r, out} = judgeRun(d, ['--evaluator', 'codex', '--codex-model', 'm', '--reps', '1'], {out: path.join(d, 'out', 'codex.jsonl')});
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(lines(out).map((x) => [x.choice, x.cliVersion]), [['B', 'codex-cli 0.0.1'], ['B', 'codex-cli 0.0.1']]);
  });
});

test('#1928 pair-judge: the pairs file is read once, its sha256 recorded, work is only a name, plannedReps recorded', () => {
  const src = fs.readFileSync(path.join(H, 'pair-judge.mjs'), 'utf8');
  assert.equal(src.split("readFileSync(opt('--pairs')").length - 1, 1, 'one read of the pairs file');
  withBin('sha', (d) => {
    stubClaude(path.join(d, 'bin'));
    // Review r1 H1: --out in another temporary directory than --work; no part of the local path reaches the record.
    const other = tmp('out');
    try {
      const {r, out} = judgeRun(d, ['--evaluator', 'claude', '--model', 'opus', '--reps', '1'], {out: path.join(other, 'claude.jsonl')});
      assert.equal(r.status, 0, r.stderr);
      for (const x of lines(out)) {
        assert.equal(x.pairsSha256, sha(fs.readFileSync(path.join(d, 'pairs.json'))));
        assert.equal(x.work, 'work');
        assert.equal(x.plannedReps, 1);
        for (const part of [os.userInfo().username, path.basename(d), ...fs.realpathSync(os.tmpdir()).split(path.sep).filter((x) => x.length >= 6)]) assert.ok(!JSON.stringify(x).includes(part), part);
      }
    } finally { fs.rmSync(other, {recursive: true, force: true}); }
  });
  // Review r1 L5: a missing directory of --out is refused before any call.
  withBin('nodir', (d) => {
    fs.writeFileSync(path.join(d, 'bin', 'claude'), '#!/bin/sh\ntouch "$0.called"\nexit 1\n', {mode: 0o755});
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify(PAIRS)); fs.writeFileSync(path.join(d, 'token'), 't');
    const work = path.join(d, 'work'); fs.mkdirSync(work);
    const r = spawnSync(process.execPath, [path.join(H, 'pair-judge.mjs'), 'run', '--pairs', path.join(d, 'pairs.json'), '--evaluator', 'claude', '--model', 'opus', '--reps', '1',
      '--out', path.join(d, 'missing', 'o.jsonl'), '--work', work, '--token-file', path.join(d, 'token'), '--cap-usd', '1'], {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1', PATH: `${path.join(d, 'bin')}:${process.env.PATH}`}});
    assert.equal(r.status, 3); assert.match(r.stderr, /directory of --out/);
    assert.equal(fs.existsSync(path.join(d, 'bin', 'claude.called')), false, 'no call');
  });
});

test('#1928 pair-judge: a resume refuses records of another pairs file, model, evaluator or swap setting', () => {
  const base = {evaluator: 'claude', model: 'opus', pairsSha256: 's1', swap: true};
  const rec = (o) => ({id: 'p1', rep: 1, evaluator: 'claude', model: 'opus', pairsSha256: 's1', swapped: false, ...o});
  assert.deepEqual(resumeProblems([rec({}), rec({rep: 2, swapped: true})], base), []);
  assert.match(resumeProblems([rec({pairsSha256: 's2'})], base).join(), /pairsSha256/);
  assert.match(resumeProblems([rec({model: 'sonnet'})], base).join(), /model/);
  assert.match(resumeProblems([rec({evaluator: 'codex'})], base).join(), /evaluator/);
  assert.match(resumeProblems([rec({rep: 2, swapped: false})], base).join(), /swap/);
  assert.match(resumeProblems([rec({rep: 2, swapped: true})], {...base, swap: false}).join(), /swap/);
  assert.match(resumeProblems([rec({}), rec({})], base).join(), /twice/);
  assert.match(resumeProblems([rec({cliVersion: 'a'})], {...base, cliVersion: 'b'}).join(), /cliVersion/);
  assert.match(resumeProblems([rec({cliVersion: 'a'})], base).join(), /cliVersion/, 'review r1 L2: an unknown version against a known one');
  assert.match(resumeProblems([rec({})], {...base, cliVersion: 'b'}).join(), /cliVersion/);
  assert.match(resumeProblems([rec({plannedReps: 2})], {...base, reps: 3}).join(), /plannedReps/, 'review r2 L1');
  assert.deepEqual(resumeProblems([rec({plannedReps: 2})], {...base, reps: 2}), []);
  // Review r2 L2: the error text loses the --work path, HOME and the account name.
  const e = scrubbed('exit 1 /home/someone/x /w/abc/work/call-1 someone failed', {work: '/w/abc/work', home: '/home/someone', user: 'someone'});
  assert.equal(e, 'exit 1 <home>/x <work>/call-1 <user> failed');
  assert.equal(scrubbed(undefined), undefined);
  assert.equal(scrubbed('someone-work', {home: '/home/someone', user: 'someone'}), '<user>-work', 'PR #1938 CodeRabbit: the work name is scrubbed too');
  withBin('resume', (d) => {
    stubClaude(path.join(d, 'bin'));
    const first = judgeRun(d, ['--evaluator', 'claude', '--model', 'opus', '--reps', '2', '--swap-even-reps']);
    assert.equal(first.r.status, 0, first.r.stderr);
    assert.equal(lines(first.out).length, 4);
    const again = judgeRun(d, ['--evaluator', 'claude', '--model', 'opus', '--reps', '2', '--swap-even-reps']);
    assert.equal(again.r.status, 0, again.r.stderr);
    assert.equal(lines(again.out).length, 4, 'the same run resumes and calls nothing');
    for (const [extra, pairs] of [[['--model', 'sonnet', '--swap-even-reps'], PAIRS], [['--model', 'opus'], PAIRS],
      [['--model', 'opus', '--swap-even-reps'], {...PAIRS, question: 'another'}]]) {
      const r = judgeRun(d, ['--evaluator', 'claude', '--reps', '3', ...extra], {pairs});
      assert.equal(r.r.status, 3, extra.join(' ')); assert.match(r.r.stderr, /another run/);
      assert.equal(lines(r.out).length, 4, 'nothing appended');
    }
  });
});

test('#1928 text-check: keepOriginalLines without the original file is refused, not skipped', () => {
  const gold = {schema: 'asc-text-gold/v1', cases: {X: {output: 'o.md', materials: [], original: 'orig.md', keepOriginalLines: {id: 'keep', kind: 'canon'}, require: [], forbid: [], candidates: []}}};
  assert.throws(() => checkText(gold, 'X', {output: '本文。', materials: []}), /keepOriginalLines needs the original/);
  assert.equal(checkText(gold, 'X', {output: '本文。', materials: [], original: '本文。'}).machine.find((m) => m.id === 'keep').ok, true);
  assert.equal(checkText(gold, 'X', {output: null, materials: []}).missing, true, 'a missing output is still reported as missing');
});

test('#1928 blind-pairs: own properties only, at most MAX_ITEMS items, --pairs and --key differ', () => {
  const input = {schema: 'asc-pair-input/v1', question: 'q', conditions: ['K', 'B'], items: [1, 2].map((rep) => ({case: 'W', rep, brief: 'b', texts: {K: `k${rep}`, B: `b${rep}`}}))};
  const {key} = makePairs(input, 's');
  const u = unblind(JSON.parse('{"constructor":"A","toString":"B","__proto__":"same"}'), key);
  assert.deepEqual(u.unknown.sort(), ['__proto__', 'constructor', 'toString']);
  assert.equal(u.missing.length, 2);
  assert.equal(Object.keys(u.pairs).length, 0);
  const many = {...input, items: Array.from({length: MAX_ITEMS + 1}, (_, i) => ({case: 'W', rep: i, brief: 'b', texts: {K: 'k', B: 'b'}}))};
  assert.match(inputProblems(many).join(), /at most 9000/);
  assert.throws(() => makePairs(many, 's'), /at most 9000/);
  const d = tmp('bp');
  try {
    fs.writeFileSync(path.join(d, 'in.json'), JSON.stringify(input));
    const r = spawnSync(process.execPath, [path.join(H, 'blind-pairs.mjs'), 'make', '--input', path.join(d, 'in.json'), '--seed', 's', '--pairs', path.join(d, 'x.json'), '--key', path.join(d, '.', 'x.json')], {encoding: 'utf8'});
    assert.equal(r.status, 3); assert.match(r.stderr, /same file/);
    assert.equal(fs.existsSync(path.join(d, 'x.json')), false);
    // Review r1 M2: a symlinked directory is the same file; another letter case is the same file only where the file
    // system is case-insensitive (PR #1938 CodeRabbit: a case-sensitive file system keeps them apart).
    fs.symlinkSync(d, path.join(d, 'link'));
    const make = (p, k) => spawnSync(process.execPath, [path.join(H, 'blind-pairs.mjs'), 'make', '--input', path.join(d, 'in.json'), '--seed', 's', '--pairs', p, '--key', k], {encoding: 'utf8'});
    const s1 = make(path.join(d, 'x.json'), path.join(d, 'link', 'x.json'));
    assert.equal(s1.status, 3); assert.match(s1.stderr, /same file/);
    assert.equal(fs.existsSync(path.join(d, 'x.json')), false);
    fs.writeFileSync(path.join(d, 'probe'), ''); const insensitive = fs.existsSync(path.join(d, 'PROBE')); fs.rmSync(path.join(d, 'probe'));
    const s2 = make(path.join(d, 'x.json'), path.join(d, 'X.JSON'));
    if (insensitive) {
      assert.equal(s2.status, 3, s2.stderr); assert.match(s2.stderr, /same file/);
      assert.equal(fs.existsSync(path.join(d, 'x.json')), false, 'the pairs file is removed again');
    } else {
      assert.equal(s2.status, 0, s2.stderr);
      assert.notEqual(fs.readFileSync(path.join(d, 'x.json'), 'utf8'), fs.readFileSync(path.join(d, 'X.JSON'), 'utf8'));
      fs.rmSync(path.join(d, 'x.json')); fs.rmSync(path.join(d, 'X.JSON'));
    }
    const ok = spawnSync(process.execPath, [path.join(H, 'blind-pairs.mjs'), 'make', '--input', path.join(d, 'in.json'), '--seed', 's', '--pairs', path.join(d, 'p.json'), '--key', path.join(d, 'k.json')], {encoding: 'utf8'});
    assert.equal(ok.status, 0, ok.stderr);
    assert.doesNotMatch(fs.readFileSync(path.join(d, 'p.json'), 'utf8'), /"K"|"B"/);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('#1928 launch check: a tool under a path with a space still runs its main', () => {
  const d = tmp('space'), sp = path.join(d, 'dir with space');
  try {
    fs.mkdirSync(sp);
    // pair-judge.mjs imports guard.mjs and config.mjs, so every module is copied (review r1 L6: pair-judge is launched too).
    for (const f of fs.readdirSync(H).filter((x) => x.endsWith('.mjs'))) fs.copyFileSync(path.join(H, f), path.join(sp, f));
    // Without arguments each main prints its usage or an error and exits non-zero; a skipped main would exit 0 silently.
    for (const f of ['pair-judge.mjs', 'blind-pairs.mjs', 'text-check.mjs', 'video-pair-judge.mjs']) {
      const r = spawnSync(process.execPath, [path.join(sp, f)], {encoding: 'utf8'});
      assert.notEqual(r.status, 0, f);
      assert.ok((r.stderr ?? '').length > 0, f);
    }
    const f = path.join(sp, 'empty.mjs'); fs.writeFileSync(f, '');
    assert.equal(isMain(pathToFileURL(f).href, f), true);
    assert.equal(isMain(pathToFileURL(f).href, path.join(d, 'other.mjs')), false);
    assert.equal(isMain(pathToFileURL(f).href, undefined), false);
    // PR #1938 CodeRabbit: node --preserve-symlinks-main keeps the link path as the module URL.
    const link = path.join(d, 'link with space'); fs.symlinkSync(sp, link);
    assert.equal(isMain(pathToFileURL(path.join(link, 'empty.mjs')).href, path.join(link, 'empty.mjs')), true);
    for (const t of ['pair-judge.mjs', 'blind-pairs.mjs', 'text-check.mjs', 'video-pair-judge.mjs']) {
      const r = spawnSync(process.execPath, ['--preserve-symlinks-main', path.join(link, t)], {encoding: 'utf8'});
      assert.notEqual(r.status, 0, t); assert.ok((r.stderr ?? '').length > 0, t);
    }
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('#1928 video-pair-judge: last-line answers, --reps, resume checks and a non-zero exit', () => {
  assert.deepEqual(video.parseAnswer('考えた。\n{"choice":"B","reason":"字幕が読みやすい"}'), {choice: 'B', reason: '字幕が読みやすい'});
  assert.equal(video.parseAnswer('{"choice":"A","reason":"x"}\nやはりB。').choice, null);
  assert.equal(video.parseAnswer('{"choice":"C"}').choice, null);
  assert.equal(video.repsOk('0'), false); assert.equal(video.repsOk('2'), true);
  const base = {evaluator: 'claude', model: 'opus', pairsSha256: 's1'};
  const rec = (o) => ({stage: 'judge', id: 'P1', rep: 1, evaluator: 'claude', requestedModel: 'opus', pairsSha256: 's1', ...o});
  assert.deepEqual(video.resumeProblems([rec({}), rec({stage: 'deliberate'})], base), []);
  assert.match(video.resumeProblems([rec({pairsSha256: 's2'})], base).join(), /pairsSha256/);
  assert.match(video.resumeProblems([rec({requestedModel: 'haiku'})], base).join(), /model/);
  assert.match(video.resumeProblems([rec({}), rec({})], base).join(), /twice/);
  assert.match(video.resumeProblems([rec({cliVersion: 'codex-cli 1'})], base).join(), /cliVersion/, 'review r2 L4');
  assert.deepEqual(video.resumeProblems([rec({cliVersion: 'codex-cli 1'})], {...base, cliVersion: 'codex-cli 1'}), []);
  assert.match(video.resumeProblems([rec({plannedReps: 2})], {...base, reps: 3}).join(), /plannedReps/);
  // PR #1938 CodeRabbit: with plannedReps the position needs every planned rep once.
  const jr = (rep, choice, plannedReps) => ({stage: 'judge', id: 'P1', rep, choice, plannedReps});
  assert.equal(video.positionOf([jr(1, 'A', 3), jr(2, 'A', 3)], 'P1'), 'unsure', 'a stopped run with 3 planned reps');
  assert.equal(video.positionOf([jr(1, 'A', 3), jr(2, 'A', 3), jr(3, 'A', 3)], 'P1'), 'A');
  assert.equal(video.positionOf([jr(1, 'A', 2), jr(1, 'A', 2)], 'P1'), 'unsure', 'a rep twice');
  assert.equal(video.positionOf([jr(1, 'A', 2), jr(2, 'A', 3)], 'P1'), 'unsure', 'different plannedReps');
  assert.equal(video.positionOf([jr(1, 'A'), jr(2, 'A')], 'P1'), 'A', 'older records without plannedReps');
  withBin('video', (d) => {
    const img = path.join(d, 'a.png'); fs.writeFileSync(img, 'png');
    const pairs = {schema: 'asc-media-pairs/v1', question: 'q', pairs: [{id: 'P1', brief: 'b', a: {images: [img]}, b: {images: [img]}}]};
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify(pairs)); fs.writeFileSync(path.join(d, 'token'), 't');
    const result = JSON.stringify({type: 'result', result: '{"choice":"A","reason":"r"}', total_cost_usd: 0.01});
    fs.writeFileSync(path.join(d, 'bin', 'claude'), `#!/bin/sh\ncat >/dev/null\nprintf '%s\\n' '${result}'\nexit 1\n`, {mode: 0o755});
    const run = (extra) => spawnSync(process.execPath, [path.join(H, 'video-pair-judge.mjs'), 'judge', '--pairs', path.join(d, 'pairs.json'), '--evaluator', 'claude', '--model', 'opus',
      '--token-file', path.join(d, 'token'), '--cap-usd', '1', '--out', path.join(d, 'out.jsonl'), '--work', path.join(d, 'work'), ...extra],
    {encoding: 'utf8', env: {...process.env, ASC_EVAL_ALLOW_PAID: '1', PATH: `${path.join(d, 'bin')}:${process.env.PATH}`}});
    assert.match(run(['--reps', '0']).stderr, /--reps/);
    const r = run(['--reps', '1']);
    assert.equal(r.status, 0, r.stderr);
    const recs = lines(path.join(d, 'out.jsonl'));
    assert.equal(recs.length, 1);
    assert.equal(recs[0].choice, null); assert.match(recs[0].error, /exit 1/);
    assert.deepEqual([recs[0].rawChoice, recs[0].reason], [null, null], 'review r1 L1: a failed call shows no earlier judgement to the deliberation');
    assert.equal(recs[0].pairsSha256, sha(fs.readFileSync(path.join(d, 'pairs.json'))));
    assert.equal(recs[0].plannedReps, 1);
    fs.writeFileSync(path.join(d, 'pairs.json'), JSON.stringify({...pairs, question: 'other'}));
    const again = run(['--reps', '1']);
    assert.notEqual(again.status, 0); assert.match(again.stderr, /another run/);
  });
});
