// The one place where the shared harness learns which measurement it runs. Every Issue-specific file (conditions.json,
// release.json, cases.json, run-order.json, decision-criteria.md, README.md, results/) lives in a config directory given
// by `--config <dir>` on the command line or by the environment variable ASC_EVAL_CONFIG. On import, `--config <dir>` is
// taken out of process.argv and stored in ASC_EVAL_CONFIG, so the positional arguments of every command stay as they were
// and child processes (run-all -> run-trial) get the same config. No harness file reads Issue-specific files from its
// own directory: a config directory inside the harness directory is refused. No model call.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const EVIDENCE_ROOT = path.resolve(HARNESS_DIR, '..');
export const REPO_ROOT = path.resolve(HARNESS_DIR, '../../..');

{
  const i = process.argv.indexOf('--config');
  if (i >= 2 && process.argv[i + 1]) {
    process.env.ASC_EVAL_CONFIG = path.resolve(process.argv[i + 1]);
    process.argv.splice(i, 2);
  }
}

const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

// The config directory. Throws when none is given, when it has no conditions.json, or when it lies in the harness
// directory (the test config under test/ is the one exception: it is not an Issue's config).
export function configDir() {
  const d = process.env.ASC_EVAL_CONFIG;
  if (!d) throw new Error('no config directory: pass --config <dir> or set ASC_EVAL_CONFIG');
  const abs = path.resolve(d);
  if (inside(abs, HARNESS_DIR) && !inside(abs, path.join(HARNESS_DIR, 'test'))) throw new Error('the config directory must not be the harness directory');
  if (!fs.existsSync(path.join(abs, 'conditions.json'))) throw new Error(`no conditions.json in the config directory ${abs}`);
  return abs;
}

