// #1880のモデルを呼ばない測定を順に行う（並べるとbuildの時間が干渉するため1つずつ）。
// Usage: node measure/run-all.mjs <out-dir>   （このdirectoryの親で実行する）
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const out = path.resolve(process.argv[2] ?? '');
if (!process.argv[2]) { console.error('usage: node measure/run-all.mjs <out-dir>'); process.exit(2); }
fs.mkdirSync(out, {recursive: true});
const run = (args) => spawnSync(process.execPath, ['measure/container.mjs', 'run', ...args], {stdio: 'inherit'});
for (const c of ['A', 'B', 'C']) run([`fixtures/${c}`, path.join(out, `fixture-${c}.json`), '--label', `fixture-${c}`, '--mode', 'basic', '--runs', '5']);
for (const c of ['B', 'C']) run([`fixtures/${c}`, path.join(out, `prototype-${c}.json`), '--overlay', `prototypes/${c}`, '--label', `prototype-${c}`, '--runs', '5']);
