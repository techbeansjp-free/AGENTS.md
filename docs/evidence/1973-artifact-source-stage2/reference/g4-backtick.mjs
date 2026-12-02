// #1973段2の参考の再採点（判定に使わない。測定の後に作った。固定した規則・採点を変えない）。
// G4の生成物の表の行（先頭の空白を除いて|で始まる行）からcode spanのbacktickだけを除き、Mermaidの行等は変えずに、
// 固定したscore/measure.mjsのcorrectnessで1回目（followup-before/）とfollow-upの後（meta.jsonのstartDir）を採点する。
// 使い方: node g4-backtick.mjs <config/score/measure.mjsの絶対path> <runs-root> <新しい一時directory> > g4-backtick.json
import fs from 'node:fs'; import path from 'node:path';
const [measurePath, runs, tmp] = process.argv.slice(2);
if (!measurePath || !runs || !tmp || fs.existsSync(tmp)) { console.error('usage: node g4-backtick.mjs <measure.mjs> <runs-root> <new-tmp-dir>'); process.exit(2); }
const {correctness} = await import(measurePath);
const unquote = (text) => text.split('\n').map((l) => (l.trimStart().startsWith('|') ? l.replace(/`([^`]*)`/g, '$1') : l)).join('\n');
const trials = [];
for (const name of fs.readdirSync(runs).filter((n) => /^[AB]-G4-\d+$/.test(n)).sort()) {
  const dir = path.join(runs, name);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  if (!meta.startDir) throw new Error(`no startDir: ${name}`);
  const r = {name};
  for (const [point, root] of [['before', path.join(dir, 'followup-before')], ['after', path.join(dir, 'work', meta.startDir)]]) {
    const dst = path.join(tmp, name, point, 'docs', 'infra');
    fs.mkdirSync(dst, {recursive: true});
    for (const f of ['resources.md', 'dependencies.md']) {
      const s = path.join(root, 'docs', 'infra', f);
      if (fs.existsSync(s)) fs.writeFileSync(path.join(dst, f), unquote(fs.readFileSync(s, 'utf8')));
    }
    const c = correctness('G4', path.join(tmp, name, point), point);
    r[point] = {pass: c.pass, tp: c.truePositives, den: c.denominator, fp: c.falsePositives?.length, falsePositives: c.falsePositives, missing: c.missing, claim: c.completenessClaimError, dyn: c.dynamicShown};
  }
  trials.push(r);
}
console.log(JSON.stringify({schema: 'asc-1973-stage2-g4-backtick-reference/v1', note: '参考（判定に使わない）。G4の生成物の表の行からcode spanのbacktickだけを除き、固定したscore/measure.mjsのcorrectnessで採点した。Mermaidの行は変えない。', trials}, null, 1));
