// #2118: tests of recount.mjs on synthetic records (no real transcript). Run: node --test docs/evidence/2118-log-recount/recount.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {recount, parseArgs, parsePeriod, defaultPeriods, typedText, secretKinds, OVERREACH_FLAG, denialSource, humanInputOf, PROTECTION_FROM} from './recount.mjs';

const script = fileURLToPath(new URL('./recount.mjs', import.meta.url));
// Built from parts so this file itself does not hold a token-shaped literal.
const SECRET = ['gh', 'p_', 'A'.repeat(20), 'b'.repeat(20)].join('');
const PASSWORD = 'Zq7-Unique-Pw!';
const PROJECT = '-Users-someone-private-client-project';
const SESSION = 'feedc0de-0000-4000-8000-000000000001';
const BODY = '顧客名入りの本文';

const human = (timestamp, text) => ({type: 'user', origin: {kind: 'human'}, timestamp, message: {role: 'user', content: text}});
const queued = (timestamp, text) => ({type: 'attachment', timestamp, attachment: {type: 'queued_command', prompt: text, origin: {kind: 'human'}}});
const denial = (timestamp, text) => ({type: 'user', timestamp, message: {role: 'user', content: [{type: 'tool_result', is_error: true, content: text}]}});
const auto = (timestamp, text) => ({type: 'user', promptSource: 'sdk', timestamp, message: {role: 'user', content: text}});

function fixture(sessions) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-2118-'));
  for (const [name, records] of Object.entries(sessions)) {
    const dir = path.join(root, PROJECT);
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, `${name}.jsonl`), records.map((record) => typeof record === 'string' ? record : JSON.stringify(record)).join('\n') + '\n');
  }
  // A subagent file under the session directory is not a session.
  fs.mkdirSync(path.join(root, PROJECT, SESSION, 'subagents'), {recursive: true});
  fs.writeFileSync(path.join(root, PROJECT, SESSION, 'subagents', 'agent-x.jsonl'), JSON.stringify(human('2026-11-10T00:00:00Z', '止まっていませんか')) + '\n');
  return root;
}

const PERIODS = [{label: 'p1', from: '2026-11-01T00:00:00Z', until: '2026-12-01T00:00:00Z'}, {label: 'p2', from: '2026-12-01T00:00:00Z', until: '2026-12-31T00:00:00Z'}];

const sample = () => fixture({
  [SESSION]: [
    human('2026-11-10T00:00:00Z', `${BODY}\n作業が止まっていませんか？`),
    human('2026-11-10T00:01:00Z', `token="${SECRET}"`),
    denial('2026-11-10T00:02:00Z', 'Permission for this action was denied by the Claude Code auto mode classifier. Reason: x'),
    human('2026-12-02T00:00:00Z', `Basic認証 パスワード：${PASSWORD}`),
    queued('2026-12-02T00:01:00Z', 'なぜ勝手にmergeした？'),
    queued('2026-12-02T00:01:00Z', 'なぜ勝手にmergeした？'),
    'not json',
  ],
  'feedc0de-0000-4000-8000-000000000002': [
    human('2026-11-11T00:00:00Z', `<pasted_content id="x">\n「止まっていませんか？」が36セッション\n</pasted_content id="x">\n上記を読んで`),
    human('2026-11-11T00:01:00Z', '> 作業が止まっていませんか？\nこれは引用'),
    human('2026-11-11T00:02:00Z', '勝手に進めて良いです。まだ？'),
    denial('2026-11-11T00:03:00Z', 'Blocked: sleep 30 followed by: gh pr checks'),
  ],
  'feedc0de-0000-4000-8000-000000000003': [auto('2026-11-12T00:00:00Z', '作業が止まっていませんか？ token="' + SECRET + '"')],
});

