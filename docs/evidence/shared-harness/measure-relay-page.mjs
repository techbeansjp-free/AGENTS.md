// Shared harness (#1964 Phase 3), browser side of measure-relay.mjs: runs in the evaluation image (asc-1807-tools:1,
// --network none, read-only, non-root). Opens one page of the trial's work/ (mounted read-only at /in) at each viewport in a new browser context,
// waits for load and document.fonts.ready, evaluates the request's expression (a function source, called with the
// request's arg) and writes every result or error. No judgement here.
// Usage (in the container): node /h/measure-relay-page.mjs /h/request.json /in/<page> /out/result.json
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import * as pw from '/opt/node_modules/playwright-core/index.mjs';

const [reqFile, page, outFile] = process.argv.slice(2);
// Time limits (re-review M-A): 20 s per step (load, fonts, expression, close: at most 80 s per viewport); a viewport is
// started only while it can end within 150 s in all (under the relay's container limit of 180 s), so a page or an
// expression that does not finish gives an error per viewport instead of a killed container.
const STEP_MS = 20000, ALL_MS = 150000, t0 = Date.now();
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} did not finish within ${ms / 1000} s`)), ms).unref())]);
const req = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
const browser = await pw.chromium.launch();
const results = [];
try {
  for (const v of req.viewports) {
    if (Date.now() - t0 > ALL_MS - 4 * STEP_MS) { results.push({viewport: v, error: `not measured: the measurement took longer than ${ALL_MS / 1000} s in all`}); continue; }
    const ctx = await browser.newContext({viewport: {width: v.width, height: v.height}, deviceScaleFactor: v.dpr});
    try {
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(String(e.message ?? e)));
      await p.goto(pathToFileURL(page).href, {waitUntil: 'load', timeout: STEP_MS});
      await within(p.evaluate(() => document.fonts.ready.then(() => true)), STEP_MS, 'document.fonts.ready');
      const value = await within(p.evaluate(([src, arg]) => (0, eval)(`(${src})`)(arg), [req.expression, req.arg ?? null]), STEP_MS, 'the expression');
      results.push({viewport: v, value, pageErrors: errors});
    } catch (e) {
      results.push({viewport: v, error: String(e.message ?? e).split('\n')[0].slice(0, 500)});
    } finally {
      await within(ctx.close(), STEP_MS, 'closing the page').catch(() => {});
    }
  }
} finally {
  const version = browser.version();
  await within(browser.close(), STEP_MS, 'closing the browser').catch(() => {});
  fs.writeFileSync(outFile, JSON.stringify({browser: `chromium ${version}`, results}));
}
