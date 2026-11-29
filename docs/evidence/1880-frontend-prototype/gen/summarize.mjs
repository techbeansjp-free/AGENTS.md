// 試行の生の記録（meta.json）から公開する要約を作る。台帳はruns-rootに依らない results/ledger.jsonl で、写さない。
// 合計は条件・回ごとに確定の行を優先して数える（予約の行と二重に数えない）。
// Usage: node summarize.mjs <runs-root> <results-dir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readLedger, ledgerRuns} from './lib.mjs';

const [runsRoot, resultsDir] = process.argv.slice(2);
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const trials = [];
for (const c of fs.readdirSync(runsRoot, {withFileTypes: true}).filter((e) => e.isDirectory())) {
  for (const t of fs.readdirSync(path.join(runsRoot, c.name)).sort()) {
    const d = path.join(runsRoot, c.name, t);
    const metaFile = path.join(d, 'meta.json');
    if (!fs.existsSync(metaFile)) continue;
    const m = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const u = m.usage ?? {};
    trials.push({case: m.case, condition: m.condition, rep: m.rep, model: m.model, initModel: m.initModel, ascCommit: m.ascCommit,
      exit: m.exit, resultSubtype: m.resultSubtype, isError: m.isError, costUsd: m.costUsd, wallMs: m.wallMs, durationMs: m.durationMs, numTurns: m.numTurns,
      inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null, cacheReadTokens: u.cache_read_input_tokens ?? null, cacheCreationTokens: u.cache_creation_input_tokens ?? null,
      modelUsage: m.modelUsage, toolCounts: m.toolCounts, skillCalls: m.skillCalls, permissionDenials: m.permissionDenials,
      initTools: m.initTools, initSkillsCount: Array.isArray(m.initSkills) ? m.initSkills.length : null, initPlugins: m.initPlugins, initMcp: m.initMcp,
      changedFiles: m.changedFiles.map((f) => f.path).filter((p) => !p.startsWith('.claude/')),
      streamSha256: m.streamSha256, metaSha256: sha(metaFile)});
  }
}
fs.mkdirSync(resultsDir, {recursive: true});
fs.writeFileSync(path.join(resultsDir, 'trials.json'), JSON.stringify({schema: 'asc-1880-trials/v1', trials}, null, 1) + '\n');
const ledger = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'results', 'ledger.jsonl');
const runs = ledgerRuns(readLedger(ledger));
const total = [...runs.values()].reduce((a, e) => a + (e.costUsd ?? 0), 0);
const pending = [...runs.values()].filter((e) => e.costSource === 'pending').map((e) => `${e.condition}-r${e.rep}`);
if (pending.length) console.error(`確定していない予約: ${pending.join(', ')}（予約額で数えた）`);
console.log(JSON.stringify({trials: trials.map((t) => [t.condition, t.costUsd, t.numTurns, t.wallMs, t.resultSubtype]), ledgerTotalUsd: Number(total.toFixed(4))}));
