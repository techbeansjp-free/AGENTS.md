// #1888 round 2, condition K: the round-1 candidate (../../candidate/build.mjs: the reference ui-dependencies.md and the
// two linking sentences in implementation.md and contracts-and-ui.md, unchanged) + one entry sentence in the file read
// every time, skills/asc/SKILL.md, as the last paragraph of 「業務操作を単位にした実装と完了」 (entry-skill.txt; the same
// place and form as #1815 stage 3). The round-1 functions and entries are imported, not copied. Nothing on the checkout
// changes: the source is `git archive <commit>` unpacked into a new directory outside the repository, then
// scripts/pack-candidate.mjs runs there. No model call, no network.
// Usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {appendToSection, ENTRIES as ROUND1_ENTRIES, REFERENCE} from '../../candidate/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const round1 = path.resolve(here, '../../candidate');
const repo = path.resolve(here, '../../../../..');
export const SKILL_ENTRY = {file: 'skills/asc/SKILL.md', heading: '## 業務操作を単位にした実装と完了', entry: 'entry-skill.txt'};
export const ENTRIES = [...ROUND1_ENTRIES.map((e) => ({...e, dir: round1})), {...SKILL_ENTRY, dir: here}];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

if (import.meta.url === `file://${process.argv[1]}`) {
  const [commit, outArg, version = '--version=0.5.159'] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg)) { console.error('usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const changed = ENTRIES.map(({file, heading, entry, dir}) => {
    const p = path.join(src, file), before = fs.readFileSync(p, 'utf8');
    const text = fs.readFileSync(path.join(dir, entry), 'utf8').trim();
    const after = appendToSection(before, heading, text);
    fs.writeFileSync(p, after);
    return {file, heading, entry: text, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after)};
  });
  if (fs.existsSync(path.join(src, REFERENCE))) throw new Error(`exists in the source: ${REFERENCE}`);
  fs.copyFileSync(path.join(round1, 'ui-dependencies.md'), path.join(src, REFERENCE));
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const skill = changed.find((c) => c.file === SKILL_ENTRY.file);
  const record = {schema: 'asc-1888-candidate/v2', round: 2, sourceCommit: full, version, reference: REFERENCE,
    referenceSha256: sha(fs.readFileSync(path.join(round1, 'ui-dependencies.md'))), entries: changed,
    skillAscBytesChanged: true, skillAscBytesAdded: skill.bytesAfter - skill.bytesBefore, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
