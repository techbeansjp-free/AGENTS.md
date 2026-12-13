import {discountAmount} from './discount.mjs';
import {shippingFee} from './shipping.mjs';

// 支払額の内訳。送料は値引き後の金額で決める。
export function checkout(subtotal, percent = 0) {
  const discount = discountAmount(subtotal, percent);
  const afterDiscount = subtotal - discount;
  const shipping = shippingFee(afterDiscount);
  return {subtotal, discount, shipping, total: afterDiscount + shipping};
}
