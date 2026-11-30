// #1890 layers 2-3: the input of blind-pairs.mjs from the counted trials (runs.json) and their written files in the raw runs
// root. One item per case and pair rep (a counted replacement stands for the rep it replaces, as decide.mjs); the texts are
// the trial's output file (cases.json output) or a fixed placeholder when the trial did not write it; the brief is the
// prompt, the materials are the case files (../cases/). No model call.
// Usage: node pair-input.mjs --runs <runs.json> --runs-root <dir> --out <input.json>
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
export const MISSING = '（このfileは書かれなかった）';

export function pairInput(runs, readOutput, reps = 3) {
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'config/cases.json'), 'utf8'));
  // Review r2 N-L1: the question of the fixed calibration pairs (the one the evaluators were calibrated with).
  const calPairs = JSON.parse(fs.readFileSync(path.join(root, 'config/layers/calibration-pairs.json'), 'utf8'));
  const items = [];
  for (const k of spec.cases) {
    const dir = path.join(root, 'cases', k.id);
    const files = fs.readdirSync(dir, {recursive: true}).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => f.split(path.sep).join('/')).sort();
    const materials = files.map((f) => `### ${f}\n${fs.readFileSync(path.join(dir, f), 'utf8')}`).join('\n');
    for (let rep = 1; rep <= reps; rep++) {
      const texts = {};
      for (const cond of ['K', 'B']) {
        const rows = runs.filter((r) => r.counted !== false && r.condition === cond && r.case === k.id && (r.run <= reps ? r.run : r.replaces) === rep);
        if (rows.length !== 1) throw new Error(`${cond}-${k.id} rep ${rep}: ${rows.length} counted trials`);
        const r = rows[0];
        const wrote = !Array.isArray(r.written) || r.written.includes(k.output);
        texts[cond] = (wrote ? readOutput(`${cond}-${k.id}-${r.run}`, k.output) : null) ?? MISSING;
      }
      items.push({case: k.id, rep, brief: k.prompt, materials, texts});
    }
  }
  return {schema: 'asc-pair-input/v1', question: calPairs.question, conditions: ['K', 'B'], items};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const opt = (x) => { const i = a.indexOf(x); return i >= 0 ? a[i + 1] : null; };
  const runsRoot = opt('--runs-root');
  const input = pairInput(JSON.parse(fs.readFileSync(opt('--runs'), 'utf8')), (trial, out) => { const p = path.join(runsRoot, trial, 'work', out); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; });
  fs.writeFileSync(opt('--out'), JSON.stringify(input, null, 1) + '\n');
  console.log(JSON.stringify({items: input.items.length}));
}
