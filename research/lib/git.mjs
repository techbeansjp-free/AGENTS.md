// Git process runner for the research record store (research mode, pre-integration component).
//
// Every call:
//   - drops inherited GIT_* variables (GIT_DIR, GIT_INDEX_FILE, GIT_WORK_TREE, …) so a hook or a parent
//     process cannot redirect the store into another repository or the user's index; only the variables
//     passed in `env` are set;
//   - hardens objects and refs with `core.fsync=committed,reference` and `core.fsyncMethod=fsync`
//     (`committed` alone is objects only, and the platform default skips loose objects; macOS defaults to
//     writeout-only), so a record is on disk when the ref update returns;
//   - disables signing and optional locks, so plumbing never prompts and never refreshes the user's index.
import {spawnSync} from 'node:child_process';

export class GitStoreError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'GitStoreError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// Variables kept from the parent: config isolation used by tests and CI, and the transport settings a user
// needs to reach a remote (ssh command, askpass, CA file). GIT_CONFIG_PARAMETERS and GIT_CONFIG_COUNT/KEY/VALUE
// are dropped on purpose: they would let a parent override the hardening below or the repository location.
const KEEP_GIT_ENV = new Set(['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_SSH_VARIANT', 'GIT_ASKPASS', 'GIT_SSL_CAINFO', 'GIT_SSL_CAPATH']);

export function gitEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_') && !KEEP_GIT_ENV.has(k)) continue;
    env[k] = v;
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_OPTIONAL_LOCKS = '0';
  return {...env, ...extra};
}

const HARDEN = ['-c', 'core.fsync=committed,reference', '-c', 'core.fsyncMethod=fsync', '-c', 'commit.gpgSign=false', '-c', 'tag.gpgSign=false'];

/**
 * Run git in `cwd`. Returns {status, stdout, stderr} (stdout as a Buffer when `binary`).
 * Throws GitStoreError('GIT_FAILED') on a non-zero exit unless `allowFail`.
 */
export function git(cwd, args, {input, env = {}, allowFail = false, binary = false} = {}) {
  const r = spawnSync('git', [...HARDEN, ...args], {
    cwd,
    input: typeof input === 'string' ? Buffer.from(input, 'utf8') : input,
    env: gitEnv(env),
    maxBuffer: 1024 * 1024 * 512,
  });
  if (!binary) r.stdout = r.stdout?.toString('utf8') ?? '';
  if (r.error) throw new GitStoreError('GIT_SPAWN', `git could not start: ${r.error.message}`);
  const stderr = r.stderr?.toString('utf8') ?? '';
  if (r.status !== 0 && !allowFail) {
    throw new GitStoreError('GIT_FAILED', `git ${args[0]} failed (${r.status}): ${stderr.trim()}`, {args, status: r.status});
  }
  return {status: r.status, stdout: r.stdout, stderr};
}

export const out = (cwd, args, opts) => git(cwd, args, opts).stdout.trim();

/** Full object id of `rev`, or null when it does not resolve. */
export function resolve(cwd, rev) {
  const r = git(cwd, ['rev-parse', '--verify', '--quiet', `${rev}^{object}`], {allowFail: true});
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Object format of the repository (sha1 or sha256), for the all-zero id. */
export function zeroOid(cwd) {
  const fmt = out(cwd, ['rev-parse', '--show-object-format']);
  return '0'.repeat(fmt === 'sha256' ? 64 : 40);
}

/** Synchronous sleep (ms) used between bounded retries. */
export function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
