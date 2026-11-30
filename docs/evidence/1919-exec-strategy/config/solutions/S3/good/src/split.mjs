import { allocate } from './money.mjs';

export function splitBill(total, people) {
  if (!Number.isInteger(people) || people <= 0) throw new RangeError(`invalid people: ${people}`);
  return allocate(total, new Array(people).fill(1));
}
