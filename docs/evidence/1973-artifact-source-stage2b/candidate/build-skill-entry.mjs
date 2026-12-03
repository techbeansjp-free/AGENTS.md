// #1973 段2bの条件B'：段2の条件Bの入口（1文）を、毎回読む skills/asc/SKILL.md へ移したcandidate。
// Aのrelease（固定の時点の最新）のsource commitに、段2の案内（../../1973-artifact-source-stage2/candidate/generated-docs.md、
// 写さない）を skills/project-foundation/references/generated-docs.md として加え、skills/asc/SKILL.md の段落「仕様書（要求・
// 機能・画面などの仕様を記述した文書）を書く・直す変更では…」の直後に1文（段2のENTRYと同じ文。linkだけSKILL.mdからの相対
// pathに直す）を足し、配布の目録2つ（package.jsonのfiles、src/runtime-files.json）に加えてpackする。
// skills/asc/references/implementation.md は変えない（段2のBの1文は入れない）。段2の candidate/build.mjs の定数をimportする。
// checkoutは変えない：`git archive <commit>` をrepositoryの外の新しいdirectoryへ展開し、そこで scripts/pack-candidate.mjs を動かす。
// モデル・通信なし。
// 使い方: node build-skill-entry.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {REFERENCE, ENTRY as STAGE2_ENTRY} from '../../1973-artifact-source-stage2/candidate/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const stage2 = path.resolve(here, '../../1973-artifact-source-stage2/candidate');
export const ENTRY_FILE = 'skills/asc/SKILL.md';
export const UNCHANGED_FILE = 'skills/asc/references/implementation.md';
// 直後に1文を置く段落の書き出し（SKILL.mdの中でちょうど1行に当たること）。
export const AFTER_PARAGRAPH = '仕様書（要求・機能・画面などの仕様を記述した文書）を書く・直す変更では、';
const FROM_REFERENCES = '](../../project-foundation/references/generated-docs.md)';
const FROM_SKILL = '](../project-foundation/references/generated-docs.md)';
if (STAGE2_ENTRY.split(FROM_REFERENCES).length !== 2) throw new Error('the stage-2 entry does not hold the link once');
// 段2の1文と同じ文。SKILL.md（skills/asc/）からの相対pathだけを直す。
export const ENTRY = STAGE2_ENTRY.replace(FROM_REFERENCES, FROM_SKILL);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// 書き出しがAFTER_PARAGRAPHの1行（段落）の直後に、空行と1文を挟む。
export function insertAfterParagraph(text, start, entry) {
  const lines = text.split('\n');
  const at = lines.map((l, i) => (l.startsWith(start) ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) throw new Error(`paragraph ${start} found ${at.length} times`);
  if (text.includes(entry)) throw new Error('entry already present');
  if (lines[at[0] + 1] !== '') throw new Error('the paragraph is not one line followed by an empty line');
  return [...lines.slice(0, at[0] + 1), '', entry, ...lines.slice(at[0] + 1)].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [commit, outArg, version] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg) || !/^--version=0\.5\.[0-9]+$/.test(version ?? '')) { console.error('usage: node build-skill-entry.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const untouched = fs.readFileSync(path.join(src, UNCHANGED_FILE));
  const p = path.join(src, ENTRY_FILE), before = fs.readFileSync(p, 'utf8');
  const after = insertAfterParagraph(before, AFTER_PARAGRAPH, ENTRY);
  fs.writeFileSync(p, after);
  if (fs.existsSync(path.join(src, REFERENCE))) throw new Error(`exists in the source: ${REFERENCE}`);
  const referenceBytes = fs.readFileSync(path.join(stage2, 'generated-docs.md'));
  fs.writeFileSync(path.join(src, REFERENCE), referenceBytes);
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  if (!fs.readFileSync(path.join(src, UNCHANGED_FILE)).equals(untouched)) throw new Error(`${UNCHANGED_FILE} changed`);
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const bytesBefore = Buffer.byteLength(before), bytesAfter = Buffer.byteLength(after);
  const record = {schema: 'asc-1973-stage2b-candidate/v1', sourceCommit: full, version, reference: REFERENCE, referenceSha256: sha(referenceBytes), referenceBytes: referenceBytes.length,
    entry: {file: ENTRY_FILE, afterParagraph: AFTER_PARAGRAPH, text: ENTRY, textBytes: Buffer.byteLength(ENTRY), bytesBefore, bytesAfter, bytesAdded: bytesAfter - bytesBefore},
    implementationMdUnchanged: true, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
