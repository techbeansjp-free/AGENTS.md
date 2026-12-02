// #1956 段0: counts the compactions in the local Claude Code session records of this repository, the context size at
// each one, and the tokens and estimated USD of rebuilding the context right after it. No model call; the records are
// only read. Reuses the sources, reading and pricing of #1967 (../1967-real-usage/aggregate.mjs); only the compaction
// boundary (a "system" record with subtype "compact_boundary", which readSession does not keep) is read here.
// The output holds aggregate numbers, dates, roles and model IDs only: no transcript text, path, session id or name.
// Usage:
//   node compaction.mjs --projects <Claude Code projects dir> [--repo <repo root>] [--until <ISO time>] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sourcesOf, readSession, usdOf} from '../1967-real-usage/aggregate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The owner's criterion to go on to 段1 (#1956, owner's decision 2026-12-02), fixed before the aggregation: at least
// 10 compactions, and the rebuild USD at least 2% of the USD of the whole period.
export const CRITERION = {minCompactions: 10, minRebuildShareOfTotalUsd: 0.02};
// The rebuild: the input and cache write tokens of the first 10 responses after a compaction (#1956 Phase 0 plan),
// cut at the next compaction of the same session.
export const WINDOW = 10;

const ms = (t) => { const v = Date.parse(t ?? ''); return Number.isFinite(v) ? v : null; };
const parse = (text) => String(text).split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

// The compaction boundaries of one session file, before the cutoff, in time order.
export function boundariesOf(text, cutoff = null) {
  return parse(text)
    .filter((r) => r.type === 'system' && r.subtype === 'compact_boundary' && (!cutoff || !r.timestamp || ms(r.timestamp) < cutoff))
    .map((r) => ({uuid: r.uuid ?? null, t: ms(r.timestamp), trigger: r.compactMetadata?.trigger ?? null, preTokens: r.compactMetadata?.preTokens ?? null, postTokens: r.compactMetadata?.postTokens ?? null, version: r.version ?? null}))
    .sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
}

// The estimated USD of the input and cache write tokens of a message only (output and cache read are not a rebuild).
export const rebuildUsdOf = (m, pricing) => usdOf({model: m.model, usage: {input_tokens: m.usage?.input_tokens ?? 0, cache_creation_input_tokens: m.usage?.cache_creation_input_tokens ?? 0, cache_creation: m.usage?.cache_creation}}, pricing);
const rebuildTokensOf = (m) => (m.usage?.input_tokens ?? 0) + (m.usage?.cache_creation_input_tokens ?? 0);

// One compaction's rebuild: the first WINDOW responses after it and before the next compaction of the same session.
export function rebuildOf(b, next, msgs, pricing) {
  const win = msgs.filter((m) => m.start !== null && b.t !== null && m.start > b.t && (!next || next.t === null || m.start < next.t)).sort((x, y) => x.start - y.start).slice(0, WINDOW);
  let tokens = 0, usd = 0, usdAll = 0, unpriced = 0;
  for (const m of win) {
    tokens += rebuildTokensOf(m);
    const r = rebuildUsdOf(m, pricing), a = usdOf(m, pricing);
    if (r === null || a === null) unpriced++; else { usd += r; usdAll += a; }
  }
  return {responses: win.length, firstCacheWrite: win[0]?.usage?.cache_creation_input_tokens ?? null, tokens, usd, usdAllOfWindow: usdAll, unpriced, models: [...new Set(win.map((m) => m.model).filter(Boolean))]};
}

