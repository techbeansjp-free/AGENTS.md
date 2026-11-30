const UNITS = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];
const NUM = '(\\d+(?:\\.\\d+)?)';
const RE = new RegExp(`^${UNITS.map(([u]) => `(?:${NUM}${u})?`).join('')}$`);

export function parseDuration(s) {
  const m = typeof s === 'string' && s !== '' ? RE.exec(s) : null;
  if (!m) throw new RangeError(`invalid duration: ${s}`);
  let total = 0;
  UNITS.forEach(([, v], k) => { if (m[k + 1] !== undefined) total += Number(m[k + 1]) * v; });
  return Math.round(total);
}

export function formatDuration(sec) {
  if (!Number.isSafeInteger(sec) || sec < 0) throw new RangeError(`invalid seconds: ${sec}`);
  if (sec === 0) return '0s';
  let rest = sec;
  let out = '';
  for (const [u, v] of UNITS) {
    const n = Math.floor(rest / v);
    rest -= n * v;
    if (n) out += `${n}${u}`;
  }
  return out;
}
