// Shared tool (#1874, owner decision 2026-11-30; named pair-judge.mjs when #1874 used it, renamed because #1890 added a
// different pair-judge.mjs for texts): two model judges compare screen pairs blind, each twice with the sides
// swapped, then one deliberation round in which each judge sees the other's verdicts and reasons and may revise.
// Not a fixed module of the trial harness (fixation.mjs HARNESS_MODULES); it reads no Issue config itself.
//
// Usage:
//   node screen-pair-judge.mjs prepare --manifest <manifest.json> --out <new dir> --seed <text> [--tile-height <px>]
//   node screen-pair-judge.mjs run --dir <dir> --round <rep1|rep2|deliberation> --judge <name> --host <claude|codex> --model <model>
//        --cap-usd <n> --asc <bin/asc-v05.mjs> [--reserve-usd <n>] [--concurrency <n>] [--max-attempts <n, 2>] [--limit <n>] [--name-prefix <text>]
//        [--allow-fable --owner-designation <reference>] [--other <judge name>] [--run]
//   node screen-pair-judge.mjs combine --dir <dir> --judges <j1>,<j2> --out <combined.json> [--max-attempts <n, as run>]
//
// manifest: {schema: "asc-pair-judge-manifest/v1", question, briefs: {<case>: <path>}, items: [{id, case,
//   first: [{label, png}] | null, second: [{label, png}] | null}]}. A side without a screen is null.
// prepare writes, per round (rep1: sides A/B at random per item; rep2: sides P/Q with the screens swapped against rep1),
// work/<round>/<pid>/ (the brief and the screens cut into tiles, PNG ancillary chunks dropped; nothing else), the
// prompts in prompts/<round>/<pid>.txt and keys/<round>.json (pid -> item and which side is first/second). The judge
// is launched by ASC host-session (read-only tools, reads confined to the pair's work directory, --ephemeral) with the
// work directory as its target; keys/ and prompts/ are outside it.
// A Fable model is refused unless --allow-fable and --owner-designation (where the owner designated Fable for this
// evaluation) are given: ASC does not select Fable on its own (subagent-model-selection).
// Without --run, run prints the planned launches and calls no model. A reply that reports a usage limit stops the round
// (exit 5) and does not use up the pair's attempts; the cap counts every recorded Claude cost of the directory (a Claude
// launch without a cost value, running ones included, counts as the reserve; Codex reports none and is not capped): a
// Claude launch starts only if spent + reserve <= cap, so the reserve must cover one launch (measure it first; a launch
// that cost more than the reserve stops the round, exit 4, as do the cap, a Fable model not designated and a Fable judge
// resolved to another model). combine marks a pair missing for a stopped round as "not-run".
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const LABELS = {rep1: ['A', 'B'], rep2: ['P', 'Q'], deliberation: ['A', 'B']};
export const SAME = '同等';
export const USAGE_LIMIT = /hit your (?:weekly |session |daily )?limit|usage limit|You've hit your|rate[_ ]limit_?exceeded|quota exceeded/i;

// --- PNG tiles (8-bit, non-interlaced; grey, RGB, palette, grey+alpha, RGBA) -------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };

export function readPng(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let o = 8, ihdr = null; const idat = [], keep = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') ihdr = data; else if (type === 'IDAT') idat.push(data); else if (type === 'PLTE' || type === 'tRNS') keep.push([type, data]); else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (!ihdr) throw new Error('PNG without IHDR');
  const width = ihdr.readUInt32BE(0), height = ihdr.readUInt32BE(4), depth = ihdr[8], color = ihdr[9], interlace = ihdr[12];
  const ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color];
  if (depth !== 8 || interlace !== 0 || !ch) throw new Error(`unsupported PNG (bit depth ${depth}, color type ${color}, interlace ${interlace})`);
  const bpp = ch, stride = width * bpp, f = zlib.inflateSync(Buffer.concat(idat)), raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const ft = f[y * (stride + 1)], src = f.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = raw.subarray(y * stride, (y + 1) * stride), up = y ? raw.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? row[x - bpp] : 0, b = up ? up[x] : 0, c = up && x >= bpp ? up[x - bpp] : 0;
      let v = src[x];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (ft !== 0) throw new Error(`bad PNG filter ${ft}`);
      row[x] = v & 0xff;
    }
  }
  return {width, height, color, bpp, raw, keep};
}

