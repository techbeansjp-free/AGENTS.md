import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  createUuidv7Generator, uuidv7, uuidv7Bytes, bytesToString, stringToBytes,
  isUuidv7, isUuidv7Bytes, timestampMs,
} from '../research/lib/uuidv7.mjs';

const fixedRandom = (byte) => (n) => Buffer.alloc(n, byte);

test('layout: 48bit ms, version 7, variant 10, lowercase canonical text', () => {
  const gen = createUuidv7Generator({now: () => 0x0123456789ab, random: fixedRandom(0)});
  const b = gen();
  assert.equal(b.length, 16);
  assert.equal(b.subarray(0, 6).toString('hex'), '0123456789ab');
  assert.equal(b[6] >> 4, 7);
  assert.equal(b[8] >> 6, 2);
  const s = bytesToString(b);
  assert.match(s, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(s.slice(0, 13), '01234567-89ab');
  assert.equal(timestampMs(s), 0x0123456789ab);
  assert.ok(isUuidv7(uuidv7()) && isUuidv7Bytes(uuidv7Bytes()));
});

test('round trip bytes <-> string', () => {
  for (let i = 0; i < 200; i++) {
    const b = uuidv7Bytes();
    const s = bytesToString(b);
    assert.ok(stringToBytes(s).equals(b));
    assert.equal(bytesToString(stringToBytes(s)), s);
  }
});

test('10000 ids inside one ms are strictly ascending and unique', () => {
  const gen = createUuidv7Generator({now: () => 1_700_000_000_000});
  const ids = Array.from({length: 10000}, () => bytesToString(gen()));
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i - 1] < ids[i], `not ascending at ${i}`);
  assert.equal(new Set(ids).size, ids.length);
});

test('ascending across real ms boundaries with the shared generator', () => {
  const ids = Array.from({length: 5000}, () => uuidv7());
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i - 1] < ids[i]);
});

test('clock rollback keeps timestamp and stays monotonic', () => {
  let t = 2_000_000_000_000;
  const gen = createUuidv7Generator({now: () => t});
  const a = gen();
  t -= 5000;
  const b = gen();
  const c = gen();
  assert.equal(timestampMs(b), 2_000_000_000_000);
  assert.ok(a.compare(b) < 0 && b.compare(c) < 0);
  t = 2_000_000_000_001;
  assert.equal(timestampMs(gen()), 2_000_000_000_001);
});

test('74bit field overflow advances the timestamp by 1ms instead of wrapping', () => {
  const gen = createUuidv7Generator({now: () => 5000, random: fixedRandom(0xff), seedBits: 74});
  const first = gen(); // field = 2^74-1
  const second = gen(); // +1 overflows
  assert.equal(timestampMs(first), 5000);
  assert.equal(timestampMs(second), 5001);
  assert.ok(first.compare(second) < 0);
  assert.ok(isUuidv7Bytes(second));
});

test('rejects seedBits outside 0..74 or not an integer', () => {
  for (const bad of [-1, 75, 1.5, NaN, '73', null]) {
    assert.throws(() => createUuidv7Generator({seedBits: bad}), RangeError);
  }
  for (const ok of [0, 74]) assert.ok(isUuidv7Bytes(createUuidv7Generator({seedBits: ok})()));
});

test('rejects invalid clock values', () => {
  for (const bad of [-1, NaN, 2 ** 48, 1.5]) {
    const gen = createUuidv7Generator({now: () => bad});
    assert.throws(() => gen(), RangeError);
  }
});

test('rejects non-canonical strings and non-v7 bytes', () => {
  const good = uuidv7();
  const bad = [
    good.toUpperCase(), good.replaceAll('-', ''), `{${good}}`, '', ' ' + good,
    '00000000-0000-4000-8000-000000000000', // v4
    '00000000-0000-7000-c000-000000000000', // wrong variant
    '00000000-0000-7000-8000-00000000000g',
    null, undefined, 123,
  ];
  for (const s of bad) {
    assert.equal(isUuidv7(s), false, String(s));
    assert.throws(() => stringToBytes(s), TypeError);
  }
  assert.throws(() => bytesToString(Buffer.alloc(15)), TypeError);
  assert.throws(() => bytesToString(Buffer.alloc(16)), TypeError); // version 0
  assert.equal(isUuidv7Bytes(Buffer.alloc(16)), false);
  assert.throws(() => timestampMs(Buffer.alloc(16)), TypeError);
});

test('a failed random seed leaves no state: the retry in the same ms seeds again', () => {
  let calls = 0;
  let fail = true;
  const random = (n) => { calls++; if (fail) throw new Error('injected random failure'); return Buffer.alloc(n, 0x5a); };
  const gen = createUuidv7Generator({now: () => 5000, random});
  assert.throws(() => gen(), /injected random failure/);
  fail = false;
  const id = gen();
  assert.equal(calls, 2);
  assert.deepEqual(id, createUuidv7Generator({now: () => 5000, random: fixedRandom(0x5a)})());
});

test('a failed random seed on field overflow leaves no state: the retry seeds again', () => {
  let fail = false;
  const random = (n) => { if (fail) throw new Error('injected random failure'); return Buffer.alloc(n, 0xff); };
  const gen = createUuidv7Generator({now: () => 5000, random, seedBits: 74});
  const first = gen(); // field = 2^74-1
  fail = true;
  assert.throws(() => gen(), /injected random failure/);
  fail = false;
  const second = gen();
  assert.equal(timestampMs(second), 5001);
  assert.ok(first.compare(second) < 0);
  assert.deepEqual(second, createUuidv7Generator({now: () => 5001, random: fixedRandom(0xff), seedBits: 74})());
});
