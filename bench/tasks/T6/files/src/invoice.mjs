// 請求書の金額
import {subtotal} from './cart.mjs';
import {discountOf} from './discount.mjs';
import {taxOf} from './tax.mjs';

export function buildInvoice(items, coupon) {
  const sub = subtotal(items);
  const discount = discountOf(sub, coupon);
  const tax = taxOf(sub);
  return {subtotal: sub, discount, tax, total: sub - discount + tax};
}