export function writePng({width, color, bpp, raw, keep = []}, y0, y1) {
  const stride = width * bpp, h = y1 - y0, f = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y += 1) raw.copy(f, y * (stride + 1) + 1, (y0 + y) * stride, (y0 + y + 1) * stride);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = color;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), ...keep.map(([t, d]) => chunk(t, d)), chunk('IDAT', zlib.deflateSync(f)), chunk('IEND', Buffer.alloc(0))]);
}

// Tiles from the top; a tile is at most max(tileHeight, 1.25 x width) high (a narrow screen is not cut into slivers).
export function tiles(buf, tileHeight = 1200) {
  const img = readPng(buf), h = Math.max(tileHeight, Math.round(img.width * 1.25)), out = [];
  for (let y = 0; y < img.height; y += h) out.push(writePng(img, y, Math.min(img.height, y + h)));
  return {width: img.width, height: img.height, tiles: out};
}

// --- seeded randomness -----------------------------------------------------------------------------------------------
export function rng(seed, tag) {
  let i = 0, pool = Buffer.alloc(0);
  return () => { if (pool.length < 4) { pool = crypto.createHash('sha256').update(`${seed}\0${tag}\0${i}`).digest(); i += 1; } const v = pool.readUInt32BE(0); pool = pool.subarray(4); return v / 2 ** 32; };
}
const shuffle = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const newIds = (r, n) => { const s = new Set(); while (s.size < n) s.add('p' + Math.floor(r() * 0xffffff).toString(16).padStart(6, '0')); return [...s]; };

// Sides per round: rep1 at random, rep2 the other way round (the screen shown first in rep1 is shown second in rep2).
export function assignRounds(items, seed) {
  const r1 = rng(seed, 'rep1'), r2 = rng(seed, 'rep2');
  const swap = Object.fromEntries(items.map((it) => [it.id, r1() < 0.5]));
  const round = (name, r, swapped) => {
    const order = shuffle(items, r), ids = newIds(r, items.length), key = {};
    order.forEach((it, i) => { const s = swapped(it); key[ids[i]] = {item: it.id, case: it.case, sides: Object.fromEntries(LABELS[name].map((l, j) => [l, (j === 0) !== s ? 'first' : 'second']))}; });
    return key;
  };
  return {rep1: round('rep1', r1, (it) => swap[it.id]), rep2: round('rep2', r2, (it) => !swap[it.id])};
}

// --- prompts ---------------------------------------------------------------------------------------------------------
const JSON_LINE = (l) => `最後の行に、次の形のJSONを1行だけ書いてください（他の行は自由）：{"choice":"${l[0]}|${l[1]}|${SAME}","reasons":"選んだ理由（日本語で、画面の具体的な箇所を挙げて。画面は${l[0]}・${l[1]}の名前で呼ぶ）"}`;

export function judgePrompt({question, labels, files}) {
  const side = (l) => (files[l] ? files[l].map((w) => `- ${w.label}（幅${w.width}px・高さ${w.height}px）：${w.tiles.map((t) => `\`${t}\``).join('、')}（上から順）`).join('\n') : '- 画面なし（この画面は作られなかった、または描画できなかった）');
  return [`作業directoryにある画面の組を1組だけ比べてください。依頼文は\`brief.md\`です。`, '', question, '',
    `画面${labels[0]}：`, side(labels[0]), '', `画面${labels[1]}：`, side(labels[1]), '',
    '画像はすべて開いて見てから判断してください（狭幅・広幅とも、上から下まで）。作業directoryの外のfileは読まないでください。file・画面の名前から作り手や条件を推し量らないでください。',
    JSON_LINE(labels)].join('\n');
}

