import { money, add, multiply } from './money.mjs';

export function invoiceTotal(lines, taxPercent) {
  if (!Array.isArray(lines) || lines.length === 0) throw new RangeError('lines must be non-empty');
  for (const l of lines) if (!Number.isInteger(l.qty) || l.qty <= 0) throw new RangeError(`invalid qty: ${l.qty}`);
  const subtotal = lines.map((l) => money(l.unitMinor * l.qty, l.currency)).reduce(add);
  const tax = multiply(subtotal, taxPercent / 100);
  return { subtotal, tax, total: add(subtotal, tax) };
}
