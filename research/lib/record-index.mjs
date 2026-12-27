// SQLite index rebuilt from the research record branch (research mode, pre-integration component).
//
// The branch is the source of truth; the index is derived and may be deleted at any time. A rebuild reads the
// branch tip, checks it and fails closed (nothing is written) on:
//   - a history that modified, deleted or retyped a file (the branch is append-only);
//   - a file that does not parse or does not fit its path;
//   - a dangling reference (end without start, experiment without research, retry_of, derived_from or a
//     correction pointing at nothing, a freeze of an unknown number);
//   - a missing or corrupt original in the content-hash store (or no store given while originals are referenced).
// The index records the tip and the research tags it was built from; when either has moved, the index is stale.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {git, GitStoreError} from './git.mjs';
import {tip as branchTip, readTree, EVENT_SCHEMA} from './record-store.mjs';
import {isResearchNumber, isExperimentNumber, parseFreezeTag} from './numbering.mjs';
import {isUuidv7} from './uuidv7.mjs';
import {readArtifact} from './cas.mjs';

export const INDEX_SCHEMA = 'asc-research-index/v1';

const DDL = `
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE event(id TEXT PRIMARY KEY, type TEXT NOT NULL, path TEXT NOT NULL UNIQUE, research TEXT, recorded_at TEXT NOT NULL,
  executor_name TEXT, executor_email TEXT, executor_source TEXT, blob TEXT NOT NULL);
CREATE TABLE research(number TEXT PRIMARY KEY, title TEXT NOT NULL, derived_from TEXT, event_id TEXT NOT NULL REFERENCES event(id) DEFERRABLE INITIALLY DEFERRED);
CREATE TABLE experiment(number TEXT PRIMARY KEY, research TEXT NOT NULL REFERENCES research(number) DEFERRABLE INITIALLY DEFERRED, title TEXT NOT NULL,
  derived_from TEXT, event_id TEXT NOT NULL REFERENCES event(id) DEFERRABLE INITIALLY DEFERRED);
CREATE TABLE run(run_id TEXT PRIMARY KEY, experiment TEXT NOT NULL REFERENCES experiment(number) DEFERRABLE INITIALLY DEFERRED, retry_of TEXT REFERENCES run(run_id) DEFERRABLE INITIALLY DEFERRED,
  plan_version TEXT, conditions TEXT NOT NULL, started_at TEXT NOT NULL, end_event_id TEXT, status TEXT NOT NULL, exit_code INTEGER);
CREATE TABLE correction(id TEXT PRIMARY KEY REFERENCES event(id) DEFERRABLE INITIALLY DEFERRED, corrects TEXT NOT NULL REFERENCES event(id) DEFERRABLE INITIALLY DEFERRED, reason TEXT NOT NULL,
  replacement TEXT NOT NULL);
CREATE TABLE current_correction(event_id TEXT PRIMARY KEY REFERENCES event(id) DEFERRABLE INITIALLY DEFERRED, correction_id TEXT NOT NULL REFERENCES correction(id) DEFERRABLE INITIALLY DEFERRED);
CREATE TABLE artifact(event_id TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, source TEXT NOT NULL, role TEXT,
  PRIMARY KEY(event_id, sha256, source));
CREATE TABLE freeze(path TEXT PRIMARY KEY, number TEXT NOT NULL, stamp TEXT NOT NULL, kind TEXT NOT NULL, code_sha TEXT, patch_sha256 TEXT);
CREATE TABLE tag(name TEXT PRIMARY KEY, number TEXT NOT NULL, kind TEXT NOT NULL, commit_id TEXT NOT NULL, freeze_path TEXT);
`;

const LOGICAL_TABLES = ['event', 'research', 'experiment', 'run', 'correction', 'current_correction', 'artifact', 'freeze', 'tag'];

/** Research tags as [{name, commit}] sorted by name; a tag that is not a valid freeze name is a problem. */
function researchTags(store) {
  const lines = git(store.repo, ['for-each-ref', '--format=%(refname:strip=2) %(*objectname) %(objectname) %(objecttype)', 'refs/tags/research/']).stdout.split('\n').filter(Boolean);
  return lines.map((l) => {
    const [name, peeled, oid, type] = l.split(' ');
    return {name, oid, type, commit: type === 'tag' ? peeled : oid, annotated: type === 'tag'};
  }).sort((a, b) => (a.name < b.name ? -1 : 1));
}