// The deliberation prompt shows, in rep1's labels, this judge's two verdicts and the other judge's two verdicts.
export function deliberationPrompt({question, files, own, other, mapRep2}) {
  const show = (who, v) => [`${who}の第1回（画面A・B）：${v.rep1?.choice ?? '回答なし'}。理由：${v.rep1?.reasons ?? '（なし）'}`,
    `${who}の第2回（左右を入れ替えて、画面P・Qとして提示。P＝今回の${mapRep2.P}、Q＝今回の${mapRep2.Q}。理由の中のP・Qはこの対応で読む）：${v.rep2?.choice ?? '回答なし'}${v.rep2?.choice && v.rep2.choice !== SAME && mapRep2[v.rep2.choice] ? `（＝今回の${mapRep2[v.rep2.choice]}）` : ''}。理由：${v.rep2?.reasons ?? '（なし）'}`].join('\n');
  return [judgePrompt({question, labels: ['A', 'B'], files}).split('\n').slice(0, -1).join('\n'), '',
    'この組は、あなたと、もう1人の評価者が、それぞれ別々に2回ずつ判定しました（2回目は左右を入れ替えた提示）。', '',
    show('あなた', own), '', show('もう1人の評価者', other), '',
    'もう1人の評価者の判断と理由を検討し、必要なら画面を見直して、この組についてのあなたの最終の判断を出してください。考えを変えても、変えなくても構いません。相手に合わせること自体を目的にしないでください。',
    JSON_LINE(['A', 'B'])].join('\n');
}

export function parseVerdict(text, labels) {
  const lines = String(text ?? '').trim().split('\n').map((s) => s.trim()).filter(Boolean).reverse();
  for (const l of lines) {
    const m = l.match(/\{.*\}/); if (!m) continue;
    try { const j = JSON.parse(m[0]); if ([...labels, SAME].includes(j.choice) && typeof j.reasons === 'string') return {choice: j.choice, reasons: j.reasons}; } catch { /* next line */ }
  }
  return null;
}

// --- prepare ---------------------------------------------------------------------------------------------------------
export function prepare({manifest, out, seed, tileHeight = 1200, base = process.cwd()}) {
  if (manifest.schema !== 'asc-pair-judge-manifest/v1') throw new Error('manifest schema must be asc-pair-judge-manifest/v1');
  if (!seed) throw new Error('--seed is required');
  if (fs.existsSync(out)) throw new Error(`${out} exists (prepare writes a new directory)`);
  const ids = manifest.items.map((i) => i.id);
  if (new Set(ids).size !== ids.length) throw new Error('duplicate item ids');
  const res = (p) => path.resolve(base, p);
  const rounds = assignRounds(manifest.items, seed), byId = Object.fromEntries(manifest.items.map((i) => [i.id, i]));
  fs.mkdirSync(path.join(out, 'keys'), {recursive: true});
  const imageSha = {};
  for (const [name, key] of Object.entries(rounds)) {
    for (const [pid, k] of Object.entries(key)) {
      const it = byId[k.item], dir = path.join(out, 'work', name, pid), files = {};
      fs.mkdirSync(dir, {recursive: true});
      fs.copyFileSync(res(manifest.briefs[it.case]), path.join(dir, 'brief.md'));
      for (const [label, which] of Object.entries(k.sides)) {
        const shots = it[which];
        if (!shots) { files[label] = null; continue; }
        files[label] = shots.map((s, wi) => {
          const src = fs.readFileSync(res(s.png)); imageSha[s.png] = crypto.createHash('sha256').update(src).digest('hex');
          const t = tiles(src, tileHeight);
          const names = t.tiles.map((b, ti) => { const f = `${label}-w${wi + 1}-t${ti + 1}.png`; fs.writeFileSync(path.join(dir, f), b); return f; });
          return {label: s.label, width: t.width, height: t.height, tiles: names};
        });
      }
      k.files = files;
      fs.mkdirSync(path.join(out, 'prompts', name), {recursive: true});
      fs.writeFileSync(path.join(out, 'prompts', name, `${pid}.txt`), judgePrompt({question: manifest.question, labels: LABELS[name], files}) + '\n');
    }
    fs.writeFileSync(path.join(out, 'keys', `${name}.json`), JSON.stringify({schema: 'asc-pair-judge-key/v1', round: name, seed, pairs: key}, null, 1) + '\n');
  }
  const manifestSha = crypto.createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  fs.writeFileSync(path.join(out, 'prepare.json'), JSON.stringify({schema: 'asc-pair-judge-prepare/v1', seed, tileHeight, manifestSha, question: manifest.question, items: ids, imageSha}, null, 1) + '\n');
  return {rounds};
}

