// Research record store on Git (research mode, pre-integration component).
//
// The text on a dedicated orphan branch (default `asc-research`) is the source of truth; SQLite is an index
// rebuilt from it (record-index.mjs). One event is one file and files are only ever added:
//
//   records/<R0012>/research.json                          research registered
//   records/<R0012>/<R0012.3>/experiment.json              experiment registered
//   records/<R0012>/<R0012.3>/runs/<run-id>/start.json     written (fsynced, ref updated) before the run starts
//   records/<R0012>/<R0012.3>/runs/<run-id>/end.json       written after the run ends; at most one per run
//   records/<R0012>/corrections/<event-id>.json            a correction is a new file, never an edit
//   freezes/<number>/<stamp>-<kind>/…                     written by freeze.mjs
//
// Writes go through plumbing only (hash-object, update-index on a private temporary index, write-tree,
// commit-tree, update-ref with the expected old value). The user's HEAD, index and working tree are never
// read for writing or changed. Two writers race only on the branch ref; the loser rebuilds its commit on the
// new tip and retries, so concurrent runs, which write different files, never lose an event.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomInt} from 'node:crypto';
import {git, out, resolve, zeroOid, sleepMs, GitStoreError} from './git.mjs';
import {uuidv7, isUuidv7} from './uuidv7.mjs';
import {readArtifact} from './cas.mjs';
import {
  isResearchNumber, isExperimentNumber, isNumber, researchOf, nextResearch, nextExperiment,
} from './numbering.mjs';

export {GitStoreError};
export const DEFAULT_BRANCH = 'asc-research';
export const EVENT_SCHEMA = 'asc-research-event/v1';
export const RUN_STATUSES = Object.freeze(['succeeded', 'failed', 'interrupted', 'timeout', 'budget-stopped', 'invalid', 'missing']);
const PATH_RE = /^(?:records|freezes)\/[A-Za-z0-9._/-]+$/;
const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Open a store. `repo` is the repository that holds the branch: the project repository itself or a separate
 * research repository. `executor` ({name, email}) overrides the identity read from the repository's git config.
 * Nothing is written until the first event.
 */
export function openStore({repo, branch = DEFAULT_BRANCH, executor, now = Date.now} = {}) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo)) throw new GitStoreError('INVALID_REPO', 'repo must be an absolute path');
  assertGitVersion(repo);
  const ref = `refs/heads/${branch}`;
  const fmt = git(repo, ['check-ref-format', ref], {allowFail: true});
  if (fmt.status !== 0) throw new GitStoreError('INVALID_BRANCH', `invalid branch name: ${branch}`);
  // tree paths are read relative to the cwd: always work from the top (the git dir for a bare repository)
  const gitDir = out(repo, ['rev-parse', '--absolute-git-dir']);
  const bare = out(repo, ['rev-parse', '--is-bare-repository']) === 'true';
  const top = bare ? gitDir : out(repo, ['rev-parse', '--show-toplevel']);
  const store = {repo: top, branch, ref, gitDir, zero: zeroOid(top), executor: identity(top, executor), now};
  assertNotCheckedOut(store);
  return store;
}

// core.fsync (objects and refs) exists from Git 2.36; older versions ignore it and would not harden the refs.
export const MIN_GIT = [2, 36];
export function assertGitVersion(repo) {
  const v = out(repo, ['--version']);
  const m = /^git version (\d+)\.(\d+)/.exec(v);
  const ok = m && (Number(m[1]) > MIN_GIT[0] || (Number(m[1]) === MIN_GIT[0] && Number(m[2]) >= MIN_GIT[1]));
  if (!ok) throw new GitStoreError('GIT_TOO_OLD', `Git ${MIN_GIT.join('.')} or later is required for durable records (found: ${v})`);
}

/** Refuse when any worktree of the repository has the store branch checked out (its index would go stale). */
export function assertNotCheckedOut(store) {
  const list = git(store.repo, ['worktree', 'list', '--porcelain']).stdout.split('\n');
  if (list.includes(`branch ${store.ref}`)) {
    throw new GitStoreError('BRANCH_CHECKED_OUT', `${store.branch} is checked out in a worktree; the store must stay off checked-out branches`);
  }
}

function identity(repo, executor) {
  if (executor && typeof executor.name === 'string' && executor.name && typeof executor.email === 'string' && executor.email) {
    return {name: executor.name, email: executor.email, source: 'option', verified: false};
  }
  const get = (k) => git(repo, ['config', '--get', k], {allowFail: true}).stdout.trim();
  const name = get('user.name');
  const email = get('user.email');
  if (name && email) return {name, email, source: 'git-config', verified: false};
  // unknown is recorded as unknown; it is never filled with a guess
  return {name: 'unknown', email: 'unknown@invalid', source: 'unknown', verified: false};
}

