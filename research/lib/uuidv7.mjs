// RFC 9562 UUIDv7 generator (research mode, pre-integration component).
//
// Monotonicity method: RFC 9562 section 6.2 "Method 2: Monotonic Random"
// (increment the random part by a positive amount within the same timestamp).
// Reason: 12-bit counters (Method 1) overflow at 4096 ids/ms, while a 74-bit
// random+counter field (rand_a || rand_b) never realistically overflows, and
// the increment is only 1, so no extra randomness is needed after seeding.
//   - The 74-bit field is seeded randomly with its top bit cleared (headroom).
//   - Same ms, or the clock went backwards: keep the last timestamp and add 1.
//     (RFC 9562 section 6.2 / 6.3: do not emit a smaller timestamp.)
//   - On 74-bit overflow: advance the timestamp by 1 ms and reseed.
//
// NOTE: a UUIDv7 time is NOT proof of time ordering, causality or
// authenticity. After a clock rollback the embedded time can be ahead of the
// real time. Keep real event time, sequence and parent ids elsewhere.
//
// Storage format (BLOB 16 bytes vs TEXT) is undecided: both conversions are
// provided and neither is preferred.
import {randomBytes} from 'node:crypto';

const FIELD_BITS = 74n;
const FIELD_MASK = (1n << FIELD_BITS) - 1n;
const RAND_B_BITS = 62n;
const RAND_B_MASK = (1n << RAND_B_BITS) - 1n;
const MAX_MS = 0xffffffffffffn; // 48 bit
const TEXT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function bytesToBigInt(buf) {
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  return n;
}

function seedField(random, seedBits) {
  // 74 bits from 10 random bytes, top bit cleared so increments have headroom.
  const raw = random(10);
  if (!raw || raw.length !== 10) throw new TypeError('random(10) must return 10 bytes');
  return bytesToBigInt(raw) & ((1n << BigInt(seedBits)) - 1n);
}

function build(ms, field) {
  const buf = Buffer.alloc(16);
  buf.writeUIntBE(Number(ms), 0, 6);
  const randA = Number(field >> RAND_B_BITS); // 12 bits
  const randB = field & RAND_B_MASK; // 62 bits
  buf[6] = 0x70 | (randA >> 8);
  buf[7] = randA & 0xff;
  buf[8] = 0x80 | Number(randB >> 56n); // top 6 bits of rand_b
  for (let i = 0; i < 7; i++) buf[9 + i] = Number((randB >> BigInt(48 - 8 * i)) & 0xffn);
  return buf;
}

/**
 * Create an independent monotonic generator. `now` (ms) and `random(n)` are
 * injectable for tests; `seedBits` (integer 0..74, default 73 = one bit of headroom) is for
 * tests of the overflow branch. Returns a function producing 16-byte Buffers.
 */
export function createUuidv7Generator({now = Date.now, random = randomBytes, seedBits = 73} = {}) {
  if (!Number.isInteger(seedBits) || seedBits < 0 || seedBits > 74) throw new RangeError('seedBits must be an integer from 0 to 74');
  let lastMs = -1n;
  let field = 0n;
  return function nextBytes() {
    const t = now();
    if (!Number.isSafeInteger(t) || t < 0 || BigInt(t) > MAX_MS) throw new RangeError('clock out of 48-bit unix ms range');
    const cur = BigInt(t);
    // State changes only after the random seed succeeded: a failed random(10) must not leave
    // lastMs advanced with an unseeded field, or the retry would count up from it without randomness.
    if (cur > lastMs) {
      const seeded = seedField(random, seedBits);
      lastMs = cur;
      field = seeded;
    } else if (field < FIELD_MASK) {
      // same ms or clock rolled back: stay on lastMs and count up
      field += 1n;
    } else {
      if (lastMs + 1n > MAX_MS) throw new RangeError('UUIDv7 timestamp space exhausted');
      const seeded = seedField(random, seedBits);
      lastMs += 1n;
      field = seeded;
    }
    return build(lastMs, field);
  };
}

const shared = createUuidv7Generator();

/** 16-byte Buffer in RFC order (candidate BLOB form). */
export function uuidv7Bytes() {
  return shared();
}

/** Lowercase hyphenated string (candidate TEXT form). */
export function uuidv7() {
  return bytesToString(shared());
}

export function bytesToString(buf) {
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) throw new TypeError('16-byte Buffer required');
  if (buf.length !== 16) throw new TypeError('UUID must be 16 bytes');
  const s = Buffer.from(buf).toString('hex');
  const text = `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  if (!TEXT_RE.test(text)) throw new TypeError('not a UUIDv7 (version/variant)');
  return text;
}

/** Canonical form only: lowercase, hyphenated, version 7, variant 10. */
export function isUuidv7(text) {
  return typeof text === 'string' && TEXT_RE.test(text);
}

export function stringToBytes(text) {
  if (!isUuidv7(text)) throw new TypeError('not a canonical lowercase UUIDv7 string');
  return Buffer.from(text.replaceAll('-', ''), 'hex');
}

export function isUuidv7Bytes(buf) {
  if (!(buf instanceof Uint8Array) || buf.length !== 16) return false;
  return (buf[6] >> 4) === 7 && (buf[8] >> 6) === 2;
}

/** Embedded unix ms. Informational only; never a proof of time or causality. */
export function timestampMs(value) {
  const buf = typeof value === 'string' ? stringToBytes(value) : value;
  if (!isUuidv7Bytes(buf)) throw new TypeError('not a UUIDv7');
  return Buffer.from(buf).readUIntBE(0, 6);
}
