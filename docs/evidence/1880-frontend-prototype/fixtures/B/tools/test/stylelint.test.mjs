// 検査6（SCSS）の陽性・陰性の試験。Stylelintの導入（npm ci）が要る。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import stylelint from 'stylelint';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lint = async (code, file = 'src/frontend/ui/X/X.module.scss') => (await stylelint.lint({code, codeFilename: path.join(root, file), configFile: path.join(root, 'stylelint.config.mjs'), cwd: root})).results[0].warnings.map((w) => w.text);

test('陰性：色・長さ・時間・緩急・z-index・media queryの直書き', async () => {
  for (const code of ['.a { color: #333; }', '.a { color: rgb(0 0 0); }', '.a { background: white; }', '.a { padding: 12px; }', '.a { margin: 1.5rem; }',
    '.a { transition: opacity 200ms ease; }', '.a { transition-timing-function: cubic-bezier(0.2, 0, 0, 1); }', '.a { z-index: 10; }',
    '@media (min-width: 768px) { .a { color: var(--sys-color-text); } }', '.a { border: 2px solid var(--sys-color-border); }',
    '.a { --gap: 13px; padding: var(--gap); }', '.a { transition: opacity var(--sys-motion-duration-short) ease-in; }', '.a { font-weight: 600; }', '.a { --ease: ease-in; }', '.a { color: crimson; }', '$gap: 13px;\n.a { padding: $gap; }', '.a { padding: var(--sys-space-md, 13px); }', '.a { color: var(--x, #333); }']) {
    assert.ok((await lint(code)).length > 0, `検出されない: ${code}`);
  }
});
test('陽性：Token・token()・例外の一覧の値・単位の無い値・React Ariaの変数', async () => {
  for (const code of ['.a { color: var(--sys-color-text); padding: var(--sys-space-md) var(--sys-space-lg); }', '.a { border: 1px solid var(--comp-control-border-color); }',
    '.a { width: 100%; margin: 0; line-height: var(--sys-font-line-height-body); }', '.a { width: var(--trigger-width); }', '.a { flex: 1; z-index: var(--sys-layer-popover); font-weight: var(--sys-font-weight-bold); transition: var(--sys-motion-transition-state); }',
    '@use "../../design/generated/tokens" as t;\n.a { color: t.token("sys.color.text"); @include t.bp("md") { padding: t.token("sys.space.lg"); } }']) {
    assert.deepEqual(await lint(code), [], code);
  }
});
test('対象：global.scss等の*.module.scss以外・CSSも検査し、出発点の生成物のdirectoryだけを除く', async () => {
  assert.ok((await lint('body { margin: 8px; }', 'src/frontend/design/styles/global.scss')).length > 0);
  assert.ok((await lint('body { margin: 8px; }', 'src/app/extra.css')).length > 0);
  assert.ok((await lint('body { margin: 8px; }', 'src/frontend/ui/X/generated/x.scss')).length > 0);
  const r = await stylelint.lint({files: [path.join(root, 'src/frontend/design/generated/_tokens.scss')], configFile: path.join(root, 'stylelint.config.mjs'), cwd: root});
  assert.equal(r.results.filter((x) => !x.ignored).flatMap((x) => x.warnings).length, 0);
});