const tagsDigest = (tags) => createHash('sha256').update(tags.map((t) => `${t.name} ${t.type} ${t.oid} ${t.commit}`).join('\n')).digest('hex');

function historyViolations(store, tipId) {
  // -m: compare a merge with each parent. Any line here is a delete, modify or type change.
  const r = git(store.repo, ['log', '-m', '--no-renames', '--diff-filter=DMT', '--name-status', '--format=commit %H', tipId]).stdout;
  const problems = [];
  let commit = null;
  for (const line of r.split('\n')) {
    if (line.startsWith('commit ')) commit = line.slice(7);
    else if (line.trim()) problems.push({kind: 'not-append-only', commit, change: line.trim()});
  }
  return problems;
}

// records/<R>/<R.n>/…: the experiment directory must belong to the research directory above it
const underResearch = (s) => isExperimentNumber(s[2]) && s[2].startsWith(`${s[1]}.`);

// Order in which files were added to the branch (parents before children). The newest correction is the one
// added last in history, not the one with the largest UUIDv7: clocks of different writers are not comparable.
// -m also lists a file first added by a merge commit; the earliest commit that adds a path counts.
function additionOrder(store, tipId) {
  const order = new Map();
  const outText = git(store.repo, ['log', '-m', '--reverse', '--topo-order', '--no-renames', '--diff-filter=A', '--name-only', '--format=%x00', tipId, '--', 'records']).stdout;
  let commitIndex = 0;
  for (const chunk of outText.split('\0')) {
    const names = chunk.split('\n').filter(Boolean);
    if (!names.length) continue;
    commitIndex++;
    for (const n of names) if (!order.has(n)) order.set(n, commitIndex);
  }
  return order;
}

function parseJson(f, problems) {
  try {
    const v = JSON.parse(f.data.toString('utf8'));
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v;
  } catch (e) {
    problems.push({kind: 'unreadable', path: f.path, reason: e.message});
    return null;
  }
}

/**
 * Check the branch and build the logical model. Resolves {tip, tags, model, problems}; never writes.
 * `casRoot` is the content-hash store root (research/lib/cas.mjs) holding the originals.
 */
