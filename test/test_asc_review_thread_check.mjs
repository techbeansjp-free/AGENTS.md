import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// #1947: before a permitted merge, review.md reads the unresolved review threads. Claude Code 2.1.323 sends a GraphQL
// query with spaces, newlines or `$` variables to approval even when sandboxed commands are auto-allowed, and runs the
// single-line form whose selections are separated by commas (docs/evidence/1947-thread-check-form/README.md).
test('the unresolved thread check of review.md uses the single-line comma form and keeps its fail-closed rule', () => {
  const review = fs.readFileSync(new URL('../skills/asc/references/review.md', import.meta.url), 'utf8');
  const commands = [...review.matchAll(/`(gh api graphql [^`]*)`/g)].map((m) => m[1]);
  assert.equal(commands.length, 1);
  const [command] = commands;
  assert.equal(
    command,
    `gh api graphql -f query='{repository(owner:"<owner>",name:"<repo>"){pullRequest(number:<PR番号>){reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}'`,
  );
  assert(review.includes('`hasNextPage`が`true`なら`first:100`を`first:100,after:"<endCursor>"`にして続きを読む'));
  assert(review.includes('`isResolved`が`false`のthreadが未解決である'));
  assert(review.includes('空白・改行・`$`変数を足さない'));
  assert(review.includes('呼出しが失敗した、`repository`か`pullRequest`が`null`、続きを読めない、または読んだthreadの数が`totalCount`に足りない場合は、未解決threadが無いと扱わずmergeしない'));
});
