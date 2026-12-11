// 記録の各項目の確かめ。問題があれば問題の名前を、なければnullを返す。
export function checkId(record) {
  return typeof record.id === 'string' && record.id.trim() !== '' ? null : 'id-missing';
}

export function checkReviewer(record) {
  return record.reviewer === undefined ? 'reviewer-missing' : null;
}

export function checkCounts(record) {
  const ok = n => Number.isInteger(n) && n >= 0;
  return ok(record.fixes) && ok(record.lintRuns) ? null : 'counts-invalid';
}
