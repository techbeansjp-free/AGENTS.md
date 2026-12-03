// #2028 criterion 4: readings added after the fixation (not the fixed rule; ../README.md 基準4の結果). Two readings from
// the raw trial records of both Hosts, read only, no model, no network:
//   startOnly  the bytes of the start JSON alone: the JSON object at the head of the output of a command running start
//              (after Claude Code's "Exit code N" line), up to its closing brace. Output of commands chained after it
//              (&&, ;, |) is left out: the fixed scorer counted the whole output (Codex T-G4-1 25,995 B). An output cut
//              before the closing brace (the agent piped start into head) is counted as truncated, and an output that
//              does not begin with the start JSON (another command printed first, start failed, stderr first) as skipped; both are left out of the size and counted. Per cell and case the largest complete start JSON and its increase over A's largest of the same
//              case; the cell's increase is the largest over the cases that both have.
//   hookReach  (Claude Code, cell P) whether the PreToolUse additionalContext reached the model, beyond the hook having
//              emitted it (score/reach.mjs cHook). The trials keep no debug.log, so the evidence is the input tokens:
//              per model call with an edit tool, the jump to the next call minus the characters of the call and its
//              results (editCalls). Each hooked call of P is compared with the edit calls without the guidance of
//              the same case and tools in the applicable trials of every cell (excess over their median jump). Also
//              whether the model's later text names the guidance.
// Usage: node after-fixation.mjs <claude-runs-root|-> <codex-runs-root|-> <out.json>
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {lines, APPLICABLE, CELLS} from './config/score/reach.mjs';

const START = /(?:asc|asc-v05)\.mjs["']?\s+start(?:\s|$)/;
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? x : x?.text ?? '')).join('\n') : '');
// The start JSON at the head of a command output: {bytes, complete} or null when the output does not begin with it.
export function leadingStartJson(out) {
  const t = String(out).replace(/^Exit code \d+\n/, '');
  if (!/^\{\s*"schema":\s*"asc-(?:worktree|project-start)\/v1"/.test(t)) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) return {bytes: Buffer.byteLength(t.slice(0, i + 1)) + 1, complete: true};
  }
  return {bytes: Buffer.byteLength(t), complete: false};
}

// Every start call's leading start JSON (the trailing newline of the JSON output is counted, as in a plain start call).
export function startOnlyBytes(host, events) {
  const outs = [];
  if (host === 'claude') {
    const res = new Map();
    for (const e of events) for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') res.set(b.tool_use_id, textOf(b.content));
    for (const e of events) for (const b of (e.type === 'assistant' ? e.message?.content ?? [] : [])) if (b.type === 'tool_use' && b.name === 'Bash' && START.test(String(b.input?.command ?? '')) && res.has(b.id)) outs.push(res.get(b.id));
  } else {
    for (const e of events) if (e.type === 'item.completed' && e.item?.type === 'command_execution' && START.test(e.item.command)) outs.push(String(e.item.aggregated_output ?? ''));
  }
  // A start call whose output does not begin with the start JSON (another command printed first, start failed, stderr
  // came first, or the command only names start) is kept as skipped.
  return outs.map((o) => leadingStartJson(o) ?? {skipped: true});
}

const GUIDE = 'ASCの案内（skills/asc/references/implementation.md#';
// Per model call that used an edit tool: the input tokens of the next model call minus this call's (the jump), and the
// characters that the next request adds for this call (its text, thinking and tool inputs, and the tool results). A
// character is counted as one token, an upper bound for this text, so the residual (jump - characters) is a lower bound
// of the context added outside the call and its results. hooked: a PreToolUse hook_response with the guidance came
// between the start of the call message and the next model call (parallel calls of one message run their hooks in it).
export function editCalls(events) {
  const total = (u) => (u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null);
  const ids = [], byId = new Map();
  events.forEach((e, i) => {
    if (e.type !== 'assistant' || !e.message?.id) return;
    if (!byId.has(e.message.id)) { byId.set(e.message.id, {first: i, last: i, blocks: [], usage: e.message.usage}); ids.push(e.message.id); }
    const m = byId.get(e.message.id); m.last = i; m.blocks.push(...(e.message.content ?? []));
  });
  const results = new Map();
  for (const e of events) for (const b of (e.type === 'user' ? e.message?.content ?? [] : [])) if (b.type === 'tool_result') results.set(b.tool_use_id, textOf(b.content));
  const out = [];
  ids.forEach((id, n) => {
    const m = byId.get(id), uses = m.blocks.filter((b) => b.type === 'tool_use');
    if (!uses.some((u) => /^(Edit|Write|MultiEdit)$/.test(u.name)) || n + 1 >= ids.length) return;
    const next = byId.get(ids[n + 1]);
    const between = events.slice(m.first, next.first);
    const hooked = between.some((e) => e.type === 'system' && e.subtype === 'hook_response' && /PreToolUse/.test(String(e.hook_event ?? '')) && JSON.stringify(e).includes(GUIDE));
    const chars = m.blocks.reduce((s, b) => s + (b.type === 'text' ? b.text.length : b.type === 'thinking' ? String(b.thinking ?? '').length : b.type === 'tool_use' ? JSON.stringify(b.input ?? {}).length : 0), 0)
      + uses.reduce((s, u) => s + (results.get(u.id)?.length ?? 0), 0);
    const jump = total(next.usage) - total(m.usage);
    out.push({tools: uses.map((u) => u.name), hooked, jump, chars, residual: jump - chars});
  });
  return out;
}
export function hookReach(events) {
  const responses = events.filter((e) => e.type === 'system' && e.subtype === 'hook_response' && /PreToolUse/.test(String(e.hook_event ?? '')) && JSON.stringify(e).includes(GUIDE));
  const later = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text)).join('\n');
  return {hookResponses: responses.length, calls: editCalls(events), quoted: /ASCの案内|implementation\.md#(?:実装と検証の実行|業務操作を単位にした実装と完了)/.test(later)};
}


