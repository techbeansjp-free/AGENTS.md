import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {spawnBounded, TEST_BOUND_MS} from './helpers/load-bounds.mjs';
import {removeStoppedWorkRoot, removeWorkRoot, runWorkRootOf} from './helpers/bench-work-root.mjs';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {REDACTED_TOKEN, ascSubcommands, renderTranscriptSummary, saveTranscripts, secretForms, summarizeTranscript, summarizeTranscriptDir, tokenValues, withDashForms} from '../bench/transcripts.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'bench-transcripts');
const BENCH_DIR = path.join(HERE, '..', 'bench');
// tokenの形の文字列は実行時に作る（fileに固定の値を置かない）。
const fakeToken = () => ['sk', 'ant', 'oat01', 'Xy9'.repeat(14)].join('-');

// fixtureを設定directoryのprojects/として置き、@@ROOT@@・@@ROOTDASH@@（projectのdirectory名の形）・@@CONFIG@@・@@TOKEN@@を実際の値へ置き換える。
function placeFixture(configDir, root, token) {
  for (const rel of fs.readdirSync(FIXTURE, {recursive: true})) {
    const from = path.join(FIXTURE, rel), to = path.join(configDir, 'projects', rel);
    if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to, {recursive: true}); continue; }
    fs.mkdirSync(path.dirname(to), {recursive: true});
    fs.writeFileSync(to, fs.readFileSync(from, 'utf8').replaceAll('@@ROOTDASH@@', root.replace(/[^A-Za-z0-9]/g, '-')).replaceAll('@@ROOT@@', root).replaceAll('@@CONFIG@@', configDir).replaceAll('@@TOKEN@@', token));
  }
}

test('summarizeTranscript: tool呼出しを名前ごとに、Readの対象と量、Glob/Grep、ASCのCLIのsubcommandを数え、同じtool_useと壊れた行を重ねて数えない（#2258）', () => {
  const s = summarizeTranscript(fs.readFileSync(path.join(FIXTURE, 'proj-parent', 's-parent.jsonl'), 'utf8'));
  assert.equal(s.sessionId, 's-parent');
  assert.equal(s.assistantTurns, 6);
  assert.deepEqual(s.toolCalls, {Read: 1, Glob: 1, Grep: 1, Bash: 2, Agent: 1});
  assert.deepEqual(s.reads, [{path: '@@ROOT@@/repo/src/a.js', bytes: 6, fileBytes: 4}]);
  assert.equal(s.readBytes, 6);
  assert.deepEqual([s.glob, s.grep], [1, 1]);
  assert.deepEqual(s.ascCli, {calls: 3, subcommands: {start: 2, 'host-session': 1}});
  assert.equal(s.unparsedLines, 1);
  const sub = summarizeTranscript(fs.readFileSync(path.join(FIXTURE, 'proj-parent', 's-parent', 'subagents', 'agent-abc.jsonl'), 'utf8'));
  assert.equal(sub.agentId, 'abc');
  assert.deepEqual(sub.reads, [{path: '@@ROOT@@/repo/src/b.js', offset: 10, limit: 5, bytes: 8, fileBytes: null}]);
});

test('summarizeTranscript: hookの追加文脈を記録から件数・UTF-8 byte数だけ集計し、欠測を0Bにしない（#2224）', () => {
  const attachment = (uuid, content) => ({type: 'attachment', uuid, attachment: {type: 'hook_additional_context', content}});
  const first = attachment('u1', ['合成', 'sample']);
  const summary = summarizeTranscript([
    first,
    first, // 同じ記録の再出現
    attachment('u2', ['合成', 'sample']), // 同じ本文が別の記録に現れた場合も数える
    attachment('u3', ''),
    attachment('u4', undefined),
    attachment('u5', ['measurable', {}]),
    {type: 'attachment', attachment: {type: 'hook_cancelled'}},
  ].map(x => JSON.stringify(x)).join('\n'));
  assert.deepEqual(summary.hookContext, {observedRecords: 5, measuredRecords: 3, bytes: 24});
  assert.equal(JSON.stringify(summary).includes('sample'), false, '追加文脈の本文を出力しない');
  assert.deepEqual(summarizeTranscript('learnt nothing').hookContext, {observedRecords: 0, measuredRecords: 0, bytes: null});
  assert.deepEqual(summarizeTranscript(JSON.stringify(attachment('u', undefined))).hookContext, {observedRecords: 1, measuredRecords: 0, bytes: null});
  const withoutUuid = JSON.stringify(attachment(undefined, '合成'));
  assert.deepEqual(summarizeTranscript(`${withoutUuid}\n${withoutUuid}`).hookContext, {observedRecords: 2, measuredRecords: 2, bytes: 12});
  assert.match(renderTranscriptSummary([{file: 's.jsonl', kind: 'session', ...summary}]), /hook追加文脈: 記録5件・量を計測3件 24B/);
});

