// Shared harness (#1890): blind pairs for layer 2 and the owner's layer 3. Generic: the cases, the briefs and the texts come
// from an input file; the condition names never reach the pairs file (only the key). Ids and sides come from a seeded
// sha256 stream, so the same input and seed give the same pairs (the seed is published with the key, after the answers).
// Input: {schema: "asc-pair-input/v1", question, conditions: [X, Y], items: [{case, rep, brief, materials?, texts: {X, Y}}]}
// Output: pairs.json (asc-pairs/v1: id, case, brief, materials, a, b, in a shuffled order) and key.json
//   (asc-pair-key/v1: {seed, pairs: {<id>: {case, rep, A: <condition>, B: <condition>}}}). Print the key's sha256 so it
//   can be committed before any judgement.
// Usage: node blind-pairs.mjs make --input <json> --seed <text> --pairs <out.json> --key <out.json>
//   (#1928: --pairs and --key must be different files; at most MAX_ITEMS items, the number of distinct ids)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// A deterministic stream of 32-bit values from the seed.
export function stream(seed) {
  let n = 0;
  return () => parseInt(sha(`${seed}:${n++}`).slice(0, 8), 16);
}

// #1928: ids are P1000..P9999, so more items than that could never all get an id (the id loop would not end).
export const MAX_ITEMS = 9000;

export function inputProblems(input) {
  const p = [];
  if (input?.schema !== 'asc-pair-input/v1') p.push('schema is not asc-pair-input/v1');
  const conds = input?.conditions ?? [];
  if (conds.length !== 2 || conds[0] === conds[1]) p.push('two distinct conditions are required');
  const seen = new Set();
  if ((input?.items ?? []).length > MAX_ITEMS) p.push(`${input.items.length} items: at most ${MAX_ITEMS} (the number of distinct ids)`);
  for (const it of input?.items ?? []) {
    const k = `${it.case}#${it.rep}`;
    if (seen.has(k)) p.push(`duplicate item ${k}`);
    seen.add(k);
    for (const c of conds) if (typeof it.texts?.[c] !== 'string') p.push(`${k}: no text for ${c}`);
    if (!it.brief) p.push(`${k}: no brief`);
  }
  return p;
}

export function makePairs(input, seed) {
  const p = inputProblems(input);
  if (p.length) throw new Error(p.join('; '));
  const next = stream(seed);
  const [X, Y] = input.conditions;
  const used = new Set();
  const rows = input.items.map((it) => {
    let id;
    do { id = `P${(next() % 9000) + 1000}`; } while (used.has(id));
    used.add(id);
    const xFirst = next() % 2 === 0;
    const A = xFirst ? X : Y, B = xFirst ? Y : X;
    return {order: next(), id, it, A, B};
  }).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const pairs = {schema: 'asc-pairs/v1', question: input.question, pairs: rows.map((r) => ({id: r.id, case: r.it.case, brief: r.it.brief, ...(r.it.materials ? {materials: r.it.materials} : {}), a: r.it.texts[r.A], b: r.it.texts[r.B]}))};
  const key = {schema: 'asc-pair-key/v1', seed, conditions: input.conditions, pairs: Object.fromEntries(rows.map((r) => [r.id, {case: r.it.case, rep: r.it.rep, A: r.A, B: r.B}]))};
  return {pairs, key};
}

// Owner answers {<id>: "A"|"B"|"same"|"skip"} through the key: per pair the chosen condition ("same" for same/skip),
// missing answers listed.
export function unblind(answers, key) {
  const out = {}, missing = [];
  for (const [id, k] of Object.entries(key.pairs)) {
    const a = Object.hasOwn(answers, id) ? answers[id] : null;
    if (a == null) { missing.push(id); continue; }
    out[id] = {case: k.case, rep: k.rep, answer: a, chose: a === 'A' ? k.A : a === 'B' ? k.B : 'same'};
  }
  // #1928: own properties only, so an id such as "constructor" or "__proto__" is unknown, not inherited.
  const unknown = Object.keys(answers).filter((id) => !Object.hasOwn(key.pairs, id));
  return {pairs: out, missing, unknown};
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  if (mode !== 'make' || !opt('--input') || !opt('--seed') || !opt('--pairs') || !opt('--key')) { console.error('usage: node blind-pairs.mjs make --input <json> --seed <text> --pairs <out> --key <out>'); process.exit(2); }
  // #1928: the same file through a symlinked directory is refused before writing. Another letter case is the same file
  // only on a case-insensitive file system (PR #1938 CodeRabbit): that is found by the file system itself after the
  // pairs file is written exclusively (wx) -- the key path then exists -- and the pairs file is removed again. The key
  // is written exclusively too, so it can never overwrite the pairs file.
  const real = (f) => { try { return path.join(fs.realpathSync(path.dirname(path.resolve(f))), path.basename(f)); } catch { return path.resolve(f); } };
  if (real(opt('--pairs')) === real(opt('--key'))) { console.error('refused: --pairs and --key are the same file'); process.exit(3); }
  for (const f of [opt('--pairs'), opt('--key')]) if (fs.existsSync(f)) { console.error(`refused: ${f} exists`); process.exit(3); }
  const {pairs, key} = makePairs(JSON.parse(fs.readFileSync(opt('--input'), 'utf8')), opt('--seed'));
  const keyText = JSON.stringify(key, null, 1) + '\n';
  fs.writeFileSync(opt('--pairs'), JSON.stringify(pairs, null, 1) + '\n', {flag: 'wx'});
  if (fs.existsSync(opt('--key'))) { fs.rmSync(opt('--pairs')); console.error('refused: --pairs and --key are the same file'); process.exit(3); }
  fs.writeFileSync(opt('--key'), keyText, {flag: 'wx'});
  console.log(JSON.stringify({pairs: pairs.pairs.length, keySha256: sha(keyText), pairsSha256: sha(fs.readFileSync(opt('--pairs')))}));
}

// #1928: the launch check compares file URLs, so a path with a space or other escaped character still runs main().
const isMain = (url, argv1 = process.argv[1]) => {
  // PR #1938 CodeRabbit: the path as given matches too (node --preserve-symlinks-main keeps the link path).
  if (!argv1) return false;
  if (url === pathToFileURL(path.resolve(argv1)).href) return true;
  try { return url === pathToFileURL(fs.realpathSync(argv1)).href; } catch { return false; }
};
if (isMain(import.meta.url)) main();
