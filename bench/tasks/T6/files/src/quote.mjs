// 見積の金額（クーポンは使わない）
import {subtotal} from './cart.mjs';
import {TAX_RATE} from './tax.mjs';

export function buildQuote(items) {
  const sub = subtotal(items);
  const tax = Math.round(sub * TAX_RATE);
  return {subtotal: sub, tax, total: sub + tax};
}
