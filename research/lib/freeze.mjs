// Freeze a research point as an annotated tag (research mode, pre-integration component).
//
// A tag freezes only a committed tree, so the freeze first commits to the store branch:
//   freezes/<number>/<stamp>-<kind>/freeze.json        records tip, raw-data list, environment, code SHA
//   freezes/<number>/<stamp>-<kind>/uncommitted.patch  the code repository's uncommitted change (binary diff)
// and then tags that commit `research/<number>/<stamp>-<kind>`. The commit holds every record on the branch
// at that point. Ignored files are not in the patch; large raw data stays outside and is matched by hash.
//
// Refused before anything is written: a store that fails the index checks, a tag name outside the grammar or
// already present (locally, or on `remote` when given), and content with secret findings. The local tag is not
// proof of freezing: anyone with the same OS user can move it. A freeze counts once pushed to a remote that
// protects tags; this module never pushes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {git, out, resolve, GitStoreError} from './git.mjs';
import {commitFiles, tip as branchTip, assertArtifacts} from './record-store.mjs';
import {verifyStore} from './record-index.mjs';
import {freezeTagName, utcStamp, isNumber, researchOf} from './numbering.mjs';
import {scanFiles} from './secrets.mjs';
import {readArtifact} from './cas.mjs';

export const FREEZE_SCHEMA = 'asc-research-freeze/v1';
export const LOCK_FILES = Object.freeze([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'deno.lock',
  'Cargo.lock', 'go.sum', 'poetry.lock', 'uv.lock', 'Pipfile.lock', 'Gemfile.lock', 'composer.lock',
]);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Validate a tag name both by grammar and by `git check-ref-format`. */
export function assertTagName(repo, name) {
  if (git(repo, ['check-ref-format', `refs/tags/${name}`], {allowFail: true}).status !== 0) {
    throw new GitStoreError('INVALID_TAG', `git rejects the tag name: ${name}`);
  }
  return name;
}

function tagExists(store, name, remote) {
  if (resolve(store.repo, `refs/tags/${name}`)) return 'local';
  if (remote) {
    const r = git(store.repo, ['ls-remote', '--tags', remote, `refs/tags/${name}`]);
    if (r.stdout.trim()) return 'remote';
  }
  return null;
}

/**
 * Code state of `codeRepo`: full HEAD SHA and the binary patch from HEAD to the working tree, untracked
 * files included and ignored files excluded. Built on a private temporary index, so the user's index, HEAD
 * and working tree are not changed.
 */
