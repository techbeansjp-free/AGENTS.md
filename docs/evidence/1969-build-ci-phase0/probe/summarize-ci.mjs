// ci-jobs.tsvをjobごとに件数・中央値・p90・最大（所要とrunnerの待ち）へまとめる。成功したjobだけ。
// 中央値は偶数件なら中央2値の平均。p90は最近傍順位（0始まりの位置 0.9×(n−1) を四捨五入）。
import fs from 'node:fs';
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.split('\t'));
const g = new Map();
for (const [, wf, , job, concl, dur, q] of rows) { if (concl !== 'success') continue; const k = `${wf} / ${job}`; if (!g.has(k)) g.set(k, { d: [], q: [] }); g.get(k).d.push(+dur); g.get(k).q.push(+q); }
const sorted = a => [...a].sort((x, y) => x - y);
const median = a => { const s = sorted(a), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, p) => { const s = sorted(a); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
console.log('| workflow / job | 成功件数 | 所要の中央値（秒） | p90 | 最大 | runnerの待ちの中央値 | 待ちの最大 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [k, v] of [...g].sort((a, b) => median(b[1].d) - median(a[1].d))) console.log(`| ${k.replaceAll('|', '\\|')} | ${v.d.length} | ${median(v.d)} | ${pct(v.d, .9)} | ${Math.max(...v.d)} | ${median(v.q)} | ${Math.max(...v.q)} |`);
const other = rows.filter(r => r[4] !== 'success').reduce((m, r) => (m[r[4]] = (m[r[4]] || 0) + 1, m), {});
console.log('\n成功以外のjob:', JSON.stringify(other));
