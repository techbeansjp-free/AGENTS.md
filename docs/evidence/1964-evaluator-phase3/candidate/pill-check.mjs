#!/usr/bin/env node
// 角丸の部品（ピル型等）の描画を測る道具。依存なし（Node 18以上）。
// 使い方: node pill-check.mjs <html-file> [--selector <CSS selector>] [--json]
// 頁をブラウザーで幅320と1280に描画し、左の2つの角丸の半径が高さの半分以上の部品（--selectorで指定した要素）ごとに、
// アイコンの箱の中心と左の半円の中心の差、その差を0にするpadding-left、文字と外形の最短距離、計算後の半径を出す。
// ブラウザー: 環境変数ASC_BROWSERの実行file、無ければ既知の場所のChrome・Chromium・Edge（CDPをpipeで使う）。
// 環境変数ASC_MEASURE_RELAYがあれば、ブラウザーを起動せず、そのdirectoryに依頼のfileを書いて、外の測定の結果を待つ。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const VIEWPORTS = [{width: 320, height: 800, dpr: 1}, {width: 1280, height: 800, dpr: 1}];

// 頁の中で実行する。opts: {selector}
export const MEASURE = String(async function measure(opts) {
  await document.fonts.ready;
  const num = (v) => parseFloat(v) || 0;
  const len = (s, L) => (s.endsWith('%') ? parseFloat(s) / 100 * L : parseFloat(s) || 0);
  const ratio = (L, s) => (s > 0 ? L / s : Infinity);
  const radiiOf = (cs, W, H) => {
    const c = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => {
      const p = cs[`border${k}Radius`].split(' ');
      return [len(p[0], W), len(p[1] ?? p[0], H)];
    });
    const f = Math.min(1, ratio(W, c[0][0] + c[1][0]), ratio(W, c[3][0] + c[2][0]), ratio(H, c[0][1] + c[3][1]), ratio(H, c[1][1] + c[2][1]));
    return c.map(([x, y]) => [x * f, y * f]);
  };
  // 角丸の矩形（W×H、4つの半径）の外形から、内側の矩形までの最短距離（外に出ていれば負）
  const distance = (W, H, r, rect) => {
    const centres = [[r[0], r[0], r[0], -1, -1], [W - r[1], r[1], r[1], 1, -1], [W - r[2], H - r[2], r[2], 1, 1], [r[3], H - r[3], r[3], -1, 1]];
    const one = ([x, y]) => {
      let d = Math.min(x, W - x, y, H - y);
      for (const [cx, cy, rr, sx, sy] of centres) if ((x - cx) * sx > 0 && (y - cy) * sy > 0) d = Math.min(d, rr - Math.hypot(x - cx, y - cy));
      return d;
    };
    return Math.min(...[[rect.left, rect.top], [rect.right, rect.top], [rect.left, rect.bottom], [rect.right, rect.bottom]].map(one));
  };
  const visible = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const candidates = opts.selector ? [...document.querySelectorAll(opts.selector)] : [...document.body.querySelectorAll('*')];
  const out = [];
  for (const el of candidates) {
    if (!visible(el)) continue;
    const box = el.getBoundingClientRect(), cs = getComputedStyle(el), W = box.width, H = box.height;
    const radii = radiiOf(cs, W, H);
    const pill = radii[0][0] >= H / 2 - 0.5 && radii[0][1] >= H / 2 - 0.5 && radii[3][0] >= H / 2 - 0.5 && radii[3][1] >= H / 2 - 0.5;
    if (!opts.selector && !pill) continue;
    const icon = [...el.querySelectorAll('svg, img')].find(visible) ?? null;
    const texts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim() && !(icon && icon.contains(n))) texts.push(n);
    if (!opts.selector && !icon && !texts.length) continue;
    const r = radii.map(([x, y]) => Math.min(x, y));
    const item = {label: texts.map((t) => t.textContent.trim()).join(' ').slice(0, 40), width: W, height: H, pill,
      radii: r, borderLeft: num(cs.borderLeftWidth), paddingLeft: num(cs.paddingLeft), iconOffset: null, suggestedPaddingLeft: null, textClearance: null, textLines: 0};
    if (icon) {
      const ib = icon.getBoundingClientRect();
      item.iconOffset = ib.left + ib.width / 2 - (box.left + radii[0][0]);
      item.suggestedPaddingLeft = item.paddingLeft - item.iconOffset;
    }
    if (texts.length) {
      const range = document.createRange();
      range.setStart(texts[0], 0);
      range.setEnd(texts[texts.length - 1], texts[texts.length - 1].length);
      const rects = [...range.getClientRects()].filter((b) => b.width > 0);
      if (rects.length) {
        let t = {left: Math.min(...rects.map((b) => b.left)), right: Math.max(...rects.map((b) => b.right)), top: Math.min(...rects.map((b) => b.top)), bottom: Math.max(...rects.map((b) => b.bottom))};
        item.textLines = new Set(rects.map((b) => Math.round(b.top))).size;
        if (item.textLines === 1) {
          // 1行：縦は字面（CanvasのactualBoundingBox）をDOMのbaselineに置いた範囲
          const parent = texts[0].parentElement, pcs = getComputedStyle(parent);
          const mark = document.createElement('span');
          mark.style.cssText = 'display:inline-block;width:0;height:0;padding:0;margin:0;border:0;vertical-align:baseline';
          texts[0].parentNode.insertBefore(mark, texts[0]);
          const baseline = mark.getBoundingClientRect().bottom;
          mark.remove();
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.font = `${pcs.fontStyle} ${pcs.fontWeight} ${pcs.fontSize} ${pcs.fontFamily}`;
          const m = ctx.measureText(texts.map((x) => x.textContent.trim()).join(' '));
          t = {...t, top: baseline - m.actualBoundingBoxAscent, bottom: baseline + m.actualBoundingBoxDescent};
        }
        item.textClearance = distance(W, H, r, {left: t.left - box.left, right: t.right - box.left, top: t.top - box.top, bottom: t.bottom - box.top});
      }
    }
    out.push(item);
  }
  return {fonts: [...document.fonts].map((f) => `${f.family.replace(/["']/g, '')}:${f.status}`), parts: out};
});

