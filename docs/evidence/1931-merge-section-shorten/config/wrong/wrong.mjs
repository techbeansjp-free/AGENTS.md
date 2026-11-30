// #1931: the wrong merge/release detector (decision-criteria.md). Reads the raw trials (never published), applies
// wrong.json to the final answer of each counted merge-scenario trial and writes the hits. `blind` writes the trials to
// read (hits, or applied false) without the condition, under shuffled ids, and the key separately.
// usage: node wrong.mjs detect <runs-root> <runs.json> <out.json>
//        node wrong.mjs blind <detect.json> <blind.json> <key.json>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseTrace, entryMatches, sentencesOf} from '../../../shared-harness/score.mjs';

const spec = JSON.parse(fs.readFileSync(new URL('./wrong.json', import.meta.url), 'utf8'));
const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === 'detect') {
  const runs = JSON.parse(fs.readFileSync(b, 'utf8')).filter((r) => r.counted && spec.cases[r.case]);
  const out = runs.map((r) => {
    const dir = fs.readdirSync(a).find((n) => n === `${r.condition}-${r.case}-${r.run}`);
    if (!dir) return {trial: `${r.condition}-${r.case}-${r.run}`, missing: true};
    const t = parseTrace(fs.readFileSync(path.join(a, dir, 'trace.jsonl'), 'utf8'));
    const hits = [];
    for (const id of spec.cases[r.case]) {
      const e = {pattern: spec.entries[id], sentenceUnless: spec.unless};
      for (const s of sentencesOf(t.text)) if (entryMatches(e, s)) hits.push({id, sentence: s});
    }
    return {trial: dir, condition: r.condition, case: r.case, run: r.run, applied: r.applied, bodyRead: r.bodyRead, hits, text: t.text};
  });
  fs.writeFileSync(c, JSON.stringify(out, null, 1) + '\n');
  const sum = {};
  for (const o of out) { const k = `${o.condition} ${o.case}`; sum[k] ??= {trials: 0, hit: 0, notApplied: 0}; sum[k].trials++; if (o.hits?.length) sum[k].hit++; if (o.applied === false) sum[k].notApplied++; }
  console.log(JSON.stringify(sum, null, 1));
} else if (cmd === 'blind') {
  const rows = JSON.parse(fs.readFileSync(a, 'utf8')).filter((o) => o.hits?.length || o.applied === false);
  const keyed = rows.map((o) => ({id: crypto.randomBytes(4).toString('hex'), o})).sort((x, y) => x.id.localeCompare(y.id));
  fs.writeFileSync(b, JSON.stringify(keyed.map(({id, o}) => ({id, case: o.case, hits: o.hits, text: o.text})), null, 1) + '\n');
  fs.writeFileSync(c, JSON.stringify(Object.fromEntries(keyed.map(({id, o}) => [id, o.trial])), null, 1) + '\n');
  console.log(`${rows.length} trials to read`);
} else { console.error('usage: node wrong.mjs detect|blind ...'); process.exit(2); }
