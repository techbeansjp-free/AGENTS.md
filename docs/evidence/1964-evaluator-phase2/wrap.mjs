// #1964 Phase 2, browser side (in asc-1807-tools:1 with --network none; started by phase2.mjs). Runs the Phase 1
// measure.mjs unchanged (its bytes are checked against the Phase 1 manifest on the host and recorded in raw.json) on
// pages that live in sub-directories (<job>/index.html, with their own styles.css etc.). measure.mjs hashes the files of
// its input directory with readdirSync + readFileSync, which fails on a sub-directory; this wrapper makes that one
// readdirSync call (the input directory, no options) list every regular file under it as a relative path, so the inputs
// of raw.json cover each job's whole tree. Nothing else of measure.mjs is changed. No judgement here.
// Usage (in the container): node /h/wrap.mjs /h/cases.json /in /out <font-file> <font-index>
import fs from 'node:fs';
import path from 'node:path';

const inDir = process.argv[3];
const orig = fs.readdirSync;
fs.readdirSync = function (p, opts) {
  if (opts === undefined && path.resolve(String(p)) === path.resolve(inDir)) {
    return orig.call(fs, p, {recursive: true}).map(String).filter((f) => fs.statSync(path.join(p, f)).isFile());
  }
  return orig.call(fs, p, opts);
};
await import('./measure.mjs');