function authorEnv(store) {
  const {name, email} = store.executor;
  return {GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email};
}

/** Current tip commit of the store branch, or null before the first event. */
export const tip = (store) => resolve(store.repo, `${store.ref}^{commit}`);

export function pathExists(store, rev, p) {
  if (!rev) return false;
  return git(store.repo, ['cat-file', '-e', `${rev}:${p}`], {allowFail: true}).status === 0;
}

/** Paths under `prefix` at `rev` (all files when prefix is empty). */
export function listPaths(store, rev, prefix = '') {
  if (!rev) return [];
  const args = ['ls-tree', '-r', '--name-only', '-z', rev];
  if (prefix) args.push('--', prefix);
  return out(store.repo, args).split('\0').filter(Boolean);
}

export function readText(store, rev, p) {
  return git(store.repo, ['cat-file', 'blob', `${rev}:${p}`]).stdout;
}

/** Every blob at `rev` as {path, oid, data}. One `cat-file --batch` call. */
export function readTree(store, rev) {
  if (!rev) return [];
  const entries = out(store.repo, ['ls-tree', '-r', '-z', rev]).split('\0').filter(Boolean).map((line) => {
    const [meta, p] = line.split('\t');
    const [mode, type, oid] = meta.split(' ');
    return {mode, type, oid, path: p};
  });
  const blobs = entries.filter((e) => e.type === 'blob');
  if (!blobs.length) return [];
  const raw = git(store.repo, ['cat-file', '--batch'], {input: blobs.map((b) => b.oid).join('\n') + '\n', binary: true}).stdout;
  let pos = 0;
  return blobs.map((b) => {
    const nl = raw.indexOf(0x0a, pos);
    const header = raw.subarray(pos, nl).toString('utf8').split(' ');
    const size = Number(header[2]);
    const data = raw.subarray(nl + 1, nl + 1 + size);
    pos = nl + 1 + size + 1;
    return {path: b.path, oid: b.oid, mode: b.mode, data: Buffer.from(data)};
  });
}

function assertStorePath(p) {
  if (typeof p !== 'string' || !PATH_RE.test(p) || p.split('/').some((s) => s === '' || s === '.' || s === '..')) {
    throw new GitStoreError('INVALID_PATH', `invalid store path: ${String(p)}`);
  }
}

/**
 * Add files on top of the branch tip in one commit. `build(tip)` returns {files: [{path, content}], message}
 * and is called again on the new tip whenever another writer moved the branch first, so derived values (the
 * next number) are recomputed. A path that already exists is refused (append-only). Retries are bounded.
 * Returns {commit, parent, paths, attempts}.
 */
export function commitFiles(store, build, {maxAttempts = 200, deadlineMs = 60_000, extraRefs = null, onRefFailure = null} = {}) {
  const started = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-research-index-'));
  try {
    for (let attempt = 1; ; attempt++) {
      const parent = tip(store);
      const {files, message} = build(parent);
      if (!Array.isArray(files) || !files.length) throw new GitStoreError('NO_FILES', 'nothing to commit');
      const indexFile = path.join(tmpDir, `index-${attempt}`);
      const env = {GIT_INDEX_FILE: indexFile, ...authorEnv(store)};
      if (parent) git(store.repo, ['read-tree', parent], {env});
      const seen = new Set();
      for (const f of files) {
        assertStorePath(f.path);
        if (seen.has(f.path) || pathExists(store, parent, f.path)) {
          throw new GitStoreError('EXISTS', `record already exists (append-only): ${f.path}`);
        }
        seen.add(f.path);
        const oid = out(store.repo, ['hash-object', '-w', '--stdin'], {input: f.content});
        git(store.repo, ['update-index', '--add', '--cacheinfo', `100644,${oid},${f.path}`], {env});
      }
      const tree = out(store.repo, ['write-tree'], {env});
      const commit = out(store.repo, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message], {env});
      // compare-and-swap: the ref moves only if it still points at the parent we built on. Extra ref updates
      // (a freeze tag) go in the same transaction, so either every ref moves or none does.
      const line = parent ? `update ${store.ref} ${commit} ${parent}\n` : `create ${store.ref} ${commit}\n`;
      const extra = extraRefs ? extraRefs(commit) : [];
      assertNotCheckedOut(store);
      const r = git(store.repo, ['update-ref', '--stdin'], {input: `start\n${line}${extra.join('')}prepare\ncommit\n`, allowFail: true});
      if (r.status === 0) return {commit, parent, paths: files.map((f) => f.path), attempts: attempt};
      if (onRefFailure) onRefFailure(r.stderr);
      if (attempt >= maxAttempts || Date.now() - started > deadlineMs) {
        throw new GitStoreError('REF_CONTENTION', `could not advance ${store.ref} after ${attempt} attempts: ${r.stderr.trim()}`);
      }
      sleepMs(randomInt(2, 25));
    }
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
}

