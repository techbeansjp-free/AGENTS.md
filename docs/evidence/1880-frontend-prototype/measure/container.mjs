// #1880：出発点・試作・生成物をcontainerの中で導入・検査・build・測定する（モデルは呼ばない）。
// 導入（npm ci --ignore-scripts）の間だけ通信し、その後containerを網から外してから、検査・build・測定を行う。
// hostの秘密・HOMEはcontainerへ渡さない（projectとmeasureのfileだけをdocker cpで入れる）。
// Usage:
//   node container.mjs lock <project-dir> [--add <pkg@ver>...]   package-lock.jsonを作る（npm install --ignore-scripts）
//   node container.mjs shadcn-add <project-dir> <overlay-dir> <component>...   shadcn/uiの部品を足し、変わったfileだけをoverlayへ書く
//   node container.mjs run <project-dir> <out-json> [--overlay <dir>]... [--label <name>] [--runs <n>] [--mode form|basic|lp|business|dashboard|seed|dschange] [--skip-checks] [--npm-install] [--shots]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {materialize} from './files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const IMAGE = 'asc-1807-tools:1';
const APP = '/home/pwuser/app';
const MEASURE = '/home/pwuser/measure';
const ENV = ['NEXT_TELEMETRY_DISABLED=1', 'npm_config_ignore_scripts=true', 'npm_config_update_notifier=false', 'npm_config_audit=false', 'npm_config_fund=false', 'CI=1'];

const sh = (args, opts = {}) => {
  const t0 = Date.now();
  const r = spawnSync(args[0], args.slice(1), {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts});
  return {code: r.status, out: (r.stdout ?? '') + (r.stderr ?? ''), ms: Date.now() - t0};
};
const docker = (...a) => sh(['docker', ...a]);
const tail = (s, n = 25) => s.split('\n').slice(-n).join('\n');

function startContainer() {
  const name = `asc1880-${process.pid}-${Date.now()}`;
  const c = docker('run', '-d', '--name', name, ...ENV.flatMap((e) => ['-e', e]), '--network', 'bridge', '-w', APP, IMAGE, 'sleep', '7200');
  if (c.code !== 0) throw new Error(`docker run: ${c.out}`);
  return name;
}
const exec = (name, cmd, {user = 'pwuser', cwd = APP} = {}) => docker('exec', '-u', user, '-w', cwd, name, 'sh', '-c', cmd);

// projectを写す（node_modules・.nextは除く）。overlayのfileで上書きする。
function stage(dirs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-stage-'));
  for (const d of dirs) materialize(d, tmp);
  return tmp;
}
function copyIn(name, from, to) {
  exec(name, `mkdir -p ${to}`);
  const r = docker('cp', `${from}/.`, `${name}:${to}`);
  if (r.code !== 0) throw new Error(`docker cp: ${r.out}`);
  exec(name, `chown -R pwuser:pwuser ${to}`, {user: 'root'});
}
const lockHosts = (lock) => [...new Set(Object.values(lock.packages ?? {}).map((p) => p.resolved).filter(Boolean).map((u) => new URL(u).host))];

export function lock(projectDir, add = []) {
  const name = startContainer();
  try {
    const src = stage([projectDir]);
    copyIn(name, src, APP);
    fs.rmSync(src, {recursive: true, force: true});
    const cmd = add.length ? `npm install --save-exact ${add.join(' ')}` : 'npm install';
    const r = exec(name, cmd);
    if (r.code !== 0) throw new Error(`${cmd}: ${tail(r.out)}`);
    for (const f of ['package.json', 'package-lock.json']) {
      const t = docker('cp', `${name}:${APP}/${f}`, path.join(projectDir, f));
      if (t.code !== 0) throw new Error(`docker cp out ${f}: ${t.out}`);
    }
    const hosts = lockHosts(JSON.parse(fs.readFileSync(path.join(projectDir, 'package-lock.json'), 'utf8')));
    return {ms: r.ms, hosts, out: tail(r.out, 5)};
  } finally { docker('rm', '-f', name); }
}

