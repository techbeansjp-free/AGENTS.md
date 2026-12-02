// Shared harness (#1964 Phase 3), browser side of measure-relay.mjs: runs in the evaluation image (asc-1807-tools:1,
// --network none, read-only, non-root). Opens one page of the trial's work/ (mounted read-only at /in) at each viewport in a new browser context,
// waits for load and document.fonts.ready, evaluates the request's expression (a function source, called with the
// request's arg) and writes every result or error. No judgement here.
// Usage (in the container): node /h/measure-relay-page.mjs /h/request.json /in/<page> /out/result.json
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import * as pw from '/opt/node_modules/playwright-core/index.mjs';

const [reqFile, page, outFile] = process.argv.slice(2);
const req = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
const browser = await pw.chromium.launch();
const results = [];
try {
  for (const v of req.viewports) {
    const ctx = await browser.newContext({viewport: {width: v.width, height: v.height}, deviceScaleFactor: v.dpr});
    try {
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(String(e.message ?? e)));
      await p.goto(pathToFileURL(page).href, {waitUntil: 'load', timeout: 60000});
      await p.evaluate(() => document.fonts.ready.then(() => true));
      const value = await p.evaluate(([src, arg]) => (0, eval)(`(${src})`)(arg), [req.expression, req.arg ?? null]);
      results.push({viewport: v, value, pageErrors: errors});
    } catch (e) {
      results.push({viewport: v, error: String(e.message ?? e).split('\n')[0].slice(0, 500)});
    } finally {
      await ctx.close();
    }
  }
} finally {
  const version = browser.version();
  await browser.close();
  fs.writeFileSync(outFile, JSON.stringify({browser: `chromium ${version}`, results}));
}
