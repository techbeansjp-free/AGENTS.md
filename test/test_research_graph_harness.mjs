// #2220 研究グラフの比較試験器（bench/research-graph）の、GraphQLite拡張なしで確かめられる部分。
// 拡張そのものは読み込まない（偽の拡張fileはロードに失敗する経路を通すためだけに使う）。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {checkExtension, loadSource, projectToGraph, sourceLogicalDigest} from '../bench/research-graph/graph-lib.mjs';
import {goldenFixture} from '../bench/research-graph/fixture.mjs';

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bench', 'research-graph', 'run.mjs');
const EXT = process.platform === 'darwin' ? 'dylib' : process.platform === 'win32' ? 'dll' : 'so';

function withDir(t) {
  const dir = tempDir('asc-research-graph-test-');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}

// stdoutをpipeで最後まで受け取る（親が読み終える前に子が終わっても、書いた分が届くかを確かめる）。
function run(args, env = {}, script = RUN) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], {env: {...process.env, GRAPHQLITE_EXT: '', ...env}, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({code, stdout, stderr}));
  });
}

// 照合は通るがロードできない拡張file（名前はgraphqlite.<拡張子>、SHA-256は--ext-sha256で渡す）。
function fakeExtension(dir) {
  const file = path.join(dir, `graphqlite.${EXT}`);
  fs.writeFileSync(file, 'not a library');
  return {file, sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex')};
}

test('checkExtension returns error for a directory instead of throwing', (t) => {
  const dir = path.join(withDir(t), `graphqlite.${EXT}`);
  fs.mkdirSync(dir);
  const r = checkExtension(dir);
  assert.equal(r.status, 'error');
  assert.match(r.reason, /not a regular file/);
});

// 投影の書込みが始まった後に正本が変わっても、metaには投影前に読んだdigestが残る（投影の後でdigestを計算し直さない）。
// 正本の読取りはすべて書込みの前に終わるので、このtestは読取りtransactionの有無を確かめない（次のtestが確かめる）。
test('projectToGraph stores the digest read before projecting, not one recomputed after the source changes (stub graph connection)', (t) => {
  const dir = withDir(t);
  const srcPath = path.join(dir, 'source.db');
  const w = new DatabaseSync(srcPath);
  w.exec('PRAGMA journal_mode = WAL');
  loadSource(w, goldenFixture());
  const before = sourceLogicalDigest(w).digest;
  const source = new DatabaseSync(srcPath, {readOnly: true});
  t.after(() => { source.close(); w.close(); });
  // 投影の最初の書込みの時に、別の接続が正本の1行を変える。
  let mutated = false;
  const meta = {};
  const stub = {
    exec() {},
    prepare(sql) {
      return {
        get() {
          if (!mutated) { mutated = true; w.exec("UPDATE records SET status = 'changed-during-projection' WHERE rowid = (SELECT min(rowid) FROM records)"); }
          return {r: '[]'};
        },
        run(k, v) { if (/asc_projection_meta/.test(sql)) meta[k] = v; },
      };
    },
  };
  const src = projectToGraph(stub, source, {generation: 'g1'});
  assert.ok(mutated);
  assert.notEqual(sourceLogicalDigest(w).digest, before);
  assert.equal(src.digest, before);
  assert.equal(meta.source_digest, before);
  assert.equal(meta.generation, 'g1');
});

// 正本の読取り（記録・link・digest）の途中で別の接続が正本を変えても、全部が最初の読取りと同じ時点の内容になる。
// 読取りtransactionを外すと、digestが変更後の内容から計算され、投影した記録と食い違う。
test('projectToGraph reads records, links and the digest in one read transaction (source changed between its reads)', (t) => {
  const dir = withDir(t);
  const srcPath = path.join(dir, 'source.db');
  const w = new DatabaseSync(srcPath);
  w.exec('PRAGMA journal_mode = WAL');
  loadSource(w, goldenFixture());
  const before = sourceLogicalDigest(w).digest;
  const real = new DatabaseSync(srcPath, {readOnly: true});
  t.after(() => { real.close(); w.close(); });
  // 正本の最初のSELECT（記録の読取り）が返った直後に、別の接続が正本の1行を変えてcommitする。
  let mutated = false;
  const source = {
    exec: (sql) => real.exec(sql),
    prepare(sql) {
      const stmt = real.prepare(sql);
      return {
        all(...args) {
          const rows = stmt.all(...args);
          if (!mutated) { mutated = true; w.exec("UPDATE records SET status = 'changed-between-reads' WHERE rowid = (SELECT min(rowid) FROM records)"); }
          return rows;
        },
      };
    },
  };
  const meta = {};
  const stub = {
    exec() {},
    prepare(sql) {
      return {get() { return {r: '[]'}; }, run(k, v) { if (/asc_projection_meta/.test(sql)) meta[k] = v; }};
    },
  };
  const src = projectToGraph(stub, source, {generation: 'g1'});
  assert.ok(mutated);
  assert.notEqual(sourceLogicalDigest(w).digest, before);
  assert.equal(src.digest, before);
  assert.equal(meta.source_digest, before);
});

test('run.mjs rejects an explicit empty --ext and does not fall back to GRAPHQLITE_EXT', async () => {
  const r = await run(['check', '--ext=', '--sizes', '1'], {GRAPHQLITE_EXT: '/nonexistent/graphqlite.so'});
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--ext must not be empty/);
  assert.equal(r.stdout, '');
});

