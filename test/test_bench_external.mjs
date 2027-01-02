import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {removeStoppedWorkRoot, removeWorkRoot, runWorkRootOf} from './helpers/bench-work-root.mjs';
import {spawnBounded, TEST_BOUND_MS} from './helpers/load-bounds.mjs';
import {waitSource} from './helpers/peer-file.mjs';
import {STANDARD_SCHEMA, benchHashes, compareStandardConditions} from '../bench/lib.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

// #2183 未公開課題（standard --tasks-dir）。課題の中身を公開しないため、testの中で中身の無い合成の課題を作って使う。
const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bench');
// #2438: 止まった実行のための上限（CHILD_BOUND_MS）でだけ止め、時間切れを合否と別の文言で示す（spawnBounded）。
const benchEnv = env => ({...process.env, ASC_NOTIFY: '0', ...env});
const runBench = (args, {env = {}} = {}) => spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), ...args], {encoding: 'utf8', env: benchEnv(env)}, {stopped: removeStoppedWorkRoot});
// The work area a runBench run named, read with the environment it ran with (runWorkRootOf: only one it names whole).
const workRoot = (r, env = {}) => runWorkRootOf(r, {env: benchEnv(env)});
// 試行の後に残る作業領域（traceと記録を残すため、benchは消さない）は、testの後にremoveWorkRoot（helpers/bench-work-root.mjs）で消す。

