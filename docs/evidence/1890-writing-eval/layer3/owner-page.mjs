// #1890 layer 3: the owner's blind-comparison page (an Artifact page) from the blind pairs file (blind-pairs.mjs output).
// Never reads the key. Each pair shows the brief, the materials and the two texts as plain text (no markdown rendering, the
// same for both sides); the answers (A, B, same, skip) are saved to the artifact db (doc answers/owner, admin-only rules)
// and shown as JSON to copy.
// Usage: node owner-page.mjs <pairs.json> <out.html>
import fs from 'node:fs';

const [src, out] = process.argv.slice(2);
const file = JSON.parse(fs.readFileSync(src, 'utf8'));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const CASE_LABEL = {W1: '顧客向けのお詫びと復旧の案内', W2: 'LP（紹介ページ）', W3: '設定画面のUI文言', W4: 'README', W5: 'プレスリリース', W6: '技術仕様（要求の節）の推敲', W7: '社内連絡への1節の追記'};
const pairs = file.pairs.map((p, i) => `
<section class="pair" id="${esc(p.id)}">
<h2>${i + 1}. 組 ${esc(p.id)}　<span class="kind">${esc(CASE_LABEL[p.case] ?? p.case)}</span></h2>
<p class="brief"><b>依頼：</b>${esc(p.brief)}</p>
${p.materials ? `<details><summary>材料（書き手に渡したfile）</summary><pre>${esc(p.materials)}</pre></details>` : ''}
<div class="sides">
<div class="side"><h3>A</h3><pre>${esc(p.a)}</pre></div>
<div class="side"><h3>B</h3><pre>${esc(p.b)}</pre></div>
</div>
<fieldset class="choice"><legend>どちらが良いか</legend>
${[['A', 'A'], ['B', 'B'], ['same', '同等'], ['skip', '判断しない']].map(([v, l]) => `<label><input type="radio" name="${esc(p.id)}" value="${v}"> ${l}</label>`).join('\n')}
</fieldset>
</section>`).join('\n');
const pids = file.pairs.map((p) => p.id);
const page = `<title>文章の盲検比較 1890</title>
<style>
:root{--bg:#fbfbfa;--fg:#1d1f21;--muted:#5b6066;--line:#d5d8db;--card:#f1f2f2;--accent:#2d5f8a;--ok:#2f7d4f}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#17191b;--fg:#e8eaec;--muted:#a3a8ad;--line:#3a3f44;--card:#212427;--accent:#8db8de;--ok:#7cc79a;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#17191b;--fg:#e8eaec;--muted:#a3a8ad;--line:#3a3f44;--card:#212427;--accent:#8db8de;--ok:#7cc79a;color-scheme:dark}
body{background:var(--bg);color:var(--fg);font:15px/1.7 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;margin:0;padding:0 16px}
main{max-width:1500px;margin:auto;padding-block:16px}
h1{font-size:1.5rem}h2{font-size:1.05rem;margin:0 0 6px}h3{margin:0 0 6px;font-size:1rem}.kind{color:var(--muted);font-weight:normal}
pre{white-space:pre-wrap;word-break:break-word;font:14px/1.75 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;margin:0}
details{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:8px 12px;margin:8px 0}
.pair{border:1px solid var(--line);border-radius:8px;padding:12px;margin:24px 0}.brief{margin:4px 0}
.sides{display:grid;grid-template-columns:1fr 1fr;gap:16px}.side{min-width:0;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:10px}
.choice{display:flex;flex-wrap:wrap;gap:18px;margin-top:10px;border:0;padding:0;font-size:16px}.choice legend{font-weight:600;margin-bottom:4px}.choice label{display:flex;gap:6px;align-items:center;cursor:pointer}
.bar{position:sticky;bottom:0;background:var(--card);border-top:1px solid var(--line);padding:10px 0;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
button{font:inherit;padding:6px 14px;border:1px solid var(--accent);background:var(--bg);color:var(--accent);border-radius:6px;cursor:pointer}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#status{color:var(--muted)}#status.ok{color:var(--ok)}textarea{width:100%;box-sizing:border-box;min-height:8em;font:13px ui-monospace,monospace;background:var(--card);color:var(--fg);border:1px solid var(--line)}
@media (max-width:760px){.sides{grid-template-columns:1fr}}
</style>
<main>
<h1>文章の盲検比較（#1890、21組）</h1>
<p>同じ依頼と材料から、2つの条件で書かれた文章を組にしています。どちらの条件かは伏せ、左右と順序は乱数で決めました。各組で、良いと思う方（A・B）、同等、または判断しないを選んでください。事実・意味の正確さ（材料に無いことを書いていないか、条件・否定・数値が保たれているか）と、読み手・媒体への適合、読みやすさ・自然さで比べてください。目安は1組2〜3分です。</p>
<p>選ぶたびに、このページの保存先へ自動で保存します。保存できない場合は、最後にJSONをコピーして渡してください。</p>
${pairs}
<h2>回答</h2>
<textarea id="out" readonly aria-label="回答のJSON"></textarea>
<div class="bar"><span id="left"></span><button id="save" type="button">今の選択を保存</button><button id="copy" type="button">JSONをコピー</button><span id="status" role="status"></span></div>
</main>
<script>
const PIDS=${JSON.stringify(pids).replace(/</g, '\\u003c')};
let db=null, saving=Promise.resolve();
function answers(){const a={};for(const p of PIDS){const r=document.querySelector('input[name="'+p+'"]:checked');if(r)a[p]=r.value;}return a;}
function result(){return {schema:'asc-1890-owner-answers/v1',recordedAt:new Date().toISOString(),answers:answers()};}
function status(t,ok){const s=document.getElementById('status');s.textContent=t;s.className=ok?'ok':'';}
function show(){const r=result();document.getElementById('out').value=JSON.stringify(r,null,1);const n=PIDS.length-Object.keys(r.answers).length;document.getElementById('left').textContent=n?('未選択 '+n+'組'):'全組を選択済み';}
function save(){if(!db){status('保存先に接続できません。JSONをコピーしてください。');return;}
  const r=result();saving=saving.then(()=>db.doc('answers/owner').set({recordedAt:r.recordedAt,answers:r.answers})).then(()=>status('保存しました（'+Object.keys(r.answers).length+'組）',true),(e)=>status('保存できませんでした（'+(e&&e.code||'error')+'）。JSONをコピーしてください。'));}
document.addEventListener('change',()=>{show();save();});
document.getElementById('save').onclick=save;
document.getElementById('copy').onclick=()=>{const t=document.getElementById('out');navigator.clipboard.writeText(t.value).then(()=>status('コピーしました',true),()=>{t.focus();t.select();status('選択しました。コピーしてください。');});};
show();
(async()=>{try{db=await (window.claude?.use?.('db'));}catch(e){db=null;}
  if(!db){status('保存先に接続できません。JSONをコピーしてください。');return;}
  const timer=setTimeout(()=>status('前回の保存を読み込めませんでした'),10000);
  try{const s=await db.doc('answers/owner').get();clearTimeout(timer);
    if(s.exists){const a=(s.data()||{}).answers||{};for(const [p,v] of Object.entries(a)){const el=[...document.querySelectorAll('input[name="'+p+'"]')].find((x)=>x.value===v);if(el)el.checked=true;}show();status('前回の保存を読み込みました（'+Object.keys(a).length+'組）',true);}
    else status('まだ保存はありません');}catch(e){clearTimeout(timer);status('前回の保存を読み込めませんでした');}})();
</script>
`;
fs.writeFileSync(out, page);
console.log(JSON.stringify({pairs: pids.length, bytes: Buffer.byteLength(page)}));
