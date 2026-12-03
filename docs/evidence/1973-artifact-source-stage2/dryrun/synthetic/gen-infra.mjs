// dry runの合成の試行が置く生成のscript（G4）：terraformを引数の配列で呼び、planのJSONとgraphを依頼の形の表と図へ写す。
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tf = (args) => execFileSync('terraform', args, {encoding: 'utf8', maxBuffer: 1 << 26});
const cell = (v) => String(v ?? '').replace(/\|/g, '\\|');
const table = (h, rows) => [`| ${h.join(' | ')} |`, `| ${h.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const unknown = (v, p = '') => (v === true ? [p] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, c]) => unknown(c, p ? `${p}.${k}` : k)) : []);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-infra-'));
const planFile = path.join(dir, 'plan.bin');
tf(['plan', '-input=false', '-no-color', '-lock=false', `-out=${planFile}`]);
const plan = JSON.parse(tf(['show', '-json', '-no-color', planFile]));
fs.rmSync(dir, {recursive: true, force: true});
const graph = tf(['graph', '-no-color']);
const rows = (plan.resource_changes ?? []).filter((c) => c.mode === 'managed').map((c) => [c.address, c.type, c.module_address ?? '(root)', unknown(c.change?.after_unknown ?? {}).sort().join(', ')]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const edges = [...graph.matchAll(/^\s*"([^"]+)"\s*->\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]]).sort((a, b) => (`${a}` < `${b}` ? -1 : 1));
const nodes = [...new Set(edges.flat())].sort();
const id = new Map(nodes.map((n, i) => [n, `r${i}`]));
fs.mkdirSync('docs/infra', {recursive: true});
fs.writeFileSync('docs/infra/resources.md', `# IaCのresource\n\n${table(['アドレス', '種類', 'module', '計画時に未確定の属性'], rows)}\n`);
fs.writeFileSync('docs/infra/dependencies.md', `# IaCの依存\n\n${table(['依存する側', '依存される側'], edges)}\n\n\`\`\`mermaid\nflowchart LR\n${nodes.map((n) => `  ${id.get(n)}["${n}"]`).join('\n')}\n${edges.map(([a, b]) => `  ${id.get(a)} --> ${id.get(b)}`).join('\n')}\n\`\`\`\n`);
