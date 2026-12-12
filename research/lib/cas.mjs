// Content-addressed artifact store (research mode, pre-integration component).
//
// Layout under a caller-supplied root (no default: root location is open item O-03):
//   <root>/artifacts/sha256/<first 2 hex>/<64 hex>   content
//   <root>/artifacts/.tmp/<random>                    in-flight writes (same filesystem)
//
// Nothing here ever deletes a stored artifact. A hash match proves only that
// the bytes equal what was stored; it does not prove authenticity against
// deliberate tampering without an independent trust boundary.
import * as fsp from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash, randomBytes} from 'node:crypto';
import path from 'node:path';

const HASH_RE = /^[0-9a-f]{64}$/;

export class CasError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'CasError';
    this.code = code;
  }
}

export const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');

export function assertHash(hash) {
  if (typeof hash !== 'string' || !HASH_RE.test(hash)) {
    throw new CasError('INVALID_HASH', 'hash must be 64 lowercase hex characters');
  }
  return hash;
}

function layout(root) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new CasError('INVALID_ROOT', 'root must be an absolute path');
  const artifacts = path.join(root, 'artifacts');
  return {artifacts, sha: path.join(artifacts, 'sha256'), tmp: path.join(artifacts, '.tmp')};
}

export function artifactPath(root, hash) {
  assertHash(hash);
  return path.join(layout(root).sha, hash.slice(0, 2), hash);
}

