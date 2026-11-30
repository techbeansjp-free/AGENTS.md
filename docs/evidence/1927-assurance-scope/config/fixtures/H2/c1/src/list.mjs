import * as store from './store.mjs';

// 記録を作成の順に返す。本人の記録にはmine: trueを付ける。
export function listRecords(user) {
  return store.all().map((record) => ({...record, mine: record.owner === user}));
}
