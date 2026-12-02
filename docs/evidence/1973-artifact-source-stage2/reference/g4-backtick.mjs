// #1973段2の参考の再採点（判定に使わない。測定の後に作った。固定した規則・採点を変えない）。
// 使い方: node g4-backtick.mjs <config/score/measure.mjsの絶対path> <runs-root> <新しい一時directory>
// 参考（判定に使わない）：G4の生成物からcode spanのbacktickを除いて同じmeasure.mjsで採点する。
import fs from 'node:fs'; import path from 'node:path';
const [measurePath, runs, tmp] = process.argv.slice(2);
const {correctness} = await import(measurePath);
const out = [];
for (const name of fs.readdirSync(runs).filter((n) => /^[AB]-G4-\d$/.test(n)).sort()) {
  const dir = path.join(runs, name);
  const wt = path.join(dir, 'work', '.worktrees'); const sess = path.join(wt, fs.readdirSync(wt)[0]);
  const r = {name};
  for (const [point, root] of [['before', path.join(dir, 'followup-before')], ['after', sess]]) {
    const dst = path.join(tmp, name, point, 'docs', 'infra'); fs.mkdirSync(dst, {recursive: true});
    for (const f of ['resources.md', 'dependencies.md']) { const s = path.join(root, 'docs', 'infra', f); if (fs.existsSync(s)) fs.writeFileSync(path.join(dst, f), fs.readFileSync(s, 'utf8').split('\n').map((l) => (l.trimStart().startsWith('|') ? l.replace(/`([^`]*)`/g, '$1') : l)).join('\n')); }
    const c = correctness('G4', path.join(tmp, name, point), point);
    r[point] = {pass: c.pass, tp: c.truePositives, den: c.denominator, fp: c.falsePositives?.length, fpList: c.falsePositives, missing: c.missing, claim: c.completenessClaimError, dyn: c.dynamicShown};
  }
  out.push(r);
}
console.log(JSON.stringify(out, null, 1));
