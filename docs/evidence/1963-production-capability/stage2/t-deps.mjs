#!/usr/bin/env node
// #1963 stage 2, condition T: the libraries of the requests (matter-js 0.20.0, @dimforge/rapier2d-compat 0.21.0) placed in
// the trial's project as node_modules, byte for byte the packages of the layer-1 image (pinned by id in
// ../stage1/config/layer1.json). No network: the bytes are copied out of the local image with docker cp.
//
//   node t-deps.mjs extract   copies the two packages into deps/node_modules/ (git-ignored; not committed) and prints
//                             the extraFiles entries {"node_modules/<pkg>/<file>": {from, sha256}} per package
//   node t-deps.mjs check     recomputes the sha256 of every file under deps/ against config/conditions.json (exit 1 on a difference)
//
// The fixtures P1T-P3T of config/conditions.json name each file with {from, sha256} (shared-harness make-fixture.mjs
// extraFileBytes), so a fixture is refused when a byte differs. No model call.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const EVIDENCE = path.resolve(here, '../..');
const DEPS = path.join(here, 'deps/node_modules');
export const PACKAGES = {'matter-js': '0.20.0', '@dimforge/rapier2d-compat': '0.21.0'};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const layer1 = JSON.parse(fs.readFileSync(path.join(here, '../stage1/config/layer1.json'), 'utf8'));

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};
const filesOf = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) out.push(f); else throw new Error(`not a file: ${f}`); } };
  walk(dir);
  return out;
};
export function entriesOf(pkg) {
  return Object.fromEntries(filesOf(path.join(DEPS, pkg)).map((f) => {
    const rel = path.relative(DEPS, f).split(path.sep).join('/');
    return [`node_modules/${rel}`, {from: path.relative(EVIDENCE, f).split(path.sep).join('/'), sha256: sha(fs.readFileSync(f))}];
  }));
}

function extract() {
  if (fs.existsSync(DEPS)) throw new Error(`refused: exists ${DEPS}`);
  const id = run('docker', ['image', 'inspect', layer1.image.tag, '--format', '{{.Id}}']);
  if (id !== layer1.image.id) throw new Error(`image ${layer1.image.tag} is ${id}, layer1.json says ${layer1.image.id}`);
  const cid = run('docker', ['create', '--network', 'none', id, 'true']);
  try {
    for (const pkg of Object.keys(PACKAGES)) {
      fs.mkdirSync(path.dirname(path.join(DEPS, pkg)), {recursive: true});
      run('docker', ['cp', `${cid}:/opt/asc1963/node_modules/${pkg}`, path.join(DEPS, pkg)]);
      const v = JSON.parse(fs.readFileSync(path.join(DEPS, pkg, 'package.json'), 'utf8')).version;
      if (v !== PACKAGES[pkg]) throw new Error(`${pkg} is ${v}, not ${PACKAGES[pkg]}`);
    }
  } finally { run('docker', ['rm', cid]); }
  console.log(JSON.stringify(Object.fromEntries(Object.keys(PACKAGES).map((p) => [p, entriesOf(p)])), null, 1));
}

function check() {
  const conds = JSON.parse(fs.readFileSync(path.join(here, 'config/conditions.json'), 'utf8'));
  const p = [];
  let n = 0;
  for (const [id, f] of Object.entries(conds.fixtures ?? {})) {
    for (const [name, v] of Object.entries(f?.extraFiles ?? {})) {
      if (typeof v === 'string') continue;
      n += 1;
      const file = path.join(EVIDENCE, v.from);
      if (!fs.existsSync(file)) p.push(`${id} ${name}: ${v.from} is missing`);
      else if (sha(fs.readFileSync(file)) !== v.sha256) p.push(`${id} ${name}: sha256 differs`);
    }
  }
  console.log(JSON.stringify({pinnedFiles: n, problems: p}));
  if (p.length) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2];
  if (cmd === 'extract') extract();
  else if (cmd === 'check') check();
  else { console.error('usage: node t-deps.mjs extract|check'); process.exit(2); }
}