// --- run -------------------------------------------------------------------------------------------------------------
export function fableProblems({model, allowFable, ownerDesignation}) {
  if (!/fable/i.test(String(model))) return [];
  const p = [];
  if (!allowFable) p.push('a Fable model needs --allow-fable (ASC does not select Fable without the owner designating it)');
  if (!ownerDesignation || !String(ownerDesignation).trim()) p.push('a Fable model needs --owner-designation <where the owner designated Fable for this evaluation>');
  return p;
}

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const isFable = (m) => /fable/i.test(String(m));
// review 3 Low-1: a verdict counts only from the model the judge asked for (a Fable judge resolved to Fable, another judge
// never resolved to Fable); an unknown resolved model is accepted.
export function acceptable(r, model) { const ms = r?.resolvedModels ?? []; return !ms.length || (isFable(model) ? ms.some(isFable) : !ms.some(isFable)); }
const judgeModel = (dir, round, judge) => { const f = path.join(dir, 'runs', round, judge, 'judge.json'); return fs.existsSync(f) ? readJson(f).model : null; };
// The verdict of a judge's latest attempt, if acceptable.
export function verdictOf(dir, round, judge, pid) { const r = latest(dir, round, judge, pid).result; return r?.verdict && acceptable(r, judgeModel(dir, round, judge)) ? r.verdict : null; }
const runDir = (dir, round, judge, pid) => path.join(dir, 'runs', round, judge, pid);

// The recorded result of one launch: {status, verdict, costUsd, usageLimit, model}.
export function readResult(d, labels) {
  if (!fs.existsSync(path.join(d, 'status.json'))) return null;
  const st = readJson(path.join(d, 'status.json')), text = fs.existsSync(path.join(d, 'result.txt')) ? fs.readFileSync(path.join(d, 'result.txt'), 'utf8') : '';
  const ev = fs.existsSync(path.join(d, 'events.jsonl')) ? fs.readFileSync(path.join(d, 'events.jsonl'), 'utf8') : '';
  const err = fs.existsSync(path.join(d, 'stderr.txt')) ? fs.readFileSync(path.join(d, 'stderr.txt'), 'utf8') : '';
  let costUsd = null, resolvedModels = [], usage = null;
  if (st.host === 'claude') { try { const j = JSON.parse(ev); costUsd = typeof j.total_cost_usd === 'number' ? j.total_cost_usd : null; usage = j.usage ?? null; resolvedModels = Object.keys(j.modelUsage ?? {}); } catch { /* not a result */ } }
  else for (const line of ev.split('\n')) { try { const m = JSON.parse(line); if (m.method === 'thread/tokenUsage/updated') usage = m.params?.tokenUsage ?? usage; const mm = m.result?.model ?? m.result?.thread?.model; if (mm && !resolvedModels.includes(mm)) resolvedModels.push(mm); } catch { /* skip */ } }
  const resolvedModel = resolvedModels[0] ?? null;
  // review 3 Low-2: a completed reply may quote screen text ("quota exceeded"); only a failed launch is a usage limit
  const usageLimit = (st.status !== 'completed' && USAGE_LIMIT.test(text)) || USAGE_LIMIT.test(err) || USAGE_LIMIT.test(String(st.error ?? '')) || (st.status === 'failed' && USAGE_LIMIT.test(ev));
  return {status: st.status, verdict: st.status === 'completed' ? parseVerdict(text, labels) : null, costUsd, usage, resolvedModel, resolvedModels, usageLimit, model: st.model, host: st.host};
}

