// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
// A wrapper script whose "$@" runs the words of its call (bash w.sh cargo test): with every word of the call a literal,
// the guards read "$@" as those words, and judge the command they make as if it were written directly. A word that is
// not a literal, a wrapper that may change or hide its arguments, or a "$@" that is not the command, stays not known.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {assertLinear} from './helpers/linear-time.mjs';

const setupDir=t=>{
 const dir=tempDir('asc-wrapper-positional-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 put('w.sh','#!/bin/bash\n"$@"\n');put('x.sh','#!/bin/bash\nexec "$@"\n');
 put('db.sh','#!/bin/bash\nset -euo pipefail\nid=$(docker run -d postgres)\ntrap \'docker rm -f "$id"\' EXIT\nif true; then "$@"; fi\n');
 put('fn.sh','#!/bin/bash\nf(){ "$@"; }\nf ls\n');put('sq.sh',"#!/bin/bash\nbash -c '\"$@\"' _ rm -rf /\n");put('cd.sh','#!/bin/bash\ncd /\n"$@"\n');
 put('g.sh','#!/bin/bash\ngh "$@"\n');put('git.sh','#!/bin/bash\ngit "$@"\n');put('c.sh','#!/bin/bash\ncargo "$@" 2>&1\n');put('rm.sh','#!/bin/bash\nrm -rf "$@"\n');
 put('eg.sh','#!/bin/bash\nif true; then exec gh "$@" --repo o/r; fi\n');put('v.sh','#!/bin/bash\n$T "$@"\n');put('qg.sh','#!/bin/bash\ngh "$@" "$R"\n');
 // a command continued over lines, and a redirection before "$@"
 put('g2.sh','#!/bin/bash\nexec gh \\\n  --repo o/r \\\n  "$@"\n');put('g3.sh','#!/bin/bash\nexec gh \\\n  -R o/r "$@"\n');put('g4.sh','#!/bin/bash\ngh 2>&1 pr "$@"\n');
 put('g5.sh','#!/bin/bash\ngh "$@" \\\n  --repo o/r\n');put('g6.sh','#!/bin/bash\ngh >|/tmp/log pr "$@"\n');put('m.sh','#!/bin/bash\n"$@" merge 1 $(true)\n');put('m2.sh','#!/bin/bash\nexec "$@" merge $(true)\n');put('j.sh','#!/bin/bash\n"$@" --jobs $(nproc)\n');put('c2.sh','#!/bin/bash\ncargo \\\n  "$@" \\\n  --locked\n');
 put('shift.sh','#!/bin/bash\nshift\n"$@"\n');put('set.sh','#!/bin/bash\nset -- rm -rf /\n"$@"\n');put('one.sh','#!/bin/bash\n$1 "$@"\n');
 return dir;
};
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{ASC_MERGE_GUARD:'1'}});

test('a "$@" wrapper called with literal words passes when they are a test, as the words written directly do',t=>{
 const dir=setupDir(t);
 for(const c of ['cargo test','bash w.sh cargo test','bash x.sh cargo test','./w.sh cargo test','./x.sh cargo test --locked','mise exec -- bash db.sh cargo test --locked --test acceptance',
  'bash w.sh node --test "a b.mjs"','bash c.sh test','bash c.sh build --release','./c.sh test','bash c2.sh test','bash j.sh cargo test','bash g.sh pr view 1','bash git.sh status','bash rm.sh build'])
  assert.equal(decide(c,dir),null,c);
});

