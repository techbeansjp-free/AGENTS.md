/**
 * #2719 (#2681 item 9): a full SHA put in a variable by a literal assignment of the same Bash command
 * (`H=<sha>; …; gh pr merge 12 --match-head-commit $H`) is read as that SHA: the merge gets the same decision as one
 * with the SHA written in it (the evidence of a passed merge-check is compared with it). A value the text does not fix
 * stays refused as merge.head (src/literal-vars.mjs).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeCalls,mergeDecision} from '../src/merge-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {literalVariants} from '../src/literal-vars.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {passedEvidence} from './helpers/merge-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const EVIDENCE=passedEvidence([[12,H]]);
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const merge=command=>mergeDecision(call(command),{env:{}});
const whole=command=>toolDecision(call(command),{env:{},evidenceDir:EVIDENCE});

// The forms of a reference to a variable given a full SHA by a literal assignment that surely runs before the merge.
const RESOLVED=[
 `H=${H}; gh pr merge 12 --merge --match-head-commit $H`,
 `H=${H}; gh pr merge 12 --merge --match-head-commit "$H"`,
 `H=${H}; gh pr merge 12 --merge --match-head-commit \${H}`,
 `H=${H}; gh pr merge 12 --merge --match-head-commit "\${H:?}"`,
 `H=${H}; gh pr merge 12 --merge --match-head-commit=$H`,
 `H='${H}'\ngh pr merge 12 --merge --match-head-commit $H`,
 `export H=${H}; gh pr merge 12 --merge --match-head-commit $H`,
 `cd /r/repo && H=${H} && gh pr merge 12 --merge --match-head-commit $H`,
 // a remote read elsewhere does not change a value the text fixes
 `H=${H}; gh pr checks 12; gh pr view 12 --json state; gh pr merge 12 --merge --match-head-commit $H`,
 `H=${H}; for i in 1 2; do sleep 1; done; gh pr merge 12 --merge --match-head-commit $H`,
 `for h in ${H}; do gh pr merge 12 --merge --match-head-commit "$h"; done`,
];

test('#2719: a variable given a full SHA by a literal assignment is read as the SHA (merge.head no longer refuses it)',()=>{
 for(const c of RESOLVED){
  assert.equal(merge(c),null,c);
  const calls=mergeCalls(c,0,{detail:true});
  assert.equal(calls.length,1,c);
  assert.equal(calls[0].sha,H,c);
 }
});

test('#2719: the evidence check compares the resolved SHA: a passed merge-check of it passes, of another HEAD refuses',()=>{
 for(const c of RESOLVED)assert.equal(whole(c),null,c);
 for(const c of [`H=${OTHER}; gh pr merge 12 --merge --match-head-commit $H`,`H=${H}; gh pr merge 13 --merge --match-head-commit $H`]){
  const d=whole(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual([...d.kinds],['merge.evidence'],c);
 }
 // a literal for list is judged per value: one value without evidence refuses the command
 const d=whole(`for h in ${H} ${OTHER}; do gh pr merge 12 --merge --match-head-commit $h; done`);
 assert.equal(d?.decision,'deny');
});

// A value the text does not fix, or an assignment that may not run (or not in this shell) before the merge.
const UNRESOLVED=[
 'H=$(gh pr view 12 --json headRefOid -q .headRefOid); gh pr merge 12 --match-head-commit $H',
 'H=$(git ls-remote origin refs/pull/12/head | cut -f1); gh pr merge 12 --match-head-commit $H',
 'H=$(git rev-parse HEAD); gh pr merge 12 --match-head-commit $H',
 'gh pr merge 12 --match-head-commit $(git rev-parse HEAD)',
 'gh pr merge 12 --match-head-commit $H',
 `G=${H}; H=$G; gh pr merge 12 --match-head-commit $H`,
 `true || H=${H}; gh pr merge 12 --match-head-commit $H`,
 `H=${H} || true; H=x; gh pr merge 12 --match-head-commit $H`,
 `test -f x && H=${H}; gh pr merge 12 --match-head-commit $H`,
 `cd x && H=${H} || cd y; gh pr merge 12 --match-head-commit $H`,
 `echo | H=${H}; gh pr merge 12 --match-head-commit $H`,
 `H=${H} & gh pr merge 12 --match-head-commit $H`,
 `(H=${H}); gh pr merge 12 --match-head-commit $H`,
 `{ false && H=${H}; }; gh pr merge 12 --match-head-commit $H`,
 `if true; then H=${H}; fi; gh pr merge 12 --match-head-commit $H`,
 `for i in 1; do H=${H}; done; gh pr merge 12 --match-head-commit $H`,
 `H=${H} gh pr merge 12 --match-head-commit $H`,
 `H=${H}; read H; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; unset H; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; H=${OTHER}; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; echo \${H:=x}; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; eval "$X"; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; source ./env.sh; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; . ./env.sh; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; read "$N"; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; declare -n R=X; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; printf -v "$N" x; gh pr merge 12 --match-head-commit $H`,
 `f(){ H=${OTHER}; }; H=${H}; f; gh pr merge 12 --match-head-commit $H`,
 `H=${H}; for H in ${OTHER}; do :; done; gh pr merge 12 --match-head-commit $H`,
 `for h in $(gh pr list --json headRefOid -q '.[].headRefOid'); do gh pr merge 12 --match-head-commit $h; done`,
 `for h in ${H}; do :; done; gh pr merge 12 --match-head-commit $h`,
 `gh pr merge 12 --match-head-commit $H; H=${H}`,
 // not inherited by the code of another shell
 `H=${H}; bash -c 'gh pr merge 12 --match-head-commit $H'`,
 // zsh reads $H[1] and $H:t as a subscript and a modifier
 `H=${H}; gh pr merge 12 --match-head-commit $H[1]`,
 `H=${H}; gh pr merge 12 --match-head-commit $H:t`,
];

test('#2719: a value the text does not fix, or an assignment that may not run before the merge, stays refused',()=>{
 for(const c of UNRESOLVED){
  const d=merge(c);
  assert.equal(d?.decision,'deny',c);
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.sha===H&&x.head==='ok'),false,c);
 }
});

test('#2719: literalVariants gives the words of a command with each reference it can fix replaced; any other word stays as written',()=>{
 const v=literalVariants(`A=x; for n in 1 2; do echo "$A-$n" $n; done`);
 const words=v.variantsOf(2).map(c=>c.words.map(w=>w.v));
 assert.deepEqual(words,[['do','echo','x-1','1'],['do','echo','x-2','2']]);
 // an unquoted value with white space or a glob character would split or name files: not resolved
 const s=literalVariants(`A='a b'; echo $A "$A"; B='*'; echo $B`);
 assert.deepEqual(s.variantsOf(1).map(c=>c.words.map(w=>w.v)),[['echo','$A','a b']]);
 assert.deepEqual(literalVariants(`A='a b'; echo "$A"`).variantsOf(1).map(c=>c.words.map(w=>w.v)),[['echo','a b']]);
 assert.deepEqual(s.variantsOf(3).map(c=>c.words.map(w=>w.v)),[['echo','$B']]);
 // more combinations than the bound: the command as written
 const many=literalVariants(`for a in 1 2 3 4 5; do for b in 1 2 3 4 5; do echo $a$b; done; done`);
 assert.equal(many.variantsOf(2).length,1);
 assert.equal(many.variantsOf(2)[0].words[2].v,'$a$b');
});

// #2719 criterion 3 (#2681: "delete: resolve the variables assigned literally in the same command; pass under the session
// scratchpad and .worktrees when no link may lead out"): the delete guard already does so; kept here as a regression.
test('#2719: the delete guard resolves a literal variable under the scratchpad and .worktrees, and still asks when a link is made',t=>{
 const R=fs.realpathSync(tempDir('asc-literal-delete-'));fs.mkdirSync(path.join(R,'.git'));
 t.after(()=>fs.rmSync(R,{recursive:true,force:true}));
 const del=command=>toolDecision({session_id:'s',cwd:R,tool_name:'Bash',tool_input:{command}},{env:{HOME:'/home/u'}});
 for(const c of ['D=/tmp/asc-x; rm -rf $D','S=/private/tmp/claude-1/s/1/scratchpad; rm -rf "$S/out"',`W=${R}/.worktrees/20261229_000000-1-x; rm -rf $W/build`,'for d in /tmp/a /tmp/b; do rm -rf "$d"; done'])
  assert.equal(del(c),null,c);
 const asked=del('D=/tmp/asc-x; rm -rf $D; ln -s /etc $D');
 assert.equal(asked?.decision,'ask');
 assert.deepEqual([...asked.kinds],['delete.ask']);
 // a value the text does not fix is still refused
 assert.equal(del('D=$(cat /tmp/d.txt); rm -rf "$D/review"')?.decision,'deny');
});

test('#2719: code that may set a variable the text does not name keeps every reference as written',()=>{
 for(const c of [`H=${H}; { eval "$X"; }; gh pr merge 12 --match-head-commit $H`,`H=${H}; if eval "$X"; then :; fi; gh pr merge 12 --match-head-commit $H`,
  `H=${H}; command eval "$X"; gh pr merge 12 --match-head-commit $H`,`H=${H}; $CMD x; gh pr merge 12 --match-head-commit $H`,
  `H=${H}; f () { :; }; gh pr merge 12 --match-head-commit $H`,`H=${H}; echo $((N=1)); gh pr merge 12 --match-head-commit $H`,
  `H=${H}; IFS=0; gh pr merge 12 --match-head-commit $H`,`H=${H}; while read "$N"; do :; done; gh pr merge 12 --match-head-commit $H`,
  `H=${H}; wait -p "$N"; gh pr merge 12 --match-head-commit $H`,`H=${H}; export "$N=x"; gh pr merge 12 --match-head-commit $H`])
  assert.equal(merge(c)?.decision,'deny',c);
 // text in single quotes is passed as written (a quoted eval, ( or $ form); a program reads it, not this shell
 for(const c of [`H=${H}; echo 'eval . let \${X:F=1} f(x)'; gh pr comment 12 --body 'HEAD'; gh pr merge 12 --match-head-commit $H`])
  assert.equal(merge(c),null,c);
 // the operator forms (${H:0:9}, ${#H}) and printf (its format) are outside the grammar: the reference stays as written
 for(const c of [`H=${H}; gh pr comment 12 --body "HEAD \${H:0:9} \${#H}"; gh pr merge 12 --match-head-commit $H`,`H=${H}; printf '%s' "$H"; gh pr merge 12 --match-head-commit $H`])
  assert.equal(merge(c)?.decision,'deny',c);
});

test('#2719 review 001 (H1-H3): a word that only looks like an assignment, a name spelled by escapes and forms that assign are not read',()=>{
 for(const c of [
  // H1: an escaped or quoted = makes a command, not an assignment; a quoted keyword is a command name
  `H\\=${H}; gh pr merge 12 --merge --match-head-commit "$H"`,`H"="${H}; gh pr merge 12 --match-head-commit=$H`,`'H'=${H}; gh pr merge 12 --match-head-commit $H`,
  `"for" h in ${H}; do gh pr merge 12 --match-head-commit $h; done`,
  // H2: a name spelled by an ANSI-C quote
  `H=${H}; unset $'\\x48'; gh pr merge 12 --merge --match-head-commit "$H"`,`H=${H}; read $'\\x48' </dev/null; gh pr merge 12 --merge --match-head-commit "$H"`,
  // H3: zsh's ${H::=} and the builtins that set a variable by a name given at run time
  `H=${H}; : \${H::=}; gh pr merge 12 --merge --match-head-commit "$H"`,`H=${H}; : \${H:-a=b}; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; print -v "$N" ''; gh pr merge 12 --merge --match-head-commit "$H"`,`H=${H}; print -rv N x; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; printf "$F" x; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; zparseopts -A "$N" a; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; vared "$N"; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; sysread "$N"; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; : \${(P)N::=x}; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; "eval" "$X"; gh pr merge 12 --match-head-commit "$H"`,
  // names the shell sets itself
  // review 002 (H4): a name built by a brace range, a pattern or a glob; any builtin outside the allow-list
  `H=${H}; unset {G..I}; gh pr merge 12 --merge --match-head-commit "$H"`,`H=${H}; read {G..I} </dev/null; gh pr merge 12 --match-head-commit=$H`,
  `H=${H}; unset -m '[G-I]'; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; unset ?; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; read -a "x" y; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; set -A G x; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; exec 3>f; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; {e,}val "$X"; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; zstat -A G f; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; private G; gh pr merge 12 --match-head-commit "$H"`,
  `_=${H}; gh pr merge 12 --match-head-commit "$_"`,`for PWD in ${H}; do gh pr merge 12 --match-head-commit $PWD; done`,`OPTARG=${H}; gh pr merge 12 --match-head-commit "$OPTARG"`,
 ]){
  assert.equal(merge(c)?.decision,'deny',c);
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.head==='ok'),false,c);
 }
});

// PR #2732 CodeRabbit (the design escalation): the shell sets a variable in arithmetic (an offset, a subscript, the numeric
// operands of [[ and zsh's shift), in printf's %n, and through command, builtin and time before a builtin. Reproduced in
// bash 5 and zsh 5: each leaves every reference as written, also when the value would only remove a call (F=--help).
test('#2719 PR #2732: arithmetic, printf %n, a wrapped builtin and a zsh glob qualifier keep every reference as written',()=>{
 for(const c of [
  `F=--help; X=abc; : "\${X:F=12}"; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`F=--help; : "\${BASH_VERSINFO[F=12]}"; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
  `F=--help; test -v 'BASH_VERSINFO[F=12]'; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`F=--help; printf 'xxxxxxxxxxxx%n' F; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
  `F=--help; [[ 1 -eq F=12 ]]; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`F=--help; E='F=12'; [[ 1 -eq E ]]; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
  `F=--help; shift 'F=0'; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`F=--help; echo $A[F=1]; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
  `F=--help; ls *(e:'F=1':); gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
 ]){
  // the merge call stays judged (not dropped as help): its PR word is read as written and goes to the evidence check
  const calls=mergeCalls(c,0,{detail:true});
  assert.equal(calls.length,1,c);
  assert.equal(calls[0].cw[3],'$F',c);
 }
 for(const c of [`H=${H}; command -- read H <<<'${'f'.repeat(40)}'; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; builtin -- read H; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; command -p read H; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; time -p read H; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; read H; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; unset H; gh pr merge 12 --match-head-commit "$H"`]){
  assert.equal(merge(c)?.decision,'deny',c);
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.head==='ok'),false,c);
 }
});

test('#2719: a word that only holds the name sets nothing; a word that may set it, anywhere, keeps the name unresolved',()=>{
 for(const c of [`H=${H}; git log -1 --format=H; echo "H is set"; gh pr merge 12 --merge --match-head-commit "$H"`])assert.equal(merge(c),null,c);
 for(const c of [`H=${H}; git commit -m H=x; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; H+=x; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; H[1]=x; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; export H; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; exec {H}>f; gh pr merge 12 --match-head-commit "$H"`,`H=${H}; : {H}>f; gh pr merge 12 --match-head-commit "$H"`])
  assert.equal(merge(c)?.decision,'deny',c);
});
