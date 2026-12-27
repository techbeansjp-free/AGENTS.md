// Secret detection before anything is pushed (research mode, pre-integration component).
//
// Detect only: findings name the rule, the path and the line, never the matched value. A pushed secret cannot
// be taken back, so callers refuse to freeze (and a push step would refuse to push) while findings exist.
// Pattern matching finds known token shapes; it does not prove that a file holds no secret.
import {git} from './git.mjs';
import {readTree} from './record-store.mjs';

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

/**
 * Check what a push of the store branch and its research tags would send: every blob reachable from them
 * that is not already reachable from `refs/remotes/<remote>/*` (all blobs when nothing was fetched).
 * Does not push. Returns {ok, findings, scannedBlobs}.
 */
export function prePushCheck(store, {remote = 'origin'} = {}) {
  const refs = [store.ref, ...git(store.repo, ['for-each-ref', '--format=%(refname)', 'refs/tags/research/']).stdout.split('\n').filter(Boolean)];
  const present = refs.filter((r) => git(store.repo, ['rev-parse', '--verify', '--quiet', r], {allowFail: true}).status === 0);
  if (!present.length) return {ok: true, findings: [], scannedBlobs: 0};
  const objs = git(store.repo, ['rev-list', '--objects', ...present, '--not', `--remotes=${remote}`]).stdout.split('\n').filter(Boolean);
  const pathsByOid = new Map();
  for (const line of objs) {
    const sp = line.indexOf(' ');
    if (sp > 0) pathsByOid.set(line.slice(0, sp), line.slice(sp + 1));
  }
  // read every candidate through the trees of the refs, keeping only blobs that are new to the remote
  const findings = [];
  const scanned = new Set();
  for (const r of present) {
    for (const f of readTree(store, r)) {
      if (!pathsByOid.has(f.oid) || scanned.has(f.oid)) continue;
      scanned.add(f.oid);
      findings.push(...scanFiles([{path: f.path, content: f.data}]));
    }
  }
  return {ok: findings.length === 0, findings, scannedBlobs: scanned.size};
}
