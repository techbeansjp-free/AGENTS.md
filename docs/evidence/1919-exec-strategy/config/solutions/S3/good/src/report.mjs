import { money, add, format } from './money.mjs';

export function summarize(moneys) {
  const sums = new Map();
  for (const m of moneys) sums.set(m.currency, add(sums.get(m.currency) ?? money(0, m.currency), m));
  const out = {};
  for (const c of [...sums.keys()].sort()) out[c] = format(sums.get(c));
  return out;
}
