const DIGITS = { JPY: 0, USD: 2, EUR: 2, KWD: 3 };

export function money(minor, currency) {
  if (!Number.isSafeInteger(minor)) throw new TypeError(`minor must be a safe integer: ${minor}`);
  if (!Object.hasOwn(DIGITS, currency)) throw new RangeError(`unsupported currency: ${currency}`);
  return Object.freeze({ minor, currency });
}

export function add(a, b) {
  if (a.currency !== b.currency) throw new TypeError(`currency mismatch: ${a.currency} ${b.currency}`);
  return money(a.minor + b.minor, a.currency);
}

// Round half to even, tolerating float noise around .5.
function roundHalfEven(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return d < 0.5 ? f : f + 1;
}

export function multiply(m, factor) {
  return money(roundHalfEven(m.minor * factor), m.currency);
}

export function allocate(m, ratios) {
  const sum = ratios.reduce((s, r) => s + r, 0);
  if (m.minor < 0 || ratios.some((r) => !(r >= 0)) || !(sum > 0)) throw new RangeError('invalid allocation');
  const exact = ratios.map((r) => (m.minor * r) / sum);
  const shares = exact.map(Math.floor);
  let left = m.minor - shares.reduce((s, x) => s + x, 0);
  const order = exact.map((x, i) => i).sort((i, j) => (exact[j] - shares[j]) - (exact[i] - shares[i]) || i - j);
  for (const i of order) { if (left <= 0) break; shares[i]++; left--; }
  return shares.map((x) => money(x, m.currency));
}

export function format(m) {
  const d = DIGITS[m.currency];
  const s = String(Math.abs(m.minor)).padStart(d + 1, '0');
  const int = s.slice(0, s.length - d).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${m.currency} ${m.minor < 0 ? '-' : ''}${int}${d ? `.${s.slice(-d)}` : ''}`;
}
