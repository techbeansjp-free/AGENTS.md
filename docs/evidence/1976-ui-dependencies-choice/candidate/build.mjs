// #1976 condition K: the #1888 round-2 candidate (../../1888-frontend-tool-selection/round2/candidate/build.mjs: the entry
// sentence in skills/asc/SKILL.md and the two linking sentences of round 1, unchanged) with the reference
// skills/project-foundation/references/ui-dependencies.md replaced by this directory's ui-dependencies.md (the revised
// content). The round-1/round-2 functions and entries are imported, not copied. Nothing on the checkout changes: the
// source is `git archive <commit>` unpacked into a new directory outside the repository, then scripts/pack-candidate.mjs
// runs there. No model call, no network.
// Usage: node build.mjs <source-commit> <new-absolute-out-dir> [--version=0.5.N]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {appendToSection, REFERENCE} from '../../1888-frontend-tool-selection/candidate/build.mjs';
import {ENTRIES, SKILL_ENTRY} from '../../1888-frontend-tool-selection/round2/candidate/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const referenceSource = path.join(here, 'ui-dependencies.md');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// PR #1999 CodeRabbit: compare file paths, not a URL with a path (a checkout path with a space is %20 in the URL).
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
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
  fs.copyFileSync(referenceSource, path.join(src, REFERENCE));
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const skill = changed.find((c) => c.file === SKILL_ENTRY.file);
  const referenceBytes = fs.readFileSync(referenceSource);
  const record = {schema: 'asc-1976-candidate/v1', sourceCommit: full, version, reference: REFERENCE,
    referenceSha256: sha(referenceBytes), referenceBytes: referenceBytes.length, entries: changed,
    skillAscBytesAdded: skill.bytesAfter - skill.bytesBefore, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
