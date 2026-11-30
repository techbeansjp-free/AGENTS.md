// #1890 layer 2: builds the calibration pairs (../config/layers/calibration-pairs.json) and their key
// (../config/layers/calibration-key.json) from degradations.json, with the shared blind-pairs.mjs (seed below) and the
// layer-1 check (every degraded text must still pass the machine items of the fixed gold). No model call.
// Usage: node build-calibration.mjs [--check]   (--check: rebuild in memory and compare with the committed files)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makePairs} from '../../shared-harness/blind-pairs.mjs';
import {checkText} from '../../shared-harness/text-check.mjs';

export const SEED = '1890-layer2-calibration';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const gold = JSON.parse(read('config/layers/gold.json'));
const cases = JSON.parse(read('config/cases.json')).cases;
const deg = JSON.parse(read('layer2/degradations.json'));

export function build() {
  const items = [];
  for (const v of deg.variants) {
    const base = read(`layer1/samples/${v.case}.good.md`);
    let text = base;
    for (const r of v.replace) {
      if (text.split(r.from).length !== 2) throw new Error(`${v.case}/${v.kind}: not exactly once: ${r.from}`);
      text = text.replace(r.from, r.to);
    }
    const c = gold.cases[v.case];
    const materials = c.materials.map((m) => ({path: m, text: read(`cases/${v.case}/${m}`)}));
    const failed = checkText(gold, v.case, {output: text, materials}).machine.filter((m) => !m.ok).map((m) => m.id);
    if (failed.length) throw new Error(`${v.case}/${v.kind}: fails layer 1: ${failed.join(', ')}`);
    const brief = cases.find((k) => k.id === v.case).prompt;
    items.push({case: v.case, rep: v.kind, brief, materials: materials.map((m) => `### ${m.path}\n${m.text}`).join('\n'), texts: {original: base, changed: text}});
  }
  const {pairs, key} = makePairs({schema: 'asc-pair-input/v1', question: deg.question, conditions: ['original', 'changed'], items}, SEED);
  const calKey = Object.fromEntries(Object.entries(key.pairs).map(([id, k]) => [id, {case: k.case, variant: k.rep, kind: k.rep === 'control' ? 'control' : 'degraded', original: k.A === 'original' ? 'A' : 'B'}]));
  return {pairs: JSON.stringify(pairs, null, 1) + '\n', key: JSON.stringify(calKey, null, 1) + '\n'};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = build();
  const pp = path.join(root, 'config/layers/calibration-pairs.json'), kp = path.join(root, 'config/layers/calibration-key.json');
  if (process.argv.includes('--check')) {
    const ok = fs.readFileSync(pp, 'utf8') === out.pairs && fs.readFileSync(kp, 'utf8') === out.key;
    console.log(ok ? 'calibration pairs match' : 'calibration pairs DIFFER');
    process.exit(ok ? 0 : 1);
  }
  fs.writeFileSync(pp, out.pairs); fs.writeFileSync(kp, out.key);
  const k = JSON.parse(out.key);
  console.log(JSON.stringify({pairs: Object.keys(k).length, originalA: Object.values(k).filter((x) => x.original === 'A').length}));
}
