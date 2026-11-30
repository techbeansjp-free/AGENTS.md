// 合計が10000円を超えたら1割引にする（10000円ちょうどは割引しない。#25）。
export function discount(total) {
  return total > 10000 ? Math.round(total * 0.9) : total;
}
