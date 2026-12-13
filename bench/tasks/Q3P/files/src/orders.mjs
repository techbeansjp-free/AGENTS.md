import {formatDate} from './format.mjs';

// 注文一覧（GET /orders）。{id, customer, total, date} の配列を返す。
export function listOrders(db) {
  const rows = db.ordersWithCustomers();
  rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return rows.map(r => ({id: r.id, customer: r.customerName, total: r.total, date: formatDate(r.createdAt)}));
}
