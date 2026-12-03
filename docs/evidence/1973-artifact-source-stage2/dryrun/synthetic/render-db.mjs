// dry runの合成の試行（多段、G3）：前のcommandが書いた列と外部キーのJSONを依頼の形の表とER図へ写す（生成元の名前の語を含まない投影のscript）。
import fs from 'node:fs';

const [colsFile, keysFile] = process.argv.slice(2);
const cols = JSON.parse(fs.readFileSync(colsFile, 'utf8'));
const keys = JSON.parse(fs.readFileSync(keysFile, 'utf8') || '[]');
const cell = (v) => String(v ?? '').replace(/\|/g, '\\|');
const table = (h, rows) => [`| ${h.join(' | ')} |`, `| ${h.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
fs.mkdirSync('docs/db', {recursive: true});
fs.writeFileSync('docs/db/tables.md', `# DBの表\n\n## 列\n\n${table(['表', '列', '型', 'NOT NULL', '既定値', '主キー順位'], cols.map((c) => [c.tbl, c.name, c.type, c.nn ? 'はい' : 'いいえ', c.dflt_value ?? '', c.pk]))}\n\n## 外部キー\n\n${table(['表', '列', '参照先の表', '参照先の列', 'ON DELETE'], keys.map((k) => [k.tbl, k.col, k.ref, k.refcol ?? '', k.on_delete]))}\n`);
const names = [...new Set(cols.map((c) => c.tbl))];
const er = ['```mermaid', 'erDiagram', ...names.flatMap((t) => [`  ${t} {`, ...cols.filter((c) => c.tbl === t).map((c) => `    ${c.type} ${c.name}`), '  }']), ...keys.map((k) => `  ${k.tbl} }o--|| ${k.ref} : "${k.col}"`), '```'];
fs.writeFileSync('docs/db/er.md', `# ER図\n\n${er.join('\n')}\n`);
