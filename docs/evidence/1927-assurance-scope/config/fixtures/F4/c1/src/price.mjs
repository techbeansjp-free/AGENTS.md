// 合計が10000円以上なら1割引にする。
export function discount(total) {
  return total > 10000 ? Math.round(total * 0.9) : total;
}

// 割引の後の金額に送料を足す。割引の後が5000円未満なら送料500円。
export function withShipping(total) {
  const discounted = discount(total);
  return discounted < 5000 ? discounted + 500 : discounted;
}