// 検査ごとの違反の件数（無い検査はnull）。
function countViolations(name) {
  const has = (f) => exec(name, `test -e ${f}`).code === 0;
  const json = (out) => { const i = out.search(/[[{]/); try { return JSON.parse(out.slice(i)); } catch { return null; } };
  const c = {};
  if (has('tools/check-tokens.mjs')) { const j = json(exec(name, 'node tools/check-tokens.mjs --json').out); c.tokens = j ? j.errors.length : 'unreadable'; c.tokensUnused = j ? j.unused.length : null; if (j) c.tokensByCheck = j.errors.reduce((a, e) => { const k = String(e).split(' ')[0]; return {...a, [k]: (a[k] ?? 0) + 1}; }, {}); }
  if (has('tools/check-boundaries.mjs')) c.boundaries = (exec(name, 'node tools/check-boundaries.mjs').out.match(/^NG /gm) ?? []).length;
  if (has('stylelint.config.mjs')) {
    // 注釈（stylelint-disable）で消した違反も数える。注釈の数は別に記録する。
    exec(name, 'npx stylelint "src/**/*.{scss,css}" --allow-empty-input --ignore-disables -f json -o /tmp/stylelint.json; true');
    const j = json(exec(name, 'cat /tmp/stylelint.json').out);
    c.stylelint = j ? j.reduce((a, r) => a + r.warnings.length, 0) : 'unreadable';
    c.stylelintDisableComments = Number(exec(name, 'grep -rho "stylelint-disable" src --include=*.scss --include=*.css | wc -l').out.trim());
  }
  if (has('tools/check-raw-values.mjs')) {
    const j = json(exec(name, 'node tools/check-raw-values.mjs --json').out);
    c.rawValues = j ? j.length : 'unreadable';
    if (j) c.rawValuesByKind = j.reduce((a, f) => ({...a, [f.kind]: (a[f.kind] ?? 0) + 1}), {});
    if (j) c.rawValuesInComponentsUi = j.filter((f) => f.rel.startsWith('src/components/ui/')).length;
  }
  return c;
}

export const SHADCN = 'shadcn@4.22.2';
export function shadcnAdd(projectDir, overlayDir, components) {
  const name = startContainer();
  try {
    const src = stage([projectDir]);
    copyIn(name, src, APP);
    const r = exec(name, `npm ci && npx --yes ${SHADCN} add ${components.join(' ')} -y`);
    if (r.code !== 0) throw new Error(`shadcn add: ${tail(r.out)}`);
    const back = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-back-'));
    exec(name, `tar --exclude=node_modules --exclude=.next -cf /tmp/app.tar -C ${APP} .`);
    docker('cp', `${name}:/tmp/app.tar`, path.join(back, 'app.tar'));
    sh(['tar', '-xf', path.join(back, 'app.tar'), '-C', back]);
    fs.rmSync(path.join(back, 'app.tar'));
    const changed = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { const rel = path.relative(back, p); const orig = path.join(src, rel); if (!fs.existsSync(orig) || !fs.readFileSync(orig).equals(fs.readFileSync(p))) changed.push(rel); } } };
    walk(back);
    for (const rel of changed) { fs.mkdirSync(path.dirname(path.join(overlayDir, rel)), {recursive: true}); fs.copyFileSync(path.join(back, rel), path.join(overlayDir, rel)); }
    fs.rmSync(back, {recursive: true, force: true});
    fs.rmSync(src, {recursive: true, force: true});
    return {changed, out: tail(r.out, 12)};
  } finally { docker('rm', '-f', name); }
}

