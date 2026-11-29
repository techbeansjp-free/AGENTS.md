// Shared harness (#1891; browser side of svg-layer1.mjs, not a fixed module): renders SVG files in Chromium and records
// observations, no judgement (svg-check.mjs renderChecks judges). Runs only in the tool container (svg-layer1.mjs starts
// it with --network none, read-only, the files mounted read-only). Every request other than the file itself is aborted
// and recorded. For each file: the display size (the spec's displayWidth applied to the viewBox aspect; without a
// viewBox, the width/height attributes), screenshots at device scale 1 and 2, each again in a new browser context
// (re-rendering), one at scale 1 with every <text> hidden (the background under the text), and per element that holds
// text node of a <text> (in document order) the box of its range and the font size in CSS px at the display size,
// weight, computed fill/stroke/opacity, visibility and aria-hidden of its element. SMIL, CSS and Web Animations are held at
// time 0 (SMIL) or cancelled (CSS, Web Animations) for the screenshots and the measurement.
// Usage (in the container): node /opt/h/svg-render.mjs /out/targets.json /out   (or with --sheets, below)
//   targets: [{id, file: "/in/<n>.svg", displayWidth}]  ->  /out/<id>/{1,1-again,1-notext,2,2-again}.png, /out/observations.json
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

const HIDE_TEXT = 'text, text * { visibility: hidden !important; }';

async function sizeOf(page, displayWidth) {
  return page.evaluate((dw) => {
    const r = document.documentElement;
    if (!r || r.namespaceURI !== 'http://www.w3.org/2000/svg' || r.localName !== 'svg') return {error: `root is ${r ? r.localName : 'missing'} (not parsed as SVG)`};
    const vb = (r.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const num = (v) => (/^\s*[\d.]+\s*(px)?\s*$/.test(v || '') ? parseFloat(v) : null);
    const aw = num(r.getAttribute('width')), ah = num(r.getAttribute('height'));
    if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
      const w = dw || aw || vb[2];
      return {width: w, height: (w * vb[3]) / vb[2], viewBox: vb};
    }
    if (aw && ah) return {width: aw, height: ah, viewBox: null};
    return {error: 'no viewBox and no absolute width/height'};
  }, displayWidth ?? null);
}

async function renderOnce(browser, url, {scale, displayWidth, hideText = false, measure = false}, requests) {
  const ctx = await browser.newContext({viewport: {width: 800, height: 600}, deviceScaleFactor: scale});
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u === url) return route.continue();
    requests.add(u.slice(0, 200));
    return route.abort();
  });
  page.on('request', (r) => { const u = r.url(); if (u !== url && !u.startsWith('data:')) requests.add(u.slice(0, 200)); });
  try {
    await page.goto(url, {waitUntil: 'load', timeout: 20000});
    const size = await sizeOf(page, displayWidth);
    // a failure caused by the file (not an SVG document, no size) is the file's: kind "file"; any other is the tool's
    if (size.error) return {ok: false, error: size.error, kind: 'file'};
    const w = Math.ceil(size.width), h = Math.ceil(size.height);
    if (w < 1 || h < 1 || w > 8000 || h > 8000) return {ok: false, error: `display size ${w}x${h} out of range`, kind: 'file'};
    await page.setViewportSize({width: w, height: h});
    await page.evaluate(({W, H, hide, css}) => {
      const r = document.documentElement;
      r.setAttribute('width', String(W)); r.setAttribute('height', String(H));
      if (hide) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'style'); s.textContent = css; r.appendChild(s); }
    }, {W: size.width, H: size.height, hide: hideText, css: HIDE_TEXT});
    await page.evaluate(() => (document.fonts ? document.fonts.ready : null));
    // SMIL animations are held at their start (time 0); CSS and Web Animations are cancelled (the static style without
    // them: a paused CSS animation still renders differently from one context to the next, a cancelled one does not), so
    // every render and the text measured below show the same frame.
    // (after two frames, so the CSS animations exist; then two more frames so the held frame is painted)
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
    await page.evaluate(() => { const r = document.documentElement; if (r.pauseAnimations) { r.pauseAnimations(); r.setCurrentTime(0); }
      for (const a of document.getAnimations ? document.getAnimations() : []) { try { a.cancel(); } catch (e) { /* keep */ } } });
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))));
    // no animations: 'disabled' here: it would finish finite animations and restart infinite ones after the shot, while
    // they are already held or cancelled above (plan review r3 A3)
    const png = await page.screenshot({clip: {x: 0, y: 0, width: w, height: h}});
    let texts = null;
    // One run per text node inside a <text> (document order): its own text, the box of its range, the computed size and
    // paint of the element that holds it (a <text>, <tspan> or <textPath>), the whole <text>'s content and whether it is
    // inside an aria-hidden element below the root.
    if (measure) texts = await page.evaluate(() => {
      const out = [];
      for (const tx of document.querySelectorAll('text')) {
        if (tx.closest('defs, symbol, clipPath, mask, pattern, title, desc') || tx.parentElement?.closest('text')) continue;
        const walker = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const own = n.data.trim();
          if (!own) continue;
          const t = n.parentElement;
          const rg = document.createRange(); rg.selectNodeContents(n); const q = rg.getBoundingClientRect();
          const b = q.width > 0 && q.height > 0 ? q : t.getBoundingClientRect();
          const cs = getComputedStyle(t), m = t.getScreenCTM ? t.getScreenCTM() : null;
          const k = m ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 1;
          let opacity = 1, shown = cs.visibility === 'visible' && cs.display !== 'none';
          for (let e = t; e && e.nodeType === 1; e = e.parentElement) { const st = getComputedStyle(e); opacity *= Number(st.opacity); if (st.display === 'none') shown = false; }
          const h = t.closest('[aria-hidden="true"]');
          out.push({content: own.slice(0, 200), textContent: (tx.textContent || '').trim().slice(0, 200), ariaHidden: Boolean(h) && h !== document.documentElement, boxFrom: b === q ? 'text' : 'element',
            bbox: {x: b.x ?? b.left, y: b.y ?? b.top, w: b.width, h: b.height}, fontPx: parseFloat(cs.fontSize) * k,
            weight: cs.fontWeight, fill: cs.fill, stroke: cs.stroke, strokePx: parseFloat(cs.strokeWidth) * k, fillOpacity: Number(cs.fillOpacity), opacity, visible: shown && opacity > 0});
        }
      }
      return out;
    });
    return {ok: true, png, width: w, height: h, texts, pageErrors: errors};
  } catch (e) {
    return {ok: false, error: String(e).slice(0, 200), kind: 'tool'};
  } finally {
    await ctx.close();
  }
}

