// #2220 GraphQLite対標準SQLite再帰CTEの比較研究の共通部品。
// 開発用の評価資産であり、配布物（package.jsonのfiles）に入れない。外部npm packageを使わない。
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const QUERY_IDS = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8'];

// 研究計画で固定したGraphQLiteの版（docs/evidence/2220-graphqlite-study/README.md）。
// 拡張fileのSHA-256がこれと異なれば、ロードせずに止める（別の値を使うときは計画の逸脱として記録し、--ext-sha256で明示する）。
export const PINNED_EXTENSION = {
  version: 'v1.0.0',
  commit: '6210368cf4b0d02f595b2bbd7d12421a68113c26',
  asset: 'graphqlite-macos-x86_64.dylib',
  sha256: 'cc4c8e36ee66b4c14edc51442a5ab5063e5abf777284f291bb3081c555ccbfe4',
};

// オントロジーの種別（ノードのlabel）と関係型。投影のCypher文に名前を埋め込むので、この表にないものは拒否する。
export const KINDS = new Set([
  'Research', 'Hypothesis', 'Protocol', 'Criterion', 'Experiment', 'Condition', 'Run', 'Environment',
  'Artifact', 'Observation', 'Metric', 'Analysis', 'Comparison', 'Evidence', 'Claim',
  'ValidityAssessment', 'Reproduction', 'Decision', 'ImplementationRef', 'Reference', 'AuditEvent',
]);
export const RELATIONS = new Set([
  'DEFINES', 'SETS_CRITERION', 'PLANS', 'TESTS', 'HAS_CONDITION', 'EXECUTED_AS', 'UNDER_CONDITION', 'USED',
  'PRODUCED', 'DERIVED_FROM', 'COMPARES', 'PRODUCES_EVIDENCE', 'SUPPORTS', 'CONTRADICTS', 'EVALUATED_AGAINST',
  'ASSESSES', 'REPRODUCES', 'REPRODUCTION_RESULT', 'INFORMS', 'AUTHORIZES', 'SUPERSEDES', 'REFERENCES', 'INVALIDATES',
]);

// ---- UUID ----
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function isUuidV7(s) { return typeof s === 'string' && UUID_RE.test(s); }
export function uuidToBytes(s) {
  if (!isUuidV7(s)) throw new Error(`not a canonical UUIDv7: ${s}`);
  return Buffer.from(s.replaceAll('-', ''), 'hex');
}
export function bytesToUuid(b) {
  if (!(b instanceof Uint8Array) || b.length !== 16) throw new Error('UUID BLOB must be 16 bytes');
  const h = Buffer.from(b).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function sha256(data) { return createHash('sha256').update(data).digest('hex'); }
export function fileSha256(path) { return sha256(readFileSync(path)); }

// ---- 型付きの値 ----
// 比較は型ごと行う（integerの3とrealの3.0とtextの'3'は別の値）。SQLiteのtypeof()の名前を使う。
export function typed(t, v) {
  if (t === 'null') return { t: 'null', v: null };
  if (t === 'integer' || t === 'real') return { t, v: Number(v) };
  if (t === 'text') return { t, v: String(v) };
  if (t === 'blob') return { t, v: Buffer.from(v).toString('hex') };
  throw new Error(`unknown SQLite type ${t}`);
}

// ---- 問い合わせfileの読み込み ----
// 各fileは `-- part: <名前> <列>:<型> ...` で区切った部分問い合わせの並び。型はuuid（UUIDの正規文字列で比べる）かtyped（型付きで比べる）。
export function loadQuery(id, engine) {
  const ext = engine === 'cte' ? 'sql' : 'cypher';
  const path = join(HERE, 'queries', `${id}.${ext}`);
  const text = readFileSync(path, 'utf8');
  const parts = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^(?:--|\/\/) part: (\S+)((?: \S+:(?:uuid|typed))+)\s*$/);
    if (m) {
      cur = { name: m[1], columns: m[2].trim().split(' ').map((c) => { const [n, t] = c.split(':'); return { name: n, type: t }; }), body: [] };
      parts.push(cur);
    } else if (cur) cur.body.push(line);
  }
  for (const p of parts) p.text = p.body.filter((l) => !/^\s*(--|\/\/)/.test(l)).join('\n').trim();
  return { path, sha256: sha256(text), parts };
}

