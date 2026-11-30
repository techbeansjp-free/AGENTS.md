import test from 'node:test';
import assert from 'node:assert';
import { parseCsv, stringifyCsv } from '../src/csv.mjs';

test('csv: parse and stringify', () => {
  assert.deepStrictEqual(parseCsv('a,b\r\n"x,""y"""\n'), [['a', 'b'], ['x,"y"']]);
  assert.deepStrictEqual(parseCsv(''), []);
  assert.throws(() => parseCsv('"a'), SyntaxError);
  assert.strictEqual(stringifyCsv([['a', 'b,c']]), 'a,"b,c"');
});
