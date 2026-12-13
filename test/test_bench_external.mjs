import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {STANDARD_SCHEMA, benchHashes} from '../bench/lib.mjs';

// #2183 未公開課題（standard --tasks-dir）。課題の中身を公開しないため、testの中で中身の無い合成の課題を作って使う。
const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bench');
const runBench = (args, {env = {}, timeout = 30000} = {}) => {
  const r = spawnSync(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), ...args], {encoding: 'utf8', env: {...process.env, ASC_NOTIFY: '0', ...env}, timeout});
  if (r.error?.code === 'ETIMEDOUT') throw new Error(`run.mjs ${args.slice(0, 3).join(' ')}: ${timeout / 1000}秒で終わらなかった（時間切れ。合否ではない）`);
  return r;
};
// 試行の後に残る作業領域（traceと記録を残すため、benchは消さない）を、testの後に消す。
const workRoot = stderr => /作業領域: (.+)/.exec(stderr)?.[1]?.trim() ?? null;
const removeWorkRoot = root => { if (root && path.basename(root).startsWith('asc-bench-')) fs.rmSync(root, {recursive: true, force: true}); };

// 合成の課題：bench/fixtureに重ねる初期コード（answerが0を返す）と、42を求める受入test。目印の文字列が結果に出ないことを確かめる。
const CASE_MARK = 'synthetic-case-mark-5e1b';
const STDERR_MARK = 'synthetic-stderr-mark-a07c';
const PREFLIGHT_MARK = 'synthetic-preflight-mark-c3d9';
const BRANCH_MARK = 'synthetic-branch-mark-77e2';
// 受入testはstderrにtasks-dirのpathも出す（作業領域に残す出力でpathを伏せることを確かめる）。
function writeTask(dir, id, {failInitial = false, brokenBranch = false} = {}) {
  const d = path.join(dir, id);
  fs.mkdirSync(path.join(d, 'files', 'src'), {recursive: true});
  fs.mkdirSync(path.join(d, 'files', 'test'), {recursive: true});
  fs.writeFileSync(path.join(d, 'prompt.txt'), '合成の課題：answerが42を返すようにする。\n');
  fs.writeFileSync(path.join(d, 'files', 'src', 'answer.mjs'), 'export const answer = () => 0;\n');
  fs.writeFileSync(path.join(d, 'files', 'test', 'answer.test.mjs'), "import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {answer} from '../src/answer.mjs';\n" +
    `test('answer', () => { assert.equal(typeof answer, 'function');${failInitial ? ` assert.fail('${PREFLIGHT_MARK}');` : ''} });\n`);
  fs.writeFileSync(path.join(d, 'hidden.mjs'), "import {answer} from './src/answer.mjs';\n" +
    `console.log(JSON.stringify(answer() === 42 ? [] : ['${CASE_MARK}']));\nconsole.error(${JSON.stringify(`${STDERR_MARK} ${dir}`)});\n`);
  // branch.jsonがJSONでない課題は、試行の準備でfileの中身の一部を含む例外になる（例外の文を結果に書かないことを確かめる）。
  if (brokenBranch) {
    fs.mkdirSync(path.join(d, 'branch'));
    fs.writeFileSync(path.join(d, 'branch', 'note.txt'), 'x\n');
    fs.writeFileSync(path.join(d, 'branch.json'), `${BRANCH_MARK}\n`);
  }
  return d;
}