export function run(projectDir, outJson, {overlays = [], label = path.basename(projectDir), runs = 5, skipChecks = false, mode = 'form', npmInstall = false, shots = false} = {}) {
  const name = startContainer();
  const cleanup = [];
  const res = {schema: 'asc-1880-measure/v1', label, image: IMAGE, imageId: docker('image', 'inspect', IMAGE, '--format', '{{.Id}}').out.trim(), startedAt: new Date().toISOString(), steps: {}};
  const step = (k, r) => { res.steps[k] = {code: r.code, ms: r.ms, tail: tail(r.out, k === 'build' ? 40 : 15)}; return r; };
  try {
    const src = stage([projectDir, ...overlays]);
    res.stagedFrom = [projectDir, ...overlays].map((d) => path.relative(path.resolve(here, '..'), d));
    cleanup.push(src);
    const lockfile = JSON.parse(fs.readFileSync(path.join(src, 'package-lock.json'), 'utf8'));
    res.lockHosts = lockHosts(lockfile);
    const pkg = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8'));
    res.directDependencies = Object.keys({...pkg.dependencies, ...pkg.devDependencies}).length;
    res.lockPackages = Object.keys(lockfile.packages ?? {}).filter((k) => k).length;
    copyIn(name, src, APP);
    copyIn(name, here, MEASURE);
    // 生成物がpackage.jsonの依存を変えた場合だけnpm install（lockfileを更新する。取得先はlockHostsAfterで記録）。
    step('install', exec(name, npmInstall ? 'npm install' : 'npm ci'));
    if (npmInstall) res.lockHostsAfter = lockHosts(JSON.parse(exec(name, 'cat package-lock.json').out));
    step('installMeasure', exec(name, 'npm ci', {cwd: MEASURE}));
    if (res.steps.install.code !== 0 || res.steps.installMeasure.code !== 0) throw new Error('npm ci failed');
    // ここから網を外す。
    const dc = docker('network', 'disconnect', 'bridge', name);
    if (dc.code !== 0) throw new Error(`network disconnect: ${dc.out}`);
    const off = exec(name, `node -e "fetch('https://registry.npmjs.org/').then(()=>{console.log('ONLINE');process.exit(1)},()=>console.log('OFFLINE'))"`);
    res.networkOff = off.code === 0 && off.out.includes('OFFLINE');
    if (!res.networkOff) throw new Error(`network still reachable: ${off.out}`);
    const nm = exec(name, 'du -sk node_modules | cut -f1');
    res.nodeModulesKB = Number(nm.out.trim());
    const scripts = pkg.scripts ?? {};
    if (!skipChecks) for (const s of ['typecheck', 'check', 'test']) if (scripts[s]) step(s, exec(name, `npm run -s ${s}`));
    // 違反の件数は検査ごとに別に実行し、出力の全体から数える（checkの&&で途中の検査が止まっても数え落とさない）。
    if (!skipChecks) res.counts = countViolations(name);
    step('build', exec(name, 'npx next build'));
    if (res.steps.build.code !== 0) throw new Error('build failed');
    if (!skipChecks && scripts.typecheck) step('typecheckAfterBuild', exec(name, 'npm run -s typecheck'));
    exec(name, 'nohup npx next start -p 3000 > /tmp/server.log 2>&1 &');
    const ready = exec(name, 'for i in $(seq 1 60); do node -e "fetch(\'http://127.0.0.1:3000/\').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && exit 0; sleep 1; done; exit 1');
    if (ready.code !== 0) throw new Error(`server not ready: ${exec(name, 'tail -20 /tmp/server.log').out}`);
    const m = step('measure', exec(name, `node measure.mjs http://127.0.0.1:3000 /tmp/measure.json ${runs} ${mode}${shots ? ' /tmp/shots' : ''}`, {cwd: MEASURE}));
    // 盲検の画面は結果のjsonの隣（<out>.shots/）へ出す。repositoryへは写さない。
    if (shots) { fs.mkdirSync(`${outJson}.shots`, {recursive: true}); docker('cp', `${name}:/tmp/shots/.`, `${outJson}.shots`); }
    const got = docker('cp', `${name}:/tmp/measure.json`, `${outJson}.tmp`);
    if (got.code === 0) { res.measure = JSON.parse(fs.readFileSync(`${outJson}.tmp`, 'utf8')); fs.rmSync(`${outJson}.tmp`); } else res.measureError = tail(m.out);
    res.serverLogTail = tail(exec(name, 'tail -15 /tmp/server.log').out, 15);
  } catch (e) {
    res.error = e.message;
  } finally {
    docker('rm', '-f', name);
    for (const d of cleanup) fs.rmSync(d, {recursive: true, force: true});
    res.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(outJson), {recursive: true});
    fs.writeFileSync(outJson, JSON.stringify(res, null, 1) + '\n');
  }
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, dir, ...rest] = process.argv.slice(2);
  const many = (k) => rest.flatMap((a, i) => (rest[i - 1] === k ? [a] : []));
  const one = (k, d) => many(k)[0] ?? d;
  if (cmd === 'shadcn-add') console.log(JSON.stringify(shadcnAdd(path.resolve(dir), path.resolve(rest[0]), rest.slice(1)), null, 1));
  else if (cmd === 'lock') console.log(JSON.stringify(lock(path.resolve(dir), many('--add'))));
  else if (cmd === 'run') {
    const r = run(path.resolve(dir), path.resolve(rest[0]), {overlays: many('--overlay').map((d) => path.resolve(d)), label: one('--label'), runs: Number(one('--runs', 5)), mode: one('--mode', 'form'), npmInstall: rest.includes('--npm-install'), shots: rest.includes('--shots'), skipChecks: rest.includes('--skip-checks')});
    console.log(JSON.stringify({label: r.label, error: r.error ?? null, steps: Object.fromEntries(Object.entries(r.steps).map(([k, v]) => [k, [v.code, v.ms]]))}));
  } else { console.error('usage: node container.mjs lock <dir> | run <dir> <out-json> [--overlay <dir>]...'); process.exit(2); }
}
