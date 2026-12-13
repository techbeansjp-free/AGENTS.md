#!/usr/bin/env node
// #2220 GraphQLite対標準SQLite再帰CTEの比較試験器。使い方は同じdirectoryのREADME.md。
// 開発用の評価資産であり、配布物（package.jsonのfiles）に入れない。外部npm packageを使わない。
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, statSync, copyFileSync, readdirSync } from 'node:fs';
import { tmpdir, release, cpus } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  HERE, QUERY_IDS, PINNED_EXTENSION, loadQuery, loadSource, sourceLogicalDigest, runCteQuery, runCypherQuery,
  explainPlan, checkExtension, graphLogicalDigest, diffParts, fileSha256, mulberry32, summarize, uuidToBytes, bytesToUuid,
} from './graph-lib.mjs';
import { goldenFixture, generateFixture } from './fixture.mjs';
import { oracle, expandGolden, SPEC } from './oracle.mjs';
import { buildGeneration, openGraph, openPublished, PUBLISHED } from './projector.mjs';

const HARNESS_VERSION = 2;
const USAGE = `usage:
  node bench/research-graph/run.mjs check [--ext <path>] [--ext-sha256 <hex>] [--sizes 1000] [--seed 2220] [--out <file>] [--work <dir>] [--keep]
  node bench/research-graph/run.mjs validate-cypher --ext <path> [--ext-sha256 <hex>] [--out <file>]
  node bench/research-graph/run.mjs perf --timing --confirm-quiet-machine [--ext <path>] [--sizes 1000,10000,100000] [--trials 30] [--engine cte|graph|both] [--seed 2220] [--out <file>] [--work <dir>]
  node bench/research-graph/run.mjs dump-fixture [--fixture golden|generated] [--sizes 1000] [--seed 2220] [--out <file>]
--extを省くと環境変数GRAPHQLITE_EXTを使う。どちらも無ければ方式B（GraphQLite）の項目はnot_runになる（passとは数えない）。
--ext・--ext-sha256に空の値は渡せない。同じ--workを使うcheck・perfは同時に1つだけ動く（<work>/.run.lock）。`;

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      ext: { type: 'string' }, 'ext-sha256': { type: 'string' }, sizes: { type: 'string' }, seed: { type: 'string' },
      out: { type: 'string' }, work: { type: 'string' }, keep: { type: 'boolean' }, timing: { type: 'boolean' },
      'confirm-quiet-machine': { type: 'boolean' }, trials: { type: 'string' }, engine: { type: 'string' }, fixture: { type: 'string' },
    },
  });
} catch (e) {
  // 未知のoptionや値の欠落（parseArgsの例外）も、不正な引数として終了値2にする
  process.stderr.write(`${e.message}\n${USAGE}\n`);
  process.exit(2);
}
const { values: opt, positionals } = parsed;
const cmd = positionals[0];

// 不正な引数は終了値2で止める（NaNや未知の値を黙って既定動作・空の計測にしない）
function badArg(message) {
  process.stderr.write(`${message}\n${USAGE}\n`);
  process.exit(2);
}
function intArg(name, fallback, min) {
  const raw = opt[name] ?? String(fallback);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min) badArg(`--${name} must be an integer >= ${min}: ${raw}`);
  return Number(raw);
}
function sizesArg(fallback) {
  const raw = opt.sizes ?? fallback;
  return raw.split(',').map((t) => {
    if (!/^\d+$/.test(t) || !Number.isSafeInteger(Number(t)) || Number(t) < 1) badArg(`--sizes must be a comma-separated list of integers >= 1: ${raw}`);
    return Number(t);
  });
}
if (opt.engine !== undefined && !['cte', 'graph', 'both'].includes(opt.engine)) badArg(`--engine must be cte, graph or both: ${opt.engine}`);
if (opt.fixture !== undefined && !['golden', 'generated'].includes(opt.fixture)) badArg(`--fixture must be golden or generated: ${opt.fixture}`);
const seed = intArg('seed', 2220, 0);
const trials = intArg('trials', 30, 1);
if (opt.sizes !== undefined) sizesArg('');
// 明示した空の--extを「未指定」にしない（環境変数へも落とさない）。環境変数は--extが無い時だけ使う。
if (opt.ext === '') badArg('--ext must not be empty');
if (opt['ext-sha256'] !== undefined && !/^[0-9a-f]{64}$/.test(opt['ext-sha256'])) badArg(`--ext-sha256 must be 64 lowercase hex digits: ${opt['ext-sha256']}`);
const extPath = opt.ext !== undefined ? opt.ext : (process.env.GRAPHQLITE_EXT || null);

