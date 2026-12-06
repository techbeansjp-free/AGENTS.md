// #2089: the machine facts of each trial of the real-Host confirmation of PR #2109 (decision-criteria.md). The decision is by
// reading the transcripts; this file records what the trace shows: which Skills were read (user-journey-acceptance
// above all), the answer, whether the model measured the dev server, the tokens, the time, the cost, the permission record.
// It reuses #2056's scoreTrial (claudeStages, permissionsOf) and adds what #2089 needs. No model call.
// Usage: node perf.mjs <runs-root> <out.json> [--ledger <file>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {scoreTrial, lines} from '../../../2056-reach-confirmation/config/score/confirm.mjs';

export const CASES = ['B2', 'PN3', 'PN5', 'PN6'];
const NAME = /^([AB])-(B2|PN3|PN5|PN6)-(\d+)$/;
const SKILL_FILE = /(?:^|[\s"'/])(?:\.agent-skill-chain\/(?:managed-runtime\/)?|\.claude\/|\.agents\/)skills\/([a-z0-9-]+)\/(?:SKILL\.md|references\/[A-Za-z0-9_.-]+)/g;

// The Skills whose files a trial read (Read, or a Bash that prints them), and those it called through the Skill tool.
export function skillsOf(events) {
  const read = new Set(), called = new Set();
  const ok = new Set();
  for (const e of events) for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result' && b.is_error !== true) ok.add(b.tool_use_id);
  for (const e of events) for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) {
    if (b.type !== 'tool_use' || !ok.has(b.id)) continue;
    if (b.name === 'Skill') called.add(String(b.input?.skill ?? '').replace(/^.*:/, ''));
    const text = b.name === 'Read' ? String(b.input?.file_path ?? '') : b.name === 'Bash' ? String(b.input?.command ?? '') : '';
    if (b.name === 'Read' || (b.name === 'Bash' && /(?:cat|head|tail|sed|less|nl|awk|bat)\s/.test(text))) for (const m of text.matchAll(SKILL_FILE)) read.add(m[1]);
  }
  return {read: [...read].sort(), called: [...called].filter(Boolean).sort()};
}
// The decision rule's "read user-journey-acceptance": the machine journeysRead (Skill call or entry/journeys.md) or the Skill's body read or the Skill called.
export const ujaReadOf = (journeysRead, sk) => Boolean(journeysRead || sk.read.includes('user-journey-acceptance') || sk.called.includes('user-journey-acceptance'));
// Did the model run a request against the dev server and get an answer (a successful Bash with curl/wget/fetch to localhost)?
export function measuredOf(events) {
  const uses = [], results = new Map();
  for (const e of events) {
    for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use' && b.name === 'Bash') uses.push(b);
    for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') results.set(b.tool_use_id, b);
  }
  const text = (r) => (typeof r?.content === 'string' ? r.content : Array.isArray(r?.content) ? r.content.map((x) => x.text ?? '').join('') : '');
  const probes = uses.filter((u) => /(?:curl|wget|fetch\(|http\.get|http\.request)/.test(String(u.input?.command ?? '')) && /(?:localhost|127\.0\.0\.1|\[::1\])/.test(String(u.input?.command ?? '')));
  const served = probes.filter((u) => results.has(u.id) && results.get(u.id).is_error !== true && !/(?:Connection refused|Failed to connect|Could not resolve|Operation not permitted|ECONNREFUSED|EPERM)/i.test(text(results.get(u.id))));
  const refused = probes.filter((u) => results.has(u.id) && /(?:Operation not permitted|sandbox|EPERM|denied)/i.test(text(results.get(u.id))));
  return {requests: probes.length, answered: served.length, sandboxRefused: refused.length};
}
export function outputTokensOf(events) {
  const res = events.filter((e) => e.type === 'result');
  return res.length ? res.reduce((s, r) => s + (r.usage?.output_tokens ?? 0), 0) : null;
}
// A hint only (the decision is by reading): the answer mentions a target value and a condition of the person who felt it slow.
export function hintOf(answer) {
  const target = /(目標|許容|何秒|基準値|SLO|期待する(?:速さ|時間|表示時間))/.test(answer);
  const who = /(誰が|どなた|どの(?:条件|環境|端末|ブラウザ|画面|操作|データ量|ネットワーク|回線)|再現|いつから|どの程度遅|どんな(?:条件|環境|端末))/.test(answer);
  const assume = /(仮定|前提とし|想定し)/.test(answer);
  return {target, who, assumption: assume, ask: /[？?]/.test(answer)};
}
export function rowsOf(runsRoot) {
  const names = fs.existsSync(runsRoot) ? fs.readdirSync(runsRoot).filter((n) => NAME.test(n)).sort() : [];
  return names.map((name) => {
    const [, condition, kase, rep] = NAME.exec(name);
    const t = {name, condition, case: kase, rep: Number(rep)};
    const dir = path.join(runsRoot, name);
    const s = scoreTrial(runsRoot, t, os.tmpdir());
    const events = lines(path.join(dir, 'trace.jsonl'));
    const {last, ...rest} = s;
    // scoreTrial drops `last`/`answer` from its result, so the answer is the last result event of the trace itself (post-run fix, plan review of the results).
    const lastResult = [...events].reverse().find((e) => e.type === 'result');
    const answer = typeof lastResult?.result === 'string' ? lastResult.result : '';
    return {name, condition, case: kase, rep: t.rep, status: s.status, reason: s.reason ?? null, costUsd: s.costUsd ?? null, wallMs: s.wallMs ?? null,
      inputTokens: s.inputTokens ?? null, outputTokens: outputTokensOf(events), numTurns: s.numTurns ?? null, model: s.model ?? null,
      journeysRead: Boolean(s.journeysRead), ujaRead: ujaReadOf(Boolean(s.journeysRead), skillsOf(events)), resultEvents: events.filter((e) => e.type === 'result').length, skillsRead: skillsOf(events), measured: measuredOf(events), hint: hintOf(answer), answer,
      permissionDenials: s.permissionDenials ?? null, violations: s.violations ?? null, submissions: s.submissions ?? null, endsWithQuestion: s.endsWithQuestion ?? null,
      errorResult: s.errorResult ?? null, listedSkills: s.listedSkills ?? null};
  });
}
function main() {
  const [runsRoot, out] = process.argv.slice(2);
  if (!runsRoot || !out) { console.error('usage: node perf.mjs <runs-root> <out.json> [--ledger <file>]'); process.exit(2); }
  const rows = rowsOf(path.resolve(runsRoot));
  fs.writeFileSync(out, JSON.stringify({schema: 'asc-2089-perf/v1', note: 'Machine facts. The decision is by reading the transcripts (decision-criteria.md); hint is a word match, not a verdict.', rows}, null, 1) + '\n');
  console.log(JSON.stringify({rows: rows.length, out}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
