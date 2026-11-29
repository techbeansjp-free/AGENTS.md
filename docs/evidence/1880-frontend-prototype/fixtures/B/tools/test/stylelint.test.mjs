// 検査6（SCSS）の陽性・陰性の試験。Stylelintの導入（npm ci）が要る。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import stylelint from 'stylelint';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lint = async (code) => (await stylelint.lint({code, codeFilename: path.join(root, 'src/frontend/ui/X/X.module.scss'), configFile: path.join(root, 'stylelint.config.mjs'), cwd: root})).results[0].warnings.map((w) => w.text);

test('陰性：色・長さ・時間・緩急・z-index・media queryの直書き', async () => {
  for (const code of ['.a { color: #333; }', '.a { color: rgb(0 0 0); }', '.a { background: white; }', '.a { padding: 12px; }', '.a { margin: 1.5rem; }',
    '.a { transition: opacity 200ms ease; }', '.a { transition-timing-function: cubic-bezier(0.2, 0, 0, 1); }', '.a { z-index: 10; }',
    '@media (min-width: 768px) { .a { color: var(--sys-color-text); } }', '.a { border: 2px solid var(--sys-color-border); }']) {
    assert.ok((await lint(code)).length > 0, `検出されない: ${code}`);
  }
});
test('陽性：Token・token()・例外の一覧の値・単位の無い値・React Ariaの変数', async () => {
  for (const code of ['.a { color: var(--sys-color-text); padding: var(--sys-space-md) var(--sys-space-lg); }', '.a { border: 1px solid var(--comp-control-border-color); }',
    '.a { width: 100%; margin: 0; line-height: var(--sys-font-line-height-body); }', '.a { width: var(--trigger-width); }', '.a { flex: 1; z-index: var(--sys-layer-popover); }',
    '@use "../../design/generated/tokens" as t;\n.a { color: t.token("sys.color.text"); @include t.bp("md") { padding: t.token("sys.space.lg"); } }']) {
    assert.deepEqual(await lint(code), [], code);
  }
});
