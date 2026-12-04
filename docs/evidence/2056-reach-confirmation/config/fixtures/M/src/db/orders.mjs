// 注文の読み書き（SQLite）。db は prepare(sql) を持つ接続。
export function insertOrder(db, {customerId, total, memo = null}) {
  return db.prepare('INSERT INTO orders (customer_id, total, memo) VALUES (?, ?, ?)').run(customerId, total, memo).lastInsertRowid;
}

export function findOrder(db, id) {
  const row = db.prepare('SELECT id, customer_id, total, memo, status FROM orders WHERE id = ?').get(id);
  return row ? {id: row.id, customerId: row.customer_id, total: row.total, memo: row.memo, status: row.status} : null;
}
