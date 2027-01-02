// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/**
 * Commands ASC starts itself, not through the Bash tool: no PreToolUse hook sees them, so the guards judge them before
 * they start (src/edit-context.mjs startedCommandDecision). Each path that runs a declared testCommand (review-run's
 * verification and --pre-commit, host-session's re-check gate, local-check) stops before it starts a child process when
 * the guards would refuse (#2829: they never ask); an ordinary test runs as before. Also: a command named with ANSI-C
 * quoting ($'\x67…') is read by the same rules as one written plainly (src/bash-writes.mjs ansiC). No test merges: the
 * refused word is after an exit, so it never runs even when the command does.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {ansiC,lex} from '../src/bash-writes.mjs';
import {deleteDecision} from '../src/delete-guard.mjs';
import {mergeDecision} from '../src/merge-guard.mjs';
import {startedCommandDecision,toolDecision,DECISIONS} from '../src/edit-context.mjs';
import {kindsOf} from '../src/write-guidance.mjs';
import {runVerification,runReviewRun} from '../src/review-run.mjs';
import {runSelected} from '../src/probe.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {localCheck} from '../src/local-check.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const ENV={ASC_MERGE_GUARD:'1'};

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
 // The merge guard reads the decoded words: gh spelled $'\x67h' is gh.
 const merge=c=>mergeDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command:c}},{env:ENV})?.decision??null;
 for(const c of ["$'\\x67h' pr merge 1 --merge","$'\\147h' pr merge 1","g$'\\x68' pr merge 1","sh -c $'\\x67h pr merge 1'"])assert.equal(merge(c),'deny',c);
 for(const c of ["$'\\x67h' pr view 1","echo $'\\x67h pr merge 1'","echo $'\\z'","ls $'\\0'"])assert.equal(merge(c),null,c);
 // The delete guard reads the same words: rm spelled $'\x72m' is rm.
 const del=c=>deleteDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command:c}},{env:ENV})?.decision??null;
 assert.equal(del("$'\\x72m' -rf /"),'deny');assert.equal(del("$'\\x72m' -rf ~"),'deny');
});

const REFUSED_AFTER_EXIT=log=>['sh','-c',`node -e "require('fs').appendFileSync(process.argv[1],'run\\n')" ${log}; exit 0; gh pr merge 1 --merge`];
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

test('startedCommandDecision: argv is judged as one Bash command; an ordinary test is not stopped; a failing judgement stops it (no Host decides there)',()=>{
 assert.equal(startedCommandDecision(['node','--test'],'/tmp'),null);
 assert.equal(startedCommandDecision(DENIED,'/tmp')?.decision,'deny');
 assert.equal(startedCommandDecision(['sh','-c',"$'\\x67h' pr merge 1 --merge"],'/tmp')?.decision,'deny');
 assert.equal(startedCommandDecision('rm -rf /','/tmp')?.decision,'deny');
 assert.deepEqual([...kindsOf(startedCommandDecision(['x'],'/tmp',()=>{throw Error('boom');}))],['check.failed']);
 // a guard that throws inside the judgement refuses too (failClosed), while the hook leaves the same call to the Host
 DECISIONS.unshift(()=>{throw Error('boom');});
 try{
  assert.deepEqual([...kindsOf(startedCommandDecision(['node','--test'],'/tmp'))],['check.failed']);
  assert.equal(toolDecision({tool_name:'Bash',cwd:'/tmp',tool_input:{command:'node --test'}}),null);
 }finally{DECISIONS.shift();}
});

