// 正本（src/frontend/design/tokens/）から生成物を作る。
// Usage: node tools/gen-tokens.mjs [project-root]
//        node tools/gen-tokens.mjs --shadcn <out-dir> [project-root]   （条件Cの出発点の作成用）
import fs from 'node:fs';
import path from 'node:path';
import {load, generate, generateShadcn} from './tokens.mjs';

const args = process.argv.slice(2);
const si = args.indexOf('--shadcn');
const shadcnOut = si >= 0 ? args.splice(si, 2)[1] : null;
const root = path.resolve(args[0] ?? '.');
const model = load(path.join(root, 'src/frontend/design/tokens'));
const files = generate(model);
const out = shadcnOut ? path.resolve(shadcnOut) : path.join(root, 'src/frontend/design/generated');
fs.mkdirSync(out, {recursive: true});
if (shadcnOut) {
  fs.writeFileSync(path.join(out, 'tokens.css'), files['tokens.css'].replace('（正本：src/frontend/design/tokens/）', '（正本：条件Bのfixtures/B/src/frontend/design/tokens/、--shadcnで作る）'));
  fs.writeFileSync(path.join(out, 'theme.css'), generateShadcn(model));
} else for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(out, n), t);
console.log(`generated: ${path.relative(process.cwd(), out) || '.'}`);
