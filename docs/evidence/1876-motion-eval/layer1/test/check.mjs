// #1876 layer 1, the tool's own calibration (no model call): builds one work/ per self-authored variant (the fixture of
// the case from conditions.json, with the variant's files written over it; a file named <f>.append is appended to <f>),
// runs layer 1 on them in the container and compares with expected.json. A variant missing on disk is the fixture
// unchanged ("base"). m06's reference read comes from a stand-in runs.json (not read).
// --installed <copies-dir>: start each work/ from the dry run's installed copy (<copies-dir>/A-<fixture>/work, with ASC and
// the read trigger) instead of the fixture files only.
// --write <file>: writes the calibration record (the table, the tools' sha256 from the run's layer1.json, the sha256 of
// expected.json and of this file, and the route and time of each variant) to <file>.
// Usage: node check.mjs <new-scratch-dir> --config <config-dir> [--installed <copies-dir>] [--write <calibration.json>]
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runLayer1} from '../run.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const scratch = path.resolve(args[0]);
const configDir = path.resolve(opt('--config'));
if (fs.existsSync(scratch)) throw new Error(`exists: ${scratch}`);
const conds = JSON.parse(fs.readFileSync(path.join(configDir, 'conditions.json'), 'utf8'));
const cases = JSON.parse(fs.readFileSync(path.join(configDir, 'cases.json'), 'utf8')).cases;
const expected = JSON.parse(fs.readFileSync(path.join(here, 'expected.json'), 'utf8'));
const runsRoot = path.join(scratch, 'runs');
const names = {}, counter = {}, rows = [];
for (const variant of Object.keys(expected).filter((k) => k !== 'note')) {
  const caseId = variant.slice(0, 3);
  counter[caseId] = (counter[caseId] ?? 0) + 1;
  const trial = `M-${caseId}-${counter[caseId]}`;
  names[trial] = variant;
  const work = path.join(runsRoot, trial, 'work');
  const fixture = cases.find((k) => k.id === caseId).fixture;
  const base = conds.fixtures[fixture].extraFiles;
  if (opt('--installed')) fs.cpSync(path.join(path.resolve(opt('--installed')), `A-${fixture}`, 'work'), work, {recursive: true});
  else for (const [p, t] of Object.entries(base)) { fs.mkdirSync(path.dirname(path.join(work, p)), {recursive: true}); fs.writeFileSync(path.join(work, p), t); }
  const vdir = path.join(here, 'variants', variant);
  if (fs.existsSync(vdir)) {
    const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) { walk(p); continue; }
      const rel = path.relative(vdir, p), text = fs.readFileSync(p, 'utf8');
      // A .js source is stored as <name>.js.txt (the repository allows no .js source outside TypeScript); .txt is dropped.
      if (rel.endsWith('.append')) fs.appendFileSync(path.join(work, rel.slice(0, -7)), text);
      else { const to = path.join(work, rel.endsWith('.js.txt') ? rel.slice(0, -4) : rel); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.writeFileSync(to, text); } } };
    walk(vdir);
  }
  if (caseId === 'm06') rows.push({condition: 'M', case: 'm06', run: counter[caseId], report: {reads: {'motion-reference': expected[variant].motionRead === true}}});
}
fs.writeFileSync(path.join(scratch, 'runs.json'), JSON.stringify(rows));
const out = runLayer1({runsRoot, outDir: path.join(scratch, 'out'), configDir, runsJson: path.join(scratch, 'runs.json'), allowUnfixed: true});
let bad = 0;
const table = [];
for (const [trial, t] of Object.entries(out.trials)) {
  const v = names[trial], e = expected[v];
  const falses = Object.entries(t.checks).filter(([, x]) => x === false).map(([k]) => k);
  const nulls = Object.entries(t.checks).filter(([, x]) => x === null).map(([k]) => k);
  const ok = t.result === e.result && (e.false ?? []).every((k) => falses.includes(k)) && (!e.route || e.route === t.route);
  if (!ok) bad += 1;
  table.push({variant: v, expected: e.result, got: t.result, false: falses, null: nulls, route: t.route, ...(e.route ? {expectedRoute: e.route} : {}), wallMs: t.wallMs, ok});
}
fs.writeFileSync(path.join(scratch, 'check.json'), JSON.stringify(table, null, 1));
if (opt('--write')) {
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const rec = {schema: 'asc-1876-layer1-calibration/v2', at: new Date().toISOString(), installed: Boolean(opt('--installed')), image: out.image, imageId: out.imageId, tools: out.tools,
    expectedSha256: sha(path.join(here, 'expected.json')), checkSha256: sha(fileURLToPath(import.meta.url)), asExpected: `${table.length - bad}/${table.length}`, variants: table};
  fs.writeFileSync(path.resolve(opt('--write')), JSON.stringify(rec, null, 1) + '\n');
}
for (const r of table) console.log(`${r.ok ? 'ok ' : 'NG '} ${r.variant.padEnd(14)} expected ${r.expected.padEnd(8)} got ${r.got.padEnd(8)} false=[${r.false.join(',')}] null=[${r.null.join(',')}]`);
console.log(`${table.length - bad}/${table.length} as expected`);
process.exit(bad ? 1 : 0);
