// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * #2720 (#2681 item 8): a `gh api` call whose words refer to a variable the same Bash command fixes (a literal
 * assignment, a literal for list: src/literal-vars.mjs) is judged as the call with the value written in it: a read
 * passes (no ghapi.unread), a write row and an enqueuePullRequest are judged as written. A value the text does not
 * fix, and an unquoted value that may split, stay unread.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeCalls,queueCalls,ghWriteDecision} from '../src/merge-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';

const H='0123456789abcdef0123456789abcdef01234567',ID='PR_kwDOtest7';
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const write=command=>ghWriteDecision(call(command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
const whole=command=>toolDecision(call(command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
const MUTATION='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){clientMutationId}}';

const READS=[
 'PREFIX=o/r; gh api repos/$PREFIX/pulls',
 'for id in 101 102; do gh api repos/o/r/actions/runs/$id/jobs --jq \'.jobs[].name\'; done',
 'for id in 101 102; do gh api repos/o/r/actions/runs/${id}/jobs; done',
 'P=12; gh api repos/o/r/pulls/$P/reviews -q \'.[].state\'',
 'J=55; gh api repos/o/r/check-runs/$J/annotations',
 'for p in 12 13; do gh api repos/o/r/issues/$p/comments --paginate -q \'.[].body\'; done',
 // GraphQL whose query holds a fixed value
 'for t in PRRT_a PRRT_b; do gh api graphql -f query="{node(id:\\"$t\\"){id}}" --jq .data; done',
 'N=12; gh api graphql -f query="query{repository(owner:\\"o\\",name:\\"r\\"){pullRequest(number:$N){reviewThreads(first:50){nodes{isResolved}}}}}"',
 // a GraphQL mutation that is no merge route, with a fixed thread id
 'T=PRRT_a; gh api graphql -f query="mutation{resolveReviewThread(input:{threadId:\\"$T\\"}){thread{isResolved}}}"',
];

test('#2720: a gh api read whose words refer to a fixed variable is read with the value (no ghapi.unread, no queue refusal)',()=>{
 for(const c of READS){
  assert.deepEqual(writeCalls(c),[],c);
  assert.deepEqual(queueCalls(c),[],c);
  assert.equal(write(c),null,c);
  assert.equal(whole(c),null,c);
 }
});

for(const [expected,prefixes] of [
 ['pass',[
  'if a; then b; else c; fi;',
  'if a; then b; elif c; then d; fi;',
  'if a\nthen b\nelif c\nthen d\nelif e\nthen f\nelse g\nfi >out\n',
  'while a; do if b; then c; else d; fi; done;',
  'while a; do b; done;', 'until a; do b; done 2>&1;',
  'for i in 1 2; do a; done;', 'for i\nin a b\ndo c\ndone\n',
  'for i; do a; done;', 'for i do a; done;',
  '(cd /tmp; ls);', '(cd /tmp; ls) >out;',
  'if (a); then ! (b); else (c); fi;', 'while (a); do (b); done;',
  '! ls;', '!\nls;', 'ls | head;', 'git status 2>&1 | tail -1;',
  '"ls";', 'G=ls; "$G";', 'a:b;',
 ]],
 ['ghapi.unread',[
  '{ a; b; };', '{ a; b; } >out;', 'case a in a) b;; esac;', 'set -e;',
  '[ -f x ] &&', 'sleep 1 &', 'G=read; "$G" P;',
 ]],
])for(const pre of prefixes){
 test(`#2826: foregroundLists is not stricter than main: ${JSON.stringify(pre)}`,()=>{
  const d=whole(`${pre} P=12; gh api repos/o/r/pulls/$P/reviews`);
  if(expected==='pass')assert.equal(d,null);
  else{
   assert.equal(d?.decision,'deny');
   assert.deepEqual([...d.kinds],[expected]);
  }
 });
}

for(const command of [
 "P=12 && gh api repos/o/r/pulls/$P/comments | jq '.[].body'",
 'P=12 && true | cat; gh api repos/o/r/pulls/$P/reviews',
 'P=12 && true |& cat; gh api repos/o/r/pulls/$P/reviews',
]){
 test(`#2826: gh api reads a variable assigned outside the pipeline: ${command}`,()=>{
  assert.equal(whole(command),null);
 });
}

test('#2826: gh api rejects an assignment in a pipeline or a background list',()=>{
 const api='gh api repos/o/r/pulls/$P/reviews';
 assert.equal(whole(`P=12 && true; ${api}`),null);
 for(const pre of ['P=12 && true &','P=12 && true | cat &','P=12 | cat;','true | P=12;','P=12 |& cat;','true |& P=12;',
  'P=12 && if a; then b; elif c; then d; else e; fi &','P=12 || (a; b) >out &']){
  const d=whole(`${pre} ${api}`);
  assert.equal(d?.decision,'deny',pre);
  assert.deepEqual([...d.kinds],['ghapi.unread'],pre);
 }
});

test('#2826: [ … ] and test only preserve literal values for a merge HEAD, not gh api',()=>{
 for(const c of [
  'M=GET; [ -n x ]; gh api -X $M repos/o/r',
  'M=GET && [ "$(echo GET)" = $M ] && gh api -X $M repos/o/r',
  'M=GET; test -n "$M"; gh api -X $M repos/o/r',
  'P=12; [ -n $P ] && gh api -X PUT repos/o/r/pulls/$P/merge',
 ])assert.deepEqual([...write(c)?.kinds??[]],['ghapi.unread'],c);
});

test('#2826: an unquoted endpoint that can split into extra arguments stays unread',()=>{
 for(const c of [
  'gh api repos/$R/pulls/1 --jq .head.sha',
  'D=-; X=Rx; declare "${X:0:1}=o/r ${D}XDELETE"; gh api repos/$R',
  'echo "o/r -XDELETE"; gh api repos/$_',
 ]){
  const d=write(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual([...d.kinds],['ghapi.unread'],c);
 }
});

test('#2720: a value that makes a write row or an enqueue is judged as written',()=>{
 // the merge route, a forced ref, a default branch: refused as if written
 for(const [c,kind] of [
  ['P=12; gh api -X PUT repos/o/r/pulls/$P/merge','ghapi.merge'],
  ['for p in 12; do gh api -X PUT repos/o/r/pulls/$p/merge; done','ghapi.merge'],
  ['B=main; gh api -X PATCH repos/o/r/git/refs/heads/$B -f sha=x -F force=true','ghapi.force'],
  ['EP=repos/o/r/pulls/12/merge; gh api -X PUT $EP','ghapi.merge'],
 ]){
  const d=write(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual([...d.kinds],[kind],c);
 }
 // one value of a literal for list that writes refuses the command
 assert.equal(write('for e in repos/o/r/pulls/12/comments repos/o/r/pulls/12/merge; do gh api -X PUT $e; done')?.decision,'deny');
 // an enqueue whose ids are fixed is read and bound (compared with the evidence by the merge hook)
 assert.deepEqual(queueCalls(`I=${ID}; S=${H}; gh api graphql -f query='${MUTATION}' -f id=$I -f h=$S`),[{id:ID,sha:H}]);
 assert.deepEqual(queueCalls(`Q='${MUTATION}'; gh api graphql -f query="$Q" -f id=${ID} -f h=${H}`),[{id:ID,sha:H}]);
});

test('#2720: a value the text does not fix, or an unquoted value that may split or glob, stays unread',()=>{
 for(const c of [
  'for id in $(gh run list --json databaseId -q \'.[].databaseId\'); do gh api repos/o/r/actions/runs/$id/jobs; done',
  'id=$(gh run list -L1 --json databaseId -q \'.[0].databaseId\'); gh api repos/o/r/actions/runs/$id/jobs',
  'gh run list | while read id; do gh api repos/o/r/actions/runs/$id/jobs; done',
  'R=\'o/r -X DELETE\'; gh api repos/$R/pulls/1/comments',
  'R=\'o/*\'; gh api repos/$R/pulls/1/comments',
  'test -f x && P=12; gh api repos/o/r/pulls/$P/reviews',
  'P=12; read P; gh api repos/o/r/pulls/$P/reviews',
  'P=12; bash -c \'gh api repos/o/r/pulls/$P/reviews\'',
  // names the shells tie to other state (zsh: PROMPT and PS1, psvar and PSVAR), arithmetic, printf %n and a glob
  // qualifier after a quoted word (#2732) leave the value unfixed
  'PROMPT=GET; PS1=DELETE; gh api -X $PROMPT repos/o/r/pulls/1',
  'psvar=GET; PSVAR=DELETE; gh api -X $psvar repos/o/r/pulls/1',
  'M=GET; X=abc; : "${X:M=1}"; gh api -X $M repos/o/r/pulls/1',
  'M=GET; printf \'%n\' M; gh api -X $M repos/o/r/pulls/1',
  'M=GET; : "/"(e:"M=DELETE":); gh api -X $M repos/o/r/pulls/1',
 ])assert.equal(write(c)?.decision,'deny',c);
 for(const c of [
  // an assignment in a pipe, in ( ) or in a loop body, a prefix assignment, unset, eval, IFS= and a for list given
  // by a variable leave the value unfixed for gh api too (the same forms the shared resolver tests via gh pr merge)
  'echo x | P=12; gh api repos/o/r/pulls/$P/reviews',
  '(P=12); gh api repos/o/r/pulls/$P/reviews',
  'for x in 1; do P=12; done; gh api repos/o/r/pulls/$P/reviews',
  'P=12 gh api repos/o/r/pulls/$P/reviews',
  'P=12; unset P; gh api repos/o/r/pulls/$P/reviews',
  'P=12; eval "P=1/merge"; gh api repos/o/r/pulls/$P/reviews',
  'IFS=/; P=12; gh api repos/o/r/pulls/$P/reviews',
  'IDS="12 13"; for id in $IDS; do gh api repos/o/r/pulls/$id/reviews; done',
 ]){
  // refused because the call stays unread, not for another reason (review 002 L1)
  const d=write(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual([...d.kinds],['ghapi.unread'],c);
 }
 for(const c of [
  'for t in $(cat ids); do gh api graphql -f query="{node(id:\\"$t\\"){id}}"; done',
  'T=$(gh api graphql -f query=\'{viewer{login}}\' -q .data); gh api graphql -f query="{node(id:\\"$T\\"){id}}"',
 ]){
  assert.deepEqual(queueCalls(c).map(q=>q.problem),['unreadable'],c);
  assert.equal(whole(c)?.decision,'deny',c);
 }
});
