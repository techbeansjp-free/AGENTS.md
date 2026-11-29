// run-gen.mjs・summarize.mjsが共有する台帳の読取りと、作業directoryの外の判定。依存なし。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 台帳：起動の前に予約の行（costSource: pending、costUsd: 予約額）を書き、終わったら確定の行を書く。
// 集計は条件・回ごとに確定の行を優先し、確定の無い予約は予約額で数える（中断しても費用が台帳から漏れない）。
export const readLedger = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
// 鍵はcase・条件・回（本番は1つの台帳に複数のcaseを書く）。
export const runKey = (e) => `${e.case}/${e.condition}-r${e.rep}`;
export function ledgerRuns(entries) {
  const runs = new Map();
  for (const e of entries) {
    const k = runKey(e);
    const cur = runs.get(k);
    if (!cur || cur.costSource === 'pending') runs.set(k, e);
  }
  return runs;
}
export const ledgerTotal = (file) => [...ledgerRuns(readLedger(file)).values()].reduce((a, e) => a + (e.costUsd ?? 0), 0);

// rootsのどれかの中か（相対pathは最後のrootから解決し、実pathでも比べる）。
export function outsideOf(roots, p) {
  if (typeof p !== 'string' || !p) return false;
  // ~はHOMEへ展開する（Claude Codeのfile toolと同じ）。
  const q = p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
  const abs = path.resolve(roots[roots.length - 1], q);
  const cands = [abs];
  try { cands.push(fs.realpathSync(abs)); } catch { /* 無いpath */ }
  return !cands.some((c) => roots.some((r) => c === r || c.startsWith(r + path.sep)));
}

// skillsのdirectoryの下のSkillの名前（directoryの名前とSKILL.mdのfrontmatterのname）。symlinkも辿る。
export function skillNamesIn(root, depth = 0, out = new Set()) {
  if (depth > 4 || !fs.existsSync(root)) return [...out].sort();
  for (const n of fs.readdirSync(root)) {
    const p = path.join(root, n);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (!st.isDirectory()) continue;
    const f = path.join(p, 'SKILL.md');
    if (fs.existsSync(f)) {
      out.add(n);
      const m = /^---\s*\n([\s\S]*?)\n---/.exec(fs.readFileSync(f, 'utf8'));
      const nm = m && /^name:\s*["']?([^"'\n]+?)["']?\s*$/m.exec(m[1]);
      if (nm) out.add(nm[1].trim());
    } else skillNamesIn(p, depth + 1, out);
  }
  return [...out].sort();
}

// 予約の行を書いたprocessがまだ動いているか（並行の実行中の予約と、中断で残った予約を分ける）。
export const pidAlive = (pid) => { if (!Number.isInteger(pid)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
