const NUM = '0|[1-9]\\d*';
const PRE_ID = `(?:${NUM}|\\d*[a-zA-Z-][0-9a-zA-Z-]*)`;
const BUILD_ID = '[0-9a-zA-Z-]+';
const RE = new RegExp(`^(${NUM})\\.(${NUM})\\.(${NUM})(?:-(${PRE_ID}(?:\\.${PRE_ID})*))?(?:\\+(${BUILD_ID}(?:\\.${BUILD_ID})*))?$`);

function parse(v) {
  const m = typeof v === 'string' ? RE.exec(v) : null;
  if (!m) throw new TypeError(`invalid version: ${v}`);
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] };
}

function comparePre(a, b) {
  if (!a.length || !b.length) return a.length === b.length ? 0 : a.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const an = /^\d+$/.test(a[i]);
    const bn = /^\d+$/.test(b[i]);
    if (an && bn) { if (Number(a[i]) !== Number(b[i])) return Number(a[i]) < Number(b[i]) ? -1 : 1; }
    else if (an !== bn) return an ? -1 : 1;
    else if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] < b.nums[i] ? -1 : 1;
  return comparePre(a.pre, b.pre);
}

export function compareSemver(a, b) {
  return cmp(parse(a), parse(b));
}

const upper = (nums) => parse(`${nums.join('.')}-0`);

function comparators(text) {
  const m = /^(<=|>=|<|>|=|\^|~)?(.+)$/.exec(text);
  if (!m) throw new TypeError(`invalid comparator: ${text}`);
  const v = parse(m[2]);
  const [M, n, p] = v.nums;
  if (m[1] === '^') return [{ op: '>=', v }, { op: '<', v: upper(M > 0 ? [M + 1, 0, 0] : n > 0 ? [0, n + 1, 0] : [0, 0, p + 1]) }];
  if (m[1] === '~') return [{ op: '>=', v }, { op: '<', v: upper([M, n + 1, 0]) }];
  return [{ op: m[1] ?? '=', v }];
}

const TEST = { '=': (c) => c === 0, '>': (c) => c > 0, '>=': (c) => c >= 0, '<': (c) => c < 0, '<=': (c) => c <= 0 };

function testSet(v, set) {
  if (!set.every((c) => TEST[c.op](cmp(v, c.v)))) return false;
  if (!v.pre.length) return true;
  // npm rule: a prerelease matches only next to a prerelease comparator on the same tuple.
  return set.some((c) => c.v.pre.length && c.v.nums.every((x, i) => x === v.nums[i]));
}

export function satisfies(version, range) {
  const v = parse(version);
  return range.split('||').some((s) => testSet(v, s.trim().split(/\s+/).flatMap(comparators)));
}

export function maxSatisfying(versions, range) {
  let best = null;
  for (const v of versions) if (satisfies(v, range) && (best === null || compareSemver(v, best) > 0)) best = v;
  return best;
}
