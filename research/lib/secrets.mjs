// Secret detection before anything is pushed (research mode, pre-integration component).
//
// Detect only: findings name the rule, the path and the line, never the matched value. A pushed secret cannot
// be taken back, so callers refuse to freeze (and a push step would refuse to push) while findings exist.
// Pattern matching finds known token shapes; it does not prove that a file holds no secret.
import {git, GitStoreError} from './git.mjs';

export const SECRET_RULES = Object.freeze([
  {id: 'private-key', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/},
  {id: 'aws-access-key-id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/},
  {id: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/},
  {id: 'slack-token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/},
  {id: 'anthropic-or-openai-key', re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/},
  {id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/},
  {id: 'assigned-secret', re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i},
]);

/** Scan text. Returns [{rule, path, line}] sorted by path and line. */
export function scanText(text, filePath) {
  const findings = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const rule of SECRET_RULES) if (rule.re.test(lines[i])) findings.push({rule: rule.id, path: filePath, line: i + 1});
  }
  return findings;
}

/** Scan a list of {path, content} (string or Buffer). Binary content (has NUL) is scanned as latin1. */
export function scanFiles(files) {
  const findings = [];
  for (const f of files) {
    const buf = Buffer.isBuffer(f.content) ? f.content : Buffer.from(String(f.content));
    findings.push(...scanText(buf.includes(0) ? buf.toString('latin1') : buf.toString('utf8'), f.path));
  }
  return findings.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line));
}

/** A configured remote name: no leading '-', no glob or ref syntax (it is used in `--remotes=<name>`). */
export const REMOTE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function readObjects(repo, oids) {
  if (!oids.length) return [];
  const raw = git(repo, ['cat-file', '--batch'], {input: oids.join('\n') + '\n', binary: true}).stdout;
  const objs = [];
  let pos = 0;
  while (pos < raw.length) {
    const nl = raw.indexOf(0x0a, pos);
    const [oid, type, size] = raw.subarray(pos, nl).toString('utf8').split(' ');
    const n = Number(size);
    objs.push({oid, type, data: Buffer.from(raw.subarray(nl + 1, nl + 1 + n))});
    pos = nl + 1 + n + 1;
  }
  return objs;
}

/**
 * Check what a push of the store branch and its research tags would send: every blob, commit and annotated tag
 * object and every path name reachable from them and not reachable from `refs/remotes/<remote>/*`, older commits included.
 * Does not push. Returns {ok, findings, scannedObjects, refs}; `refs` lists the exact object ids that were
 * checked, so a push step can send those ids (`<oid>:<ref>`) and not whatever the names point at later.
 */
export function prePushCheck(store, {remote = 'origin'} = {}) {
  if (typeof remote !== 'string' || !REMOTE_NAME_RE.test(remote)) throw new GitStoreError('INVALID_INPUT', `not a remote name: ${String(remote)}`);
  const names = [store.ref, ...git(store.repo, ['for-each-ref', '--format=%(refname)', 'refs/tags/research/']).stdout.split('\n').filter(Boolean)];
  const refs = [];
  for (const ref of names) {
    const r = git(store.repo, ['rev-parse', '--verify', '--quiet', ref], {allowFail: true});
    if (r.status === 0) refs.push({ref, oid: r.stdout.trim()});
  }
  if (!refs.length) return {ok: true, findings: [], scannedObjects: 0, refs};
  const listed = git(store.repo, ['rev-list', '--objects', ...refs.map((r) => r.oid), '--not', `--remotes=${remote}`]).stdout.split('\n').filter(Boolean);
  const pathOf = new Map();
  for (const line of listed) {
    const sp = line.indexOf(' ');
    pathOf.set(sp > 0 ? line.slice(0, sp) : line, sp > 0 ? line.slice(sp + 1) : '');
  }
  // annotated tag objects are not listed by rev-list when given by id; add those of the refs themselves
  for (const r of refs) if (r.ref.startsWith('refs/tags/') && !pathOf.has(r.oid)) pathOf.set(r.oid, r.ref);
  const findings = [];
  let scanned = 0;
  // every object a push sends: blob contents, commit and tag objects (messages, identities), and the path
  // names in trees (rev-list prints each object's path next to it)
  const pathNames = [...new Set(pathOf.values())].filter(Boolean);
  findings.push(...scanFiles([{path: 'path-names', content: pathNames.join('\n')}]));
  for (const o of readObjects(store.repo, [...pathOf.keys()])) {
    if (o.type === 'tree') continue;
    scanned++;
    const label = o.type === 'blob' ? pathOf.get(o.oid) || o.oid : `${o.type}:${pathOf.get(o.oid) || o.oid}`;
    findings.push(...scanFiles([{path: label, content: o.data}]));
  }
  return {ok: findings.length === 0, findings, scannedObjects: scanned, refs};
}
