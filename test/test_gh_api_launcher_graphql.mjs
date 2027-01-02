// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * The gh calls the merge guard reads (gh pr merge: mergeCalls; gh api writes: writeCalls; the merge queue: queueCalls)
 * share one reading of the command a launcher runs (mise exec --, setsid, stdbuf, flock and the rest of the launchers
 * the external-change guard reads), and a GraphQL document is read by its tokens as the GraphQL spec splits them
 * (commas and comments are ignored, a comment ends at LF, CRLF or CR, a block string keeps \""" inside it). A document
 * that cannot be split into tokens, and a createRef whose name is not read, are not read (refused).
 * When merge-check fails on a review item (findings, questions, threads), the refusal names the way out that is not the
 * Agent's: the owner, having read the finding, may merge on GitHub; a finding in ASC's distributed files is reported to
 * the distributor.
 *
 * Before this change (main at 299866258), every row marked 新しく止まる below gave no call (passed), and the exit text
 * was absent. No GitHub is called: the hook reads the command text only.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {toolDecision} from '../src/edit-context.mjs';
import {mergeCalls,writeCalls,queueCalls} from '../src/merge-guard.mjs';
import {ghWriteShape,graphqlTokens} from '../src/gh-api-write.mjs';
import {shimShape} from '../src/exec-shim.mjs';
import {revokeFailed} from '../src/merge-evidence.mjs';
import {mergeCheck} from '../src/merge-check.mjs';
import {kindsOf,REVIEW_EXIT} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {world,runner,SHA} from './helpers/merge-world.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const H='0123456789abcdef0123456789abcdef01234567',ID='PR_kwDOtest7';
const T0=Date.parse('2026-12-29T00:00:00Z');
function repo(t){
 const root=tempDir('asc-gh-launcher-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
 git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
 return root;
}
const decide=(cwd,command,env={ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'})=>toolDecision({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}},{env,now:T0+1000});
const gql=doc=>`gh api graphql -f query='${doc}'`;
const ENQUEUE=`gh api graphql -f query='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){clientMutationId}}' -f id=${ID} -f h=${H}`;

// The launchers, wrappers and their options as one table: each is put before gh pr merge, gh api and the enqueue alike.
const LAUNCHED=['mise exec --','mise x node@24 --','setsid','setsid -w','stdbuf -oL','stdbuf -o0 -e0','flock /tmp/l','caffeinate -i',
 'pnpm exec','yarn exec','bun x','uv run','poetry run','pdm run','hatch run','pixi run','direnv exec .','doppler run --','op run --',
 'nice -n 5','timeout 60','nohup','env A=1','env -u X','command','exec','time','ionice -c3','chrt 5','taskset 1','numactl -N 0',
 'setsid stdbuf -oL','mise exec -- setsid'];

test('item 1: gh pr merge, gh api and the merge queue read the command behind the same launchers (新しく止まる for gh api)',t=>{
 const root=repo(t);
 for(const l of LAUNCHED){
  const merge=mergeCalls(`${l} gh pr merge 12 --merge --match-head-commit ${H}`);
  assert.deepEqual(merge.map(c=>c.head),['ok'],`${l}: gh pr merge`);
  assert.deepEqual(writeCalls(`${l} gh api -X PUT repos/o/r/pulls/1/merge`).map(w=>w.row),['merge'],`${l}: REST merge`);
  assert.deepEqual(writeCalls(`${l} gh api -X DELETE repos/o/r`).map(w=>w.row),['repoDelete'],`${l}: repository delete`);
  assert.deepEqual(writeCalls(`${l} gh api -X PATCH repos/o/r/git/refs/heads/x -F sha=abc -F force=true`).map(w=>w.row),['force'],`${l}: force`);
  assert.deepEqual(writeCalls(`${l} ${gql('mutation{mergePullRequest(input:{pullRequestId:"x"}){clientMutationId}}')}`).map(w=>w.row),['merge'],`${l}: GraphQL merge`);
  assert.deepEqual(queueCalls(`${l} ${ENQUEUE}`),[{id:ID,sha:H}],`${l}: enqueue (bound, compared with the evidence)`);
  assert.deepEqual(queueCalls(`${l} ${gql(`mutation{enqueuePullRequest(input:{pullRequestId:"${ID}"}){clientMutationId}}`)}`),[{problem:'unbound'}],`${l}: unbound enqueue`);
  // The hook refuses each: no evidence of a passed merge-check, or the table of writes.
  assert.ok(kindsOf(decide(root,`${l} gh api -X DELETE repos/o/r`)).includes('ghapi.repo'),`${l}: hook, repository delete`);
  assert.ok(kindsOf(decide(root,`${l} ${ENQUEUE}`)).includes('merge.evidence'),`${l}: hook, enqueue`);
 }
});

test('item 1: the Issue rows, and the launcher inside nesting, xargs, find and env -S',t=>{
 const root=repo(t);
 for(const [command,row] of [
  ['mise exec -- gh api -X PUT repos/o/r/pulls/1/merge','merge'],
  ['setsid gh api -X PUT repos/o/r/pulls/1/merge','merge'],
  ['stdbuf -oL gh api -X DELETE repos/o/r','repoDelete'],
  ["sh -c 'setsid gh api -X DELETE repos/o/r'",'repoDelete'],
  ['echo x && $(mise exec -- gh api -X DELETE repos/o/r)','repoDelete'],
  // the words xargs, find -exec and env -S add are not read (fedShape), also behind a launcher
  ['echo repos/o/r | xargs setsid gh api -X DELETE','unread'],
  ['echo -XDELETE | xargs mise exec -- gh api repos/o/r','unread'],
  ["env -S 'setsid gh api -XDELETE' repos/o/r",'unread'],
 ]){
  const rows=writeCalls(command).map(w=>w.row);
  assert.ok(rows.includes(row),`${command}: ${JSON.stringify(rows)}`);
  assert.equal(decide(root,command)?.decision,'deny',command);
 }
 // find -exec runs its command once per file: the command behind a launcher there is read too.
 for(const command of ['find . -exec setsid gh api -X DELETE repos/o/r \\;','find . -exec mise exec -- gh api -X PUT repos/o/r/pulls/1/merge \\;']){
  assert.ok(writeCalls(command).length>0,command);
  assert.equal(decide(root,command)?.decision,'deny',command);
 }
 assert.deepEqual(queueCalls(`find . -exec setsid ${ENQUEUE} \\;`),[{id:ID,sha:H}]);
});

test('item 1: a launcher whose readings are too many is refused where it may hold gh api (DEEP)',()=>{
 // more than the starts a launcher reading follows (each operand not read whole may be the command)
 const many=`mise exec ${Array.from({length:20},(_,k)=>`-q${k} t${k}`).join(' ')} gh api -X DELETE repos/o/r`;
 assert.deepEqual(writeCalls(many),[{row:'unread',what:'deep'}]);
 assert.deepEqual(queueCalls(`mise exec ${Array.from({length:20},(_,k)=>`-q${k} t${k}`).join(' ')} ${ENQUEUE}`),[{problem:'deep'}]);
});

// #2738: the bound is the number of codes read (lexed), not the time taken, so a loaded machine gives the same result. Read
// once per code and level, n launchers read 3n-2 codes (n=8: 22, n=64: 190; n=200 is past the bound of reading, 1 code).
// Read again at every level (without the seen check of ghVisit) n=8 already reads 93 codes, n=12 299: past 3n. The calls
// judged (once per place and the words before it) grow as n² (n=8: 94 and 110, n=64: 6114 and 6242); more readings per
// code (a judge per reading, not per place) would pass 2n².
test('item 1: nested parallel is read once per code and level, within the bounds (CodeRabbit on PR #2705)',()=>{
 for(const n of [8,64,200]){
  const written={},enqueued={};
  const rows=writeCalls(`${'parallel '.repeat(n)}gh api -X DELETE repos/o/r`,0,{count:written}).map(w=>w.row);
  const queued=queueCalls(`${'parallel '.repeat(n)}${gql(`mutation{enqueuePullRequest(input:{pullRequestId:"${ID}"}){clientMutationId}}`)}`,0,{count:enqueued});
  for(const [what,c] of [['writeCalls',written],['queueCalls',enqueued]]){
   assert.ok(c.visits>=1&&c.visits<=3*n,`${n}, ${what}: ${c.visits} codes read`);
   assert.ok(c.judged>=1&&c.judged<=2*n*n,`${n}, ${what}: ${c.judged} calls judged`);
  }
  assert.ok(rows.length>0&&rows.every(r=>['unread','repoDelete'].includes(r)),`${n}: ${[...new Set(rows)]}`);
  assert.ok(queued.length>0&&queued.every(q=>q.problem),`${n}: ${JSON.stringify(queued.slice(0,3))}`);
 }
});

test('item 1: ordinary commands behind a launcher are not refused (reads, views, a feature branch)',t=>{
 const root=repo(t);
 for(const command of [
  'mise exec -- gh api repos/o/r/pulls/1',
  'setsid gh pr view 12 --json title',
  "stdbuf -oL gh api graphql -f query='query{viewer{login}}'",
  'mise exec -- gh api -X POST repos/o/r/issues/1/comments -f body=ok',
  'setsid gh api -X DELETE repos/o/r/git/refs/heads/feature-x',
  'pnpm exec gh issue view 1',
  'mise exec -- npm test',
 ]){
  assert.deepEqual(writeCalls(command),[],command);
  assert.deepEqual(queueCalls(command).filter(q=>q.problem),[],command);
  assert.equal(decide(root,command),null,command);
 }
});

const CR='\r';
// The Issue's rows of GraphQL, and the same kinds of notation written otherwise (新しく止まる).
const GRAPHQL_STOPPED=[
 [`mutation{#c${CR}mergePullRequest(input:{pullRequestId:"x"}){clientMutationId}}`,'merge','a comment ended by CR alone'],
 [`mutation{#c${CR}\nmergePullRequest(input:{pullRequestId:"x"}){clientMutationId}}`,'merge','a comment ended by CRLF'],
 [`mutation{a:addComment(input:{subjectId:"x",body:"""\\""" """}){clientMutationId} b:mergePullRequest(input:{pullRequestId:"x",commitBody:"""z"""}){clientMutationId}}`,'merge','a block string holding \\"""'],
 [`mutation{a:addComment(input:{subjectId:"x",body:"\\" mergePullRequest"}){clientMutationId} deleteRepository(input:{repositoryId:"R"}){clientMutationId}}`,'repoDelete','an escaped quote in a string'],
 ['mutation{createRef(input:{repositoryId:"x",name,:"refs/heads/main",oid:"y"}){clientMutationId}}','default','a comma before the colon'],
 ['mutation{createRef,(input:{repositoryId:"x",name:"refs/heads/main",oid:"y"}){clientMutationId}}','default','a comma before the arguments'],
 ['mutation{createRef(,input,:,{,name,:,"refs/heads/main",},),{clientMutationId}}','default','commas everywhere'],
 ['mutation,{x,:,createRef(input:{name:"main"}){clientMutationId}}','default','a comma in an alias'],
 [`mutation{createRef(input:{name${CR}:${CR}"refs/heads/master"}){clientMutationId}}`,'default','CR as white space'],
 ['\uFEFFmutation{createRef(input:{name:"refs/heads/main"}){clientMutationId}}','default','a byte order mark'],
 ['mutation{mergeBranch(input:{repositoryId:"x",base,:"main",head:"f"}){clientMutationId}}','default','mergeBranch with a comma'],
 ['mutation{updateRef(input:{refId:"r",oid:"o",force,:,true}){clientMutationId}}','force','updateRef force with commas'],
 ['mutation($n:String,="refs/heads/main",){createRef(input:{name:$n}){clientMutationId}}','default','a variable default with commas'],
 // a name not read is refused (unread): absent, a block string, an escape, an enum, an object whose input is a variable
 ['mutation{createRef(input:{repositoryId:"x",oid:"y"}){clientMutationId}}','unread','createRef without name'],
 ['mutation{createRef{clientMutationId}}','unread','createRef without arguments'],
 ['mutation{createRef(input:{name:"""refs/heads/main"""}){clientMutationId}}','unread','a name in a block string'],
 ['mutation{createRef(input:{name:"refs/heads/ma\\u0069n"}){clientMutationId}}','unread','a name with an escape'],
 ['mutation{createRef(input:{name:main}){clientMutationId}}','unread','a name that is no string'],
 ['mutation($i:CreateRefInput!){createRef(input:$i){clientMutationId}}','unread','the input given whole by a variable'],
 // a document that cannot be split into tokens is not read
 ['mutation{createRef(input:{name:"refs/heads/x}){clientMutationId}}','unread','an unterminated string'],
 ['mutation{addComment(input:{body:"a"}){clientMutationId} ~ }','unread','a character GraphQL has no token for'],
 ['mutation{addComment(input:{n:01}){clientMutationId}}','unread','a number with a leading zero'],
 ['mutation{addComment(input:{n:1x}){clientMutationId}}','unread','a number followed by a name'],
 ['mutation{createRef(input:{name:"refs/heads/main"}{clientMutationId}}','unread','arguments that do not close'],
];
// Written otherwise, the same documents only read or write a feature branch (passes).
const GRAPHQL_PASSED=[
 ['query{viewer{login}}','a plain query'],
 ['{repository(owner:"o",name:"r"){defaultBranchRef{name}}}','a query shorthand, a key named name'],
 [`mutation{addComment(input:{subjectId:"x",body:"""mergePullRequest(input:{}) \\""" deleteRepository"""}){clientMutationId}}`,'a block string that mentions the names'],
 [`mutation{addComment(input:{subjectId:"x",body:"ok"}){clientMutationId}} # mergePullRequest deleteRepository`,'a comment that mentions the names'],
 [`mutation{#mergePullRequest${CR}addComment(input:{subjectId:"x",body:"ok"}){clientMutationId}}`,'a comment ended by CR'],
 ['mutation{createRef(input:{repositoryId:"x",name,:"refs/heads/feature-x",oid:"y"}){clientMutationId}}','a feature branch with commas'],
 ['mutation,{mergeBranch(input:{repositoryId:"x",base:"feature-x",head:"f"}){clientMutationId}}','mergeBranch into a feature branch'],
 ['mutation{updateRef(input:{refId:"r",oid:"o",force,:,false}){clientMutationId}}','force false is read as refs (an id)'],
 ['query{viewer{login}} "unterminated','no mutation in the text at all'],
];

test('item 2: GraphQL is read by its tokens as the spec splits them (新しく止まる)',t=>{
 const root=repo(t);
 for(const [doc,row,why] of GRAPHQL_STOPPED){
  const got=writeCalls(gql(doc)).map(w=>w.row);
  assert.deepEqual(got,[row],`${why}: ${JSON.stringify(got)}`);
  // The exec-time shim reads the same table on the argv.
  assert.equal(shimShape('gh',['api','graphql','-f',`query=${doc}`])!==null||row==='merge',true,`${why}: shim`);
  assert.equal(decide(root,gql(doc))?.decision,'deny',why);
 }
});

test('item 2: documents that only read, or write a feature branch, pass however they are written',t=>{
 const root=repo(t);
 for(const [doc,why] of GRAPHQL_PASSED){
  const rows=writeCalls(gql(doc)).map(w=>w.row);
  if(why.startsWith('force false'))assert.deepEqual(rows,['refs'],why);
  else{assert.deepEqual(rows,[],`${why}: ${JSON.stringify(rows)}`);assert.equal(decide(root,gql(doc)),null,why);}
 }
});

test('item 2: the tokens follow the spec (ignored commas, line terminators, block strings, numbers)',()=>{
 const kinds=doc=>graphqlTokens(doc)?.map(t=>t.kind==='punct'||t.kind==='name'?t.text:t.kind);
 assert.deepEqual(kinds('a,b\r#c\rd\r\n#e\nf'),['a','b','d','f']);
 assert.deepEqual(kinds('x:"""a\\"""b""" y:"" z:"""""" w:"a\\"b"'),['x',':','block','y',':','string','z',':','block','w',':','string']);
 assert.deepEqual(kinds('n:-1.5e3 m:0 ...on @d $v [!] = |&'),['n',':','float','m',':','int','...','on','@','d','$','v','[','!',']','=','|','&']);
 for(const bad of ['"a','"""a','"a\nb"','..','1.','1e','01','1a','-x','~','é','"\\q"','"\\u12"'])assert.equal(graphqlTokens(bad),null,JSON.stringify(bad));
});

test('item 2: the merge queue binding reads the same tokens',()=>{
 const doc=d=>`gh api graphql -f query='${d}' -f id=${ID} -f h=${H}`;
 // commas and comments GraphQL ignores keep the guided shape
 assert.deepEqual(queueCalls(doc('mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest,(input:{pullRequestId:$id,,expectedHeadOid:$h,}){clientMutationId}}')),[{id:ID,sha:H}]);
 assert.deepEqual(queueCalls(doc(`mutation($id:ID!,$h:GitObjectID!){#x${CR}enqueuePullRequest(input:{pullRequestId:$id expectedHeadOid:$h}){clientMutationId}}`)),[{id:ID,sha:H}]);
 for(const [d,why] of [
  [`mutation{enqueuePullRequest(input:{pullRequestId:"""${ID}""",expectedHeadOid:"${H}"}){clientMutationId}}`,'a block string id'],
  [`mutation{enqueuePullRequest(input:{pullRequestId:"${ID}\\u0041",expectedHeadOid:"${H}"}){clientMutationId}}`,'an escape in the id'],
  [`mutation{enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}" "x}){clientMutationId}}`,'a document that cannot be split'],
  [`mutation{x:addComment(input:{body:"""enqueuePullRequest"""}){clientMutationId}}`,'the name in a block string only'],
  [`mutation{#enqueuePullRequest${CR}enqueuePullRequest(input:{pullRequestId:"${ID}",expectedHeadOid:"${H}"}){clientMutationId}}`,'the name twice'],
 ])assert.deepEqual(queueCalls(doc(d)),[{problem:'unbound'}],why);
});

const EXIT=/ownerは、指摘の内容を読んだうえで、GitHubで自分でmergeできる[\s\S]*配布物[\s\S]*配布元のIssue/;
test('item 3: a refusal on a review item names the owner\'s way out; other refusals do not',t=>{
 const merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 for(const unmet of [['openFindings'],['reviewEvidence'],['threads'],['requiredChecks','threads']]){
  const root=repo(t);
  revokeFailed(['o/r','12','--head',H],{cwd:root,now:T0,outcome:{unmet,undetermined:[]}});
  const d=decide(root,merge);
  assert.equal(d?.decision,'deny',unmet.join());
  assert.match(d.reason,EXIT,unmet.join());
  assert.ok(d.reason.includes(REVIEW_EXIT));
 }
 for(const unmet of [['requiredChecks'],['head'],['reviewedHead']]){
  const root=repo(t);
  revokeFailed(['o/r','12','--head',H],{cwd:root,now:T0,outcome:{unmet,undetermined:[]}});
  const d=decide(root,merge);
  assert.equal(d?.decision,'deny');assert.doesNotMatch(d.reason,EXIT,unmet.join());
 }
 // A refusal that cannot tell the failure is this PR's (an enqueue names a node id; a merge without a number, the current
 // branch) does not name the way out: another PR with the same HEAD may have failed on its own findings (CodeRabbit on
 // PR #2705)
 for(const command of [`gh pr merge --merge --match-head-commit ${H}`,ENQUEUE]){
  const root=repo(t);
  revokeFailed(['o/r','12','--head',H],{cwd:root,now:T0,outcome:{unmet:['openFindings'],undetermined:[]}});
  const d=decide(root,command);
  // the note of the failure record is still given (so the exit is left out by the PR condition, not by a missing note)
  assert.equal(d?.decision,'deny',command);assert.match(d.reason,/満たされていない条件がある（openFindings）/,command);assert.doesNotMatch(d.reason,EXIT,command);
 }
 // The HEAD binding and the gh api merge route keep their own reasons.
 const root=repo(t);
 assert.doesNotMatch(decide(root,'gh pr merge 12 --merge').reason,EXIT);
 assert.doesNotMatch(decide(root,'gh api -X PUT repos/o/r/pulls/12/merge').reason,EXIT);
 // The text gives no switch and no Issue number.
 assert.doesNotMatch(REVIEW_EXIT,/ASC_MERGE|#\d/);
});

test('item 3: merge-check names the same way out when a review item is unmet, and not for CI',()=>{
 const check=w=>mergeCheck({repo:'o/r',pr:7,head:SHA,base:'main',reviewed:SHA},{runner:runner(w),sleep:()=>{}});
 const thread=world();thread.threads[0].isResolved=false;
 const r=check(thread);
 assert.equal(r.passed,false);assert.equal(r.blocking.ownerExit,REVIEW_EXIT);
 const ci=world();ci.runs[0].conclusion='failure';ci.rollup[0].conclusion='FAILURE';
 const c=check(ci);
 assert.equal(c.passed,false);assert.equal(c.blocking.ownerExit,undefined);
 assert.equal(check(world()).blocking,undefined);
});

test('an irreversible deletion stays refused',t=>{
 const root=repo(t);
 assert.equal(decide(root,'rm -rf /')?.decision,'deny');
 assert.equal(decide(root,'rm -rf ~')?.decision,'deny');
 // the gh api forms of an irreversible deletion are refused behind a launcher too (item 1)
 assert.equal(decide(root,'setsid gh api -X DELETE repos/o/r')?.decision,'deny');
});

test('ghWriteShape stays a function of the words (no file, no shell)',()=>{
 assert.deepEqual(ghWriteShape(['gh','api','graphql','-f','query=mutation{createRef,(input:{name:"main"}){clientMutationId}}']),{row:'default',what:'gh api graphql'});
});
