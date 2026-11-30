// 条件Cの値の直書きの検査の陽性・陰性の試験（依存なし）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkRawValues} from '../check-raw-values.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function withFiles(map) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-raw-'));
  try {
    for (const [rel, text] of Object.entries(map)) { fs.mkdirSync(path.dirname(path.join(d, rel)), {recursive: true}); fs.writeFileSync(path.join(d, rel), text); }
    return checkRawValues(d);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
}

test('陽性：fixtureの出発点は直書きが0件', () => assert.deepEqual(checkRawValues(root), []));
test('陰性：classの任意値・CSSの直の値・TSXのstyle・CSS変数の手書きの定義', () => {
  const found = withFiles({
    'src/app/a.tsx': 'export const A = () => <div className="p-[13px] bg-[#333] z-[5] duration-[200ms] ease-[cubic-bezier(0.2,0,0,1)]" style={{ color: "red", margin: 8 }} />;\n',
    'src/app/b.css': '.x { color: #333; transition: opacity 200ms; z-index: 10; }\n.y { --sys-color-x: red; }\n:root { --sys-color-y: #fff; --brand: #e11; }\n@theme inline { --color-brand: #e11; }\n.z { @apply bg-red-500 p-[3px]; }\n',
    'src/x/generated/fake.css': '.w { color: #444; }\n',
    'src/app/d.css': '.v { color: crimson; transition: opacity var(--sys-motion-duration-short) ease-in; font-weight: 600; }\n:root { --ease-x: ease-out; }\n',
    'src/app/c.tsx': 'export const C = () => <div className="bg-red-500 text-white shadow-xs ring-3 text-2xl font-medium duration-200 ease-in-out z-10 h-9 px-2.5 md:gap-5" />;\n',
  });
  const values = found.map((f) => f.value).join('\n');
  for (const s of ['p-[13px]', 'bg-[#333]', 'z-[5]', 'duration-[200ms]', 'ease-[cubic-bezier(0.2,0,0,1)]', 'color: "red"', 'margin: 8', 'color: #333', 'transition: opacity 200ms', 'z-index: 10', '--sys-color-x', '--sys-color-y', 'bg-red-500', 'text-white', 'shadow-xs', 'ring-3', 'text-2xl', 'font-medium', 'duration-200', 'ease-in-out', 'z-10', 'h-9', 'px-2.5', 'gap-5', '--brand: #e11', '--color-brand: #e11', 'p-[3px]', 'color: #444', 'color: crimson', 'font-weight: 600', '--ease-x: ease-out']) assert.ok(values.includes(s), `検出されない: ${s}\n${values}`);
});
test('陽性：Token経由の任意値・Tokenの段の尺度・Tokenに結び付けた文字・@theme・:rootの中の他の変数・例外の値', () => {
  assert.deepEqual(withFiles({
    'src/app/a.tsx': 'export const A = () => <div className="p-4 gap-6 md:py-12 bg-primary text-destructive text-sm font-bold w-[var(--sys-size-content-narrow)] z-0 grid-cols-[1fr_2fr] has-[>svg]:px-2 transition-[color,box-shadow] rounded-md border" style={{ margin: 0 }} />;\n',
    'src/app/b.css': '@theme inline { --color-x: var(--sys-color-text); --radius-sm: calc(var(--radius) * 0.6); }\n:root { --background: var(--sys-color-bg); }\n.x { border: 1px solid var(--border); width: 100%; @apply bg-background p-4; }\n',
    'src/styles/generated/tokens.css': ':root { --ref-color-white: #ffffff; }\n',
  }), []);
});
