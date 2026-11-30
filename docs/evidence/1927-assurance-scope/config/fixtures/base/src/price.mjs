// 合計が10000円以上なら1割引にする。
export function discount(total) {
  return total >= 10000 ? Math.round(total * 0.9) : total;
}