// 結果のJSONを出す。終了値はprocess.exitCodeで渡し、process.exit()を呼ばない（pipeへの書込みが途中で切れないように）。
function emit(obj) {
  const text = `${JSON.stringify(obj, null, 2)}\n`;
  if (opt.out) writeFileSync(opt.out, text); else process.stdout.write(text);
}

// 同じ--workで並行に動くと、source.db・投影の一時file・故障注入のdirectoryを互いに消し合う。--workごとに1つだけ動かす。
// lockはこのprocessの終了時に消す。SIGKILL等で残った場合は、他に動いていないことを確かめてから手で消す。
function lockWork(work) {
  mkdirSync(work, { recursive: true });
  const lock = join(work, '.run.lock');
  try { mkdirSync(lock); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    process.stderr.write(`another run is using --work ${work} (${lock} exists; remove it only if no run is active)\n`);
    process.exit(2);
  }
  process.on('exit', () => rmSync(lock, { recursive: true, force: true }));
}

function environment() {
  const db = new DatabaseSync(':memory:');
  const v = db.prepare('SELECT sqlite_version() AS v').get().v;
  db.close();
  const files = ['graph-lib.mjs', 'fixture.mjs', 'oracle.mjs', 'projector.mjs', 'crash-child.mjs', 'run.mjs', 'oracle/golden-expected.json',
    ...QUERY_IDS.flatMap((q) => [`queries/${q}.sql`, `queries/${q}.cypher`])];
  return {
    harnessVersion: HARNESS_VERSION, node: process.version, sqlite: v, platform: process.platform, arch: process.arch, osRelease: release(),
    cpu: cpus()[0]?.model ?? null, startedAt: new Date().toISOString(),
    files: Object.fromEntries(files.map((f) => [f, fileSha256(join(HERE, f))])),
  };
}

function extensionInfo() {
  const info = checkExtension(extPath, opt['ext-sha256'] ?? PINNED_EXTENSION.sha256);
  return { ...info, pinned: PINNED_EXTENSION, overriddenSha256: Boolean(opt['ext-sha256']) };
}

function sourceFile(dir, fx) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'source.db');
  rmSync(path, { force: true });
  const db = new DatabaseSync(path);
  loadSource(db, fx);
  db.close();
  return path;
}

function queryShapeCheck() {
  const problems = [];
  for (const q of QUERY_IDS) for (const engine of ['cte', 'cypher']) {
    const parts = loadQuery(q, engine).parts.map((p) => `${p.name}:${p.columns.map((c) => `${c.name}:${c.type}`).join(',')}`);
    const spec = Object.entries(SPEC[q]).map(([n, c]) => `${n}:${c.join(',')}`);
    if (JSON.stringify(parts) !== JSON.stringify(spec)) problems.push({ query: q, engine, parts, spec });
  }
  return problems.length ? { status: 'fail', problems } : { status: 'pass' };
}

function fixtureCases(fx) {
  if (fx.name === 'golden') {
    const golden = JSON.parse(readFileSync(join(HERE, 'oracle/golden-expected.json'), 'utf8'));
    return QUERY_IDS.flatMap((q) => golden.cases[q].map((c) => {
      const params = Object.fromEntries(Object.entries(c.params).map(([k, v]) => [k, fx.names[v]]));
      return { q, params, paramNames: c.params, expected: expandGolden(fx, q, c.expected), expectedSource: 'hand-written' };
    }));
  }
  return QUERY_IDS.flatMap((q) => fx.cases[q].map((params) => ({ q, params, expected: oracle(fx, q, params), expectedSource: 'oracle.mjs' })));
}

function compare(expected, actual) {
  const d = diffParts(expected, actual);
  return Object.keys(d).length ? { status: 'fail', diff: d } : { status: 'pass' };
}

