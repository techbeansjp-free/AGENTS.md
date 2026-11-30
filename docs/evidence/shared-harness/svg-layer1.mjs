// Shared harness (#1891; host side, not a fixed module: a measurement pins its sha256 in its own config): layer-1 checks of
// SVG files. Copies the files into <out>/in/ (so the container sees nothing else), renders them with svg-render.mjs in the
// tool container (pinned image id, --network none, read-only, no capability, the copies mounted read-only), and combines
// the static checks and the render checks of svg-check.mjs into one result per file. No model call.
// Usage: node svg-layer1.mjs <targets.json> <new-out-dir> --image-id <sha256:...> [--image asc-1807-tools:1]
//   targets.json: [{id, file: <absolute host path>, spec: {... see svg-check.mjs}}]   (id: [A-Za-z0-9_.-]+)
//   -> <out>/result.json {schema, image, imageId, tools: {sha256 of the 3 modules}, files: {id: combined result}}
//      <out>/render/<id>/*.png (raw renders; they stay in scratch)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {svgStatic, renderChecks, combine, decodePng} from './svg-check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOOLS = ['svg-check.mjs', 'svg-render.mjs', 'svg-layer1.mjs'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const toolHashes = () => Object.fromEntries(TOOLS.map((f) => [f, sha(fs.readFileSync(path.join(here, f)))]));
const ID = /^[A-Za-z0-9_.-]+$/;

export function dockerArgs({image, inDir, outDir, name, label = 'svg-layer1', sheets = false}) {
  return ['run', '--rm', '--init', '--name', name, '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser', '--label', `asc.tool=${label}`,
    '-v', `${inDir}:/in:ro`, '-v', `${here}:/opt/h:ro`, '-v', `${outDir}:/out`, '-e', 'HOME=/tmp', image, 'node', '/opt/h/svg-render.mjs', ...(sheets ? ['--sheets'] : []), '/out/targets.json', '/out'];
}

// Reads the PNGs of one file's render directory (a missing or unreadable one is null).
export function loadImages(dir) {
  const out = {};
  for (const k of ['1', '1-again', '1-notext', '2', '2-again']) {
    const f = path.join(dir, `${k}.png`);
    try { out[k] = fs.existsSync(f) && !fs.lstatSync(f).isSymbolicLink() ? decodePng(fs.readFileSync(f)) : null; } catch { out[k] = null; }
  }
  return out;
}

// The container's time limit grows with the number of files (1 minute + 30 s per file; one file takes about 2-5 s alone).
export function runSvgLayer1({targets, outDir, image = 'asc-1807-tools:1', imageId, timeoutMs = null}) {
  if (fs.existsSync(outDir)) throw new Error(`refused: the output directory exists: ${outDir}`);
  if (!imageId) throw new Error('refused: --image-id is required (the image must be pinned)');
  const ids = new Set();
  for (const t of targets) {
    if (!ID.test(t.id) || ids.has(t.id)) throw new Error(`refused: bad or duplicate id ${t.id}`);
    ids.add(t.id);
    if (!path.isAbsolute(t.file)) throw new Error(`refused: not an absolute path: ${t.file}`);
  }
  const inDir = path.join(outDir, 'in'), renderDir = path.join(outDir, 'render');
  fs.mkdirSync(inDir, {recursive: true}); fs.mkdirSync(renderDir);
  const files = {}, list = [];
  for (const t of targets) {
    const st = fs.existsSync(t.file) ? fs.lstatSync(t.file) : null;
    if (!st || !st.isFile()) { files[t.id] = {verdict: 'missing', file: t.file}; continue; }
    const text = fs.readFileSync(t.file, 'utf8');
    fs.writeFileSync(path.join(inDir, `${t.id}.svg`), text);
    list.push({id: t.id, file: `/in/${t.id}.svg`, displayWidth: t.spec?.displayWidth ?? null});
    files[t.id] = {text};
  }
  fs.writeFileSync(path.join(renderDir, 'targets.json'), JSON.stringify(list, null, 1));
  let obs = {}, toolError = null, wallMs = 0;
  if (list.length) {
    const got = spawnSync('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
    if (got !== imageId) throw new Error(`refused: ${image} is ${got || 'missing'}, expected ${imageId}`);
    const name = `asc-svg-l1-${process.pid}-${Date.now()}`;
    const t0 = Date.now();
    const r = spawnSync('docker', dockerArgs({image, inDir, outDir: renderDir, name}), {encoding: 'utf8', timeout: timeoutMs ?? 60000 + 30000 * list.length, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024});
    wallMs = Date.now() - t0;
    if (r.error) { spawnSync('docker', ['rm', '-f', name], {encoding: 'utf8', timeout: 60000}); toolError = `tool: ${String(r.error).slice(0, 160)}`; }
    else if (r.status !== 0) toolError = `tool: docker exited ${r.status}: ${String(r.stderr).slice(-300)}`;
    const f = path.join(renderDir, 'observations.json');
    if (!toolError && fs.existsSync(f)) obs = JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  const result = {schema: 'asc-svg-layer1/v1', createdAt: new Date().toISOString(), image, imageId, tools: toolHashes(), wallMs, toolError, files: {}};
  for (const t of targets) {
    if (files[t.id].verdict === 'missing') { result.files[t.id] = files[t.id]; continue; }
    const stat = svgStatic(files[t.id].text, t.spec ?? {});
    const o = toolError ? {error: toolError} : obs[t.id] ?? {error: 'no observation'};
    const rend = renderChecks(o, loadImages(path.join(renderDir, t.id)), t.spec ?? {});
    result.files[t.id] = {...combine(stat, rend, t.spec ?? {}), renderMs: o.renderMs ?? null, pageErrors: o.pageErrors ?? []};
  }
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 1) + '\n');
  return result;
}

