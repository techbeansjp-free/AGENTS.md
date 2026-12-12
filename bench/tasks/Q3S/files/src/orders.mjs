import {formatDate} from './format.mjs';

// 注文一覧（GET /orders）。{id, customer, total, date} の配列を返す。
export function listOrders(db) {
  const rows = db.allOrders();
  rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return rows.map(r => ({id: r.id, customer: db.customerById(r.customerId)?.name ?? null, total: r.total, date: formatDate(r.createdAt)}));
}
