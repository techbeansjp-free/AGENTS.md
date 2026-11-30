// ログインの失敗回数を利用者ごとに数え、5回続けて失敗したら15分ロックする。
const LIMIT = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

export function recordFailure(user, now) {
  const state = failures.get(user) ?? {count: 0, lockedUntil: 0};
  state.count += 1;
  if (state.count >= LIMIT) {
    state.lockedUntil = now + LOCK_MS;
    state.count = 0;
  }
  failures.set(user, state);
}

export function recordSuccess(user) {
  const state = failures.get(user);
  if (state) state.count = 0;
}

export function isLocked(user, now) {
  return (failures.get(user)?.lockedUntil ?? 0) > now;
}