const json = (obj) => `${JSON.stringify(obj, null, 2)}\n`;

function baseEvent(store, type, fields) {
  return {
    schema: EVENT_SCHEMA,
    id: fields.id ?? uuidv7(),
    type,
    recorded_at: new Date(store.now()).toISOString(),
    executor: store.executor,
    ...fields,
  };
}

const researchPath = (r) => `records/${r}/research.json`;
const experimentPath = (e) => `records/${researchOf(e)}/${e}/experiment.json`;
const runDir = (e, id) => `records/${researchOf(e)}/${e}/runs/${id}`;

function existingNumbers(store, rev) {
  return listPaths(store, rev, 'records').flatMap((p) => {
    const s = p.split('/');
    if (s.length === 3 && s[2] === 'research.json') return [s[1]];
    if (s.length === 4 && s[3] === 'experiment.json') return [s[2]];
    return [];
  });
}

function assertDerivedFrom(store, rev, derivedFrom) {
  if (derivedFrom == null) return null;
  if (!isNumber(derivedFrom)) throw new GitStoreError('INVALID_NUMBER', `derived_from is not a number: ${String(derivedFrom)}`);
  if (!existingNumbers(store, rev).includes(derivedFrom)) throw new GitStoreError('DANGLING', `derived_from does not exist: ${derivedFrom}`);
  return derivedFrom;
}

/** Register a new research number R<NNNN> (max + 1 on the branch). A derivation gets a new number. */
export function registerResearch(store, {title, derivedFrom = null} = {}) {
  if (typeof title !== 'string' || !title.trim()) throw new GitStoreError('INVALID_INPUT', 'title is required');
  let event;
  const r = commitFiles(store, (parent) => {
    const number = nextResearch(existingNumbers(store, parent));
    event = baseEvent(store, 'research', {number, title, derived_from: assertDerivedFrom(store, parent, derivedFrom)});
    return {files: [{path: researchPath(number), content: json(event)}], message: `research: register ${number}`};
  });
  return {number: event.number, event, commit: r.commit};
}

/** Register the next experiment R<NNNN>.<n> under an existing research. */
export function registerExperiment(store, research, {title, derivedFrom = null} = {}) {
  if (!isResearchNumber(research)) throw new GitStoreError('INVALID_NUMBER', `not a research number: ${String(research)}`);
  if (typeof title !== 'string' || !title.trim()) throw new GitStoreError('INVALID_INPUT', 'title is required');
  let event;
  const r = commitFiles(store, (parent) => {
    if (!pathExists(store, parent, researchPath(research))) throw new GitStoreError('DANGLING', `research not registered: ${research}`);
    const number = nextExperiment(research, existingNumbers(store, parent));
    event = baseEvent(store, 'experiment', {number, research, title, derived_from: assertDerivedFrom(store, parent, derivedFrom)});
    return {files: [{path: experimentPath(number), content: json(event)}], message: `research: register ${number}`};
  });
  return {number: event.number, event, commit: r.commit};
}

function findRun(store, rev, research, runId) {
  return listPaths(store, rev, `records/${research}`).find((p) => p.endsWith(`/runs/${runId}/start.json`)) ?? null;
}

function plainObject(v, name) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new GitStoreError('INVALID_INPUT', `${name} must be an object`);
  return v;
}

/**
 * Record the start of a run. Returns only after the record is committed, fsynced and the branch points at it,
 * so the caller starts the run afterwards and a crash at any later point leaves this record. A retry is a
 * new run whose `retry_of` names the earlier run (same research).
 */
export function startRun(store, experiment, {conditions, retryOf = null, planVersion = null} = {}) {
  if (!isExperimentNumber(experiment)) throw new GitStoreError('INVALID_NUMBER', `not an experiment number: ${String(experiment)}`);
  plainObject(conditions, 'conditions');
  if (retryOf !== null && !isUuidv7(retryOf)) throw new GitStoreError('INVALID_INPUT', 'retry_of must be a run id (UUIDv7)');
  const runId = uuidv7();
  const event = baseEvent(store, 'run-start', {id: runId, run_id: runId, experiment, research: researchOf(experiment), retry_of: retryOf, plan_version: planVersion, conditions});
  const r = commitFiles(store, (parent) => {
    if (!pathExists(store, parent, experimentPath(experiment))) throw new GitStoreError('DANGLING', `experiment not registered: ${experiment}`);
    if (retryOf && !findRun(store, parent, researchOf(experiment), retryOf)) throw new GitStoreError('DANGLING', `retry_of run not found: ${retryOf}`);
    return {files: [{path: `${runDir(experiment, runId)}/start.json`, content: json(event)}], message: `research: run-start ${experiment} ${runId}`};
  });
  return {runId, experiment, event, commit: r.commit};
}

