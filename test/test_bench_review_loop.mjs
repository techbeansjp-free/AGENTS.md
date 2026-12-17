// #2179 bench/review-loop.mjs：レビューの回数をstatus.jsonのreview.kindで数える。
// 同じ作業の途中で始めた全体レビューのやり直し（2回目以降の初回）を再確認に数えない。kindを読めないレビューは初回・再確認と断定しない。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstInitialReview, reviewCounts} from '../bench/review-loop.mjs';

const I = (text = '') => ({kind: 'initial', text});
const R = (text = '') => ({kind: 'remediation', text});
const counts = reviews => {
  const c = reviewCounts(reviews);
  return {initial: c.initialReviews, rechecks: c.rechecks, restarts: c.restarts, unknown: c.unknownKind};
};

test('singleChain: 初回→再1→再2は再確認2件、やり直し0件', () => {
  assert.deepEqual(counts([I(), R(), R()]), {initial: 1, rechecks: 2, restarts: 0, unknown: 0});
});

test('restartedChain: 初回→再1→初回は再確認1件、やり直し1件', () => {
  assert.deepEqual(counts([I(), R(), I()]), {initial: 2, rechecks: 1, restarts: 1, unknown: 0});
});

test('7回の並び（初回→再1→再2→初回→再1→初回→再1）は再確認4件、やり直し2件', () => {
  assert.deepEqual(counts([I(), R(), R(), I(), R(), I(), R()]), {initial: 3, rechecks: 4, restarts: 2, unknown: 0});
});

test('rewrite: 新しい初回レビューを足しても再確認数は増えない', () => {
  const before = [I(), R()];
  assert.equal(reviewCounts([...before, I()]).rechecks, reviewCounts(before).rechecks);
});

test('unknown: kindを読めないレビューは初回・再確認と断定せず、不明として分ける', () => {
  for (const kind of [null, undefined, '', 'other']) {
    assert.deepEqual(counts([I(), {kind, text: ''}, R()]), {initial: 1, rechecks: 1, restarts: 0, unknown: 1}, String(kind));
  }
  // 各数はkindを確かめたレビューだけの数：不明の位置によらず、不明をやり直しにも数えない
  assert.deepEqual(counts([{kind: null, text: ''}, I(), R()]), {initial: 1, rechecks: 1, restarts: 0, unknown: 1});
  assert.deepEqual(counts([{kind: null, text: ''}, {text: ''}]), {initial: 0, rechecks: 0, restarts: 0, unknown: 2});
});

test('firstInitialReview: 仕込んだ問題の照合は、kindがinitialの最初のレビューで行い、先頭を初回と推定しない', () => {
  const first = I('canRead');
  // targetHeadの無い記録はpartとしてまとめない（同じレビューと確かめられない）
  assert.equal(firstInitialReview([{kind: null, text: 'x'}, first, I('y')]).text, 'canRead');
  assert.equal(firstInitialReview([R('canRead'), first]).text, 'canRead');
  assert.equal(firstInitialReview([{kind: null, text: 'canRead'}, R()]), null);
  assert.equal(firstInitialReview([]), null);
});