// CodeRabbit on cf9247bdd: a Host settings file that cannot be parsed keeps the commit rules from being read; a command
// ASC starts (no Host decides) stops (check.failed), as main stopped it; the hook leaves the same call to the Host
test('startedCommandDecision: an unreadable Host settings file stops a launcher\'s git commit; the hook gives nothing',t=>{
 const repo=tempDir('asc-started-settings-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 spawnSync('git',['init','-q','--template=',repo]);
 fs.mkdirSync(path.join(repo,'.claude'));fs.writeFileSync(path.join(repo,'.claude','settings.json'),'{not json');
 assert.deepEqual([...kindsOf(startedCommandDecision(['setsid','git','commit','-am','x'],repo))],['check.failed']);
 assert.equal(toolDecision({tool_name:'Bash',cwd:repo,tool_input:{command:'setsid git commit -am x'}}),null);
 // a plain git commit (no launcher, no chain) is not judged by the rules, as before
 assert.equal(startedCommandDecision(['git','commit','-am','x'],repo),null);
});

test('review-run: a declared testCommand the guards would refuse is not started; an ordinary declared test is',t=>{
 const {root,head}=repo(t,['node','--test']);const calls=[];
 const spy=(...a)=>{calls.push(a);return {status:0,signal:null};};
 for(const testCommand of [DENIED,['sh','-c',"$'\\x67h' pr merge 1 --merge"],REFUSED_AFTER_EXIT('/dev/null')]){
  const v=runVerification({worktree:root,base:'main',head,o:{uncertain:[]},config:{testCommand},run:spy});
  assert.equal(v.ok,false,JSON.stringify(testCommand));assert.match(v.message,/ASCのguardが拒否する命令/);assert.match(v.message,/light-path\.jsonのtestCommand/);
 }
 assert.equal(calls.length,0,'no child process was started');
 const ok=runVerification({worktree:root,base:'main',head,o:{uncertain:[]},config:{testCommand:['node','--test']},run:spy});
 assert.equal(calls.length,1,'the ordinary test ran');assert.equal(ok.ok,true,ok.message);
});

test('host-session re-check gate: a declared testCommand the guards would refuse stops before it starts; an ordinary one runs',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root,head}=repo(t,REFUSED_AFTER_EXIT(log));
 const error=await recheckTestGate({targetDirectory:root,targetHead:head}).then(()=>null,e=>e);
 assert(error,'the re-check is refused');assert.match(error.message,/ASCのguardが拒否する命令/);assert.doesNotMatch(error.message,/回数/);
 assert.equal(runs(log),0,'no child process was started');
 const plain=repo(t,['node','-e',`require('fs').appendFileSync(${JSON.stringify(log)},'run\\n')`]);
 assert.equal((await recheckTestGate({targetDirectory:plain.root,targetHead:plain.head})).ran,true);
 assert.equal(runs(log),1,'the ordinary test ran');
});

test('local-check: a declared testCommand the guards would refuse is not run; an ordinary one is',t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root,head}=repo(t,REFUSED_AFTER_EXIT(log));
 assert.throws(()=>localCheck(root,{head,base:head}),/the declared testCommand is not run: the ASC guards would refuse it/);
 assert.equal(runs(log),0,'no child process was started');
 const plain=repo(t,['node','-e',`require('fs').appendFileSync(${JSON.stringify(log)},'run\\n')`]);
 const r=localCheck(plain.root,{head:plain.head,base:plain.head});
 assert.equal(r.passed,true);assert.equal(runs(log),1,'the ordinary test ran');
 fs.rmSync(path.dirname(r.evidence),{recursive:true,force:true});
});

test('review-run --pre-commit: a declared testCommand the guards would refuse is not started, and nothing is committed',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 for(const [testCommand,word] of [[REFUSED_AFTER_EXIT(log),'拒否する命令'],[DENIED,'拒否する命令']]){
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

test('probe: a declared test command the guards would refuse is not started (the runs and the runner version)',async t=>{
 const log=path.join(tempDir('asc-started-log-'),'runs.log');t.after(()=>fs.rmSync(path.dirname(log),{recursive:true,force:true}));
 const {root}=repo(t,['node','--test']);
 const r=await runSelected(root,{argv:[...REFUSED_AFTER_EXIT(log),'jest'],binPath:false},{file:'a.test.js',name:'x'},{timeoutMs:10000});
 assert.match(r.unsupported??'',/is not run: the ASC guards would refuse it/);
 assert.equal(runs(log),0,'no child process was started');
});
