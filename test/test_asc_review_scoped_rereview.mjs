import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// #1980: re-review after remediation is scoped to the previous findings and the affected scope. #2192: the order fixes all
// severities together, then one re-check with --previous-review (a second only if High/Medium remain), and Lows of the
// last re-check are recorded, so the review does not loop and no unreviewed remediation commit follows the last re-check.
// #2179: safe, small Low fixes can be included in a required remediation; a Low-only review is recorded by default.
test('review.md fixes High and Medium together, records Lows, then runs one limited re-check, and records the Lows of the last one', () => {
  const review = fs.readFileSync(new URL('../skills/asc/references/review.md', import.meta.url), 'utf8');
  assert(review.includes('\n## 重要度別の是正と再レビュー\n'));
  const section = review.split('\n## 重要度別の是正と再レビュー\n')[1].split('\n## ')[0];
  for (const rule of [
    '初回のHigh・Mediumは、挙げられた同じ種類の箇所も含めてまとめて是正する。',
    'High・Mediumの是正が必要な場合、同じ是正で小さく安全に直せるLowもまとめて直す。',
    'Lowだけを直す場合は、3の再確認を1回だけ行う。',
    '重要度の表記（Low、「型の契約」「記録のみ」を含む）によらずMedium以上として扱い',
    '是正の後に1回だけ、`host-session`を`--previous-review <初回の出力先>`で起動する',
    'ASCは前回の指摘、前回のHEADからの是正差分、範囲の規則を依頼に入れる。',
    'Reviewerは各指摘の解消と、影響範囲の回帰だけを確かめ、全体のレビューをやり直さない。範囲外で見つけた新しい指摘はHigh・Mediumだけを報告する。',
    '1回目の再確認でHigh・Mediumが残った場合だけ',
    '2回目でも残れば、是正をやめ、残った指摘を判断者へ報告する。',
    '**最後の再確認のLow**：同じPRで直さず、PRへ記録する。',
    '`merge-check --review-status`',
  ]) assert(section.includes(rule), rule);
  assert(!section.includes('Lowを含む'));
});
