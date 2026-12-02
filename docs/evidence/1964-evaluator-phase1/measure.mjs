// #1964 Phase 1, browser side (runs only in asc-1807-tools:1 with --network none; started by run.mjs). Observes, does
// not judge (judge.mjs judges on the host). For every engine x DPR x width x case x render (a new browser context each
// time) it records the DOM geometry of the pill, the icon box, the icon's SVG geometry (getBBox in viewBox units), the
// label's baseline / Canvas TextMetrics / font availability, the font faces' load status, Chromium's platform fonts (CDP),
// and four clipped screenshots: "pill" (icon and label hidden), "icon" (label hidden), "text" (icon hidden), "none"
// (the pill hidden). Masks are made on the host from the differences of these screenshots.
// Usage (in the container): node /h/measure.mjs /h/cases.json /in /out <font-file> <font-index>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as pw from '/opt/node_modules/playwright-core/index.mjs';

const [casesPath, inDir, outDir, fontFile, fontIndex] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const HIDE = 'html[data-asc-hide~=icon] [data-icon]{visibility:hidden!important}html[data-asc-hide~=text] [data-label],html[data-asc-hide~=text] [data-block]{visibility:hidden!important}html[data-asc-hide~=all] [data-pill]{visibility:hidden!important}';
const SHOTS = {pill: 'icon text', icon: 'text', text: 'icon', none: 'all'};

// ---- OpenType metrics of the required font (M10) ----
function fontMetrics(file, index) {
  const b = fs.readFileSync(file);
  let off = 0;
  if (b.toString('latin1', 0, 4) === 'ttcf') off = b.readUInt32BE(12 + 4 * index);
  const n = b.readUInt16BE(off + 4), t = {};
  for (let i = 0; i < n; i++) { const r = off + 12 + 16 * i; t[b.toString('latin1', r, r + 4)] = b.readUInt32BE(r + 8); }
  const upem = b.readUInt16BE(t.head + 18);
  const hhea = {asc: b.readInt16BE(t.hhea + 4), desc: -b.readInt16BE(t.hhea + 6), gap: b.readInt16BE(t.hhea + 8)};
  const o = t['OS/2'];
  const os2 = {fsSelection: b.readUInt16BE(o + 62), typoAsc: b.readInt16BE(o + 68), typoDesc: -b.readInt16BE(o + 70), typoGap: b.readInt16BE(o + 72),
    winAsc: b.readUInt16BE(o + 74), winDesc: b.readUInt16BE(o + 76)};
  let base = null;
  if (t.BASE) {
    const B = t.BASE, axis = B + b.readUInt16BE(B + 4); // horizontal axis
    const tagList = axis + b.readUInt16BE(axis), scriptList = axis + b.readUInt16BE(axis + 2);
    const tags = []; for (let i = 0; i < b.readUInt16BE(tagList); i++) tags.push(b.toString('latin1', tagList + 2 + 4 * i, tagList + 6 + 4 * i));
    const scripts = {};
    for (let i = 0; i < b.readUInt16BE(scriptList); i++) {
      const r = scriptList + 2 + 6 * i, tag = b.toString('latin1', r, r + 4), bs = scriptList + b.readUInt16BE(r + 4);
      const bvOff = b.readUInt16BE(bs); if (!bvOff) continue;
      const bv = bs + bvOff, cnt = b.readUInt16BE(bv + 2), coords = {};
      for (let k = 0; k < cnt; k++) { const c = bv + b.readUInt16BE(bv + 4 + 2 * k); coords[tags[k]] = b.readInt16BE(c + 2); }
      scripts[tag] = coords;
    }
    base = {tags, scripts};
  }
  return {file, index: Number(index), sha256: sha(b), upem, hhea, os2, base};
}