// 合成の課題：bench/fixtureに重ねる初期コード（answerが0を返す）と、42を求める受入test。目印の文字列が結果に出ないことを確かめる。
const CASE_MARK = 'synthetic-case-mark-5e1b';
const STDERR_MARK = 'synthetic-stderr-mark-a07c';
const PREFLIGHT_MARK = 'synthetic-preflight-mark-c3d9';
const BRANCH_MARK = 'synthetic-branch-mark-77e2';
// 受入testはstderrにtasks-dirのpathも出す（作業領域に残す出力でpathを伏せることを確かめる）。
// badBranchName：branch.jsonは正しいJSONだが、gitの受け付けないbranch名（目印を含む）。試行の準備の例外になる（harnessErrorを隠す経路）。
// judgeBreak：初期コードに_hidden.mjsという名前のdirectoryを置く。判定で受入testを_hidden.mjsへ写すときに例外になる（judgeErrorを隠す経路）。
function writeTask(dir, id, {failInitial = false, brokenBranch = false, badBranchName = false, judgeBreak = false} = {}) {
  const d = path.join(dir, id);
  fs.mkdirSync(path.join(d, 'files', 'src'), {recursive: true});
  fs.mkdirSync(path.join(d, 'files', 'test'), {recursive: true});
  fs.writeFileSync(path.join(d, 'prompt.txt'), '合成の課題：answerが42を返すようにする。\n');
  fs.writeFileSync(path.join(d, 'files', 'src', 'answer.mjs'), 'export const answer = () => 0;\n');
  fs.writeFileSync(path.join(d, 'files', 'test', 'answer.test.mjs'), "import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {answer} from '../src/answer.mjs';\n" +
    `test('answer', () => { assert.equal(typeof answer, 'function');${failInitial ? ` assert.fail('${PREFLIGHT_MARK}');` : ''} });\n`);
  fs.writeFileSync(path.join(d, 'hidden.mjs'), "import {answer} from './src/answer.mjs';\n" +
    `console.log(JSON.stringify(answer() === 42 ? [] : ['${CASE_MARK}']));\nconsole.error(${JSON.stringify(`${STDERR_MARK} ${dir}`)});\n`);
  // branch.jsonがJSONでない課題は、試行の前に、課題IDだけを示して拒否する（JSON.parseの例外の文はfileの中身の一部を含み得る）。
  if (brokenBranch || badBranchName) {
    fs.mkdirSync(path.join(d, 'branch'));
    fs.writeFileSync(path.join(d, 'branch', 'note.txt'), 'x\n');
    fs.writeFileSync(path.join(d, 'branch.json'), brokenBranch ? `${BRANCH_MARK}\n` : JSON.stringify({name: `bad..${BRANCH_MARK}`, message: 'review target'}));
  }
  if (judgeBreak) {
    fs.mkdirSync(path.join(d, 'files', '_hidden.mjs'));
    fs.writeFileSync(path.join(d, 'files', '_hidden.mjs', 'keep.txt'), 'x\n');
  }
  return d;
}
// macOSの既定のように、大文字小文字・Unicodeの正規化（NFC・NFD）の違う名前で同じdirectoryを開けるか（platformでなく実際に確かめる）。
const sameDirByOtherName = (a, b) => { try { const [x, y] = [fs.statSync(a), fs.statSync(b)]; return x.ino === y.ino && x.dev === y.dev; } catch { return false; } };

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
    // 公開repositoryの中を、書き方を変えて指す：末尾の/、..を含む形、symlinkの親、repositoryの名前（rootの位置）の大文字小文字の違い（区別しないfile systemだけ）。
    const sep = path.sep;
    const linkParent = path.join(w, 'link-parent');
    fs.symlinkSync(BENCH_DIR, linkParent);
    const repoRoot = path.dirname(BENCH_DIR);
    const swapped = path.join(path.dirname(repoRoot), [...path.basename(repoRoot)].map(c => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''));
    const insideForms = [`${path.join(BENCH_DIR, 'tasks')}${sep}`, `${BENCH_DIR}${sep}..${sep}bench${sep}tasks`, path.join(linkParent, 'tasks'), repoRoot,
      ...(swapped !== repoRoot && sameDirByOtherName(swapped, repoRoot) ? [path.join(swapped, 'bench', 'tasks')] : [])];
    for (const p of insideForms) {
      const r = runBench(['standard', '--tasks-dir', p, '--tasks', 'T1']);
      assert.equal(r.status, 2, p);
      assert.match(r.stderr, /--tasks-dir はこのrepositoryの外に置く/, p);
    }
    // Unicodeの正規化の違い：このrepositoryのpathは英数字だけなので、かなを含む名前（NFC）のdirectoryへbenchのscriptを写し、そのrepositoryの中をNFDで書いて渡す。
    const kanaRepo = path.join(w, 'repo-が');
    fs.mkdirSync(path.join(kanaRepo, 'bench', 'tasks'), {recursive: true});
    for (const f of fs.readdirSync(BENCH_DIR).filter(f => f.endsWith('.mjs'))) fs.copyFileSync(path.join(BENCH_DIR, f), path.join(kanaRepo, 'bench', f));
    // benchのscriptは../src/（ASCの判定行の読み方等）も読むので、srcも写す（無いと起動の前にimportで落ち、拒否を確かめられない）。
    for (const directory of ['src', 'vendor']) fs.cpSync(path.join(path.dirname(BENCH_DIR), directory), path.join(kanaRepo, directory), {recursive: true});
    const nfdRepo = path.join(w, 'repo-が'.normalize('NFD'));
    if (sameDirByOtherName(nfdRepo, kanaRepo)) {
      const r = spawnBounded(process.execPath, [path.join(kanaRepo, 'bench', 'run.mjs'), 'standard', '--tasks-dir', path.join(nfdRepo, 'bench', 'tasks'), '--tasks', 'T1'], {encoding: 'utf8', env: {...process.env, ASC_NOTIFY: '0'}}, {stopped: removeStoppedWorkRoot});
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /--tasks-dir はこのrepositoryの外に置く/, 'NFDで書いたrepositoryの中');
    }
    for (const [args, re] of [
      [['quick', '--tasks-dir', tasks], /不明な引数: --tasks-dir/],
      [['premise', '--tasks-dir', tasks], /不明な引数: --tasks-dir/],
      // 空の値は無視せず拒否する（--tasks-dirを渡さない実行と区別する）。
      [['standard', '--tasks-dir', '', '--tasks', 'T1'], /--tasks-dir が空/],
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

test('run.mjs --tasks-dir: 形の違う・読めない課題は、試行の前に課題IDだけを示して拒否し、tasks-dirのpath・例外の文・課題の中身を出さない（#2183）', () => {
  const w = tempDir('asc-bench-external-shape-');
  const locked = [];
  try {
    const canLock = typeof process.getuid === 'function' && process.getuid() !== 0;
    const variant = (name, change) => { const dir = path.join(w, name); fs.mkdirSync(dir); change(writeTask(dir, 'U94'), dir); return dir; };
    const lock = p => { fs.chmodSync(p, 0o000); locked.push(p); };
    const cases = [
      ['files-file', d => { fs.rmSync(path.join(d, 'files'), {recursive: true}); fs.writeFileSync(path.join(d, 'files'), 'x\n'); }, /未公開課題 U94 の形が違う（filesはdirectory/],
      ['prompt-dir', d => { fs.rmSync(path.join(d, 'prompt.txt')); fs.mkdirSync(path.join(d, 'prompt.txt')); }, /未公開課題 U94 の形が違う（prompt\.txtは通常のfile/],
      ['hidden-dir', d => { fs.rmSync(path.join(d, 'hidden.mjs')); fs.mkdirSync(path.join(d, 'hidden.mjs')); }, /未公開課題 U94 の形が違う（hidden\.mjsは通常のfile/],
      ['hidden-link', d => { fs.rmSync(path.join(d, 'hidden.mjs')); fs.symlinkSync(path.join(d, 'prompt.txt'), path.join(d, 'hidden.mjs')); }, /未公開課題 U94 の形が違う（hidden\.mjsは通常のfile/],
      ['branch-broken', d => { fs.rmSync(d, {recursive: true}); writeTask(path.dirname(d), 'U94', {brokenBranch: true}); }, /未公開課題 U94 の branch\.json は name・message（文字列）を持つJSONにする/],
      ['files-link', d => { fs.symlinkSync(path.join(d, 'prompt.txt'), path.join(d, 'files', 'src', 'link.mjs')); }, /未公開課題 U94 の files\/・branch\/ に通常のfileとdirectory以外/],
      ...(canLock ? [
        ['file-unreadable', d => lock(path.join(d, 'files', 'src', 'answer.mjs')), /未公開課題 U94 を読めない/],
        ['dir-unreadable', d => lock(path.join(d, 'files', 'test')), /未公開課題 U94 を読めない/],
        ['tasks-dir-unreadable', (d, dir) => lock(dir), /--tasks-dir を読めない/],
      ] : []),
    ];
    for (const [name, change, re] of cases) {
      const dir = variant(name, change);
      const r = runBench(['standard', '--tasks-dir', dir, '--tasks', 'U94', '--no-asc', '--skip-claude']);
      const all = `${r.stdout}${r.stderr}`;
      assert.equal(r.status, 2, name);
      assert.match(r.stderr, re, `${name}: ${r.stderr}`);
      for (const s of [w, BRANCH_MARK, 'answer.mjs', 'link.mjs', 'ENOTDIR', 'EISDIR', 'EACCES', 'JSON at position', 'Unexpected token']) assert.equal(all.includes(s), false, `${name}: 出さない: ${s}`);
      assert.doesNotMatch(r.stderr, /作業領域:/, `試行の前に止める: ${name}`);
    }
  } finally {
    for (const p of locked) { try { fs.chmodSync(p, 0o755); } catch { /* 消す前に戻す */ } }
    fs.rmSync(w, {recursive: true, force: true});
  }
});

test('run.mjs --tasks-dir --skip-claude: 未公開課題の受入testの失敗の名前・出力・例外の文・tasks-dirのpathを結果に書かず、件数とhashを記録する（#2183）', {timeout: TEST_BOUND_MS}, () => {
  const w = tempDir('asc-bench-external-run-');
  let root = null;
  try {
    // tasks-dirの名前は英字とかな（NFC）。渡すときは、file systemが許せば大文字小文字とNFC・NFDを変え、..と末尾の/を足す。
    // 子の出力（受入testのstderr）はdiskの表記のpathを出すので、書いた形と違っても伏せることを確かめる。
    const tasks = path.join(w, 'private-tasks-が');
    fs.mkdirSync(tasks);
    writeTask(tasks, 'U99');
    writeTask(tasks, 'U98', {badBranchName: true});
    writeTask(tasks, 'U97', {judgeBreak: true});
    const other = path.join(w, 'PRIVATE-TASKS-が'.normalize('NFD'));
    const given = `${w}${path.sep}tmp${path.sep}..${path.sep}${path.basename(sameDirByOtherName(other, tasks) ? other : tasks)}${path.sep}`;
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const out = path.join(w, 'r.json');
    const r = runBench(['standard', '--tasks-dir', given, '--tasks', 'T1,U99,U98,U97', '--runs', '2', '--parallel', '4', '--no-asc', '--skip-claude', '--out', out], {env: {TMPDIR: tmp}});
    root = workRoot(r, {TMPDIR: tmp});
    assert.equal(r.status, 2, `U98の準備の例外・U97の判定の例外は測れない試行（終了値2）: ${r.stderr}`);
    const text = fs.readFileSync(out, 'utf8');
    const forms = [tasks, other, path.basename(tasks), path.basename(other), 'private-tasks', 'PRIVATE-TASKS'];
    for (const s of [CASE_MARK, STDERR_MARK, BRANCH_MARK, BRANCH_MARK.slice(0, 8), 'valid branch name', 'EISDIR', ...forms]) assert.equal(text.includes(s), false, `結果JSONに出さない: ${s}`);
    for (const s of forms) assert.equal(`${r.stdout}${r.stderr}`.includes(s), false, `標準出力・標準エラーに出さない: ${s}`);
    const res = JSON.parse(text);
    assert.deepEqual(res.conditions.external, {tasks: 3});
    assert.deepEqual(res.conditions.hashes.tasks.U99, benchHashes(BENCH_DIR, ['U99'], t => path.join(tasks, t)).tasks.U99, '課題IDとhashは固定課題と同じ形で記録する');
    assert.deepEqual(res.trials.map(t => t.task), ['T1', 'U97', 'U98', 'U99', 'T1', 'U97', 'U98', 'U99'], '固定課題の後に、未公開課題をIDの順に並べる');
    // 判定の例外（受入testを写せない）は、固定の文だけを残す。
    for (const t of res.trials.filter(t => t.task === 'U97')) {
      assert.equal(t.harnessError, null);
      assert.equal(t.judgeError, '判定の例外（未公開課題のため本文は作業領域の<試行>/error.txt）');
      assert.equal(t.pass, false);
    }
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
    for (const s of forms) assert.equal(hidden.includes(s), false, `作業領域の出力でもtasks-dirのpathを伏せる: ${s}`);
    assert.match(fs.readFileSync(path.join(root, 'U98-1', 'error.txt'), 'utf8'), new RegExp(`^harnessError: .*${BRANCH_MARK}`, 'm'));
    const judgeText = fs.readFileSync(path.join(root, 'U97-1', 'error.txt'), 'utf8');
    assert.match(judgeText, /^judgeError: .*<tasks-dir>/m, '判定の例外の本文は作業領域に、tasks-dirのpathを伏せて残る');
    for (const s of forms) assert.equal(judgeText.includes(s), false, `判定の例外の本文でもtasks-dirのpathを伏せる: ${s}`);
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

test('run.mjs --tasks-dir: 未公開課題の初期コードのnpm testが失敗する・初期コードを重ねられないときは、出力・例外の文を出さずに課題IDだけを示して終了値2で止める（#2183）', {timeout: TEST_BOUND_MS}, () => {
  const w = tempDir('asc-bench-external-preflight-');
  let root = null;
  try {
    const tasks = path.join(w, 'tasks');
    fs.mkdirSync(tasks);
    writeTask(tasks, 'U97', {failInitial: true});
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const r = runBench(['standard', '--tasks-dir', tasks, '--tasks', 'U97', '--runs', '2', '--no-asc', '--skip-claude', '--out', path.join(w, 'r.json')], {env: {TMPDIR: tmp}});
    root = workRoot(r, {TMPDIR: tmp});
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /初期コードでnpm testが失敗するため測らない/);
    assert.match(r.stderr, /U97: 未公開課題のため出力は出さない/);
    assert.equal(`${r.stdout}${r.stderr}`.includes(PREFLIGHT_MARK), false, 'testの出力を出さない');
    assert.equal(fs.existsSync(path.join(w, 'r.json')), false);
    removeWorkRoot(root);
    // 初期コードをfixtureに重ねられない（files/srcが通常fileで、fixtureのsrc/と種類が衝突する）ときも、例外の文（file名・path）を出さず課題IDだけを示す。
    const clash = path.join(w, 'clash');
    fs.mkdirSync(clash);
    const d = writeTask(clash, 'U93');
    fs.rmSync(path.join(d, 'files', 'src'), {recursive: true});
    fs.writeFileSync(path.join(d, 'files', 'src'), 'x\n');
    const c = runBench(['standard', '--tasks-dir', clash, '--tasks', 'U93', '--runs', '2', '--no-asc', '--skip-claude', '--out', path.join(w, 'c.json')], {env: {TMPDIR: tmp}});
    root = workRoot(c, {TMPDIR: tmp});
    assert.equal(c.status, 2, c.stderr);
    assert.match(c.stderr, /未公開課題 U93 の初期コード（files\/）をfixtureに重ねられない/);
    for (const s of [clash, 'files/src', 'ERR_FS_CP', '<tasks-dir>']) assert.equal(`${c.stdout}${c.stderr}`.includes(s), false, `出さない: ${s}`);
  } finally {
    removeWorkRoot(root);
    fs.rmSync(w, {recursive: true, force: true});
  }
});

// 課題の中身のどこに置いた文字列も結果に出ないことを確かめる、目印を各所に置いた合成の課題（hashと偶然一致しないよう16進でない文字を含む）。
// branch.jsonは正しい形で、gitの受け付けるbranch名にする（判定でそのbranchを選ぶ経路を通す）。
const MARK = 'zqvmark';
function writeMarkedTask(dir, id, branchText, {branchAnswers = false} = {}) {
  const d = writeTask(dir, id);
  fs.writeFileSync(path.join(d, 'prompt.txt'), `${MARK}-prompt：answerが42を返すようにする。\n`);
  fs.writeFileSync(path.join(d, 'files', 'src', `${MARK}-filesname.mjs`), `// ${MARK}-filescontent\nexport const x = 1;\n`);
  fs.writeFileSync(path.join(d, 'hidden.mjs'), "import {answer} from './src/answer.mjs';\n" +
    `console.log(JSON.stringify(answer() === 42 ? [] : ['${MARK}-hiddencase']));\nconsole.log('${MARK}-hiddenout');\nconsole.error('${MARK}-hiddenerr');\n`);
  fs.mkdirSync(path.join(d, 'branch', 'docs'), {recursive: true});
  fs.writeFileSync(path.join(d, 'branch', 'docs', `${MARK}-branchfile.txt`), `${MARK}-branchcontent ${branchText}\n`);
  // branchAnswers：branchの側だけで受入testが通る（mainを判定すれば落ちる）。どちらのtreeを判定したかを結果で見分ける。
  if (branchAnswers) {
    fs.mkdirSync(path.join(d, 'branch', 'src'), {recursive: true});
    fs.writeFileSync(path.join(d, 'branch', 'src', 'answer.mjs'), 'export const answer = () => 42;\n');
  }
  fs.writeFileSync(path.join(d, 'branch.json'), JSON.stringify({name: `feature/${MARK}-branchname`, message: `${MARK}-branchmsg`}));
  return d;
}

test('run.mjs --tasks-dir --skip-claude: 課題の各所（branch名・commit message・files/とbranch/のfile名と中身・指示・受入testのcase名と出力）の文字列を、結果JSON・標準出力・標準エラー・--againstの比較に出さず、branch/だけを変えた課題を比較で食い違いとして示す（#2183 外部レビュー）', {timeout: TEST_BOUND_MS}, () => {
  const w = tempDir('asc-bench-external-marks-');
  const roots = [];
  try {
    const tasks = path.join(w, 'tasks');
    fs.mkdirSync(tasks);
    const d = writeMarkedTask(tasks, 'U91', 'first');
    // U92はbranchの側だけで受入testが通る。mainを判定していれば、U91と同じく落ちる。
    writeMarkedTask(tasks, 'U92', 'first', {branchAnswers: true});
    const tmp = path.join(w, 'tmp');
    fs.mkdirSync(tmp);
    const first = path.join(w, 'first.json'), second = path.join(w, 'second.json');
    const args = ['standard', '--tasks-dir', tasks, '--tasks', 'U91,U92', '--runs', '2', '--no-asc', '--skip-claude'];
    const a = runBench([...args, '--out', first], {env: {TMPDIR: tmp}});
    roots.push(workRoot(a, {TMPDIR: tmp}));
    // branch/の中だけを変える（prompt.txt・files/・hidden.mjs・branch.jsonは同じ）。
    fs.writeFileSync(path.join(d, 'branch', 'docs', `${MARK}-branchfile.txt`), `${MARK}-branchcontent second\n`);
    const b = runBench([...args, '--against', first, '--out', second], {env: {TMPDIR: tmp}});
    roots.push(workRoot(b, {TMPDIR: tmp}));
    for (const [name, r, out] of [['1回目', a, first], ['2回目（--against）', b, second]]) {
      assert.equal(r.status, 1, `${name}: 受入test不合格（測れた試行）: ${r.stderr}`);
      const all = `${fs.readFileSync(out, 'utf8')}\n${r.stdout}\n${r.stderr}`;
      assert.equal(all.includes(MARK), false, `${name}: 課題の中身の文字列を出さない: ${all.split('\n').filter(l => l.includes(MARK)).slice(0, 3).join(' / ')}`);
      const res = JSON.parse(fs.readFileSync(out, 'utf8'));
      for (const t of res.trials) {
        assert.equal(t.ref, null, `${name}: 未公開課題の判定したbranchの名前を結果に書かない`);
        assert.deepEqual([t.failureCount, t.harnessError, t.judgeError], [t.task === 'U92' ? 0 : 1, null, null], `${name} ${t.task}: 判定はbranchを選んで行う（U92はbranchの側だけで通る）`);
      }
    }
    // 比較は保存した固定課題の基準値（baselines/standard/）とも行われるので、--againstの結果（名前はfile名）を選ぶ。
    const cmp = JSON.parse(fs.readFileSync(second, 'utf8')).comparisons.filter(c => c.name === 'first');
    assert.equal(cmp.length, 1);
    const fields = cmp[0].mismatches.map(m => m.field);
    assert.ok(fields.includes('hashes.tasks.U91.branch'), `branch/の違いを比較の食い違いとして示す: ${fields.join(',')}`);
    for (const k of ['prompt', 'files', 'hidden', 'branchMeta']) assert.equal(fields.includes(`hashes.tasks.U91.${k}`), false, `変えていない${k}は一致する`);
    assert.match(b.stdout, /- hashes\.tasks\.U91\.branch: /);
  } finally {
    for (const root of roots) removeWorkRoot(root);
    fs.rmSync(w, {recursive: true, force: true});
  }
});

test('run.mjs --tasks-dir: 試行が指示から付けた名前で一時領域に作ったfileの名前を、並列の固定課題の試行の記録を含めて結果・警告に出さず、作業領域に残す（#2183 外部レビュー）', {timeout: TEST_BOUND_MS}, () => {
  const w = tempDir('asc-bench-external-tmpname-');
  let root = null, root2 = null;
  try {
    const tasks = path.join(w, 'tasks'), fakeBin = path.join(w, 'fakebin'), tmp = path.join(w, 'tmp'), out = path.join(w, 'r.json');
    for (const x of [tasks, fakeBin, tmp]) fs.mkdirSync(x);
    writeMarkedTask(tasks, 'U91', 'first');
    // 偽のclaude：未公開課題の指示（目印を含む）を受けたら、指示から取った名前のfileを一時領域へすぐ作る。
    // 固定課題（T1）の試行は、並列で動くU91がそのfileを作るまで待って終わる（U91の作った名前が、T1の試行の監視の窓に必ず入る。待つのはWAIT_BOUND_MSまで）。
    // #2449: 作ること自体が測る対象（一時領域に現れる名前）で、中身は読まないので、renameせずに直接作る。U91のpidはT1から分からないので、相手の終了は見ない。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const fs = require('fs'), path = require('path');
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const prompt = process.argv[process.argv.indexOf('-p') + 1] ?? '';
const m = /(${MARK}-[a-z]+)/.exec(prompt);
const made = path.join(${JSON.stringify(fs.realpathSync(tmp))}, 'asc77-${MARK}-prompt');
if (m) fs.writeFileSync(made, 'x');
else ${waitSource({until: 'fs.existsSync(made)', what: 'U91の試行が一時領域にfileを作る'})};
console.log('done');
`, {mode: 0o755});
    const r = runBench(['standard', '--tasks-dir', tasks, '--tasks', 'T1,U91', '--runs', '2', '--parallel', '2', '--no-asc', '--out', out],
      {env: {PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp}});
    root = workRoot(r, {PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp});
    assert.equal(r.status, 1, `受入test不合格（測れた試行）: ${r.stderr}`);
    assert.ok(fs.existsSync(path.join(tmp, `asc77-${MARK}-prompt`)), '偽のclaudeが指示から取った名前のfileを作った');
    const all = `${fs.readFileSync(out, 'utf8')}\n${r.stdout}\n${r.stderr}`;
    assert.equal(all.includes(MARK), false, `指示から付けた名前を出さない: ${all.split('\n').filter(l => l.includes(MARK)).slice(0, 3).join(' / ')}`);
    const res = JSON.parse(fs.readFileSync(out, 'utf8'));
    const hidden = '<未公開課題のため名前は作業領域の<試行>/tmp-created.txt>';
    for (const id of ['U91-1', 'T1-1']) {
      const t = res.trials.find(x => `${x.task}-${x.run}` === id);
      assert.ok(t.tmpCreated.length > 0 && t.tmpCreated.every(x => x === hidden), `${id}: 件数だけを残す: ${JSON.stringify(t.tmpCreated)}`);
      assert.match(fs.readFileSync(path.join(root, id, 'tmp-created.txt'), 'utf8'), new RegExp(`asc77-${MARK}-prompt`), `${id}: 名前は作業領域に残す`);
    }
    assert.ok(res.tmpWarnings.some(x => x.includes(hidden)), res.tmpWarnings.join('\n'));
    // 同じ一時領域で続けて測る（READMEの2段の手順）。1回目の試行が残した名前は「前の実行の残り」の警告に入るが、名前は出さず件数だけにする。
    const out2 = path.join(w, 'r2.json');
    const r2 = runBench(['standard', '--tasks-dir', tasks, '--tasks', 'T1,U91', '--runs', '2', '--parallel', '2', '--no-asc', '--out', out2],
      {env: {PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp}});
    root2 = workRoot(r2, {PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp});
    assert.equal(r2.status, 1, `2回目も測れた試行: ${r2.stderr}`);
    const all2 = `${fs.readFileSync(out2, 'utf8')}\n${r2.stdout}\n${r2.stderr}`;
    assert.equal(all2.includes(MARK), false, `前の実行の残りの名前を出さない: ${all2.split('\n').filter(l => l.includes(MARK)).slice(0, 3).join(' / ')}`);
    const leftHidden = '<未公開課題のため名前は作業領域のtmp-leftovers.txt>';
    const left = JSON.parse(fs.readFileSync(out2, 'utf8')).tmpWarnings.filter(x => x.includes(leftHidden));
    assert.equal(left.length, 1, '前の実行の残りの警告は件数と固定の文で残す');
    assert.match(left[0], /固定pathが\d+件ある/);
    assert.ok(r2.stderr.includes(leftHidden) && r2.stdout.includes(leftHidden), '標準出力・標準エラーにも固定の文で出す');
    assert.match(fs.readFileSync(path.join(root2, 'tmp-leftovers.txt'), 'utf8'), new RegExp(`asc77-${MARK}-prompt`), '名前は作業領域に残す');
  } finally {
    removeWorkRoot(root2);
    removeWorkRoot(root);
    fs.rmSync(w, {recursive: true, force: true});
  }
});

test('compareStandardConditions: どちらかの結果に課題のbranch・branchMetaのhashがあれば比べ、両方に無い課題は従来どおり（#2183 外部レビュー）', () => {
  const cond = taskHashes => ({benchmark: 'standard', runs: 3, model: 'sonnet', modelsObserved: ['m'], claudeVersion: '1', permissionMode: 'bypassPermissions', settingSources: 'project',
    budgetUsdPerTrial: 1, timeoutSec: 600, parallel: 4, os: {platform: 'darwin', arch: 'arm64'}, node: 'v24.0.0', skipClaude: false, isolatedConfig: false,
    hashes: {fixture: 'fx', tasks: taskHashes}});
  const base = {prompt: 'p', files: 'f', hidden: 'h'};
  const withBranch = {...base, branch: 'b1', branchMeta: 'm1'};
  const fields = (x, y) => compareStandardConditions(cond(x), cond(y)).map(m => m.field);
  assert.deepEqual(fields({T1: base}, {T1: base}), [], '両方にbranchが無い課題は従来どおり一致');
  assert.deepEqual(fields({U91: withBranch}, {U91: withBranch}), []);
  assert.deepEqual(fields({U91: withBranch}, {U91: {...withBranch, branch: 'b2'}}), ['hashes.tasks.U91.branch']);
  assert.deepEqual(fields({U91: withBranch}, {U91: {...withBranch, branchMeta: 'm2'}}), ['hashes.tasks.U91.branchMeta']);
  assert.deepEqual(fields({U91: base}, {U91: withBranch}).sort(), ['hashes.tasks.U91.branch', 'hashes.tasks.U91.branchMeta'], '一方にだけあれば食い違い');
  // 保存した基準値（branchを持つ課題を含まない）は、自分自身と比べて従来どおり一致する。
  for (const f of ['asc.json', 'no-asc.json']) {
    const saved = JSON.parse(fs.readFileSync(path.join(BENCH_DIR, 'baselines', 'standard', f), 'utf8'));
    assert.deepEqual(compareStandardConditions(saved.conditions, saved.conditions), [], f);
  }
});

test('benchHashes: 課題のdirectoryを渡さなければ従来どおりbench/tasks/<課題>のhashで、保存した基準値のhashと一致する（#2183）', () => {
  const saved = JSON.parse(fs.readFileSync(path.join(BENCH_DIR, 'baselines', 'standard', 'no-asc.json'), 'utf8'));
  assert.deepEqual(benchHashes(BENCH_DIR, ['T1']).tasks.T1, saved.conditions.hashes.tasks.T1);
  assert.deepEqual(benchHashes(BENCH_DIR, ['T1', 'T3']), benchHashes(BENCH_DIR, ['T1', 'T3'], t => path.join(BENCH_DIR, 'tasks', t)));
});
