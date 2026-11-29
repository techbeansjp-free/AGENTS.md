// #1876 layer 3, host side: records the videos (record.mjs in the #1807 tool container, one container per trial) and
// builds one local HTML page on which the owner compares, blind, the M and A trial of the same case and rep (m01-m05;
// m06 has no screen). Each pair shows the request and two videos named only 左/右 in a random order with a random pair
// id; the page has 左 / 右 / 同等 / 判断しない per pair and the choices as JSON to copy or download. The key (which side is
// M) is written to a separate file to keep away from the owner until the choices are recorded. No model call, no owner
// judgement is made here.
// Usage: node build.mjs <runs-root> <new-out-dir> --seed <text> --config <config-dir>
//   -> <out>/owner-page.html, <out>/owner-key.json, <out>/videos/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {IMAGE, IMAGE_ID} from '../layer1/run.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const rng = (seed) => { let h = crypto.createHash('sha256').update(seed).digest(); let i = 0;
  return () => { if (i + 4 > h.length) { h = crypto.createHash('sha256').update(h).digest(); i = 0; } const v = h.readUInt32BE(i); i += 4; return v / 2 ** 32; }; };
const shuffle = (a, r) => { const b = [...a]; for (let i = b.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

function record(runsRoot, out, trial, caseId) {
  const dir = path.join(out, 'rec', trial); fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'targets.json'), JSON.stringify([{trial, case: caseId, work: `/runs/${trial}/work`}]));
  const id = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
  if (id !== IMAGE_ID) throw new Error(`refused: ${IMAGE} is ${id}, expected ${IMAGE_ID}`);
  const r = spawnSync('docker', ['run', '--rm', '--init', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g', '--memory', '3g', '--cpus', '2',
    '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', 'asc.issue=1876',
    '-v', `${runsRoot}:/runs:ro`, '-v', `${here}:/opt/l3:ro`, '-v', `${dir}:/out`, '-e', 'HOME=/tmp', IMAGE, 'node', '/opt/l3/record.mjs', '/out/targets.json', '/out'],
  {encoding: 'utf8', timeout: 3 * 60 * 1000, killSignal: 'SIGKILL'});
  const f = path.join(dir, `${trial}.webm`);
  return fs.existsSync(f) && !fs.lstatSync(f).isSymbolicLink() ? f : null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1]; };
  const [runsArg, outArg] = a, seed = opt('--seed'), cfg = path.resolve(opt('--config') ?? '');
  if (!runsArg || !outArg || !seed || !opt('--config')) { console.error('usage: node build.mjs <runs-root> <new-out-dir> --seed <text> --config <dir>'); process.exit(2); }
  const runsRoot = path.resolve(runsArg), out = path.resolve(outArg);
  if (fs.existsSync(out)) throw new Error(`exists: ${out}`);
  fs.mkdirSync(path.join(out, 'videos'), {recursive: true});
  const cases = JSON.parse(fs.readFileSync(path.join(cfg, 'cases.json'), 'utf8')).cases;
  const r = rng(seed);
  const pairs = [];
  for (const k of cases.filter((c) => c.id !== 'm06')) for (let rep = 1; rep <= 3; rep += 1) {
    const M = `M-${k.id}-${rep}`, A = `A-${k.id}-${rep}`;
    if (![M, A].every((t) => fs.existsSync(path.join(runsRoot, t, 'work')))) continue;
    const vm = record(runsRoot, out, M, k.id), va = record(runsRoot, out, A, k.id);
    pairs.push({case: k.id, rep, prompt: k.prompt, M, A, vm, va});
    console.error(`pair ${k.id}-${rep}: M ${vm ? 'ok' : 'none'} A ${va ? 'ok' : 'none'}`);
  }
  const key = {schema: 'asc-1876-owner-key/v1', seed, pairs: {}};
  const items = shuffle(pairs, r).map((p, i) => {
    const pid = 'p' + crypto.createHash('sha256').update(seed + p.M).digest('hex').slice(0, 6), mLeft = r() < 0.5;
    const name = (t) => (t ? (() => { const v = 'v' + crypto.createHash('sha256').update(seed + t).digest('hex').slice(0, 8) + '.webm'; fs.copyFileSync(t, path.join(out, 'videos', v)); return v; })() : null);
    const left = name(mLeft ? p.vm : p.va), right = name(mLeft ? p.va : p.vm);
    key.pairs[pid] = {case: p.case, rep: p.rep, left: mLeft ? p.M : p.A, right: mLeft ? p.A : p.M};
    return {pid, n: i + 1, prompt: p.prompt, left, right};
  });
  const vid = (v, s) => (v ? `<figure><figcaption>${s}</figcaption><video src="videos/${v}" controls loop muted playsinline></video></figure>` : `<figure><figcaption>${s}</figcaption><p>（画面が無い・録画できない）</p></figure>`);
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>動きの盲検比較</title><style>
:root{--bg:#fff;--fg:#1b1b1b;--line:#ccc;--card:#f6f6f6}@media (prefers-color-scheme:dark){:root{--bg:#161616;--fg:#eee;--line:#444;--card:#222}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,sans-serif}main{max-width:1700px;margin:auto;padding:16px}
section{border:1px solid var(--line);border-radius:8px;padding:12px;margin:16px 0;background:var(--card)}.row{display:flex;gap:12px;flex-wrap:wrap}
figure{margin:0;flex:1 1 380px}video{width:100%;border:1px solid var(--line)}details{margin:6px 0}label{margin-right:14px}textarea{width:100%;height:160px}
</style></head><body><main><h1>動きの盲検比較（#1876）</h1>
<p>同じ依頼に対する2つの生成物の、操作の録画（動きを減らす設定は無し）です。どちらの条件かは伏せています。各組で、動き（目的に合うか、分かりやすいか、邪魔にならないか）として良い方を選んでください。差が無ければ「同等」、判断できなければ「判断しない」。</p>
${items.map((it) => `<section><h2>組 ${it.n}（${it.pid}）</h2><details><summary>依頼</summary><p>${esc(it.prompt)}</p></details>
<div class="row">${vid(it.left, '左')}${vid(it.right, '右')}</div>
<p>${['左', '右', '同等', '判断しない'].map((c) => `<label><input type="radio" name="${it.pid}" value="${c}"> ${c}</label>`).join('')}</p></section>`).join('\n')}
<h2>回答</h2><p><button id="show" type="button">回答をJSONで表示</button> <button id="dl" type="button">fileとして保存</button></p><textarea id="out" readonly></textarea>
<script>const ids=${JSON.stringify(items.map((i) => i.pid))};const get=()=>JSON.stringify({schema:'asc-1876-owner-answers/v1',answers:Object.fromEntries(ids.map(p=>[p,(document.querySelector('input[name="'+p+'"]:checked')||{}).value||null]))},null,1);
document.getElementById('show').onclick=()=>{document.getElementById('out').value=get()};document.getElementById('dl').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([get()],{type:'application/json'}));a.download='owner-answers-1876.json';a.click()};</script>
</main></body></html>`;
  fs.writeFileSync(path.join(out, 'owner-page.html'), html);
  fs.writeFileSync(path.join(out, 'owner-key.json'), JSON.stringify(key, null, 1) + '\n');
  console.log(JSON.stringify({pairs: items.length, out}));
}
