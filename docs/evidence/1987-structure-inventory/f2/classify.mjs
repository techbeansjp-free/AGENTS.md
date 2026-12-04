// #1987 F2: joins the review list (reviews.json, from extract.mjs) with the hand labels (labels.tsv) and totals the
// re-reviews by trigger and by cause class: count, estimated USD and minutes. A cause-labelled re-review splits its weight
// equally among its classes. No model call. Fails when a review has no label, a label has no review, or a value is unknown.
// Usage: node classify.mjs [--reviews reviews.json] [--labels labels.tsv] [--out summary.json]
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KINDS = new Set(['initial', 'rereview', 'split', 'nonreview', 'failed']);
const TRIGGERS = new Set(['HM', 'low', 'bot', 'main', 'post', 'rerun']);
const CAUSES = new Set(['drift', 'claim', 'evaldesign', 'impl', 'scope', 'fix']);

export function parseLabels(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [id, kind, trigger, causes, basis] = line.split('\t');
    if (!KINDS.has(kind)) throw new Error(`${id}: unknown kind ${kind}`);
    if (kind === 'rereview' ? !TRIGGERS.has(trigger) : trigger !== '-') throw new Error(`${id}: bad trigger ${trigger}`);
    const list = causes === '-' ? [] : causes.split('+');
    if ((trigger === 'HM') !== (list.length > 0) || list.some((c) => !CAUSES.has(c))) throw new Error(`${id}: bad causes ${causes}`);
    if (!['R', 'I'].includes(basis)) throw new Error(`${id}: bad basis ${basis}`);
    if (out.has(id)) throw new Error(`${id}: labelled twice`);
    out.set(id, {kind, trigger, causes: list, basis});
  }
  return out;
}

const r2 = (x) => Number(x.toFixed(2));
const median = (xs) => { const v = [...xs].sort((a, b) => a - b); if (!v.length) return null; const h = Math.floor(v.length / 2); return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
function bucket(rows) {
  // rows: [{w, r}] with r a review and w its weight
  const cyc = rows.map(({r}) => (r.gapMinutes ?? 0) + r.minutes);
  return {
    weight: r2(rows.reduce((a, x) => a + x.w, 0)),
    usd: r2(rows.reduce((a, x) => a + x.w * x.r.usd, 0)),
    reviewMinutes: r2(rows.reduce((a, x) => a + x.w * x.r.minutes, 0)),
    cycleMinutes: r2(rows.reduce((a, x, i) => a + x.w * cyc[i], 0)),
    medianCycleMinutes: r2(median(cyc) ?? 0),
    issues: [...new Set(rows.map(({r}) => r.issue))].length,
    sessions: rows.length,
    basisR: rows.filter(({l}) => l.basis === 'R').length,
  };
}

export function classify(reviews, labels) {
  const missing = reviews.filter((r) => !labels.has(r.id)).map((r) => r.id);
  const extra = [...labels.keys()].filter((id) => !reviews.some((r) => r.id === id));
  if (missing.length || extra.length) throw new Error(`labels do not match reviews: missing ${missing.join(',')} extra ${extra.join(',')}`);
  const rows = reviews.map((r) => ({r, l: labels.get(r.id)}));
  const group = (pick, key) => { const m = {}; for (const x of rows.filter(pick)) for (const [k, w] of key(x)) (m[k] ??= []).push({...x, w}); return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, bucket(v)]).sort((a, b) => b[1].usd - a[1].usd)); };
  const re = (x) => x.l.kind === 'rereview';
  const perIssue = {};
  for (const {r, l} of rows) { perIssue[r.issue] ??= {reviews: 0, rereviews: 0}; perIssue[r.issue].reviews++; if (l.kind === 'rereview') perIssue[r.issue].rereviews++; }
  return {
    schema: 'asc-1987-f2-rereview-causes/v1',
    estimate: 'USD is estimated from tokens and list prices (not a billed amount); cycleMinutes = gap since the previous review of the Issue + the review session, and includes the fix, CI and any other wait',
    total: bucket(rows.map((x) => ({...x, w: 1}))),
    byKind: group(() => true, (x) => [[x.l.kind, 1]]),
    rereviewsByTrigger: group(re, (x) => [[x.l.trigger, 1]]),
    hmRereviewsByCause: group((x) => re(x) && x.l.trigger === 'HM', (x) => x.l.causes.map((c) => [c, 1 / x.l.causes.length])),
    medianRereviewsPerIssue: median(Object.values(perIssue).map((p) => p.rereviews)),
    perIssue,
  };
}

function args(argv) { const a = {}; for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i]; return a; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = args(process.argv.slice(2));
  const reviews = JSON.parse(fs.readFileSync(a.reviews ?? path.join(HERE, 'reviews.json'), 'utf8')).reviews;
  const res = classify(reviews, parseLabels(fs.readFileSync(a.labels ?? path.join(HERE, 'labels.tsv'), 'utf8')));
  const text = `${JSON.stringify(res, null, 2)}\n`;
  if (a.out) fs.writeFileSync(a.out, text); else process.stdout.write(text);
}
