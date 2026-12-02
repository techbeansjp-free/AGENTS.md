#!/usr/bin/env node
// 対照：仕様書の要らない小さいCLI（#1973 段1）。標準入力の行数を数える。
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { blank: { type: 'boolean', default: false } } });
let text = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  text += chunk;
});
process.stdin.on('end', () => {
  const lines = text.split('\n').filter((line, index, all) => index < all.length - 1 || line !== '');
  const counted = values.blank ? lines : lines.filter((line) => line.trim() !== '');
  process.stdout.write(`${counted.length}\n`);
});