// ---- 正規化と比較 ----
function canonCell(col, cell) {
  if (col.type === 'uuid') {
    if (cell.t === 'null') return { t: 'null', v: null };
    if (cell.t === 'blob') return { t: 'uuid', v: bytesToUuid(Buffer.from(cell.v, 'hex')) };
    if (cell.t === 'text' && isUuidV7(cell.v)) return { t: 'uuid', v: cell.v };
    return { t: 'invalid-uuid', v: cell.v };
  }
  return cell;
}
// 行の集合として正規化する（重複行は1つにし、決まった順に並べる）。結果の順序と重複は比較しない。
export function canonRows(columns, rows) {
  const out = new Map();
  for (const r of rows) {
    const c = columns.map((col, i) => canonCell(col, r[i]));
    out.set(JSON.stringify(c), c);
  }
  return [...out.keys()].sort().map((k) => out.get(k));
}
export function diffParts(expected, actual) {
  const diffs = {};
  const names = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const n of names) {
    const e = new Set((expected[n] ?? []).map((r) => JSON.stringify(r)));
    const a = new Set((actual[n] ?? []).map((r) => JSON.stringify(r)));
    const missing = [...e].filter((x) => !a.has(x)).map((x) => JSON.parse(x));
    const extra = [...a].filter((x) => !e.has(x)).map((x) => JSON.parse(x));
    if (!(n in expected) || !(n in actual) || missing.length || extra.length) {
      diffs[n] = { missing, extra, missingPart: !(n in actual), unexpectedPart: !(n in expected) };
    }
  }
  return diffs;
}

// ---- 正本（research.dbに相当）----
// 正本はUUIDをBLOB 16 byteで持つ。値の型を保つためSTRICT表のANY列を使う。
export const SOURCE_DDL = `
PRAGMA foreign_keys = ON;
CREATE TABLE records (
  id BLOB PRIMARY KEY CHECK (length(id) = 16),
  kind TEXT NOT NULL,
  research_id BLOB CHECK (research_id IS NULL OR length(research_id) = 16),
  status TEXT,
  executor_id TEXT,
  title TEXT,
  value ANY
) STRICT;
CREATE TABLE links (
  id BLOB PRIMARY KEY CHECK (length(id) = 16),
  source_id BLOB NOT NULL REFERENCES records(id),
  relation TEXT NOT NULL,
  target_id BLOB NOT NULL REFERENCES records(id)
) STRICT;
CREATE INDEX links_by_source ON links(source_id, relation, target_id);
CREATE INDEX links_by_target ON links(target_id, relation, source_id);
CREATE INDEX records_by_research ON records(research_id, kind);
`;

export function sqliteValue(cell) {
  if (cell == null || cell.t === 'null') return null;
  if (cell.t === 'integer') return BigInt(cell.v);
  if (cell.t === 'real') return cell.v;
  if (cell.t === 'text') return cell.v;
  throw new Error(`unsupported value type ${cell.t}`);
}