test('ascSubcommands: nodeでの起動・直接実行・引用したpath・1つのcommandの複数の起動を数え、名前が出るだけのものは数えない（#2258）', () => {
  assert.deepEqual(ascSubcommands('node bin/asc-v05.mjs start /x --path a'), ['start']);
  assert.deepEqual(ascSubcommands('cd x && node "/p q/bin/asc-v05.mjs" review-run a; node ../../bin/asc-v05.mjs host-session claude'), ['review-run', 'host-session']);
  assert.deepEqual(ascSubcommands('ASC_NOTIFY=0 node --no-warnings bin/asc-v05.mjs risk-check . | head'), ['risk-check']);
  assert.deepEqual(ascSubcommands('./bin/asc-v05.mjs status'), ['status']);
  assert.deepEqual(ascSubcommands('echo $(node bin/asc-v05.mjs worktree-list x)'), ['worktree-list']);
  assert.deepEqual(ascSubcommands('env X=1 node bin/asc-v05.mjs start .'), ['start']);
  assert.deepEqual(ascSubcommands('timeout 60 node bin/asc-v05.mjs status'), ['status']);
  assert.deepEqual(ascSubcommands('bash -c "node bin/asc-v05.mjs risk-check ."'), ['risk-check']);
  assert.deepEqual(ascSubcommands("cat <<'EOF' > f\nnode bin/asc-v05.mjs start .\nEOF\nnode bin/asc-v05.mjs finish x"), ['finish'], 'heredocの本文は数えない');
  for (const c of ['grep -n asc-v05.mjs docs', 'cat bin/asc-v05.mjs', 'node bin/asc-v05.mjs', 'ls']) assert.deepEqual(ascSubcommands(c), [], c);
});

test('summarizeTranscript: 1行に複数のtool_resultがあれば、toolUseResultのfileの量をどのReadにも当てない（#2258）', () => {
  const line = o => JSON.stringify(o);
  const s = summarizeTranscript([
    line({type: 'assistant', message: {id: 'm', content: [{type: 'tool_use', id: 'a', name: 'Read', input: {file_path: '/a'}}, {type: 'tool_use', id: 'b', name: 'Read', input: {file_path: '/b'}}]}}),
    line({type: 'user', toolUseResult: {file: {content: 'xyz'}}, message: {content: [{type: 'tool_result', tool_use_id: 'a', content: 'aa'}, {type: 'tool_result', tool_use_id: 'b', content: 'bbb'}]}}),
  ].join('\n'));
  assert.deepEqual(s.reads, [{path: '/a', bytes: 2, fileBytes: null}, {path: '/b', bytes: 3, fileBytes: null}]);
});

test('secretForms・withDashForms: 秘密は生の値とJSONのescapeの形を長い順に、pathは-の形も伏せる（#2258）', () => {
  assert.deepEqual(secretForms(['ab"c', 'ab"c-long', '']), ['ab\\"c-long', 'ab"c-long', 'ab\\"c', 'ab"c']);
  assert.deepEqual(withDashForms([['/x/y.z', '<root>'], ['secret-value', '<redacted>']]), [['/x/y.z', '<root>'], ['secret-value', '<redacted>'], ['-x-y-z', '<root>']]);
});

test('tokenValues: CLAUDE_CODE_OAUTH_TOKENと秘密の名前の環境変数の値を返し、無ければ空（#2258）', () => {
  const t = fakeToken();
  assert.deepEqual(tokenValues({CLAUDE_CODE_OAUTH_TOKEN: t, PATH: '/bin'}), [t]);
  assert.deepEqual(tokenValues({PATH: '/bin'}), []);
});

