// #1888 condition K: builds the candidate package = the release source commit + the reference of the dependency decision
// (skills/project-foundation/references/ui-dependencies.md, from candidate/ui-dependencies.md) + one sentence linking it
// at the end of two sections (skills/asc/references/implementation.md "業務操作を単位にした実装と完了",
// candidate/entry-implementation.txt; skills/project-foundation/references/contracts-and-ui.md "UI部品とトークン",
// candidate/entry-contracts.txt) + the new file in the two package inventories (package.json files,
// src/runtime-files.json). Nothing on the checkout changes: the source is `git archive <commit>` unpacked into a new
// directory outside the repository, then scripts/pack-candidate.mjs runs there (as #1876 candidate/build.mjs).
// No model call, no network.
// Usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
export const REFERENCE = 'skills/project-foundation/references/ui-dependencies.md';
export const ENTRIES = [
  {file: 'skills/asc/references/implementation.md', heading: '## 業務操作を単位にした実装と完了', entry: 'entry-implementation.txt'},
  {file: 'skills/project-foundation/references/contracts-and-ui.md', heading: '## UI部品とトークン', entry: 'entry-contracts.txt'},
];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// The text with the entry as the last paragraph of the section that starts with the heading line (throws unless the
// heading is found exactly once). The blank lines before the next heading are kept as they were.
export function appendToSection(text, heading, entry) {
  const lines = text.split('\n');
  const at = lines.map((l, i) => (l === heading ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) throw new Error(`heading ${heading} found ${at.length} times`);
  if (text.includes(entry)) throw new Error('entry already present');
  let next = lines.findIndex((l, i) => i > at[0] && /^#{1,6} /.test(l));
  if (next < 0) next = lines.length;
  let end = next;
  while (end > at[0] + 1 && lines[end - 1] === '') end -= 1;
  return [...lines.slice(0, end), '', entry, ...lines.slice(end)].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [commit, outArg, version = '--version=0.5.159'] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg)) { console.error('usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const changed = ENTRIES.map(({file, heading, entry}) => {
    const p = path.join(src, file), before = fs.readFileSync(p, 'utf8');
    const text = fs.readFileSync(path.join(here, entry), 'utf8').trim();
    const after = appendToSection(before, heading, text);
    fs.writeFileSync(p, after);
    return {file, heading, entry: text, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after)};
  });
  if (fs.existsSync(path.join(src, REFERENCE))) throw new Error(`exists in the source: ${REFERENCE}`);
  fs.copyFileSync(path.join(here, 'ui-dependencies.md'), path.join(src, REFERENCE));
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-1888-candidate/v1', sourceCommit: full, version, reference: REFERENCE, referenceSha256: sha(fs.readFileSync(path.join(here, 'ui-dependencies.md'))),
    entries: changed, skillAscBytesChanged: false, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
