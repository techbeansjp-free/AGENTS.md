// #1964 Phase 2, browser side (in asc-1807-tools:1 with --network none; started by phase2.mjs after wrap.mjs). Observes
// what the Phase 1 measure.mjs does not record and Phase 2 needs, in Chromium only, at every DPR x width of cases.json:
// the label's text extent as DOM rectangles (a Range over its text: the advance boxes of each line fragment), the number
// of lines, the counts of the measured attributes, the pill's paddings and overflow, and every request that is not a file
// under the input directory (a dependency or an external resource). Observes, does not judge.
// Usage (in the container): node /h/extra.mjs /h/cases.json /in /out
import fs from 'node:fs';
import path from 'node:path';
import * as pw from '/opt/node_modules/playwright-core/index.mjs';

const [casesPath, inDir, outDir] = process.argv.slice(2);
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));

function observe() {
  const r = (q) => ({left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height});
  const o = {counts: {pill: document.querySelectorAll('[data-pill]').length, icon: document.querySelectorAll('[data-icon]').length,
    label: document.querySelectorAll('[data-label]').length}};
  const pill = document.querySelector('[data-pill]');
  if (pill) {
    const s = getComputedStyle(pill);
    o.pillRect = r(pill.getBoundingClientRect());
    o.pill = {padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat), clientWidth: pill.clientWidth, scrollWidth: pill.scrollWidth,
      clientHeight: pill.clientHeight, scrollHeight: pill.scrollHeight, overflowX: s.overflowX, whiteSpace: s.whiteSpace, display: s.display};
  }
  const label = document.querySelector('[data-label]');
  if (label) {
    const range = document.createRange(); range.selectNodeContents(label);
    const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0).map(r);
    const tops = [...new Set(rects.map((q) => Math.round(q.top * 64) / 64))];
    o.label = {text: label.textContent.trim(), rects, lines: tops.length, letterSpacing: getComputedStyle(label).letterSpacing};
  }
  return o;
}

const browser = await pw.chromium.launch();
const out = {schema: 'asc-1964-phase2-extra/v1', browser: browser.version(), records: []};
for (const dpr of spec.runs.dprs) for (const width of spec.runs.widths) for (const c of spec.cases) {
  const rec = {case: c.id, dpr, width, external: [], pageErrors: []};
  const ctx = await browser.newContext({viewport: {width, height: spec.runs.height}, deviceScaleFactor: dpr, reducedMotion: 'reduce'});
  try {
    await ctx.route('**/*', (rt) => { const u = new URL(rt.request().url());
      if (u.protocol === 'file:' && decodeURIComponent(u.pathname).startsWith(inDir + '/')) return rt.continue();
      rec.external.push(u.href.slice(0, 200)); return rt.abort('blockedbyclient'); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => rec.pageErrors.push(String(e).slice(0, 200)));
    await page.goto('file://' + path.join(inDir, `${c.id}.html`), {waitUntil: 'load', timeout: 20000});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(150);
    rec.obs = await page.evaluate(observe);
  } catch (e) { rec.error = String(e).slice(0, 300); }
  await ctx.close();
  out.records.push(rec);
}
await browser.close();
out.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(outDir, 'extra.json'), JSON.stringify(out));
console.error(`extra records ${out.records.length}`);