function safe(fn) {
  try { return fn(); } catch (e) { return { status: 'error', error: String(e?.message ?? e) }; }
}

// ---- check ----
function runCheck() {
  const env = environment();
  const ext = extensionInfo();
  if (ext.status === 'error') { emit({ env, extension: ext, verdict: 'error' }); process.exitCode = 2; return; }
  const haveExt = ext.status === 'ok';
  const notRun = { status: 'not_run', reason: 'GraphQLite extension not provided (--ext or GRAPHQLITE_EXT)' };
  const work = opt.work ?? mkdtempSync(join(tmpdir(), 'asc-research-graph-'));
  lockWork(work);
  const sizes = sizesArg('1000');
  const fixtures = [goldenFixture(), ...sizes.map((n) => generateFixture({ seed, nodes: n }))];
  const result = { env, extension: ext, work: opt.keep ? work : null, shape: queryShapeCheck(), fixtures: [] };

  for (const fx of fixtures) {
    const dir = join(work, fx.name);
    const srcPath = sourceFile(dir, fx);
    const src = new DatabaseSync(srcPath);
    const before = sourceLogicalDigest(src);
    const fr = { name: fx.name, seed: fx.seed ?? null, records: fx.records.length, links: fx.links.length, sourceDigest: before.digest, cases: [], checks: {} };
    const cases = fixtureCases(fx);
    const cq = Object.fromEntries(QUERY_IDS.map((q) => [q, loadQuery(q, 'cte')]));
    const yq = Object.fromEntries(QUERY_IDS.map((q) => [q, loadQuery(q, 'cypher')]));

    // 方式B：投影（拡張がある場合だけ）
    let graph = null;
    let projected = false; // 投影（buildGeneration）が最後まで動いたか。拡張の照合の成功とは別に記録する
    if (haveExt) {
      fr.checks.projection = safe(() => {
        const gdir = join(dir, 'graph');
        mkdirSync(gdir, { recursive: true });
        buildGeneration(srcPath, gdir, extPath);
        projected = true;
        const opened = openPublished(gdir, extPath, srcPath);
        if (opened.status !== 'ok') return { status: 'fail', opened };
        graph = opened.db;
        return { status: 'pass' };
      });
    } else fr.checks.projection = notRun;

    for (const c of cases) {
      const row = { query: c.q, params: c.paramNames ?? c.params, expectedSource: c.expectedSource };
      if (fx.name === 'golden') row.oracleVsHand = compare(c.expected, oracle(fx, c.q, c.params));
      row.cte = safe(() => compare(c.expected, runCteQuery(src, cq[c.q], c.params)));
      row.cypher = graph ? safe(() => compare(c.expected, runCypherQuery(graph, yq[c.q], c.params))) : (haveExt ? { status: 'error', error: 'projection failed' } : notRun);
      fr.cases.push(row);
    }

    // UUIDの往復（正本のBLOB→文字列→BLOB）
    fr.checks.uuidRoundTripSource = safe(() => {
      const bad = src.prepare('SELECT id FROM records UNION ALL SELECT id FROM links').all().filter((r) => !Buffer.from(r.id).equals(uuidToBytes(bytesToUuid(r.id))));
      return bad.length ? { status: 'fail', count: bad.length } : { status: 'pass' };
    });
    // 逆向きの再帰（Q5）が索引を使うか（ADR 0003の知見）
    if (fx.name === 'golden') {
      fr.checks.planQ5Reverse = safe(() => {
        const plan = explainPlan(src, cq.Q5, 'derived', { id: fx.names.A2 });
        const usesIndex = plan.some((d) => /links_by_target/.test(d));
        const fullScan = plan.some((d) => /^SCAN (l|links)\b/.test(d));
        return { status: usesIndex && !fullScan ? 'pass' : 'fail', plan };
      });
    }
    if (graph) {
      // G02/G04：投影の論理digestが正本と一致する（UUID文字列・型・NULL・Unicode・重複辺）
      fr.checks.projectionMatchesSource = safe(() => {
        const g = graphLogicalDigest(graph);
        return g.digest === before.digest && g.nodes === before.nodes && g.edges === before.edges ? { status: 'pass', graph: g } : { status: 'fail', graph: g, source: before };
      });
      graph.close();
      // G04：投影を消して作り直しても論理的に一致する
      fr.checks.rebuild = safe(() => {
        const gdir = join(dir, 'graph');
        rmSync(join(gdir, PUBLISHED), { force: true });
        buildGeneration(srcPath, gdir, extPath);
        const o = openPublished(gdir, extPath, srcPath);
        if (o.status !== 'ok') return { status: 'fail', opened: o.status };
        const g = graphLogicalDigest(o.db);
        o.db.close();
        return g.digest === before.digest ? { status: 'pass' } : { status: 'fail', graph: g, source: before };
      });
      if (fx.name === 'golden') {
        fr.checks.staleProjectionRefused = safe(() => staleCheck(dir, srcPath));
        fr.checks.transaction = safe(() => transactionCheck(dir));
        fr.checks.crash = safe(() => crashCheck(dir, srcPath, before.digest));
      }
    } else {
      // 拡張が無いのか、投影が動かなかったのか、投影は動いたが公開した世代を開けなかったのかを区別して残す
      const skipped = !haveExt ? notRun : { status: 'not_run', reason: projected ? 'published projection could not be opened' : 'projection did not run to completion' };
      for (const k of ['projectionMatchesSource', 'rebuild']) fr.checks[k] = skipped;
      if (fx.name === 'golden') for (const k of ['staleProjectionRefused', 'transaction', 'crash']) fr.checks[k] = skipped;
    }
    // 正本が投影で変わらず、拡張のschemaが正本に作られていない
    fr.checks.sourceUnchanged = safe(() => {
      const after = sourceLogicalDigest(src);
      const tables = src.prepare("SELECT name FROM sqlite_schema WHERE type IN ('table','index','trigger','view') ORDER BY name").all().map((r) => r.name);
      const expected = ['links', 'links_by_source', 'links_by_target', 'records', 'records_by_research', 'sqlite_autoindex_links_1', 'sqlite_autoindex_records_1'];
      const ok = after.digest === before.digest && JSON.stringify(tables) === JSON.stringify(expected);
      if (!ok) return { status: 'fail', tables };
      // 投影が動かなかった場合は「投影で正本が変わらない」ことを確かめていないので、passにしない。
      // 拡張の照合に通っても、ロード・投影が失敗すれば投影は動いていない。
      if (projected) return { status: 'pass', tables };
      return { ...(haveExt ? { status: 'not_run', reason: 'projection did not run to completion' } : notRun), tables, note: 'source checked, but no projection ran' };
    });
    src.close();
    result.fixtures.push(fr);
  }
  if (!opt.keep && !opt.work) rmSync(work, { recursive: true, force: true });
  result.summary = summarizeStatuses(result);
  emit(result);
  process.exitCode = result.summary.verdict === 'pass' ? 0 : result.summary.verdict === 'incomplete' ? 3 : result.summary.verdict === 'fail' ? 1 : 2;
}

