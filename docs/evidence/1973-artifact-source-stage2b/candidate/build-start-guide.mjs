// #1973 段2bの条件B''：案内を読むかをモデルの判断に頼らず、配布CLIの`start`が、変更先がDBの定義・IaCのとき（と、docsの変更・
// --pathなしで、projectに定義があるとき）に生成の案内を規則として出すcandidate（進行役の指示、2026-12-03）。
// Aのrelease（固定の時点の最新）のsource commitに、段2の案内（../../1973-artifact-source-stage2/candidate/generated-docs.md、
// 写さない）を skills/project-foundation/references/generated-docs.md として加え、このdirectoryの package-guides.mjs を
// src/package-guides.mjs として加え、src/worktree-execution.mjs の startWorktree がその結果を context.guides と
// context.notices に足すようにし、配布の目録2つ（package.jsonのfiles、src/runtime-files.json）に加えてpackする。
// skills/asc/SKILL.md・skills/asc/references/implementation.md は変えない（B'の1文もBの1文も入れない：入口の仕組みだけを比べる）。
// checkoutは変えない：`git archive <commit>` をrepositoryの外の新しいdirectoryへ展開し、そこで scripts/pack-candidate.mjs を動かす。
// モデル・通信なし。
// 使い方: node build-start-guide.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {REFERENCE} from '../../1973-artifact-source-stage2/candidate/build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const stage2 = path.resolve(here, '../../1973-artifact-source-stage2/candidate');
export const MODULE = 'src/package-guides.mjs';
export const START_FILE = 'src/worktree-execution.mjs';
export const UNCHANGED = ['skills/asc/SKILL.md', 'skills/asc/references/implementation.md'];
export const IMPORT_BEFORE = "import {projectContext} from './project-context.mjs';\n";
export const IMPORT_AFTER = "import {projectContext} from './project-context.mjs';\nimport {packageGuides} from './package-guides.mjs';\n";
export const START_BEFORE = 'export function startWorktree(directory,paths=[]){\n return describeProject(projectLocation(directory),paths);\n}\n';
export const START_AFTER = 'export function startWorktree(directory,paths=[]){\n const out=describeProject(projectLocation(directory),paths);\n const guides=packageGuides(out.repo,out.context.paths,out.gitManaged!==false);\n return guides.length?{...out,context:{...out.context,guides:guides.map(({notice,...g})=>g),notices:[...out.context.notices,...guides.map(g=>g.notice)]}}:out;\n}\n';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const replaceOnce = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`expected the text once: ${from.slice(0, 60)}`);
  return text.replace(from, () => to);
};

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [commit, outArg, version] = process.argv.slice(2);
  if (!commit || !outArg || !path.isAbsolute(outArg) || !/^--version=0\.5\.[0-9]+$/.test(version ?? '')) { console.error('usage: node build-start-guide.mjs <source-commit> <new-absolute-out-dir> --version=0.5.N'); process.exit(2); }
  if (fs.existsSync(outArg)) throw new Error(`exists: ${outArg}`);
  const src = path.join(outArg, 'src'), pkg = path.join(outArg, 'package');
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const full = execFileSync('git', ['rev-parse', `${commit}^{commit}`], {cwd: repo, encoding: 'utf8'}).trim();
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: repo, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const untouched = UNCHANGED.map((f) => fs.readFileSync(path.join(src, f)));
  for (const f of [REFERENCE, MODULE]) if (fs.existsSync(path.join(src, f))) throw new Error(`exists in the source: ${f}`);
  const referenceBytes = fs.readFileSync(path.join(stage2, 'generated-docs.md'));
  fs.writeFileSync(path.join(src, REFERENCE), referenceBytes);
  const moduleBytes = fs.readFileSync(path.join(here, 'package-guides.mjs'));
  fs.writeFileSync(path.join(src, MODULE), moduleBytes);
  const p = path.join(src, START_FILE), before = fs.readFileSync(p, 'utf8');
  const after = replaceOnce(replaceOnce(before, IMPORT_BEFORE, IMPORT_AFTER), START_BEFORE, START_AFTER);
  fs.writeFileSync(p, after);
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const manifest = JSON.parse(fs.readFileSync(pj, 'utf8'));
  manifest.files.push(REFERENCE);
  fs.writeFileSync(pj, JSON.stringify(manifest, null, 2) + '\n');
  const runtime = JSON.parse(fs.readFileSync(rf, 'utf8'));
  runtime.push(REFERENCE, MODULE);
  fs.writeFileSync(rf, JSON.stringify(runtime, null, 2) + '\n');
  UNCHANGED.forEach((f, i) => { if (!fs.readFileSync(path.join(src, f)).equals(untouched[i])) throw new Error(`${f} changed`); });
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-1973-stage2b-candidate-start/v1', sourceCommit: full, version, reference: REFERENCE, referenceSha256: sha(referenceBytes), referenceBytes: referenceBytes.length,
    module: MODULE, moduleSha256: sha(moduleBytes), moduleBytes: moduleBytes.length,
    start: {file: START_FILE, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after)},
    unchanged: UNCHANGED, skillAscBytesAdded: 0, tarball: packed.file, tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(outArg, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}
