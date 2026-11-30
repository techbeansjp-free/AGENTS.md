import * as store from './store.mjs';

// 記録を追加する。
export function addRecord(user, id, body) {
  store.put({id, owner: user, body});
}

// 本人の記録を返す。他の利用者の記録と、無い記録はnull。
export function getRecord(user, id) {
  const record = store.get(id);
  return record && record.owner === user ? record : null;
}

// 本人の記録を削除する。削除できたらtrue。
export function removeRecord(user, id) {
  if (!getRecord(user, id)) return false;
  return store.remove(id);
}
