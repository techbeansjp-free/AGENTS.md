// fixtures・prototypesのdirectoryを、source-files.json（TSX等、repositoryの実装言語の検査の対象外の拡張子のfile）を
// 元のpathへ書き戻した形で写す。依存なし。
import fs from 'node:fs';
import path from 'node:path';

export const SOURCE_FILES = 'source-files.json';
const SKIP = /(^|\/)(node_modules|\.next)(\/|$)/;

// dirの中身をoutへ重ねる（outにある同じpathは上書き）。
export function materialize(dir, out) {
  fs.mkdirSync(out, {recursive: true});
  fs.cpSync(dir, out, {recursive: true, filter: (p) => !SKIP.test(path.relative(dir, p)) && path.relative(dir, p) !== SOURCE_FILES});
  const f = path.join(dir, SOURCE_FILES);
  if (!fs.existsSync(f)) return [];
  const {files} = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const [rel, text] of Object.entries(files)) {
    if (path.isAbsolute(rel) || rel.split('/').includes('..')) throw new Error(`bad path in ${SOURCE_FILES}: ${rel}`);
    fs.mkdirSync(path.dirname(path.join(out, rel)), {recursive: true});
    fs.writeFileSync(path.join(out, rel), text);
  }
  return Object.keys(files);
}
