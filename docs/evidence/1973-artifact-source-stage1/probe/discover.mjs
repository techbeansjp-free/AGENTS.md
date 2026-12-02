// #1973 段1：技術の検出。READMEの「技術の検出の規則」をそのまま実装する。node_modules・.terraformは見ない。
import fs from 'node:fs';
import path from 'node:path';

const SKIP = new Set(['node_modules', '.terraform', '.git', '.react-router']);

function listFiles(root, relative = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(root, child));
    else if (entry.isFile()) out.push(child);
  }
  return out.sort();
}

export function discover(workdir) {
  const files = listFiles(workdir);
  const found = [];
  let dependencies = {};
  if (files.includes('package.json')) {
    const manifest = JSON.parse(fs.readFileSync(path.join(workdir, 'package.json'), 'utf8'));
    dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  }
  if (dependencies['@tanstack/react-router'] && dependencies.vite) found.push({ id: 'tanstack-router' });
  if (dependencies['@react-router/dev'] && files.includes('app/routes.ts')) found.push({ id: 'react-router' });
  for (const file of files.filter((name) => /\.(ya?ml|json)$/.test(name) && !name.endsWith('package.json') && !name.endsWith('package-lock.json'))) {
    const text = fs.readFileSync(path.join(workdir, file), 'utf8');
    if (/^openapi:\s*\S/m.test(text) || /^\s*\{\s*"openapi"\s*:/.test(text)) found.push({ id: 'openapi', file });
  }
  if (files.some((name) => /^migrations\/[^/]+\.sql$/.test(name))) found.push({ id: 'sqlite-migrations' });
  if (files.some((name) => name.endsWith('.tf'))) found.push({ id: 'terraform' });
  return found;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.stdout.write(`${JSON.stringify(discover(path.resolve(process.argv[2])))}\n`);
}
