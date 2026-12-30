/**
 * #2720 (#2681 item 8): a `gh api` call whose words refer to a variable the same Bash command fixes (a literal
 * assignment, a literal for list: src/literal-vars.mjs) is judged as the call with the value written in it: a read
 * passes (no ghapi.unread), a write row and an enqueuePullRequest are judged as written. A value the text does not
 * fix stays unread for writes. #2826: a variable path alone no longer makes a read a write.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writeCalls,queueCalls,ghWriteDecision} from '../src/merge-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';

const H='0123456789abcdef0123456789abcdef01234567',ID='PR_kwDOtest7';
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const write=command=>ghWriteDecision(call(command),{env:{}});
const whole=command=>toolDecision(call(command),{env:{}});
const MUTATION='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){clientMutationId}}';

const READS=[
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

test('#2826: [ … ] and test only preserve literal values for a merge HEAD, not gh api',()=>{
 for(const c of [
  'M=GET; [ -n x ]; gh api -X $M repos/o/r',
  'M=GET && [ "$(echo GET)" = $M ] && gh api -X $M repos/o/r',
  'M=GET; test -n "$M"; gh api -X $M repos/o/r',
  'P=12; [ -n $P ] && gh api -X PUT repos/o/r/pulls/$P/merge',
 ])assert.deepEqual([...write(c)?.kinds??[]],['ghapi.unread'],c);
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

test('#2826: reads with an unquoted path pass even when the text does not fix the variable',()=>{
 for(const c of [
  'R=$(printf "o/r %sXDELETE" -); gh api repos/$R',
  'id=$(gh run list -q .x); gh api repos/o/r/actions/runs/$id/jobs',
  'for r in $(cat ids); do gh api repos/o/r/actions/runs/$r/jobs; done',
  'read other; gh api repos/$R',
  'getopts a: other arg; gh api repos/$R',
  'printf -v OTHER %s x; gh api repos/${R}/issues',
  'for id in $(gh run list --json databaseId -q \'.[].databaseId\'); do gh api repos/o/r/actions/runs/$id/jobs; done',
  'id=$(gh run list -L1 --json databaseId -q \'.[0].databaseId\'); gh api repos/o/r/actions/runs/$id/jobs',
  'gh run list | while read id; do gh api repos/o/r/actions/runs/$id/jobs; done',
  'while read -r id; do gh api repos/o/r/actions/runs/$id/jobs; done < <(gh run list -L1)',
  'read -r id < <(gh run list --failed); gh api repos/o/r/actions/runs/$id/jobs',
  'while read other; do echo ok; done <<< "x -"; gh run list | read id; gh api repos/o/r/actions/runs/$id/jobs',
  'id=`gh run list -L1 --json databaseId`; gh api repos/o/r/actions/runs/$id/jobs',
  ...['export','local','declare','readonly'].map(cmd=>`${cmd} R="$(cat repo)"; gh api repos/$R`),
  'R="`cat repo`"; gh api repos/$R',
  'read other; for R in $(cat ids); do gh api repos/$R; done',
  'gh api repos/$R; declare R=x; read other',
  'R=o/r; R="o"/other; gh api repos/${R:?}',
  'bash -c \'R=o/r; gh api repos/$R\'',
  'R=o/r; echo $(gh api repos/$R)',
  'for id in 4729980599 4729980593; do gh api repos/techbeansjp-free/AGENTS.md/pulls/comments/$id -q \'.body\' | grep -v "^<"; done',
  'for p in 1 2; do gh api repos/o/r/pulls/$p/comments --paginate -q ".[]"; done',
  'R=o/r; gh api repos/$R/pulls; rm -f x',
  'gh api repos/$R/pulls/1 --jq .head.sha',
  'gh api repos/${R}/runs/$id.json',
  'gh api repos/$R/pulls -q .',
  'test -e x && P=12; gh api repos/o/r/pulls/$P/reviews',
  'P=12; bash -c \'gh api repos/o/r/pulls/$P/reviews\'',
 ])assert.equal(write(c),null,c);
});

for(const c of [
 'for id in 4729980599 4729980593; do gh api repos/techbeansjp-free/AGENTS.md/pulls/comments/$id -q \'.body\' | grep -v "^<\\|^$"; done',
 'read other; gh api repos/techbeansjp-free/AGENTS.md/pulls/$id',
 'read other; gh api repos/$R/pulls/1; gh run rerun $x --failed',
 'read other; gh api repos/$R; echo --methods --fields --raw-fields --inputs',
])test(`#2826: hyphenated words do not introduce write options in ${c}`,()=>{
 assert.equal(write(c),null);
});

for(const c of [
 'echo "o/r -XDELETE"; gh api repos/$_',
 '[[ "o/r -XDELETE" =~ .* ]]; gh api repos/$BASH_REMATCH',
 'getopts x: o -x "o/r -XDELETE"; gh api repos/$OPTARG',
 'X=1; echo -XDELETE; gh api repos/$R',
 'gh api repos/$R; echo "-"XDELETE',
 'bash -c \'echo "-X"DELETE\'; gh api repos/$R',
 'echo --input=file; bash -c \'gh api repos/$R\'',
 'echo $(echo -XDELETE); gh api repos/$R',
 'test -f x && P=12; gh api repos/o/r/pulls/$P/reviews',
 'S=" "; R=o/r$S-XDELETE; gh api repos/$R',
 'S=" "; R=o/r${S}-XDELETE; gh api repos/$R',
 'S=" "; D=-; R=o/r$S$D"XDELETE"; gh api repos/$R',
 'R=\'o/*\'; gh api repos/$R/pulls/1/comments',
 'R=o/r$(cat suffix); gh api repos/$R',
 'R=$(cat repo); gh api repos/$R; rm -f x',
 'R=$(echo "o/r --method"; echo DELETE); gh api repos/$R',
 '((x=1-R++)); gh api repos/$R',
 'R=o/r; bash -c \'R=$other\'; gh api repos/$R',
 'echo $(read R); gh api repos/$R',
 'R=o/r; unset R; gh api repos/$R',
 'declare -x R=$(cat repo); gh api repos/$R',
 'declare -n alias=R; gh api repos/$R',
 'typeset R=x; gh api repos/$R',
 'export R; gh api repos/$R',
 'select R in a b; do gh api repos/$R; done',
 'for R in $(cat ids) other; do gh api repos/$R; done',
 'for R in "$(cat ids)"; do gh api repos/$R; done',
 'for R in `cat ids`; do gh api repos/$R; done',
 'for R in $list; do gh api repos/$R; done',
 'cat ids | read -r R < ids; gh api repos/$R',
 'read R 3< <(cat ids); gh api repos/$R',
 'while read R; do gh api repos/$R; done < ids',
 'echo "${!alias}"; gh api repos/$R',
 'printf -vR %s x; gh api repos/$R',
 'getopts a: other R; gh api repos/$R',
 'R="o/r -"; gh api repos/${R}XDELETE',
 'R="o/r "; gh api repos/${R}-XDELETE',
 'R="o/r --"; gh api repos/${R}method=DELETE',
 'A="o/r -"; B=XDELETE; gh api repos/$A$B',
 'R=o/r; R+=" -"; R+="XDELETE"; gh api repos/$R',
 'gh api repos/$R"XDELETE"',
 'gh api repos/${R}2',
 'gh api repos/${R}"-foo"',
 'gh api repos/$R?key=-XDELETE',
 "R='-XDELETE repos/o/r'; read other; gh api $R",
 'R="o/r -"; gh api repos/$R',
 'R="-other value"; gh api repos/$R',
 ...['export','declare','local','readonly'].map(cmd=>`${cmd} R="o/r "-; gh api repos/$R`),
 'for R in "o/r -" other; do gh api repos/$R; done',
 'read -r R <<< "o/r -"; gh api repos/$R',
 'read R <<EOF\no/r -\nEOF\ngh api repos/$R',
 'while read R; do gh api repos/$R; done <<< "o/r -"',
 'while read other; do echo ok; done < <(cat ids); read R; gh api repos/$R',
 '{ read R; gh api repos/$R; } <<< "o/r -"',
 'R=(o/r other); gh api repos/$R',
 'declare -n R=other; gh api repos/$R',
 'eval "R=o/r"; gh api repos/$R',
 'source vars; gh api repos/$R',
 '. vars; gh api repos/$R',
 'echo -XDELETE | while read -r R; do gh api repos/$R; done',
 'gh run list | read R; gh api repos/$R; rm -f x',
 ...['--field=x','--raw-field x','--input=file','--method'].map(opt=>`gh run list | read R; gh api repos/$R; echo ${opt}`),
 'R=`echo "o/r --method=DELETE"`; gh api repos/$R',
 'R=$(echo --field); gh api repos/$R',
 'R="o/r "-XDELETE; gh api repos/$R',
 "R='o/r -'XDELETE; gh api repos/$R",
 'IFS=,; R=o/r,-XDELETE; gh api repos/$R',
 'R="o/r "--method=DELETE; gh api repos/$R',
 'R="o/r "-X; gh api repos/$R"DELETE"',
 'export R="o/r "-XDELETE; bash -c \'gh api repos/$R\'',
 'R=o/r\\ -\\XDELETE; gh api repos/${R}',
 'R=$(echo "o/r -XDELETE"); gh api repos/$R',
 'R=$(echo "o/r "-XDELETE); gh api repos/$R',
 'echo "$IFS"; gh api repos/$R',
 "R=$'o/r \\x2d\\x58DELETE'; gh api repos/$R",
 "echo $'ok'; gh api repos/$R",
 ...['export','declare','local','readonly'].map(cmd=>`${cmd} R="o/r -f"key=value; gh api repos/$R`),
 'for R in "o/r "--input=file; do gh api repos/$R; done',
 'read -r R <<< "o/r "-Fkey=value; gh api repos/$R',
 'P=12; read P; gh api repos/o/r/pulls/$P/reviews',
 'read -r first R; gh api repos/$R',
 'read; gh api repos/$REPLY',
 'R[0]=x; gh api repos/$R',
 ': "${R:=x}"; gh api repos/$R',
 'printf -v R %s x; gh api repos/${R:?}',
 'mapfile -t R; gh api repos/$R',
 'readarray R; gh api repos/$R',
 'getopts a: R; gh api repos/$ORG/${R}',
])test(`#2826: keep a split endpoint unread for ${c}`,()=>{
 const d=write(c);
 assert.equal(d?.decision,'deny');
 assert.deepEqual([...d.kinds],['ghapi.unread']);
});

test('#2826: shell parameters are not environment inputs even without a written marker',()=>{
 for(const name of [
  '_','BASH_REMATCH','OPTARG','OPTIND','REPLY','reply','MATCH','match','MBEGIN','MEND','mbegin','mend',
  'MAPFILE','COPROC','COPROC_PID','PIPESTATUS','FUNCNAME','COMP_CWORD','COMP_KEY','COMP_LINE','COMP_POINT',
  'COMP_TYPE','COMP_WORDBREAKS','COMP_WORDS','HISTFILE','READLINE_LINE','ZSH_SCRIPT','PWD','path',
  '1','0','@','*','?','#','!','$','-',
 ]){
  const c=`gh api repos/$${name}`;
  assert.deepEqual([...write(c)?.kinds??[]],['ghapi.unread'],c);
 }
 for(const c of ['gh api repos/$ORG/${REPLY:?}','gh api repos/${BASH_REMATCH}','MAPFILE=o/r; gh api repos/$MAPFILE'])
  assert.deepEqual([...write(c)?.kinds??[]],['ghapi.unread'],c);
});

test('#2720: a method or write whose value the text does not fix stays unread',()=>{
 for(const c of [
  'R=\'o/r -X DELETE\'; gh api repos/$R/pulls/1/comments',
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
  const d=write(c.replace('gh api ','gh api -X PUT '));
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