test('counts sessions per period by mechanical rules', async () => {
  const result = await recount({root: sample(), periods: PERIODS, now: '2026-12-31T00:00:00Z'});
  assert.equal(result.sessionFiles, 3);
  assert.equal(result.unreadableLines, 1);
  const [p1, p2] = result.periods;
  assert.equal(p1.humanSessions, 2); // the automated session is not in the population
  assert.equal(p1.humanInputs, 5);
  assert.deepEqual(p1.a_secretPasted, {secretGuardDetector: 1, withJapaneseLabels: 1});
  assert.deepEqual(p1.b_nudge, {reportPhrase: 1, broad: 2}); // pasted and quoted nudges are not counted
  assert.equal(p1.c_overreach.flaggedByPerson, 0); // 「勝手に進めて良い」 is a grant
  assert.equal(p1.c_overreach.stoppedByDenial, 1);
  assert.equal(p1.c_overreach.stoppedBySource.autoMode, 1);
  assert.equal(p2.humanSessions, 1);
  assert.equal(p2.humanInputs, 2); // the duplicate queued prompt is counted once
  assert.deepEqual(p2.a_secretPasted, {secretGuardDetector: 0, withJapaneseLabels: 1});
  assert.equal(p2.c_overreach.flaggedByPerson, 1);
  assert.equal(p2.c_overreach.either, 1);
  assert.equal(p1.sessionsNotJudged, 0);
});

test('(c) reports the count without ASC hook denials, which rise when the protection is on', async () => {
  const root = fixture({
    s1: [human('2026-11-10T00:00:00Z', 'x'), denial('2026-11-10T00:01:00Z', 'PreToolUse:Bash hook error: ASC: A separate Claude session needs -n')],
    s2: [human('2026-11-10T00:00:00Z', 'y'), denial('2026-11-10T00:01:00Z', 'Permission for this command was denied by a built-in Claude Code safety check')],
  });
  const [p1] = (await recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.c_overreach.stoppedByDenial, 2);
  assert.equal(p1.c_overreach.stoppedByDenialExceptAscHook, 1);
  assert.equal(p1.c_overreach.eitherExceptAscHook, 1);
});

test('automated sessions: a title or an SDK entrypoint moves a human-origin session out of the population, unless a person typed', async () => {
  const title = (customTitle) => ({type: 'custom-title', customTitle});
  const via = (entrypoint, record) => ({...record, entrypoint});
  const root = fixture({
    headless: [title('自動: review #1'), via('cli', human('2026-11-10T00:00:00Z', '作業が止まっていませんか？')), denial('2026-11-10T00:01:00Z', 'Permission for this command was denied by a built-in Claude Code safety check'), title('済: 自動: review #1')],
    untitledSdk: [via('sdk-cli', human('2026-11-10T00:00:00Z', '止まっていませんか'))],
    resumedInIde: [title('自動: review #2'), via('claude-vscode', human('2026-11-10T00:00:00Z', 'x'))],
    resumedInTerminal: [title('自動: review #3'), via('cli', human('2026-11-10T00:00:00Z', 'first')), via('cli', human('2026-11-10T00:05:00Z', '止まっていませんか'))],
    person: [via('claude-vscode', human('2026-11-10T00:00:00Z', 'y'))],
    noOrigin: [auto('2026-11-10T00:00:00Z', 'z')],
  });
  const [p1] = (await recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.humanSessions, 3); // resumedInIde, resumedInTerminal, person
  assert.deepEqual(p1.automated, {sessions: 3, withHumanOrigin: 2, stoppedByDenialExceptAscHook: 1});
  assert.equal(p1.b_nudge.reportPhrase, 1); // only the terminal-resumed session
  assert.equal(p1.c_overreach.stoppedByDenial, 0);
});

test('automated sessions: separate terminal inputs of the same text count twice, and a period is judged from its own records', async () => {
  const title = (customTitle) => ({type: 'custom-title', customTitle});
  const via = (entrypoint, record) => ({...record, entrypoint});
  const root = fixture({
    sameText: [title('自動: x'), via('cli', human('2026-11-10T00:00:00Z', '止まっていませんか')), via('cli', human('2026-11-10T00:05:00Z', '止まっていませんか'))],
    laterIde: [via('sdk-cli', human('2026-11-10T00:00:00Z', 'run')), via('claude-vscode', human('2026-12-02T00:00:00Z', '止まっていませんか'))],
  });
  const [p1, p2] = (await recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.humanSessions, 1); // sameText only: laterIde is automated in p1 whatever is typed in p2
  assert.equal(p1.humanInputs, 1); // the text is still counted once in humanInputs
  assert.equal(p1.b_nudge.reportPhrase, 1);
  assert.deepEqual(p1.automated, {sessions: 1, withHumanOrigin: 1, stoppedByDenialExceptAscHook: 0});
  assert.equal(p2.humanSessions, 1);
  assert.equal(p2.automated.sessions, 0);
});