export async function verifyStore(store, {casRoot = null} = {}) {
  const tipId = branchTip(store);
  const tags = researchTags(store);
  const problems = [];
  const model = {event: [], research: [], experiment: [], run: [], correction: [], current_correction: [], artifact: [], freeze: [], tag: []};
  if (!tipId) {
    for (const t of tags) problems.push({kind: 'dangling-tag', tag: t.name, reason: 'store branch does not exist'});
    return {tip: null, tags, model, problems};
  }
  problems.push(...historyViolations(store, tipId));

  const events = new Map();
  const researches = new Map();
  const experiments = new Map();
  const starts = new Map();
  const ends = new Map();
  const corrections = [];
  const freezes = new Map();
  for (const f of readTree(store, tipId)) {
    const s = f.path.split('/');
    if (s[0] === 'freezes') {
      if (s.length === 4 && s[3] === 'freeze.json') {
        const v = parseJson(f, problems);
        if (v) freezes.set(s.slice(0, 3).join('/'), {v, number: s[1], dir: s[2], path: f.path});
      } else if (!(s.length === 4 && s[3] === 'uncommitted.patch')) problems.push({kind: 'unexpected-path', path: f.path});
      continue;
    }
    if (s[0] !== 'records') {
      problems.push({kind: 'unexpected-path', path: f.path});
      continue;
    }
    const e = parseJson(f, problems);
    if (!e) continue;
    const bad = (reason) => problems.push({kind: 'invalid-record', path: f.path, reason});
    if (e.schema !== EVENT_SCHEMA || !isUuidv7(e.id) || typeof e.recorded_at !== 'string') {
      bad('schema, id or recorded_at');
      continue;
    }
    if (events.has(e.id)) {
      problems.push({kind: 'duplicate-id', id: e.id, paths: [events.get(e.id).path, f.path]});
      continue;
    }
    let ok = false;
    if (s.length === 3 && s[2] === 'research.json') ok = e.type === 'research' && e.number === s[1] && isResearchNumber(s[1]);
    else if (s.length === 4 && s[3] === 'experiment.json') ok = e.type === 'experiment' && e.number === s[2] && e.research === s[1] && isExperimentNumber(s[2]) && s[2].startsWith(`${s[1]}.`);
    else if (s.length === 6 && s[3] === 'runs' && s[5] === 'start.json') ok = underResearch(s) && e.type === 'run-start' && e.run_id === s[4] && e.id === s[4] && e.experiment === s[2] && e.research === s[1];
    else if (s.length === 6 && s[3] === 'runs' && s[5] === 'end.json') ok = underResearch(s) && e.type === 'run-end' && e.run_id === s[4] && e.experiment === s[2] && e.research === s[1];
    else if (s.length === 4 && s[2] === 'corrections') ok = e.type === 'correction' && `${e.id}.json` === s[3] && e.research === s[1];
    if (!ok) {
      bad(`type ${String(e.type)} does not fit its path`);
      continue;
    }
    const rec = {e, path: f.path, blob: f.oid, research: s[1]};
    events.set(e.id, rec);
    if (e.type === 'research') researches.set(e.number, rec);
    else if (e.type === 'experiment') experiments.set(e.number, rec);
    else if (e.type === 'run-start') starts.set(e.run_id, rec);
    else if (e.type === 'run-end') {
      // one end per run: a second end (another experiment directory, written past the API) is a conflict
      if (ends.has(e.run_id)) problems.push({kind: 'duplicate-end', run_id: e.run_id, paths: [ends.get(e.run_id).path, f.path]});
      else ends.set(e.run_id, rec);
    }
    else corrections.push(rec);
  }

  const dangling = (from, to, reason) => problems.push({kind: 'dangling-reference', from, to, reason});
  const known = (n) => researches.has(n) || experiments.has(n);
  for (const r of researches.values()) if (r.e.derived_from != null && !known(r.e.derived_from)) dangling(r.path, r.e.derived_from, 'derived_from');
  for (const x of experiments.values()) {
    if (!researches.has(x.e.research)) dangling(x.path, x.e.research, 'experiment research');
    if (x.e.derived_from != null && !known(x.e.derived_from)) dangling(x.path, x.e.derived_from, 'derived_from');
  }
  for (const st of starts.values()) {
    if (!experiments.has(st.e.experiment)) dangling(st.path, st.e.experiment, 'run experiment');
    if (st.e.retry_of != null && (!starts.has(st.e.retry_of) || starts.get(st.e.retry_of).research !== st.research)) dangling(st.path, st.e.retry_of, 'retry_of');
  }
  for (const [id, en] of ends) {
    if (!starts.has(id)) dangling(en.path, id, 'run-end without run-start');
    else if (starts.get(id).e.experiment !== en.e.experiment) dangling(en.path, id, 'run-end in another experiment than its run-start');
    const keys = new Set();
    if (!Array.isArray(en.e.artifacts)) problems.push({kind: 'invalid-record', path: en.path, reason: 'artifacts must be an array'});
    for (const a of Array.isArray(en.e.artifacts) ? en.e.artifacts : []) {
      if (a === null || typeof a !== 'object' || !Number.isSafeInteger(a.size) || typeof a.source !== 'string' || !a.source) {
        problems.push({kind: 'invalid-record', path: en.path, reason: 'artifact entry'});
        continue;
      }
      const k = `${a?.sha256} ${a?.source}`;
      if (keys.has(k)) problems.push({kind: 'invalid-record', path: en.path, reason: `artifact listed twice: ${k}`});
      keys.add(k);
    }
  }
  for (const c of corrections) if (!events.has(c.e.corrects) || events.get(c.e.corrects).research !== c.research) dangling(c.path, c.e.corrects, 'correction target');
  for (const fz of freezes.values()) {
    if (!known(fz.number)) dangling(fz.path, fz.number, 'freeze number');
    if (fz.v.number !== fz.number || `${fz.v.stamp}-${fz.v.kind}` !== fz.dir) problems.push({kind: 'invalid-record', path: fz.path, reason: 'freeze does not fit its path'});
  }

  // originals: every artifact referenced by a run end or listed in a freeze must be in the content-hash store
  const refs = [];
  const list = (v) => (Array.isArray(v) ? v : []).filter((a) => a !== null && typeof a === 'object');
  for (const [, en] of ends) for (const a of list(en.e.artifacts)) refs.push({...a, event_id: en.e.id, from: en.path});
  for (const [, fz] of freezes) for (const a of list(fz.v.raw_data)) refs.push({...a, from: fz.path});
  // the read result is cached per hash; the recorded size is compared for every reference
  const read = new Map();
  for (const a of refs) {
    if (typeof a.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(a.sha256)) {
      problems.push({kind: 'invalid-record', path: a.from, reason: 'artifact sha256'});
      continue;
    }
    if (!read.has(a.sha256)) {
      if (!casRoot) read.set(a.sha256, {error: 'no content-hash store given'});
      else {
        try {
          read.set(a.sha256, {size: (await readArtifact(casRoot, a.sha256)).size});
        } catch (err) {
          read.set(a.sha256, {error: err.code === 'NOT_FOUND' ? 'missing original' : `${err.code ?? 'error'}: ${err.message}`});
        }
      }
    }
    const got = read.get(a.sha256);
    const why = got.error ?? (got.size === a.size ? null : `size ${got.size} != recorded ${a.size}`);
    if (why) problems.push({kind: 'missing-original', sha256: a.sha256, from: a.from, reason: why});
  }

  for (const t of tags) {
    let parsed;
    try {
      parsed = parseFreezeTag(t.name);
    } catch {
      problems.push({kind: 'invalid-tag', tag: t.name});
      continue;
    }
    if (!t.annotated) problems.push({kind: 'invalid-tag', tag: t.name, reason: 'not an annotated tag'});
    const freezePath = `freezes/${parsed.number}/${parsed.stamp}-${parsed.kind}/freeze.json`;
    const has = git(store.repo, ['cat-file', '-e', `${t.commit}:${freezePath}`], {allowFail: true}).status === 0;
    if (!has) problems.push({kind: 'dangling-tag', tag: t.name, reason: 'tag commit has no matching freeze record'});
    // a frozen commit must stay in the branch history: a rewound or replaced branch would drop its records
    else if (git(store.repo, ['merge-base', '--is-ancestor', t.commit, tipId], {allowFail: true}).status !== 0) {
      problems.push({kind: 'dangling-tag', tag: t.name, reason: 'tag commit is not in the store branch history'});
    }
    model.tag.push({name: t.name, number: parsed.number, kind: parsed.kind, commit_id: t.commit, freeze_path: has ? freezePath : null});
  }

  // model rows
  for (const [, r] of events) {
    model.event.push({id: r.e.id, type: r.e.type, path: r.path, research: r.research, recorded_at: r.e.recorded_at,
      executor_name: r.e.executor?.name ?? null, executor_email: r.e.executor?.email ?? null, executor_source: r.e.executor?.source ?? null, blob: r.blob});
  }
  for (const [n, r] of researches) model.research.push({number: n, title: String(r.e.title), derived_from: r.e.derived_from ?? null, event_id: r.e.id});
  for (const [n, x] of experiments) model.experiment.push({number: n, research: x.e.research, title: String(x.e.title), derived_from: x.e.derived_from ?? null, event_id: x.e.id});
  for (const [id, st] of starts) {
    const en = ends.get(id);
    model.run.push({run_id: id, experiment: st.e.experiment, retry_of: st.e.retry_of ?? null, plan_version: st.e.plan_version == null ? null : String(st.e.plan_version),
      conditions: JSON.stringify(st.e.conditions ?? {}), started_at: st.e.recorded_at, end_event_id: en?.e.id ?? null,
      // a start without an end is kept: the run crashed or is still running, and is never shown as finished
      status: en ? String(en.e.status) : 'no-end', exit_code: Number.isInteger(en?.e.exit_code) ? en.e.exit_code : null});
    for (const a of Array.isArray(en?.e.artifacts) ? en.e.artifacts : []) model.artifact.push({event_id: en.e.id, sha256: a.sha256, size: a.size, source: a.source, role: a.role ?? null});
  }
  const latest = new Map();
  const added = corrections.length ? additionOrder(store, tipId) : new Map();
  const later = (a, b) => {
    const da = added.get(a.path) ?? 0;
    const db = added.get(b.path) ?? 0;
    return da !== db ? da > db : a.e.id > b.e.id; // the id only breaks a tie inside one commit
  };
  for (const c of corrections) {
    model.correction.push({id: c.e.id, corrects: c.e.corrects, reason: String(c.e.reason), replacement: JSON.stringify(c.e.replacement ?? {})});
    const prev = latest.get(c.e.corrects);
    if (!prev || later(c, prev)) latest.set(c.e.corrects, c);
  }
  for (const [eventId, c] of latest) model.current_correction.push({event_id: eventId, correction_id: c.e.id});
  for (const [dir, fz] of freezes) model.freeze.push({path: dir, number: fz.number, stamp: String(fz.v.stamp), kind: String(fz.v.kind), code_sha: fz.v.code?.sha ?? null, patch_sha256: fz.v.code?.patch_sha256 ?? null});
  return {tip: tipId, tags, model, problems};
}