const round = (x, d = 4) => Number(Number(x).toFixed(d));
const median = (xs) => { const v = xs.filter((x) => typeof x === 'number').sort((p, q) => p - q); if (!v.length) return null; const h = Math.floor(v.length / 2); return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
const stats = (xs) => { const v = xs.filter((x) => typeof x === 'number'); return v.length ? {min: Math.min(...v), median: median(v), max: Math.max(...v)} : null; };
const countBy = (xs, f) => xs.reduce((o, x) => { const k = String(f(x)); o[k] = (o[k] ?? 0) + 1; return o; }, {});

export function aggregate(files, {pricing, cutoff = null}) {
  const seen = new Map(), rows = [];
  let messages = 0, totalUsd = 0, unpricedMessages = 0, rebuildLikeUsd = 0, from = Infinity, to = -Infinity;
  const sources = {};
  for (const f of files) {
    const text = fs.readFileSync(f.file, 'utf8');
    const s = readSession(text, {role: f.role, cutoff, meta: f.meta});
    // A session without a response is not a source (as #1967); its boundaries are still counted below.
    if (s.msgs.length) sources[s.role] = (sources[s.role] ?? 0) + 1;
    for (const m of s.msgs) {
      messages++;
      if (m.start !== null) from = Math.min(from, m.start);
      if (m.end !== null) to = Math.max(to, m.end);
      const u = usdOf(m, pricing), r = rebuildUsdOf(m, pricing);
      if (u === null) unpricedMessages++; else { totalUsd += u; rebuildLikeUsd += r ?? 0; }
    }
    const bs = boundariesOf(text, cutoff);
    bs.forEach((b, i) => {
      const row = {date: b.t === null ? null : new Date(b.t).toISOString().slice(0, 10), role: s.role, trigger: b.trigger, version: b.version, preTokens: b.preTokens, postTokens: b.postTokens, ...rebuildOf(b, bs[i + 1], s.msgs, pricing)};
      // A resumed or forked session may copy the same boundary record into another file: counted once, with the window
      // of the copy that has more responses after it (not the first file read).
      if (b.uuid && seen.has(b.uuid)) { const j = seen.get(b.uuid); if (row.responses > rows[j].responses) rows[j] = row; return; }
      if (b.uuid) seen.set(b.uuid, rows.length);
      rows.push(row);
    });
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || (b.preTokens ?? 0) - (a.preTokens ?? 0));
  const rebuildUsd = rows.reduce((a, r) => a + r.usd, 0);
  const share = totalUsd ? rebuildUsd / totalUsd : null;
  const meets = rows.length >= CRITERION.minCompactions && share !== null && share >= CRITERION.minRebuildShareOfTotalUsd;
  return {
    schema: 'asc-1956-compaction-stage0/v1',
    period: {from: Number.isFinite(from) ? new Date(from).toISOString() : null, to: Number.isFinite(to) ? new Date(to).toISOString() : null},
    sources,
    estimate: 'USD is estimated from tokens and list prices (not a billed amount); the pricing and the scope are those of #1967 aggregate.mjs',
    totals: {messages, usdEstimate: round(totalUsd), unpricedMessages, inputAndCacheWriteUsdEstimate: round(rebuildLikeUsd)},
    compactions: {
      count: rows.length,
      byTrigger: countBy(rows, (r) => r.trigger),
      byRole: countBy(rows, (r) => r.role),
      preTokens: stats(rows.map((r) => r.preTokens)),
      postTokens: stats(rows.map((r) => r.postTokens)),
      rebuild: {window: WINDOW, tokens: rows.reduce((a, r) => a + r.tokens, 0), usdEstimate: round(rebuildUsd), shareOfTotalUsd: share === null ? null : round(share), usdAllOfWindows: round(rows.reduce((a, r) => a + r.usdAllOfWindow, 0)), shortWindows: rows.filter((r) => r.responses < WINDOW).length, unpricedResponses: rows.reduce((a, r) => a + r.unpriced, 0)},
    },
    criterion: {...CRITERION, meets, decision: meets ? '段1へ進む' : '保留として閉じる'},
    rows: rows.map((r) => ({...r, usd: round(r.usd), usdAllOfWindow: round(r.usdAllOfWindow)})),
  };
}

function args(argv) { const a = {}; for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') ? true : argv[++i]; return a; }
export function run(a) {
  if (!a.projects) throw new Error('--projects <Claude Code projects directory> is required');
  const repo = a.repo ?? path.dirname(spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {cwd: HERE, encoding: 'utf8'}).stdout.trim());
  const pricing = JSON.parse(fs.readFileSync(path.join(HERE, '../1932-asc-overhead/config/conditions.json'), 'utf8')).overhead.pricing;
  const cutoff = a.until ? Date.parse(a.until) : null;
  // The same role rule as the "const role = ..." line of #1967 aggregate.mjs run() (eval: scratchpad, review-host:
  // worktree, subagent, main; readSession refines subagent and review-host). Change both together.
  const files = sourcesOf(a.projects, repo).map((s) => ({...s, role: s.kind === 'eval' ? 'eval' : s.kind === 'worktree' ? 'review-host' : s.sub ? 'subagent' : 'main'}));
  return aggregate(files, {pricing, cutoff});
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = run(args(process.argv.slice(2)));
  const {rows, ...head} = out;
  const json = `${JSON.stringify(head, null, 1).replace(/\n}$/, ',')}\n "rows": [\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n ]\n}\n`;
  JSON.parse(json);
  const a = args(process.argv.slice(2));
  if (a.out) fs.writeFileSync(a.out, json); else process.stdout.write(json);
}
