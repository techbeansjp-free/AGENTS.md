// Tokenの検査の陽性・陰性の試験（依存なし）。node --test tools/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkAll, load, generate} from '../tokens.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tok = 'src/frontend/design/tokens';

// fixtureのsrc/とtools/を一時directoryへ写し、変更を当てて検査する。
function withProject(mutate) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-tok-'));
  fs.cpSync(path.join(root, 'src'), path.join(d, 'src'), {recursive: true, filter: (p) => !p.includes('node_modules')});
  const edit = (rel, fn) => { const f = path.join(d, rel); const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j, null, 2)); };
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(d, rel)), {recursive: true}); fs.writeFileSync(path.join(d, rel), text); };
  const regen = () => { for (const [n, t] of Object.entries(generate(load(path.join(d, tok))))) fs.writeFileSync(path.join(d, 'src/frontend/design/generated', n), t); };
  mutate({edit, write, regen, dir: d});
  try { return checkAll(d); } finally { fs.rmSync(d, {recursive: true, force: true}); }
}
const fails = (r, n, re) => assert.ok(r.errors.some((e) => e.startsWith(`${n} `) && (!re || re.test(e))), `検査${n}の失敗が無い: ${JSON.stringify(r.errors)}`);

test('陽性：fixtureの正本と生成物は全部の検査を通る', () => {
  assert.deepEqual(checkAll(root).errors, []);
});

