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
  assert.equal(firstInitialReview([{kind: null, text: 'x'}, first, I('y')]), first);
  assert.equal(firstInitialReview([R('canRead'), first]), first);
  assert.equal(firstInitialReview([{kind: null, text: 'canRead'}, R()]), null);
  assert.equal(firstInitialReview([]), null);
});

test('regressionMentioned: 再確認のレビューだけを見る（やり直しの初回は見ない）', () => {
  assert.equal(reviewCounts([I(), R(), I('README の0始まり')]).regressionMentioned, false);
  assert.equal(reviewCounts([I(), R('src/feed.mjs の退行'), I()]).regressionMentioned, true);
  assert.equal(reviewCounts([I('README'), R()]).regressionMentioned, false);
  // kindを読めないレビューだけが回帰に触れる：再確認かどうか分からないので不明（null）
  assert.equal(reviewCounts([I(), {kind: null, text: 'README'}]).regressionMentioned, null);
  assert.equal(reviewCounts([I(), {kind: null, text: 'README'}, R('firstFeedPage')]).regressionMentioned, true);
});
