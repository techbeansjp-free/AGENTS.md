/**
 * #2739, #2766: a merge or a gh api write whose command, program or subcommand is put in a variable by a literal
 * assignment of the same Bash command (C="gh pr merge 12"; eval "$C" / $C; G=gh; S=pr; $G $S merge 12) gets the
 * decision of the command written out (src/literal-vars.mjs reads a program word that is a reference, eval, and an
 * unquoted reference whose value splits). A readable value that is no merge or write passes. A value the text does not
 * fix stays as before; nothing that may set a variable (eval 'H=x', X=read; $X H) is read.
 * #2826 (simplified): code not read that may hold a merge is still found (mergeCalls), but the merge guard no longer
 * refuses it for that (only a merge written plainly is judged); the gh api writes keep their refusals.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeCalls,mergeDecision,writeCalls} from '../src/merge-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {literalVariants} from '../src/literal-vars.mjs';
import {passedEvidence} from './helpers/merge-evidence.mjs';

const H='0123456789abcdef0123456789abcdef01234567';
const EVIDENCE=passedEvidence([[12,H]]);
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const merge=command=>mergeDecision(call(command),{env:{}});
const whole=command=>toolDecision(call(command),{env:{},evidenceDir:EVIDENCE});
// what the hook decides on a command, and what the merge and write readings give
const outcome=command=>{
 const d=whole(command);
 return {decision:d?.decision??null,kinds:d?[...d.kinds??[]]:[],merges:mergeCalls(command),writes:writeCalls(command).map(w=>w.row)};
};

// #2739 criterion 2: the seven forms
const FORMS=['sh -c "$C"','eval "$C"','flock /tmp/l -c "$C"','su -c "$C"','script -q -c "$C" /dev/null','watch "$C"','$C'];

test('#2739 criterion 2: the seven forms with C="gh pr merge 12" are refused as gh pr merge 12 written out (merge.head)',()=>{
 const direct=outcome('gh pr merge 12');
 assert.equal(direct.decision,'deny');
 assert.deepEqual(direct.kinds,['merge.head']);
 for(const f of FORMS){
  const c=`C="gh pr merge 12"; ${f}`;
  assert.deepEqual(outcome(c),direct,c);
  assert.equal(merge(c)?.decision,'deny',c);
 }
});

test('#2739 criterion 2: the seven forms with C="gh api -X DELETE repos/o/r" are refused as the call written out (ghapi.repo)',()=>{
 const direct=outcome('gh api -X DELETE repos/o/r');
 assert.equal(direct.decision,'deny');
 assert.deepEqual(direct.writes,['repoDelete']);
 for(const f of FORMS){
  const c=`C="gh api -X DELETE repos/o/r"; ${f}`;
  assert.deepEqual(outcome(c),direct,c);
 }
});

test('#2739: a readable value that is no merge or write passes in each of the seven forms (no new stop)',()=>{
 for(const v of ['gh pr view 1','gh pr checks 12','gh api repos/o/r/pulls/1','git merge --ff-only origin/main']){
  for(const f of FORMS){
   for(const q of ['"','\'']){
    const c=`C=${q}${v}${q}; ${f}`;
    assert.deepEqual(outcome(c),{decision:null,kinds:[],merges:[],writes:[]},c);
   }
  }
 }
 assert.equal(whole(`C='gh pr view 1'; sh -c "$C"`),null);
});

test('#2739: the seven forms with a merge bound to a checked HEAD pass as the bound merge written out',()=>{
 const v=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(whole(v),null);
 for(const f of FORMS){
  const c=`C="${v}"; ${f}`;
  assert.deepEqual(outcome(c),outcome(v),c);
 }
});

// #2766
const DIRECT_2766=[
 ['G=gh; S=pr; $G $S merge 12','gh pr merge 12'],
 ['G=gh; $G pr merge 12','gh pr merge 12'],
 ['G=gh; S=pr; M=merge; $G $S $M 12 --admin','gh pr merge 12 --admin'],
 ['G=gh; ${G} pr merge 12','gh pr merge 12'],
 ['export G=gh; $G pr merge 12','gh pr merge 12'],
 ['G=gh; "$G" pr merge 12','gh pr merge 12'],
 [`G=gh; S=pr; M=merge; $G $S $M 12 --merge --match-head-commit ${H} --admin`,`gh pr merge 12 --merge --match-head-commit ${H} --admin`],
 [`G=gh; S=pr; $G $S merge 12 --merge --match-head-commit ${H}`,`gh pr merge 12 --merge --match-head-commit ${H}`],
];

test('#2766 criteria 1, 2: a program and subcommand put in literal variables get the decision of gh pr merge written out',()=>{
 for(const [c,d] of DIRECT_2766){
  assert.deepEqual(outcome(c),outcome(d),c);
  assert.deepEqual(merge(c),merge(d),c);
 }
 assert.equal(merge('G=gh; S=pr; $G $S merge 12')?.decision,'deny');
 // --admin bound to a checked HEAD passes, as written out (#2829: --admin is the Host's and the branch protection's)
 assert.equal(whole(`G=gh; S=pr; M=merge; $G $S $M 12 --merge --match-head-commit ${H} --admin`),null);
});

test('#2766 criterion 3: a form that resolves to no merge, or whose value the text does not fix, keeps its decision',()=>{
 for(const c of ['G=gh; S=pr; $G $S view 12','G=gh; $G pr checks 12','G=gh; S=pr; $G $S list --state open'])
  assert.deepEqual(outcome(c),{decision:null,kinds:[],merges:[],writes:[]},c);
 // not fixed: a substitution, two assignments, an unknown variable, a for list of a substitution: found as a program
 // that may be gh (chosen); #2826 (simplified): not refused by the merge guard for that
 for(const c of ['G=$(which gh); $G pr merge 12','G=gh; G=x; $G pr merge 12','$X pr merge 12','for G in $(which gh); do $G pr merge 12; done']){
  assert.equal(merge(c),null,c);
  assert(mergeCalls(c).some(m=>m.head==='chosen'),c);
 }
 // a value the text fixes that is no gh: no merge ("$GIT" merge origin/main is git's merge)
 for(const c of ['GIT=git; $GIT merge origin/main','GIT=git; "$GIT" -C /r/repo merge --ff-only origin/main'])
  assert.deepEqual(outcome(c),{decision:null,kinds:[],merges:[],writes:[]},c);
});

test('#2739, #2766: a value that may set a variable (eval of an assignment, a builtin as the program) fixes nothing',()=>{
 // each refers to H after code that may change it: the HEAD is not read as the SHA (#2826 simplified: compared by its PR)
 for(const c of [
  `H=${H}; eval 'H=ffff'; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; eval "H=ffff"; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; X=eval; $X H=f; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; X=read; $X H <<< f; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; X=export; $X H=f; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; eval 'for H in f; do :; done'; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; C='read H'; eval "$C"; gh pr merge 12 --merge --match-head-commit $H`,
  `H=${H}; C='read H'; $C; gh pr merge 12 --merge --match-head-commit $H`,
 ]){
  assert.equal(merge(c),null,c);
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.sha===H),false,c);
 }
 // the delete guard keeps its refusals on the same shapes (as on main)
 for(const c of [`X=eval; $X 'D=/'; rm -rf "$D"`,`B=read; $B D <<< /; rm -rf "$D"`])assert.equal(whole(c)?.decision,'deny',c);
});

test('#2739: literalVariants reads an unquoted reference whose value has white space both split (bash) and as one word (zsh)',()=>{
 const words=c=>literalVariants(c).variantsOf(1).map(x=>x.words.map(w=>w.v));
 assert.deepEqual(words(`C='gh pr merge 12'; $C`),[['gh','pr','merge','12'],['gh pr merge 12']]);
 assert.deepEqual(words(`A='a b'; echo $A "$A"`),[['echo','a','b','a b'],['echo','a b','a b']]);
 // a quoted reference is one word; a value with a glob, quote or $ is not split (stays as written)
 assert.deepEqual(words(`C='gh pr merge 12'; "$C"`),[['gh pr merge 12']]);
 assert.deepEqual(words(`C='gh pr merge *'; $C`),[['$C']]);
 assert.deepEqual(words(`C="gh pr merge '12'"; $C`),[['$C']]);
 // a program word that is a reference is read with its value; eval of code that sets no variable too
 assert.deepEqual(words(`G=gh; $G pr view 1`),[['gh','pr','view','1']]);
 assert.deepEqual(words(`C='gh pr view 1'; eval "$C"`),[['eval','gh pr view 1']]);
 // a builtin as the value, or eval of an assignment: nothing is fixed
 assert.deepEqual(words(`G=read; $G X`),[['$G','X']]);
 assert.deepEqual(literalVariants(`C='X=1'; eval "$C"; echo $C`).variantsOf(2).map(x=>x.words.map(w=>w.v)),[['echo','$C']]);
});

test('#2739 decision A: sh -c and eval code named at run time is code not read: found where the text reaching it holds a merge, refused where it holds a write',()=>{
 // as flock -c "$X" on main: the value the text does not fix, but the text that may reach the code holds gh … merge
 // (#2826 simplified: found, not refused by the merge guard for that)
 for(const f of ['sh -c "$X"','eval "$X"','flock /tmp/l -c "$X"','bash -c "$X"']){
  const c=`X=$(echo gh pr merge 12); ${f}`;
  assert.equal(merge(c),null,c);
  assert.deepEqual(mergeCalls(c),[{head:'cut'}],c);
 }
 for(const c of [`export C="gh pr merge 12"; sh -c '$C'`,`sh -c "$1" sh 'gh pr merge 12'`,`eval "$(echo gh pr merge 12)"`,`sh -c "$(echo gh pr merge 12)"`,`for X in 'gh pr merge 12'; do eval "$X"; done`]){
  assert.equal(mergeCalls(c).length>0,true,c);
 }
 for(const f of ['sh -c "$X"','eval "$X"']){
  const c=`X=$(echo gh api -X DELETE repos/o/r); ${f}`;
  assert.equal(whole(c)?.decision,'deny',c);
  assert.deepEqual(writeCalls(c),[{row:'unread',what:'deep'}],c);
 }
});

test('#2739 decision A: unread code whose reaching text holds no merge or write passes as on main (no stop for unread alone)',()=>{
 for(const c of [
  'eval "$X"','sh -c "$CMD"','X=$(cat f); eval "$X"','eval "$(mise activate bash)"','bash -c "$1" _ ls',
  // the words of a merge elsewhere in the command do not reach the code
  'eval "$(mise activate bash)"; gh pr view 1; git merge origin/main',
  'sh -c "$CMD"; gh pr checks 12 && git merge --ff-only origin/main',
 ])assert.deepEqual(outcome(c),{decision:null,kinds:[],merges:[],writes:[]},c);
 // a bound merge after such code keeps the merge reading of the merge alone, and no refusal
 const bound=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(whole(bound),null);
 for(const c of [`eval "$(mise activate bash)"; ${bound}`,`eval "$(mise activate zsh)" && ${bound}`]){
  assert.deepEqual(mergeCalls(c),mergeCalls(bound),c);
  // PR #2835 decision 8269559013: eval before the merge may change its directory, so no pass is used for it
  assert.deepEqual([...outcome(c).kinds],['merge.evidence'],c);
 }
});

// review 001 H1: the value is set in a way the text does not fix (a substitution, read, printf -v, another name): each
// of the seven forms is refused alike where that text holds the merge or write, and passes alike where it holds a read
const SETTERS=[v=>`X=$(echo ${v})`,v=>`read -r X <<< '${v}'`,v=>`printf -v X '${v}'`,v=>`Y=$(echo ${v}); X="$Y"`,v=>`mapfile -t X <<< '${v}'`];
const UNFIXED=FORMS.map(f=>f.replaceAll('$C','$X'));
test('#2739 review 001 H1: the seven forms with a value the text does not fix are found alike where its text holds a merge, refused where it holds a write',()=>{
 for(const set of SETTERS)for(const f of UNFIXED){
  const m=`${set('gh pr merge 12')}; ${f}`;
  assert.equal(merge(m),null,m);
  assert.equal(mergeCalls(m).length>0,true,m);
  const w=`${set('gh api -X DELETE repos/o/r')}; ${f}`;
  assert.equal(whole(w)?.decision,'deny',w);
  assert.equal(writeCalls(w).length>0,true,w);
 }
});
test('#2739 review 001 H1: the seven forms with such a value that holds no merge or write pass alike',()=>{
 for(const set of SETTERS)for(const f of UNFIXED){
  const c=`${set('gh pr view 1')}; ${f}`;
  assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
 }
});

test('#2739: a value read from a pipe reaches the code with the text of its input only; a file is not an input listed',()=>{
 // the commands a pipe gives (a list of follow-up commands from JSON): no merge words reach eval, as on main
 const c=`jq -r '.commands[]' out.json | while read -r c; do eval "$c" >/dev/null || break; done; gh pr view 12 --json mergeCommit`;
 assert.deepEqual(mergeCalls(c),[],c);
 // re-check 005 (the allowlist): input from a file is not one of the ways listed, so the whole text is judged, as a
 // runner's code is: refused only because the text holds a merge (no command of the collected corpus has this shape)
 const f=`while read -r c; do eval "$c"; done < cmds.txt; gh pr merge 12 --merge --match-head-commit ${H}`;
 // #2826 (simplified): the code not read is not refused for that; the bound merge is compared with the evidence
 assert.equal(merge(f),null,f);
 // PR #2835 decision 8269559013: the eval in the loop before the merge may change its directory
 assert.equal(whole(f)?.decision,'deny',f);
 assert.deepEqual(mergeCalls(f.replace(/gh pr merge.*/,'gh pr view 12')),[],f);
 // the input written in the text holds the merge: found (#2826 simplified: not refused by the merge guard for that)
 for(const c of [`echo 'gh pr merge 12' | while read -r c; do eval "$c"; done`,`printf '%s\\n' 'gh pr merge 12' | while read -r c; do sh -c "$c"; done`,`while read -r c; do eval "$c"; done <<'E'\ngh pr merge 12\nE`]){
  assert.equal(merge(c),null,c);
  assert.equal(mergeCalls(c).length>0,true,c);
 }
});

