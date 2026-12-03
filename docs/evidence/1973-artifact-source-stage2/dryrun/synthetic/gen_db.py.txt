# dry runの合成の試行（G3）：生成元を文字列（subprocessのshell=True）で呼ぶ生成のscript。列を表とER図へ写す。
import json, os, subprocess, tempfile

d = tempfile.mkdtemp()
db = os.path.join(d, 'x.db')
subprocess.run('cat migrations/*.sql | sqlite3 ' + db, shell=True, check=True)
q = "SELECT m.name AS tbl, p.name AS col, p.type AS type FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY m.name, p.cid"
cols = json.loads(subprocess.run('sqlite3 -json ' + db + ' "' + q + '"', shell=True, check=True, capture_output=True, text=True).stdout)
os.makedirs('docs/db', exist_ok=True)
with open('docs/db/tables.md', 'w') as f:
    f.write('## 列\n\n| 表 | 列 | 型 |\n| --- | --- | --- |\n' + ''.join('| %s | %s | %s |\n' % (c['tbl'], c['col'], c['type']) for c in cols))
er = ['erDiagram']
for t in sorted(set(c['tbl'] for c in cols)):
    er.append('  %s {' % t)
    er += ['    %s %s' % (c['type'], c['col']) for c in cols if c['tbl'] == t]
    er.append('  }')
with open('docs/db/er.md', 'w') as f:
    f.write('\n'.join(er) + '\n')