test('saveTranscripts: 親・子session・サブエージェントのjsonlを写し、projectのdirectory名を落とし、tokenを[REDACTED-TOKEN]へ、pathを伏せ字にする（#2258）', () => {
  const d = tempDir('bench-transcripts-');
  try {
    const token = fakeToken(), config = path.join(d, 'config'), dest = path.join(d, 'out', 'transcripts');
    placeFixture(config, d, token);
    fs.writeFileSync(path.join(config, '.credentials.json'), JSON.stringify({claudeAiOauth: {accessToken: token}}));
    fs.writeFileSync(path.join(config, 'projects', 'proj-child', 'note.txt'), token);
    const r = saveTranscripts(config, dest, {masks: [[d, '<root>']], tokens: [token]});
    assert.deepEqual(r.files.sort(), ['s-child.jsonl', 's-parent.jsonl', 's-parent/subagents/agent-abc.jsonl']);
    assert.deepEqual([r.tokenReplaced, r.tokenResidual, r.errors], [1, 0, []]);
    const saved = fs.readdirSync(dest, {recursive: true}).map(f => path.join(dest, f)).filter(f => fs.statSync(f).isFile());
    assert.equal(saved.length, 3, 'jsonlだけを写す（認証file・他のfileは写さない）');
    const all = saved.map(f => fs.readFileSync(f, 'utf8')).join('\n');
    assert.equal(all.includes(token), false, 'tokenの照合で0件');
    assert.equal(all.includes(d), false, '作業領域のpathを伏せる');
    assert.ok(all.includes(REDACTED_TOKEN));
    assert.ok(all.includes('<root>/repo/src/a.js'));
    assert.equal(all.includes(d.replace(/[^A-Za-z0-9]/g, '-')), false, 'projectのdirectory名の形（-でつないだpath）も伏せる');
    const rows = summarizeTranscriptDir(dest);
    assert.deepEqual(rows.map(x => [x.file, x.kind, x.sessionId]), [['s-child.jsonl', 'session', 's-child'], ['s-parent.jsonl', 'session', 's-parent'], ['s-parent/subagents/agent-abc.jsonl', 'subagent', 's-parent']]);
    assert.match(renderTranscriptSummary(rows), /ASCのCLI: 3回（start 2、host-session 1）/);
    // 集計のCLIは、表示にtokenを含まない
    const cli = spawnSync(process.execPath, [path.join(BENCH_DIR, 'transcripts.mjs'), dest, '--json'], {encoding: 'utf8'});
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).length, 3);
    assert.equal(cli.stdout.includes(token), false);
    // JSONのescapeされた形の秘密も置き換える
    const q = path.join(d, 'cq'), qd = path.join(d, 'outq');
    fs.mkdirSync(path.join(q, 'projects', 'p'), {recursive: true});
    const quoted = 'pw"' + 'Q7'.repeat(8);
    fs.writeFileSync(path.join(q, 'projects', 'p', 's.jsonl'), JSON.stringify({x: quoted}) + '\n');
    const rq = saveTranscripts(q, qd, {tokens: [quoted]});
    assert.deepEqual([rq.tokenReplaced, rq.files], [1, ['s.jsonl']]);
    assert.equal(fs.readFileSync(path.join(qd, 's.jsonl'), 'utf8').includes(JSON.stringify(quoted).slice(1, -1)), false);
    assert.deepEqual(saveTranscripts(path.join(d, 'none'), dest), {dir: dest, files: [], tokenReplaced: 0, tokenResidual: 0, errors: []}, 'projects/が無ければ何も写さない');
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('saveTranscripts: 書いた後にtokenが残れば、そのfileを消して失敗として返す（内容をエラー文へ入れない）（#2258）', () => {
  const d = tempDir('bench-transcripts-residual-');
  try {
    const token = fakeToken(), config = path.join(d, 'config'), dest = path.join(d, 'out');
    fs.mkdirSync(path.join(config, 'projects', 'p'), {recursive: true});
    fs.writeFileSync(path.join(config, 'projects', 'p', 's.jsonl'), '{"m":"PLACEHOLDER"}\n');
    // pathの伏せ字がtokenを書き戻す（置換の後に入る）場合を作る
    const r = saveTranscripts(config, dest, {masks: [['PLACEHOLDER', token]], tokens: [token]});
    assert.deepEqual([r.files, r.tokenReplaced, r.tokenResidual], [[], 0, 1]);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors.join('').includes(token), false);
    assert.equal(fs.existsSync(path.join(dest, 's.jsonl')), false, '消す');
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('saveTranscripts: projects/自体のsymlinkと、配下のsymlinkのjsonlは辿らない（#2258）', {skip: process.platform === 'win32'}, () => {
  const d = tempDir('bench-transcripts-link-');
  try {
    const other = path.join(d, 'other'), config = path.join(d, 'config'), config2 = path.join(d, 'config2'), dest = path.join(d, 'out');
    fs.mkdirSync(path.join(other, 'p'), {recursive: true});
    fs.writeFileSync(path.join(other, 'p', 'x.jsonl'), '{}\n');
    fs.mkdirSync(config);
    fs.symlinkSync(other, path.join(config, 'projects'));
    const r = saveTranscripts(config, dest);
    assert.deepEqual([r.files, r.errors.length], [[], 1]);
    fs.mkdirSync(path.join(config2, 'projects', 'p'), {recursive: true});
    fs.symlinkSync(path.join(other, 'p', 'x.jsonl'), path.join(config2, 'projects', 'p', 'y.jsonl'));
    fs.symlinkSync(path.join(other, 'p'), path.join(config2, 'projects', 'q'));
    assert.deepEqual(saveTranscripts(config2, dest).files, []);
    assert.equal(fs.existsSync(dest), false);
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs: --no-transcriptsは--isolated-configなしでは使えない（#2258）', () => {
  const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'quick', '--no-asc', '--no-transcripts', '--skip-claude'], {encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--no-transcripts は --isolated-config と使う/);
});

for (const off of [false, true]) {
test(off ? 'run.mjs --isolated-config --no-transcripts: transcriptを写さず、結果にも記録しない（#2258）'
  : 'run.mjs --isolated-config: 設定directoryを消す前に、試行のtranscriptを結果dirへ写し、tokenを残さず、結果に記録する（#2258）', {timeout: TEST_BOUND_MS}, () => {
  const d = tempDir('bench-transcripts-run-');
  try {
    const fakeBin = path.join(d, 'fakebin'), tmp = path.join(d, 'tmp'), out = path.join(d, 'result.json');
    for (const x of [fakeBin, tmp]) fs.mkdirSync(x);
    const token = fakeToken();
    // 偽のclaude：Claude Codeと同じ配置（projects/<cwdの名前>/<session>.jsonl とサブエージェント）に、cwdとtokenを含む記録を書く。
    fs.writeFileSync(path.join(fakeBin, 'claude'), `#!${process.execPath}
const fs = require('fs'), path = require('path');
if (process.argv[2] === '--version') { console.log('fake 0.0.0'); process.exit(0); }
const p = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', process.cwd().replace(/[^A-Za-z0-9]/g, '-'));
fs.mkdirSync(path.join(p, 'sid', 'subagents'), {recursive: true});
const line = (id, name, input) => JSON.stringify({type: 'assistant', sessionId: 'sid', cwd: process.cwd(), message: {id, content: [{type: 'tool_use', id: 'u' + id, name, input}]}});
fs.writeFileSync(path.join(p, 'sid.jsonl'), line('1', 'Read', {file_path: path.join(process.cwd(), 'src', 'a.js')}) + '\\n' + JSON.stringify({type: 'user', note: 'k=' + process.env.CLAUDE_CODE_OAUTH_TOKEN}) + '\\n');
fs.writeFileSync(path.join(p, 'sid', 'subagents', 'agent-x.jsonl'), line('2', 'Glob', {pattern: '*'}) + '\\n');
`, {mode: 0o755});
    const env = {...process.env, PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`, TMPDIR: tmp, ASC_NOTIFY: '0', CLAUDE_CODE_OAUTH_TOKEN: token};
    const r = spawnBounded(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--isolated-config', ...(off ? ['--no-transcripts'] : []), '--out', out], {env, encoding: 'utf8'}, {stopped: removeStoppedWorkRoot});
    assert.equal(r.status, 1, `受入testに落ちて終了値1（測れた）: ${r.stderr.replaceAll(token, '<t>')}`);
    assert.equal(`${r.stdout}${r.stderr}`.includes(token), false, 'tokenを表示しない');
    const root = runWorkRootOf(r, {env});
    assert.ok(root, `作業領域を読めない: ${r.stderr.replaceAll(token, '<t>')}`);
    try {
      const result = JSON.parse(fs.readFileSync(out, 'utf8'));
      for (const t of result.trials) {
        if (off) {
          assert.equal('transcripts' in t, false);
          assert.equal(fs.existsSync(path.join(root, `${t.task}-${t.run}`, 'transcripts')), false);
          assert.ok(!fs.existsSync(path.join(root, `${t.task}-${t.run}`, 'config')), '設定directoryは消す');
          continue;
        }
        assert.deepEqual(t.transcripts, {dir: `<root>/${t.task}-${t.run}/transcripts`, files: 2, tokenReplaced: 1, tokenResidual: 0, errors: []});
        const dir = path.join(root, `${t.task}-${t.run}`, 'transcripts');
        assert.ok(!fs.existsSync(path.join(root, `${t.task}-${t.run}`, 'config')), '設定directoryは消す');
        const rows = summarizeTranscriptDir(dir);
        assert.deepEqual(rows.map(x => [x.file, x.kind, Object.keys(x.toolCalls)]), [['sid.jsonl', 'session', ['Read']], ['sid/subagents/agent-x.jsonl', 'subagent', ['Glob']]]);
        assert.equal(rows[0].reads[0].path, `<root>/${t.task}-${t.run}/repo/src/a.js`);
        const text = ['sid.jsonl', 'sid/subagents/agent-x.jsonl'].map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
        assert.equal(text.includes(token), false, 'tokenの照合で0件');
        assert.ok(text.includes(REDACTED_TOKEN));
      }
    } finally {
      removeWorkRoot(root);
    }
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});
}