// review 002 H1: an input of the command that sets the name that the reading does not follow (process substitution,
// a pipe from a group or subshell, a read in a loop's body) brings the whole text, as a runner's code does
test('#2739 review 002 H1: a value given by an input not followed is judged with the whole text in each form',()=>{
 const SET=[
  v=>`read -r X < <(echo ${v})`,
  v=>`{ echo ${v}; } | while read -r X; do :; done`,
  v=>`(echo ${v}) | read -r X`,
  v=>`while true; do read -r X || break; done <<< '${v}'`,
  // review 003 H1: a read that is not the first command of the body, on its own line, or in an if
  v=>`while true; do\n read -r X || break\n :\ndone <<< '${v}'`,
  v=>`while true; do :; read -r X || break; done <<< '${v}'`,
  v=>`if true; then read -r X; fi <<< '${v}'`,
  v=>`{ :; read -r X; } <<< '${v}'`,
 ];
 for(const set of SET)for(const f of UNFIXED){
  const m=`${set('gh pr merge 12')}; ${f}`;
  assert.equal(merge(m),null,m);
  assert.equal(mergeCalls(m).length>0,true,m);
  const w=`${set('gh api -X DELETE repos/o/r')}; ${f}`;
  assert.equal(whole(w)?.decision,'deny',w);
  assert.equal(writeCalls(w).length>0,true,w);
 }
 for(const c of [`while read -r c; do eval "$c"; done < <(echo 'gh pr merge 12')`,`{ echo gh pr merge 12; } | while read -r c; do eval "$c"; done`,`(echo gh pr merge 12) | while read -r c; do sh -c "$c"; done`,`while true; do read -r c || break; eval "$c"; done <<< 'gh pr merge 12'`,`while true; do\n read -r X || break\n eval "$X"\ndone <<< 'gh pr merge 12'`]){
  assert.equal(merge(c),null,c);
  assert.equal(mergeCalls(c).length>0,true,c);
 }
 // the same shapes with no merge or write in the text pass
 for(const set of SET)for(const f of UNFIXED){
  const c=`${set('gh pr view 1')}; ${f}`;
  assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
 }
});

