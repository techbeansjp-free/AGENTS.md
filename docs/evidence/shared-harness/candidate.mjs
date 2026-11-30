// Shared harness (#1890): builds a candidate package = a source commit + conditional references + one entry paragraph in a
// Skill body + the new files in the two package inventories (package.json files, src/runtime-files.json), then runs the
// commit's scripts/pack-candidate.mjs. The generic form of docs/evidence/1876-motion-eval/candidate/build.mjs (kept as the
// #1876 record): the reference, the entry and its anchor come from the arguments, not from the harness. Nothing on the
// checkout changes: the source is `git archive <commit>` unpacked into a new directory, and the pack runs there. Not a
// fixed module (like dry-run.mjs): the tarball sha256 is pinned in the config's release.json. No model call, no network.
// Usage: node candidate.mjs <source-commit> <new-absolute-out-dir> --reference <file>=<package-path> [--reference ...]
//          --entry <file> --skill <package-path of the body> --after <first chars of the anchor paragraph>
//          [--version=0.5.N] [--max-entry-bytes N]
// Writes <out>/candidate.json (source, version, references with sha256, entry, the byte counts before and after, the
// tarball and its sha256) and prints it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {REPO_ROOT} from './config.mjs';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// The body with the entry inserted as its own paragraph after the one paragraph that starts with `after`.
export function insertEntry(body, entry, after) {
  if (!after) throw new Error('an anchor is required');
  if (!entry || entry.includes('\n\n')) throw new Error('the entry is one non-empty paragraph');
  const paras = body.split('\n\n');
  const at = paras.map((p, i) => (p.startsWith(after) ? i : -1)).filter((i) => i >= 0);
  if (at.length !== 1) throw new Error(`anchor paragraph found ${at.length} times`);
  if (body.includes(entry)) throw new Error('entry already present');
  paras.splice(at[0] + 1, 0, entry);
  return paras.join('\n\n');
}

// A package path is relative, without '.', '..' or empty parts, and not one the source already has.
export function referenceProblems(refs, exists) {
  const p = [];
  const seen = new Set();
  for (const r of refs) {
    if (!r.to || path.isAbsolute(r.to) || r.to.split('/').some((s) => !s || s === '.' || s === '..')) p.push(`unsafe package path: ${r.to}`);
    else if (exists(r.to)) p.push(`the source already has ${r.to}`);
    if (seen.has(r.to)) p.push(`duplicate package path: ${r.to}`);
    seen.add(r.to);
  }
  return p;
}

// The two inventories with the new paths appended (refused when a path is already listed).
export function addToInventories(manifest, runtime, paths) {
  for (const p of paths) {
    if (manifest.files.includes(p) || runtime.includes(p)) throw new Error(`already listed: ${p}`);
  }
  return {manifest: {...manifest, files: [...manifest.files, ...paths]}, runtime: [...runtime, ...paths]};
}

export function parseArgs(argv) {
  const pos = [], refs = [];
  const o = {version: '--version=0.5.0', maxEntryBytes: null};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--reference') { const v = argv[++i] ?? ''; const j = v.indexOf('='); if (j <= 0) throw new Error(`--reference <file>=<package-path>: ${v}`); refs.push({from: v.slice(0, j), to: v.slice(j + 1)}); }
    else if (a === '--entry') o.entry = argv[++i];
    else if (a === '--skill') o.skill = argv[++i];
    else if (a === '--after') o.after = argv[++i];
    else if (a === '--max-entry-bytes') o.maxEntryBytes = Number(argv[++i]);
    else if (a.startsWith('--version=')) o.version = a;
    else pos.push(a);
  }
  return {commit: pos[0], out: pos[1], refs, ...o};
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.commit || !a.out || !path.isAbsolute(a.out) || !a.refs.length || !a.entry || !a.skill || !a.after) {
    console.error('usage: node candidate.mjs <source-commit> <new-absolute-out-dir> --reference <file>=<package-path> --entry <file> --skill <path> --after <anchor> [--version=0.5.N] [--max-entry-bytes N]');
    process.exit(2);
  }
  if (fs.existsSync(a.out)) throw new Error(`exists: ${a.out}`);
  const src = path.join(a.out, 'src'), pkg = path.join(a.out, 'package');
  const full = execFileSync('git', ['rev-parse', `${a.commit}^{commit}`], {cwd: REPO_ROOT, encoding: 'utf8'}).trim();
  const refs = a.refs.map((r) => ({...r, from: path.resolve(r.from)}));
  fs.mkdirSync(src, {recursive: true}); fs.mkdirSync(pkg);
  const tar = execFileSync('git', ['archive', '--format=tar', full], {cwd: REPO_ROOT, maxBuffer: 512 * 1024 * 1024});
  execFileSync('tar', ['-x', '-f', '-', '-C', src], {input: tar});
  const problems = referenceProblems(refs, (p) => fs.existsSync(path.join(src, p)));
  if (problems.length) throw new Error(problems.join('; '));
  const entry = fs.readFileSync(path.resolve(a.entry), 'utf8').trim();
  const entryBytes = Buffer.byteLength(`${entry}\n\n`);
  if (a.maxEntryBytes != null && entryBytes > a.maxEntryBytes) throw new Error(`the entry adds ${entryBytes} bytes, over ${a.maxEntryBytes}`);
  const skillPath = path.join(src, a.skill);
  const before = fs.readFileSync(skillPath, 'utf8');
  const after = insertEntry(before, entry, a.after);
  fs.writeFileSync(skillPath, after);
  for (const r of refs) { fs.mkdirSync(path.dirname(path.join(src, r.to)), {recursive: true}); fs.copyFileSync(r.from, path.join(src, r.to)); }
  const pj = path.join(src, 'package.json'), rf = path.join(src, 'src/runtime-files.json');
  const inv = addToInventories(JSON.parse(fs.readFileSync(pj, 'utf8')), JSON.parse(fs.readFileSync(rf, 'utf8')), refs.map((r) => r.to));
  fs.writeFileSync(pj, JSON.stringify(inv.manifest, null, 2) + '\n');
  fs.writeFileSync(rf, JSON.stringify(inv.runtime, null, 2) + '\n');
  const packed = JSON.parse(execFileSync(process.execPath, [path.join(src, 'scripts/pack-candidate.mjs'), pkg, a.version], {cwd: src, encoding: 'utf8'}));
  const record = {schema: 'asc-candidate/v1', sourceCommit: full, version: a.version.slice('--version='.length),
    references: refs.map((r) => ({path: r.to, sha256: sha(fs.readFileSync(r.from)), bytes: fs.statSync(r.from).size})),
    skill: a.skill, entry, entryBytes, skillBytesBefore: Buffer.byteLength(before), skillBytesAfter: Buffer.byteLength(after),
    tarball: path.basename(packed.file), tarballSha256: packed.sha256};
  fs.writeFileSync(path.join(a.out, 'candidate.json'), JSON.stringify(record, null, 1) + '\n');
  console.log(JSON.stringify(record, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) main();