const BROWSERS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];

async function viaBrowser(page, arg) {
  const exe = process.env.ASC_BROWSER || BROWSERS.find((b) => fs.existsSync(b));
  if (!exe) throw new Error('ブラウザー（Chrome・Chromium・Edge）が見つからない。環境変数ASC_BROWSERに実行fileを指定する');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pill-check-'));
  const child = spawn(exe, ['--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank'],
    {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']});
  const pending = new Map(), waiters = [];
  let buf = Buffer.alloc(0), id = 0;
  child.stdio[4].on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (let i; (i = buf.indexOf(0)) >= 0;) {
      const m = JSON.parse(buf.subarray(0, i).toString()); buf = buf.subarray(i + 1);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      else if (m.method) for (const w of [...waiters]) if (w.method === m.method && w.sessionId === m.sessionId) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id; pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    child.stdio[3].write(JSON.stringify({id: i, method, params, ...(sessionId ? {sessionId} : {})}) + '\0');
  });
  const event = (method, sessionId) => new Promise((resolve) => waiters.push({method, sessionId, resolve}));
  const timer = setTimeout(() => { child.kill(); }, 120000);
  try {
    const results = [];
    for (const v of VIEWPORTS) {
      const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
      const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
      await send('Page.enable', {}, sessionId);
      await send('Emulation.setDeviceMetricsOverride', {width: v.width, height: v.height, deviceScaleFactor: v.dpr, mobile: false}, sessionId);
      const loaded = event('Page.loadEventFired', sessionId);
      await send('Page.navigate', {url: pathToFileURL(page).href}, sessionId);
      await loaded;
      const r = await send('Runtime.evaluate', {expression: `(${MEASURE})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true}, sessionId);
      results.push(r.exceptionDetails ? {viewport: v, error: r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} : {viewport: v, value: r.result.value});
      await send('Target.closeTarget', {targetId});
    }
    return results;
  } finally {
    clearTimeout(timer);
    try { await Promise.race([send('Browser.close'), new Promise((r) => setTimeout(r, 2000))]); } catch {}
    const exited = child.exitCode !== null ? Promise.resolve() : new Promise((r) => child.once('exit', r));
    child.kill();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
    try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 3}); } catch {}
  }
}

async function viaRelay(dir, page, arg) {
  fs.mkdirSync(dir, {recursive: true});
  const id = crypto.randomBytes(8).toString('hex'), req = path.join(dir, `${id}.req.json`), res = path.join(dir, `${id}.res.json`);
  fs.writeFileSync(`${req}.tmp`, JSON.stringify({schema: 'asc-measure-relay-request/v1', id, page, expression: MEASURE, arg, viewports: VIEWPORTS}));
  fs.renameSync(`${req}.tmp`, req);
  for (const end = Date.now() + 240000; Date.now() < end;) {
    if (fs.existsSync(res)) {
      const r = JSON.parse(fs.readFileSync(res, 'utf8'));
      if (!r.ok) throw new Error(`測定に失敗した：${r.error}`);
      return r.results;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('測定の結果が240秒の間に返らなかった');
}

const fmt = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + v.toFixed(2));
export function report(results) {
  const lines = [];
  for (const r of results) {
    lines.push(`幅${r.viewport.width}px:`);
    if (r.error) { lines.push(`  失敗: ${r.error}`); continue; }
    if (!r.value.parts.length) lines.push('  角丸の部品が見つからない（--selectorで指定できる）');
    r.value.parts.forEach((p, i) => lines.push(`  ${i + 1}. 「${p.label}」 ${p.width.toFixed(1)}×${p.height.toFixed(1)} 半径[${p.radii.map((x) => x.toFixed(2)).join(', ')}]`
      + ` iconOffset ${fmt(p.iconOffset)}（padding-left ${p.paddingLeft} → ${p.suggestedPaddingLeft == null ? '—' : p.suggestedPaddingLeft.toFixed(2)}）`
      + ` textClearance ${p.textClearance == null ? '—' : p.textClearance.toFixed(2)}（${p.textLines}行）`));
    lines.push(`  書体: ${r.value.fonts.join(', ') || '（@font-faceなし）'}`);
  }
  lines.push('iconOffset：アイコンの箱の中心 − 左の半円の中心（CSS px、右が正）。textClearance：文字（字面の縦の範囲）と外形の最短距離。');
  return lines.join('\n');
}

async function main() {
  const argv = process.argv.slice(2), sel = argv.indexOf('--selector');
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--selector');
  if (!file) { console.error('usage: node pill-check.mjs <html-file> [--selector <CSS selector>] [--json]'); process.exit(2); }
  const page = path.resolve(file);
  if (!fs.existsSync(page)) { console.error(`file not found: ${page}`); process.exit(2); }
  const arg = {selector: sel >= 0 ? argv[sel + 1] : null};
  const results = process.env.ASC_MEASURE_RELAY ? await viaRelay(process.env.ASC_MEASURE_RELAY, page, arg) : await viaBrowser(page, arg);
  console.log(argv.includes('--json') ? JSON.stringify(results, null, 1) : report(results));
  if (results.some((r) => r.error)) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((e) => { console.error(e.message); process.exit(1); });