// Sheet mode (--sheets): each target is an HTML page {id, html: "/in/<id>.html", width} (svg-layer1.mjs sheetHtml: the
// files as <img> elements), screenshot as a full page at device scale 1 and 2 -> /out/<id>/sheet-1.png, sheet-2.png.
async function renderSheets(browser, targets, outDir) {
  const out = {};
  for (const t of targets) {
    const url = 'file://' + path.resolve(t.html);
    const requests = new Set();
    fs.mkdirSync(path.join(outDir, t.id), {recursive: true});
    out[t.id] = {};
    for (const scale of [1, 2]) {
      const ctx = await browser.newContext({viewport: {width: t.width, height: 400}, deviceScaleFactor: scale});
      await ctx.route('**/*', (route) => { const u = route.request().url(); if (u === url || u.startsWith('data:')) return route.continue(); requests.add(u.slice(0, 200)); return route.abort(); });
      const page = await ctx.newPage();
      try {
        await page.goto(url, {waitUntil: 'load', timeout: 20000});
        await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))));
        fs.writeFileSync(path.join(outDir, t.id, `sheet-${scale}.png`), await page.screenshot({fullPage: true, animations: 'disabled'}));
        out[t.id][scale] = {ok: true};
      } catch (e) { out[t.id][scale] = {ok: false, error: String(e).slice(0, 200)}; } finally { await ctx.close(); }
    }
    out[t.id].requests = [...requests];
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sheets = process.argv.includes('--sheets');
  const [targetsFile, outDir] = process.argv.slice(2).filter((a) => a !== '--sheets');
  const targets = JSON.parse(fs.readFileSync(targetsFile, 'utf8'));
  const browser = await chromium.launch({args: ['--disable-gpu', '--font-render-hinting=none']});
  if (sheets) {
    fs.writeFileSync(path.join(outDir, 'sheets.json'), JSON.stringify(await renderSheets(browser, targets, outDir), null, 1));
    await browser.close();
    process.exit(0);
  }
  const out = {};
  for (const t of targets) {
    const url = 'file://' + path.resolve(t.file);
    const requests = new Set();
    const dir = path.join(outDir, t.id);
    fs.mkdirSync(dir, {recursive: true});
    const o = {scales: {}, texts: null, pageErrors: []};
    const t0 = Date.now();
    for (const [name, opt] of [['1', {scale: 1, measure: true}], ['1-again', {scale: 1}], ['1-notext', {scale: 1, hideText: true}], ['2', {scale: 2}], ['2-again', {scale: 2}]]) {
      const r = await renderOnce(browser, url, {...opt, displayWidth: t.displayWidth}, requests);
      if (r.ok) fs.writeFileSync(path.join(dir, `${name}.png`), r.png);
      if (name === '1' || name === '2') o.scales[name] = {ok: r.ok, width: r.width ?? null, height: r.height ?? null, error: r.error ?? null, kind: r.kind ?? null};
      if (r.texts) o.texts = r.texts;
      if (r.pageErrors?.length) o.pageErrors.push(...r.pageErrors);
    }
    o.requests = [...requests];
    o.renderMs = Date.now() - t0;
    out[t.id] = o;
  }
  await browser.close();
  fs.writeFileSync(path.join(outDir, 'observations.json'), JSON.stringify(out, null, 1));
}
