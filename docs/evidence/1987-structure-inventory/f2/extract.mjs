// #1987 F2: lists the independent review sessions of the #1980 N=17 Issues (merged after #1981 72b443f57 and up to the
// #1980 cutoff, no record before #1981) in time order, with the estimated USD, model time, the gap since the previous
// review (wait), the review's own finding counts and its report text. No model call; the records are only read.
// The report text is written only to --raw (a directory outside the repository); --out holds numbers only.
// Usage: node extract.mjs --projects <Claude Code projects dir> --repo <repo root> --pr-map <prs.json>
//          --before <summary at 2026-12-01T03:53:10Z> --after <summary at 2026-12-03T01:00:36Z>
//          --out <reviews.json> --raw <dir outside the repo>
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readSession, sourcesOf, issueOfText, issueOfCwdBranch, prMapOf, usdOf, countFindings} from '../../1967-real-usage/aggregate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T0 = Date.parse('2026-12-01T03:53:10Z'); // #1981 merge
const T1 = Date.parse('2026-12-03T01:00:36Z'); // #1980 cutoff
const BRANCH = /^[a-z]+\/(\d{4,5})-/;

// The N=17 population of #1980: a PR merged in (T0, T1] and no Issue row in the summary before T0.
export function populationOf(prs, before, after) {
  const merged = new Map();
  for (const p of prs) {
    const m = BRANCH.exec(String(p.headRefName ?? '')); const t = Date.parse(p.mergedAt ?? '');
    if (m && t > T0 && t <= T1) merged.set(m[1], [...(merged.get(m[1]) ?? []), p.number]);
  }
  const old = new Set(before.issues.map((r) => r.issue));
  return after.issues.filter((r) => merged.has(r.issue) && !old.has(r.issue))
    .map((r) => ({issue: r.issue, prs: merged.get(r.issue).sort((a, b) => a - b), reviews: r.quality.reviewSessions + r.quality.reviewSubagents, usd: r.total.usdEstimate, reviewUsd: r.bySteps.review?.usd ?? 0, fixUsd: r.bySteps.fix?.usd ?? 0}));
}

function args(argv) { const a = {}; for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[++i]; return a; }

export function run(a) {
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const prs = read(a['pr-map']);
  const pop = populationOf(prs, read(a.before), read(a.after));
  const want = new Set(pop.map((p) => p.issue));
  const prMap = prMapOf(prs);
  const pricing = read(path.join(HERE, '../../1932-asc-overhead/config/conditions.json')).overhead.pricing;
  if (a.raw) {
    const raw = path.resolve(a.raw), repo = path.resolve(a.repo);
    if (raw === repo || raw.startsWith(`${repo}${path.sep}`)) throw new Error('--raw must be outside the repository (it holds prompt and report text)');
  }
  const reviews = [];
  for (const src of sourcesOf(a.projects, a.repo)) {
    if (src.kind === 'eval') continue;
    const role = src.kind === 'worktree' ? 'review-host' : src.sub ? 'subagent' : 'main';
    const s = readSession(fs.readFileSync(src.file, 'utf8'), {role, cutoff: T1, meta: src.meta});
    if (!s.msgs.length || (s.role !== 'review-host' && s.role !== 'subagent-review')) continue;
    const issue = src.wtIssue ?? issueOfText(s.firstPrompt?.text, prMap) ?? issueOfCwdBranch(s.firstPrompt?.cwd, s.firstPrompt?.branch);
    if (!want.has(issue)) continue;
    const start = Math.min(...s.msgs.map((m) => m.start).filter(Number.isFinite));
    const end = Math.max(...s.msgs.map((m) => m.end).filter(Number.isFinite));
    if (start <= T0) continue;
    const last = [...s.msgs].reverse().find((m) => m.text.trim().length >= 200);
    const usd = s.msgs.reduce((x, m) => x + (usdOf(m, pricing) ?? 0), 0);
    reviews.push({issue, role: s.role, start, end, usd, findings: countFindings(last?.text ?? ''), prompt: s.firstPrompt?.text ?? '', report: last?.text ?? ''});
  }
  reviews.sort((x, y) => x.issue.localeCompare(y.issue) || x.start - y.start);
  const out = [];
  let prev = null;
  for (const r of reviews) {
    const seq = prev?.issue === r.issue ? prev.seq + 1 : 1;
    const gapMin = prev?.issue === r.issue ? Math.max(0, (r.start - prev.end) / 60000) : null;
    const id = `${r.issue}-${String(seq).padStart(2, '0')}`;
    out.push({id, issue: r.issue, seq, role: r.role, start: new Date(r.start).toISOString(), minutes: Number(((r.end - r.start) / 60000).toFixed(1)), gapMinutes: gapMin === null ? null : Number(gapMin.toFixed(1)), usd: Number(r.usd.toFixed(3)), findings: r.findings});
    if (a.raw) fs.writeFileSync(path.join(a.raw, `${id}.md`), `# ${id}\n\n## prompt\n\n${r.prompt}\n\n## report\n\n${r.report}\n`);
    prev = {issue: r.issue, seq, end: r.end};
  }
  // The Issue of a subagent is chosen here without aggregate.mjs's launch map; the per-Issue counts must still be its.
  const got = {};
  for (const r of out) got[r.issue] = (got[r.issue] ?? 0) + 1;
  const bad = pop.filter((p) => got[p.issue] !== p.reviews).map((p) => `${p.issue}: ${got[p.issue] ?? 0} != ${p.reviews}`);
  if (bad.length) throw new Error(`review counts differ from the aggregate: ${bad.join(', ')}`);
  return {population: pop, reviews: out};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = args(process.argv.slice(2));
  const res = run(a);
  fs.writeFileSync(a.out, `${JSON.stringify(res, null, 2)}\n`);
  console.log(`issues ${res.population.length}, reviews ${res.reviews.length}`);
}
