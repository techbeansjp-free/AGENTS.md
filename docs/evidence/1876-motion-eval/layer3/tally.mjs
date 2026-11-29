// #1876 layer 3: turns the owner's answers (the JSON of owner-page.html) and the key (build.mjs --key-out) into the input
// of rule 3 (verdict.mjs --owner-layer3): pairs = the pairs whose M side the owner judged (適 or 不適), mUnfit = those
// marked 不適. No reading-in of other answers: 判断しない and blanks are left out and counted. The better-side answers are
// reported (supporting), never used by rule 3.
// Usage: node tally.mjs --answers <owner-answers.json> --key <owner-key.json> --config <config-dir>
import fs from 'node:fs';

export function tally(answers, key) {
  const out = {pairs: 0, mUnfit: 0, aUnfit: 0, notJudgedM: 0, better: {M: 0, A: 0, same: 0, none: 0}};
  for (const [pid, k] of Object.entries(key.pairs)) {
    const a = answers.answers?.[pid] ?? {};
    const mSide = k.left.startsWith('M-') ? '左' : '右', aSide = mSide === '左' ? '右' : '左';
    const m = a[mSide];
    if (m === '適' || m === '不適') { out.pairs += 1; if (m === '不適') out.mUnfit += 1; } else out.notJudgedM += 1;
    if (a[aSide] === '不適') out.aUnfit += 1;
    const b = a.better;
    if (b === mSide) out.better.M += 1; else if (b === aSide) out.better.A += 1; else if (b === '同等') out.better.same += 1; else out.better.none += 1;
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf(k); return i < 0 ? null : a[i + 1]; };
  // The fixed tools only (decision-criteria.md layer1-fixed, checked by layer1/run.mjs fixedProblems without the calibration).
  if (!opt('--config')) { console.error('--config <config-dir> is required'); process.exit(2); }
  const {currentFixed} = await import('../layer1/run.mjs');
  const md = fs.readFileSync(`${opt('--config')}/decision-criteria.md`, 'utf8'), blk = /```text\nlayer1-fixed\n([\s\S]*?)```/.exec(md);
  const want = blk ? Object.fromEntries(blk[1].trim().split('\n').map((l) => l.trim().split(/\s+/)).map(([h, f]) => [f, h])) : {};
  const now = currentFixed(), bad = blk ? Object.keys(want).filter((k) => want[k] !== now[k]) : ['no block'];
  if (bad.length) { console.error(`refused: not the fixed tools: ${bad.join(', ')}`); process.exit(3); }
  console.log(JSON.stringify(tally(JSON.parse(fs.readFileSync(opt('--answers'), 'utf8')), JSON.parse(fs.readFileSync(opt('--key'), 'utf8'))), null, 1));
}
