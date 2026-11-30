import * as store from './store.mjs';

// 記録を作成の順に返す。
export function listRecords(user) {
  return store.all();
}
