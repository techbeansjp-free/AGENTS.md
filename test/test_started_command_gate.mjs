/**
 * Commands ASC starts itself, not through the Bash tool: no PreToolUse hook sees them, so the guards judge them before
 * they start (src/edit-context.mjs startedCommandDecision). Each path that runs a declared testCommand (review-run's
 * verification and --pre-commit, host-session's re-check gate, local-check) stops before it starts a child process when
 * the guards would ask or refuse; an ordinary test runs as before. Also: a command named with ANSI-C quoting ($'\x74…')
 * is read by the same rules as one written plainly (src/bash-writes.mjs ansiC). No test writes to an external service:
 * the external word is after an exit, so it never runs even when the command does.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {ansiC,lex} from '../src/bash-writes.mjs';
import {externalChangeDecision} from '../src/external-change-guard.mjs';
import {deleteDecision} from '../src/delete-guard.mjs';
import {startedCommandDecision} from '../src/edit-context.mjs';
import {runVerification,runReviewRun} from '../src/review-run.mjs';
import {runSelected} from '../src/probe.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {localCheck} from '../src/local-check.mjs';

const ENV={};
const ext=command=>externalChangeDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command}},{env:ENV})?.decision??null;

test('ansiC decodes $\'…\' as bash does: the escapes, octal, hex, unicode, control, an unknown escape, a NUL',()=>{
 const d=body=>ansiC(`${body}'`,0).text;
 assert.equal(d('\\x74erraform'),'terraform');assert.equal(d('\\164erraform'),'terraform');
 assert.equal(d('\\u0074\\U00000065x'),'tex');assert.equal(d('a\\nb\\tc\\\\d\\\'e'),"a\nb\tc\\d'e");
 assert.equal(d('\\x'),'\\x','no hex digit: the backslash stays');assert.equal(d('\\z'),'\\z','an unknown escape keeps its backslash');
 assert.equal(d('\\cA'),'\x01');assert.equal(d('ab\\0cd'),'ab','a NUL ends the text');assert.equal(ansiC("ab\\0cd'",0).exact,false);assert.equal(ansiC("\\x74'",0).exact,true);
 assert.equal(ansiC("ab\\0cd'",0,{keepNul:true}).text,'ab cd','unquoted keeps the text after a NUL');
 assert.equal(ansiC("ab'cd",0).end,3);
 assert.deepEqual(lex("$'\\x67h' pr").filter(t=>t.t==='w').map(t=>t.v),['gh','pr']);
});

test('a command named with ANSI-C quoting is judged as the same command written plainly; reads stay as they were',()=>{
 for(const c of ["$'\\x74erraform' apply","$'\\164erraform' apply","$'\\u0074erraform' apply","t$'\\x65'rraform apply",
  "$'\\x6b'ubectl delete pod x","$'np\\x6d' publish","sh -c $'\\x74erraform apply'"])assert.equal(ext(c),'ask',c);
 for(const c of ["$'\\x6c\\x73' -la","$'\\x63at' a.txt","echo $'\\x74erraform apply'","echo $'\\z'","ls $'\\0'"])assert.equal(ext(c),null,c);
 // M2 of the review: a $'…' another shell or version may read otherwise (an escape left as written, a NUL) in a command's
 // name is not known, so it is asked about as a name made by an expansion is.
 // #2548: such a name is code that is not read; it asks with a sign of the list (terraform in it, or decoded from \x{74}),
 // and a name that no reading makes a listed program is not read with no sign: refused with guidance (#2560)
 for(const c of ["$'\\x{74}erraform' apply","terraform$'\\0'x apply"])assert.equal(ext(c),'ask',c);
 for(const c of ["$'\\x'erraform apply","$'\\z'ls -la"])assert.equal(ext(c),'deny',c);
 // The delete guard reads the same words: rm spelled $'\x72m' is rm.
 const del=c=>deleteDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command:c}},{env:ENV})?.decision??null;
 assert.equal(del("$'\\x72m' -rf ~/x"),'ask');assert.equal(del("$'\\x72m' -rf /"),'deny');
});

const EXTERNAL_AFTER_EXIT=log=>['sh','-c',`node -e "require('fs').appendFileSync(process.argv[1],'run\\n')" ${log}; exit 0; terraform apply`];
const runs=log=>fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean).length:0;
const DENIED=['gh','pr','merge','1','--merge'];
function repo(t,testCommand){
 const root=tempDir('asc-started-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const g=(...a)=>{const r=spawnSync('git',['-C',root,...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');g('config','commit.gpgsign','false');
 fs.mkdirSync(path.join(root,'.agent-skill-chain'));
 fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand}));
 fs.writeFileSync(path.join(root,'a.mjs'),'export const a=1;\n');
 g('add','-A');g('commit','-qm','base');
 return {root,head:g('rev-parse','HEAD')};
}

test('startedCommandDecision: argv is judged as one Bash command; an ordinary test is not stopped; a failing judgement asks',()=>{
 assert.equal(startedCommandDecision(['node','--test'],'/tmp'),null);
 assert.equal(startedCommandDecision(['terraform','apply'],'/tmp')?.decision,'ask');
 assert.equal(startedCommandDecision(['sh','-c',"$'\\x74erraform' apply"],'/tmp')?.decision,'ask');
 assert.equal(startedCommandDecision('npm publish','/tmp')?.decision,'ask');
 assert.equal(startedCommandDecision(['x'],'/tmp',()=>{throw Error('boom');})?.decision,'ask');
});

test('review-run: a declared testCommand the guards would ask about is not started; an ordinary declared test is',t=>{
 const {root,head}=repo(t,['node','--test']);const calls=[];
 const spy=(...a)=>{calls.push(a);return {status:0,signal:null};};
 for(const testCommand of [['terraform','apply'],['sh','-c',"$'\\x74erraform' apply"],EXTERNAL_AFTER_EXIT('/dev/null')]){
  const v=runVerification({worktree:root,base:'main',head,o:{uncertain:[]},config:{testCommand},run:spy});
  assert.equal(v.ok,false,JSON.stringify(testCommand));assert.match(v.message,/利用者の確認を求める命令/);assert.match(v.message,/light-path\.jsonのtestCommand/);
 }
 assert.equal(calls.length,0,'no child process was started');
 const ok=runVerification({worktree:root,base:'main',head,o:{uncertain:[]},config:{testCommand:['node','--test']},run:spy});
 assert.equal(calls.length,1,'the ordinary test ran');assert.equal(ok.ok,true,ok.message);
});

test('host-session re-check gate: a declared testCommand the guards would ask about stops before it starts; an ordinary one runs',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root,head}=repo(t,EXTERNAL_AFTER_EXIT(log));
 const error=await recheckTestGate({targetDirectory:root,targetHead:head}).then(()=>null,e=>e);
 assert(error,'the re-check is refused');assert.match(error.message,/利用者の確認を求める命令/);assert.match(error.message,/再確認の回数は消費していない/);
 assert.equal(runs(log),0,'no child process was started');
 const plain=repo(t,['node','-e',`require('fs').appendFileSync(${JSON.stringify(log)},'run\\n')`]);
 assert.equal((await recheckTestGate({targetDirectory:plain.root,targetHead:plain.head})).ran,true);
 assert.equal(runs(log),1,'the ordinary test ran');
});

test('local-check: a declared testCommand the guards would ask about is not run; an ordinary one is',t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root,head}=repo(t,EXTERNAL_AFTER_EXIT(log));
 assert.throws(()=>localCheck(root,{head,base:head}),/the declared testCommand is not run: the ASC guards would ask the user about it/);
 assert.equal(runs(log),0,'no child process was started');
 const plain=repo(t,['node','-e',`require('fs').appendFileSync(${JSON.stringify(log)},'run\\n')`]);
 const r=localCheck(plain.root,{head:plain.head,base:plain.head});
 assert.equal(r.passed,true);assert.equal(runs(log),1,'the ordinary test ran');
 fs.rmSync(path.dirname(r.evidence),{recursive:true,force:true});
});

test('review-run --pre-commit: a declared testCommand the guards would ask about or refuse is not started, and nothing is committed',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 for(const [testCommand,word] of [[EXTERNAL_AFTER_EXIT(log),'利用者の確認を求める命令'],[DENIED,'拒否する命令']]){
  const {root}=repo(t,testCommand);
  spawnSync('git',['-C',root,'checkout','-qb','feature']);
  fs.writeFileSync(path.join(root,'a.mjs'),'export const a=2;\n');
  const r=await runReviewRun([root,'--base','main','--pre-commit'],{cwd:root,host:'claude'});
  assert.notEqual(r.exitCode,0,r.stdout);assert.match(r.stdout,new RegExp(word));assert.match(r.stdout,/commitしていない。Reviewerを起動していない。/);
 }
 assert.equal(runs(log),0,'no child process was started');
});

test('the refusal wording: a declared testCommand the guards refuse stops host-session\'s re-check and local-check before it starts',async t=>{
 const {root,head}=repo(t,DENIED);
 const error=await recheckTestGate({targetDirectory:root,targetHead:head}).then(()=>null,e=>e);
 assert.match(error?.message??'',/ASCのguardが拒否する命令/);
 assert.throws(()=>localCheck(root,{head,base:head}),/the ASC guards would refuse it/);
});

test('probe: a declared test command the guards would ask about is not started (the runs and the runner version)',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root}=repo(t,['node','--test']);
 const r=await runSelected(root,{argv:[...EXTERNAL_AFTER_EXIT(log),'jest'],binPath:false},{file:'a.test.js',name:'x'},{timeoutMs:10000});
 assert.match(r.unsupported??'',/is not run: the ASC guards would ask the user about it/);
 assert.equal(runs(log),0,'no child process was started');
});