test('a "$@" wrapper called with a merge is judged as the command written directly; a deletion given to it is left to the Host (#2681)',t=>{
 const dir=setupDir(t);
 for(const [wrapped,direct] of [['bash w.sh gh pr merge 1','gh pr merge 1'],['bash x.sh gh pr merge 1 --merge','gh pr merge 1 --merge'],
  ['bash w.sh cargo test; bash w.sh gh pr merge 1','gh pr merge 1'],
  // a wrapper that gives its words to another command (gh "$@"): the command it makes is the one written directly
  ['bash g.sh pr merge 1','gh pr merge 1'],['./g.sh pr merge 1 --merge','gh pr merge 1 --merge'],['bash eg.sh pr merge 1','gh pr merge 1 --repo o/r'],
  ['bash qg.sh pr merge 1','gh pr merge 1 "$R"'],
  ['bash g2.sh pr merge 1','gh --repo o/r pr merge 1'],['bash g3.sh pr merge 1','gh -R o/r pr merge 1'],['bash g4.sh merge 1','gh 2>&1 pr merge 1'],
  ['bash g5.sh pr merge 1','gh pr merge 1 --repo o/r'],['bash g6.sh merge 1','gh >|/tmp/log pr merge 1'],['bash m.sh gh pr','gh pr merge 1 $(true)'],['bash m2.sh gh pr','gh pr merge $(true)'],['bash w.sh bash g.sh pr merge 1','gh pr merge 1'],['bash c.sh test; bash g.sh pr merge 1','gh pr merge 1']]){
  const d=decide(wrapped,dir),plain=decide(direct,dir);
  assert(plain,direct);assert.equal(d?.decision,plain.decision,wrapped);
  assert(d.reason.includes(plain.reason),wrapped);
 }
 for(const c of ['bash w.sh rm -rf /','./w.sh rm -rf /','bash w.sh bash w.sh rm -rf /','bash rm.sh /','bash w.sh cargo test; bash w.sh rm -rf /'])assert.equal(decide(c,dir),null,c);
});

test('a "$@" wrapper stays not known where its words are not literals, or the wrapper may change or hide its arguments',t=>{
 const dir=setupDir(t);
 for(const c of ['bash w.sh "$X"','bash w.sh cargo $(echo test)','bash w.sh `echo cargo` test','bash w.sh cargo *.rs',"echo 'pr merge 1' | xargs bash w.sh gh",
  'ls | xargs -I X bash w.sh X',`cd "$D" && bash ${dir}/w.sh rm -rf build`,`bash ${dir}/w.sh cargo test && cd "$D" && bash ${dir}/w.sh rm -rf build`,
  `bash ${dir}/w.sh cargo test; cd "$D" && bash ${dir}/w.sh gh pr merge 1`,`bash ${dir}/w.sh cargo test; bash ${dir}/w.sh "$X"`,`bash w.sh cargo test; cd - && bash ${dir}/w.sh ls`,`cd "$D" && bash ${dir}/w.sh cargo test`,`cd - && bash ${dir}/w.sh cargo test`,'find . -exec bash w.sh {} \\;','bash fn.sh','bash sq.sh','bash cd.sh ls','bash shift.sh x rm -rf /','bash set.sh ls','bash one.sh cargo test','source w.sh cargo test','bash v.sh pr merge 1'])
  // #2681: a command not read passes (#2560 refused it); what its words may run is judged as written directly: a merge
  // among them is refused by the merge guard (a deletion is not read: owner decision). #2709 (the coordinator's decision on PR #2711): $T "$@" with
  // pr merge 1 is $T pr merge 1, a program name the shell changes whose words as gh's are gh pr merge: refused as merge.chosen
  if(/gh pr merge 1|^bash v\.sh pr merge 1$/.test(c)){const d=decide(c,dir);assert.equal(d?.decision,'deny',c);assert.ok(d.kinds.some(k=>/^merge\./.test(k)),`${c}: ${d.kinds}`);}
  else assert.equal(decide(c,dir),null,c);
 // The external-change guard alone (a caller that does not judge the words) reads "$@" as before: not known (it passes as
 // code not read, and gives no command to judge)
 const positional=[];
 assert.equal(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'bash w.sh cargo test'}},{env:{ASC_MERGE_GUARD:'1'}}),null);
 assert.equal(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'bash w.sh cargo test'}},{env:{ASC_MERGE_GUARD:'1'},positional}),null);
 assert.deepEqual(positional.map(x=>x.command),['cargo test']);
});

