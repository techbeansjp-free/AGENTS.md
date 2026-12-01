// ci-jobs*.tsvをjobごとに件数・中央値・p90・最大（所要とrunner待ち）へまとめる。成功したjobだけ。
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.split('\t'));
const g = new Map();
for (const [, wf, , job, concl, dur, q] of rows) { if (concl !== 'success') continue; const k = `${wf} | ${job}`; if (!g.has(k)) g.set(k, { d: [], q: [] }); g.get(k).d.push(+dur); g.get(k).q.push(+q); }
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
console.log('| workflow / job | 成功件数 | 所要の中央値（秒） | p90 | 最大 | runner待ちの中央値 | 待ちの最大 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [k, v] of [...g].sort((a, b) => pct(b[1].d, .5) - pct(a[1].d, .5))) console.log(`| ${k} | ${v.d.length} | ${pct(v.d, .5)} | ${pct(v.d, .9)} | ${Math.max(...v.d)} | ${pct(v.q, .5)} | ${Math.max(...v.q)} |`);
const other = rows.filter(r => r[4] !== 'success').reduce((m, r) => (m[r[4]] = (m[r[4]] || 0) + 1, m), {});
console.log('\n成功以外のjob:', JSON.stringify(other));