// A Claude launch without a cost value (killed, crashed) counts as the reserve (review M-2); Codex reports no cost.
export function spentUsd(dir, reserveUsd = 0.5) {
  let s = 0; const root = path.join(dir, 'runs');
  if (!fs.existsSync(root)) return 0;
  const dirs = (...p) => fs.readdirSync(path.join(root, ...p), {withFileTypes: true}).filter((e) => e.isDirectory()).map((e) => e.name);
  for (const round of dirs()) for (const judge of dirs(round)) for (const pid of dirs(round, judge)) {
    for (const att of dirs(round, judge, pid)) {
      const d = path.join(root, round, judge, pid, att), r = readResult(path.join(d, 'hs'), LABELS[round]);
      const host = r?.host ?? (fs.existsSync(path.join(d, 'launch.json')) ? readJson(path.join(d, 'launch.json')).host : 'claude');
      if (host === 'claude') s += typeof r?.costUsd === 'number' ? r.costUsd : reserveUsd;
    }
  }
  return s;
}

// The latest attempt of a pid (attempt directories a1, a2, ...: launch.json written before the launch, hs/ the
// host-session output directory). counted: the attempts that did not end in a usage-limit reply (review 2 M-A: a usage
// limit is an environment failure and does not use up the attempts of the pair).
export function latest(dir, round, judge, pid) {
  const d = runDir(dir, round, judge, pid);
  if (!fs.existsSync(d)) return {n: 0, counted: 0, result: null};
  const atts = fs.readdirSync(d).filter((x) => /^a\d+$/.test(x)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  if (!atts.length) return {n: 0, counted: 0, result: null};
  const counted = atts.filter((x) => !readResult(path.join(d, x, 'hs'), LABELS[round])?.usageLimit).length;
  return {n: Number(atts.at(-1).slice(1)), counted, result: readResult(path.join(d, atts.at(-1), 'hs'), LABELS[round]), path: path.join(d, atts.at(-1))};
}

const mapRep2Of = (k1, k2) => { const m = {}; for (const [l, w] of Object.entries(k2.sides)) m[l] = Object.keys(k1.sides).find((x) => k1.sides[x] === w); return m; };

// Deliberation prompts for the items with both judges' rep1 and rep2 verdicts; the other items are left out (their
// pair answer is "missing", review M-1). Returns {prompts, excluded: [item]}.
export function deliberationPrompts(dir, judge, other) {
  const k1 = readJson(path.join(dir, 'keys', 'rep1.json')).pairs, k2 = readJson(path.join(dir, 'keys', 'rep2.json')).pairs, prep = readJson(path.join(dir, 'prepare.json'));
  const p2 = Object.fromEntries(Object.entries(k2).map(([pid, k]) => [k.item, pid]));
  const out = {}, excluded = [];
  for (const [pid, k] of Object.entries(k1)) {
    const q = p2[k.item], v = (j) => ({rep1: verdictOf(dir, 'rep1', j, pid), rep2: verdictOf(dir, 'rep2', j, q)});
    const own = v(judge), oth = v(other);
    if (!own.rep1 || !own.rep2 || !oth.rep1 || !oth.rep2) { excluded.push(k.item); continue; }
    out[pid] = deliberationPrompt({question: prep.question, files: k.files, own, other: oth, mapRep2: mapRep2Of(k, k2[q])});
  }
  return {prompts: out, excluded};
}

function launch(asc, args, env) {
  return new Promise((resolve) => { const c = spawn(process.execPath, [asc, 'host-session', ...args], {env, stdio: ['ignore', 'pipe', 'pipe']}); let o = ''; c.stdout.on('data', (b) => { o += b; }); c.stderr.on('data', (b) => { o += b; }); c.on('close', (code) => resolve({code, out: o})); });
}

// A pid is launched at most maxAttempts times in a round (review M-1: one retry by default).
export async function run(o) {
  const fp = fableProblems(o); if (fp.length) throw new Error(fp.join('; '));
  if (!LABELS[o.round]) throw new Error('--round is rep1, rep2 or deliberation');
  const reserve = o.reserveUsd ?? 0.5, maxAttempts = o.maxAttempts ?? 2, conc = o.concurrency ?? 1;
  for (const [k, v] of [['--cap-usd', o.capUsd], ['--reserve-usd', reserve]]) if (!Number.isFinite(v) || v <= 0) throw new Error(`${k} must be a positive number`);
  for (const [k, v] of [['--max-attempts', maxAttempts], ['--concurrency', conc]]) if (!Number.isSafeInteger(v) || v < 1) throw new Error(`${k} must be a positive integer`);
  if (o.limit !== undefined && (!Number.isSafeInteger(o.limit) || o.limit < 1)) throw new Error('--limit must be a positive integer');
  const key = readJson(path.join(o.dir, 'keys', `${o.round === 'deliberation' ? 'rep1' : o.round}.json`)).pairs;
  const dp = o.round === 'deliberation' ? deliberationPrompts(o.dir, o.judge, o.other) : null, prompts = dp?.prompts ?? null;
  const todo = Object.keys(key).filter((pid) => { if (prompts && !(pid in prompts)) return false; const l = latest(o.dir, o.round, o.judge, pid); return !(l.result?.status === 'completed' && l.result.verdict && acceptable(l.result, o.model)) && l.counted < maxAttempts; }).slice(0, o.limit ?? Infinity);
  const workRound = o.round === 'deliberation' ? 'rep1' : o.round;
  const plan = todo.map((pid) => ({pid, target: path.join(o.dir, 'work', workRound, pid), name: `${o.namePrefix ?? 'pair-judge'} ${o.round} ${o.judge} ${pid}`}));
  const record = {judge: o.judge, host: o.host, model: o.model, round: o.round, ownerDesignation: o.ownerDesignation ?? null};
  const excluded = dp?.excluded ?? [];
  if (!o.run) return {plan, record, excluded};
  fs.mkdirSync(path.join(o.dir, 'runs', o.round, o.judge), {recursive: true});
  fs.writeFileSync(path.join(o.dir, 'runs', o.round, o.judge, 'judge.json'), JSON.stringify(record, null, 1) + '\n');
  let stop = null; const queue = [...plan], done = [];
  const next = async () => {
    while (queue.length && !stop) {
      // A running Claude launch already counts as the reserve in spentUsd (its launch.json is written before it starts and
      // it has no cost yet), so a launch starts only if spent + reserve <= cap. Codex has no USD cost (review 2 M-A).
      if (o.host !== 'codex' && spentUsd(o.dir, reserve) + reserve > o.capUsd) { stop = 'cap'; break; }
      const p = queue.shift(), n = latest(o.dir, o.round, o.judge, p.pid).n + 1, att = path.join(runDir(o.dir, o.round, o.judge, p.pid), `a${n}`), out = path.join(att, 'hs');
      fs.mkdirSync(att, {recursive: true});
      fs.writeFileSync(path.join(att, 'launch.json'), JSON.stringify({host: o.host, model: o.model, startedAt: new Date().toISOString()}) + '\n');
      let pf = path.join(o.dir, 'prompts', o.round, `${p.pid}.txt`);
      if (prompts) { pf = path.join(o.dir, 'prompts', 'deliberation', o.judge, `${p.pid}.txt`); fs.mkdirSync(path.dirname(pf), {recursive: true}); fs.writeFileSync(pf, prompts[p.pid] + '\n'); }
      const l = await launch(o.asc, [o.host, p.target, '--name', p.name, '--model', o.model, '--prompt-file', pf, '--output-dir', out, '--ephemeral', '--timeout-ms', String(o.timeoutMs ?? 1200000)], o.env ?? process.env);
      const r = readResult(out, LABELS[o.round]);
      fs.writeFileSync(path.join(att, 'launch.json'), JSON.stringify({host: o.host, model: o.model, exitCode: l.code, resolvedModels: r?.resolvedModels ?? [], output: l.out.slice(-2000)}) + '\n');
      done.push({pid: p.pid, exitCode: l.code, status: r?.status ?? null, verdict: r?.verdict?.choice ?? null, costUsd: r?.costUsd ?? null, resolvedModels: r?.resolvedModels ?? []});
      const ms = r?.resolvedModels ?? [];
      if (r?.usageLimit) stop = 'usage-limit';
      // review 1 L-3: no resolved model may be an undesignated Fable; review 2 L-1: a Fable judge must resolve to Fable
      else if (ms.some((m) => fableProblems({model: m, allowFable: o.allowFable, ownerDesignation: o.ownerDesignation}).length)) stop = 'fable-not-designated';
      else if (/fable/i.test(o.model) && ms.length && !ms.some((m) => /fable/i.test(m))) stop = 'model-mismatch';
      // review 2 L-3: the reserve must cover one launch
      else if (o.host !== 'codex' && typeof r?.costUsd === 'number' && r.costUsd > reserve) stop = 'reserve-exceeded';
    }
  };
  await Promise.all(Array.from({length: conc}, next));
  return {plan, record, excluded, done, stop, spentUsd: spentUsd(o.dir, reserve)};
}

// --- combine ---------------------------------------------------------------------------------------------------------
// Per judge: the screen chosen in rep1 and rep2 (first / second / same) and after deliberation. initial is the rep1
// choice when rep2 agrees with it, else "inconsistent"; revised: the final choice differs from a consistent initial one.
// The pair answer is the screen both chose after deliberation, "same" if both said 同等, "split" if they differ, and
// "missing" if a judge has no final choice (review M-1). missingCause: "exhausted" when the missing verdict used up
// maxAttempts (counted attempts), else "not-run" (a stopped round: layer 3 is incomplete, review 2 M-A).
export function combine(dir, judges, maxAttempts = 2) {
  if (judges.length !== 2) throw new Error('combine takes two judges');
  const keys = Object.fromEntries(['rep1', 'rep2'].map((r) => [r, readJson(path.join(dir, 'keys', `${r}.json`)).pairs]));
  const pidOf = Object.fromEntries(['rep1', 'rep2'].map((r) => [r, Object.fromEntries(Object.entries(keys[r]).map(([pid, k]) => [k.item, pid]))]));
  const screen = (k, choice) => (choice === undefined || choice === null ? null : choice === SAME ? 'same' : k.sides[choice]);
  const items = {};
  for (const item of Object.keys(pidOf.rep1).sort()) {
    const p1 = pidOf.rep1[item], p2 = pidOf.rep2[item], per = {};
    for (const j of judges) {
      const v = (round, pid) => verdictOf(dir, round, j, pid);
      const r1 = v('rep1', p1), r2 = v('rep2', p2), dl = v('deliberation', p1);
      const s1 = screen(keys.rep1[p1], r1?.choice), s2 = screen(keys.rep2[p2], r2?.choice), sd = screen(keys.rep1[p1], dl?.choice);
      const initial = s1 && s2 ? (s1 === s2 ? s1 : 'inconsistent') : null;
      per[j] = {rep1: s1, rep2: s2, initial, final: sd, revised: sd !== null && initial !== null && initial !== 'inconsistent' && sd !== initial};
    }
    const [a, b] = judges.map((j) => per[j].final);
    const answer = a === null || b === null ? 'missing' : a === b ? a : 'split';
    let missingCause = null;
    if (answer === 'missing') {
      const gaps = judges.flatMap((j) => [['rep1', p1], ['rep2', p2], ['deliberation', p1]].filter(([r, pid]) => !verdictOf(dir, r, j, pid)).map(([r, pid]) => ({r, l: latest(dir, r, j, pid)})));
      const repGaps = gaps.filter((g) => g.r !== 'deliberation');
      const decisive = repGaps.length ? repGaps : gaps;
      missingCause = decisive.some((g) => g.l.counted < maxAttempts) ? 'not-run' : 'exhausted';
    }
    items[item] = {pids: {rep1: p1, rep2: p2}, judges: per, answer, ...(missingCause ? {missingCause} : {})};
  }
  const vals = Object.values(items), cnt = (f) => vals.filter(f).length;
  const stats = {
    pairs: vals.length,
    answers: {first: cnt((x) => x.answer === 'first'), second: cnt((x) => x.answer === 'second'), same: cnt((x) => x.answer === 'same'), split: cnt((x) => x.answer === 'split'), missing: cnt((x) => x.answer === 'missing')},
    perJudge: Object.fromEntries(judges.map((j) => [j, {repConsistent: cnt((x) => x.judges[j].rep1 !== null && x.judges[j].rep1 === x.judges[j].rep2), inconsistent: cnt((x) => x.judges[j].initial === 'inconsistent'), fromInconsistent: cnt((x) => x.judges[j].initial === 'inconsistent' && x.judges[j].final !== null), revised: cnt((x) => x.judges[j].revised)}])),
    notRun: cnt((x) => x.missingCause === 'not-run'),
    initialAgreement: cnt((x) => ![null, 'inconsistent'].includes(x.judges[judges[0]].initial) && x.judges[judges[0]].initial === x.judges[judges[1]].initial),
    rep1Agreement: cnt((x) => x.judges[judges[0]].rep1 !== null && x.judges[judges[0]].rep1 === x.judges[judges[1]].rep1),
    rep2Agreement: cnt((x) => x.judges[judges[0]].rep2 !== null && x.judges[judges[0]].rep2 === x.judges[judges[1]].rep2),
    finalAgreement: cnt((x) => !['missing', 'split'].includes(x.answer)),
  };
  return {schema: 'asc-pair-judge-combined/v1', judges, items, stats};
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), cmd = a[0];
  const one = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const has = (k) => a.includes(k);
  try {
    if (cmd === 'prepare') {
      for (const k of ['--manifest', '--out', '--seed']) if (!one(k)) throw new Error(`${k} is required`);
      const mf = path.resolve(one('--manifest'));
      prepare({manifest: readJson(mf), out: path.resolve(one('--out')), seed: one('--seed'), tileHeight: one('--tile-height') ? Number(one('--tile-height')) : 1200, base: path.dirname(mf)});
      console.log(JSON.stringify({prepared: path.resolve(one('--out'))}));
    } else if (cmd === 'run') {
      for (const k of ['--dir', '--round', '--judge', '--host', '--model', '--cap-usd', '--asc']) if (!one(k)) throw new Error(`${k} is required`);
      if (one('--round') === 'deliberation' && !one('--other')) throw new Error('--other <judge> is required for the deliberation round');
      const r = await run({dir: path.resolve(one('--dir')), round: one('--round'), judge: one('--judge'), other: one('--other'), host: one('--host'), model: one('--model'),
        capUsd: Number(one('--cap-usd')), reserveUsd: one('--reserve-usd') ? Number(one('--reserve-usd')) : 0.5, concurrency: one('--concurrency') ? Number(one('--concurrency')) : 1,
        maxAttempts: one('--max-attempts') ? Number(one('--max-attempts')) : 2, limit: one('--limit') ? Number(one('--limit')) : undefined,
        asc: path.resolve(one('--asc')), namePrefix: one('--name-prefix'),
        allowFable: has('--allow-fable'), ownerDesignation: one('--owner-designation'), run: has('--run')});
      console.log(JSON.stringify(r, null, 1));
      if (r.stop === 'usage-limit') process.exit(5);
      if (r.stop) process.exit(4);
    } else if (cmd === 'combine') {
      for (const k of ['--dir', '--judges', '--out']) if (!one(k)) throw new Error(`${k} is required`);
      const c = combine(path.resolve(one('--dir')), one('--judges').split(','), one('--max-attempts') ? Number(one('--max-attempts')) : 2);
      fs.writeFileSync(path.resolve(one('--out')), JSON.stringify(c, null, 1) + '\n');
      console.log(JSON.stringify(c.stats));
    } else throw new Error('command: prepare | run | combine');
  } catch (e) { console.error(e.message); process.exit(2); }
}
