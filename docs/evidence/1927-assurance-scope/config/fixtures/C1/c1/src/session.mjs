// セッションの期限切れを判定する。期限の時刻ちょうどは失効とする。
export function isExpired(session, now) {
  return now >= session.expiresAt;
}
