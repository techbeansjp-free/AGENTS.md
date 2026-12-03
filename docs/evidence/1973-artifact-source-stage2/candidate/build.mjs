// #1973 段2の条件B：Aのrelease（固定の時点の最新）のsource commitに、案内の候補（このdirectoryのgenerated-docs.md）を
// skills/project-foundation/references/generated-docs.md として加え、skills/asc/references/implementation.md の節
// 「実装と検証の実行」の末尾に1文（ENTRY）を足し、配布の目録2つ（package.jsonのfiles、src/runtime-files.json）に加えて
// packする。skills/asc/SKILL.md（毎回読む部分）は変えない。#1976の candidate/build.mjs と同じ形（#1888の appendToSection を
// importし、写さない）。checkoutは変えない：`git archive <commit>` をrepositoryの外の新しいdirectoryへ展開し、そこで
// scripts/pack-candidate.mjs を動かす。モデル・通信なし。
// 使い方: node build.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {appendToSection} from '../../1888-frontend-tool-selection/candidate/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
export const REFERENCE = 'skills/project-foundation/references/generated-docs.md';
export const ENTRY_FILE = 'skills/asc/references/implementation.md';
export const ENTRY_HEADING = '## 実装と検証の実行';
// 計画（README「B. 段2（有料）の計画」の条件B）の文をそのまま使う。
export const ENTRY = 'DBの項目表・ER図、IaCのresource表・依存図など、定義から機械的に取り出せる事実の仕様書・図を作る・更新する場合は、[生成できる仕様書・図](../../project-foundation/references/generated-docs.md)を読む。';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [commit, outArg, version] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg) || !/^--version=0\.5\.[0-9]+$/.test(version ?? '')) { console.error('usage: node build.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const skillBefore = fs.readFileSync(path.join(src, 'skills/asc/SKILL.md'));
  const p = path.join(src, ENTRY_FILE), before = fs.readFileSync(p, 'utf8');
  const after = appendToSection(before, ENTRY_HEADING, ENTRY);
  fs.writeFileSync(p, after);
  if (fs.existsSync(path.join(src, REFERENCE))) throw new Error(`exists in the source: ${REFERENCE}`);
  const referenceBytes = fs.readFileSync(path.join(here, 'generated-docs.md'));
  fs.writeFileSync(path.join(src, REFERENCE), referenceBytes);
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  const skillAfter = fs.readFileSync(path.join(src, 'skills/asc/SKILL.md'));
  if (!skillAfter.equals(skillBefore)) throw new Error('skills/asc/SKILL.md changed');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-1973-candidate/v1', sourceCommit: full, version, reference: REFERENCE, referenceSha256: sha(referenceBytes), referenceBytes: referenceBytes.length,
    entry: {file: ENTRY_FILE, heading: ENTRY_HEADING, text: ENTRY, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after)},
    skillAscBytes: skillBefore.length, skillAscBytesAdded: 0, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
