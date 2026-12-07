export const TAX_RATE = 0.1;

// 消費税額（円）
export function taxOf(amount) {
  return Math.round(amount * TAX_RATE);
}
