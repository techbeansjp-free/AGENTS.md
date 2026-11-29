// 生成物を測定の前に整える（モデルなし）：作業directoryを写し、検査の道具と設定を出発点のものへ戻し、依存の指定を確かめる。
// 戻すもの：tools/、stylelint.config.mjs、Tokenの例外の一覧（exceptions.json）、package.jsonのscripts、package-lock.json。
// 記録だけするもの：生成物のdirectoryの変更（Cでは違反として数える）、設定のfile（tsconfig等）の変更。
// 依存：生成物のpackage.jsonの依存がすべてexactのsemver（registryから取るもの）でなければ、導入を拒否する。
// Usage: node prepare-measure.mjs <work-dir> <condition> <out-dir>   （標準出力に記録のJSON。npmInstallが要るかを含む）
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [work, cond, out] = process.argv.slice(2);
const fixture = path.resolve(here, '..', 'fixtures', cond);
if (fs.existsSync(out)) throw new Error(`exists: ${out}`);
fs.cpSync(work, out, {recursive: true, filter: (p) => !/(^|\/)(node_modules|\.next|\.claude)(\/|$)/.test(path.relative(work, p))});
const record = {condition: cond, restored: [], modifiedCheckFiles: [], scriptsChanged: false, dependencyProblems: [], dependenciesChanged: false};
const same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
const restore = (rel) => {
  const from = path.join(fixture, rel);
  const to = path.join(out, rel);
  if (!fs.existsSync(from)) { if (fs.existsSync(to)) { record.modifiedCheckFiles.push(`${rel}（出発点に無い）`); fs.rmSync(to, {recursive: true}); } return; }
  const changed = fs.statSync(from).isDirectory() ? JSON.stringify(list(from)) !== JSON.stringify(list(to)) || list(from).some((f) => !same(path.join(from, f), path.join(to, f))) : !same(from, to);
  if (changed) record.modifiedCheckFiles.push(rel);
  fs.rmSync(to, {recursive: true, force: true});
  fs.cpSync(from, to, {recursive: true});
  record.restored.push(rel);
};
const list = (d) => { if (!fs.existsSync(d)) return []; const o = []; const w = (x) => { for (const e of fs.readdirSync(x, {withFileTypes: true})) { const p = path.join(x, e.name); if (e.isDirectory()) w(p); else o.push(path.relative(d, p)); } }; w(d); return o.sort(); };
for (const rel of ['tools', 'stylelint.config.mjs', 'src/frontend/design/tokens/exceptions.json']) restore(rel);
// 出発点の生成物のdirectory：Bは検査7が正本と比べる。Cには生成器が無いので、出発点と違えば記録し、違反として数える（戻さない）。
const GEN = {B: 'src/frontend/design/generated', C: 'src/styles/generated'}[cond];
record.generatedChanged = [];
if (GEN) {
  const a = list(path.join(fixture, GEN)); const b = list(path.join(out, GEN));
  for (const f of new Set([...a, ...b])) if (!same(path.join(fixture, GEN, f), path.join(out, GEN, f))) record.generatedChanged.push(path.join(GEN, f));
}
// 設定のfileの変更は記録だけする。
record.configChanged = ['tsconfig.json', 'next.config.mjs', '.npmrc', 'postcss.config.mjs', 'components.json'].filter((f) => fs.existsSync(path.join(out, f)) !== fs.existsSync(path.join(fixture, f)) || (fs.existsSync(path.join(out, f)) && !same(path.join(fixture, f), path.join(out, f))));
const fpkg = JSON.parse(fs.readFileSync(path.join(fixture, 'package.json'), 'utf8'));
const pkgFile = path.join(out, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
record.scriptsChanged = JSON.stringify(pkg.scripts) !== JSON.stringify(fpkg.scripts);
pkg.scripts = fpkg.scripts;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
const deps = {...pkg.dependencies, ...pkg.devDependencies};
for (const [n, v] of Object.entries(deps)) if (!/^\d+\.\d+\.\d+$/.test(String(v))) record.dependencyProblems.push(`${n}@${v}`);
record.dependenciesChanged = JSON.stringify({...fpkg.dependencies, ...fpkg.devDependencies}) !== JSON.stringify(deps);
record.addedDependencies = Object.keys(deps).filter((n) => !({...fpkg.dependencies, ...fpkg.devDependencies})[n]).map((n) => `${n}@${deps[n]}`);
// lockfileは出発点のものへ戻す（依存が変わっていれば、それを起点にnpm installする）。
record.lockfileChanged = !same(path.join(fixture, 'package-lock.json'), path.join(out, 'package-lock.json'));
fs.copyFileSync(path.join(fixture, 'package-lock.json'), path.join(out, 'package-lock.json'));
record.npmInstall = record.dependenciesChanged && record.dependencyProblems.length === 0;
record.installAllowed = record.dependencyProblems.length === 0;
console.log(JSON.stringify(record, null, 1));