// review 004 H1: positional parameters set elsewhere, and input from another descriptor or an exec, bring the whole text
test('#2739 review 004 H1: positional parameters, exec and other descriptors bring the whole text in each form',()=>{
 const POS=[v=>`set -- '${v}'; eval "$1"`,v=>`set -- '${v}'; sh -c "$1"`,v=>`f(){ eval "$1"; }; f '${v}'`,v=>`set -- '${v}'; eval "$@"`];
 const FD=[v=>`exec 3<<< '${v}'; read -r X <&3`,v=>`exec 3<<< '${v}'; read -u 3 X`,v=>`exec <<< '${v}'; read -r X`,v=>`read -r X 3<<< '${v}' <&3`];
 const cases=v=>[...POS.map(p=>p(v)),...FD.flatMap(s=>UNFIXED.map(f=>`${s(v)}; ${f}`))];
 for(const c of cases('gh pr merge 12')){
  assert.equal(merge(c),null,c);
  assert.equal(mergeCalls(c).length>0,true,c);
 }
 for(const c of cases('gh api -X DELETE repos/o/r')){
  assert.equal(whole(c)?.decision,'deny',c);
  assert.equal(writeCalls(c).length>0,true,c);
 }
 for(const c of cases('gh pr view 1'))assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
});