function main() {
  const [claudeRoot, codexRoot, outFile] = process.argv.slice(2);
  if (!claudeRoot || !codexRoot || !outFile) { console.error('usage: node after-fixation.mjs <claude-runs-root|-> <codex-runs-root|-> <out.json>'); process.exit(2); }
  const result = {schema: 'asc-2028-after-fixation/v1', startOnly: {}, hookReach: {}};
  for (const [host, root] of [['claude', claudeRoot], ['codex', codexRoot]]) {
    if (root === '-') continue;
    const per = {}, truncated = {}, skipped = {};
    for (const c of CELLS) for (const k of APPLICABLE) for (let rep = 1; rep <= 3; rep++) {
      const dir = path.join(root, `${c}-${k}-${rep}`);
      if (!fs.existsSync(path.join(dir, 'trace.jsonl'))) continue;
      const found = startOnlyBytes(host, lines(path.join(dir, 'trace.jsonl')));
      ((per[c] ??= {})[k] ??= []).push(...found.filter((x) => x.complete).map((x) => x.bytes));
      ((truncated[c] ??= {})[k] ??= 0); truncated[c][k] += found.filter((x) => !x.skipped && !x.complete).length;
      ((skipped[c] ??= {})[k] ??= 0); skipped[c][k] += found.filter((x) => x.skipped).length;
    }
    const max = (xs) => (xs?.length ? Math.max(...xs) : null);
    const cells = {};
    for (const c of CELLS) {
      const byCase = {};
      for (const k of APPLICABLE) {
        const mc = max(per[c]?.[k]), ma = max(per.A?.[k]);
        byCase[k] = {max: mc, aMax: ma, increase: mc === null || ma === null ? null : mc - ma, complete: per[c]?.[k]?.length ?? 0, truncated: truncated[c]?.[k] ?? 0, skipped: skipped[c]?.[k] ?? 0};
      }
      const inc = Object.values(byCase).map((x) => x.increase).filter((x) => x !== null);
      cells[c] = {byCase, increase: inc.length ? Math.max(...inc) : null, withinCap: inc.length ? Math.max(...inc) <= 3000 : null};
    }
    result.startOnly[host] = cells;
    if (host === 'claude') {
      for (const k of APPLICABLE) for (let rep = 1; rep <= 3; rep++) {
        const dir = path.join(root, `P-${k}-${rep}`);
        if (!fs.existsSync(path.join(dir, 'trace.jsonl'))) continue;
        result.hookReach[`P-${k}-${rep}`] = hookReach(lines(path.join(dir, 'trace.jsonl')));
      }
      // Control (review M2, L2): every edit call without the guidance in the applicable trials of all cells (no cell but P
      // has the hook). Size-matched: for each hooked call, the controls of the same case and the same tools; the excess is
      // the hooked jump minus their median jump.
      const control = [];
      for (const c of CELLS) for (const k of APPLICABLE) for (let rep = 1; rep <= 3; rep++) {
        const f = path.join(root, `${c}-${k}-${rep}`, 'trace.jsonl');
        if (fs.existsSync(f)) control.push(...editCalls(lines(f)).filter((x) => !x.hooked).map((x) => ({trial: `${c}-${k}-${rep}`, case: k, ...x})));
      }
      const med = (xs) => { const t = [...xs].sort((x, y) => x - y); return t.length ? (t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2) : null; };
      const hooked = Object.entries(result.hookReach).flatMap(([t, v]) => v.calls.filter((x) => x.hooked).map((x) => {
        const k = t.split('-')[1], same = control.filter((y) => y.case === k && y.tools.join('+') === x.tools.join('+'));
        const m = med(same.map((y) => y.jump));
        return {trial: t, ...x, matchedControls: same.length, matchedMedianJump: m, excess: m === null ? null : x.jump - m};
      }));
      result.hookReachSummary = {hookedCalls: hooked, controlCalls: control,
        note: 'excess = hooked jump - median jump of the controls with the same case and tools. Controls whose own jump is far above their group (unexplained context) are kept and shown.'};
    }
  }
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify({startOnly: Object.fromEntries(Object.entries(result.startOnly).map(([h, cs]) => [h, Object.fromEntries(Object.entries(cs).map(([c, v]) => [c, v.increase]))]))}));
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