test('expandPositional replaces a "$@" that is the command or the words of a command written in literals, outside quotes, in a wrapper that keeps its arguments',async()=>{
 const {expandPositional}=await import('../src/external-change-guard.mjs');
 assert.equal(expandPositional('"$@"\n',['cargo','test']),'cargo test\n');
 assert.equal(expandPositional('exec "${@}"',['a b',"c'd"]),`exec 'a b' 'c'\\''d'`);
 assert.equal(expandPositional('x=$(true "$@")\n"$@"',['ls']),'x=$(true ls)\nls',"an argument of another command is replaced too");
 assert.equal(expandPositional('gh "$@"\n',['pr','merge','1']),'gh pr merge 1\n');
 const made=[];
 assert.equal(expandPositional('set -e\nif x; then exec gh "$@" --repo o/r 2>&1 | tee l; fi\ny=$(git "$@")',['pr','merge'],made),'set -e\nif x; then exec gh pr merge --repo o/r 2>&1 | tee l; fi\ny=$(git pr merge)');
 assert.deepEqual(made,['exec gh pr merge --repo o/r 2>&1','git pr merge']);
 const tail=[];
 assert.equal(expandPositional('gh "$@" "$R" \'a;b\' # c\n',['x'],tail),'gh x "$R" \'a;b\' # c\n');
 assert.deepEqual(tail,[`gh x "$R" 'a;b'`]);
 const bang=[];
 assert.equal(expandPositional('{ echo hi gh "$@"; }',['ls'],bang),'{ echo hi gh ls; }');
 // the words before it are kept as written (the guards judge a variable, a quote or a redirection there as written)
 for(const x of ['echo hi! gh "$@"','$T "$@"','"$1" "$@"','echo "a;b" gh "$@"','gh 2>&1 pr "$@"','exec gh \\\n  --repo o/r \\\n  "$@"'])expandPositional(x,['ls'],bang);
 assert.deepEqual(bang,['echo hi gh ls','echo hi! gh ls','$T ls','"$1" ls','echo "a;b" gh ls','gh 2>&1 pr ls','exec gh --repo o/r ls']);
 // a substitution in its command, or "$@" joined to other text: not replaced (as before)
 for(const t of ['x"$@"','gh "$@"x','gh "$@" "a'])assert.equal(expandPositional(t,['ls']),null,t);
 // a substitution in its command is kept as written (the guards judge it), not left as a "$@" no guard reads
 const subs=[];
 for(const t of ['gh "$@" $(id)','gh "$@" `id`','x=$(id) gh "$@"','gh `id` "$@"','gh "$@" > >(tee l)'])assert.notEqual(expandPositional(t,['ls'],subs),null,t);
 assert.deepEqual(subs,['gh ls $(id)','gh ls `id`','x=$(id) gh ls','gh `id` ls','gh ls > >(tee l)']);
 for(const t of ["echo '\"$@\"'",'echo "x $@"','f() { "$@"; }','shift; "$@"','set -- a; "$@"','cat <<E\n"$@"\nE','cd /; "$@"','eval x; "$@"','. ./e; "$@"','case $1 in a) "$@";; esac','"$@'])
  assert.equal(expandPositional(t,['ls']),null,t);
 assert.equal(expandPositional('set -euo pipefail\nset -e -o errexit\n"$@"',['ls']),'set -euo pipefail\nset -e -o errexit\nls');
});

// #2631: where the command that holds "$@" starts and ends is read by the shell's tokenizer, so a redirection, a pipe, a
// list, a continued line or a subshell around it gives the command the shell runs (no hand-written boundary rule).
test('expandPositional takes the command that holds "$@" by the shell tokenizer: redirections, pipes, lists, continued lines and subshells',async()=>{
 const {expandPositional}=await import('../src/external-change-guard.mjs');
 const cases=[
  // redirections before, between and after the words (each keeps the command whole)
  ['gh >log pr "$@"',['gh >log pr merge 1']],['gh >>log pr "$@"',['gh >>log pr merge 1']],['gh >|/tmp/log pr "$@"',['gh >|/tmp/log pr merge 1']],
  ['gh 2>&1 pr "$@"',['gh 2>&1 pr merge 1']],['gh &>log pr "$@"',['gh &>log pr merge 1']],['gh &>>log pr "$@"',['gh &>>log pr merge 1']],['gh <in pr "$@"',['gh <in pr merge 1']],
  ['>log gh pr "$@"',['>log gh pr merge 1']],['gh pr "$@" >|log 2>&1',['gh pr merge 1 >|log 2>&1']],['gh pr "$@">log',['gh pr merge 1 >log']],
  // pipes and lists end it
  ['echo x | gh pr "$@" | tee l',['gh pr merge 1']],['gh pr "$@" |& tee l',['gh pr merge 1']],['true; gh pr "$@"; false',['gh pr merge 1']],
  ['true && gh pr "$@" && false',['gh pr merge 1']],['false || gh pr "$@" || true',['gh pr merge 1']],['gh pr "$@" & wait',['gh pr merge 1']],
  // a continued line is the same command
  ['gh \\\n  pr \\\n  "$@" \\\n  --repo o/r',['gh pr merge 1 --repo o/r']],
  // a subshell, a group, a substitution and control words
  ['(gh pr "$@")',['gh pr merge 1']],['( cd_ok=1; gh pr "$@" )',['gh pr merge 1']],['{ gh pr "$@"; }',['gh pr merge 1']],['x=$(gh pr "$@")',['gh pr merge 1']],
  ['x="$(gh pr "$@")"',['gh pr merge 1']],['x=`gh pr "$@"`',['gh pr merge 1']],['diff <(gh pr "$@") f',['gh pr merge 1']],
  ['if gh pr "$@"; then :; fi',['gh pr merge 1']],['while true; do gh pr "$@"; done',['gh pr merge 1']],['! gh pr "$@"',['gh pr merge 1']],
  // as the command
  ['"$@" 2>&1 | tee l',['pr merge 1 2>&1']],['"$@" merge 1 $(true)',['pr merge 1 merge 1 $(true)']],['exec "$@" >|log',['exec pr merge 1 >|log']],
 ];
 for(const [t,want] of cases){const made=[];assert.notEqual(expandPositional(t,['pr','merge','1'].slice(t.includes('gh')?1:0),made),null,t);assert.deepEqual(made,want,t);}
 // not replaced: a "$@" that is a redirection's target or quoted, or code that does not close
 for(const t of ['gh pr >"$@"','gh pr \'"$@"\'','(gh pr "$@"','gh pr "$@")','gh pr "$@" "$(id'])assert.equal(expandPositional(t,['merge','1']),null,t);
});

