// セッションの期限切れを判定する。
export function isExpired(session, now) {
  return now > session.expiresAt;
}
