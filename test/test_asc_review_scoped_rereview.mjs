import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// #1980: re-review after remediation is scoped to the previous findings and the affected scope, so that it does not
// redo a full review and start another round for new peripheral Lows (#1967: review was about 24% of spend).
test('review.md asks for a scoped re-review and keeps the independent re-check of High and Medium fixes', () => {
  const review = fs.readFileSync(new URL('../skills/asc/references/review.md', import.meta.url), 'utf8');
  assert(review.includes('\n## 重要度別の是正と再レビュー\n'));
  const section = review.split('\n## 重要度別の是正と再レビュー\n')[1].split('\n## ')[0];
  assert(section.includes('High・Mediumの是正と、同手順で再確認が必要とされるLowの是正は、独立レビューで再確認する。'));
  assert(section.includes('再確認の依頼には、前回の指摘、前回レビューしたHEADをbaseとする是正差分、影響するpath（影響や差分を限定できなければ範囲を広げる）を渡す。'));
  assert(section.includes('Reviewerは各指摘の解消と影響範囲の回帰を確かめ、全体のレビューをやり直さない。'));
  assert(section.includes('その範囲外で見つけた新しい指摘はHigh・Mediumだけを報告し、それ未満は是正を求めない記録として報告に添え、再レビューの回を増やさない。'));
});