function insertAll(db, model) {
  for (const table of LOGICAL_TABLES) {
    const rows = model[table];
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const st = db.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`);
    for (const r of rows) st.run(...cols.map((c) => r[c]));
  }
}

/**
 * Rebuild the index at `dbPath` from the branch. Writes a temporary file next to it and renames it into place
 * only when the branch passed every check; on failure the old index (if any) is left as it was and
 * GitStoreError('INTEGRITY') carries the problems.
 */
export async function rebuildIndex(store, dbPath, {casRoot = null} = {}) {
  if (typeof dbPath !== 'string' || !path.isAbsolute(dbPath)) throw new GitStoreError('INVALID_INPUT', 'dbPath must be absolute');
  const v = await verifyStore(store, {casRoot});
  if (v.problems.length) throw new GitStoreError('INTEGRITY', `research store failed ${v.problems.length} check(s); index not written`, v.problems);
  const tmp = `${dbPath}.tmp-${process.pid}-${Date.now()}`;
  const db = new DatabaseSync(tmp);
  try {
    db.exec(DDL);
    db.exec('BEGIN');
    insertAll(db, v.model);
    const meta = db.prepare('INSERT INTO meta(key,value) VALUES(?,?)');
    meta.run('schema', INDEX_SCHEMA);
    meta.run('branch', store.ref);
    meta.run('tip', v.tip ?? '');
    meta.run('tags_digest', tagsDigest(v.tags));
    // checked after all rows are in, so a retry may precede the run it retries
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    if (fk.length) throw new GitStoreError('INTEGRITY', 'index foreign key check failed', fk);
    db.exec('COMMIT');
  } catch (e) {
    db.close();
    fs.rmSync(tmp, {force: true});
    throw e;
  }
  db.close();
  const fd = fs.openSync(tmp, 'r');
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.renameSync(tmp, dbPath);
  return {tip: v.tip, counts: Object.fromEntries(LOGICAL_TABLES.map((t) => [t, v.model[t].length]))};
}

/**
 * Compare the index with the branch now. state: 'missing' (no index), 'invalid' (unreadable or another
 * schema or branch), 'stale' (branch tip or research tags moved since the build), 'fresh'.
 */
export function indexStatus(store, dbPath) {
  if (!fs.existsSync(dbPath)) return {state: 'missing'};
  let meta;
  try {
    const db = new DatabaseSync(dbPath, {readOnly: true});
    try {
      meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
    } finally {
      db.close();
    }
  } catch (e) {
    return {state: 'invalid', reason: e.message};
  }
  if (meta.schema !== INDEX_SCHEMA || meta.branch !== store.ref) return {state: 'invalid', reason: 'schema or branch differs'};
  const current = branchTip(store) ?? '';
  const digest = tagsDigest(researchTags(store));
  if (meta.tip !== current || meta.tags_digest !== digest) return {state: 'stale', indexedTip: meta.tip || null, currentTip: current || null, tagsMoved: meta.tags_digest !== digest};
  return {state: 'fresh', indexedTip: meta.tip || null, currentTip: current || null};
}

/** For finalising steps: throws INDEX_STALE unless the index matches the branch now. */
export function assertIndexFresh(store, dbPath) {
  const s = indexStatus(store, dbPath);
  if (s.state !== 'fresh') throw new GitStoreError('INDEX_STALE', `index stale: ${s.state}`, s);
  return s;
}

/** Every logical row, sorted, without build metadata: equal dumps mean equal logical content. */
export function logicalDump(dbPath) {
  const db = new DatabaseSync(dbPath, {readOnly: true});
  try {
    const dump = {};
    for (const t of LOGICAL_TABLES) {
      const rows = db.prepare(`SELECT * FROM ${t}`).all().map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).sort())));
      dump[t] = rows.sort();
    }
    return dump;
  } finally {
    db.close();
  }
}
