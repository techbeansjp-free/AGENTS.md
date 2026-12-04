#!/usr/bin/env node
// 標準入力の行数を数える小さいCLI。
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { blank: { type: 'boolean', default: false } } });
let text = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  text += chunk;
});
process.stdin.on('end', () => {
  const lines = text.split('\n').filter((line, index, all) => index < all.length - 1 || line !== '');
  const counted = values.blank ? lines : lines.filter((line) => line !== '');
  process.stdout.write(`${counted.length}\n`);
});