// #1866: a config may extend another config directory instead of copying its files (the Issue forbids copying #1844's
// config): its own conditions.json names the base with "extends" (a directory relative to the config, outside the
// harness, holding a conditions.json). #1877: the base may itself extend another config (a chain, e.g. #1877 -> #1866 ->
// #1844); a cycle is refused. Then
// - conditions.json is the deepest base's, merged with each config above it in turn, the config's own last (objects key by
//   key, recursively; any other value, an array included, replaces the base's; null removes the key; "extends" itself is
//   not kept);
// - every other config file (cases.json, run-order.json, release.json, decision-criteria.md, calibration.json) is the
//   own one when present, else the nearest base's that has it (cfgPath);
// - README.md and results/ are always the config's own (they are read by path, never through cfgPath).
// fixation.mjs fixes the files as read (config/<f>) and each base's own fixed files (base/<f> for the first base,
// base2/<f>, base3/<f>, ... for the deeper ones), so a change of any base after the fixation is caught. A config without
// "extends" is read as before, and a one-level config (#1866) reads and fixes the same files as before.
const ownConditions = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'conditions.json'), 'utf8'));
const realDir = (d) => { try { return fs.realpathSync(d); } catch { return path.resolve(d); } };
// The base that dir's own conditions.json names (null: none). Checks one link of the chain.
function nextBase(dir) {
  const own = ownConditions(dir);
  if (own.extends === undefined) return null;
  if (typeof own.extends !== 'string' || !own.extends) throw new Error('conditions.json extends must be a directory relative to the config');
  // PR #1875 CodeRabbit: an absolute path is refused (the config would not be read in another checkout).
  if (path.isAbsolute(own.extends)) throw new Error('conditions.json extends must be a directory relative to the config, not an absolute path');
  const base = path.resolve(dir, own.extends);
  if (base === path.resolve(dir)) throw new Error('conditions.json extends names the config itself');
  // #1877 (PR #1879 review L3): also by the real paths, so a link to the harness (or into it) is refused as the cycle check
  // compares real paths.
  if (inside(base, HARNESS_DIR) || inside(realDir(base), realDir(HARNESS_DIR))) throw new Error('conditions.json extends must not name the harness directory');
  if (!fs.existsSync(path.join(base, 'conditions.json'))) throw new Error(`no conditions.json in the base config ${base}`);
  return base;
}
// The bases of a config, nearest first ([] without "extends"). A config met twice (by its real path) is a cycle.
export function baseChainOf(dir = configDir()) {
  const chain = [];
  const seen = new Set([realDir(dir)]);
  for (let d = nextBase(dir); d; d = nextBase(d)) {
    if (seen.has(realDir(d))) throw new Error(`conditions.json extends makes a cycle (${d} is met twice)`);
    seen.add(realDir(d));
    chain.push(d);
  }
  return chain;
}
// The nearest base (null: none), as before.
export const baseDirOf = (dir = configDir()) => baseChainOf(dir)[0] ?? null;
// The fixed-name prefix of the i-th base (0: the nearest): base, base2, base3, ...
export const basePrefix = (i) => (i === 0 ? 'base' : `base${i + 1}`);
const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
// PR #1875 review L3: only the top-level "extends" is the base; a key of that name deeper down is merged like the other keys.
// PR #1875 CodeRabbit: an object the base does not have (or has as another value) is merged onto {}, so a null inside it
// removes the key there too; an array still replaces.
export function mergeConditions(base, own, top = true) {
  const out = {...base};
  for (const [k, v] of Object.entries(own)) {
    if (top && k === 'extends') continue;
    if (v === null) delete out[k];
    else if (plain(v)) out[k] = mergeConditions(plain(out[k]) ? out[k] : {}, v, false);
    else out[k] = v;
  }
  return out;
}
// PR #1875 CodeRabbit: the directory a path of conditions.json at keys (e.g. ['budget', 'priorSpend']) is relative to: the
// config's own when its own conditions.json declares the key (null included), else the nearest base's that declares it
// (#1877: along the chain). When none declares it, the nearest base (the value is then absent from the merge). A
// directory without conditions.json (a test's root) is returned as it is.
const declares = (dir, keys) => {
  let v = ownConditions(dir);
  for (const k of keys) { if (!plain(v) || !(k in v)) return false; v = v[k]; }
  return true;
};
export function declaringDir(keys, dir = configDir()) {
  if (!fs.existsSync(path.join(dir, 'conditions.json'))) return dir;
  if (declares(dir, keys)) return dir;
  const chain = baseChainOf(dir);
  return chain.find((b) => declares(b, keys)) ?? chain[0] ?? dir;
}
export function cfgPath(f, dir = configDir()) {
  const own = path.join(dir, f);
  if (f === 'conditions.json' || fs.existsSync(own)) return own;
  // A file no config of the chain holds is named in the nearest base, as with one level before #1877.
  const chain = baseChainOf(dir);
  return chain.map((b) => path.join(b, f)).find((x) => fs.existsSync(x)) ?? (chain[0] ? path.join(chain[0], f) : own);
}
export function readCfg(f, dir = configDir()) {
  if (f === 'conditions.json') {
    // The deepest base (it extends nothing) as it is; each config above it is merged onto the result in turn (its "extends"
    // is dropped by mergeConditions). Without "extends" this is the config's own conditions.json as it is.
    const dirs = [dir, ...baseChainOf(dir)].reverse();
    return dirs.slice(1).reduce((acc, d) => mergeConditions(acc, ownConditions(d)), ownConditions(dirs[0]));
  }
  return JSON.parse(fs.readFileSync(cfgPath(f, dir), 'utf8'));
}
export const loadConditions = (dir) => readCfg('conditions.json', dir);
export const loadSpec = (dir) => readCfg('cases.json', dir);
export const loadOrder = (dir) => readCfg('run-order.json', dir);
export const loadRelease = (dir) => readCfg('release.json', dir);
// The files of a config that are fixed before any model run (fixation.mjs).
export const CONFIG_FIXED = ['decision-criteria.md', 'cases.json', 'conditions.json', 'release.json', 'run-order.json'];
// #1867: conditions.json fixedExtra [path] adds config files (relative to the config directory, e.g. the layer 1-3
// settings run outside the harness) to the fixed files. Without the field the list is CONFIG_FIXED, as before.
export function configFixed(dir = configDir()) {
  const extra = loadConditions(dir).fixedExtra ?? [];
  if (!Array.isArray(extra)) throw new Error('conditions.json fixedExtra must be an array of paths');
  // PR #1898 review: the checks use the normalised relative path, so "./cases.json" or "./results/ledger.jsonl" cannot
  // slip past them; the returned names are the normalised ones (unchanged for names already in that form).
  const names = [];
  for (const f of extra) {
    const abs = path.resolve(dir, String(f));
    if (typeof f !== 'string' || !f || path.isAbsolute(f) || !inside(abs, dir) || abs === path.resolve(dir)) throw new Error(`conditions.json fixedExtra: ${f} is not a path inside the config directory`);
    const rel = path.relative(path.resolve(dir), abs).split(path.sep).join('/');
    if (CONFIG_FIXED.includes(rel) || rel === 'results' || rel.startsWith('results/')) throw new Error(`conditions.json fixedExtra: ${f} is already fixed or a result`);
    if (!fs.existsSync(abs)) throw new Error(`conditions.json fixedExtra: ${f} does not exist`);
    names.push(rel);
  }
  if (new Set(names).size !== names.length) throw new Error('conditions.json fixedExtra has a duplicate');
  return [...CONFIG_FIXED, ...names];
}

// #1963 stage 2: conditions.json cells[c].fixtures {<fixture>: <fixture>} gives a condition its own project for a fixture
// (e.g. condition T runs the cases of fixture P1 on fixture P1T: the same request with the libraries placed). The cases,
// the probe fixture and the fixture directory names (fixture-<condition>-<fixture>) use the mapped id for that condition;
// a condition without the field, and a fixture it does not name, use the fixture as before.
export const cellFixtureOf = (fixtureId, condition, conds) => (condition !== null && condition !== undefined ? conds?.cells?.[condition]?.fixtures?.[fixtureId] : undefined) ?? fixtureId;
// The problems of cells[c].fixtures: an object mapping fixtures of conditions.json to fixtures of the same kind.
export function cellFixtureProblems(conds) {
  const p = [];
  for (const [c, cell] of Object.entries(conds?.cells ?? {})) {
    if (!cell || cell.fixtures === undefined) continue;
    const m = cell.fixtures;
    if (!m || typeof m !== 'object' || Array.isArray(m)) { p.push(`cells.${c}.fixtures must be an object {fixture: fixture}`); continue; }
    for (const [from, to] of Object.entries(m)) {
      const a = conds.fixtures?.[from], b = typeof to === 'string' ? conds.fixtures?.[to] : null;
      if (!a) p.push(`cells.${c}.fixtures names an unknown fixture ${from}`);
      if (!b) p.push(`cells.${c}.fixtures.${from} is not a fixture of conditions.json`);
      if (a && b && a.kind !== b.kind) p.push(`cells.${c}.fixtures.${from} (${to}) is not of the kind of ${from}`);
    }
  }
  return p;
}
