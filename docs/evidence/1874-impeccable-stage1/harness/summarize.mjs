// #1874 stage 1: read the raw outputs of run.mjs and write a small summary (no raw findings text).
// Usage: node summarize.mjs <scratch-dir> <out.json>
// Units: one finding = page × rule × location (browser: selector, static: "L<line>"), per engine and width.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [scratch, outFile] = process.argv.slice(2).map((p) => path.resolve(p));
const OUT = path.join(scratch, 'out');
// 客 (objective) rules from ../1874-impeccable-survey/rules.md
export const OBJECTIVE = ['buried-raster', 'extreme-negative-tracking', 'broken-image', 'script-error', 'content-hidden-at-rest',
  'edge-flush-cards', 'text-occlusion', 'first-viewport-column-overflow', 'low-contrast', 'cramped-padding',
  'body-text-viewport-edge', 'tight-leading', 'skipped-heading', 'justified-text', 'tiny-text', 'undersized-ui-text',
  'all-caps-body', 'text-overflow', 'clipped-overflow-container'];
const {targets} = JSON.parse(fs.readFileSync(path.join(OUT, 'targets.json'), 'utf8'));
const runs = []; const findings = [];
for (const t of targets) {
  const d = path.join(OUT, t.id);
  const steps = fs.readFileSync(path.join(d, 'steps.txt'), 'utf8').trim().split('\n').map((l) => {
    const [name, exit, s, e] = l.split(' ');
    return {name, exit: Number(exit), seconds: Number((Number(e) - Number(s)).toFixed(2))};
  });
  for (const st of steps) {
    const raw = fs.readFileSync(path.join(d, st.name), 'utf8');
    const err = fs.readFileSync(path.join(d, `${st.name}.err`), 'utf8').trim();
    let parsed = null; let ok = true;
    try { parsed = JSON.parse(raw); } catch { ok = false; }
    const rec = {id: t.id, kind: t.kind, case: t.case ?? null, variant: t.variant ?? null, step: st.name, exit: st.exit, seconds: st.seconds, parsed: ok, stderr: err.slice(0, 200)};
    if (st.name.endsWith('.sarif') && ok) rec.executionSuccessful = parsed.runs?.[0]?.invocations?.[0]?.executionSuccessful ?? null;
    if (st.name.endsWith('.json') && ok) {
      rec.findings = parsed.length;
      const engine = st.name === 'static.json' ? 'static' : 'browser';
      const width = engine === 'browser' ? st.name.slice(2, -5) : null;
      for (const f of parsed) {
        findings.push({id: t.id, kind: t.kind, case: t.case ?? null, variant: t.variant ?? null, engine, width, rule: f.antipattern,
          category: f.category, severity: f.severity, objective: OBJECTIVE.includes(f.antipattern),
          loc: f.selector ?? `L${f.line}`, snippet: (f.snippet ?? '').slice(0, 160)});
      }
    }
    runs.push(rec);
  }
}
fs.writeFileSync(outFile, JSON.stringify({schema: 'asc-1874-stage1-raw-summary/v1', runs, findings}, null, 1));
console.log(`runs ${runs.length}, findings ${findings.length}, objective ${findings.filter((f) => f.objective).length}`);