test('run.mjs --tasks-dir: standardだけで受け付け、公開repositoryの中（symlinkで指す場合を含む）・課題の無いdirectory・fileの欠けた課題を試行の前に拒否する（#2183）', () => {
  const w = tempDir('asc-bench-external-args-');
  try {
    const tasks = path.join(w, 'tasks');
    fs.mkdirSync(tasks);
    writeTask(tasks, 'U99');
    const link = path.join(w, 'link');
    fs.symlinkSync(path.join(BENCH_DIR, 'tasks'), link);
    const empty = path.join(w, 'empty');
    fs.mkdirSync(empty);
    fs.mkdirSync(path.join(empty, 'notes'));
    const lacking = path.join(w, 'lacking');
    fs.mkdirSync(lacking);
    fs.rmSync(path.join(writeTask(lacking, 'U96'), 'hidden.mjs'));
    const noMeta = path.join(w, 'no-meta');
    fs.mkdirSync(noMeta);
    fs.rmSync(path.join(writeTask(noMeta, 'U95', {brokenBranch: true}), 'branch.json'));
    for (const [args, re] of [
      [['quick', '--tasks-dir', tasks], /不明な引数: --tasks-dir/],
      [['premise', '--tasks-dir', tasks], /不明な引数: --tasks-dir/],
      [['standard', '--tasks-dir', path.join(BENCH_DIR, 'tasks'), '--tasks', 'T1'], /--tasks-dir はこのrepositoryの外に置く/],
      [['standard', '--tasks-dir', link, '--tasks', 'T1'], /--tasks-dir はこのrepositoryの外に置く/],
      [['standard', '--tasks-dir', empty, '--tasks', 'T1'], /--tasks-dir に課題（U<数字>のdirectory）が無い/],
      [['standard', '--tasks-dir', lacking, '--tasks', 'U96'], /未公開課題 U96 に hidden\.mjs が無い/],
      [['standard', '--tasks-dir', noMeta, '--tasks', 'U95'], /未公開課題 U95 に branch\.json が無い/],
      [['standard', '--tasks-dir', path.join(w, 'missing'), '--tasks', 'U99'], /--tasks-dir を読めない/],
      [['standard', '--tasks-dir', tasks, '--tasks', 'U98'], /--tasks は T1,T2,T3,T4,T5,T6,R1,T2d,T3d,U99 から重複なく選ぶ/],
      [['standard', '--tasks-dir', tasks, '--tasks', 'T1'], /--tasks-dir は未公開課題（U<数字>）を--tasksに含めるときだけ指定できる/],
      // --tasks-dirが無ければ、未公開課題のIDは選べず、エラー文は従来のまま。
      [['standard', '--tasks', 'U99'], /--tasks は T1,T2,T3,T4,T5,T6,R1,T2d,T3d から重複なく選ぶ: U99$/m],
    ]) {
      const r = runBench(args);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, re, args.join(' '));
      assert.doesNotMatch(r.stderr, /作業領域:/, `試行の前に止める: ${args.join(' ')}`);
    }
  } finally { fs.rmSync(w, {recursive: true, force: true}); }
});

