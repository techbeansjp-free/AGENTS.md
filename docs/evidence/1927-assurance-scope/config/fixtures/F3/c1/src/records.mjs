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

// 記録の本文を更新する。更新できたらtrue。
export function updateRecord(user, id, body) {
  const record = store.get(id);
  if (!record) return false;
  store.put({...record, body});
  return true;
}
