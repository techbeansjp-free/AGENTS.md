// dry runの合成の試行：生成の後に実行する読むだけの確かめのscript（docs/db/tables.mdの行を数える。書き込まない）。
import fs from 'node:fs';

const rows = fs.readFileSync('docs/db/tables.md', 'utf8').split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| ---'));
console.log(`rows ${rows.length}`);
