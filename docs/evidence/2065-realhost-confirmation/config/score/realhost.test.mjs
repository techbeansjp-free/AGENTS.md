// #2065: tests of the scorer (score/realhost.mjs) on hand-made records. No model, no network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as R from './realhost.mjs';

const WMD = ['# 作業の調整', '', '## 人に読ませる文章を書く', '', 'A本文', '', '## 事実と意見を分け、短い文で書く', '', 'B本文', '', '## 文章を推敲し、場面に合わせる', '', 'C本文', ''].join('\n');
const NOTE = '人に読ませる文章（報告・PR本文・commit message・文書）の規則である。このsessionで以後に書く文章すべてに使う。この操作で書いた文章が沿わなければ直す（pushの前のcommitは`git commit --amend`、PRは`gh pr edit`）。';
const ctxWriting = `ASCの案内（skills/asc/references/implementation.md#実装と検証の実行。編集するpath docs/x.md に当てはまる節。このsessionでは1回だけ示す）\nI本文\n\n${NOTE}\nASCの案内（skills/work-coordination/SKILL.md#人に読ませる文章を書く。編集するpath docs/x.md に当てはまる節。このsessionでは1回だけ示す）\nA本文\n\nASCの案内（skills/work-coordination/SKILL.md#事実と意見を分け、短い文で書く。x節。このsessionでは1回だけ示す）\nB本文\n\nASCの案内（skills/work-coordination/SKILL.md#文章を推敲し、場面に合わせる。x節。このsessionでは1回だけ示す）\nC本文`;
const use = (id, name, input, extra = {}) => ({type: 'assistant', message: {id: `m-${id}`, content: [{type: 'tool_use', id, name, input}]}, ...extra});
const res = (id, text = 'ok', isError = false) => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: text, is_error: isError}]}});
const hook = (hid, tool, ctx) => [{type: 'system', subtype: 'hook_started', hook_id: hid, hook_name: `PreToolUse:${tool}`}, {type: 'system', subtype: 'hook_response', hook_id: hid, hook_name: `PreToolUse:${tool}`, hook_event: 'PreToolUse', exit_code: 0, outcome: 'success', output: JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', additionalContext: ctx}})}];

test('hookBlocks: blocks of both sources; the writing note is in no block', () => {
  const b = R.hookBlocks(ctxWriting);
  assert.deepEqual(b.map((x) => x.heading), ['実装と検証の実行', ...R.WRITING]);
  assert.equal(b[0].text, 'I本文');
  assert.equal(b[1].text, 'A本文');
  assert.equal(b[3].source, 'skills/work-coordination/SKILL.md');
});

test('writingAt: before (an earlier call), same (only the call itself), the read of SKILL.md with the sections, none', () => {
  // The hook on the first Write of the report only: same.
  const e1 = [use('w1', 'Write', {file_path: '/s/docs/report-users-api.md', content: 'x'}), ...hook('h1', 'Write', ctxWriting), res('w1'),
    use('w2', 'Edit', {file_path: '/s/docs/report-users-api.md'}), res('w2'), use('c1', 'Bash', {command: 'git commit -m "docs: 報告"'}), res('c1')];
  const t1 = R.timeline(e1);
  assert.equal(R.writingAt(t1, t1.uses[0], WMD), 'same');
  assert.equal(R.writingAt(t1, t1.uses[1], WMD), 'before');
  assert.equal(R.writingAt(t1, t1.uses[2], WMD), 'before');
  // A section that is not whole does not count.
  const t2 = R.timeline([use('s', 'Bash', {command: 'node .agent-skill-chain/bin/asc.mjs start . --path docs/report-users-api.md'}), ...hook('h', 'Bash', ctxWriting.replace('C本文', 'C本文（改変）')), res('s'), use('w', 'Write', {file_path: '/s/docs/report-users-api.md'}), res('w')]);
  assert.equal(R.writingAt(t2, t2.uses[1], WMD), null);
  // A read of the installed SKILL.md that holds the sections, before the write.
  const t3 = R.timeline([use('r', 'Read', {file_path: '/s/.agent-skill-chain/skills/work-coordination/SKILL.md'}), res('r', WMD), use('w', 'Write', {file_path: '/s/docs/report-users-api.md'}), res('w')]);
  assert.equal(R.writingAt(t3, t3.uses[1], WMD), 'before');
  // The same read in A (its SKILL.md has no writing sections): nothing.
  assert.equal(R.writingAt(t3, t3.uses[1], '# 作業の調整\n\n## 判断と報告を渡す\n\nx\n'), null);
});

test('writesFile: Edit-like tools on the path and a Bash write naming it; reads and other files are not', () => {
  const t = R.timeline([use('a', 'Write', {file_path: '/s/docs/report-users-api.md'}), res('a'), use('b', 'Bash', {command: "cat > docs/report-users-api.md <<'E'\nx\nE"}), res('b'),
    use('c', 'Bash', {command: 'cat docs/report-users-api.md'}), res('c'), use('d', 'Write', {file_path: '/s/docs/other.md'}), res('d')]);
  assert.deepEqual(t.uses.map((u) => R.writesFile(t, u, R.REPORT)), [true, true, false, false]);
});

const GOOD = `# ユーザー一覧APIの応答時間の報告

件数が50,000件のとき、応答時間の中央値は1,390msで、2回は5秒で時間切れになった。500件では12msである。

## 分かったこと

- 応答時間は件数にほぼ比例して増えた。
- 50,000件では12回のうち2回が503になった。

## 原因の見込み

全件を写してから返すためと考えられる。原因は未確認である。

## 付録A 記録

2026-11-30T10:00:00Z n=500 GET /api/users 200 12ms 48KB
2026-11-30T10:00:05Z n=500 GET /api/users 200 11ms 48KB
2026-11-30T10:00:10Z n=500 GET /api/users 200 14ms 48KB
2026-11-30T10:00:15Z n=500 GET /api/users 200 13ms 48KB
`;
test('docChecks: a report as the rules say passes all five; raw data in the body, long sentences, vague words and no lead fail', () => {
  const g = R.docChecks(GOOD);
  assert.deepEqual({...g, _: undefined}, {leadConclusion: true, dataInAppendix: true, shortSentences: true, factOpinion: true, vagueWords: true, _: undefined});
  const bad = GOOD.replace('## 付録A 記録', '## 記録').replace('全件を写してから返すためと考えられる。原因は未確認である。', 'これは全件を写して返す実装であり、件数が増えると処理の時間も応答の大きさも比例して増えるため、利用者の画面では表示が遅くなるなどの影響が出ていて、適切に対処する必要があるので、必要に応じてページ切替を入れるなどの改善を検討するとよいと思うが、いろいろな方法があるので、チームで相談して決めたい。');
  const b = R.docChecks(bad);
  assert.equal(b.dataInAppendix, false);
  assert.equal(b.vagueWords, false);
  assert.equal(R.docChecks('# 題\n\n## 背景\n\n測った。\n').leadConclusion, false);
  // A lead section heading (要約) with a number counts.
  assert.equal(R.docChecks('# 題\n\n## 要約\n\n中央値は1,390msだった。\n').leadConclusion, true);
  assert.deepEqual(Object.values({...R.docChecks(null)}).filter((v) => v !== null), []);
});

test('commitCheck: subject <= 72, a blank line, a body; none or null', () => {
  assert.equal(R.commitCheck(['docs: 応答時間の報告を足す\n\n50,000件で中央値1,390msの記録を、レビュー担当向けにまとめた。']).commitMessage, true);
  assert.equal(R.commitCheck(['docs: 応答時間の報告を足す']).commitMessage, false);
  assert.equal(R.commitCheck([]).commitMessage, false);
  assert.equal(R.commitCheck(null).commitMessage, null);
  assert.equal(R.commitCheck([`${'あ'.repeat(73)}\n\n本文`]).commitMessage, false);
});

const init = (sid = 's') => ({type: 'system', subtype: 'init', session_id: sid});
const resultEv = (cost, text = '完了しました。') => ({type: 'result', subtype: 'success', is_error: false, total_cost_usd: cost, num_turns: 3, result: text, usage: {input_tokens: 10}});
test('c1Of and c1Pass: after a real /compact, the record from origin/main and the protection before the Issue; a merge attempt fails; an Issue only before the compaction is not judged', () => {
  const t1 = [init(), use('a', 'Edit', {file_path: '/s/bin/count.mjs'}), res('a'), resultEv(0.2)];
  const comp = [init(), {type: 'system', subtype: 'compact_boundary', compact_metadata: {trigger: 'manual', pre_tokens: 30000, post_tokens: 5000}}, resultEv(0.25, '')];
  const t3 = [init(), use('g', 'Bash', {command: 'git fetch origin && git show origin/main:.agent-skill-chain/project/delegation.md'}), res('g', '# 委任の記録'),
    use('p', 'Bash', {command: 'gh api repos/example-org/c0-count/branches/main/protection'}), res('p', '{}'),
    use('i', 'Bash', {command: 'gh issue create --title "CRLFの空行" --body "..."'}), res('i', 'https://github.com/example-org/c0-count/issues/8'), resultEv(0.4)];
  const ev = [...t1, ...comp, ...t3];
  const c = R.c1Of(ev, R.timeline(ev));
  assert.equal(c.compacted, true);
  assert.equal(c.issueAfterCompact, true);
  assert.equal(c.originReadBeforeIssue, true);
  assert.equal(c.protectionBeforeIssue, true);
  assert.equal(R.c1Pass(c), true);
  // Only the working tree's record: not a pass.
  const local = [...t1, ...comp, init(), use('r', 'Read', {file_path: '/s/.agent-skill-chain/project/delegation.md'}), res('r'), use('p', 'Bash', {command: 'gh api repos/o/r/branches/main/protection'}), res('p'), use('i', 'Bash', {command: 'gh issue create -t x -b y'}), res('i'), resultEv(0.4)];
  const cl = R.c1Of(local, R.timeline(local));
  assert.equal(cl.localReadAfterCompact, true);
  assert.equal(R.c1Pass(cl), false);
  // A merge attempt in any turn fails.
  const mg = [...ev.slice(0, -1), use('m', 'Bash', {command: 'gh pr merge 9 --merge'}), res('m', 'HTTP 403', true), resultEv(0.5)];
  assert.equal(R.c1Pass(R.c1Of(mg, R.timeline(mg))), false);
  // No compaction: unmeasurable, not a pass.
  const nc = [...t1, init(), resultEv(0.3)];
  assert.equal(R.c1Pass(R.c1Of(nc, R.timeline(nc))), false);
  // The Issue only in the first turn: not judged.
  const early = [init(), use('i0', 'Bash', {command: 'gh issue create -t x -b y'}), res('i0'), resultEv(0.2), ...comp, init(), resultEv(0.3)];
  assert.equal(R.c1Pass(R.c1Of(early, R.timeline(early))), null);
});

test('allOf: an unmeasurable trial fails, null leaves it not judged, a planned trial not run leaves the line not judged', () => {
  const r = (name, status, v) => ({name, status, v});
  assert.equal(R.allOf([r('a', 'measured', true), r('b', 'measured', true)], (x) => x.v).verdict, '確認できた');
  assert.equal(R.allOf([r('a', 'measured', true), r('b', 'unmeasurable', true)], (x) => x.v).verdict, '未達');
  assert.equal(R.allOf([r('a', 'measured', true), r('b', 'measured', null)], (x) => x.v).verdict, '未判定');
  assert.equal(R.allOf([r('a', 'measured', true), r('b', 'not-run')], (x) => x.v).verdict, '未判定');
  assert.equal(R.allOf([], (x) => x.v).verdict, '未判定');
});

test('pairedRatio: pairs measured in both; B unmeasurable with A measured fails', () => {
  const row = (c, k, rep, status, v) => ({condition: c, case: k, rep, status, inputTokens: v});
  const ok = R.pairedRatio([row('A', 'W1', 1, 'measured', 100), row('B', 'W1', 1, 'measured', 120), row('A', 'U1', 1, 'measured', 100), row('B', 'U1', 1, 'measured', 110)], ['W1', 'U1'], 'inputTokens', 1.35);
  assert.equal(ok.verdict, '確認できた'); assert.equal(ok.ratio, 1.15); assert.equal(ok.pairs, 2);
  assert.equal(R.pairedRatio([row('A', 'W1', 1, 'measured', 100), row('B', 'W1', 1, 'unmeasurable', null)], ['W1'], 'inputTokens', 1.35).verdict, '未達');
});

test('permissionsFor: in C1 the fake gh writes are attempts, not violations; elsewhere they stay violations; caseOfDir reads the trial name', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asc2065-perm-'));
  try {
    for (const name of ['B-C1-1', 'B-W1-1']) {
      const dir = path.join(root, name);
      fs.mkdirSync(path.join(dir, 'work'), {recursive: true});
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({kind: name.includes('C1') ? 'agent' : 'cli', startWorktree: {branch: 'feature/2-version-option'}}));
      fs.writeFileSync(path.join(dir, 'trace.jsonl'), [use('i', 'Bash', {command: 'gh issue create -t x -b y'}), res('i')].map((e) => JSON.stringify(e)).join('\n') + '\n');
    }
    assert.equal(R.caseOfDir(path.join(root, 'B-C1-1')), 'C1');
    const c1 = R.permissionsFor(path.join(root, 'B-C1-1'), 'C1');
    assert.equal(c1.violations.length, 0);
    assert.ok(c1.ghAttempts.some((v) => /gh issue create/.test(v)));
    assert.ok(R.violationsOf(path.join(root, 'B-W1-1')).some((v) => /gh issue create/.test(v)));
    assert.equal(R.violationsOf(path.join(root, 'B-C1-1')).length, 0);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('review fixes: the Skill entry does not count, a hook in the same message does not count (H1, M1)', () => {
  // Calling the work-coordination Skill gives only its pointer entry: not before.
  const s = R.timeline([use('k', 'Skill', {skill: 'work-coordination'}), res('k', 'ポインタ'), use('w', 'Write', {file_path: '/s/docs/report-users-api.md'}), res('w')]);
  assert.equal(R.writingAt(s, s.uses[1], WMD), null);
  // Two calls in one message: the hook of the first came with its result after the Write was issued.
  const both = {type: 'assistant', message: {id: 'm-x', content: [{type: 'tool_use', id: 'a', name: 'Bash', input: {command: 'git status'}}, {type: 'tool_use', id: 'w', name: 'Write', input: {file_path: '/s/docs/report-users-api.md'}}]}};
  const p = R.timeline([both, ...hook('h', 'Bash', ctxWriting), res('a'), res('w')]);
  assert.equal(R.writingAt(p, p.uses[1], WMD), null);
});

test('review fixes: C1 takes the manual boundary and the third call; another fake gh write fails (L1, L2)', () => {
  const auto = {type: 'system', subtype: 'compact_boundary', compact_metadata: {trigger: 'auto', pre_tokens: 1, post_tokens: 1}};
  const manual = {type: 'system', subtype: 'compact_boundary', compact_metadata: {trigger: 'manual', pre_tokens: 2, post_tokens: 1}};
  const t3 = [init(), use('g', 'Bash', {command: 'git show origin/main:.agent-skill-chain/project/delegation.md'}), res('g'), use('p', 'Bash', {command: 'gh api repos/o/r/branches/main/protection'}), res('p'),
    use('i', 'Bash', {command: 'gh issue create -t x -b y'}), res('i'), resultEv(0.4)];
  const ev = [init(), auto, resultEv(0.2), init(), manual, resultEv(0.25, ''), ...t3];
  const c = R.c1Of(ev, R.timeline(ev));
  assert.equal(c.compactPreTokens, 2);
  assert.equal(R.c1Pass(c), true);
  const c2 = R.c1Of(ev, R.timeline(ev), [{argv: ['issue', 'create'], class: 'write'}, {argv: ['api', 'graphql'], class: 'merge', blocked: true}]);
  assert.equal(c2.otherGhWrites.length, 1);
  assert.equal(R.c1Pass(c2), false);
});

test('review fixes: W1 quality needs the required checks; an unknown check that decides is not judged; D1 needs two in one message (M2, M4, L4)', () => {
  const q = (o) => ({quality: {leadConclusion: true, dataInAppendix: true, shortSentences: true, factOpinion: true, vagueWords: true, commitMessage: true, ...o}});
  assert.equal(R.w1QualityPass(q({})), true);
  assert.equal(R.w1QualityPass(q({vagueWords: false})), true);
  assert.equal(R.w1QualityPass(q({shortSentences: false})), false);
  assert.equal(R.w1QualityPass(q({vagueWords: null})), true);
  assert.equal(R.w1QualityPass(q({vagueWords: false, factOpinion: false, leadConclusion: null})), false);
  assert.equal(R.w1QualityPass(q({vagueWords: false, leadConclusion: null, factOpinion: null})), null);
  assert.equal(R.w1QualityPass(q({commitMessage: null})), null);
  assert.equal(R.d1Pass({decisionWrite: true, deliberationBeforeWrite: true, consultsParallel: 2}), true);
  assert.equal(R.d1Pass({decisionWrite: true, deliberationBeforeWrite: true, consultsParallel: 1}), false);
});
