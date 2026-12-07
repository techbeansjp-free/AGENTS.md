// 明細（price: 単価（円）, qty: 数量）の小計
export function subtotal(items) {
  return items.reduce((s, i) => s + i.price * i.qty, 0);
}