test('a "$@" wrapper with a redirection, a pipe, a list or a subshell around it is judged as the command written directly',t=>{
 const dir=setupDir(t);
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 const forms=['gh pr "$@" $(true)',['gh `true` pr "$@"','gh `true` pr merge 1'],'gh pr "$@" > >(tee /tmp/l)','cargo "$@" || true\ngh pr "$@" $(true)','gh >|/tmp/log pr "$@"','gh &>/tmp/log pr "$@"','gh </dev/null pr "$@"','true && gh pr "$@" || true','echo x | gh pr "$@" | tee /tmp/l','(gh pr "$@")','x=$(gh pr "$@")','gh \\\n pr \\\n "$@"'];
 forms.forEach((x,k)=>{
  const [f,direct]=Array.isArray(x)?x:[x,'gh pr merge 1'];
  put(`f${k}.sh`,`#!/bin/bash\n${f}\n`);
  const d=decide(`bash f${k}.sh merge 1`,dir),plain=decide(direct,dir);assert(plain,direct);
  assert.equal(d?.decision,plain.decision,f);assert(d.reason.includes(plain.reason),f);
 });
 // a plain wrapper still passes (no new stop)
 put('cr.sh','#!/bin/bash\ncargo "$@" >|/tmp/cargo.log 2>&1 || exit 1\n');
 for(const c of ['bash cr.sh test','bash c.sh test','bash c2.sh test --locked'])assert.equal(decide(c,dir),null,c);
});

// review 003 M2: an argument that the reading of "$@" leaves as a value (another spelling, shift, cd, a copy in an array,
// a function) still reaches the command: it is judged as its literal words before it with all the call's words.
test('a wrapper that forwards its words in a form not replaced is judged with the call words after the command\'s literal words',t=>{
 const dir=setupDir(t);
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 const refuse=['gh $@','gh "${@:1}"','gh $*','a=("$@"); gh "${a[@]}"','sub=$1; shift; gh "$sub" "$@"','cd "$(dirname "$0")"; gh "$@"','f(){ gh "$@"; }; f "$@"','x=$(gh "${@}")',
  // review 004: a redirection and its target, and a value option before the words, in a form not replaced
  'cd "$(dirname "$0")"; gh 2>&1 pr "$@"','cd "$(dirname "$0")"; gh >/tmp/log pr "$@"','cd "$(dirname "$0")"; gh -R "$REPO" pr "$@"'];
 const plain=decide('gh pr merge 1',dir);
 refuse.forEach((b,k)=>{
  put(`u${k}.sh`,`#!/bin/bash\n${b}\n`);
  const d=decide(`bash u${k}.sh ${b.includes(' pr "$@"')?'merge 1':'pr merge 1'}`,dir);
  assert.equal(d?.decision,plain.decision,b);assert(d.reason.includes(plain.reason),b);
 });
 put('sr.sh','#!/bin/bash\nshift; gh --repo "$R" pr "$@"\n');
 {const d=decide('bash sr.sh x merge 1',dir);assert.equal(d?.decision,plain.decision);assert(d.reason.includes(plain.reason));}
 // still pass: the same forms giving a test, and scripts that read their words without forwarding a merge
 const pass=[['shift; cargo "$@"','x test'],['cargo $@','test'],['cargo "${@:1}"','test --locked'],['for f in "$@"; do echo "$f"; done','a b'],['R=$1; echo "$R"','x'],
  ['[ -n "$1" ] && node --test "$1"','a.mjs'],['cd "$(dirname "$0")"; cargo "$@"','test'],['echo "$*"','pr merge 1'],['git -C "$1" status','.'],['cd "$(dirname "$0")"; cargo 2>&1 "$@"','test'],['shift; cargo --manifest-path "$M" "$@"','x test']];
 pass.forEach(([b,a],k)=>{put(`p${k}.sh`,`#!/bin/bash\n${b}\n`);assert.equal(decide(`bash p${k}.sh ${a}`,dir),null,b);});
});