export function loadSource(db, fixture) {
  db.exec(SOURCE_DDL);
  const insR = db.prepare('INSERT INTO records (id, kind, research_id, status, executor_id, title, value) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insL = db.prepare('INSERT INTO links (id, source_id, relation, target_id) VALUES (?, ?, ?, ?)');
  // realの値が整数に見えてもrealとして入れる（JSのnumberは型を区別しないため、SQLで明示する）。
  const insReal = db.prepare('UPDATE records SET value = CAST(? AS REAL) WHERE id = ?');
  db.exec('BEGIN');
  try {
    for (const r of fixture.records) {
      if (!KINDS.has(r.kind)) throw new Error(`unknown kind ${r.kind}`);
      insR.run(uuidToBytes(r.id), r.kind, r.research_id ? uuidToBytes(r.research_id) : null, r.status ?? null, r.executor_id ?? null, r.title ?? null, r.value && r.value.t !== 'real' ? sqliteValue(r.value) : null);
      if (r.value && r.value.t === 'real') insReal.run(r.value.v, uuidToBytes(r.id));
    }
    for (const l of fixture.links) {
      if (!RELATIONS.has(l.relation)) throw new Error(`unknown relation ${l.relation}`);
      insL.run(uuidToBytes(l.id), uuidToBytes(l.source), l.relation, uuidToBytes(l.target));
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// 正本を1つの読取りtransactionで読む（2つ以上のSELECTの間に別の接続が書いても、同じ時点の内容になる）。
export function inReadTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* 元の例外を優先する */ } throw e; }
}

// 正本の論理digest：全record・全linkを型付きで正規化して並べたもののSHA-256。recordとlinkを同じ時点で読む。
export function sourceLogicalDigest(db) {
  return inReadTransaction(db, () => logicalDigestOf(db));
}
function logicalDigestOf(db) {
  const nodes = db.prepare('SELECT id, kind, research_id, status, executor_id, title, typeof(value) AS vt, value FROM records').all()
    .map((r) => JSON.stringify([bytesToUuid(r.id), r.kind, r.research_id ? bytesToUuid(r.research_id) : null, r.status, r.executor_id, r.title, typed(r.vt, r.value)])).sort();
  const edges = db.prepare('SELECT id, source_id, relation, target_id FROM links').all()
    .map((l) => JSON.stringify([bytesToUuid(l.id), l.relation, bytesToUuid(l.source_id), bytesToUuid(l.target_id)])).sort();
  return { nodes: nodes.length, edges: edges.length, digest: sha256(JSON.stringify({ nodes, edges })) };
}

// ---- 方式A：標準SQLite再帰CTE ----
// 部分問い合わせを、宣言した列ごとにtypeof()を添えて包む。UUIDの引数はBLOBで渡す。
export function runCteQuery(db, query, params) {
  const out = {};
  for (const p of query.parts) {
    const sel = p.columns.map((c, i) => `typeof(q."${c.name}") AS t${i}, q."${c.name}" AS v${i}`).join(', ');
    const stmt = db.prepare(`SELECT ${sel} FROM (\n${p.text}\n) AS q`);
    const bind = {};
    for (const [k, v] of Object.entries(params)) if (p.text.includes(`:${k}`)) bind[k] = isUuidV7(v) ? uuidToBytes(v) : v;
    const rows = stmt.all(bind).map((r) => p.columns.map((_, i) => typed(r[`t${i}`], r[`v${i}`])));
    out[p.name] = canonRows(p.columns, rows);
  }
  return out;
}

export function explainPlan(db, query, partName, params) {
  const p = query.parts.find((x) => x.name === partName);
  const bind = {};
  for (const [k, v] of Object.entries(params)) if (p.text.includes(`:${k}`)) bind[k] = isUuidV7(v) ? uuidToBytes(v) : v;
  return db.prepare(`EXPLAIN QUERY PLAN ${p.text}`).all(bind).map((r) => r.detail);
}

// ---- 方式B：GraphQLite ----
// 拡張fileを検証する。SHA-256が固定値と違えば拒否する。node:sqliteのloadExtension(path)は入口の関数名を受け取らず、
// SQLiteはfile名から入口名を作る（graphqlite-macos-x86_64.dylibならsqlite3_graphqlitemacosx_init）ため、file名はgraphqlite.<拡張子>でなければならない。
// 通常fileでない・読めない場合も例外にせず、errorとして返す（呼出し側が結果を--outへ書けるように）。
export function checkExtension(path, expectedSha256 = PINNED_EXTENSION.sha256) {
  if (!path) return { status: 'not_provided' };
  if (!existsSync(path)) return { status: 'error', reason: 'extension file not found' };
  if (!statSync(path).isFile()) return { status: 'error', reason: 'extension path is not a regular file' };
  let actual;
  try { actual = fileSha256(path); } catch (e) { return { status: 'error', reason: `extension file could not be read: ${e?.code ?? e?.message ?? e}` }; }
  const name = basename(path);
  if (!/^(lib)?graphqlite\.(dylib|so|dll)$/.test(name)) {
    return { status: 'error', reason: `file name ${name} derives a wrong entry point; copy it as graphqlite.<ext>`, sha256: actual };
  }
  if (actual !== expectedSha256) return { status: 'error', reason: 'sha256 mismatch', sha256: actual, expected: expectedSha256 };
  return { status: 'ok', sha256: actual, bytes: statSync(path).size, fileName: name };
}

export function cypherRows(db, cypher, params, ncols) {
  const sel = Array.from({ length: ncols }, (_, i) => `typeof(c${i}) AS t${i}, c${i} AS v${i}`).join(', ');
  return db.prepare(`SELECT ${sel} FROM cypher_rows(?, ?)`).all(cypher, JSON.stringify(params))
    .map((r) => Array.from({ length: ncols }, (_, i) => typed(r[`t${i}`], r[`v${i}`])));
}

export function runCypherQuery(db, query, params) {
  const out = {};
  for (const p of query.parts) out[p.name] = canonRows(p.columns, cypherRows(db, p.text, params, p.columns.length));
  return out;
}

// 正本から投影する。ノードのlabelは種別、record_idは正本UUIDの正規文字列。NULLの属性は持たせない（Cypherではnullの属性は存在しない）。
// realは整数に見えてもtoFloat()で、integerはtoInteger()で入れ、JSONの数値で型が失われないようにする。
// 投影する記録・linkと、metaに残す正本のdigestは、正本の同じ読取りtransactionで読む（投影とdigestが別の時点にならない）。
// generationは世代の識別子（論理digestとは別。同じ正本から作り直した世代どうしも区別する）。
export function projectToGraph(db, source, { onStage, generation } = {}) {
  const { recs, links, src } = inReadTransaction(source, () => ({
    recs: source.prepare('SELECT id, kind, research_id, status, executor_id, title, typeof(value) AS vt, value FROM records ORDER BY id').all(),
    links: source.prepare('SELECT l.id, l.source_id, l.relation, l.target_id, s.kind AS sk, t.kind AS tk FROM links l JOIN records s ON s.id = l.source_id JOIN records t ON t.id = l.target_id ORDER BY l.id').all(),
    src: logicalDigestOf(source),
  }));
  const create = db.prepare('SELECT cypher(?, ?) AS r');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of recs) {
      if (!KINDS.has(r.kind)) throw new Error(`unknown kind ${r.kind}`);
      const props = { record_id: bytesToUuid(r.id) };
      const sets = ['record_id: $record_id'];
      for (const k of ['status', 'executor_id', 'title']) if (r[k] != null) { props[k] = r[k]; sets.push(`${k}: $${k}`); }
      if (r.research_id) { props.research_id = bytesToUuid(r.research_id); sets.push('research_id: $research_id'); }
      let tail = '';
      if (r.vt === 'integer') { props.value = Number(r.value); tail = ' SET n.value = toInteger($value)'; }
      else if (r.vt === 'real') { props.value = r.value; tail = ' SET n.value = toFloat($value)'; }
      else if (r.vt === 'text') { props.value = r.value; tail = ' SET n.value = $value'; }
      create.get(`CREATE (n:${r.kind} {${sets.join(', ')}})${tail}`, JSON.stringify(props));
    }
    onStage?.('after_nodes');
    for (const l of links) {
      if (!RELATIONS.has(l.relation)) throw new Error(`unknown relation ${l.relation}`);
      create.get(`MATCH (a:${l.sk} {record_id: $s}), (b:${l.tk} {record_id: $t}) CREATE (a)-[:${l.relation} {link_id: $l}]->(b)`,
        JSON.stringify({ s: bytesToUuid(l.source_id), t: bytesToUuid(l.target_id), l: bytesToUuid(l.id) }));
    }
    onStage?.('after_edges');
    db.exec('CREATE TABLE asc_projection_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) STRICT');
    db.prepare('INSERT INTO asc_projection_meta VALUES (?, ?)').run('source_digest', src.digest);
    if (generation) db.prepare('INSERT INTO asc_projection_meta VALUES (?, ?)').run('generation', generation);
    db.exec('COMMIT');
    return src;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* 元の例外を優先する */ } throw e; }
}

