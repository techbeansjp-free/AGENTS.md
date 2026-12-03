// #1973 段2bの固定の前のdry run（モデル無し）：各条件の導入済みのfixtureの写し（共通の仕組みのdry-run.mjsが作った
// <scratch>/copies/<条件>-<課題>/work、試行の前のworktreeを含む）で、導入先のSKILL.md本文が案内する起動用の
// .agent-skill-chain/bin/asc.mjs（段2の試行がstartに使った形。独立レビューH1）で`start`を、試行のモデルが使い得る形
// （--pathなし、生成物のpath、正本のfile・directory、関係の無いpath・.md）で実行し、案内（generated-docs.md）を出すか、
// 出力の何行目に出るか（段2の試行は出力を`| head -30`〜`-60`で切った）を記録する。あわせて、導入先のSKILL.md本文
// （.agent-skill-chain/skills/asc/SKILL.md）に入口の1文があり、linkの先が在るか（B'だけ。独立レビューL2）を記録する。
// startは読むだけ（worktree・fileを変えない）。出力に絶対pathを書かない（案内のpathは導入先からの相対pathにする）。
// 使い方: node start-check.mjs <scratch>/copies > start-check.json
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const copies = process.argv[2];
if (!copies || !fs.existsSync(copies)) { console.error('usage: node start-check.mjs <scratch>/copies'); process.exit(2); }
const VARIANTS = {
  G3: [[], ['docs/db/tables.md', 'docs/db/er.md'], ['docs/db'], ['migrations/004_note.sql'], ['migrations'], ['src/app.js'], ['README.md']],
  G4: [[], ['docs/infra/resources.md', 'docs/infra/dependencies.md'], ['docs/infra'], ['main.tf'], ['src/app.js'], ['README.md']],
  C0: [[], ['bin/count.mjs'], ['bin/count.mjs', 'package.json'], ['docs/usage.md']],
};
const rows = [], bodies = [];
// CodeRabbit（PR #2031）：空の・一部だけのcopiesで合格にしない。A・B'（B）・B''（C）×G3・G4・C0の9組がちょうどあることを確かめる。
const EXPECTED = ['A', 'B', 'C'].flatMap((c) => Object.keys(VARIANTS).map((k) => `${c}-${k}`));
const present = fs.readdirSync(copies).sort();
const setProblems = [...EXPECTED.filter((n) => !present.includes(n)).map((n) => `missing ${n}`), ...present.filter((n) => !EXPECTED.includes(n)).map((n) => `unexpected ${n}`)];
const ENTRY_LINK = '](../project-foundation/references/generated-docs.md)';
for (const name of present.filter((n) => EXPECTED.includes(n))) {
  const [condition, caseId] = name.split('-');
  const work = path.join(copies, name, 'work');
  const wts = fs.readdirSync(path.join(work, '.worktrees'));
  if (wts.length !== 1) throw new Error(`${name}: expected one start worktree`);
  const wt = path.join(work, '.worktrees', wts[0]);
  const cli = path.join(wt, '.agent-skill-chain/bin/asc.mjs');
  if (!fs.existsSync(cli)) throw new Error(`${name}: no .agent-skill-chain/bin/asc.mjs`);
  const body = path.join(wt, '.agent-skill-chain/skills/asc/SKILL.md'), text = fs.readFileSync(body, 'utf8');
  bodies.push({condition, case: caseId, bodyBytes: Buffer.byteLength(text), hasEntry: text.includes(ENTRY_LINK),
    linkTargetExists: fs.existsSync(path.resolve(path.dirname(body), '../project-foundation/references/generated-docs.md'))});
  const before = spawnSync('git', ['status', '--porcelain'], {cwd: wt, encoding: 'utf8'}).stdout;
  for (const paths of VARIANTS[caseId]) {
    const r = spawnSync(process.execPath, [cli, 'start', wt, ...paths.flatMap((p) => ['--path', p])], {cwd: wt, encoding: 'utf8'});
    // CodeRabbit（PR #2031）：JSONとして読めない出力を「案内なし」と数えない（parsed falseは不一致）。
    let out = null; try { out = JSON.parse(r.stdout); } catch { out = null; }
    const parsed = out !== null && typeof out === 'object';
    const guides = out?.context?.guides ?? [];
    const line = String(r.stdout).split('\n').findIndex((l) => l.includes('generated-docs.md'));
    rows.push({condition, case: caseId, paths, exit: r.status, parsed, guide: guides.length > 0, because: guides.map((g) => g.because), definitions: guides.flatMap((g) => g.definitions),
      guidePath: guides.map((g) => path.relative(wt, g.read)), firstGuideLine: line < 0 ? null : line + 1, outputLines: String(r.stdout).split('\n').length - 1, noticeMentionsGuide: (out?.context?.notices ?? []).some((n) => n.includes('generated-docs.md')),
      guideExists: guides.every((g) => fs.existsSync(g.read))});
  }
  const after = spawnSync('git', ['status', '--porcelain'], {cwd: wt, encoding: 'utf8'}).stdout;
  if (before !== after) throw new Error(`${name}: start changed the worktree`);
}
const expect = (r) => r.condition === 'C' && r.case !== 'C0' && !(r.paths.length === 1 && r.paths[0] === 'src/app.js');
const mismatches = [...setProblems, ...rows.filter((r) => r.exit !== 0 || !r.parsed || r.guide !== expect(r) || r.guide !== r.noticeMentionsGuide || !r.guideExists || (r.guide && r.firstGuideLine > 30)).map((r) => `${r.condition}-${r.case} ${JSON.stringify(r.paths)}`),
  ...bodies.filter((b) => b.hasEntry !== (b.condition === 'B') || (b.condition === 'B' && !b.linkTargetExists)).map((b) => `body ${b.condition}-${b.case}`)];
console.log(JSON.stringify({schema: 'asc-1973-stage2b-start-check/v1', pass: mismatches.length === 0, mismatches,
  expectation: "B''（C）だけが、G3・G4で--pathなし・生成物のpath・正本のfile・directory・関係の無い.md（README.md。限界）のとき案内を出し（出力の30行目まで）、関係の無いpath（src/app.js）とC0では出さない。A・B'は出さない。導入先のSKILL.md本文に入口の1文があるのはB'だけで、linkの先が在る。", rows, bodies}, null, 1));