export function captureCode(codeRepo) {
  const top = out(codeRepo, ['rev-parse', '--show-toplevel']);
  const head = resolve(top, 'HEAD^{commit}');
  const branch = git(top, ['symbolic-ref', '-q', '--short', 'HEAD'], {allowFail: true}).stdout.trim() || null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-research-code-'));
  try {
    const env = {GIT_INDEX_FILE: path.join(dir, 'index')};
    if (head) git(top, ['read-tree', head], {env});
    git(top, ['add', '-A', '--', '.'], {env});
    const base = head ?? out(top, ['hash-object', '-t', 'tree', '--stdin'], {input: ''});
    const patch = git(top, ['diff', '--cached', '--binary', '--no-color', '--no-ext-diff', '--no-textconv', base], {env, binary: true}).stdout;
    return {sha: head, branch, dirty: patch.length > 0, patch, patch_sha256: sha256(patch), patch_size: patch.length, top};
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

/** Environment facts. Values not given are recorded as missing, never filled with a guess or zero. */
export function captureEnvironment({codeTop, modelId = null, seed = null, imageDigest = null, lockFiles = []} = {}) {
  const cpus = os.cpus();
  const locks = [];
  for (const rel of [...LOCK_FILES, ...lockFiles]) {
    const p = path.join(codeTop, rel);
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      continue;
    }
    if (st.isFile()) locks.push({path: rel, sha256: sha256(fs.readFileSync(p)), size: st.size});
  }
  const missing = [];
  if (modelId == null) missing.push('model_id');
  if (seed == null) missing.push('seed');
  if (imageDigest == null) missing.push('image_digest');
  return {
    os: {platform: os.platform(), type: os.type(), release: os.release(), arch: os.arch()},
    cpu: {model: cpus[0]?.model ?? null, count: cpus.length},
    node: process.version,
    git: out(codeTop, ['--version']),
    lock_files: locks,
    model_id: modelId,
    seed,
    image_digest: imageDigest,
    missing,
  };
}

/**
 * Freeze `number` (R0012 or R0012.3) at `kind` (plan|mid|result|report).
 * Options: codeRepo (absolute), casRoot (content-hash store of the originals), rawData (extra [{sha256, size,
 * source}] beyond the run artifacts), modelId, seed, imageDigest, lockFiles, remote (refuse a name already on
 * it), message. Resolves {tag, commit, tagObject, freezePath, timings: {commitMs, tagMs}}.
 */
export async function freeze(store, number, kind, {codeRepo, casRoot = null, rawData = [], modelId = null, seed = null, imageDigest = null, lockFiles = [], remote = null, message = null} = {}) {
  if (!isNumber(number)) throw new GitStoreError('INVALID_NUMBER', `not a research or experiment number: ${String(number)}`);
  if (typeof codeRepo !== 'string' || !path.isAbsolute(codeRepo)) throw new GitStoreError('INVALID_INPUT', 'codeRepo must be an absolute path');
  const stamp = utcStamp(store.now());
  const tag = assertTagName(store.repo, freezeTagName(number, stamp, kind));
  const where = tagExists(store, tag, remote);
  if (where) throw new GitStoreError('TAG_EXISTS', `tag already exists (${where}): ${tag}; choose a new stamp`);

  // the freeze is a finalising step: the branch must pass every index check, originals included
  const v = await verifyStore(store, {casRoot});
  if (v.problems.length) throw new GitStoreError('INTEGRITY', `research store failed ${v.problems.length} check(s); not frozen`, v.problems);
  const known = new Set([...v.model.research.map((r) => r.number), ...v.model.experiment.map((x) => x.number)]);
  if (!known.has(number)) throw new GitStoreError('DANGLING', `number not registered: ${number}`);

  const inScope = (exp) => exp === number || (!number.includes('.') && researchOf(exp) === number);
  const runs = new Map(v.model.run.filter((r) => inScope(r.experiment)).map((r) => [r.end_event_id, r]));
  const raw = new Map();
  for (const a of v.model.artifact) if (runs.has(a.event_id)) raw.set(`${a.sha256} ${a.source}`, {sha256: a.sha256, size: a.size, source: a.source, role: a.role});
  for (const a of assertArtifacts(rawData)) raw.set(`${a.sha256} ${a.source}`, a);
  const rawList = [...raw.values()].sort((a, b) => (`${a.sha256} ${a.source}` < `${b.sha256} ${b.source}` ? -1 : 1));
  if (rawList.length && !casRoot) throw new GitStoreError('INTEGRITY', 'raw data is listed but no content-hash store was given');
  if (rawData.length) {
    // extra raw data is checked against the originals like run artifacts
    for (const a of rawData) {
      const got = await readArtifact(casRoot, a.sha256).catch((e) => ({error: e}));
      if (got.error || got.size !== a.size) throw new GitStoreError('INTEGRITY', `raw data original missing or different: ${a.sha256}`);
    }
  }

  const code = captureCode(codeRepo);
  const environment = captureEnvironment({codeTop: code.top, modelId, seed, imageDigest, lockFiles});
  const dir = `freezes/${number}/${stamp}-${kind}`;
  const record = {
    schema: FREEZE_SCHEMA,
    number,
    kind,
    stamp,
    tag,
    records_tip: v.tip,
    executor: store.executor,
    runs: [...runs.values()].map((r) => ({run_id: r.run_id, experiment: r.experiment, status: r.status})).sort((a, b) => (a.run_id < b.run_id ? -1 : 1)),
    raw_data: rawList,
    environment,
    code: {sha: code.sha, branch: code.branch, dirty: code.dirty, patch_path: `${dir}/uncommitted.patch`, patch_sha256: code.patch_sha256, patch_size: code.patch_size},
  };
  const files = [
    {path: `${dir}/freeze.json`, content: `${JSON.stringify(record, null, 2)}\n`},
    {path: `${dir}/uncommitted.patch`, content: code.patch},
  ];
  // a pushed secret cannot be taken back: refuse before the content enters the branch
  const findings = scanFiles(files);
  if (findings.length) throw new GitStoreError('SECRETS_FOUND', `secret-like content found in ${findings.length} place(s); not frozen`, findings);

  const t0 = performance.now();
  const c = commitFiles(store, (parent) => {
    if (parent !== v.tip) throw new GitStoreError('STORE_MOVED', 'store branch moved during the freeze; freeze again so the record lists the new tip');
    return {files, message: `research: freeze ${tag}`};
  });
  const t1 = performance.now();
  const {name, email} = store.executor;
  const seconds = Math.floor(store.now() / 1000);
  const body = `object ${c.commit}\ntype commit\ntag ${tag}\ntagger ${name} <${email}> ${seconds} +0000\n\n${message ?? `ASC research freeze ${tag}`}\n`;
  const tagObject = out(store.repo, ['mktag'], {input: body});
  // `create` refuses an existing ref atomically: a tag is never moved or overwritten
  const r = git(store.repo, ['update-ref', '--stdin'], {input: `create refs/tags/${tag} ${tagObject}\n`, allowFail: true});
  if (r.status !== 0) throw new GitStoreError('TAG_EXISTS', `tag already exists: ${tag}`, {commit: c.commit});
  const t2 = performance.now();
  return {tag, commit: c.commit, tagObject, freezePath: dir, branchTip: branchTip(store), timings: {commitMs: t1 - t0, tagMs: t2 - t1}};
}