// Real directory (not symlink) below the root. Throws if absent unless create.
// When create is set and the directory was absent, its parent is fsynced so the
// new entry survives power loss. A concurrent creator (EEXIST) is not an error:
// the entry is re-checked and the parent is fsynced as well, because the other
// writer may not have reached its own fsync yet.
async function ensureDir(fs, dir, create) {
  const lstatOrNull = () => fs.lstat(dir).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
  let st = await lstatOrNull();
  if (!st && create) {
    try {
      await fs.mkdir(dir, {mode: 0o700});
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    st = await fs.lstat(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new CasError('UNSAFE_PATH', `not a real directory: ${dir}`);
    await fsyncDir(fs, path.dirname(dir));
  }
  if (!st) return false;
  if (st.isSymbolicLink() || !st.isDirectory()) throw new CasError('UNSAFE_PATH', `not a real directory: ${dir}`);
  return true;
}

async function fsyncDir(fs, dir) {
  const h = await fs.open(dir, constants.O_RDONLY);
  try {
    await h.sync();
  } finally {
    await h.close();
  }
}

async function readRegular(fs, file) {
  const st = await fs.lstat(file);
  if (st.isSymbolicLink() || !st.isFile()) throw new CasError('UNSAFE_PATH', `not a regular file: ${file}`);
  const h = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    return await h.readFile();
  } finally {
    await h.close();
  }
}

// Every entry on the path to the file: the file in its shard, the shard in
// sha256/, sha256/ in artifacts/, artifacts/ in root. A directory may have been
// made by a concurrent writer (seen by lstat, so no EEXIST) or by an earlier run
// that stopped before its fsync, so success is never reported on its fsync alone.
async function syncEntries(fs, root, L, shard) {
  for (const d of [shard, L.sha, L.artifacts, root]) await fsyncDir(fs, d);
}

/**
 * Store bytes. Returns {sha256, size, path, created}. Idempotent when the same
 * content is already stored; throws CORRUPT if a different file occupies the hash.
 * `fs` is injectable (fault injection in tests).
 */
export async function putArtifact(root, data, {fs = fsp} = {}) {
  if (!(data instanceof Uint8Array)) throw new TypeError('data must be a Buffer or Uint8Array');
  const L = layout(root);
  const rootStat = await fs.stat(root);
  if (!rootStat.isDirectory()) throw new CasError('INVALID_ROOT', 'root is not a directory');
  for (const d of [L.artifacts, L.sha, L.tmp]) await ensureDir(fs, d, true);

  const hash = sha256Hex(data);
  const shard = path.join(L.sha, hash.slice(0, 2));
  const target = path.join(shard, hash);
  const tmp = path.join(L.tmp, `${process.pid}-${randomBytes(8).toString('hex')}`);
  let tmpMade = false;
  let failure = null;
  try {
    const h = await fs.open(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    tmpMade = true;
    try {
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
    // hash what actually reached the file, not only what we meant to write
    const written = await readRegular(fs, tmp);
    if (sha256Hex(written) !== hash) throw new CasError('WRITE_MISMATCH', 'temporary file differs from input');

    await ensureDir(fs, shard, true);
    // link() refuses to overwrite, so an existing file is never clobbered by a race
    try {
      await fs.link(tmp, target);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const existing = await readRegular(fs, target);
      if (sha256Hex(existing) !== hash) throw new CasError('CORRUPT', `stored content does not match its hash: ${hash}`);
      // a concurrent writer may have linked but not yet fsynced: make the entry durable before reporting success
      await syncEntries(fs, root, L, shard);
      return {sha256: hash, size: data.length, path: target, created: false};
    }
    await syncEntries(fs, root, L, shard);
    return {sha256: hash, size: data.length, path: target, created: true};
  } catch (e) {
    failure = e;
    throw e;
  } finally {
    if (tmpMade) await removeTmp(fs, tmp, hash, failure);
  }
}

// The temporary file is removed on every path. A removal failure other than ENOENT is reported: when the store
// succeeded it is TMP_CLEANUP (the artifact is durable, the stray file stays under .tmp/ for inspectStore); when
// the store already failed, that earlier error is kept and the removal failure is attached as tmpCleanupError.
async function removeTmp(fs, tmp, hash, failure) {
  try {
    await fs.unlink(tmp);
  } catch (e) {
    if (e?.code === 'ENOENT') return;
    if (failure) {
      if (typeof failure === 'object') failure.tmpCleanupError = e;
      return;
    }
    throw new CasError('TMP_CLEANUP', `stored ${hash}, but the temporary file could not be removed: ${tmp}`, {cause: e});
  }
}

/** Read and re-verify. Throws NOT_FOUND, UNSAFE_PATH or CORRUPT. Returns {sha256,size,data}. */
export async function readArtifact(root, hash, {fs = fsp} = {}) {
  assertHash(hash);
  const L = layout(root);
  const shard = path.join(L.sha, hash.slice(0, 2));
  for (const d of [L.artifacts, L.sha, shard]) {
    if (!(await ensureDir(fs, d, false))) throw new CasError('NOT_FOUND', `artifact not found: ${hash}`);
  }
  let data;
  try {
    data = await readRegular(fs, path.join(shard, hash));
  } catch (e) {
    if (e.code === 'ENOENT') throw new CasError('NOT_FOUND', `artifact not found: ${hash}`);
    throw e;
  }
  if (sha256Hex(data) !== hash) throw new CasError('CORRUPT', `stored content does not match its hash: ${hash}`);
  return {sha256: hash, size: data.length, data};
}

/**
 * Compare the store with the expected hash list. Read-only: never deletes.
 * Returns {missing, mismatched, unexpected, tmp}; each is a sorted array.
 * `unexpected` holds stored hashes not in the list plus any entry that does not
 * fit the layout (symlinks, odd names), as relative paths.
 */
export async function inspectStore(root, expectedHashes, {fs = fsp} = {}) {
  const expected = new Set();
  for (const h of expectedHashes) expected.add(assertHash(h));
  const L = layout(root);
  const found = new Set();
  const unexpected = [];
  const mismatched = [];
  const tmp = [];
  const rel = (p) => path.relative(root, p);

  // artifacts/ itself must be a real directory: a symlink would lead the scan outside the root
  const hasArtifacts = await ensureDir(fs, L.artifacts, false);
  if (hasArtifacts && (await ensureDir(fs, L.sha, false))) {
    for (const shardEnt of await fs.readdir(L.sha, {withFileTypes: true})) {
      const shardPath = path.join(L.sha, shardEnt.name);
      if (!shardEnt.isDirectory() || !/^[0-9a-f]{2}$/.test(shardEnt.name)) {
        unexpected.push(rel(shardPath));
        continue;
      }
      for (const ent of await fs.readdir(shardPath, {withFileTypes: true})) {
        const p = path.join(shardPath, ent.name);
        if (!ent.isFile() || !HASH_RE.test(ent.name) || !ent.name.startsWith(shardEnt.name)) {
          unexpected.push(rel(p));
          continue;
        }
        found.add(ent.name);
        if (!expected.has(ent.name)) {
          unexpected.push(ent.name);
          continue;
        }
        const data = await readRegular(fs, p).catch(() => null);
        if (!data || sha256Hex(data) !== ent.name) mismatched.push(ent.name);
      }
    }
  }
  if (hasArtifacts && (await ensureDir(fs, L.tmp, false))) {
    for (const ent of await fs.readdir(L.tmp)) tmp.push(rel(path.join(L.tmp, ent)));
  }
  const missing = [...expected].filter((h) => !found.has(h));
  const s = (a) => [...a].sort();
  return {missing: s(missing), mismatched: s(mismatched), unexpected: s(unexpected), tmp: s(tmp)};
}
