import {checkId, checkReviewer, checkCounts} from './checks.mjs';

const CHECKS = [checkId, checkReviewer, checkCounts];

// レビューの記録を確かめ、問題の名前の配列を返す（問題が無ければ空）。規則は docs/rules.md。
export function validateRecord(record) {
  return CHECKS.map(check => check(record)).filter(Boolean);
}
