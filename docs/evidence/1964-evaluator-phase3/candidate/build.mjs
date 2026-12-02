// #1964 Phase 3: builds the candidate packages K and V from the source commit of A (v0.5.227). Both get one entry
// sentence in skills/asc/SKILL.md as its own paragraph after the paragraph on UI dependencies (the same place and form;
// k-entry.txt, v-entry.txt). K appends k-section.md (the formulas and the conditions of use) to the existing reference
// skills/project-foundation/references/contracts-and-ui.md. V adds the measuring tool pill-check.mjs and its usage
// pill-check.md to skills/project-foundation/references/ (and to the two package inventories). The functions of the
// shared harness candidate.mjs are imported, not copied. Nothing on the checkout changes: the source is `git archive`
// unpacked into a new directory outside the repository, then the commit's scripts/pack-candidate.mjs packs it. No model
// call, no network.
// Usage: node build.mjs K|V <source-commit> <new-absolute-out-dir> [--version=0.5.N]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {insertEntry, referenceProblems, addToInventories} from '../../shared-harness/candidate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
export const SKILL = 'skills/asc/SKILL.md';
export const ANCHOR = '画面の部品・操作を新しく作る前に';
export const CONTRACTS = 'skills/project-foundation/references/contracts-and-ui.md';
export const V_FILES = [['pill-check.md', 'skills/project-foundation/references/pill-check.md'], ['pill-check.mjs', 'skills/project-foundation/references/pill-check.mjs']];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** contracts-and-ui.md with k-section.md appended as its last section (refused when the heading is already there). */
export function appendSection(body, section) {
  const heading = section.split('\n')[0];
  if (!heading.startsWith('## ')) throw new Error('the section starts with a ## heading');
  if (body.includes(`\n${heading}\n`)) throw new Error('section already present');
  return `${body.replace(/\n*$/, '\n')}\n${section.replace(/\n*$/, '\n')}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cond, commit, out, version = '--version=0.5.227'] = process.argv.slice(2);
  if (!['K', 'V'].includes(cond) || !commit || !out || !path.isAbsolute(out)) { console.error('usage: node build.mjs K|V <source-commit> <new-absolute-out-dir> [--version=0.5.N]'); process.exit(2); }
  if (fs.existsSync(out)) throw new Error(`exists: ${out}`);
  const src = path.join(out, 'src'), pkg = path.join(out, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: REPO, encoding: 'utf8'}).trim();
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: execFileSync('git', ['archive', '--format=tar', full], {cwd: REPO, maxBuffer: 512 * 1024 * 1024})});
  const changed = [];
  const edit = (rel, fn) => { const p = path.join(src, rel), before = fs.readFileSync(p, 'utf8'), after = fn(before); fs.writeFileSync(p, after); changed.push({file: rel, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after)}); };
  const entry = fs.readFileSync(path.join(HERE, cond === 'K' ? 'k-entry.txt' : 'v-entry.txt'), 'utf8').trim();
  edit(SKILL, (b) => insertEntry(b, entry, ANCHOR));
  const added = [];
  if (cond === 'K') edit(CONTRACTS, (b) => appendSection(b, fs.readFileSync(path.join(HERE, 'k-section.md'), 'utf8')));
  else {
    const refs = V_FILES.map(([from, to]) => ({from: path.join(HERE, from), to}));
    const problems = referenceProblems(refs, (p) => fs.existsSync(path.join(src, p)));
    if (problems.length) throw new Error(problems.join('; '));
    for (const r of refs) { fs.copyFileSync(r.from, path.join(src, r.to)); added.push({path: r.to, sha256: sha(fs.readFileSync(r.from)), bytes: fs.statSync(r.from).size}); }
    const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
    const inv = addToInventories(JSON.parse(fs.readFileSync(pj, 'utf8')), JSON.parse(fs.readFileSync(rf, 'utf8')), refs.map((r) => r.to));
    fs.writeFileSync(pj, JSON.stringify(inv.manifest, null, 2) + '\n');
    fs.writeFileSync(rf, JSON.stringify(inv.runtime, null, 2) + '\n');
  }
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-1964-phase3-candidate/v1', condition: cond, sourceCommit: full, version: version.slice('--version='.length), entry,
    inputs: Object.fromEntries(fs.readdirSync(HERE).filter((f) => /^(k-|v-|pill-check)/.test(f)).sort().map((f) => [f, sha(fs.readFileSync(path.join(HERE, f)))])),
    changed, added, tarball: path.basename(packed.file), tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(out, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
