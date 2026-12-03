// fixtureを一時directoryへ書き出す。source-files.json・fixture-files.jsonの中身を元のpathへ戻す（#1973 段1）。
// 使い方: node materialize.mjs <fixture-dir> <target-dir>
import fs from 'node:fs';
import path from 'node:path';

export function materialize(fixture, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(fixture, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const from = path.join(fixture, entry.name);
    if (entry.isFile() && (entry.name === 'source-files.json' || entry.name === 'fixture-files.json')) {
      const files = JSON.parse(fs.readFileSync(from, 'utf8')).files;
      for (const [relative, text] of Object.entries(files)) {
        const to = path.join(target, relative);
        if (!path.resolve(to).startsWith(path.resolve(target) + path.sep)) throw new Error(`範囲外のpath: ${relative}`);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, text);
      }
      continue;
    }
    fs.cpSync(from, path.join(target, entry.name), { recursive: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) materialize(process.argv[2], process.argv[3]);
