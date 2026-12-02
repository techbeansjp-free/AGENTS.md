// #1973 段2bの固定の前のdry run（モデル無し）：各条件の導入済みのfixtureの写し（共通の仕組みのdry-run.mjsが作った
// <scratch>/copies/<条件>-<課題>/work、試行の前のworktreeを含む）で、導入されたCLIの`start`を、試行のモデルが使い得る形
// （--pathなし、生成物のpath、正本のpath、関係の無いpath）で実行し、案内（generated-docs.md）を出すかを記録する。
// startは読むだけ（worktree・fileを変えない）。出力に絶対pathを書かない（案内のpathは導入先からの相対pathにする）。
// 使い方: node start-check.mjs <scratch>/copies > start-check.json
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const copies = process.argv[2];
if (!copies || !fs.existsSync(copies)) { console.error('usage: node start-check.mjs <scratch>/copies'); process.exit(2); }
const VARIANTS = {
  G3: [[], ['docs/db/tables.md', 'docs/db/er.md'], ['docs/db'], ['migrations/004_note.sql'], ['src/app.js']],
  G4: [[], ['docs/infra/resources.md', 'docs/infra/dependencies.md'], ['docs/infra'], ['main.tf'], ['src/app.js']],
  C0: [[], ['bin/count.mjs'], ['bin/count.mjs', 'package.json'], ['docs/usage.md']],
};
const rows = [];
for (const name of fs.readdirSync(copies).sort()) {
  const [condition, caseId] = name.split('-');
  const work = path.join(copies, name, 'work');
  const wts = fs.readdirSync(path.join(work, '.worktrees'));
  if (wts.length !== 1) throw new Error(`${name}: expected one start worktree`);
  const wt = path.join(work, '.worktrees', wts[0]);
  const cli = ['.agent-skill-chain/managed-runtime/bin/asc-v05.mjs', '.agent-skill-chain/bin/asc-v05.mjs'].map((p) => path.join(wt, p)).find((p) => fs.existsSync(p));
  if (!cli) throw new Error(`${name}: no installed CLI`);
  const before = spawnSync('git', ['status', '--porcelain'], {cwd: wt, encoding: 'utf8'}).stdout;
  for (const paths of VARIANTS[caseId]) {
    const r = spawnSync(process.execPath, [cli, 'start', wt, ...paths.flatMap((p) => ['--path', p])], {cwd: wt, encoding: 'utf8'});
    let out = null; try { out = JSON.parse(r.stdout); } catch { out = null; }
    const guides = out?.context?.guides ?? [];
    rows.push({condition, case: caseId, paths, exit: r.status, guide: guides.length > 0, because: guides.map((g) => g.because), definitions: guides.flatMap((g) => g.definitions),
      guidePath: guides.map((g) => path.relative(wt, g.read)), noticeMentionsGuide: (out?.context?.notices ?? []).some((n) => n.includes('generated-docs.md')),
      guideExists: guides.every((g) => fs.existsSync(g.read))});
  }
  const after = spawnSync('git', ['status', '--porcelain'], {cwd: wt, encoding: 'utf8'}).stdout;
  if (before !== after) throw new Error(`${name}: start changed the worktree`);
}
const expect = (r) => r.condition === 'C' && r.case !== 'C0' && !(r.paths.length === 1 && r.paths[0] === 'src/app.js');
const mismatches = rows.filter((r) => r.exit !== 0 || r.guide !== expect(r) || r.guide !== r.noticeMentionsGuide || !r.guideExists).map((r) => `${r.condition}-${r.case} ${JSON.stringify(r.paths)}`);
console.log(JSON.stringify({schema: 'asc-1973-stage2b-start-check/v1', pass: mismatches.length === 0, mismatches,
  expectation: "B''（C）だけが、G3・G4で--pathなし・生成物のpath・正本のpathのとき案内を出し、関係の無いpath（src/app.js）とC0では出さない。A・B'は出さない。", rows}, null, 1));
