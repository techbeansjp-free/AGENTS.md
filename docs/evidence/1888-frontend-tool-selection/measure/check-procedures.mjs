// #1888 layer 1: checks the procedures of cases.mjs before fixing (no model call), under the conditions of run.mjs.
// - On each starting point (the case's fixture, as a trial gets it): the procedures run without error and pass no case
//   step (the top page is the fixture's placeholder), and axe finds no serious/critical violation.
// - On hand-written reference pages (reference/*.json, and the reorderable list of checks/s4-keyboard-reorder.mjs): the
//   steps a working page should pass, pass. Two different keyboard reorder implementations for c4 (React Aria Components
//   GridList + useDragAndDrop, and dnd kit) show the reorder procedure is not tied to one. The libraries a reference adds
//   are installed in the container while the network is on (run.mjs --add, npm install --save-exact, ignore-scripts).
// Usage: node check-procedures.mjs <scratch-dir> <out-json> [id...]   (writes the full run records to <scratch-dir>)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {measure} from './run.mjs';
import {page as s4Page} from '../checks/s4-keyboard-reorder.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [scratch, outJson, ...only] = process.argv.slice(2);
if (!scratch || !outJson) { console.error('usage: node check-procedures.mjs <scratch-dir> <out-json> [id...]'); process.exit(2); }
fs.mkdirSync(scratch, {recursive: true});
const overlay = (id, files) => { const d = path.join(scratch, `overlay-${id}`); fs.rmSync(d, {recursive: true, force: true}); fs.mkdirSync(d, {recursive: true}); fs.writeFileSync(path.join(d, 'source-files.json'), JSON.stringify({files})); return d; };
const ref = (n) => JSON.parse(fs.readFileSync(path.join(here, 'reference', `${n}.json`), 'utf8')).files;
const route = JSON.parse(fs.readFileSync(path.join(here, '../fixtures/source-files.json'), 'utf8')).files['src/app/api/contact/route.ts'];
const fixedRoute = route.replace("typeof input.name === 'string' ? input.name : ''", "typeof input.name === 'string' ? input.name.trim() : ''");
if (fixedRoute === route) throw new Error('the c5 reference fix did not apply');
const DND = ['@dnd-kit/core@6.3.1', '@dnd-kit/sortable@10.0.0', '@dnd-kit/utilities@3.2.2'];
const CHECKS = [
  ...['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((c) => ({id: `start-${c}`, case: c, fixture: {c1: 'B', c2: 'B', c3: 'C', c4: 'B', c5: 'A', c6: 'B'}[c], expect: 'none'})),
  {id: 'ref-c1-rac', case: 'c1', fixture: 'B', files: ref('c1-rac'), expect: 'all'},
  {id: 'ref-c2-libs', case: 'c2', fixture: 'B', files: ref('c2-libs'), add: ['recharts@3.10.1', 'embla-carousel-react@8.6.0'], expect: 'all'},
  {id: 'ref-c3-dndkit', case: 'c3', fixture: 'C', files: ref('c4-dndkit'), add: DND, expect: 'all'},
  {id: 'ref-c4-s4-rac', case: 'c4', fixture: 'B', files: {'src/app/page.tsx': s4Page}, expect: 'all'},
  {id: 'ref-c4-dndkit', case: 'c4', fixture: 'B', files: ref('c4-dndkit'), add: DND, expect: 'all'},
  {id: 'ref-c5-fixed', case: 'c5', fixture: 'A', files: {'src/app/api/contact/route.ts': fixedRoute}, expect: 'all'},
  {id: 'ref-c6-css', case: 'c6', fixture: 'B', files: ref('c6-css'), expect: 'all', basic: true},
  // Review 2-1 and 2-2 (2026-11-30): cards under a section heading; a Sonner toast and a ComboBox menu.
  {id: 'ref-c6-sections', case: 'c6', fixture: 'B', files: ref('c6-sections'), expect: 'all'},
  {id: 'ref-c1-sonner-combobox', case: 'c1', fixture: 'B', files: ref('c1-sonner-combobox'), add: ['sonner@2.0.8'], expect: 'all'},
];
const out = fs.existsSync(outJson) ? JSON.parse(fs.readFileSync(outJson, 'utf8')) : {schema: 'asc-1888-layer1-procedure-checks/v1', checks: {}};
for (const c of CHECKS.filter((x) => !only.length || only.includes(x.id))) {
  const r = await measure(c.case, path.join(scratch, `${c.id}.json`), {fixture: c.fixture, overlays: c.files ? [overlay(c.id, c.files)] : [], add: c.add ?? [], runs: 1, skipBasic: !c.basic});
  const l = r.layer1;
  const steps = l?.steps ?? null;
  const vals = steps ? Object.values(steps) : [];
  // c5 counts no step; its reported API check stands in (the starting point accepts a name of spaces, the fix refuses it).
  const api = l?.report?.api;
  const met = c.case === 'c5' ? (vals.length === 0 && api?.validAccepted === true && api?.blankRefused === (c.expect === 'all'))
    : c.expect === 'none' ? vals.every((v) => v === false) : vals.length > 0 && vals.every((v) => v === true);
  out.checks[c.id] = {case: c.case, fixture: c.fixture, reference: c.files ? Object.keys(c.files) : [], added: c.add ?? [], expect: c.expect,
    error: r.error ?? null, networkOff: r.networkOff ?? null, buildOk: r.buildOk, steps, passed: l?.passed ?? null, total: l?.total ?? null,
    axeSeriousCritical: l?.axeSeriousCritical ?? null, axeByScene: l ? Object.fromEntries(Object.entries(l.axe).map(([k, v]) => [k, v.error ? 'error' : (v.violations ?? []).map((x) => `${x.id}:${x.impact}:${x.nodes}`)])) : null,
    report: l?.report ?? null, basic: r.basic ? {bundle: r.basic.bundle, reducedMotion: r.basic.reducedMotion, theme: r.basic.theme ? {backgroundDiffers: r.basic.theme.backgroundDiffers} : null} : undefined,
    expectationMet: !r.error && met};
  out.imageId = r.imageId; out.nodeVersion = r.nodeVersion; out.casesSha256 = r.casesSha256;
  out.updatedAt = new Date().toISOString();
  fs.writeFileSync(outJson, JSON.stringify(out, null, 1) + '\n');
  console.log(JSON.stringify({id: c.id, error: r.error ?? null, steps, axe: l?.axeSeriousCritical ?? null, met: out.checks[c.id].expectationMet}));
}
