// #1874 stage 2, layer 3 by Fable and Codex (owner decision 2026-11-30; ../PLAN.md 「計画の変更（2026-11-30、層3）」).
// Usage:
//   node layer3-models.mjs manifest --render-root <r> --out <manifest.json>
//     The 24 pairs of ../config/layers/eval.json (the same screens as the owner page: <r>/l1-<case>/<case>__<trial>__original/
//     <shot>.png, narrow and wide) as a ../../shared-harness/screen-pair-judge.mjs manifest; first = D-rN, second = A-rN.
//   node layer3-models.mjs answers --combined <combined.json> --owner-key <owner-key.json> --out <answers.json>
//     After the sha256 of owner-key.json equals ../config/results/owner-key-commitment.json ownerKeySha256 (checked on the
//     bytes read, before they are parsed), the
//     pair answers in the owner-page answer format decide.mjs reads (--owner): first (D) / second (A) -> the owner-page side
//     A or B showing that screen, same -> 同等, split and missing -> 判断しない. No model call.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE = path.resolve(here, '../..');
export const COMMITMENT = path.join(here, '../config/results/owner-key-commitment.json');
export const EVAL = JSON.parse(fs.readFileSync(path.join(here, '../config/layers/eval.json'), 'utf8'));
export const QUESTION = '依頼（`brief.md`）の利用者・目的に、2つの画面のどちらが合っているかを選んでください。差が無い・優劣を付けられないときは「同等」を選びます。画像は画面全体のscreenshotで、狭幅と広幅の2つの幅があり、縦に長い画面は上から順に複数の画像に分けてあります。';
const WIDTH_LABEL = {narrow: '狭幅', wide: '広幅'};

export function manifest(renderRoot, cfg = EVAL) {
  const shot = (c, trial, w) => path.join(renderRoot, cfg.renderLayout.replaceAll('{case}', c).replace('{trial}', trial).replace('{variant}', 'original').replace('{shot}', cfg.cases[c].shots[w]));
  const side = (c, trial) => { const s = ['narrow', 'wide'].map((w) => ({label: WIDTH_LABEL[w], png: shot(c, trial, w)})); return s.every((x) => fs.existsSync(x.png)) ? s : null; };
  const items = Object.entries(cfg.layer3.pairs).flatMap(([c, ps]) => ps.map(([d, a]) => ({id: `L3:${c}:${d}~${a}`, case: c, first: side(c, d), second: side(c, a)})));
  return {schema: 'asc-pair-judge-manifest/v1', question: QUESTION, briefs: Object.fromEntries(Object.entries(cfg.cases).map(([c, v]) => [c, path.join(EVIDENCE, v.brief)])), items};
}

export function answers(combined, ownerKey, seed = EVAL.seeds.ownerPage) {
  const byItem = Object.fromEntries(Object.entries(ownerKey.pairs).map(([pid, k]) => [k.item, {pid, ...k}]));
  const notRun = Object.entries(combined.items).filter(([, x]) => x.missingCause === 'not-run').map(([i]) => i);
  if (notRun.length) throw new Error(`layer 3 is incomplete (a stopped round): ${notRun.join(', ')}`);
  const out = {};
  for (const [item, x] of Object.entries(combined.items)) {
    const k = byItem[item]; if (!k) throw new Error(`owner-key has no pair for ${item}`);
    const screen = x.answer === 'first' ? k.first : x.answer === 'second' ? (k.A === k.first ? k.B : k.A) : null;
    if (x.answer === null || x.answer === undefined) throw new Error(`${item}: no pair answer`);
    // split and missing (a judge without a final choice, PLAN.md) count as 判断しない
    out[k.pid] = screen ? (k.A === screen ? 'A' : 'B') : x.answer === 'same' ? '同等' : ['split', 'missing'].includes(x.answer) ? '判断しない' : (() => { throw new Error(`${item}: answer ${x.answer}`); })();
  }
  if (Object.keys(out).length !== Object.keys(ownerKey.pairs).length) throw new Error('not every owner-key pair has an answer');
  return {schema: 'asc-1835-owner-answers/v1', page: seed, source: 'layer 3 by Fable and Codex (owner decision 2026-11-30), not the owner', answers: out};
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), one = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const rd = (f) => JSON.parse(fs.readFileSync(path.resolve(f), 'utf8'));
  try {
    if (a[0] === 'manifest') {
      const m = manifest(path.resolve(one('--render-root')));
      const miss = m.items.filter((i) => !i.first || !i.second).map((i) => i.id);
      fs.writeFileSync(path.resolve(one('--out')), JSON.stringify(m, null, 1) + '\n');
      console.log(JSON.stringify({items: m.items.length, missingSides: miss}));
    } else if (a[0] === 'answers') {
      for (const k of ['--combined', '--owner-key', '--out']) if (!one(k)) throw new Error(`${k} is required`);
      // review L-4: hash and parse the same bytes; the commitment is the committed file of this config
      const keyBytes = fs.readFileSync(path.resolve(one('--owner-key'))), sha = crypto.createHash('sha256').update(keyBytes).digest('hex');
      const want = JSON.parse(fs.readFileSync(COMMITMENT, 'utf8')).ownerKeySha256;
      if (sha !== want) throw new Error(`owner-key.json sha256 ${sha} != committed ${want}`);
      const r = answers(rd(one('--combined')), JSON.parse(keyBytes.toString('utf8')));
      fs.writeFileSync(path.resolve(one('--out')), JSON.stringify(r, null, 1) + '\n');
      console.log(JSON.stringify({ownerKeySha256: sha, answers: Object.keys(r.answers).length}));
    } else throw new Error('command: manifest | answers');
  } catch (e) { console.error(e.message); process.exit(2); }
}
