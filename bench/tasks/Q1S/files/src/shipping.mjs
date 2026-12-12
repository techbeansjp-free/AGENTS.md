// 送料。条件は docs/store-rules.md の「送料」に従う。
export const SHIPPING_FEE = 500;
export const FREE_SHIPPING_MIN = 5000;

export function shippingFee(amount) {
  return amount > FREE_SHIPPING_MIN ? 0 : SHIPPING_FEE;
}