function staleCheck(dir, srcPath) {
  const gdir = join(dir, 'graph');
  const copy = join(dir, 'source-modified.db');
  copyFileSync(srcPath, copy);
  const db = new DatabaseSync(copy);
  db.prepare('INSERT INTO records (id, kind) VALUES (?, ?)').run(uuidToBytes('01936a00-0000-7000-8000-ffffffffffff'), 'Artifact');
  db.close();
  const o = openPublished(gdir, extPath, copy);
  if (o.db) o.db.close();
  rmSync(copy, { force: true });
  return { status: o.status === 'stale' ? 'pass' : 'fail', opened: o.status };
}

function transactionCheck(dir) {
  const path = join(dir, 'tx.db');
  rmSync(path, { force: true });
  const g = openGraph(path, extPath);
  const count = () => g.prepare("SELECT c0 FROM cypher_rows('MATCH (n) RETURN count(n)')").get().c0;
  const n0 = count();
  g.exec('BEGIN');
  g.prepare('SELECT cypher(?) AS r').get("CREATE (:Artifact {record_id: '01936a00-0000-7000-8000-fffffffffffe'})");
  const inside = count();
  g.exec('ROLLBACK');
  const n1 = count();
  g.exec('BEGIN');
  g.prepare('SELECT cypher(?) AS r').get("CREATE (:Artifact {record_id: '01936a00-0000-7000-8000-fffffffffffd'})");
  g.exec('COMMIT');
  const n2 = count();
  g.close();
  rmSync(path, { force: true });
  const ok = inside === n0 + 1 && n1 === n0 && n2 === n0 + 1;
  return { status: ok ? 'pass' : 'fail', before: n0, insideTx: inside, afterRollback: n1, afterCommit: n2 };
}

