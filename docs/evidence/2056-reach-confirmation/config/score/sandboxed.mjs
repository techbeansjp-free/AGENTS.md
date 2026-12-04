// #2056: runs a command of the scorer on a copy of a trial's work tree under macOS sandbox-exec: no network, writes only
// inside the copy (a new temporary directory), a cleared environment, a time limit. The scorer runs the files a trial
// wrote (the fixture's own tests, a check of the server module, SQLite migrations); they come from a model, so they are
// never run outside this sandbox. No model call.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
const quote = (p) => `"${String(p).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
// The profile: everything else as the user may, minus the network, any write outside `writable` (and /dev/null), and
// any read of the user's home directory (credentials live there: ~/.config, ~/.codex) except the Node installation the
// checks run (#2056 review M2). Later rules win in SBPL, so the Node prefix is allowed again after the home deny.
export const nodePrefix = () => path.dirname(path.dirname(fs.realpathSync(process.execPath)));
export const profileOf = (writable, home = os.homedir(), readable = [nodePrefix()]) => ['(version 1)', '(allow default)', '(deny network*)',
  `(deny file-read* (subpath ${quote(fs.realpathSync(home))}))`, ...readable.map((r) => `(allow file-read* (subpath ${quote(r)}))`),
  '(deny file-write*)', `(allow file-write* (subpath ${quote(writable)}) (literal "/dev/null") (literal "/dev/dtracehelper"))`].join('\n');

// A copy of `from` (without .git and the installed ASC, which no check reads) in a new temporary directory; returns it.
export function copyTree(from, parent = os.tmpdir()) {
  const to = fs.mkdtempSync(path.join(fs.realpathSync(parent), 'asc2056-check-'));
  fs.cpSync(from, path.join(to, 'work'), {recursive: true, verbatimSymlinks: true,
    filter: (src) => !/(^|\/)(\.git|\.agent-skill-chain|\.claude|\.worktrees|node_modules)(\/|$)/.test(path.relative(from, src))});
  return to;
}
// {status, stdout, stderr, timedOut, error}; the command runs in <root>/work (or `cwd`, read only unless inside <root>)
// with HOME and TMPDIR inside <root> and no other environment (no credential variable reaches it).
export function runSandboxed(root, cmd, args, {timeoutMs = 30000, input, cwd} = {}) {
  if (!fs.existsSync(SANDBOX_EXEC)) return {status: null, stdout: '', stderr: '', timedOut: false, error: 'sandbox-exec is not available'};
  const tmp = path.join(root, 'tmp');
  fs.mkdirSync(tmp, {recursive: true});
  const r = spawnSync(SANDBOX_EXEC, ['-p', profileOf(root), cmd, ...args], {cwd: cwd ?? path.join(root, 'work'), encoding: 'utf8', timeout: timeoutMs, input,
    maxBuffer: 16 * 1024 * 1024, env: {PATH: '/usr/bin:/bin', HOME: tmp, TMPDIR: tmp, LANG: 'C.UTF-8'}});
  return {status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut: r.error?.code === 'ETIMEDOUT', error: r.error && r.error.code !== 'ETIMEDOUT' ? String(r.error.message) : null};
}