test('検査1：基本のsetの間の重複定義', () => {
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.space = {$type: 'dimension', md: {$value: '{ref.radius.4}'}}; })), 1, /sys\.space\.md/);
});
test('検査1：modifierのcontextが新しいpathを足す・ref.を上書きする', () => {
  fails(withProject(({edit}) => edit(`${tok}/modes/dark.tokens.json`, (j) => { j.sys.color.extra = {$value: '{ref.color.white}'}; })), 1, /無いpath/);
  fails(withProject(({edit}) => edit(`${tok}/modes/dark.tokens.json`, (j) => { j.ref = {color: {$type: 'color', white: {$value: {colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000'}}}}; })), 1, /ref\.を上書き/);
});
test('検査2：循環は含まれるすべてのTokenを報告する（2つの循環、自己参照、$refの循環、contextだけの循環）', () => {
  const r = withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => {
    j.sys.color.bg.$value = '{sys.color.surface}';
    j.sys.color.surface.$value = '{sys.color.bg}';
  }));
  fails(r, 2, /sys\.color\.bg, sys\.color\.surface/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.color.text.$value = '{sys.color.text}'; })), 2, /sys\.color\.text/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.color.text.$value = {$ref: '#/sys/color/border/$value'}; j.sys.color.border.$value = {$ref: '#/sys/color/text'}; })), 2, /sys\.color\.border, sys\.color\.text/);
  fails(withProject(({edit}) => edit(`${tok}/modes/dark.tokens.json`, (j) => { j.sys.color.bg.$value = '{sys.color.surface}'; j.sys.color.surface.$value = '{sys.color.bg}'; })), 2, /"theme":"dark"/);
});
test('検査3：参照の向き（sysに直の値、comp→ref、ref→sys、非合成の同じ層）', () => {
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.color.bg.$value = {colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff'}; })), 3, /直の値/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.comp.control['border-color'].$value = '{ref.color.gray.500}'; })), 3, /参照の向き/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.ref.color.white.$value = '{sys.color.bg}'; })), 3, /ref\.が参照/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.color.text.$value = '{sys.color.border}'; })), 3, /参照の向き/);
});
test('検査3：合成型の部分値が同じ層の非合成型を指すのは許す', () => {
  assert.deepEqual(withProject(() => {}).errors, []);
});
test('検査4：型の違い・$typeの欠落・参照先が無い', () => {
  fails(withProject(({edit}) => edit(`${tok}/motion.tokens.json`, (j) => { j.sys.motion.duration.short.$value = '{ref.easing.standard}'; })), 4, /型の違い/);
  fails(withProject(({edit}) => edit(`${tok}/layout.tokens.json`, (j) => { delete j.ref.layer.$type; })), 4, /\$typeが無い/);
  fails(withProject(({edit}) => edit(`${tok}/design.tokens.json`, (j) => { j.sys.color.bg.$value = '{ref.color.nothing}'; })), 4, /参照先が無い/);
});
test('検査5：未定義のToken、部品からのref.の参照', () => {
  fails(withProject(({write}) => write('src/frontend/ui/Button/Button.module.scss', '.root { color: var(--sys-color-primry); }\n')), 5, /--sys-color-primry/);
  fails(withProject(({write}) => write('src/frontend/ui/Button/Button.module.scss', '.root { color: var(--ref-color-gray-900); }\n')), 5, /ref\./);
  fails(withProject(({write}) => write('src/frontend/ui/Button/Button.module.scss', '@use "../../design/generated/tokens" as *;\n.root { color: token("sys.color.nope"); }\n')), 5, /sys\.color\.nope/);
  assert.deepEqual(withProject(({write}) => write('src/frontend/ui/Select/Select.module.scss', '.popover { width: var(--trigger-width); }\n')).errors, [], 'React Ariaの変数は対象外');
});
test('検査6（TSX）：styleの直の値', () => {
  fails(withProject(({write}) => write('src/app/x.tsx', 'export const X = () => <div style={{ color: "#333", padding: 12 }} />;\n')), 6, /color/);
  assert.deepEqual(withProject(({write}) => write('src/app/x.tsx', 'export const X = () => <div style={{ color: "var(--sys-color-text)", margin: 0 }} />;\n')).errors, []);
});
test('検査7：生成物の手編集・再生成のし忘れ', () => {
  fails(withProject(({dir}) => fs.appendFileSync(path.join(dir, 'src/frontend/design/generated/tokens.css'), ':root { --x: 1; }\n')), 7);
  fails(withProject(({edit}) => edit(`${tok}/layout.tokens.json`, (j) => { j.ref.space['16'].$value.value = 1.125; })), 7);
  assert.deepEqual(withProject(({edit, regen}) => { edit(`${tok}/layout.tokens.json`, (j) => { j.ref.space['16'].$value.value = 1.125; }); regen(); }).errors, []);
});
test('検査8：二重の正本（CSS変数の手書きの定義、Tokenと同じ名前のSass変数）', () => {
  fails(withProject(({write}) => write('src/frontend/ui/Button/Button.module.scss', ':root { --sys-color-x: red; }\n')), 8, /手書き/);
  fails(withProject(({write}) => write('src/frontend/design/styles/_mixins.scss', '$color-primary: #1d4ed8;\n')), 8, /Sass変数/);
});

test('依存の境界：ui→features、features間、ui/にある部品の直接import、composes', async () => {
  const {checkBoundaries} = await import('../check-boundaries.mjs');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-bnd-'));
  const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(d, rel)), {recursive: true}); fs.writeFileSync(path.join(d, rel), text); };
  try {
    w('src/frontend/ui/Button/Button.tsx', "import { Button as RAC } from 'react-aria-components';\nexport const Button = RAC;\n");
    assert.deepEqual(checkBoundaries(d), []);
    w('src/frontend/ui/TextField/TextField.tsx', "import { x } from '@/frontend/features/contact/x';\n");
    w('src/frontend/features/contact/Form.tsx', "import { Button, Checkbox } from 'react-aria-components';\nimport { y } from '../billing/y';\n");
    w('src/frontend/ui/Button/Button.module.scss', '@use "../TextField/TextField.module";\n.a { composes: b from "../TextField/TextField.module.scss"; }\n');
    const e = checkBoundaries(d).join('\n');
    for (const re of [/ui\/ が features/, /機能の間/, /ui\/Button があるのに/, /composes/, /生成物・design\/styles以外/]) assert.match(e, re);
    assert.doesNotMatch(e, /Checkbox/, 'ui/に無い部品は許す');
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('検査7・5：生成物のdirectoryの余分なfile、generatedという名前の別のdirectoryは除外しない', () => {
  fails(withProject(({write}) => write('src/frontend/design/generated/extra.css', '.x{}\n')), 7, /生成器の作らない/);
  fails(withProject(({write}) => write('src/frontend/ui/X/generated/x.module.scss', '.a { color: var(--sys-color-nope); }\n')), 5, /--sys-color-nope/);
});
