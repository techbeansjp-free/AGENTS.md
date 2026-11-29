// Tokenの検査（TOKEN_FORM.mdの検査1〜5・7・8と、検査6のTSXのstyle）。失敗は終了code 1。
// Usage: node tools/check-tokens.mjs [project-root] [--json] [--verbose]
import path from 'node:path';
import {checkAll} from './tokens.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const verbose = args.includes('--verbose');
const root = path.resolve(args.find((a) => !a.startsWith('--')) ?? '.');
let result;
try { result = checkAll(root); } catch (e) { result = {errors: [`読込みの失敗: ${e.message}`], unused: []}; }
if (json) console.log(JSON.stringify(result, null, 1));
else {
  for (const e of result.errors) console.error(`NG ${e}`);
  if (verbose) for (const u of result.unused) console.log(`未使用（報告だけ）: ${u}`);
  else if (result.unused.length) console.log(`未使用（報告だけ）: ${result.unused.length}件（--verboseで一覧）`);
  console.log(result.errors.length ? `token check: ${result.errors.length}件の違反` : 'token check: ok');
}
process.exit(result.errors.length ? 1 : 0);