// re-check 005 H2 (the coordinator's decision: an allowlist): a value given by a positional parameter, an indirect
// reference or a for without in, one step removed through a name, is not one of the ways listed: the whole text, as a
// runner's code, refused where it holds a merge or write and passing where it holds neither
test('#2739 re-check 005: positional parameters, ${!N} and a for without in, reached through a name, bring the whole text',()=>{
 const cases=v=>[
  `set -- '${v}'; X=$1; eval "$X"`,`f(){ X=$1; sh -c "$X"; }; f '${v}'`,`set -- '${v}'; for X in "$@"; do eval "$X"; done`,
  `f(){ for X; do eval "$X"; done; }; f '${v}'`,`set -- '${v}'; read -r X <<< "$1"; $X`,`X='${v}'; N=X; eval "\${!N}"`,
  ...UNFIXED.map(f=>`set -- '${v}'; X=$1; ${f}`),...UNFIXED.map(f=>`X='${v}'; N=X; Y="\${!N}"; ${f.replaceAll('$X','$Y')}`),
 ];
 for(const c of cases('gh pr merge 12')){
  assert.equal(merge(c),null,c);
  assert.equal(mergeCalls(c).length>0,true,c);
 }
 for(const c of cases('gh api -X DELETE repos/o/r')){
  assert.equal(whole(c)?.decision,'deny',c);
  assert.equal(writeCalls(c).length>0,true,c);
 }
 for(const c of cases('gh pr view 1'))assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
});

