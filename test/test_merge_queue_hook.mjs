/**
 * #2536: the merge hook checks the GraphQL enqueuePullRequest (merge queue) through `gh api graphql` as it checks
 * `gh pr merge`: a passed merge-check of the same HEAD (expectedHeadOid) and PR node id (pullRequestId) within its
 * expiry; a form it cannot read is refused, read-only `gh api` calls are untouched, and `gh pr merge` is unchanged.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {toolDecision} from '../src/edit-context.mjs';
import {queueCalls} from '../src/merge-guard.mjs';
import {writeEvidence,EVIDENCE_TTL_MS} from '../src/merge-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40),ID='PR_kwDOtest7';
const T0=Date.parse('2026-12-15T00:00:00Z');
const iso=ms=>new Date(ms).toISOString();
const passed=(over={},content={prNodeId:ID})=>{
 const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true,...over};
 return {...r,read:{startedAt:iso(T0-2000),finishedAt:iso(T0-1000),content:{repo:r.repo,pr:r.pr,head:r.head,base:r.base,baseSha:r.baseSha,checks:[{context:'linux',state:'pass'}],...content}}};
};
function repo(t){
 const root=tempDir('asc-merge-queue-hook-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
 git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 return root;
}
const decide=(cwd,command,{now=T0+1000,env={}}={})=>toolDecision({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}},{env,now});
// The command merge-check prints in mergeQueue.next for a repository that does not allow auto-merge (#2534). The
// contract test in test/test_merge_check.mjs passes merge-check's own output through the hook.
const MUTATION='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){mergeQueueEntry{state position enqueuedAt}}}';
const guided=(id=ID,head=H)=>`gh api graphql -f query='${MUTATION}' -f id=${id} -f h=${head}`;

test('the guided enqueuePullRequest needs a passed merge-check of the same HEAD and PR node id',t=>{
 const root=repo(t);
 assert.deepEqual(queueCalls(guided()),[{id:ID,sha:H}]);
 const none=decide(root,guided());
 assert.equal(none?.decision,'deny');assert.match(none.reason,/合格したmerge-checkの記録が無い/);assert.match(none.reason,/PRのnode id PR_kwDOtest7/);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 assert.equal(decide(root,guided()),null);
 // Expired, another HEAD, another PR's node id: refused.
 assert.match(decide(root,guided(),{now:T0+EVIDENCE_TTL_MS+1})?.reason??'',/期限/);
 assert.match(decide(root,guided(ID,OTHER))?.reason??'',/記録が無い/);
 assert.match(decide(root,guided('PR_other'))?.reason??'',/pullRequestId.*PR_other.*確かめられない/);
 // ASC_MERGE_GUARD=0 turns it off with the rest of the merge guard.
 assert.equal(decide(root,guided(ID,OTHER),{env:{ASC_MERGE_GUARD:'0'}}),null);
});

test('a pass that does not record the PR node id (an older merge-check) is not used for an enqueue',t=>{
 const root=repo(t);
 assert.equal(writeEvidence(passed({},{}),{cwd:root,now:T0}).written,true);
 assert.match(decide(root,guided())?.reason??'',/PRのnode idを記録しない版/);
 // gh pr merge of the same pass is unchanged.
 assert.equal(decide(root,`gh pr merge 12 --merge --match-head-commit ${H}`),null);
});

test('other spellings of the same enqueue are read or refused, never passed unchecked',t=>{
 const root=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const inline=`mutation{mq:enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}`;
 // Read and bound: an alias (mq:), inline values, other quoting, -F, joined options, wrappers and nested shells.
 for(const command of [
  `gh api graphql -f query='${inline}'`,
  `gh api graphql --raw-field 'query=${MUTATION}' -F id=${ID} --field=h=${H}`,
  `gh api /graphql -fquery='${MUTATION}' -f=id=${ID} -f h=${H}`,
  `env GH_DEBUG= gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,
  `sh -c "gh api graphql -f query='${MUTATION.replaceAll('$','\\$')}' -f id=${ID} -f h=${H}"`,
  `g'h' a"pi" graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,
  // gh reads the options of api before it too.
  `gh -H 'X-A: b' api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,`gh -f id=${ID} -f h=${H} api graphql -f query='${MUTATION}'`,
  // An escaped \$ in double quotes is literal (lex marks the word as an expansion all the same).
  `gh api graphql -f query="${MUTATION.replaceAll('$','\\$')}" -f id="${ID}" -f h="${H}"`,
  // An ANSI-C quote without a backslash is a quote.
  `gh api graphql -f $'query=mutation{enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}'`,
  // #2720 (#2681 item 8): a query or a value in a variable the same command fixes by a literal assignment is read as written
  `Q='${MUTATION}'; gh api graphql -f query="$Q" -f id=${ID} -f h=${H}`,
  `S=${H}; gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=$S`,
 ]){
  assert.deepEqual(queueCalls(command),[{id:ID,sha:H}],command);
  assert.equal(decide(root,command),null,command);
  assert.equal(decide(root,command.replaceAll(H,OTHER))?.decision,'deny',command);
 }
 // #2826 (simplified): an enqueue read as one whose value the text does not fix (the HEAD from a file) is compared by
 // what is read (the PR node id): the pass of that PR lets it through, none refuses it
 const fromFile=id=>`gh api graphql -f query='${MUTATION}' -f id=${id} -F h=@head.txt`;
 assert.deepEqual(queueCalls(fromFile(ID)),[{variable:true,id:ID,sha:null}]);
 assert.equal(decide(root,fromFile(ID)),null);
 assert.deepEqual([...decide(root,fromFile('PR_other')).kinds],['merge.evidence']);
 // review 001 H1: neither value read: no pass is of this enqueue
 const neither=`gh api graphql -f query='${MUTATION}' -F id=@id.txt -F h=@head.txt`;
 assert.deepEqual(queueCalls(neither),[{variable:true,id:null,sha:null}]);
 assert.match(decide(root,neither)?.reason??'',/どちらも|値を命令から読めず/);
 // Not readable: refused even with the pass in place (#2826: by the gh api guard, which cannot read the query or the call).
 for(const command of [
  'gh api graphql --input q.json','gh api graphql --input - < q.json',`gh api graphql -F query=@q.graphql -f id=${ID} -f h=${H}`,
  `gh api graphql -F query=@- -f id=${ID} -f h=${H} <<'EOF'\n${MUTATION}\nEOF`,
  `gh api graphql -f query="$(cat q.graphql)" -f id=${ID} -f h=${H}`,
  `gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H} -f "$EXTRA"`,
  `gh api graphql --unknown-option x -f query='${MUTATION}' -f id=${ID} -f h=${H}`,
  `gh api "$ENDPOINT" -f query="$Q"`,
  // Brace expansion, which lex does not apply, may join the name (and gh sends one of the identical words).
  `gh api graphql '-fquery=mutation{'{enqueue,enqueue}'PullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}'`,
  `gh api graphql -f {query,query}='${MUTATION}' -f id=${ID} -f h=${H}`,
  `gh api graphql -f query='${MUTATION}' -f id=${ID} -f h={${H},${H}}`,
  // A glob in a field may name a file; a word after the endpoint written with a variable may be an option.
  `gh api graphql -f query=* -f id=${ID} -f h=${H}`,`gh api graphql "$ARG"`,`gh "$SUB" graphql -f query="$Q"`,
  // A subcommand the shell may change may vanish or split (X empty, A="api graphql").
  `gh $A -f query='${MUTATION}' -f id=${ID} -f h=${H}`,
  'gh $X api graphql --input q.json',`gh $X api graphql -F query=@q.graphql -f id=${ID} -f h=${H}`,
  `gh -t $X graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,'gh $A --input q.json',
  // Options of gh api written before it.
  'gh --hostname github.com api graphql --input q.json',`gh -f id=${ID} -f h=${H} api graphql -F query=@q.graphql`,
  `gh "$SUB" graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,`gh api graphql -f "$KEY"='${MUTATION}' -f id=${ID} -f h=${H}`,
  // A glob as the subcommand or the endpoint may name a file api or graphql.
  'gh ap? graphql --input q.json','gh api graph* --input q.json',`gh ap[i] graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`,
  // An unquoted expansion taken as an option's value may bring more words (H='x --input=q.json').
  'gh api graphql --header $HEADER','gh api graphql -H$HEADER','gh api graphql --method=$M',
  `gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H} -H $HEADER`,
  // An unquoted value splits even with a literal query (N='1 --input=q.json'); quoted ("$N") it is read.
  `gh api graphql -F n=$N -f query='{viewer{login}}'`,
  // "$@" and "${A[@]}" give a word each even quoted.
  'gh api graphql -H "$@"',`gh api graphql -H "\${A[@]}" -f query='{viewer{login}}'`,`gh --hostname "$@" api graphql -f query='{viewer{login}}'`,
  // A word after the endpoint with a glob may name a file --input=q.json.
  'gh api graphql [-]-input=q.json',
  // An ANSI-C quote with escapes (\x65, \145, \u0065 are e) may spell the name.
  ...['\\x65','\\145','\\u0065','\\U00000065'].map(e=>`gh api graphql -f $'query=mutation{${e}nqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}'`),
 ]){
  const d=decide(root,command);
  assert.equal(d?.decision,'deny',command);
  // #2826 (simplified): the merge guard no longer refuses a call it cannot read; the gh api write guard refuses these
  // (a graphql call whose query or operation it cannot read), or the evidence check compares what is read
  assert.ok(d.kinds.every(k=>k==='ghapi.unread'||k==='merge.evidence'),`${command}: ${d.kinds}`);
 }
 // Read but not in the guided shape: refused.
 for(const command of [
  `gh api graphql -f query='mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){clientMutationId}}' -f id=${ID}`,
  `gh api graphql -f query='mutation($i:EnqueuePullRequestInput!){enqueuePullRequest(input:$i){clientMutationId}}'`,
  `gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}",jump:true}){clientMutationId}}'`,
  `gh api graphql -f query='mutation{a:enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId} b:enqueuePullRequest(input:{pullRequestId:"PR_x",expectedHeadOid:"${H}"}){clientMutationId}}'`,
  `gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H.slice(0,12)}`,
  `gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H} -f h=${OTHER}`,
  `gh api graphql -f query='${MUTATION}' -f query='{viewer{login}}' -f id=${ID} -f h=${H}`,
 ]){
  const d=decide(root,command);
  assert.equal(d?.decision,'deny',command);assert.match(d.reason,/形.*で読めない/,command);
 }
 // Deeper than the nesting read: refused, also where the subcommand is a variable (A='api graphql').
 const deep=`eval "eval \\"eval \\\\\\"sh -c 'gh api graphql --input q.json'\\\\\\"\\""`;
 assert.equal(decide(root,deep)?.decision,'deny');
 const deepVariable=`sh -c "sh -c \\"sh -c 'sh -c \\\\\\"gh \\$A --input q.json\\\\\\"'\\""`;
 assert.deepEqual(queueCalls(deepVariable),[{problem:'deep'}]);assert.equal(decide(root,deepVariable)?.decision,'deny');
});

test('read-only gh api calls and literal GraphQL queries are untouched',t=>{
 const root=repo(t);
 for(const command of [
  'gh api repos/o/r/pulls/12','gh api "repos/$REPO/pulls/12" --jq .head.sha','gh api repos/o/r/issues -X GET -f state=open',
  `gh api "repos/$R/issues" -X GET -f q="$X"`,`gh api "$ENDPOINT" -f query='{viewer{login}}' -f q="$X"`,
  `gh api graphql -f query='{viewer{login}}'`,
  `gh api graphql -f query='query($o:String!){repository(owner:$o,name:"r"){pullRequest(number:12){id,isInMergeQueue}}}' -F o="$OWNER"`,
  `gh api graphql --paginate -f query='query($endCursor:String){viewer{repositories(first:10,after:$endCursor){nodes{name}}}}'`,
  `gh api graphql --paginate -f query="query(\\$endCursor:String){viewer{repositories(first:10,after:\\$endCursor){nodes{name}}}}"`,
  `gh api graphql -f query='{viewer{login}}' --jq=.data[0]`,'gh api repos/o/r/issues?state=open',`gh "$SUB" view 12`,
  // gh's own placeholders are not brace expansion.
  'gh api repos/{owner}/{repo}/pulls --input body.json','gh api repos/{owner}/{repo}/contents/a,b.json -X PUT --input body.json',
  'gh --hostname github.com api repos/o/r/pulls/12',`gh -H 'X-A: b' api graphql -f query='{viewer{login}}'`,'gh pr view api','gh pr comment 12 -F body.md',`gh api graphql -f query={viewer{login}}`,
  // The stop command merge-check prints (dequeue) is not a merge.
  `gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=${ID}`,
  'gh api --help','gh api graphql -h','echo enqueuePullRequest','gh pr view 12 --json id',
  // An ANSI-C quote is a quote, and a quoted value stays one word.
  `gh api graphql -f $'query={viewer{login}}'`,`gh --hostname "$HOST" api graphql -f query='{viewer{login}}'`,
  `gh api graphql -H "$HEADER" -f query='{viewer{login}}'`,
 ]){
  assert.deepEqual(queueCalls(command),[],command);
  assert.equal(decide(root,command),null,command);
 }
});

test('a subcommand written with a variable is read from a literal api after it',()=>{
 // A gh word set at run time; the merge hook reads it as gh api repos/o/r.
 assert.deepEqual(queueCalls('gh $X api repos/o/r'),[]);
 assert.deepEqual(queueCalls(`gh $X api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}'`),[{id:ID,sha:H}]);
});

test('gh pr merge is judged as before',t=>{
 const root=repo(t);
 assert.match(decide(root,'gh pr merge 12 --merge')?.reason??'',/--match-head-commit/);
 assert.match(decide(root,`gh pr merge 12 --merge --match-head-commit ${H}`)?.reason??'',/合格したmerge-checkの記録が無い/);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 assert.equal(decide(root,`gh pr merge 12 --merge --match-head-commit ${H}`),null);
 assert.equal(decide(root,`gh pr merge 12 --admin --match-head-commit ${H}`),null,'--admin is not judged (#2829)');
 assert.match(decide(root,`gh pr merge 13 --match-head-commit ${H}`)?.reason??'',/別のrepository・PR（o\/r#12）/);
 // A merge and an enqueue in one command: both are compared.
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H} && ${guided()}`),null);
 assert.equal(decide(root,`gh pr merge 12 --match-head-commit ${H} && ${guided('PR_other')}`)?.decision,'deny');
});

test('#2826 review 002 H3: a nested enqueue after a leading cd uses that checkout alone',t=>{
 const root=repo(t),cwd=repo(t);
 assert.equal(writeEvidence(passed(),{cwd:root,now:T0}).written,true);
 const nest=`sh -c "gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}"`;
 assert.equal(decide(root,`cd ${cwd} && ${nest}`)?.decision,'deny');
 assert.equal(decide(cwd,`cd ${root} && ${nest}`),null);
 // a cd after the enqueue does not move it (PR #2835 decision 8269559013)
 assert.equal(decide(cwd,`cd ${root} && ${nest}; cd ${cwd}`),null);
 // review 003 M1: an enqueue after a move, with no leading cd, is refused even with the session's pass
 const plain=`gh api graphql -f query='${MUTATION}' -f id=${ID} -f h=${H}`;
 assert.equal(decide(root,plain),null);
 for(const c of [`echo; cd ${cwd}; ${plain}`,`env -C ${cwd} ${plain}`,`sh -c "cd ${cwd}; ${plain.replaceAll('"','\\"')}"`])
  assert.equal(decide(root,c)?.decision,'deny',c);
});
