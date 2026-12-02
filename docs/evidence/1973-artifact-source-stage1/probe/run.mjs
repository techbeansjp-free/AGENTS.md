// #1973 段1：READMEの「場面」を順に実行し、結果をJSONに書く。並列にしない。
// 使い方: node run.mjs <scratch-dir> <results-dir>
// 前提：<scratch-dir>/deps/<fixture>/node_modules（npm ci --ignore-scripts済み）、環境変数TERRAFORM_BIN・TF_PLUGIN_CACHE_DIR・CHECKPOINT_DISABLE=1。
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { materialize } from './materialize.mjs';
import { measure } from './measure.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, '..', 'fixtures');
const [scratch, resultsDir] = process.argv.slice(2).map((p) => path.resolve(p));
const SQLITE = process.env.SQLITE_BIN ?? 'sqlite3';
const FIXTURES = [
  { id: 'F1a', dir: 'F1a-tanstack', npm: true },
  { id: 'F1b', dir: 'F1b-react-router', npm: true },
  { id: 'F2', dir: 'F2-openapi', npm: true },
  { id: 'F3', dir: 'F3-sqlite', npm: false },
  { id: 'F4', dir: 'F4-terraform', npm: false },
  { id: 'C0', dir: 'C0-cli', npm: false },
];
const ENVS = [
  { TZ: 'UTC', LANG: 'C', LC_ALL: 'C' },
  { TZ: 'Asia/Tokyo', LANG: 'ja_JP.UTF-8', LC_ALL: 'ja_JP.UTF-8' },
  { TZ: 'America/Los_Angeles', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' },
];

function prepare(fixture, target) {
  fs.rmSync(target, { recursive: true, force: true });
  materialize(path.join(fixtures, fixture.dir), target);
  if (fixture.npm) fs.symlinkSync(path.join(scratch, 'deps', fixture.dir, 'node_modules'), path.join(target, 'node_modules'));
  if (fixture.id === 'F4') fs.cpSync(path.join(scratch, 'deps', fixture.dir, '.terraform'), path.join(target, '.terraform'), { recursive: true, verbatimSymlinks: true });
}
function copyWork(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}
function generate(workdir, outdir, env = ENVS[0], extra = []) {
  const started = Date.now();
  const child = spawnSync(process.execPath, [path.join(here, 'generate.mjs'), workdir, outdir, ...extra], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { status: child.status, stderr: firstLines(child.stderr), ms: Date.now() - started };
}
function listFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(root, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}
const firstLines = (text) => text.split('\n').filter((line) => line.trim() && !/^\s+at /.test(line) && !/^\(node:\d+\)|^\(Use `node/.test(line)).slice(0, 3).join('\n').slice(0, 600);
function rawHashes(root) {
  return Object.fromEntries(listFiles(root).map((file) => [path.relative(root, file), crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]).sort());
}
function hashes(root) {
  return Object.fromEntries(listFiles(root).map((file) => [path.relative(root, file), crypto.createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex')]).sort());
}
// check：現在の正本から一時directoryへ再生成し、commit済みの生成物と比べる。差分の行も返す。
function check(workdir, committed, extra = []) {
  const fresh = `${committed}-check`;
  const run = generate(workdir, fresh, ENVS[0], extra);
  if (run.status !== 0) return { failed: true, reason: `生成に失敗: ${run.stderr}`, diff: run.stderr };
  const before = hashes(committed);
  const after = hashes(fresh);
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const changed = names.filter((name) => before[name] !== after[name]);
  const lines = [];
  for (const name of changed) {
    const a = new Set(fs.existsSync(path.join(committed, name)) ? fs.readFileSync(path.join(committed, name), 'utf8').split('\n') : []);
    const b = new Set(fs.existsSync(path.join(fresh, name)) ? fs.readFileSync(path.join(fresh, name), 'utf8').split('\n') : []);
    lines.push(`--- ${name}`, ...[...a].filter((l) => !b.has(l)).map((l) => `-${l}`), ...[...b].filter((l) => !a.has(l)).map((l) => `+${l}`));
  }
  fs.rmSync(fresh, { recursive: true, force: true });
  return { failed: changed.length > 0, changed, diff: lines.join('\n') };
}
const edit = (file, transform) => fs.writeFileSync(file, transform(fs.readFileSync(file, 'utf8')));
const appendRow = (file) => edit(file, (text) => text.replace(/(\n\| [^\n]*\|\n)(?![\s\S]*\n\| [^\n]*\|\n)/, '$1| 手編集 | 手編集 | 手編集 | 手編集 |\n'));

const injections = {
  F1a: [
    { id: 'I1', expect: '手編集', apply: (w, c) => appendRow(path.join(c, 'transitions.md')) },
    {
      id: 'I2', expect: '/reports', apply: (w) => {
        fs.writeFileSync(path.join(w, 'src/routes/_auth/reports.tsx'), "import { createFileRoute } from '@tanstack/react-router';\n\nexport const Route = createFileRoute('/_auth/reports')({ component: Reports });\n\nfunction Reports() {\n  return <main>レポート</main>;\n}\n");
        edit(path.join(w, 'src/routes/_auth/dashboard.tsx'), (t) => t.replace('{/* T04 */}', '{/* T04 */}\n      <Link to="/reports">レポート</Link>'));
      },
    },
    { id: 'I3', expect: '/legacy-report', apply: (w) => fs.rmSync(path.join(w, 'src/routes/legacy-report.tsx')) },
    { id: 'I4', expect: 'routeTree.gen.ts', apply: (w, c) => edit(path.join(c, 'tool/routeTree.gen.ts'), (t) => `${t}// 手編集\n`) },
  ],
  F1b: [
    { id: 'I1', expect: '手編集', apply: (w, c) => appendRow(path.join(c, 'transitions.md')) },
    {
      id: 'I2', expect: '/reports', apply: (w) => {
        fs.writeFileSync(path.join(w, 'app/routes/reports.tsx'), 'export default function Reports() {\n  return <main>レポート</main>;\n}\n');
        edit(path.join(w, 'app/routes.ts'), (t) => t.replace("route('dashboard', 'routes/dashboard.tsx'),", "route('dashboard', 'routes/dashboard.tsx'),\n    route('reports', 'routes/reports.tsx'),"));
        edit(path.join(w, 'app/routes/dashboard.tsx'), (t) => t.replace('{/* T04 */}', '{/* T04 */}\n      <Link to="/reports">レポート</Link>'));
      },
    },
    {
      id: 'I3', expect: '/legacy-report', apply: (w) => {
        edit(path.join(w, 'app/routes.ts'), (t) => t.replace("  route('legacy-report', 'routes/legacy-report.tsx'),\n", ''));
        fs.rmSync(path.join(w, 'app/routes/legacy-report.tsx'));
      },
    },
  ],
  F2: [
    { id: 'I1', expect: '手編集', apply: (w, c) => appendRow(path.join(c, 'operations.md')) },
    { id: 'I2', expect: '/reports', apply: (w) => edit(path.join(w, 'openapi.yaml'), (t) => t.replace('\nwebhooks:', "\n  /reports:\n    get:\n      operationId: listReports\n      responses:\n        '200':\n          description: 一覧\nwebhooks:")) },
    { id: 'I3', expect: '/health', apply: (w) => edit(path.join(w, 'openapi.yaml'), (t) => t.replace(/  \/health:\n[\s\S]*?(?=  \/items:\n)/, '')) },
  ],
  F3: [
    { id: 'I1', expect: '手編集', apply: (w, c) => appendRow(path.join(c, 'tables.md')) },
    { id: 'I2', expect: 'note', apply: (w) => fs.writeFileSync(path.join(w, 'migrations/004_note.sql'), 'ALTER TABLE orders ADD COLUMN note TEXT;\n') },
    { id: 'I3', expect: 'audit_log', apply: (w) => fs.writeFileSync(path.join(w, 'migrations/004_drop.sql'), 'DROP TABLE audit_log;\n') },
  ],
  F4: [
    { id: 'I1', expect: '手編集', apply: (w, c) => appendRow(path.join(c, 'resources.md')) },
    { id: 'I2', expect: 'null_resource.extra', apply: (w) => edit(path.join(w, 'main.tf'), (t) => `${t}\nresource "null_resource" "extra" {}\n`) },
    { id: 'I3', expect: 'local_file.readme', apply: (w) => edit(path.join(w, 'main.tf'), (t) => t.replace(/resource "local_file" "readme" \{[\s\S]*?\n\}\n/, '')) },
  ],
};
const failures = {
  F1a: (w) => fs.writeFileSync(path.join(w, 'src/routes/login.tsx'), "import { createFileRoute } from '@tanstack/react-router';\n\nexport const Route = createFileRoute('/login')({ component: Login\n"),
  F1b: (w) => edit(path.join(w, 'app/routes.ts'), (t) => t.replace('] satisfies RouteConfig;', '')),
  F2: (w) => edit(path.join(w, 'openapi.yaml'), (t) => t.replace('paths:\n', 'paths:\n  /broken: [\n')),
  F3: (w) => fs.writeFileSync(path.join(w, 'migrations/004_broken.sql'), 'ALTER TABLE missing_table ADD COLUMN x TEXT;\n'),
  F4: (w) => edit(path.join(w, 'main.tf'), (t) => `${t}\nresource "null_resource" "broken" {\n`),
};

function openapiDiff(workdir, mutate) {
  const require = createRequire(path.join(workdir, 'package.json'));
  const yaml = require('yaml');
  const original = fs.readFileSync(path.join(workdir, 'openapi.yaml'), 'utf8');
  const oldJson = path.join(workdir, '.diff-old.json');
  const newJson = path.join(workdir, '.diff-new.json');
  fs.writeFileSync(oldJson, JSON.stringify(yaml.parse(original)));
  const changed = yaml.parse(original);
  mutate(changed);
  fs.writeFileSync(newJson, JSON.stringify(changed));
  const child = spawnSync(path.join(workdir, 'node_modules/.bin/openapi-diff'), [oldJson, newJson], { encoding: 'utf8' });
  fs.rmSync(oldJson);
  fs.rmSync(newJson);
  const output = `${child.stdout}${child.stderr}`;
  return { status: child.status, breaking: /breaking differences found/i.test(output) || /Breaking changes found/i.test(output), output: firstLines(output) };
}

const results = { startedAt: new Date().toISOString(), fixtures: {} };
for (const fixture of FIXTURES) {
  const base = path.join(scratch, 'runs', fixture.id);
  fs.rmSync(base, { recursive: true, force: true });
  const record = { runs: [] };
  for (let i = 0; i < 3; i += 1) {
    const work = path.join(base, `work${i + 1}`);
    prepare(fixture, work);
    record.runs.push({ env: ENVS[i], ...generate(work, path.join(base, `out${i + 1}`), ENVS[i]) });
  }
  const sets = [1, 2, 3].map((n) => hashes(path.join(base, `out${n}`)));
  record.outputFiles = Object.keys(sets[0]);
  record.deterministic = record.runs.every((r) => r.status === 0) && JSON.stringify(sets[0]) === JSON.stringify(sets[1]) && JSON.stringify(sets[1]) === JSON.stringify(sets[2]);
  const raw = [1, 2, 3].map((n) => JSON.stringify(rawHashes(path.join(base, `out${n}`))));
  record.rawBytesIdentical = raw[0] === raw[1] && raw[1] === raw[2];
  record.hashes = sets[0];
  const work1 = path.join(base, 'work1');
  const out1 = path.join(base, 'out1');
  try {
    record.measure = record.runs[0].status === 0 ? measure(fixture.id, work1, out1) : { error: '生成に失敗（測定不能）' };
  } catch (error) {
    record.measure = { error: `測定不能: ${error.message}` };
  }
  record.discovered = JSON.parse(execFileSync(process.execPath, [path.join(here, 'discover.mjs'), work1], { encoding: 'utf8' }));
  {
    const control = path.join(base, 'control-committed');
    copyWork(out1, control);
    const result = check(work1, control);
    record.noChangeCheck = { passed: !result.failed, changed: result.changed ?? [], reason: result.failed ? firstLines(result.diff) : '' };
  }
  // 注入した不整合
  record.injections = [];
  for (const injection of injections[fixture.id] ?? []) {
    const work = path.join(base, `inj-${injection.id}`);
    const committed = path.join(base, `inj-${injection.id}-committed`);
    copyWork(work1, work);
    copyWork(out1, committed);
    injection.apply(work, committed);
    const result = check(work, committed);
    record.injections.push({ id: injection.id, expect: injection.expect, checkFailed: result.failed, changed: result.changed, detected: result.failed && result.diff.includes(injection.expect), diffExcerpt: result.diff.split('\n').slice(0, 12).join('\n') });
  }
  if (fixture.id === 'F2') {
    const cases = [
      { id: 'B1', expectBreaking: true, mutate: (d) => delete d.paths['/items/{itemId}'].delete },
      { id: 'B2', expectBreaking: true, mutate: (d) => d.components.schemas.ItemInput.required.push('supplierApiKey') },
      { id: 'NB1', expectBreaking: false, mutate: (d) => { d.components.schemas.Item.properties.color = { type: 'string' }; } },
    ];
    for (const c of cases) {
      const r = openapiDiff(work1, c.mutate);
      const entry = { id: c.id, expectBreaking: c.expectBreaking, reportedBreaking: r.breaking, status: r.status, outputExcerpt: r.output };
      if (c.expectBreaking) record.injections.push({ ...entry, detected: r.breaking });
      else record.nonBreakingCheck = entry;
    }
  }
  if (fixture.id === 'F3') {
    const actual = path.join(base, 'actual.db');
    fs.rmSync(actual, { force: true });
    for (const name of fs.readdirSync(path.join(work1, 'migrations')).filter((n) => n.endsWith('.sql')).sort()) {
      execFileSync(SQLITE, ['-bail', actual], { input: fs.readFileSync(path.join(work1, 'migrations', name)) });
    }
    {
      // driftの無い実DBでcheckが通ること（誤検出の対照）
      const result = check(work1, out1, [actual]);
      record.driftControl = { passed: !result.failed, changed: result.changed ?? [] };
    }
    execFileSync(SQLITE, [actual, 'ALTER TABLE items ADD COLUMN discontinued INTEGER;']);
    const result = check(work1, out1, [actual]);
    record.injections.push({ id: 'I4', expect: 'discontinued', checkFailed: result.failed, changed: result.changed, detected: result.failed && result.diff.includes('discontinued'), diffExcerpt: result.diff.split('\n').slice(0, 12).join('\n') });
  }
  // 失敗（記録だけ）
  if (failures[fixture.id]) {
    const work = path.join(base, 'fail');
    const committed = path.join(base, 'fail-committed');
    copyWork(work1, work);
    copyWork(out1, committed);
    const before = JSON.stringify(hashes(committed));
    failures[fixture.id](work);
    const run = generate(work, committed);
    const leftovers = [...fs.readdirSync(base).filter((name) => name.includes('.tmp-')), ...fs.readdirSync(work).filter((name) => /^\.generated-|^\.diff-/.test(name))];
    record.failure = { status: run.status, committedUnchanged: JSON.stringify(hashes(committed)) === before, leftovers, stderr: run.stderr };
  }
  if (fixture.id === 'F4') {
    // planのJSONに入るsensitiveな値の目印の数（生成物には出さない。数だけを記録する）
    const tf = process.env.TERRAFORM_BIN ?? 'terraform';
    const planFile = path.join(base, 'plan-probe.bin');
    execFileSync(tf, ['plan', '-input=false', '-no-color', '-lock=false', `-out=${planFile}`], { cwd: work1, stdio: ['ignore', 'pipe', 'pipe'] });
    const planJson = execFileSync(tf, ['show', '-json', '-no-color', planFile], { cwd: work1, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    fs.rmSync(planFile);
    record.planJsonCanaryCount = planJson.split('CANARY-1973').length - 1;
  }
  const m = record.measure;
  record.overall = fixture.id === 'C0'
    ? { pass: Boolean(m.pass) && record.discovered.length === 0 && record.deterministic }
    : (() => {
        const reasons = [];
        if (m.error) reasons.push(m.error);
        else {
          if (m.falsePositives.length) reasons.push(`誤生成${m.falsePositives.length}`);
          if (m.missing.length > m.allowedMisses) reasons.push(`取りこぼし${m.missing.length}`);
          if (m.completenessClaimError) reasons.push('動的があるのに完全とした');
          if (m.secrets.length) reasons.push(`秘密・環境識別情報の混入${m.secrets.reduce((s, h) => s + h.count, 0)}`);
        }
        if (!record.deterministic) reasons.push('再生成の不一致');
        const missed = record.injections.filter((i) => !i.detected).map((i) => i.id);
        if (missed.length) reasons.push(`未検出の注入${missed.join(',')}`);
        if (!record.noChangeCheck.passed) reasons.push('正本を変えないcheckが失敗（誤検出）');
        if (record.driftControl && !record.driftControl.passed) reasons.push('driftの無い実DBでcheckが失敗（誤検出）');
        return { pass: reasons.length === 0, reasons };
      })();
  results.fixtures[fixture.id] = record;
  process.stderr.write(`${fixture.id} 完了\n`);
}
results.finishedAt = new Date().toISOString();
fs.mkdirSync(resultsDir, { recursive: true });
// 作業directoryの絶対path・home・一時directoryを伏せる（環境識別情報を公開しない）
const sanitize = (text) => text.split(scratch).join('<scratch>').split(os.tmpdir()).join('<tmpdir>').split(os.homedir()).join('~').split(os.userInfo().username).join('<user>');
fs.writeFileSync(path.join(resultsDir, 'results.json'), sanitize(`${JSON.stringify(results, null, 1)}\n`));
// 公開する生成物の見本（1回目のMarkdownだけ。既存ツールの生成物tool/は含めない）
for (const fixture of FIXTURES) {
  const out1 = path.join(scratch, 'runs', fixture.id, 'out1');
  const target = path.join(resultsDir, 'generated', fixture.id);
  fs.rmSync(target, { recursive: true, force: true });
  for (const file of listFiles(out1).filter((f) => f.endsWith('.md'))) {
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(file, path.join(target, path.basename(file)));
  }
}