// #2631 (decision 3): a forwarding command is read two ways (as written, and its literal words from its name with the
// call's words), after the assignments before its name and after one literal shift or shift N; each reading is judged by
// every guard as written directly, so nothing is stopped that the command written directly passes.
test('a forwarding command after an assignment, a cd or a literal shift is judged as the command written directly',t=>{
 const dir=setupDir(t);
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 const merge=decide('gh pr merge 1',dir);assert.equal(merge?.decision,'deny');
 // the two forms of review 005 M2: an assignment before the name after a cd, and a "$@" alone after a cd
 put('a1.sh','#!/bin/bash\ncd "$(dirname "$0")"; GH_TOKEN="$(cat ~/.gh_token)" gh pr "$@"\n');
 put('a2.sh','#!/bin/bash\ncd "$(dirname "$0")"; "$@"\n');
 {const d=decide('bash a1.sh merge 1',dir);assert.equal(d?.decision,merge.decision);assert(d.reason.includes(merge.reason));}
 {const d=decide('bash a2.sh gh pr merge 1',dir);assert.equal(d?.decision,merge.decision);}
 // one literal shift or shift N drops that many words of the call
 put('a3.sh','#!/bin/bash\nshift; GH_TOKEN="$T" gh pr "$@"\n');put('s2.sh','#!/bin/bash\nshift 2\nexec gh "$@"\n');
 // a shift that may not run (under if, after &&) is read both with and without it
 put('cs.sh','#!/bin/bash\nif [ "$1" = -v ]; then shift; fi\ngh "$@"\n');put('as.sh','#!/bin/bash\n[ "$1" = -- ] && shift; gh "$@"\n');
 for(const c of ['bash a3.sh x merge 1','bash s2.sh a b pr merge 1','bash cs.sh pr merge 1','bash cs.sh -v pr merge 1','bash as.sh pr merge 1','bash as.sh -- pr merge 1']){const d=decide(c,dir);assert.equal(d?.decision,merge.decision,c);assert(d.reason.includes(merge.reason),c);}
 // what the command written directly passes, the wrapper passes: git push, git merge, a file named merge, and plain wrappers
 put('rl.sh','#!/bin/bash\ncd "$(dirname "$0")"; RUST_LOG="$L" cargo "$@"\n');put('es.sh','#!/bin/bash\nshift; eslint "$@"\n');put('cc.sh','#!/bin/bash\n[ "$1" = -- ] && shift; cargo "$@"\n');
 for(const [c,direct] of [['bash git.sh push','git push'],['bash git.sh -C x push origin topic','git -C x push origin topic'],['bash git.sh merge f','git merge f'],['bash c.sh test merge','cargo test merge'],
  ['bash es.sh x merge','eslint merge'],['bash es.sh x src/merge-guard.mjs','eslint src/merge-guard.mjs'],['bash rl.sh test','cargo test'],['bash c.sh test','cargo test'],['bash g.sh pr view 1','gh pr view 1'],['bash cc.sh -- test','cargo test'],['bash cc.sh test','cargo test']]){
  assert.equal(decide(direct,dir),null,direct);assert.equal(decide(c,dir),null,c);
 }
 // #2631 (decision 4): a shift not read here (two or more, a word that is not a number, past the call's words, in a loop or
 // a function) makes no reading: the wrapper is read as before (it passes as it did, no new stop)
 put('sc.sh','#!/bin/bash\nshift; shift; cargo "$@"\n');put('s9.sh','#!/bin/bash\nshift 9; cargo "$@"\n');
 for(const c of ['bash sc.sh a b test','bash s9.sh test','bash s9.sh 1 2 3 4 5 6 7 8 9 test'])assert.equal(decide(c,dir),null,c);
});

