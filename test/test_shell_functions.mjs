// #2673: a shell function that passes its arguments to another command (f(){ gh "$@"; }), defined in the same Bash
// command or in a script called more than once, is judged at each call as the command it runs with that call's words,
// as if written directly: a merge is refused, a GitHub release delete asks, a read passes. A part not read exactly (a
// shift, a word that is not a literal, a name used other than as a call) keeps the judgement of the text as written
// (refused or asked: the body's "$@" is a value not known).
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {inlineFunctions} from '../src/shell-functions.mjs';
import {kindsOf} from '../src/write-guidance.mjs';

const setupDir=t=>{
 const dir=tempDir('asc-shell-functions-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 put('h.sh','f(){ gh "$@"; }; f "$@"\n');put('h1.sh','f(){ gh "${@:1}"; }; f "$@"\n');put('hb.sh','#!/bin/bash\nf() {\n  gh "${@}"\n}\nf "$@"\n');
 put('hv.sh','f(){ a="$1"; gh "$@"; }; f "$@"\n');
 // review M1: a script whose words are read without replacing "$@" (gh "${@:1}"), and a call that passes "${@:1}" on
 put('s1.sh','gh "${@:1}"\n');put('s3.sh','f(){ gh "$@"; }; f "${@:1}"\n');put('s4.sh','f(){ gh "$@"; }; f "${@}"\n');
 // re-check H1: the same forms inside a script
 put('hx.sh','f(){ gh pr merge 1; }; {f,}\n');
 return dir;
};
const put2=(dir,n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{}});
// the decision and the kinds of its reasons (merge.*, external.*, delete.*), not their text
const outcome=d=>d?`${d.decision}:${kindsOf(d).join(',')}`:'pass';

test('criterion 2: a call of a function defined in the same command is judged as the command it runs, written directly',t=>{
 const dir=setupDir(t);
 for(const [c,direct] of [
  ['f(){ gh "$@"; }; f pr merge 1','gh pr merge 1'],['f(){ gh "$@"; }; f release delete v1','gh release delete v1'],
  ['function f { gh "$@"; }; f pr merge 1','gh pr merge 1'],['function f() { gh "$@"; }\nf pr merge 1 --squash','gh pr merge 1 --squash'],
  ['f(){ gh "${@:1}"; }; f pr merge 1','gh pr merge 1'],['f(){ gh pr "$1" "$2"; }; f merge 1','gh pr merge 1'],['f(){ gh "${@:2}"; }; f x pr merge 1','gh pr merge 1'],
  ['f(){ gh api -X "$1" repos/o/r/pulls/1/merge; }; f PUT','gh api -X PUT repos/o/r/pulls/1/merge'],
  ['f(){ "$@"; }; f gh pr merge 1','gh pr merge 1'],['f(){ terraform "$@"; }; f apply','terraform apply'],['f(){ rm -rf "$@"; }; f /','rm -rf /'],
  // a group after a keyword inside the body (review Q1)
  ['f(){ if true; then { gh "$@"; }; fi; }; f pr merge 1','gh pr merge 1'],['f(){ while false; do { gh "$@"; }; done; gh "$@"; }; f pr merge 1','gh pr merge 1'],
  // a function that calls another, defined after it but before any call
  ['g(){ f "$@"; }; f(){ gh "$@"; }; g pr merge 1','gh pr merge 1'],
  // a second call with other words: each call is judged with its own
  ['f(){ gh "$@"; }; f pr view 1; f pr merge 2','gh pr view 1; gh pr merge 2'],['f(){ gh "$@"; }; f pr merge 2; f pr view 1','gh pr merge 2; gh pr view 1'],
 ]){
  assert.equal(outcome(decide(c,dir)),outcome(decide(direct,dir)),c);
  assert.notEqual(decide(c,dir),null,c);
 }
});

test('criterion 1: a script called twice that passes its words through a function is judged at each call, in either order',t=>{
 const dir=setupDir(t);
 for(const s of ['h.sh','h1.sh','hb.sh','hv.sh','s1.sh','s3.sh','s4.sh'])for(const c of [`bash ${s} pr view 1; bash ${s} pr merge 1`,`bash ${s} pr merge 1; bash ${s} pr view 1`,`bash ${s} pr merge 1`,`bash ${s} pr view 1 && bash ${s} pr merge 1`]){
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.match(d.reason,/gh pr merge 1/,c);assert.ok(kindsOf(d).some(k=>k.startsWith('merge')),c);
 }
 assert.equal(decide('bash h.sh release delete v1',dir)?.decision,'ask');
});

test('criterion 4: reads through such a function or script pass, as written directly',t=>{
 const dir=setupDir(t);
 for(const c of ['f(){ gh "$@"; }; f pr view 1','f(){ gh "$@"; }; f pr view 1; f pr list','function f { gh "$@"; }; f pr view 1 | head -3','f(){ echo "n=$# $1"; }; f a b',
  'f(){ rm -rf "$@"; }; f ./build','bash h.sh pr view 1','bash h.sh pr view 1; bash h.sh pr view 2','bash h1.sh pr view 1; bash h1.sh pr list','bash hb.sh pr view 1; bash hb.sh pr view 2'])
  assert.equal(decide(c,dir),null,c);
});

