// #1919: writes the sample projects of fixtures/<id>/ into conditions.json fixtures.<id>.extraFiles (inline text, the form
// make-fixture.mjs reads; appFiles false). --check: exit 1 when conditions.json differs from the directories (a test runs
// it). No model call, no network.
// Usage: node tools/sync-fixtures.mjs [--check]   (from the config directory or with any cwd)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const condFile = path.join(root, 'conditions.json');
const filesOf = (dir) => {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(dir, f).split(path.sep).join('/')] = fs.readFileSync(f, 'utf8'); } };
  walk(dir);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
};
export function synced(conds) {
  const fixtures = {...conds.fixtures};
  for (const id of Object.keys(fixtures)) {
    const dir = path.join(root, 'fixtures', id);
    if (!fs.existsSync(dir)) throw new Error(`fixtures/${id} is missing`);
    fixtures[id] = {...fixtures[id], kind: 'app', appFiles: false, extraFiles: filesOf(dir)};
  }
  return {...conds, fixtures};
}
const text = (c) => JSON.stringify(c, null, 1) + '\n';
if (import.meta.url === `file://${process.argv[1]}`) {
  const now = fs.readFileSync(condFile, 'utf8');
  const want = text(synced(JSON.parse(now)));
  if (process.argv.includes('--check')) { if (now !== want) { console.error('conditions.json fixtures differ from fixtures/'); process.exit(1); } console.log('ok'); }
  else { fs.writeFileSync(condFile, want); console.log('written'); }
}