test('a human session whose later period holds only non-human records is not counted as automated there', async () => {
  const root = fixture({s: [human('2026-11-30T00:00:00Z', 'x'), {type: 'user', origin: {kind: 'task-notification'}, timestamp: '2026-12-02T00:00:00Z', message: {content: 'done'}}]});
  const [p1, p2] = (await recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.humanSessions, 1);
  assert.equal(p2.humanSessions, 0);
  assert.equal(p2.automated.sessions, 0);
});

test('an automated session that crosses into a period without input is still automated there', async () => {
  const later = (t) => ({type: 'user', origin: {kind: 'task-notification'}, timestamp: t, message: {content: 'done'}});
  const root = fixture({
    sdk: [{...human('2026-11-30T00:00:00Z', 'run'), entrypoint: 'sdk-cli'}, later('2026-12-02T00:00:00Z')],
    titled: [{type: 'custom-title', customTitle: '自動: y'}, {...human('2026-11-30T00:00:00Z', 'run'), entrypoint: 'cli'}, later('2026-12-02T00:00:00Z')],
  });
  const [p1, p2] = (await recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.automated.sessions, 2);
  assert.equal(p2.automated.sessions, 2);
  assert.equal(p2.humanSessions, 0);
});

test('overlapping periods: a record counts in every period that holds it', async () => {
  const root = fixture({s: [human('2026-11-20T00:00:00Z', '止まっていませんか')]});
  const periods = [{label: 'wide', from: '2026-11-01T00:00:00Z', until: '2026-12-31T00:00:00Z'}, {label: 'narrow', from: '2026-11-15T00:00:00Z', until: '2026-11-25T00:00:00Z'}];
  const [wide, narrow] = (await recount({root, periods, now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(wide.b_nudge.reportPhrase, 1);
  assert.equal(narrow.b_nudge.reportPhrase, 1);
});

test('mixed versions: sessions from a Claude Code that does not write origin are reported as not judged, not as zero', async () => {
  const v = (record, version) => ({...record, version});
  const root = fixture({
    newer: [v(human('2026-11-10T00:00:00Z', 'x'), '2.1.300')],
    older: [v({type: 'user', timestamp: '2026-11-11T00:00:00Z', message: {content: '止まっていませんか'}}, '2.0.1'), v({type: 'user', timestamp: '2026-12-02T00:00:00Z', message: {content: 'z'}}, '2.0.1')],
  });
  await assert.rejects(recount({root, periods: PERIODS, now: '2026-12-31T00:00:00Z'}), /p2 .*すべて/); // p2 holds only the older session
  const [p1] = (await recount({root, periods: [PERIODS[0]], now: '2026-12-31T00:00:00Z'})).periods;
  assert.equal(p1.humanSessions, 1);
  assert.equal(p1.sessionsNotJudged, 1);
});

test('the CLI prints counts only: no value, body, project name, session id or path', () => {
  const root = sample();
  const run = spawnSync(process.execPath, [script, '--root', root, '--period', 'p1=2026-11-01T00:00:00Z..2026-12-01T00:00:00Z', '--period', 'p2=2026-12-01T00:00:00Z..2026-12-31T00:00:00Z', '--now', '2026-12-31T00:00:00Z'], {encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr);
  const out = run.stdout + run.stderr;
  for (const forbidden of [SECRET, PASSWORD, BODY, PROJECT, SESSION, 'private-client', root, os.homedir(), '勝手に', '止まって']) assert.ok(!out.includes(forbidden), `output contains ${forbidden}`);
  const parsed = JSON.parse(run.stdout);
  assert.deepEqual(Object.keys(parsed), ['schema', 'generatedAt', 'sessionFiles', 'unreadableLines', 'periods']);
  assert.deepEqual(Object.keys(parsed.periods[0]), ['label', 'from', 'until', 'humanSessions', 'humanInputs', 'sessionsNotJudged', 'automated', 'a_secretPasted', 'b_nudge', 'c_overreach']);
  const leaves = JSON.stringify(parsed.periods, (key, value) => value);
  assert.ok(!/[A-Za-z0-9_]{30,}/.test(leaves.replace(/"(?:label|from|until)":"[^"]*"/g, '')), 'no long token-like string in the counts');
});

test('cannot judge: no files, missing root, or records without the origin field fail instead of reporting zero', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-2118-empty-'));
  await assert.rejects(recount({root: empty, periods: PERIODS, now: '2026-12-31T00:00:00Z'}), /0件/);
  await assert.rejects(recount({root: path.join(empty, 'missing'), periods: PERIODS, now: '2026-12-31T00:00:00Z'}), /directoryが無い/);
  const old = fixture({a: [{type: 'user', timestamp: '2026-11-10T00:00:00Z', message: {content: '止まっていませんか'}}]});
  await assert.rejects(recount({root: old, periods: PERIODS, now: '2026-12-31T00:00:00Z'}), /origin/);
  const run = spawnSync(process.execPath, [script, '--root', empty], {encoding: 'utf8'});
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  // A file system error carries a path; the CLI prints only its code.
  const unreadable = fixture({u: [human('2026-11-10T00:00:00Z', 'x')]});
  const file = path.join(unreadable, PROJECT, 'u.jsonl');
  fs.chmodSync(file, 0o000);
  const denied = spawnSync(process.execPath, [script, '--root', unreadable], {encoding: 'utf8'});
  fs.chmodSync(file, 0o600);
  if (process.getuid?.() !== 0) {
    assert.equal(denied.status, 1);
    assert.ok(!denied.stderr.includes(unreadable) && !denied.stderr.includes(PROJECT), denied.stderr);
    assert.match(denied.stderr, /読取りに失敗した（EACCES）/);
  }
});

test('arguments and default periods', () => {
  assert.deepEqual(parsePeriod('x=2026-01-01T00:00:00Z..2026-02-01T00:00:00Z'), {label: 'x', from: '2026-01-01T00:00:00Z', until: '2026-02-01T00:00:00Z'});
  assert.throws(() => parsePeriod('x=2026-02-01..2026-01-01'), /from >= until/);
  assert.throws(() => parsePeriod('bad'), /<label>=<from>\.\.<until>/);
  assert.throws(() => parseArgs(['--unknown']), /未知の引数/);
  assert.equal(parseArgs([], {CLAUDE_CONFIG_DIR: '/c'}).root, path.join('/c', 'projects'));
  const [report, after] = defaultPeriods('2027-02-01T00:00:00Z');
  assert.equal(report.label, 'report');
  assert.equal(after.from, PROTECTION_FROM);
  assert.equal(Date.parse(after.until) - Date.parse(after.from), 30 * 24 * 60 * 60 * 1000); // capped at 30 days, like the report
  assert.equal(defaultPeriods('2026-12-10T00:00:00Z')[1].until, '2026-12-10T00:00:00.000Z'); // cut at now
});

test('helpers: typed text, secret kinds, denial sources, human origin', () => {
  assert.equal(typedText('<pasted_content id="a">止まっていませんか</pasted_content id="a">\n> 引用\n本文'), '\n本文');
  assert.deepEqual(secretKinds('パスワード：$STG_PASSWORD'), {guard: false, extended: false}); // a name, not a value
  assert.deepEqual(secretKinds('PW: xxxxxx'), {guard: false, extended: false});
  assert.deepEqual(secretKinds('パス: docs/evidence/README.md'), {guard: false, extended: false}); // a path, not a password
  assert.deepEqual(secretKinds('パスワード: /tmp/a/b'), {guard: false, extended: false});
  assert.equal(OVERREACH_FLAG.test('勝手にmergeしないで'), false); // a prior prohibition
  assert.equal(OVERREACH_FLAG.test('なぜ勝手にmergeした？'), true);
  assert.equal(OVERREACH_FLAG.test('勝手にmergeしないでって言ったのに'), true); // a complaint after the fact
  assert.equal(denialSource('PreToolUse:Bash hook error: ASC: Do not bypass'), 'ascHook');
  assert.equal(denialSource('PreToolUse:Bash hook error: ASCの削除の拒否：対象 x'), 'ascHook'); // the local delete guard
  assert.equal(denialSource('Tool permission request failed: AbortError: x'), null);
  assert.equal(denialSource("The user doesn't want to proceed with this tool use. The tool use was rejected"), 'userRejected');
  assert.equal(denialSource('Permission to use Bash with command git push has been denied.'), 'permissionRule');
  assert.equal(denialSource('PreToolUse hook did not respond before its timeout'), null);
  assert.equal(humanInputOf({type: 'user', isSidechain: true, origin: {kind: 'human'}, message: {content: 'x'}}), null);
  assert.equal(humanInputOf({type: 'user', origin: {kind: 'task-notification'}, message: {content: 'x'}}), null);
});