test('review H1: a definition whose body may run other than through a call read here keeps the text as written (refused)',t=>{
 const dir=setupDir(t);
 for(const c of ['f(){ gh pr merge 1; }; "f"','f(){ gh pr merge 1; }; \\f',"f(){ gh pr merge 1; }; f''",'f(){ gh pr merge 1; }; command "f"','f(){ gh pr merge 1; }; cat <<E\n$(f)\nE',
  'f(){ gh pr merge 1; }; echo "$(f)"','f(){ gh pr merge 1; }; x=$(echo $(f))','command_not_found_handle(){ gh pr merge 1; }; nosuch','command_not_found_handler(){ gh pr merge 1; }; nosuch','TRAPEXIT(){ gh pr merge 1; }; true',
  'f(){ gh pr merge 1; }; g(){ "f"; }; g',
  // re-check H1: a command name that bash expands to the name (a brace, a glob over a file f), and a quoted value that bash
  // runs (PS4 under set -x, ${x@P}, an arithmetic subscript)
  'f(){ gh pr merge 1; }; {f,}','f(){ gh pr merge 1; }; touch f; ?','f(){ gh pr merge 1; }; [f]',"f(){ gh pr merge 1; }; PS4='$(f)'; set -x; true",
  "f(){ gh pr merge 1; }; x='$(f)'; : \"${x@P}\"","f(){ gh pr merge 1; }; x='a[$(f)]'; : $((x))"])
  assert.equal(decide(c,dir)?.decision,'deny',c);
 // the same form inside a script is not passed (asked as before: the merge guard does not read a script's text)
 assert.notEqual(decide('bash hx.sh',dir),null);
});

test('criterion 3: a function or call not read exactly is not passed (asked or refused as the text written)',t=>{
 const dir=setupDir(t);
 for(const c of ['f(){ gh "$@"; }; f "$X"','f(){ gh "$@"; }; f $(cat a)','f(){ gh "$@"; }; xargs f <a','true && f(){ gh "$@"; }; f pr merge 1',
  'f(){ gh "$@"; }; X=1 f pr merge 1','f(){ gh "$@"; }; eval "f pr merge 1"','f(){ shift; gh "$@"; }; f x pr merge 1','f(){ gh "$@"; }; F=f; $F pr merge 1',
  'f(){ gh "$@"; }; f(){ echo; }; f pr merge 1','echo; f(){ gh "$@"; }; f pr merge 1','f() ( gh "$@" ); f pr merge 1','f(){ gh "$@"; } >log; f pr merge 1','f(){ gh "${1:-pr}" merge 1; }; f'])
  assert.notEqual(decide(c,dir),null,c);
});

test('inlineFunctions: exact readings only; null keeps the text as written',()=>{
 assert.equal(inlineFunctions('gh pr view 1'),null);
 assert.equal(inlineFunctions('f(){ gh "$@"; }; f pr merge 1'),':; {  gh pr merge 1; \n}');
 assert.equal(inlineFunctions('f(){ gh "$@"; }; f "a b" \'c\''),":; {  gh 'a b' c; \n}");
 assert.equal(inlineFunctions('f(){ echo "[$1]" \'$1\'; }; f "x y"'),':; {  echo "[x y]" \'$1\'; \n}');
 // a call whose word is "$@" reads the body as it is only in a script's text (passThrough)
 assert.equal(inlineFunctions('f(){ gh "${@:1}"; }; f "$@"'),null);
 assert.equal(inlineFunctions('f(){ gh "${@:1}"; }; f "$@"',{passThrough:true}),':; {  gh "$@"; \n}');
 assert.equal(inlineFunctions('f(){ gh "$@"; }; f "${@:1}"',{passThrough:true}),':; {  gh "$@"; \n}');
 assert.equal(inlineFunctions('f(){ if true; then { gh "$1"; }; fi; }; f x'),':; {  if true; then { gh "x"; }; fi; \n}');
 for(const s of ['f(){ gh "$@"; }; f "$X"','f(){ local a=$1; gh "$a"; }; f x','f(){ gh "$@"; }; command f x','f(){ gh "$@"; } && f x','f(){ gh $1; }; f "a b"','f(){ gh "x$@"; }; f a',
  'f(){ g "$@"; }; g(){ f "$@"; }; f x','f(){ gh pr merge 1; }; "f"','f(){ gh "$@"; }; cat <<E\nx\nE\nf a','command_not_found_handle(){ :; }; x','f(){ cat <<E\n$1\nE\n}; f x','f(){ gh $(echo "$1"); }; f x','f(){ gh "$@"; }; echo $(f x)','f(){ gh "$@"','f(){ gh "$@"; }; f a >log b','f(){ gh "$*"; }; f pr merge 1'])
  assert.equal(inlineFunctions(s),null,s);
});

test('a change to production asks and an irreversible delete is refused through a function, as written directly',t=>{
 const dir=setupDir(t);
 for(const c of ['f(){ terraform "$@"; }; f apply','f(){ kubectl "$@"; }; f apply -f prod.yaml','f(){ gh "$@"; }; f release create v1'])assert.equal(decide(c,dir)?.decision,'ask',c);
 for(const c of ['f(){ rm -rf "$@"; }; f /','f(){ rm -rf "$1"; }; f ~','f(){ "$@"; }; f rm -rf /'])assert.equal(decide(c,dir)?.decision,'deny',c);
});
