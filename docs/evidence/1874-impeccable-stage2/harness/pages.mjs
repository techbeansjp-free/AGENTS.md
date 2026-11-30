// #1874 stage 2, layers 1 and 3: the pages directory that #1835's run-layer1.mjs layer1 renders, built from the raw runs of
// the shared harness and its results/runs.json (counted rows; trials.mjs slots). Only the final screen of each counted trial:
//   <pages>/<case>/<condition>-r<rep>/original/index.html (+ the other files next to the page, except *.md)
//   <pages>/manifest.json (the #1835 degrade manifest format; a failed slot or a missing page is listed in missing)
// The design record (*.md) is never copied, so the screens the owner sees carry no record and no detect finding.
// Usage: node pages.mjs <runs-root> <pages-dir> --runs-json <results/runs.json>    No model call.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {slots, PAGE} from './trials.mjs';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function buildPages({runs, out, runsRows}) {
  if (fs.existsSync(path.join(out, 'manifest.json'))) throw new Error(`${out} already holds a manifest; use a new directory`);
  const manifest = {schema: 'asc-1835-degrade-manifest/v1', note: '#1874 stage 2 pages.mjs: final screens only', variants: [], probeFile: null, pages: [], missing: []};
  for (const t of slots(runsRows)) {
    const [dir, html] = PAGE[t.case];
    if (!t.name || t.failure) { manifest.missing.push({case: t.case, trial: t.slot, run: t.name, reason: t.failure ?? 'failed'}); continue; }
    const src = path.join(runs, t.name, 'work', dir);
    const file = path.join(src, html);
    if (!fs.existsSync(file)) { manifest.missing.push({case: t.case, trial: t.slot, run: t.name, reason: `${dir}/${html} not found`}); continue; }
    const dest = path.join(out, t.case, t.slot, 'original');
    fs.mkdirSync(dest, {recursive: true});
    const body = fs.readFileSync(file);
    fs.writeFileSync(path.join(dest, 'index.html'), body);
    const extra = fs.readdirSync(src, {withFileTypes: true}).filter((e) => e.isFile() && e.name !== html && !/\.md$/i.test(e.name)).map((e) => e.name).sort();
    for (const n of extra) fs.copyFileSync(path.join(src, n), path.join(dest, n));
    manifest.pages.push({case: t.case, trial: t.slot, run: t.name, source: `${t.name}/work/${dir}/${html}`, sourceSha256: sha(body), extraFiles: extra,
      variants: [{variant: 'original', group: 'original', sha256: sha(body)}]});
  }
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const i = a.indexOf('--runs-json');
  try {
    if (i < 0 || !a[i + 1]) throw new Error('--runs-json <results/runs.json> is required');
    const m = buildPages({runs: path.resolve(a[0]), out: path.resolve(a[1]), runsRows: JSON.parse(fs.readFileSync(path.resolve(a[i + 1]), 'utf8'))});
    console.log(JSON.stringify({pages: m.pages.length, missing: m.missing}));
  } catch (e) { console.error(e.message); process.exit(2); }
}
