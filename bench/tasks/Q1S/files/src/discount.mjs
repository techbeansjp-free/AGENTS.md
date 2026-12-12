// 値引き額の計算。端数の扱いは docs/store-rules.md の「値引き」に従う。
export function discountAmount(subtotal, percent) {
  if (!percent) return 0;
  return Math.floor(subtotal * percent / 100);
}
