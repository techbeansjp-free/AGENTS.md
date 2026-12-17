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
import {runVerification} from '../src/review-run.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {localCheck} from '../src/local-check.mjs';

const ENV={};
const ext=command=>externalChangeDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command}},{env:ENV})?.decision??null;

test('ansiC decodes $\'…\' as bash does: the escapes, octal, hex, unicode, control, an unknown escape, a NUL',()=>{
 const d=body=>ansiC(`${body}'`,0).text;
 assert.equal(d('\\x74erraform'),'terraform');assert.equal(d('\\164erraform'),'terraform');
 assert.equal(d('\\u0074\\U00000065x'),'tex');assert.equal(d('a\\nb\\tc\\\\d\\\'e'),"a\nb\tc\\d'e");
 assert.equal(d('\\x'),'\\x','no hex digit: the backslash stays');assert.equal(d('\\z'),'\\z','an unknown escape keeps its backslash');
 assert.equal(d('\\cA'),'\x01');assert.equal(d('ab\\0cd'),'ab','a NUL ends the text');
 assert.equal(ansiC("ab'cd",0).end,3);
 assert.deepEqual(lex("$'\\x67h' pr").filter(t=>t.t==='w').map(t=>t.v),['gh','pr']);
});

test('a command named with ANSI-C quoting is judged as the same command written plainly; reads stay as they were',()=>{
 for(const c of ["$'\\x74erraform' apply","$'\\164erraform' apply","$'\\u0074erraform' apply","t$'\\x65'rraform apply",
  "$'\\x6b'ubectl delete pod x","$'np\\x6d' publish","sh -c $'\\x74erraform apply'"])assert.equal(ext(c),'ask',c);
 for(const c of ["$'\\x6c\\x73' -la","$'\\x63at' a.txt","echo $'\\x74erraform apply'","$'\\x'erraform apply"])assert.equal(ext(c),null,c);
 // The delete guard reads the same words: rm spelled $'\x72m' is rm.
 const del=c=>deleteDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command:c}},{env:ENV})?.decision??null;
 assert.equal(del("$'\\x72m' -rf ~/x"),'ask');assert.equal(del("$'\\x72m' -rf /"),'deny');
});

const EXTERNAL_AFTER_EXIT=log=>['sh','-c',`node -e "require('fs').appendFileSync(process.argv[1],'run\\n')" ${log}; exit 0; terraform apply`];
const runs=log=>fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(Boolean).length:0;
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
