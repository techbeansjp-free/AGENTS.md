// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * #2719 (#2681 item 9): a full SHA put in a variable by a literal assignment of the same Bash command
 * (`H=<sha>; …; gh pr merge 12 --match-head-commit $H`) is read as that SHA: the merge gets the same decision as one
 * with the SHA written in it (the evidence of a passed merge-check is compared with it). A value the text does not fix
 * stays refused as merge.head (src/literal-vars.mjs).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leadingCd,mergeCalls,mergeDecision} from '../src/merge-guard.mjs';
import {lex} from '../src/bash-writes.mjs';
import {commands} from '../src/external-change-guard.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {literalVariants,BUILTINS,PARAMETERS} from '../src/literal-vars.mjs';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {passedEvidence} from './helpers/merge-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const EVIDENCE=passedEvidence([[12,H]]);
const call=command=>({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}});
const merge=command=>mergeDecision(call(command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
const whole=command=>toolDecision(call(command),{env:{ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'},evidenceDir:EVIDENCE});

// The forms of a reference to a variable given a full SHA by a literal assignment that surely runs before the merge.
const RESOLVED=[
 `CURRENT=${H}; gh pr merge 12 --match-head-commit $CURRENT`,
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
 // an unquoted value with a glob character would name files: not resolved; one with white space is read both split
 // (bash) and as one word (zsh) (#2739)
 const s=literalVariants(`A='a b'; echo $A "$A"; B='*'; echo $B`);
 assert.deepEqual(s.variantsOf(1).map(c=>c.words.map(w=>w.v)),[['echo','a','b','a b'],['echo','a b','a b']]);
 assert.deepEqual(literalVariants(`A='a b'; echo "$A"`).variantsOf(1).map(c=>c.words.map(w=>w.v)),[['echo','a b']]);
 assert.deepEqual(s.variantsOf(3).map(c=>c.words.map(w=>w.v)),[['echo','$B']]);
 // more combinations than the bound: the command as written
 const many=literalVariants(`for a in 1 2 3 4 5; do for b in 1 2 3 4 5; do echo $a$b; done; done`);
 assert.equal(many.variantsOf(2).length,1);
 assert.equal(many.variantsOf(2)[0].words[2].v,'$a$b');
});

// #2719 criterion 3 (#2681: "delete: resolve the variables assigned literally in the same command; pass under the session
// scratchpad and .worktrees"): the delete guard already does so; kept here as a regression.
test('#2719: the delete guard resolves a literal variable under the scratchpad and .worktrees',t=>{
 const R=fs.realpathSync(tempDir('asc-literal-delete-'));fs.mkdirSync(path.join(R,'.git'));
 t.after(()=>fs.rmSync(R,{recursive:true,force:true}));
 const del=command=>toolDecision({session_id:'s',cwd:R,tool_name:'Bash',tool_input:{command}},{env:{HOME:'/home/u',ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}});
 for(const c of ['D=/tmp/asc-x; rm -rf $D','S=/private/tmp/claude-1/s/1/scratchpad; rm -rf "$S/out"',`W=${R}/.worktrees/20261229_000000-1-x; rm -rf $W/build`,'for d in /tmp/a /tmp/b; do rm -rf "$d"; done'])
  assert.equal(del(c),null,c);
 // #2681: a value the text does not fix is not read, and an unread target is not refused
 assert.equal(del('D=$(cat /tmp/d.txt); rm -rf "$D/review"'),null);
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

// PR #2732 (after the strict grammar): a quoted word before a zsh glob qualifier is still attached to it; names the
// shells tie to other state (zsh's PROMPT and PS1, mailpath and MAILPATH, psvar and PSVAR; bash's GROUPS) are never fixed.
test('#2719 PR #2732: a quoted word before a glob qualifier and the tied names of the shells keep every reference as written',()=>{
 for(const c of [`F=--help; : "/"(e:"F=1":); gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`F=--help; : '/'(e:'F=1':); gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,
  `PROMPT=--help; PS1=12; gh pr merge "$PROMPT" --match-head-commit ${'f'.repeat(40)}`,`MAILPATH=--help; mailpath=(12); gh pr merge "$MAILPATH" --match-head-commit ${'f'.repeat(40)}`,
  `psvar=--help; gh pr merge "$psvar" --match-head-commit ${'f'.repeat(40)}`,`GROUPS=--help; gh pr merge "$GROUPS" --match-head-commit ${'f'.repeat(40)}`]){
  const calls=mergeCalls(c,0,{detail:true});
  assert.equal(calls.length,1,c);
  assert.match(calls[0].cw[3],/^\$/,c);
 }
 for(const n of ['PROMPT','PS1','prompt','MAILPATH','mailpath','PSVAR','psvar','GROUPS','DIRSTACK','EPOCHSECONDS','SRANDOM','BASH_ARGV0'])assert.ok(PARAMETERS.has(n),n);
});

// The second layer: a value only lets a merge be read, never removes one. A merge call as written whose variant with the
// values is none (gh pr merge --help) is judged as written (its PR word goes to the evidence check).
test('#2719 PR #2732: a value that would make a merge call none leaves the call as written',()=>{
 for(const c of [`F=--help; gh pr merge "$F" --match-head-commit ${'f'.repeat(40)}`,`for p in 1 --help; do gh pr merge $p --match-head-commit ${H}; done`]){
  const calls=mergeCalls(c,0,{detail:true});
  assert.ok(calls.some(x=>x.cw?.some(w=>w.startsWith('$'))),c);
 }
 // a value that keeps the call adds nothing as written
 assert.deepEqual(mergeCalls(`for p in 1 2; do gh pr merge $p --match-head-commit ${H}; done`,0,{detail:true}).map(x=>x.cw[3]),['1','2']);
 assert.deepEqual(mergeCalls(`H=${H}; gh pr merge 12 --match-head-commit "$H"`,0,{detail:true}).map(x=>x.sha),[H]);
});

// The lists are the shells' own: the builtins, reserved words and parameters of the bash and zsh installed here (when
// there is one) are all in them, so a new one is not read as a program or a fixed name unnoticed.
test('#2719 PR #2732: the builtins and parameters of the installed bash and zsh are in the lists',t=>{
 const run=(sh,args)=>{const r=spawnSync(sh,args,{encoding:'utf8',env:{},timeout:10000});return r.status===0?r.stdout.split('\n').filter(Boolean):null;};
 const structure=new Set(['for','in','do','done','if','then','else','elif','fi','while','until','{','}','!','chgrp','chmod','chown','ln','mkdir','mv','rm','rmdir','sync']);
 const bash=run('bash',['--norc','--noprofile','-c','compgen -b; compgen -k']);
 const bashVars=run('bash',['--norc','--noprofile','-c','compgen -v']);
 const zsh=run('zsh',['-f','-c','for d in $module_path; do for f in $d/zsh/**/*.so(N); do m=${f#$d/}; m=${m%.so}; zmodload $m >/dev/null 2>&1; done; done; print -l ${(k)builtins} ${(k)reswords}']);
 const zshVars=run('zsh',['-f','-c','for d in $module_path; do for f in $d/zsh/**/*.so(N); do m=${f#$d/}; m=${m%.so}; zmodload $m >/dev/null 2>&1; done; done; print -l ${(k)parameters}']);
 if(!bash&&!zsh){t.skip('no bash or zsh');return;}
 for(const w of [...bash??[],...zsh??[]])if(!structure.has(w))assert.ok(BUILTINS.has(w),w);
 for(const n of [...bashVars??[],...zshVars??[]])if(/^[A-Za-z_]\w*$/.test(n)&&!['d','f','m'].includes(n))assert.ok(PARAMETERS.has(n),n);
});

// astra (coordinator note, #2730 comment 8175647010): a later write to the variable that is not a literal assignment
// leaves it unfixed (printf -v, read, mapfile/readarray, declare/typeset/local, for, getopts, eval, a function,
// arithmetic, ${A:=…}, a subshell or a pipeline), also behind command --; a redirection target is never replaced.
test('#2719 astra: a later write that is not a literal assignment leaves the variable unfixed',()=>{
 const resolved=c=>{const lv=literalVariants(c);let n=0;for(let i=0;i<64;i++)for(const v of lv.variantsOf(i))if(v.words?.some(w=>w.resolved))n++;return n;};
 for(const c of ['A=good.sh; command -- printf -v A /dev/stdin; gh api /foo | bash "$A"','A=x; printf -v A y; gh api repos/$A','A=x; read A; gh api repos/$A',
  'A=x; mapfile A; gh api repos/$A','A=x; readarray A; gh api repos/$A','A=x; declare A=$B; gh api repos/$A','A=x; typeset A; gh api repos/$A',
  'A=x; local A=$B; gh api repos/$A','A=x; for A in $(ls); do :; done; gh api repos/$A','A=x; getopts a A; gh api repos/$A','A=x; eval "A=y"; gh api repos/$A',
  'A=x; f(){ A=y; }; f; gh api repos/$A','A=x; ((A=2)); gh api repos/$A','A=x; : $((A=2)); gh api repos/$A','A=x; : ${A:=y}; gh api repos/$A',
  'A=x; (A=y); gh api repos/$A','A=x; echo | A=y; gh api repos/$A','A=x; A=y | cat; gh api repos/$A'])
  assert.equal(resolved(c),0,c);
 const lv=literalVariants('A=x; gh api repos/$A > $A.out');
 const cmd=lv.variantsOf(1)[0];
 assert.equal(cmd.words.map(w=>w.v).join(' '),'gh api repos/x');
 assert.ok(cmd.redirs.every(r=>!r.resolved),'a redirection target stays as written');
});

// #2732 review 003 H1: quotes nest inside a command substitution. A ' inside "$( … )" opens no single quote of the
// parent shell, so text after it is still read (an offset's arithmetic, a zsh glob qualifier); a backquote, case and a
// reading that does not end at the top level use the whole text.
test('#2719 review 003 H1: a quote inside a command substitution does not hide what the parent shell expands',()=>{
 for(const c of [`X=abc; P=12; H=${H}; : "$(echo "'")" \${X:P=13} '\\'; gh pr merge "$P" --merge --match-head-commit "$H"`,
  `H=${H}; : "$(echo "'")" *(e:H=:) '\\'; gh pr merge 12 --merge --match-head-commit "$H"`,
  `H=${H}; : "\`echo "'"\`" *(e:H=:) '\\'; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; : "$(echo "'")" \${X:H=0} '\\'; gh pr merge 12 --match-head-commit "$H"`,
  `H=${H}; : "$(case x in x) echo "'";; esac)" \${X:H=0} '\\'; gh pr merge 12 --match-head-commit "$H"`]){
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.head==='ok'),false,c);
 }
 // a substitution with its own quotes, and single-quoted text, still let the value be read
 for(const c of [`H=${H}; M=$(node x | python3 -c "import json; print(1)"); gh pr merge 12 --match-head-commit "$H"`,`H=${H}; gh pr view 12 --json x -q '.a | select(.b)'; gh pr merge 12 --match-head-commit $H`])
  assert.deepEqual(mergeCalls(c,0,{detail:true}).map(x=>x.sha),[H],c);
});

test('#2826: a literal HEAD assigned after if/else reaches the evidence check',()=>{
 const command=`if a; then b; else c; fi; H=${H}; gh pr merge 12 --merge --match-head-commit "$H"`;
 assert.deepEqual(mergeCalls(command,0,{detail:true}).map(c=>c.sha),[H]);
 assert.equal(whole(command),null);
 assert.deepEqual([...whole(command.replace(H,OTHER)).kinds],['merge.evidence']);
});

test('#2826: a literal HEAD survives remote reads and commands after the merge, and reaches the evidence check',()=>{
 for(const ref of ['$H','"$H"','${H}','"${H:?}"']){
  const c=`git fetch && echo ok && H=${H} && gh pr merge 12 --match-head-commit ${ref} && [ "$(git rev-parse FETCH_HEAD)" = $H ]`;
  assert.deepEqual(mergeCalls(c,0,{detail:true}).map(x=>x.sha),[H],c);
  assert.equal(whole(c),null,c);
  assert.deepEqual([...whole(c.replace(H,OTHER)).kinds],['merge.evidence'],c);
 }
 for(const c of [
  `H=${H}; gh pr view 12 | grep open | head; gh pr comment 12 -b ok >/dev/null; gh pr merge 12 --match-head-commit="$H" | tail -1; [ -z "$(git -C $W status)" ]`,
  `H=${H}; gh pr merge 12 --match-head-commit "$H"; H=${OTHER}`,
  `H=${H}; for i in 1 2; do gh pr merge 12 --match-head-commit "$H"; done; read H`,
 ])assert.deepEqual(mergeCalls(c,0,{detail:true}).map(x=>x.sha),[H],c);
 const long='a'.repeat(64),command=`H=${long}; git fetch; gh pr merge 12 --match-head-commit $H; read H`;
 assert.deepEqual(mergeCalls(command,0,{detail:true}).map(x=>x.sha),[long]);
 assert.deepEqual([...whole(command).kinds],['merge.evidence']);
 const twice=`H=${H}; gh pr merge 12 --match-head-commit $H; read H; gh pr merge 12 --match-head-commit $H`;
 assert.deepEqual(mergeCalls(twice,0,{detail:true}).map(x=>x.sha),[H,null]);
 assert.equal(merge(twice)?.decision,'deny');
});

test('#2826: a retaken HEAD or a possible change before a merge or its next iteration remains refused',()=>{
 const run='gh pr merge 12 --match-head-commit "$H"';
 for(const start of ['H=$(gh pr view 12 --json headRefOid -q .headRefOid)','H=`git rev-parse HEAD`',
  ...['read H',`H=${OTHER}`,'export H=x','declare H=x','typeset H=x','local H=x','printf -v H x','mapfile H','getopts x H',
   'let H=1','unset H','eval "H=x"','source x','. x','((H=1))','trap "H=x" DEBUG','alias gh=x','f(){ H=x; }; f','shift'].map(s=>`H=${H}; ${s}`),
 ]){
  const c=`${start}; ${run}; [ -z "$X" ]`;
  assert.equal(merge(c)?.decision,'deny',c);
  assert.equal(mergeCalls(c,0,{detail:true}).some(x=>x.sha),false,c);
 }
 for(const after of [`H=${OTHER}`,'read H','trap "H=x" DEBUG'])
  assert.equal(merge(`H=${H}; for i in 1 2; do ${run}; ${after}; done; [ -z "$X" ]`)?.decision,'deny',after);
});

test('#2826: literal string and file tests preserve a fixed HEAD in an && chain',()=>{
 const run='gh pr merge 12 --squash --match-head-commit $H';
 const c=`git fetch -q origin && git -C $W merge-base --is-ancestor origin/main HEAD && echo up-to-date && H=${H} && [ "$(git -C $W rev-parse HEAD)" = $H ] && ${run} && read H`;
 assert.equal(whole(c),null,c);
 for(const args of ['"$(git -C "$W" rev-parse HEAD)" = $H','"a b" != ${H}',"'a b' == fixed",'-n "$unknown"','-z "$(true)"',
  ...['-e','-f','-d','-s','-r','-w','-x','-L'].map(op=>`${op} /tmp/file`)]){
  for(const check of [`[ ${args} ]`,`test ${args}`]){
   const command=`git fetch && H=${H} && ${check} && ${run}`;
   assert.deepEqual(mergeCalls(command,0,{detail:true}).map(x=>x.sha),[H],command);
  }
 }
});

test('#2826: tests with arithmetic, other operators, extra words or variable arity stay unread',()=>{
 const run='gh pr merge 12 --match-head-commit $H';
 for(const args of [
  ...['-eq','-ne','-lt','-le','-gt','-ge','-a','-o'].map(op=>`1 ${op} X=1`),
  '-t X=1','-v X','-o foo','-a foo','! x','! -n x',"'(' x ')'","x '=' y",'"-n" x',
  'x','-n x y','a = b c','-n x -a -n y','x $OP y','$(echo a) = $H','-n $X','-n $X$H','-n "$@"',
  '-n ""$X""','-n *','-n {x,y}','-n $SPACE','-n $EMPTY','-n $GLOB','-n $LATER','-n "${H:0:9}"',
 ])for(const check of [`[ ${args} ]`,`test ${args}`]){
  const c=`H=${H}; SPACE='a b'; EMPTY=''; GLOB='*'; LATER=x; ${check}; LATER=y; ${run}`;
  assert.equal(merge(c)?.decision,'deny',c);
 }
 for(const check of ['[ -n x','[ -n x "]"','test -n x ]','[ -n x ] ]','for x in one "two words"; do [ -n $x ]; done'])
  assert.equal(merge(`H=${H}; ${check}; ${run}`)?.decision,'deny',check);
});

for(const sh of ['bash','zsh'])test(`#2826: string and file tests do not set variables in ${sh}`,t=>{
 const code=`H=original
[ "$(H=changed; echo original)" = $H ] &&
test "$H" != H=changed &&
[ -n "H=changed" ] &&
test -d / &&
[ -z "" ] &&
echo "$H"`;
 const r=spawnSync(sh,[...sh==='bash'?['--norc','--noprofile']:['-f'],'-c',code],{encoding:'utf8',env:{},timeout:10000});
 if(r.error?.code==='ENOENT')return t.skip(`no ${sh}`);
 assert.equal(r.status,0,r.stderr);
 assert.equal(r.stdout.trim(),'original');
});

for(const tail of ['&& true &','&& true | cat &','&& false || true &','&& { true; } always { true; } &']){
 test(`#2826: a leading cd cannot establish a literal HEAD before ${tail}`,t=>{
  const dir=tempDir('asc-head-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const command=`cd ${dir} && H=${H} ${tail} gh pr merge 12 --match-head-commit "$H"`;
  assert.deepEqual(mergeCalls(command,0,{detail:true}).map(c=>c.sha),[null]);
  const d=whole(command);
  assert.equal(d?.decision,'deny');
  assert.deepEqual([...d.kinds],['merge.head']);
  // The variable reader can independently reject an unbalanced block. The cd
  // itself must also be ineligible for the HEAD prefix retry.
  assert.equal(leadingCd(command,commands(lex(command))),null);
 });
}

const mergeWithHead='gh pr merge 12 --match-head-commit "$H"';
test('#2826: a leading cd needs a complete, understood command before the separator',()=>{
 const dest=body=>{
  const command=`cd / && ${body}; ${mergeWithHead}`;
  return leadingCd(command,commands(lex(command)))?.v;
 };
 for(const body of ['{ true; } extra','if true; then true; fi extra','while false; do true; done extra',
  'case a in a) true;; esac extra','time -p ! foreach i (1); true; end','select i in 1; do true; done',
  'if true; then end; fi','{ $run; }','!','time -p'])
  assert.equal(dest(body),undefined,body);
 for(const body of ['{ true; }','if true; then true; fi','for i in 1; do true; done',
  'if a; then b; elif c; then d; else e; fi >out','{ true; } >out','while a; do b; done >out',
  'time -p ! false','echo end always foreach','(true)'])
  assert.equal(dest(body),'/',body);
});

for(const command of [
 `H=${H} && ${mergeWithHead} | tail -1`,
 `H=${H} && true | cat; ${mergeWithHead}`,
 `H=${H} || false && true |& cat; ${mergeWithHead}`,
 `true | cat && H=${H} && ${mergeWithHead}`,
]){
 test(`#2826: a pipeline leaves a separate HEAD assignment in effect: ${command}`,()=>{
  assert.deepEqual(mergeCalls(command,0,{detail:true}).map(c=>c.sha),[H]);
  assert.equal(whole(command),null);
  assert.deepEqual([...whole(command.replace(H,OTHER)).kinds],['merge.evidence']);
 });
}

for(const command of [
 `H=${H} | cat; ${mergeWithHead}`,
 `true | H=${H}; ${mergeWithHead}`,
 `H=${H} && true & ${mergeWithHead}`,
 `H=${H} && ${mergeWithHead} && true &`,
]){
 test(`#2826: no literal HEAD from a background list or piped assignment: ${command}`,()=>{
  assert.deepEqual(mergeCalls(command,0,{detail:true}).map(c=>c.sha),[null]);
  const d=whole(command);
  assert.equal(d?.decision,'deny');
  assert.deepEqual([...d.kinds],['merge.head']);
 });
}

test('#2826: a later pipeline or background list leaves the leading cd and HEAD assignment in effect',t=>{
 const dir=tempDir('asc-head-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const tail of ['true; x &','true | cat;']){
  const command=`cd ${dir} && H=${H} && ${tail} ${mergeWithHead}`;
  assert.equal(mergeCalls(command,0,{detail:true})[0].sha,H,command);
  assert.equal(whole(command),null,command);
 }
});

test('#2826: a cd without search permission can skip the HEAD assignment',{skip:process.getuid?.()===0},t=>{
 const dir=tempDir('asc-head-');
 t.after(()=>{fs.chmodSync(dir,0o700);fs.rmSync(dir,{recursive:true,force:true});});
 const command=`cd ${dir} && H=${H}; gh pr merge 12 --match-head-commit "$H"`;
 assert.equal(whole(command),null);
 fs.chmodSync(dir,0o000);
 const d=whole(command);
 assert.equal(d?.decision,'deny');
 assert.deepEqual([...d.kinds],['merge.head']);
});

test('#2826: only merge HEAD can rely on a first literal cd to an existing directory before &&',t=>{
 const dir=tempDir('asc-head-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'file'),spaced=path.join(dir,'作業 directory');
 fs.writeFileSync(file,'');fs.mkdirSync(spaced);
 const run=`H=${H}; gh pr merge 12 --match-head-commit $H`;
 for(const dest of [dir,`"${spaced}"`,`'${spaced}'`]){
  const c=`cd ${dest} && ${run}`;
  assert.equal(whole(c),null,c);
  assert.equal(literalVariants(c).variantsOf(2)[0].words.at(-1).v,'$H',c);
  assert.deepEqual([...whole(c.replace(H,OTHER)).kinds],['merge.evidence'],c);
 }
 for(const before of [`cd ${dir}/missing`,`cd ${file}`,'cd .','cd "$D"','cd ~/x',`cd ${dir}/*`,`cd "${dir}"/`,
  `cd -P ${dir}`,`cd ${dir} extra`,`echo ok; cd ${dir}`,`cd ${dir} && false`,`cd ${dir} || false`]){
  const c=`${before} && ${run}`;
  assert.deepEqual([...whole(c).kinds],['merge.head'],c);
 }
});