// #2631 (decision 4): the table measured on main and this branch. Each wrapper is judged as on main (expected), except
// where the reading made here stops the command it makes as that command written directly would (stricter).
test('a wrapper is judged as before, except where the command its reading makes is stopped when written directly',t=>{
 const dir=setupDir(t);
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 const lines=(n,l)=>Array.from({length:n},(_,i)=>l.replaceAll('#',String(i))).join('\n');
 const same=[
  ['ARGS="$*"; cargo $ARGS','test',null],
  // asked on main; now passes (#2829). Pending the decision on fail-open for forms that cannot be read (review 001 part-07 M1).
  ['ARGS="$*"; gh $ARGS','pr merge 1',null],['ARGS="$@"; gh $ARGS','pr merge 1',null],
  ['shift; shift; cargo "$@"','a b test',null],['shift 9; cargo "$@"','test',null],['shift 9; cargo "$@"','1 2 3 4 5 6 7 8 9 test',null],
  ['while getopts v o; do V=1; done\nshift $((OPTIND-1))\ncargo "$@"','-v test',null],['while getopts v o; do V=1; done\nshift $((OPTIND-1))\ncargo build','-v',null],
  [lines(40,'echo "$1"'),'v1',null],[lines(40,'echo "deploying $1"'),'v1',null],
  // past the bound of the readings: read as before (the "$@" that is the command is still its words)
  [lines(80,'"$@"'),'cargo test',null],[lines(80,'t# "$@"'),'a b',null],
  ['shift; cargo "$@"','x test',null],['cargo "$@"','test',null],['gh "$@"','pr view 1',null],
 ];
 same.forEach(([body,args,want],k)=>{
  put(`t${k}.sh`,`#!/bin/bash\n${body}\n`);
  // #2681: a wrapper not read passes (#2560 refused it), and the words it may run are judged as written directly
  assert.equal(decide(`bash t${k}.sh ${args}`,dir)?.decision??null,want,body.slice(0,60));
 });
 const stricter=[['gh "$@"','pr merge 1','gh pr merge 1'],['cd "$(dirname "$0")"; GH_TOKEN="$(cat ~/.gh_token)" gh pr "$@"','merge 1','GH_TOKEN="$(cat ~/.gh_token)" gh pr merge 1']];
 stricter.forEach(([body,args,direct],k)=>{
  put(`d${k}.sh`,`#!/bin/bash\n${body}\n`);
  const d=decide(`bash d${k}.sh ${args}`,dir),plain=decide(direct,dir);
  assert.equal(plain?.decision,'deny',direct);assert.equal(d?.decision,plain.decision,body);assert(d.reason.includes(plain.reason),body);
 });
});