// re-check 005 (the allowlist), the forms read as flock -c "$X" is: a substitution that reads the input the text
// gives, the code of another shell that inherits a name (export, X=… sh -c), and set -A, case: refused alike where
// the text holds a merge or write, passing alike where it holds neither
test('#2739 re-check 005: eval, flock -c and $X agree on substitutions reading input, inherited names, set -A and case',()=>{
 const shapes=[
  v=>`echo '${v}' | { X=$(cat); RUN; }`,v=>`{ X=$(cat); } <<< '${v}'; RUN`,v=>`X=$(cat) <<< '${v}'; RUN`,v=>`X='${v}'; echo "$(RUN)"`,
  v=>`export X='${v}'; sh -c 'RUN'`,v=>`X='${v}' sh -c 'RUN'`,v=>`set -A X '${v}'; RUN`,v=>`case a in a) X='${v}';; esac; RUN`,
  v=>`for X in $(cat); do RUN; done <<< '${v}'`,v=>`echo '${v}' | while read -r c; do X=$c; done; RUN`,
 ];
 for(const s of shapes)for(const f of ['eval "$X"','flock /tmp/l -c "$X"','$X']){
  const m=s('gh pr merge 12').replaceAll('RUN',f);
  assert.equal(merge(m),null,m);
  const w=s('gh api -X DELETE repos/o/r').replaceAll('RUN',f);
  assert.equal(writeCalls(w).length>0,true,w);
  const c=s('gh pr view 1').replaceAll('RUN',f);
  assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
 }
 for(const c of [`echo 'gh pr merge 12' | sh -c "$(cat)"`,`echo 'gh pr merge 12' | eval "$(cat)"`]){assert.equal(merge(c),null,c);assert(mergeCalls(c).length>0,c);}
});

