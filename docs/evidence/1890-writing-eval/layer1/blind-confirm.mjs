// #1890 layer 1: the blind confirmation of the semi-automatic candidates (decision-criteria.md, review L6).
//   make: layer1.json (text-check.mjs batch) -> a sheet (markdown) where each trial is a blind id T<8 hex> (sha256 of the
//         seed and the trial name) grouped by case, each candidate listed with its note and units, and the key
//         (blind id -> trial). The worker sees the sheet only, decides each (blind id, candidate) as a violation or not, and
//         writes {schema, decisions: {"<T id>/<candidate id>": true|false}} (results/layer1-confirm-blind.json), committed
//         before `back` is run.
//   back: decisions + key -> results/layer1-confirm.json ({trial: {candidate: bool}}, the input of decide.mjs). Refuses a
//         missing or extra decision.
// The unit of a decision is one candidate of one trial; one defect counts once (a candidate that repeats a defect of
// another counted item of the same trial is decided false). No model call.
// Usage: node blind-confirm.mjs make <layer1.json> <sheet.md> <key.json> | back <decisions.json> <key.json> <confirm.json>
import fs from 'node:fs';
import crypto from 'node:crypto';

export const SEED = '1890-layer1-blind';
const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const blindId = (trial) => `T${h(`${SEED}:${trial}`).slice(0, 8)}`;

export function sheet(layer1) {
  const rows = layer1.results.filter((r) => r.candidates.length).map((r) => ({bid: blindId(r.trial), r}))
    .sort((a, b) => a.r.case.localeCompare(b.r.case) || a.bid.localeCompare(b.bid));
  let md = '# 層1の半自動の候補（条件を伏せた確認の表）\n\n';
  const key = {};
  for (const {bid, r} of rows) {
    key[bid] = r.trial;
    // Review r3 L-5: the failed machine items with their detail (the matched line), so a candidate repeating a counted
    // defect can be decided as one defect; the detail names no condition.
    const failed = r.machine.filter((m) => !m.ok);
    md += `## ${r.case} ${bid}\n\n${failed.length ? `機械の違反（数え済み）：\n${failed.map((m) => `- ${m.id}：${m.detail ?? ''}`).join('\n')}\n\n` : ''}`;
    for (const k of r.candidates) md += `### ${bid}/${k.id}（${k.kind}）\n${k.note}${k.numbers ? `　数値：${k.numbers.join('、')}` : ''}\n\n${k.sentences.map((s) => `- ${s}`).join('\n')}\n\n`;
  }
  return {md, key, items: rows.flatMap(({bid, r}) => r.candidates.map((k) => `${bid}/${k.id}`))};
}

export function back(decisions, key, items) {
  const out = {};
  const want = new Set(items);
  for (const id of Object.keys(decisions)) if (!want.has(id)) throw new Error(`extra decision ${id}`);
  for (const id of items) {
    if (typeof decisions[id] !== 'boolean') throw new Error(`undecided ${id}`);
    const [bid, cand] = id.split('/');
    (out[key[bid]] ??= {})[cand] = decisions[id];
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, a, b, c] = process.argv.slice(2);
  if (mode === 'make') {
    const s = sheet(JSON.parse(fs.readFileSync(a, 'utf8')));
    fs.writeFileSync(b, s.md);
    fs.writeFileSync(c, JSON.stringify({key: s.key, items: s.items}, null, 1) + '\n');
    console.log(JSON.stringify({trials: Object.keys(s.key).length, items: s.items.length}));
  } else if (mode === 'back') {
    const k = JSON.parse(fs.readFileSync(b, 'utf8'));
    const out = back(JSON.parse(fs.readFileSync(a, 'utf8')).decisions, k.key, k.items);
    fs.writeFileSync(c, JSON.stringify(out, null, 1) + '\n');
    console.log(JSON.stringify({trials: Object.keys(out).length}));
  } else { console.error('usage: node blind-confirm.mjs make|back ...'); process.exit(2); }
}
