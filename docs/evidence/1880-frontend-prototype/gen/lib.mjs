// run-gen.mjs・summarize.mjsが共有する台帳の読取りと、作業directoryの外の判定。依存なし。
import fs from 'node:fs';
import path from 'node:path';

// 台帳：起動の前に予約の行（costSource: pending、costUsd: 予約額）を書き、終わったら確定の行を書く。
// 集計は条件・回ごとに確定の行を優先し、確定の無い予約は予約額で数える（中断しても費用が台帳から漏れない）。
export const readLedger = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
export function ledgerRuns(entries) {
  const runs = new Map();
  for (const e of entries) {
    const k = `${e.condition}-r${e.rep}`;
    const cur = runs.get(k);
    if (!cur || cur.costSource === 'pending') runs.set(k, e);
  }
  return runs;
}
export const ledgerTotal = (file) => [...ledgerRuns(readLedger(file)).values()].reduce((a, e) => a + (e.costUsd ?? 0), 0);

// rootsのどれかの中か（相対pathは最後のrootから解決し、実pathでも比べる）。
export function outsideOf(roots, p) {
  if (typeof p !== 'string' || !p) return false;
  const abs = path.resolve(roots[roots.length - 1], p);
  const cands = [abs];
  try { cands.push(fs.realpathSync(abs)); } catch { /* 無いpath */ }
  return !cands.some((c) => roots.some((r) => c === r || c.startsWith(r + path.sep)));
}