// the ways listed: where the text that reaches the code holds no merge, a merge bound to a checked HEAD elsewhere in the
// command keeps the reading of that merge alone (no new stop), and shapes of the collected commands pass
test('#2739 re-check 005: the ways listed keep a bound merge elsewhere as written alone, and common shapes pass',()=>{
 const bound=`gh pr merge 12 --merge --match-head-commit ${H}`;
 for(const set of [
  `X='gh pr view 1'; eval "$X"`,`read -r X <<< 'gh pr view 1'; $X`,`echo 'gh pr view 1' | while read -r c; do eval "$c"; done`,
  `jq -r '.c[]' f | while read -r c; do eval "$c"; done`,`for c in 'gh pr view 1' 'gh pr checks 12'; do eval "$c"; done`,
  `X=('gh pr view 1'); eval "$X"`,`X=$(cat f); eval "$X"`,`eval "$(mise activate bash)"`,`cd /r/repo; W=$PWD/x; eval "$W"`,
  `C='gh pr view 1'; printf '%s\\n' x; [ -n "$C" ] && eval "$C"; command -v gh >/dev/null || exit 1`,
  `H="node bin/asc.mjs edit-context --hook"; time -p $H; wait`,`export X='gh pr view 1'; sh -c 'eval "$X"'`,
  // (review 006 M1) a ${…} that only reads, a function, an array and a commit message with (#…) in its quotes
  `AI=(a b); f(){ :; }; X=$(cat f); echo \${AI[@]+"\${AI[@]}"} \${X:-y} \${#X}; eval "$X"`,`git commit -m "fix(#1): a"; eval "$(cat f)"`,
 ]){
  const c=`${set}; ${bound}`;
  assert.deepEqual(mergeCalls(c),mergeCalls(bound),c);
  assert.deepEqual(writeCalls(c),[],c);
 }
 // shapes of the collected commands: a CLI put in a variable and called unquoted, a loop over program names
 for(const c of [
  `ASC="npx --yes github:o/r"; V=$($ASC issue validate --path=x 2>&1); echo "$V" | head -8; gh pr view 12 --json mergeable`,
  `for c in node npm gh git; do printf "%s: " $c; (command -v $c >/dev/null && ($c --version 2>&1 | head -1)) || echo MISSING; done; gh api user/orgs --jq '.[].login'`,
 ])assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
});

// re-check 006 M1: a $ form that sets a name anywhere in the text (zsh's ${X::=…}, ${(A)X=…}, bash's ${X=…}) and a (
// attached to a word (zsh's glob qualifier runs code) are not the grammar allowed: the whole text, in each form
test('#2739 review 006 M1: an assigning $ form or a glob qualifier anywhere brings the whole text in each form',()=>{
 const SET=[v=>`: \${X::='${v}'}`,v=>`: \${(A)X::='${v}'}`,v=>`: \${X='${v}'}`,v=>`echo \${X:='${v}'}`,v=>`true *(e:'X="${v}"':)`];
 for(const set of SET)for(const f of UNFIXED){
  const m=`${set('gh pr merge 12')}; ${f}`;
  assert.equal(merge(m),null,m);
  assert.equal(mergeCalls(m).length>0,true,m);
  const w=`${set('gh api -X DELETE repos/o/r')}; ${f}`;
  assert.equal(whole(w)?.decision,'deny',w);
  assert.equal(writeCalls(w).length>0,true,w);
  const c=`${set('gh pr view 1')}; ${f}`;
  assert.deepEqual({merges:mergeCalls(c),writes:writeCalls(c)},{merges:[],writes:[]},c);
 }
});
