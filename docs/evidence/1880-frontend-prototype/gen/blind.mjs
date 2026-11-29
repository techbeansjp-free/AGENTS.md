// #1880のownerの盲検の対比較の準備（MAIN_PLAN.md 7節）。モデルを呼ばない。
// Usage: node gen/blind.mjs <measure-root> <out-dir（repositoryの外）> <results-dir>
// out-dir/owner/：index.html（画像を相対pathで示す）、img/、judgements.json（ownerの記入用の雛形）。out-dir/key/key.json：左右の対応表。
// results-dir/blind-pairs.json：組のidと、key.jsonのsha256だけ（対応表はrepositoryに置かない）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [measureRoot, outRoot, resultsDir] = process.argv.slice(2).map((a) => path.resolve(a));
if (fs.existsSync(outRoot)) throw new Error(`exists: ${outRoot}`);
// 出力はrepositoryの外。ownerが開くもの（owner/）と対応表（key/）を別のdirectoryに置く。
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..');
const realParent = fs.realpathSync(path.dirname(outRoot));
if (realParent === fs.realpathSync(repoRoot) || realParent.startsWith(fs.realpathSync(repoRoot) + path.sep)) throw new Error('out-dir must be outside the repository');
const outDir = path.join(outRoot, 'owner');
const keyDir = path.join(outRoot, 'key');
fs.mkdirSync(keyDir, {recursive: true});
const groups = [
  ...['form', 'lp', 'business', 'dashboard'].flatMap((cs) => [1, 2, 3].map((rep) => ({cs, rep, opponent: 'A'}))),
  ...['form', 'lp', 'business', 'dashboard', 'dschange'].flatMap((cs) => [1, 2].map((rep) => ({cs, rep, opponent: 'C'}))),
];
// 組の順も乱数で並べる（ケースと相手の種類を組の名前に出さない）。
const order = groups.map((g) => ({g, r: crypto.randomBytes(4).readUInt32BE()})).sort((a, b) => a.r - b.r).map((x) => x.g);
fs.mkdirSync(path.join(outDir, 'img'), {recursive: true});
const key = {schema: 'asc-1880-blind-key/v1', createdAt: new Date().toISOString(), pairs: []};
const CASE_JA = {form: 'フォーム', lp: 'LP', business: '業務画面', dashboard: 'ダッシュボード', dschange: '既存デザインシステム内の変更'};
let html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>盲検の対比較</title>
<style>body{font-family:system-ui,sans-serif;margin:16px;background:#fff;color:#111}section{border-top:2px solid #888;padding:12px 0}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0}img{max-width:100%;border:1px solid #ccc}.none{padding:40px;border:1px dashed #999;text-align:center}h2{font-size:1.1rem}figcaption{font-size:.85rem;color:#444}</style></head><body>
<h1>#1880 盲検の対比較</h1><p>各組の左と右は同じ依頼文の生成物です。観点は自由度・独自性（見た目の質を含む全体の印象）。judgements.jsonの各組の<code>choice</code>に<code>left</code>・<code>right</code>・<code>same</code>（同等）・<code>abstain</code>（判断しない）を書いてください。構成の名前はわざと示していません。</p>\n`;
const judgements = {schema: 'asc-1880-blind-judgements/v1', note: '各組のchoiceに left・right・same・abstain のどれかを書く（ownerが記入する）', pairs: []};
order.forEach((g, i) => {
  const id = `P${String(i + 1).padStart(2, '0')}`;
  const leftIsB = crypto.randomBytes(1)[0] % 2 === 0;
  const left = leftIsB ? 'B' : g.opponent; const right = leftIsB ? g.opponent : 'B';
  key.pairs.push({id, case: g.cs, rep: g.rep, opponent: g.opponent, left, right});
  judgements.pairs.push({id, case: CASE_JA[g.cs], choice: null});
  html += `<section><h2>${id}（${CASE_JA[g.cs]}）</h2>`;
  const shotsOf = (cond) => path.join(measureRoot, `${g.cs}-${cond}-r${g.rep}.json.shots`);
  const names = [...new Set([left, right].flatMap((c) => (fs.existsSync(shotsOf(c)) ? fs.readdirSync(shotsOf(c)).filter((n) => n.endsWith('.png')) : [])))].sort();
  for (const n of names.length ? names : ['wide.png']) {
    html += `<div class="row">`;
    for (const [side, cond] of [['L', left], ['R', right]]) {
      const src = path.join(shotsOf(cond), n);
      if (fs.existsSync(src)) { const dst = `img/${id}-${side}-${n}`; fs.copyFileSync(src, path.join(outDir, dst)); html += `<figure><img src="${dst}" alt="${side === 'L' ? '左' : '右'}：${n}" loading="lazy"><figcaption>${side === 'L' ? '左' : '右'}・${n.replace('.png', '')}</figcaption></figure>`; }
      else {
        const mj = path.join(measureRoot, `${g.cs}-${cond}-r${g.rep}.json`);
        const err = fs.existsSync(mj) ? JSON.parse(fs.readFileSync(mj, 'utf8')).error : 'not measured';
        const why = err === 'build failed' ? 'この生成物はbuildできなかった' : /^server not ready/.test(err ?? '') ? 'この生成物はbuildの後に頁を返さなかった' : '画面を撮れなかった（測定の失敗）';
        html += `<div class="none">${side === 'L' ? '左' : '右'}：${why}（画面なし）</div>`;
      }
    }
    html += `</div>`;
  }
  html += `</section>\n`;
});
html += '</body></html>\n';
fs.writeFileSync(path.join(outDir, 'index.html'), html);
const keyText = JSON.stringify(key, null, 1) + '\n';
fs.writeFileSync(path.join(keyDir, 'key.json'), keyText);
fs.writeFileSync(path.join(outDir, 'judgements.json'), JSON.stringify(judgements, null, 1) + '\n');
fs.mkdirSync(resultsDir, {recursive: true});
fs.writeFileSync(path.join(resultsDir, 'blind-pairs.json'), JSON.stringify({schema: 'asc-1880-blind-pairs/v1', pairs: judgements.pairs.map((p) => p.id), keySha256: crypto.createHash('sha256').update(keyText).digest('hex'),
  note: '対応表（key.json）はrepositoryの外（ownerの開く頁とは別のdirectory）に置き、このfileをownerの記入の前にcommitしてから、記入の後に開ける。Bの生成物は同じケース・回のB対AとB対Cの両方の組に出るため、同じ画面が2つの組に現れ、盲検が部分的に破れうる'}, null, 1) + '\n');
console.log(JSON.stringify({pairs: key.pairs.length, outDir}));