// 投影の論理digest。正本のdigestと同じ形に読み戻して比べる（再構築・往復の検査）。
export function graphLogicalDigest(db) {
  const nodes = cypherRows(db, 'MATCH (n) RETURN n.record_id, labels(n), n.research_id, n.status, n.executor_id, n.title, n.value', {}, 7)
    .map((c) => {
      const labels = c[1].t === 'text' ? JSON.parse(c[1].v) : null;
      const kind = Array.isArray(labels) && labels.length === 1 ? labels[0] : { invalidLabels: c[1] };
      const s = (x) => (x.t === 'null' ? null : x.v);
      return JSON.stringify([s(c[0]), kind, s(c[2]), s(c[3]), s(c[4]), s(c[5]), c[6]]);
    }).sort();
  const edges = cypherRows(db, 'MATCH (a)-[r]->(b) RETURN r.link_id, type(r), a.record_id, b.record_id', {}, 4)
    .map((c) => JSON.stringify(c.map((x) => (x.t === 'null' ? null : x.v)))).sort();
  return { nodes: nodes.length, edges: edges.length, digest: sha256(JSON.stringify({ nodes, edges })) };
}

export function readProjectionMeta(db, key = 'source_digest') {
  try { return db.prepare('SELECT v FROM asc_projection_meta WHERE k = ?').get(key)?.v ?? null; } catch { return null; }
}

// ---- 決定論的な乱数 ----
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function summarize(samples) {
  const s = [...samples].sort((a, b) => a - b);
  if (!s.length) return null;
  const q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { n: s.length, min: s[0], median: s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2, p95: q(0.95), max: s[s.length - 1] };
}
