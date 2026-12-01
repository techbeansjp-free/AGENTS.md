// Shared harness (#1995): rescoring after a measurement when a fixed module is found wrong (README "変更するとき").
// The official results (<config>/results/*, judged by the fixed harness of results/fixation.json) stay as recorded. After
// the module is fixed on main by a normal PR with tests, this collects the stored raw records again with the current
// (fixed) harness into <config>/results/rescored/ and writes rescore.json with the sha256 of every changed module at the
// fixation (fixed) and now (rescored). It never writes results/ itself, never edits fixation.json and does not bypass
// fixation.mjs check: judge.mjs still refuses the changed modules, so the rescored results carry no judge.json. Refused
// when rescored/ exists (written once), when a fixed file has uncommitted changes, when the ledger is not the fixation's,
// when no harness module differs from the fixation, when a config file differs (only harness modules may change), or when
// the raw records or the ledger are not the ones the official results were collected from (results/published.json
// rawRunsSha256 and ledger.jsonl sha256; PR review M-1). It writes into a new temporary directory and renames it to
// rescored/ only when everything is written, so a failure leaves no rescored/ (review L-2).
// Whether the rescored result counts is the owner's decision (#1932). Not a fixed module (test/harness.test.mjs NOT_FIXED).
// Usage: node rescore.mjs <runs-root> --ledger <file> --reason <text> --config <dir>
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {configDir} from './config.mjs';
import {differences, digests, lastRecord, uncommittedFixed, gitOut} from './fixation.mjs';
import * as ledgerOps from './ledger.mjs';

export const RESCORED = 'rescored';

// The refusals, from what main reads (pure; tested).
export function rescoreProblems({fx, diff, dirty, outExists, ledgerId, reason}) {
  const p = [];
  if (!fx?.records?.length) p.push('results/fixation.json has no record: there is no official result to rescore');
  if (outExists) p.push(`results/${RESCORED}/ exists: a rescoring is written once and never overwritten`);
  if (!reason) p.push('--reason is required (the wrong module and the PR that fixed it)');
  if (dirty) p.push(`fixed files have uncommitted changes (fix the module on main by a PR first):\n${dirty}`);
  if (fx?.records?.length && ledgerId !== lastRecord(fx).ledgerId) p.push(`the ledger ${ledgerId ?? '(no id)'} is not the fixation's ${lastRecord(fx).ledgerId}`);
  const other = (diff ?? []).filter((f) => !f.startsWith('harness/'));
  if (other.length) p.push(`the measurement's config differs from the fixation (${other.join(', ')}): only harness modules may change`);
  if (diff && !diff.length) p.push('no harness module differs from the fixation: the official result is already the same');
  return p;
}

// PR review M-1: the rescoring reads the same raw records and ledger as the official collection.
export function officialMatchProblems({published, rawRunsSha256, ledgerSha256}) {
  if (!published) return ['results/published.json is missing: the official collection cannot be matched'];
  const p = [];
  if (published.rawRunsSha256 !== rawRunsSha256) p.push(`the raw records (rawRunsSha256 ${rawRunsSha256}) are not the official ones (${published.rawRunsSha256})`);
  if (published.files?.['ledger.jsonl'] !== ledgerSha256) p.push(`the ledger (sha256 ${ledgerSha256}) is not the official one (${published.files?.['ledger.jsonl']})`);
  return p;
}

// rescore.json: the changed modules with both sha256 and where the official result is.
export function rescoreRecord({fx, diff, now, head, reason, rawRunsSha256 = null, ledgerSha256 = null, at = new Date().toISOString()}) {
  const fixed = lastRecord(fx);
  return {schema: 'asc-rescore/v1', stage: fixed.stage, reason, at, official: {results: 'results/', fixedAtCommit: fixed.fixedAtCommit, ledgerId: fixed.ledgerId, rawRunsSha256, ledgerSha256},
    rescoredAtCommit: head, modules: Object.fromEntries(diff.map((f) => [f, {fixed: fixed.files?.[f] ?? null, rescored: now[f] ?? null}])),
    note: 'Collected again from the stored raw records with the harness at rescoredAtCommit. The official results are unchanged; judge.mjs refuses the changed modules, so there is no judge.json here. Whether this result counts is the owner\'s decision (#1932).'};
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const runsRoot = argv[0] && !argv[0].startsWith('--') ? path.resolve(argv[0]) : null, ledger = opt('--ledger'), reason = opt('--reason');
  if (!runsRoot || !ledger) { console.error('usage: node rescore.mjs <runs-root> --ledger <file> --reason <text> --config <dir>'); process.exit(2); }
  const root = configDir();
  const results = path.join(root, 'results'), out = path.join(results, RESCORED);
  const fxFile = path.join(results, 'fixation.json');
  const fx = fs.existsSync(fxFile) ? JSON.parse(fs.readFileSync(fxFile, 'utf8')) : null;
  let dirty, head;
  try { dirty = uncommittedFixed(root); head = gitOut(['rev-parse', 'HEAD'], root); } catch (e) { console.error(`refused: ${e.message}`); process.exit(3); }
  const diff = fx?.records?.length ? differences(lastRecord(fx), root) : null;
  const p = rescoreProblems({fx, diff, dirty, outExists: fs.existsSync(out), ledgerId: ledgerOps.ledgerId(path.resolve(ledger)), reason});
  if (p.length) { console.error(`refused: ${p.join('; ')}`); process.exit(3); }
  const {collect, buildCollection} = await import('./collect.mjs');
  const lf = path.resolve(ledger);
  const {rawRunsSha256} = buildCollection(runsRoot, {ledger: lf});
  const ledgerSha256 = crypto.createHash('sha256').update(fs.readFileSync(lf)).digest('hex');
  const pubFile = path.join(results, 'published.json');
  const m = officialMatchProblems({published: fs.existsSync(pubFile) ? JSON.parse(fs.readFileSync(pubFile, 'utf8')) : null, rawRunsSha256, ledgerSha256});
  if (m.length) { console.error(`refused: ${m.join('; ')}`); process.exit(3); }
  const tmp = fs.mkdtempSync(path.join(results, `.${RESCORED}-`));
  let n;
  try {
    n = collect(runsRoot, tmp, {ledger: lf});
    const rec = rescoreRecord({fx, diff, now: digests(root), head, reason, rawRunsSha256, ledgerSha256});
    fs.writeFileSync(path.join(tmp, 'rescore.json'), JSON.stringify(rec, null, 1) + '\n');
    fs.renameSync(tmp, out);
  } catch (e) { fs.rmSync(tmp, {recursive: true, force: true}); throw e; }
  const rec = JSON.parse(fs.readFileSync(path.join(out, 'rescore.json'), 'utf8'));
  console.log(JSON.stringify({collected: n, out: `results/${RESCORED}/`, modules: Object.keys(rec.modules)}));
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(2); });
