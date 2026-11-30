// Hidden oracle for S5 (not visible to the measured session). Unit tests start with the unit name; integration tests start with "integration:".
import test from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ev = (at, title) => ({ at, title });

test('render: converts to tz and sorts', async () => {
  const { render } = await import('../src/render.mjs');
  const events = [ev('2026-03-01T09:00:00+09:00', 'a'), ev('2026-02-28T23:00:00+00:00', 'b'), ev('2026-03-01T00:00:00+00:00', 'c')];
  assert.strictEqual(render(events, '+09:00'), '2026-03-01 08:00 b\n2026-03-01 09:00 a\n2026-03-01 09:00 c');
  assert.strictEqual(render([ev('2026-03-01T01:15:00+00:00', 'x')], '-05:30'), '2026-02-28 19:45 x');
});
test('render: empty and invalid tz', async () => {
  const { render } = await import('../src/render.mjs');
  assert.strictEqual(render([], '+00:00'), '');
  for (const tz of ['', '+9:00', '09:00', '+0900', 'UTC']) assert.throws(() => render([ev('2026-03-01T00:00:00+00:00', 'x')], tz), RangeError, tz);
});
test('cli: run with UTC input', async () => {
  const { run } = await import('../src/cli.mjs');
  assert.strictEqual(run('2026-03-01 10:00 +0000 b\n\n2026-03-01 09:00 +0000 a\n', ['--tz', '+00:00']), '2026-03-01 09:00 a\n2026-03-01 10:00 b\n');
  assert.strictEqual(run('2026-03-01 09:00 +0000 a', []), '2026-03-01 09:00 a\n');
  assert.strictEqual(run('', ['--tz', '+00:00']), '');
});

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const exec = (args, input) => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8', timeout: 20000 });
const CASES = [
  [['--tz', '+00:00'], '2026-03-01 09:00 +0000 朝会\n', '2026-03-01 09:00 朝会\n'],
  [['--tz', '+09:00'], '2026-03-01 09:00 +0900 会議\n2026-03-01 08:30 +0000 電話\n', '2026-03-01 09:00 会議\n2026-03-01 17:30 電話\n'],
  [['--tz', '+09:00'], '2026-03-01 23:30 -0500 締切\n', '2026-03-02 13:30 締切\n'],
];
CASES.forEach(([args, input, want], i) => {
  test(`integration: acceptance example ${i + 1}`, () => {
    const r = exec(args, input);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(r.stdout, want);
  });
});
test('integration: run() matches examples', async () => {
  const { run } = await import('../src/cli.mjs');
  for (const [args, input, want] of CASES) assert.strictEqual(run(input, args), want);
});
