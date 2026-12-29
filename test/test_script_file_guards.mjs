// The merge, delete and gh api guards read the code of a shell script file that the Bash command runs (bash f, sh f,
// ./f with no #! line or a shell's, and a file written in the same Bash command and run there), through the external-change
// guard's one reading of those files, and judge it as the same code written directly where it runs, by the real
// toolDecision of the hook (the opt-in exec shim is not used):
// - a merge, a recursive deletion and a gh api write in the script get the decision and the kinds they get written directly;
// - a script that cannot be read (not there, too large, its path from a variable, its place not known) keeps the decision
//   it had before: it is not passed more, and not refused only for not being read;
// - a script that only reads (gh pr view, ls) passes as before;
// - the confirmations before a change in production and an irreversible deletion still ask, and the refusals stay.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';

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
 for(const code of ['rm -rf /etc/asc-script-file-guards-x','rm -rf ~/asc-script-file-guards-x']){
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
 for(const c of ['bash nothere.sh','bash big.sh','bash "$S"','cd "$D" && bash m.sh','S=m.sh; bash $S'])assert.equal(decide(c,dir),null,c);
 assert.equal(decide(`bash big.sh ${MERGE}`,dir)?.decision,'deny');
 // an interpreter's script is not read here (python3, node: another reading)
 put('p.sh',`#!/usr/bin/env python3\nimport os\nos.system("echo ok")\n`);
 assert.equal(decide('./p.sh',dir),null);
});

test('a script that only reads passes as before',t=>{
 const {dir,put}=fixture(t);
 for(const code of ['gh pr view 1','ls','gh api repos/o/r','git status && git log --oneline -3','rm -rf ./build','rm -rf /tmp/asc-script-file-guards-x'])
  for(const c of runs(put,code))assert.equal(decide(c,dir),null,`${c} (${code})`);
});

test('本番の変更・取り消せない削除の確認が残る: production changes still ask and irreversible deletes are still refused, in a script too',t=>{
 const {dir,put}=fixture(t);
 for(const code of ['terraform apply','aws s3 rm s3://b/k','gh repo delete o/r --yes','kubectl apply -f k.yaml']){
  for(const c of [code,'bash f.sh']){put('f.sh',`${code}\n`);const d=decide(c,dir);assert.equal(d?.decision,'ask',c);assert.ok(kindsOf(d).includes('external.ask'),`${c}: ${kindsOf(d)}`);}
 }
 for(const code of [DELETE,HOME_DELETE,"rm -rf /usr"])for(const c of [code,'bash f.sh']){put('f.sh',`${code}\n`);assert.equal(decide(c,dir)?.decision,'deny',`${c} (${code})`);}
});

test('code in a read script that is refused only for a value or form not read keeps the decision it had before',t=>{
 const {dir,put}=fixture(t);
 // written directly these are refused (delete.rewrite, merge.chosen, ghapi.unread: a value not read); in a script read they
 // are not newly stopped, as code that only cannot be read is not refused
 const cases=[['D=/tmp/asc-x; rm -rf $D/slot$i','delete.rewrite'],['cd "$(dirname "$0")"\nrm -rf dist','delete.rewrite'],
  ['rm -rf "$1"','delete.rewrite'],['gh "$@"','merge.chosen'],['gh api "$@"','ghapi.unread']];
 for(const [code,kind] of cases){
  assert.ok(kindsOf(decide(code,dir)).includes(kind),code);
  put('u.sh',`#!/bin/sh\n${code}\n`);
  // as before this change: no decision of the merge, delete and gh api guards (the external-change guard asks for gh "$@"
  // as before), and the deletions pass
  for(const c of ['bash u.sh','./u.sh','bash u.sh "$X"']){
   const d=decide(c,dir);
   assert.ok(!d||d.decision==='ask'&&!kindsOf(d).some(k=>/^(?:merge|delete|ghapi)\./.test(k)),`${c} (${code}): ${d?.decision} ${kindsOf(d)}`);
   if(kind==='delete.rewrite')assert.equal(d,null,`${c} (${code})`);
  }
 }
 // a merge read as such in a script with a deletion target not read is still refused (each guard judges the script)
 put('u.sh','#!/bin/sh\nrm -rf "$1"\ngh pr merge 1\n');
 assert.ok(kindsOf(decide('bash u.sh x',dir)).includes('merge.head'));
});