// ---- in-page observation (plain data only) ----
function observe(required) {
  const r = (e) => { const q = e.getBoundingClientRect(); return {left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height}; };
  const px = (v) => parseFloat(v);
  const out = {faces: [...document.fonts].map((f) => ({family: f.family.replace(/["']/g, ''), status: f.status}))};
  const canvas = document.createElement('canvas').getContext('2d');
  const probe = 'mmmmmmmmmmlli 保存する國';
  const avail = (fam) => { const w = (fb) => { canvas.font = `40px "${fam}", ${fb}`; return canvas.measureText(probe).width; };
    const wm = w('monospace'), ws = w('serif'); canvas.font = '40px monospace'; const m0 = canvas.measureText(probe).width; canvas.font = '40px serif'; const s0 = canvas.measureText(probe).width;
    return Math.abs(wm - ws) < 1e-6 && (Math.abs(wm - m0) > 1e-6 || Math.abs(ws - s0) > 1e-6); };
  out.fallbackDiffers = (() => { canvas.font = '40px monospace'; const a = canvas.measureText(probe).width; canvas.font = '40px serif'; return Math.abs(a - canvas.measureText(probe).width) > 1e-6; })();
  out.requiredAvailable = avail(required);
  const pill = document.querySelector('[data-pill]');
  if (pill) {
    const s = getComputedStyle(pill);
    out.pill = {rect: r(pill), offsetWidth: pill.offsetWidth, offsetHeight: pill.offsetHeight,
      radii: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map((v) => px(v.split(' ')[0])),
      border: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(px), paddingLeft: px(s.paddingLeft),
      bg: s.backgroundColor, bgImage: s.backgroundImage};
  }
  const icon = document.querySelector('[data-icon]');
  if (icon) {
    const shape = icon.querySelector('path,rect,circle,polygon,ellipse,line,polyline');
    const bb = icon.getBBox();
    const vb = icon.viewBox.baseVal;
    out.icon = {rect: r(icon), width: icon.width.baseVal.value, bbox: {x: bb.x, y: bb.y, width: bb.width, height: bb.height}, viewBox: vb ? [vb.x, vb.y, vb.width, vb.height] : null,
      fill: shape ? getComputedStyle(shape).fill : null};
  }
  const label = document.querySelector('[data-label]');
  if (label) {
    const s = getComputedStyle(label);
    const fams = s.fontFamily.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''));
    const mk = document.createElement('span'); mk.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    label.appendChild(mk); const baseline = mk.getBoundingClientRect().bottom; mk.remove();
    canvas.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const tm = canvas.measureText(label.textContent);
    out.label = {rect: r(label), color: s.color, fontSize: px(s.fontSize), families: fams, firstAvailable: fams.find((f) => avail(f)) ?? null,
      baseline, canvas: {ascent: tm.actualBoundingBoxAscent, descent: tm.actualBoundingBoxDescent, left: tm.actualBoundingBoxLeft, right: tm.actualBoundingBoxRight}};
  }
  const block = document.querySelector('[data-block]');
  if (block) out.block = {rect: r(block), color: getComputedStyle(block).backgroundColor};
  const metric = document.querySelector('[data-metric]');
  if (metric) {
    const mk = document.createElement('span'); mk.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    metric.appendChild(mk); const baseline = mk.getBoundingClientRect().bottom; mk.remove();
    out.metric = {rect: r(metric), baseline, fontSize: px(getComputedStyle(metric).fontSize)};
  }
  return out;
}

async function one(browser, engine, c, dpr, width, render, shotDir) {
  const file = path.join(inDir, `${c.id}.html`);
  const ctx = await browser.newContext({viewport: {width, height: spec.runs.height}, deviceScaleFactor: dpr, reducedMotion: 'reduce'});
  const rec = {case: c.id, engine, dpr, width, render, external: [], pageErrors: []};
  try {
    await ctx.route('**/*', (rt) => { const u = new URL(rt.request().url());
      if (u.protocol === 'file:' && decodeURIComponent(u.pathname).startsWith(inDir + '/')) return rt.continue();
      rec.external.push(u.href.slice(0, 200)); return rt.abort('blockedbyclient'); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => rec.pageErrors.push(String(e).slice(0, 200)));
    await page.goto('file://' + file, {waitUntil: 'load', timeout: 20000});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(150);
    rec.devicePixelRatio = await page.evaluate(() => devicePixelRatio);
    rec.obs = await page.evaluate(observe, spec.required.font);
    if (engine === 'chromium' && rec.obs.label) {
      const cdp = await ctx.newCDPSession(page);
      const {root} = await cdp.send('DOM.getDocument', {depth: -1});
      const {nodeId} = await cdp.send('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-label]'});
      await cdp.send('CSS.enable');
      const tn = (await cdp.send('DOM.describeNode', {nodeId, depth: 1})).node.children?.find((n) => n.nodeType === 3);
      rec.platformFonts = (await cdp.send('CSS.getPlatformFontsForNode', {nodeId: tn ? (await cdp.send('DOM.pushNodesByBackendIdsToFrontend', {backendNodeIds: [tn.backendNodeId]})).nodeIds[0] : nodeId})).fonts;
    }
    const p = rec.obs.pill?.rect;
    if (p) {
      const x0 = Math.max(0, Math.floor(p.left) - 6), y0 = Math.max(0, Math.floor(p.top) - 6);
      rec.clip = {x: x0, y: y0, width: Math.ceil(p.right) + 6 - x0, height: Math.ceil(p.bottom) + 6 - y0};
      await page.addStyleTag({content: HIDE});
      rec.shots = {};
      for (const [name, hide] of Object.entries(SHOTS)) {
        await page.evaluate((h) => document.documentElement.setAttribute('data-asc-hide', h), hide);
        const buf = await page.screenshot({clip: rec.clip, animations: 'disabled', caret: 'hide'});
        const f = `${c.id}.${engine}.d${dpr}.w${width}.r${render}.${name}.png`;
        fs.writeFileSync(path.join(shotDir, f), buf);
        rec.shots[name] = {file: f, sha256: sha(buf)};
      }
    }
  } catch (e) { rec.error = String(e).slice(0, 300); }
  await ctx.close();
  return rec;
}

const shotDir = path.join(outDir, 'shots');
fs.mkdirSync(shotDir, {recursive: true});
const inputs = Object.fromEntries(fs.readdirSync(inDir).sort().map((f) => [f, sha(fs.readFileSync(path.join(inDir, f)))]));
const raw = {schema: 'asc-1964-phase1-raw/v1', startedAt: new Date().toISOString(), node: process.version, inputs,
  casesSha256: sha(fs.readFileSync(casesPath)),
  // the evaluator that ran in the container (E15: judge.mjs compares these with manifest.json)
  evaluator: Object.fromEntries(['measure.mjs', 'run.mjs'].map((f) => [f, sha(fs.readFileSync(path.join(path.dirname(casesPath), f)))])), font: fontMetrics(fontFile, fontIndex), browsers: {}, records: []};
for (const engine of spec.runs.engines) {
  let browser;
  try { browser = await pw[engine].launch(); raw.browsers[engine] = browser.version(); }
  catch (e) { raw.browsers[engine] = {error: String(e).slice(0, 300)}; continue; }
  for (const dpr of spec.runs.dprs) for (const width of spec.runs.widths) for (const c of spec.cases)
    for (let render = 0; render < spec.runs.renders; render++) raw.records.push(await one(browser, engine, c, dpr, width, render, shotDir));
  await browser.close();
}
raw.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(outDir, 'raw.json'), JSON.stringify(raw));
console.error(`records ${raw.records.length}`);
