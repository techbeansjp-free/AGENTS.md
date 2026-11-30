// #1891 condition K: builds the candidate package = the release source commit + the graphic reference
// (skills/asc/references/graphic.md, from candidate/graphic.md) + one conditional entry sentence in skills/asc/SKILL.md
// (candidate/entry.txt, its own paragraph after the paragraph that starts with ENTRY_AFTER, as #1876 condition M) + the
// new file in the two package inventories (package.json files, src/runtime-files.json). Nothing on the checkout changes:
// the source is `git archive <commit>` unpacked into a new directory outside the repository, then
// scripts/pack-candidate.mjs runs there. No model call, no network.
// Usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
export const REFERENCE = 'skills/asc/references/graphic.md';
export const ENTRY_AFTER = 'UI・API・業務ルール・永続化・入力境界を変更する場合は、分担・実装前に';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// The SKILL.md text with the entry paragraph inserted (throws unless the anchor paragraph is found exactly once).
export function insertEntry(skill, entry) {
  const paras = skill.split('\n\n');
  const at = paras.map((p, i) => (p.startsWith(ENTRY_AFTER) ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) throw new Error(`anchor paragraph found ${at.length} times`);
  if (skill.includes(entry)) throw new Error('entry already present');
  paras.splice(at[0] + 1, 0, entry);
  return paras.join('\n\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [commit, outArg, version = '--version=0.5.162'] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg)) { console.error('usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const entry = fs.readFileSync(path.join(here, 'entry.txt'), 'utf8').trim();
  const skillPath = path.join(src, 'skills/asc/SKILL.md');
  const before = fs.readFileSync(skillPath, 'utf8');
  const after = insertEntry(before, entry);
  fs.writeFileSync(skillPath, after);
  fs.copyFileSync(path.join(here, 'graphic.md'), path.join(src, REFERENCE));
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-1891-candidate/v1', sourceCommit: full, version, reference: REFERENCE, referenceSha256: sha(fs.readFileSync(path.join(here, 'graphic.md'))),
    entry, entryBytes: Buffer.byteLength(entry + '\n\n'), skillBytesBefore: Buffer.byteLength(before), skillBytesAfter: Buffer.byteLength(after), tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
