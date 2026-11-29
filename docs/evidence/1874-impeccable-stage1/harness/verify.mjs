// #1874 stage 1: measure the elements that detect reported, for the labelling rule of PLAN.md (visible, threshold,
// user-facing content). Runs inside asc-1807-tools:1 with --network none (playwright-core at /opt/node_modules).
// Usage (in container): node verify.mjs /checks.json /out
//   checks: [{key, file: "/in/.../index.html", width: "1440x900", selector, text?}] (text: keep the deepest elements whose text contains it)
// Writes /out/verify.json (computed values per element) and /out/<n>.png (clip around the element).
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

const [checksPath, outDir] = process.argv.slice(2);
const checks = JSON.parse(fs.readFileSync(checksPath, 'utf8'));
const browser = await chromium.launch({chromiumSandbox: false});
const results = [];
let n = 0;
for (const c of checks) {
  const [w, h] = c.width.split('x').map(Number);
  const ctx = await browser.newContext({viewport: {width: w, height: h}, colorScheme: 'light'});
  const page = await ctx.newPage();
  await page.route(/^(?!file:|data:|about:)/, (r) => r.abort());
  const rec = {key: c.key, width: c.width, selector: c.selector};
  try {
    await page.goto(`file://${c.file}`, {waitUntil: 'load', timeout: 30000});
    await page.waitForTimeout(300);
    rec.elements = await page.evaluate(([sel, txt]) => { const all = [...document.querySelectorAll(sel)].filter((el) => !txt || (el.textContent || '').includes(txt)); return all.filter((el) => !txt || !all.some((d) => d !== el && el.contains(d))).slice(0, 5).map((el) => {
      const s = getComputedStyle(el); const b = el.getBoundingClientRect();
      let hidden = false; for (let e = el; e; e = e.parentElement) if (e.getAttribute && e.getAttribute('aria-hidden') === 'true') hidden = true;
      const ownText = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join('').trim();
      return {tag: el.tagName.toLowerCase(), cls: el.className?.toString?.().slice(0, 60) ?? '', box: [b.x, b.y, b.width, b.height].map(Math.round),
        scrollW: el.scrollWidth, clientW: el.clientWidth, display: s.display, visibility: s.visibility, opacity: s.opacity, ariaHidden: hidden,
        fontSize: s.fontSize, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, textAlign: s.textAlign, textTransform: s.textTransform,
        color: s.color, bg: s.backgroundColor, padding: s.padding, overflow: s.overflow, fontFamily: s.fontFamily.slice(0, 60),
        text: (el.innerText || '').trim().slice(0, 120), textLen: (el.innerText || '').trim().length, ownTextLen: ownText.length,
        docW: document.documentElement.scrollWidth, viewW: innerWidth};
    }); }, [c.selector, c.text ?? null]);
    const first = rec.elements[0];
    const loc = c.text ? page.locator(c.selector, {hasText: c.text}).last() : page.locator(c.selector);
    if (first && first.box[2] > 0 && first.box[3] > 0) {
      const file = `${String(n++).padStart(3, '0')}.png`;
      await loc.first().scrollIntoViewIfNeeded().catch(() => {});
      const bb = await loc.first().boundingBox();
      if (bb) {
        const x = Math.max(0, bb.x - 40), y = Math.max(0, bb.y - 40);
        await page.screenshot({path: path.join(outDir, file), clip: {x, y, width: Math.min(w - x, bb.width + 80), height: Math.min(600, bb.height + 80)}});
        rec.png = file;
      }
    }
  } catch (e) { rec.error = String(e.message).slice(0, 300); }
  results.push(rec);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(results, null, 1));
console.log(`checked ${results.length}`);
