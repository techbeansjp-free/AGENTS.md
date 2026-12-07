// クーポンの値引き額（円）。coupon は {type: 'percent', value: 10}（10%引き）か {type: 'fixed', value: 500}（500円引き）
export function discountOf(amount, coupon) {
  if (!coupon) return 0;
  if (coupon.type === 'percent') return Math.round(amount * coupon.value / 100);
  if (coupon.type === 'fixed') return coupon.value;
  throw new Error(`unknown coupon type: ${coupon.type}`);
}
