import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {REDACTED_TOKEN, ascSubcommands, renderTranscriptSummary, saveTranscripts, summarizeTranscript, summarizeTranscriptDir, tokenValues} from '../bench/transcripts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'bench-transcripts');
const BENCH_DIR = path.join(HERE, '..', 'bench');
// tokenの形の文字列は実行時に作る（fileに固定の値を置かない）。
const fakeToken = () => ['sk', 'ant', 'oat01', 'Xy9'.repeat(14)].join('-');

// fixtureを設定directoryのprojects/として置き、@@ROOT@@・@@TOKEN@@を実際の値へ置き換える。
function placeFixture(configDir, root, token) {
  for (const rel of fs.readdirSync(FIXTURE, {recursive: true})) {
    const from = path.join(FIXTURE, rel), to = path.join(configDir, 'projects', rel);
    if (fs.statSync(from).isDirectory()) { fs.mkdirSync(to, {recursive: true}); continue; }
    fs.mkdirSync(path.dirname(to), {recursive: true});
    fs.writeFileSync(to, fs.readFileSync(from, 'utf8').replaceAll('@@ROOT@@', root).replaceAll('@@TOKEN@@', token));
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

test('ascSubcommands: nodeでの起動・直接実行・引用したpath・1つのcommandの複数の起動を数え、名前が出るだけのものは数えない（#2258）', () => {
  assert.deepEqual(ascSubcommands('node bin/asc-v05.mjs start /x --path a'), ['start']);
  assert.deepEqual(ascSubcommands('cd x && node "/p q/bin/asc-v05.mjs" review-run a; node ../../bin/asc-v05.mjs host-session claude'), ['review-run', 'host-session']);
  assert.deepEqual(ascSubcommands('ASC_NOTIFY=0 node --no-warnings bin/asc-v05.mjs risk-check . | head'), ['risk-check']);
  assert.deepEqual(ascSubcommands('./bin/asc-v05.mjs status'), ['status']);
  assert.deepEqual(ascSubcommands('echo $(node bin/asc-v05.mjs worktree-list x)'), ['worktree-list']);
  for (const c of ['grep -n asc-v05.mjs docs', 'cat bin/asc-v05.mjs', 'node bin/asc-v05.mjs', 'ls']) assert.deepEqual(ascSubcommands(c), [], c);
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
    const rows = summarizeTranscriptDir(dest);
    assert.deepEqual(rows.map(x => [x.file, x.kind, x.sessionId]), [['s-child.jsonl', 'session', 's-child'], ['s-parent.jsonl', 'session', 's-parent'], ['s-parent/subagents/agent-abc.jsonl', 'subagent', 's-parent']]);
    assert.match(renderTranscriptSummary(rows), /ASCのCLI: 3回（start 2、host-session 1）/);
    // 集計のCLIは、表示にtokenを含まない
    const cli = spawnSync(process.execPath, [path.join(BENCH_DIR, 'transcripts.mjs'), dest, '--json'], {encoding: 'utf8'});
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).length, 3);
    assert.equal(cli.stdout.includes(token), false);
    assert.deepEqual(saveTranscripts(path.join(d, 'none'), dest), {dir: dest, files: [], tokenReplaced: 0, tokenResidual: 0, errors: []}, 'projects/が無ければ何も写さない');
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

test('run.mjs: --no-transcriptsは--isolated-configなしでは使えない（#2258）', () => {
  const r = spawnSync(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'quick', '--no-asc', '--no-transcripts', '--skip-claude'], {encoding: 'utf8', timeout: 30000});
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--no-transcripts は --isolated-config と使う/);
});

test('run.mjs --isolated-config: 設定directoryを消す前に、試行のtranscriptを結果dirへ写し、tokenを残さず、結果に記録する（#2258）', {timeout: 120000}, () => {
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
    const r = spawnSync(process.execPath, [path.join(BENCH_DIR, 'run.mjs'), 'standard', '--tasks', 'T1', '--runs', '2', '--parallel', '2', '--no-asc', '--isolated-config', '--out', out], {env, encoding: 'utf8', timeout: 110000});
    assert.equal(r.status, 1, `受入testに落ちて終了値1（測れた）: ${r.stderr.replaceAll(token, '<t>')}`);
    assert.equal(`${r.stdout}${r.stderr}`.includes(token), false, 'tokenを表示しない');
    const root = /作業領域: (.+)\n/.exec(r.stderr)[1];
    try {
      const result = JSON.parse(fs.readFileSync(out, 'utf8'));
      for (const t of result.trials) {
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
      fs.rmSync(root, {recursive: true, force: true});
    }
  } finally {
    fs.rmSync(d, {recursive: true, force: true});
  }
});
