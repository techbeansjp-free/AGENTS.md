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

const setupDir=t=>{
 const dir=tempDir('asc-wrapper-positional-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(n,s)=>fs.writeFileSync(path.join(dir,n),s,{mode:0o755});
 put('w.sh','#!/bin/bash\n"$@"\n');put('x.sh','#!/bin/bash\nexec "$@"\n');
 put('db.sh','#!/bin/bash\nset -euo pipefail\nid=$(docker run -d postgres)\ntrap \'docker rm -f "$id"\' EXIT\nif true; then "$@"; fi\n');
 put('fn.sh','#!/bin/bash\nf(){ "$@"; }\nf ls\n');put('sq.sh',"#!/bin/bash\nbash -c '\"$@\"' _ rm -rf /\n");put('cd.sh','#!/bin/bash\ncd /\n"$@"\n');
 put('g.sh','#!/bin/bash\ngh "$@"\n');put('git.sh','#!/bin/bash\ngit "$@"\n');put('c.sh','#!/bin/bash\ncargo "$@" 2>&1\n');put('rm.sh','#!/bin/bash\nrm -rf "$@"\n');
 put('eg.sh','#!/bin/bash\nif true; then exec gh "$@" --repo o/r; fi\n');put('v.sh','#!/bin/bash\n$T "$@"\n');put('qg.sh','#!/bin/bash\ngh "$@" "$R"\n');
 put('shift.sh','#!/bin/bash\nshift\n"$@"\n');put('set.sh','#!/bin/bash\nset -- rm -rf /\n"$@"\n');put('one.sh','#!/bin/bash\n$1 "$@"\n');
 return dir;
};
const decide=(command,cwd)=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env:{}});

test('a "$@" wrapper called with literal words passes when they are a test, as the words written directly do',t=>{
 const dir=setupDir(t);
 for(const c of ['cargo test','bash w.sh cargo test','bash x.sh cargo test','./w.sh cargo test','./x.sh cargo test --locked','mise exec -- bash db.sh cargo test --locked --test acceptance',
  'bash w.sh node --test "a b.mjs"','bash c.sh test','bash c.sh build --release','./c.sh test','bash g.sh pr view 1','bash git.sh status','bash rm.sh build'])
  assert.equal(decide(c,dir),null,c);
});

test('a "$@" wrapper called with a merge, a deletion or an external change is judged as the command written directly',t=>{
 const dir=setupDir(t);
 for(const [wrapped,direct] of [['bash w.sh gh pr merge 1','gh pr merge 1'],['bash x.sh gh pr merge 1 --merge','gh pr merge 1 --merge'],['bash w.sh rm -rf /','rm -rf /'],
  ['./w.sh rm -rf /','rm -rf /'],['bash w.sh terraform apply','terraform apply'],['bash w.sh bash w.sh rm -rf /','rm -rf /'],
  ['bash w.sh cargo test; bash w.sh gh pr merge 1','gh pr merge 1'],
  // a wrapper that gives its words to another command (gh "$@"): the command it makes is the one written directly
  ['bash g.sh pr merge 1','gh pr merge 1'],['./g.sh pr merge 1 --merge','gh pr merge 1 --merge'],['bash eg.sh pr merge 1','gh pr merge 1 --repo o/r'],
  ['bash rm.sh /','rm -rf /'],['bash qg.sh pr merge 1','gh pr merge 1 "$R"'],['bash w.sh bash g.sh pr merge 1','gh pr merge 1'],['bash c.sh test; bash g.sh pr merge 1','gh pr merge 1'],['bash w.sh cargo test; bash w.sh rm -rf /','rm -rf /']]){
  const d=decide(wrapped,dir),plain=decide(direct,dir);
  assert(plain,direct);assert.equal(d?.decision,plain.decision,wrapped);
  assert(d.reason.includes(plain.reason),wrapped);
 }
});

test('a "$@" wrapper stays not known where its words are not literals, or the wrapper may change or hide its arguments',t=>{
 const dir=setupDir(t);
 for(const c of ['bash w.sh "$X"','bash w.sh cargo $(echo test)','bash w.sh `echo cargo` test','bash w.sh cargo *.rs',"echo 'pr merge 1' | xargs bash w.sh gh",
  'ls | xargs -I X bash w.sh X',`cd "$D" && bash ${dir}/w.sh rm -rf build`,`bash ${dir}/w.sh cargo test && cd "$D" && bash ${dir}/w.sh rm -rf build`,
  `bash ${dir}/w.sh cargo test; cd "$D" && bash ${dir}/w.sh gh pr merge 1`,`bash ${dir}/w.sh cargo test; bash ${dir}/w.sh "$X"`,`bash w.sh cargo test; cd - && bash ${dir}/w.sh ls`,`cd "$D" && bash ${dir}/w.sh cargo test`,`cd - && bash ${dir}/w.sh cargo test`,'find . -exec bash w.sh {} \\;','bash fn.sh','bash sq.sh','bash cd.sh ls','bash shift.sh x rm -rf /','bash set.sh ls','bash one.sh cargo test','source w.sh cargo test','bash v.sh pr merge 1'])
  assert.equal(decide(c,dir)?.decision,'deny',c);
 // The external-change guard alone (a caller that does not judge the words) reads "$@" as before: not known.
 assert.equal(externalChangeDecision({tool_name:'Bash',cwd:dir,tool_input:{command:'bash w.sh cargo test'}},{env:{}})?.decision,'deny');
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
 assert.equal(expandPositional('{ echo hi gh "$@"; }',['ls'],bang),'{ echo hi gh ls; }');assert.deepEqual(bang,['echo hi gh ls']);
 // the words before or after it are not all literal: not replaced (as before)
 for(const t of ['$T "$@"','"$1" "$@"','echo "a;b" gh "$@"','x"$@"','gh "$@"x','gh "$@" $(id)','gh "$@" `id`','gh "$@" "a','echo hi! gh "$@"'])assert.equal(expandPositional(t,['ls']),null,t);
 for(const t of ["echo '\"$@\"'",'echo "x $@"','f() { "$@"; }','shift; "$@"','set -- a; "$@"','cat <<E\n"$@"\nE','cd /; "$@"','eval x; "$@"','. ./e; "$@"','case $1 in a) "$@";; esac','"$@'])
  assert.equal(expandPositional(t,['ls']),null,t);
 assert.equal(expandPositional('set -euo pipefail\nset -e -o errexit\n"$@"',['ls']),'set -euo pipefail\nset -e -o errexit\nls');
});