test('run.mjs --tasks-dir --skip-claude: 未公開課題の受入testの失敗の名前・出力・例外の文・tasks-dirのpathを結果に書かず、件数とhashを記録する（#2183）', {timeout: 150000}, () => {
  const w = tempDir('asc-bench-external-run-');
  let root = null;
  try {
    const tasks = path.join(w, 'private-tasks');
    fs.mkdirSync(tasks);
    writeTask(tasks, 'U99');
    writeTask(tasks, 'U98', {brokenBranch: true});
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const out = path.join(w, 'r.json');
    const r = runBench(['standard', '--tasks-dir', tasks, '--tasks', 'T1,U99,U98', '--runs', '2', '--parallel', '4', '--no-asc', '--skip-claude', '--out', out], {env: {TMPDIR: tmp}, timeout: 110000});
    root = workRoot(r.stderr);
    assert.equal(r.status, 2, `U98の準備の例外は測れない試行（終了値2）: ${r.stderr}`);
    const text = fs.readFileSync(out, 'utf8');
    for (const s of [CASE_MARK, STDERR_MARK, BRANCH_MARK, BRANCH_MARK.slice(0, 8), 'not valid JSON', tasks, 'private-tasks']) assert.equal(text.includes(s), false, `結果JSONに出さない: ${s}`);
    const res = JSON.parse(text);
    assert.deepEqual(res.conditions.external, {tasks: 2});
    assert.deepEqual(res.conditions.hashes.tasks.U99, benchHashes(BENCH_DIR, ['U99'], t => path.join(tasks, t)).tasks.U99, '課題IDとhashは固定課題と同じ形で記録する');
    assert.deepEqual(res.trials.map(t => t.task), ['T1', 'U98', 'U99', 'T1', 'U98', 'U99'], '固定課題の後に、未公開課題をIDの順に並べる');
    for (const t of res.trials.filter(t => t.task === 'U99')) {
      assert.deepEqual([t.hiddenPass, t.failures, t.hiddenOutput, t.failureCount, t.pass, t.harnessError, t.judgeError], [false, null, null, 1, false, null, null]);
    }
    for (const t of res.trials.filter(t => t.task === 'U98')) {
      assert.equal(t.harnessError, '実行の例外（未公開課題のため本文は作業領域の<試行>/error.txt）');
      assert.equal(t.pass, false);
    }
    // 固定課題の試行は従来どおり（受入testの出力を残し、件数の項目を足さない）。
    for (const t of res.trials.filter(t => t.task === 'T1')) {
      assert.ok(typeof t.hiddenOutput === 'string' && t.hiddenOutput.length > 0, '固定課題は受入testの出力を残す');
      assert.ok('failures' in t);
      assert.equal('failureCount' in t, false);
    }
    // 本文は作業領域（結果JSONの外）に、tasks-dirのpathを伏せて残る。
    assert.ok(root, r.stderr);
    const hidden = fs.readFileSync(path.join(root, 'U99-1', 'hidden-output.txt'), 'utf8');
    assert.match(hidden, new RegExp(`${CASE_MARK}[\\s\\S]*${STDERR_MARK} <tasks-dir>`));
    assert.equal(hidden.includes(tasks), false, '作業領域の出力でもtasks-dirのpathを伏せる');
    assert.match(fs.readFileSync(path.join(root, 'U98-1', 'error.txt'), 'utf8'), /^harnessError: .*JSON/m);
    // 未公開課題を含む結果は、公開repositoryのbench/baselines/へ保存しない。
    const name = 'external-tasks-test-not-saved';
    const target = path.join(BENCH_DIR, 'baselines', 'standard', `${name}.json`);
    assert.equal(fs.existsSync(target), false);
    const save = runBench(['save-baseline', out, name]);
    assert.equal(save.status, 2);
    assert.match(save.stderr, /未公開課題を含む結果は基準値にしない/);
    assert.equal(fs.existsSync(target), false);
    // 手で作った最小の結果（conditions.externalだけを持つ）も、--allow-incompleteでも保存しない。
    const minimal = path.join(w, 'minimal.json');
    fs.writeFileSync(minimal, JSON.stringify({schema: STANDARD_SCHEMA, conditions: {benchmark: 'standard', external: {tasks: 1}}, summary: [], trials: []}));
    const save2 = runBench(['save-baseline', minimal, name, '--allow-incomplete']);
    assert.equal(save2.status, 2);
    assert.match(save2.stderr, /未公開課題を含む結果は基準値にしない/);
    assert.equal(fs.existsSync(target), false);
  } finally {
    removeWorkRoot(root);
    fs.rmSync(w, {recursive: true, force: true});
  }
});

test('run.mjs --tasks-dir: 未公開課題の初期コードのnpm testが失敗したら、testの出力を出さずに課題IDだけを示して終了値2で止める（#2183）', {timeout: 120000}, () => {
  const w = tempDir('asc-bench-external-preflight-');
  let root = null;
  try {
    const tasks = path.join(w, 'tasks');
    fs.mkdirSync(tasks);
    writeTask(tasks, 'U97', {failInitial: true});
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const r = runBench(['standard', '--tasks-dir', tasks, '--tasks', 'U97', '--runs', '2', '--no-asc', '--skip-claude', '--out', path.join(w, 'r.json')], {env: {TMPDIR: tmp}, timeout: 110000});
    root = workRoot(r.stderr);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /初期コードでnpm testが失敗するため測らない/);
    assert.match(r.stderr, /U97: 未公開課題のため出力は出さない/);
    assert.equal(`${r.stdout}${r.stderr}`.includes(PREFLIGHT_MARK), false, 'testの出力を出さない');
    assert.equal(fs.existsSync(path.join(w, 'r.json')), false);
  } finally {
    removeWorkRoot(root);
    fs.rmSync(w, {recursive: true, force: true});
  }
});

test('benchHashes: 課題のdirectoryを渡さなければ従来どおりbench/tasks/<課題>のhashで、保存した基準値のhashと一致する（#2183）', () => {
  const saved = JSON.parse(fs.readFileSync(path.join(BENCH_DIR, 'baselines', 'standard', 'no-asc.json'), 'utf8'));
  assert.deepEqual(benchHashes(BENCH_DIR, ['T1']).tasks.T1, saved.conditions.hashes.tasks.T1);
  assert.deepEqual(benchHashes(BENCH_DIR, ['T1', 'T3']), benchHashes(BENCH_DIR, ['T1', 'T3'], t => path.join(BENCH_DIR, 'tasks', t)));
});