test('run.mjs check writes the error result to --out when --ext is a directory', async (t) => {
  const dir = withDir(t);
  const ext = path.join(dir, `graphqlite.${EXT}`);
  fs.mkdirSync(ext);
  const out = path.join(dir, 'out.json');
  const r = await run(['check', '--ext', ext, '--sizes', '1', '--out', out]);
  assert.equal(r.code, 2);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.verdict, 'error');
  assert.equal(j.extension.status, 'error');
});

test('run.mjs check: a verified extension that fails to load leaves sourceUnchanged not_run, and stdout JSON is complete', async (t) => {
  const dir = withDir(t);
  const ext = fakeExtension(dir);
  // 8規模分で出力は64 KiBを十分に超える（process.exit()で切れていた大きさ。拡張のロードの失敗文の長さに頼らない）。
  const r = await run(['check', '--ext', ext.file, '--ext-sha256', ext.sha256, '--sizes', '1,1,1,1,1,1,1,1', '--work', path.join(dir, 'work')]);
  assert.ok(r.stdout.length > 65536, `stdout ${r.stdout.length} bytes`);
  const j = JSON.parse(r.stdout);
  assert.equal(r.code, 2);
  assert.equal(j.summary.verdict, 'error');
  for (const f of j.fixtures) {
    assert.equal(f.checks.projection.status, 'error');
    assert.equal(f.checks.sourceUnchanged.status, 'not_run');
  }
  assert.equal(fs.existsSync(path.join(dir, 'work', '.run.lock')), false);
});

test('run.mjs refuses a --work that another run holds', async (t) => {
  const work = path.join(withDir(t), 'work');
  fs.mkdirSync(path.join(work, '.run.lock'), {recursive: true});
  const r = await run(['check', '--sizes', '1', '--work', work]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /another run is using --work/);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(path.join(work, 'golden')), false);
  assert.ok(fs.existsSync(path.join(work, '.run.lock')));
});

const PERF = ['perf', '--timing', '--confirm-quiet-machine', '--engine', 'cte', '--sizes', '1000', '--trials', '1'];

test('run.mjs perf: all answers correct -> exit 0, verdict pass, no timings marked', async (t) => {
  const dir = withDir(t);
  const r = await run([...PERF, '--work', path.join(dir, 'work')]);
  assert.equal(r.code, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.verdict, 'pass');
  const [sz] = j.sizes;
  assert.ok(Object.keys(sz.correctness).length > 0);
  assert.ok(Object.values(sz.correctness).every((s) => s === 'pass'));
  assert.equal('timingsNotComparable' in sz, false);
});

// 試験器の写しで、CTE版のQ1のevidence部分が0行を返すように変える（誤った答えを返す方式の代わり）。
test('run.mjs perf: a wrong answer -> non-zero exit, verdict fail, and its timings marked not comparable', async (t) => {
  const dir = withDir(t);
  const bench = path.join(dir, 'research-graph');
  fs.cpSync(path.join(path.dirname(RUN)), bench, {recursive: true});
  const q1 = path.join(bench, 'queries', 'Q1.sql');
  const text = fs.readFileSync(q1, 'utf8');
  const target = "WHERE c.id = :id AND c.kind = 'Claim'\n-- part: upstream";
  assert.ok(text.includes(target));
  fs.writeFileSync(q1, text.replace(target, "WHERE c.id = :id AND c.kind = 'Claim' AND 0\n-- part: upstream"));
  const r = await run([...PERF, '--work', path.join(dir, 'work')], {}, path.join(bench, 'run.mjs'));
  assert.equal(r.code, 1, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.verdict, 'fail');
  const [sz] = j.sizes;
  const failed = Object.entries(sz.correctness).filter(([, s]) => s !== 'pass').map(([k]) => k);
  assert.ok(failed.length > 0);
  assert.ok(failed.every((k) => k.startsWith('cte:Q1:')));
  assert.deepEqual(sz.timingsNotComparable, ['cte:Q1', 'cte:cold:Q1']);
  assert.match(r.stderr, /correctness/);
});
