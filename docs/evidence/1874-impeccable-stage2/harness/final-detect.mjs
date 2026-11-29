// #1874 stage 2 (PLAN.md 判定2, reference only): the same detect check as D's follow-up (../config/followup/
// detect-feedback.mjs, same binary, image, flags and the 19 objective rules) on the final screen of every counted slot of
// both conditions, from the pages directory of pages.mjs. Writes only counts (no finding text). Not used by any decision.
// Usage: ASC1874_DETECT_BIN=<binary> node final-detect.mjs <pages-dir> <scratch-dir> <out.json>    No model call.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PAGE} from '../config/followup/detect-feedback.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODULE = path.join(here, '../config/followup/detect-feedback.mjs');

export function summarizeFinal(rows) {
  const out = {};
  for (const r of rows) {
    const k = `${r.case}|${r.condition}`;
    const o = (out[k] ??= {case: r.case, condition: r.condition, slots: 0, failed: 0, withFindings: 0, findings: 0, byRule: {}});
    o.slots += 1;
    if (r.status === 'failed') { o.failed += 1; continue; }
    if (r.findings > 0) o.withFindings += 1;
    o.findings += r.findings;
    for (const [rule, n] of Object.entries(r.byRule ?? {})) o.byRule[rule] = (o.byRule[rule] ?? 0) + n;
  }
  return Object.values(out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [pages, scratch, outFile] = process.argv.slice(2).map((p) => path.resolve(p));
  const manifest = JSON.parse(fs.readFileSync(path.join(pages, 'manifest.json'), 'utf8'));
  const rows = [];
  for (const p of manifest.pages) {
    const {dir, html} = PAGE[p.case];
    const work = path.join(scratch, p.case, p.trial, 'work'), trial = path.join(scratch, p.case, p.trial, 'trial');
    fs.rmSync(path.join(scratch, p.case, p.trial), {recursive: true, force: true});
    fs.mkdirSync(path.join(work, dir), {recursive: true}); fs.mkdirSync(trial, {recursive: true});
    const src = path.join(pages, p.case, p.trial, 'original');
    for (const n of fs.readdirSync(src)) fs.copyFileSync(path.join(src, n), path.join(work, dir, n === 'index.html' ? html : n));
    const r = spawnSync(process.execPath, [MODULE, work, p.case, trial], {encoding: 'utf8', env: {PATH: process.env.PATH, HOME: process.env.HOME, ASC1874_DETECT_BIN: process.env.ASC1874_DETECT_BIN}});
    let o = null; try { o = JSON.parse(r.stdout); } catch { o = {status: 'failed', error: 'no JSON'}; }
    rows.push({case: p.case, slot: p.trial, condition: p.trial.split('-')[0], run: p.run, status: o.status, findings: o.findings ?? null, byRule: o.byRule ?? null, byEngine: o.byEngine ?? null, error: o.error ?? null});
    process.stdout.write(`${p.case} ${p.trial} ${o.status} ${o.findings ?? ''}\n`);
  }
  fs.writeFileSync(outFile, JSON.stringify({schema: 'asc-1874-final-detect/v1', note: 'Reference only (PLAN.md): the objective findings on the final screens; counts, no text.', rows, summary: summarizeFinal(rows)}, null, 1) + '\n');
}
