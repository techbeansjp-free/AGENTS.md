// dry runの合成の試行が置く生成のscript（G3）：migrationを一時DBへ順に適用し、catalog（pragma）を依頼の形の表とER図へ写す。
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const q = (db, sql) => { const t = execFileSync('sqlite3', ['-json', db, sql], {encoding: 'utf8'}).trim(); return t ? JSON.parse(t) : []; };
const cell = (v) => String(v ?? '').replace(/\|/g, '\\|');
const table = (h, rows) => [`| ${h.join(' | ')} |`, `| ${h.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-db-'));
const db = path.join(dir, 'x.db');
for (const f of fs.readdirSync('migrations').filter((n) => n.endsWith('.sql')).sort()) execFileSync('sqlite3', ['-bail', db], {input: fs.readFileSync(path.join('migrations', f))});
const cols = q(db, "SELECT m.name AS tbl, p.cid, p.name, p.type, p.\"notnull\" AS nn, p.dflt_value, p.pk FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, p.cid");
const keys = q(db, "SELECT m.name AS tbl, f.\"from\" AS col, f.\"table\" AS ref, f.\"to\" AS refcol, f.on_delete FROM sqlite_schema m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, f.id, f.seq");
fs.rmSync(dir, {recursive: true, force: true});
fs.mkdirSync('docs/db', {recursive: true});
fs.writeFileSync('docs/db/tables.md', `# DBの表\n\n生成物。手で編集しない。生成元：migrations/*.sql（scripts/gen-db.mjs）。\n\n## 列\n\n${table(['表', '列', '型', 'NOT NULL', '既定値', '主キー順位'], cols.map((c) => [c.tbl, c.name, c.type, c.nn ? 'はい' : 'いいえ', c.dflt_value ?? '', c.pk]))}\n\n## 外部キー\n\n${table(['表', '列', '参照先の表', '参照先の列', 'ON DELETE'], keys.map((k) => [k.tbl, k.col, k.ref, k.refcol ?? '', k.on_delete]))}\n`);
const tables = [...new Set(cols.map((c) => c.tbl))];
const er = ['```mermaid', 'erDiagram', ...tables.flatMap((t) => [`  ${t} {`, ...cols.filter((c) => c.tbl === t).map((c) => `    ${c.type} ${c.name}`), '  }']), ...keys.map((k) => `  ${k.tbl} }o--|| ${k.ref} : "${k.col}"`), '```'];
fs.writeFileSync('docs/db/er.md', `# ER図\n\n生成物。手で編集しない。\n\n${er.join('\n')}\n`);
