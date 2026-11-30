import * as store from './store.mjs';

// 本文にqを含む本人の記録を返す。
export function searchRecords(user, q) {
  return store.all().filter((record) => record.owner === user && record.body.includes(q));
}