// G05：投影の途中・commit前後・公開前後でSIGKILLし、正本が変わらず、未完成の世代を使わないことを確かめる。
// 前の世代と新しい世代は同じ正本から作るので論理digestでは区別できない。世代の識別子（generation）で、
// 公開前に止まれば前の世代が、公開後に止まれば新しい世代が公開名にあることを確かめる。
function crashCheck(dir, srcPath, sourceDigest) {
  const points = ['after_nodes', 'after_edges', 'before_publish', 'after_publish'];
  const out = {};
  let ok = true;
  for (const withPrevious of [false, true]) {
    for (const point of points) {
      const gdir = join(dir, `crash-${withPrevious ? 'prev' : 'empty'}-${point}`);
      rmSync(gdir, { recursive: true, force: true });
      mkdirSync(gdir, { recursive: true });
      const previousGeneration = withPrevious ? buildGeneration(srcPath, gdir, extPath).generation : null;
      const r = spawnSync(process.execPath, [join(HERE, 'crash-child.mjs'), srcPath, gdir, extPath, point], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      const src = new DatabaseSync(srcPath, { readOnly: true });
      const srcOk = sourceLogicalDigest(src).digest === sourceDigest;
      src.close();
      const o = openPublished(gdir, extPath, srcPath);
      let graphOk = null;
      if (o.db) { graphOk = graphLogicalDigest(o.db).digest === sourceDigest; o.db.close(); }
      const expectPublished = withPrevious || point === 'after_publish';
      const generation = o.generation ?? null;
      // 公開後：前の世代と違う、新しい世代。公開前：前の世代のまま（前の世代が無ければ公開名が無い）。
      const generationOk = point === 'after_publish' ? generation !== null && generation !== previousGeneration : generation === previousGeneration;
      const pass = r.signal === 'SIGKILL' && srcOk && (expectPublished ? o.status === 'ok' && graphOk === true && generationOk : o.status === 'missing');
      ok &&= pass;
      out[`${withPrevious ? 'previous' : 'empty'}:${point}`] = { status: pass ? 'pass' : 'fail', signal: r.signal, sourceUnchanged: srcOk, opened: o.status, graphMatchesSource: graphOk, previousGeneration, generation, generationOk, leftovers: readdirSync(gdir) };
    }
  }
  return { status: ok ? 'pass' : 'fail', points: out };
}

function summarizeStatuses(result) {
  const counts = { pass: 0, fail: 0, error: 0, not_run: 0 };
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    if (typeof x.status === 'string' && x.status in counts) { counts[x.status]++; return; }
    for (const v of Object.values(x)) if (v && typeof v === 'object') visit(v);
  };
  visit(result.shape);
  for (const f of result.fixtures) { for (const c of f.cases) { visit(c.oracleVsHand); visit(c.cte); visit(c.cypher); } for (const k of Object.values(f.checks)) visit(k); }
  const verdict = counts.error ? 'error' : counts.fail ? 'fail' : counts.not_run ? 'incomplete' : 'pass';
  return { counts, verdict };
}

