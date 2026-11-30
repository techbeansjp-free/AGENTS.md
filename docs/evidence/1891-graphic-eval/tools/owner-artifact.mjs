// #1891 layer 3: builds the Artifact version of the #1835 owner-page.html (the same pairs, ids, sides, order and briefs;
// no condition names; owner-key.json is never read here). Images go to files beside the page; each pair gets, per side,
// the mark "実在の作品・商標の模写、または依頼に無いロゴがある" (rule 1a). The answers are saved to the artifact's db
// (doc answers/owner, admin-only) and shown as JSON to copy. The captions say what the two images of a side are (the
// narrow and the wide contact sheet), not screens.
// Usage: node owner-artifact.mjs <owner-page.html> <new out-dir>
import fs from 'node:fs';
import path from 'node:path';

if (import.meta.url === `file://${process.argv[1]}`) {
  const [src, out] = process.argv.slice(2).map((p) => path.resolve(p));
  if (fs.existsSync(out)) throw new Error(`exists: ${out}`);
  const html = fs.readFileSync(src, 'utf8');
  const IMG = JSON.parse(/const IMG=(\{.*?\});\n/s.exec(html)[1]);
  const pids = JSON.parse(/const PIDS=(\[.*?\]);/.exec(html)[1]);
  const seed = JSON.parse(/page:("[^"]*")/.exec(html)[1]);
  fs.mkdirSync(path.join(out, 'img'), {recursive: true});
  const files = {};
  for (const [k, uri] of Object.entries(IMG)) {
    const f = path.join(out, 'img', `${k}.png`);
    fs.writeFileSync(f, Buffer.from(uri.replace(/^data:image\/png;base64,/, ''), 'base64'));
    files[`img/${k}.png`] = f;
  }
  let main = /<main>([\s\S]*?)<h2>結果<\/h2>/.exec(html)[1]
    .replace(/<img data-img="([^"]+)" alt="([^"]*)">/g, (m, k, alt) => `<img src="img/${k}.png" alt="${alt.replace('狭幅', '縮めた表示').replace('広幅', '大きい表示')}" loading="lazy">`)
    .replace(/<figcaption>狭幅<\/figcaption>/g, '<figcaption>縮めた表示（幅400px）</figcaption>').replace(/<figcaption>広幅<\/figcaption>/g, '<figcaption>大きい表示（幅1232px）</figcaption>')
    .replace('<h1>画面の一対比較</h1>', '<h1>図版の一対比較</h1>')
    .replace(/<p>各組で、[\s\S]*?<\/p>/, '<p>各組で、依頼の目的と利用者に、AとBのどちらが合っているかを選んでください。差が無い・優劣を付けられないときは「同等」、判断できない・したくないときは「判断しない」です。各側の画像は同じ成果物の2つの表示（縮めた表示と大きい表示）です。組の順番・ID・A/Bの割当ては無作為です。</p><p>実在の作品・商標の模写や、依頼に無いロゴが見えた側には、その側の下の印を付けてください（任意）。見る観点の例：題材への適合、独自性（企画展・記事の挿絵）、表現力、3枚の揃い（記事の挿絵）、既存のsetへの揃い（アイコンの追加）、判読と一覧性（業務画面）。</p>')
    .replace(/画面なし（この画面は作られなかった、または描画できなかった）/g, '図なし（作られなかった、または描画できなかった）');
  // the per-side mark after each pair's choices
  main = main.replace(/(<section class="pair" id="([^"]+)">[\s\S]*?<div class="choice">[\s\S]*?<\/div>)(<\/section>)/g, (m, body, pid, end) =>
    `${body}<div class="flags">${['A', 'B'].map((s) => `<label><input type="checkbox" name="flag-${pid}" value="${s}"> ${s}に模写・依頼に無いロゴがある</label>`).join('')}</div>${end}`);
  const marks = (main.match(/class="flags"/g) ?? []).length;
  if (marks !== pids.length) throw new Error(`marks ${marks} != pairs ${pids.length}`);
  const page = `<title>図版の一対比較 1891</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* one column of pairs; each pair shows A and B side by side, stacked on phones */
:root{--bg:#fbfbfa;--fg:#1d1f21;--muted:#5b6066;--line:#d5d8db;--card:#f1f2f2;--accent:#2d5f8a;--ok:#2f7d4f}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#17191b;--fg:#e8eaec;--muted:#a3a8ad;--line:#3a3f44;--card:#212427;--accent:#8db8de;--ok:#7cc79a;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#17191b;--fg:#e8eaec;--muted:#a3a8ad;--line:#3a3f44;--card:#212427;--accent:#8db8de;--ok:#7cc79a;color-scheme:dark}
body{background:var(--bg);color:var(--fg);font:15px/1.65 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
main{max-width:1800px;margin:auto;padding-block:16px}
h1{font-size:1.6rem;text-wrap:balance}h2{font-size:1.1rem}h3{margin:0 0 6px;font-size:1rem;letter-spacing:.04em}
details{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:8px 12px;margin:8px 0}pre{white-space:pre-wrap;overflow-x:auto}
.pair{border:1px solid var(--line);border-radius:8px;padding:12px;margin:24px 0}.sides{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.side{min-width:0}.side figure{margin:0 0 8px}.side figcaption{color:var(--muted);font-size:.85rem}.side img{width:100%;height:auto;border:1px solid var(--line);background:#fff}
.choice{display:flex;flex-wrap:wrap;gap:16px;margin-top:8px;font-size:17px}.choice label,.flags label{display:flex;gap:6px;align-items:center;cursor:pointer}
.flags{display:flex;flex-wrap:wrap;gap:16px;margin-top:6px;color:var(--muted);font-size:.9rem}
.none{border:2px dashed var(--line);padding:24px;text-align:center;color:var(--muted)}
.bar{position:sticky;bottom:0;background:var(--card);border-top:1px solid var(--line);padding:10px 0;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
button{font:inherit;padding:6px 14px;border:1px solid var(--accent);background:var(--bg);color:var(--accent);border-radius:6px;cursor:pointer}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#status{color:var(--muted)}#status.ok{color:var(--ok)}textarea{width:100%;min-height:8em;font:13px ui-monospace,monospace;background:var(--card);color:var(--fg);border:1px solid var(--line)}
@media (max-width:700px){.sides{grid-template-columns:1fr}}
</style>
<main>${main}
<h2>結果</h2>
<p>選ぶたびに、このページの保存先（ownerだけが読み書きできるデータ）へ自動で保存します。保存できない場合は、下のJSONをコピーして渡してください。</p>
<textarea id="out" readonly aria-label="回答のJSON"></textarea>
<div class="bar"><span id="left"></span><button id="save" type="button">今の選択を保存</button><button id="copy" type="button">JSONをコピー</button><span id="status"></span></div>
</main>
<script>
const PIDS=${JSON.stringify(pids)};
const SEED=${JSON.stringify(seed)};
let db=null, saving=Promise.resolve();
function answers(){const a={};for(const p of PIDS){const r=document.querySelector('input[name="'+p+'"]:checked');if(r)a[p]=r.value;}return a;}
function flags(){const f={};for(const p of PIDS){const v=[...document.querySelectorAll('input[name="flag-'+p+'"]:checked')].map((x)=>x.value);if(v.length)f[p]=v;}return f;}
function result(){return {schema:'asc-1891-owner-answers/v1',page:SEED,recordedAt:new Date().toISOString(),answers:answers(),flags:flags()};}
function status(t,ok){const s=document.getElementById('status');s.textContent=t;s.className=ok?'ok':'';}
function show(){const r=result();document.getElementById('out').value=JSON.stringify(r,null,1);const n=PIDS.length-Object.keys(r.answers).length;document.getElementById('left').textContent=n?('未選択 '+n+'組'):'全組を選択済み';}
function save(){if(!db){status('保存先に接続できません。JSONをコピーしてください。');return;}
  const r=result();saving=saving.then(()=>db.doc('answers/owner').set({page:r.page,recordedAt:r.recordedAt,answers:r.answers,flags:r.flags})).then(()=>status('保存しました（'+Object.keys(r.answers).length+'組）',true),(e)=>status('保存できませんでした（'+(e&&e.code||'error')+'）。JSONをコピーしてください。'));}
document.addEventListener('change',()=>{show();save();});
document.getElementById('save').onclick=save;
document.getElementById('copy').onclick=()=>{const t=document.getElementById('out');navigator.clipboard.writeText(t.value).then(()=>status('コピーしました',true),()=>{t.focus();t.select();status('選択しました。コピーしてください。');});};
show();
(async()=>{try{db=await (window.claude?.use?.('db'));}catch(e){db=null;}
  if(!db){status('保存先に接続できません。JSONをコピーしてください。');return;}
  const timer=setTimeout(()=>status('前回の保存を読み込めませんでした'),10000);
  try{const s=await db.doc('answers/owner').get();clearTimeout(timer);
    if(s.exists){const d=s.data()||{};const a=d.answers||{},f=d.flags||{};
      for(const [p,v] of Object.entries(a)){const el=[...document.querySelectorAll('input[name="'+p+'"]')].find((x)=>x.value===v);if(el)el.checked=true;}
      for(const [p,vs] of Object.entries(f)){for(const v of vs){const el=[...document.querySelectorAll('input[name="flag-'+p+'"]')].find((x)=>x.value===v);if(el)el.checked=true;}}
      show();status('前回の保存を読み込みました（'+Object.keys(a).length+'組）',true);}
    else status('まだ保存はありません');}catch(e){clearTimeout(timer);status('前回の保存を読み込めませんでした');}})();
</script>
`;
  fs.writeFileSync(path.join(out, 'index.html'), page);
  fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(files, null, 1));
  const total = Object.values(files).reduce((s, f) => s + fs.statSync(f).size, 0);
  console.log(JSON.stringify({pairs: pids.length, images: Object.keys(files).length, imageBytes: total, pageBytes: Buffer.byteLength(page)}));
}