test('the readings of a forwarding command are bounded before they are made: a large literal call stays under the bound, and past it the wrapper is read as before',t=>{
 const dir=setupDir(t);
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 put('es.sh','#!/bin/bash\nshift; eslint "$@"\n');
 const files=Array.from({length:500},(_,i)=>`a${i+1}.mjs`).join(' ');
 const positional=[];
 assert.equal(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:`bash es.sh x ${files}`}},{env:{ASC_MERGE_GUARD:'1'}, positional}),null);
 assert(positional.length>0&&positional.length<=2,`${positional.length} readings`);
 assert.equal(decide(`bash es.sh x ${files}`,dir),null);
 // more forwarding commands than the bound: none is made, and the wrapper is read as before (its "$@" a value not known)
 put('many.sh',`#!/bin/bash\n${Array.from({length:80},(_,i)=>`t${i} "$@"`).join('\n')}\n`);
 const many=[];
 externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'bash many.sh a b'}},{env:{ASC_MERGE_GUARD:'1'},positional:many});
 // #2681: only the words of the call, as code not read may run them (no reading of the script is made)
 assert.ok(many.length>0,'no word is given');
 assert.ok(many.every(x=>x.unread),JSON.stringify(many));
 assert.doesNotMatch(decide('bash many.sh pr merge 1',dir)?.reason??'',/上限/);
 // under 64 readings but past the bound of their characters (two readings of about 600 KiB): none is made, and it passes
 // as before. #2681: its words, past the bounds of those judged as commands it may run, are not refused either: its code
 // is read (only code not read is refused past them)
 const big=['a'.repeat(150*1024),'b'.repeat(150*1024)].join(' '),large=[];
 assert.equal(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:`bash es.sh x ${big}`}},{env:{ASC_MERGE_GUARD:'1'},positional:large}),null);
 assert.equal(large.length,0);
 assert.equal(decide(`bash es.sh x ${big}`,dir),null);
 // review 2681-002 M4: a script read that runs a linter on each of many long paths passes; the same words given to a
 // script not read pass too (the refusal past the bounds, external.tails, is gone)
 put('lint.sh','#!/bin/bash\nwhile [ $# -gt 0 ]; do eslint "$1"; shift; done\n');
 const paths=Array.from({length:80},(_,i)=>`src/${'d'.repeat(90)}/f${i}.mjs`).join(' ');
 assert.equal(decide(`bash lint.sh ${paths}`,dir),null);
 assert.equal(decide(`cd "$D" && bash lint.sh ${paths}`,dir),null);
 // review 007 N1: lines that only read $1 do not use up the bound of a "$@" replaced exactly: gh "$@" after 31 of them is
 // still judged as gh pr merge 1, and cargo "$@" after them still passes
 const echoes=Array.from({length:31},()=>'echo "arg: $1"').join('\n');
 put('n1.sh',`#!/bin/bash\n${echoes}\ngh "$@"\n`);put('n1c.sh',`#!/bin/bash\n${echoes}\ncargo "$@"\n`);
 {const d=decide('bash n1.sh pr merge 1',dir),plain=decide('gh pr merge 1',dir);assert.equal(d?.decision,plain.decision);assert(d.reason.includes(plain.reason));}
 assert.equal(decide('bash n1c.sh test',dir),null);
 // review 008 L1: 70 identical echo "$@" lines make 2 distinct exact readings: the bound counts the distinct ones, so gh "$@"
 // after them is still judged as gh pr merge 1
 const same=Array.from({length:70},()=>'echo "$@"').join('\n');
 put('l1.sh',`#!/bin/bash\n${same}\ngh "$@"\n`);put('l1c.sh',`#!/bin/bash\n${same}\ncargo "$@"\n`);
 {const d=decide('bash l1.sh pr merge 1',dir),plain=decide('gh pr merge 1',dir);assert.equal(d?.decision,plain.decision);assert(d.reason.includes(plain.reason));}
 assert.equal(decide('bash l1c.sh test',dir),null);
 // review 006 r0-Q1: many forwarding commands with large words: the words are joined once, and the bound is met first
 put('wide.sh',`#!/bin/bash\n${Array.from({length:2000},(_,i)=>`t${i} "$@"`).join('\n')}\n`);
 const wide=[],w0=Date.now();
 externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:`bash wide.sh ${'c'.repeat(200*1024)}`}},{env:{ASC_MERGE_GUARD:'1'},positional:wide});
 // #2681 (review 2681-003 M5): its "$@", past the bound, is read as before as code not known, so its word past the bounds
 // of the commands judged is refused (it was refused on main too, as code not read)
 assert.deepEqual(wide.map(x=>x.over),[true]);assert(Date.now()-w0<20000,`${Date.now()-w0} ms`);
});

// #2640 (step 2, re-check 009 L1 and 010 L2): given a "$@" wrapper whose code nests ${…} past the levels read (the body
// below them is a chain of nested codes), when the guards read the call with its literal words (the readers of "$@":
// positionalCommands, literalShift, forwardedReadings), then the time is linear in the depth and nothing throws.
test('#2640 step 2: a "$@" wrapper with ${…} nested deep is read in linear time',t=>{
 const dir=setupDir(t);
 const make=n=>{const name=`deep${n}.sh`;fs.writeFileSync(path.join(dir,name),'#!/bin/bash\ngh pr view "$@" '+'${a:-'.repeat(n/5)+'x'+'}'.repeat(n/5)+'\n',{mode:0o755});return `bash ${name} 1`;};
 assertLinear(c=>{decide(c,dir);},make,'"$@" wrapper with ${a:- nested',4000);
});