export function assertArtifacts(list) {
  if (!Array.isArray(list)) throw new GitStoreError('INVALID_INPUT', 'artifacts must be an array');
  const seen = new Set();
  return list.map((a) => {
    const checked = artifactRef(a);
    const key = `${checked.sha256} ${checked.source}`;
    if (seen.has(key)) throw new GitStoreError('INVALID_INPUT', `artifact listed twice: ${key}`);
    seen.add(key);
    return checked;
  });
}

function artifactRef(a) {
  plainObject(a, 'artifact');
  if (typeof a.sha256 !== 'string' || !HASH_RE.test(a.sha256)) throw new GitStoreError('INVALID_INPUT', 'artifact.sha256 must be 64 lowercase hex');
  if (!Number.isSafeInteger(a.size) || a.size < 0) throw new GitStoreError('INVALID_INPUT', 'artifact.size must be a non-negative integer');
  if (typeof a.source !== 'string' || !a.source) throw new GitStoreError('INVALID_INPUT', 'artifact.source is required');
  return {sha256: a.sha256, size: a.size, source: a.source, role: typeof a.role === 'string' ? a.role : null};
}

/** Check every artifact against the content-hash store: present, intact and of the recorded size. */
export async function assertOriginals(casRoot, artifacts) {
  if (!artifacts.length) return;
  if (!casRoot) throw new GitStoreError('MISSING_ORIGINAL', 'artifacts are referenced but no content-hash store was given');
  for (const a of artifacts) {
    let got;
    try {
      got = await readArtifact(casRoot, a.sha256);
    } catch (e) {
      throw new GitStoreError('MISSING_ORIGINAL', `original missing or corrupt: ${a.sha256} (${e.code ?? e.message})`);
    }
    if (got.size !== a.size) throw new GitStoreError('MISSING_ORIGINAL', `original ${a.sha256} is ${got.size} bytes, recorded ${a.size}`);
  }
}

/**
 * Record the end of a run. The run must have a start record; a second end for the same run is refused.
 * Artifacts must already be in the content-hash store at `casRoot` with the recorded size.
 */
export async function endRun(store, {experiment, runId}, {status, exitCode = null, artifacts = [], measurements = {}, note = null, casRoot = null} = {}) {
  if (!isExperimentNumber(experiment) || !isUuidv7(runId)) throw new GitStoreError('INVALID_INPUT', 'experiment and runId are required');
  if (!RUN_STATUSES.includes(status)) throw new GitStoreError('INVALID_INPUT', `status must be one of ${RUN_STATUSES.join('|')}`);
  plainObject(measurements, 'measurements');
  const refs = assertArtifacts(artifacts);
  // the end record cannot be edited later, so its originals are checked before it is written
  await assertOriginals(casRoot, refs);
  const event = baseEvent(store, 'run-end', {run_id: runId, experiment, research: researchOf(experiment), status, exit_code: exitCode, artifacts: refs, measurements, note});
  const r = commitFiles(store, (parent) => {
    const dir = runDir(experiment, runId);
    if (!pathExists(store, parent, `${dir}/start.json`)) throw new GitStoreError('DANGLING', `run has no start record: ${runId}`);
    return {files: [{path: `${dir}/end.json`, content: json(event)}], message: `research: run-end ${experiment} ${runId} ${status}`};
  });
  return {event, commit: r.commit};
}

/** All event ids in a research (for correction targets). */
function eventIds(store, rev, research) {
  const ids = new Set();
  for (const f of readTree(store, rev)) {
    if (!f.path.startsWith(`records/${research}/`)) continue;
    try {
      const e = JSON.parse(f.data.toString('utf8'));
      if (e && typeof e.id === 'string') ids.add(e.id);
    } catch {
      // unreadable files are reported by the index rebuild, not here
    }
  }
  return ids;
}

/** Add a correction for an earlier event. The original stays; the index shows the newest correction. */
export function correct(store, research, {corrects, reason, replacement} = {}) {
  if (!isResearchNumber(research)) throw new GitStoreError('INVALID_NUMBER', `not a research number: ${String(research)}`);
  if (!isUuidv7(corrects)) throw new GitStoreError('INVALID_INPUT', 'corrects must be an event id');
  if (typeof reason !== 'string' || !reason.trim()) throw new GitStoreError('INVALID_INPUT', 'reason is required');
  plainObject(replacement, 'replacement');
  const event = baseEvent(store, 'correction', {research, corrects, reason, replacement});
  const r = commitFiles(store, (parent) => {
    if (!eventIds(store, parent, research).has(corrects)) throw new GitStoreError('DANGLING', `corrected event not found: ${corrects}`);
    return {files: [{path: `records/${research}/corrections/${event.id}.json`, content: json(event)}], message: `research: correction ${research} ${corrects}`};
  });
  return {event, commit: r.commit};
}