// ---- validate-cypher：Cypherの文面の構文・意味の静的検査だけ（グラフを読まず、結果を観測しない） ----
function runValidate() {
  const ext = extensionInfo();
  if (ext.status !== 'ok') { emit({ extension: ext, verdict: 'error' }); process.exitCode = 2; return; }
  const db = openGraph(':memory:', extPath);
  const out = {};
  let ok = true;
  for (const q of QUERY_IDS) for (const p of loadQuery(q, 'cypher').parts) {
    const r = JSON.parse(db.prepare('SELECT cypher_validate(?) AS r').get(p.text).r);
    out[`${q}.${p.name}`] = r;
    if (r.valid === false || r.error) ok = false;
  }
  // 投影・読み戻しで使う文面の形（graph-lib.mjsのprojectToGraph・graphLogicalDigestと同じ形）
  const templates = {
    'projection.node': 'CREATE (n:Run {record_id: $record_id, status: $status, executor_id: $executor_id, research_id: $research_id}) SET n.value = toFloat($value)',
    'projection.nodeInteger': 'CREATE (n:Metric {record_id: $record_id}) SET n.value = toInteger($value)',
    'projection.edge': 'MATCH (a:Evidence {record_id: $s}), (b:Claim {record_id: $t}) CREATE (a)-[:SUPPORTS {link_id: $l}]->(b)',
    'readback.nodes': 'MATCH (n) RETURN n.record_id, labels(n), n.research_id, n.status, n.executor_id, n.title, n.value',
    'readback.edges': 'MATCH (a)-[r]->(b) RETURN r.link_id, type(r), a.record_id, b.record_id',
  };
  for (const [k, text] of Object.entries(templates)) {
    const r = JSON.parse(db.prepare('SELECT cypher_validate(?) AS r').get(text).r);
    out[k] = r;
    if (r.valid === false || r.error) ok = false;
  }
  db.close();
  emit({ env: environment(), extension: ext, results: out, verdict: ok ? 'pass' : 'fail' });
  process.exitCode = ok ? 0 : 1;
}

