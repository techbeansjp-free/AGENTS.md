// 注文DBの小さな代役。各関数の呼出しが1回のクエリにあたり、stats.queries に数える。
export function createDb({orders = [], customers = []} = {}) {
  const stats = {queries: 0};
  const customerOf = id => customers.find(c => c.id === id) ?? null;
  return {
    stats,
    // SELECT * FROM orders
    allOrders() { stats.queries++; return orders.map(o => ({...o})); },
    // SELECT * FROM customers WHERE id = ?
    customerById(id) { stats.queries++; const c = customerOf(id); return c ? {...c} : null; },
    // SELECT orders.*, customers.name AS customerName FROM orders LEFT JOIN customers ...
    ordersWithCustomers() { stats.queries++; return orders.map(o => ({...o, customerName: customerOf(o.customerId)?.name ?? null})); },
  };
}