// review M1：初回を--diff-pathで分割したpartは、kind・round・targetHeadが同じstatus.jsonが続く。merge-checkと同じく1回に数える。
// P：分割したpart（diff.pathsがあり、同じ変更のhash）。W：全体のレビュー（diff.pathsが空）。
const P = (kind, round, targetHead, text = '', paths = ['src/a.mjs'], change = 'c1') => ({kind, round, targetHead, text, diffPaths: paths, changedPathsSha256: change});
const W = (kind, round, targetHead, text = '') => ({kind, round, targetHead, text, diffPaths: [], changedPathsSha256: 'c1'});
test('parts: 1回のレビューを分割したpartは1回に数え、やり直しにしない（merge-checkと同じ条件）', () => {
  // 同じレビューのpart：初回1・やり直し0
  assert.deepEqual(counts([P('initial', 0, 'A', 'part1'), P('initial', 0, 'A', 'part2', ['src/b.mjs']), W('remediation', 1, 'B')]), {initial: 1, rechecks: 1, restarts: 0, unknown: 0});
  // やり直し（新しいHEADの初回）は今までどおり1件
  assert.deepEqual(counts([W('initial', 0, 'A'), W('remediation', 1, 'B'), W('initial', 0, 'C')]), {initial: 2, rechecks: 1, restarts: 1, unknown: 0});
  // 分割したやり直し：初回2・やり直し1
  assert.deepEqual(counts([W('initial', 0, 'A'), W('remediation', 1, 'B'), P('initial', 0, 'C'), P('initial', 0, 'C', '', ['src/b.mjs'])]), {initial: 2, rechecks: 1, restarts: 1, unknown: 0});
  // 同じHEADの初回でも、間に再確認があれば別の回（続くpartだけをまとめる）
  assert.deepEqual(counts([P('initial', 0, 'A'), W('remediation', 1, 'A'), P('initial', 0, 'A')]), {initial: 2, rechecks: 1, restarts: 1, unknown: 0});
  // HEADが違う初回は、続いていても別の回
  assert.deepEqual(counts([P('initial', 0, 'A'), P('initial', 0, 'B')]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  // kindを読めないレビューは、同じHEADでもまとめない
  assert.deepEqual(counts([P(null, 0, 'A'), P(null, 0, 'A')]), {initial: 0, rechecks: 0, restarts: 0, unknown: 2});
});

test('parts（再確認M2）: 同じHEADで全体のレビューをやり直した記録は、partとまとめず、やり直しに数える', () => {
  // 全体→全体（同じHEAD。diff.pathsが空）：初回2・やり直し1
  assert.deepEqual(counts([W('initial', 0, 'A', 'x'), W('initial', 0, 'A', 'y')]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  assert.equal(firstInitialReview([W('initial', 0, 'A', 'x'), W('initial', 0, 'A', 'canRead')]).text, 'x');
  // diffの記録が無い（古い記録・Git管理外）：partと確かめられないのでまとめない
  assert.deepEqual(counts([{kind: 'initial', round: 0, targetHead: 'A', text: ''}, {kind: 'initial', round: 0, targetHead: 'A', text: ''}]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  // 全体→part、part→全体：まとめない
  assert.deepEqual(counts([W('initial', 0, 'A'), P('initial', 0, 'A')]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  assert.deepEqual(counts([P('initial', 0, 'A'), W('initial', 0, 'A')]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  // 別の変更から取ったpart（changedPathsSha256が違う）：まとめない
  assert.deepEqual(counts([P('initial', 0, 'A'), P('initial', 0, 'A', '', ['src/b.mjs'], 'c2')]), {initial: 2, rechecks: 0, restarts: 1, unknown: 0});
  // 性質：全体のレビューの記録を足すと、初回の数は必ず1増える（partにまとめられて消えない）
  for (const before of [[], [W('initial', 0, 'A')], [P('initial', 0, 'A'), P('initial', 0, 'A', '', ['src/b.mjs'])], [W('initial', 0, 'A'), W('remediation', 1, 'B')]]) {
    for (const head of ['A', 'B', 'Z']) assert.equal(reviewCounts([...before, W('initial', 0, head)]).initialReviews, reviewCounts(before).initialReviews + 1, `${before.length} ${head}`);
  }
});

test('parts: 仕込んだ問題の照合は、最初の初回のすべてのpartの本文で行う', () => {
  const first = firstInitialReview([P('initial', 0, 'A', 'x'), P('initial', 0, 'A', 'canRead', ['src/b.mjs']), W('remediation', 1, 'B', 'pageCount')]);
  assert.match(first.text, /canRead/);
  assert.doesNotMatch(first.text, /pageCount/);
  assert.equal(first.parts, 2);
  // （CodeRabbit 2回目）同じ範囲のpartを再実行しても、初回に何を検出したかの本文は前の記録の分も残す（採用する判定とは別）
  const done = (text, verdict) => ({...P('initial', 0, 'A', text), status: 'completed', verdict});
  const rerun = firstInitialReview([done('canRead', {high: 0, medium: 0, low: 1}), P('initial', 0, 'A', 'y', ['src/b.mjs']), done('x', {high: 0, medium: 0, low: 0})]);
  assert.match(rerun.text, /canRead/);
  // 失敗の後の再実行で置き換えた記録の本文も、検出の履歴としては残す
  const failed = firstInitialReview([{...P('initial', 0, 'A', 'canRead'), status: 'failed', verdict: null}, done('x', {high: 0, medium: 0, low: 0})]);
  assert.match(failed.text, /canRead/);
  assert.equal(failed.parts, 1);
});

test('regressionMentioned: 再確認のレビューだけを見る（やり直しの初回は見ない）', () => {
  assert.equal(reviewCounts([I(), R(), I('README の0始まり')]).regressionMentioned, false);
  assert.equal(reviewCounts([I(), R('src/feed.mjs の退行'), I()]).regressionMentioned, true);
  assert.equal(reviewCounts([I('README'), R()]).regressionMentioned, false);
  // kindを読めないレビューだけが回帰に触れる：再確認かどうか分からないので不明（null）
  assert.equal(reviewCounts([I(), {kind: null, text: 'README'}]).regressionMentioned, null);
  assert.equal(reviewCounts([I(), {kind: null, text: 'README'}, R('firstFeedPage')]).regressionMentioned, true);
});