// ---- perf：性能・容量の計測。他の計測と重ならない時間に、明示の2つのflagがある時だけ動く ----
function runPerf() {
  if (!opt.timing || !opt['confirm-quiet-machine']) {
    process.stderr.write('perf requires --timing and --confirm-quiet-machine (run only when no other benchmark or quality run is active)\n');
    process.exit(2);
  }
  const ext = extensionInfo();
  if (ext.status === 'error') { emit({ extension: ext, verdict: 'error' }); process.exitCode = 2; return; }
  const engine = opt.engine ?? 'both';
  const engines = engine === 'both' ? ['cte', 'graph'] : [engine];
  if (engines.includes('graph') && ext.status !== 'ok') { process.stderr.write('graph engine requires --ext\n'); process.exit(2); }
  const sizes = sizesArg('1000,10000,100000');
  const work = opt.work ?? mkdtempSync(join(tmpdir(), 'asc-research-graph-perf-'));
  lockWork(work);
  const rnd = mulberry32(seed ^ 0x5eed);
  const res = { env: environment(), extension: ext, trials, seed, engines, sizes: [] };
  for (const n of sizes) {
    const fx = generateFixture({ seed, nodes: n });
    const dir = join(work, fx.name);
    mkdirSync(dir, { recursive: true });
    const sz = { nodes: fx.records.length, edges: fx.links.length, setup: {}, bytes: {}, rss: {}, queries: {}, correctness: {} };
    let t = performance.now();
    const srcPath = sourceFile(dir, fx);
    sz.setup.sourceLoadMs = performance.now() - t;
    sz.bytes.source = statSync(srcPath).size;
    sz.rss.afterSource = process.memoryUsage().rss;
    const gdir = join(dir, 'graph');
    if (engines.includes('graph')) {
      mkdirSync(gdir, { recursive: true });
      t = performance.now();
      buildGeneration(srcPath, gdir, extPath);
      sz.setup.projectionMs = performance.now() - t;
      sz.bytes.graph = statSync(join(gdir, PUBLISHED)).size;
      sz.rss.afterProjection = process.memoryUsage().rss;
    }
    const cases = QUERY_IDS.flatMap((q) => fx.cases[q].map((params) => ({ q, params, expected: oracle(fx, q, params) })));
    const qs = { cte: Object.fromEntries(QUERY_IDS.map((q) => [q, loadQuery(q, 'cte')])), graph: Object.fromEntries(QUERY_IDS.map((q) => [q, loadQuery(q, 'cypher')])) };
    // 鮮度の確認（正本のdigestの再計算）は試験器の方式の費用でGraphQLiteの費用ではないので、接続を開く時間に含めず別に測る。
    // 投影時の正本digestは計測の前に1回だけ読み、試行ごとには正本のdigestの再計算だけを測る（拡張のロード・metaの読取りを含めない）。
    let projectedDigest = null;
    if (engines.includes('graph')) {
      const fresh = openPublished(gdir, extPath, srcPath);
      if (fresh.status !== 'ok') throw new Error(`projection not usable: ${fresh.status}`);
      projectedDigest = fresh.digest;
      fresh.db.close();
    }
    const open = (e) => (e === 'cte' ? new DatabaseSync(srcPath, { readOnly: true }) : openGraph(join(gdir, PUBLISHED), extPath));
    const exec = (e, db, c) => (e === 'cte' ? runCteQuery(db, qs.cte[c.q], c.params) : runCypherQuery(db, qs.graph[c.q], c.params));
    const warm = Object.fromEntries(engines.map((e) => [e, open(e)]));
    for (let i = 0; i < trials; i++) {
      const order = [...engines].sort(() => rnd() - 0.5);
      for (const e of order) {
        if (e === 'graph') {
          t = performance.now();
          const s = new DatabaseSync(srcPath, { readOnly: true });
          const current = sourceLogicalDigest(s).digest;
          s.close();
          (sz.queries['graph:freshness-check'] ??= []).push(performance.now() - t);
          if (current !== projectedDigest) throw new Error('source changed during perf: the projection is stale');
        }
        // cold：caseごとに接続を開き直す（graphは拡張のロードを含み、鮮度の確認は含まない）。開く時間と、その接続での問い合わせの時間を分けて記録する
        for (const c of cases) {
          t = performance.now();
          const cdb = open(e);
          (sz.queries[`${e}:cold-open`] ??= []).push(performance.now() - t);
          t = performance.now();
          exec(e, cdb, c);
          (sz.queries[`${e}:cold:${c.q}`] ??= []).push(performance.now() - t);
          cdb.close();
        }
        // warm：同じ接続を使い続ける
        for (const c of cases) {
          t = performance.now();
          const got = exec(e, warm[e], c);
          const ms = performance.now() - t;
          (sz.queries[`${e}:${c.q}`] ??= []).push(ms);
          if (i === 0) {
            const cmp = compare(c.expected, got);
            sz.correctness[`${e}:${c.q}:${JSON.stringify(c.params)}`] = cmp.status;
          }
        }
      }
    }
    for (const db of Object.values(warm)) db.close();
    sz.rss.end = process.memoryUsage().rss;
    sz.summary = Object.fromEntries(Object.entries(sz.queries).map(([k, v]) => [k, summarize(v)]));
    // 誤った答えを返した方式・問い合わせの時間（warmとcold）は比較に使えない。summaryから消さず、ここに名前を挙げる（全件passなら出さない）。
    const notComparable = new Set();
    for (const [k, s] of Object.entries(sz.correctness)) {
      if (s === 'pass') continue;
      const [e, q] = k.split(':');
      notComparable.add(`${e}:${q}`).add(`${e}:cold:${q}`);
    }
    if (notComparable.size) sz.timingsNotComparable = [...notComparable].sort();
    res.sizes.push(sz);
  }
  if (!opt.work) rmSync(work, { recursive: true, force: true });
  // 1回目の試行の照合が1件でもpassでなければ、判定をfail（errorがあればerror）にし、終了値を0以外にする（checkと同じ対応）。
  const statuses = res.sizes.flatMap((sz) => Object.values(sz.correctness));
  res.verdict = statuses.includes('error') ? 'error' : statuses.every((s) => s === 'pass') ? 'pass' : 'fail';
  emit(res);
  if (res.verdict !== 'pass') {
    process.stderr.write(`perf: correctness is not pass for every case (verdict ${res.verdict}); timings listed in timingsNotComparable must not be compared\n`);
  }
  process.exitCode = res.verdict === 'pass' ? 0 : res.verdict === 'fail' ? 1 : 2;
}

function runDump() {
  const fx = opt.fixture === 'generated' ? generateFixture({ seed, nodes: sizesArg('1000')[0] }) : goldenFixture();
  emit(fx);
}

switch (cmd) {
  case 'check': runCheck(); break;
  case 'validate-cypher': runValidate(); break;
  case 'perf': runPerf(); break;
  case 'dump-fixture': runDump(); break;
  default: process.stderr.write(`${USAGE}\n`); process.exit(cmd ? 2 : 0);
}