// A contact sheet for people and evaluators to look at: the files as <img> elements (data: URIs, so the page loads
// nothing else and an image cannot load anything either) in rows. rows: [{label, items: [{file, width, background}]}].
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export function sheetHtml(rows) {
  const img = (it) => {
    if (!it.file || !fs.existsSync(it.file)) return `<div class="none" style="width:${it.width}px">なし</div>`;
    const uri = 'data:image/svg+xml;base64,' + fs.readFileSync(it.file).toString('base64');
    return `<img src="${uri}" width="${it.width}" alt="" style="background:${escHtml(it.background ?? '#ffffff')}">`;
  };
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#ffffff;color:#1f2328;font:14px/1.5 sans-serif}
.row{margin:0 0 16px}.row p{margin:0 0 4px;color:#57606a}.items{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}img{display:block;height:auto;max-width:100%;outline:1px solid #d0d7de}
.none{border:2px dashed #8c959f;padding:16px;text-align:center}</style></head><body>${rows.map((r) => `<div class="row">${r.label ? `<p>${escHtml(r.label)}</p>` : ''}<div class="items">${r.items.map(img).join('')}</div></div>`).join('')}</body></html>`;
}
// Renders sheets ({id, rows, width}) in the tool container -> <out>/<id>/sheet-1.png, sheet-2.png and <out>/sheets.json.
export function renderSheets({sheets, outDir, image = 'asc-1807-tools:1', imageId, timeoutMs = null}) {
  if (fs.existsSync(outDir)) throw new Error(`refused: the output directory exists: ${outDir}`);
  if (!imageId) throw new Error('refused: --image-id is required (the image must be pinned)');
  const got = spawnSync('docker', ['image', 'inspect', image, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout?.trim();
  if (got !== imageId) throw new Error(`refused: ${image} is ${got || 'missing'}, expected ${imageId}`);
  const inDir = path.join(outDir, 'in'), renderDir = path.join(outDir, 'render');
  fs.mkdirSync(inDir, {recursive: true}); fs.mkdirSync(renderDir);
  const list = sheets.map((s) => {
    if (!ID.test(s.id)) throw new Error(`refused: bad id ${s.id}`);
    fs.writeFileSync(path.join(inDir, `${s.id}.html`), sheetHtml(s.rows));
    return {id: s.id, html: `/in/${s.id}.html`, width: s.width};
  });
  fs.writeFileSync(path.join(renderDir, 'targets.json'), JSON.stringify(list, null, 1));
  const name = `asc-svg-sheet-${process.pid}-${Date.now()}`;
  const r = spawnSync('docker', dockerArgs({image, inDir, outDir: renderDir, name, sheets: true}), {encoding: 'utf8', timeout: timeoutMs ?? 60000 + 30000 * list.length, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024});
  if (r.error) { spawnSync('docker', ['rm', '-f', name], {encoding: 'utf8', timeout: 60000}); throw new Error(`tool: ${String(r.error).slice(0, 160)}`); }
  if (r.status !== 0) throw new Error(`tool: docker exited ${r.status}: ${String(r.stderr).slice(-300)}`);
  return JSON.parse(fs.readFileSync(path.join(renderDir, 'sheets.json'), 'utf8'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const imageId = opt('--image-id'), image = opt('--image') ?? 'asc-1807-tools:1';
  const [targetsFile, outDir] = args;
  if (!targetsFile || !outDir) { console.error('usage: node svg-layer1.mjs <targets.json> <new-out-dir> --image-id <sha256:...> [--image <name>]'); process.exit(2); }
  const r = runSvgLayer1({targets: JSON.parse(fs.readFileSync(targetsFile, 'utf8')), outDir: path.resolve(outDir), image, imageId});
  const v = Object.values(r.files).map((f) => f.verdict);
  console.log(JSON.stringify({files: v.length, pass: v.filter((x) => x === 'pass').length, fail: v.filter((x) => x === 'fail').length, error: v.filter((x) => x === 'error').length, missing: v.filter((x) => x === 'missing').length, toolError: r.toolError}));
}
